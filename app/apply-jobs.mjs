// Public Lever feeds only. No candidate information is sent to these boards.
import { postingIdentity } from './application-scope.mjs';
const boards = ['belvederetrading', 'wealthfront', 'palantir', 'ekimetrics', 'markham', 'spotify', 'crosscountry-consulting',
  'mtspartners', 'lifescipartners', 'duetti', 'seaportglobal', 'epwealth', 'arootah'];
export const maxJobs = 10;
export function leverJob(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  const scope = postingIdentity(url.href);
  if (!scope?.includes('|lever|') || url.port || !/^\/[\w-]+\/[\da-f-]+(?:\/apply)?\/?$/i.test(url.pathname)) return null;
  const [, company, id] = url.pathname.split('/');
  return {
    url: url.origin + '/' + company + '/' + id + '/apply',
    scope,
    company,
    title: '',
    location: ''
  };
}
export function searchBrief(input) {
  const clean = input.trim().replace(/[.!。]$/, '');
  const english = /^(?:(?:please\s+)?(?:apply(?:\s+(?:to|for))?|find|recommend|show(?: me)?)\s+)?(?:(\d+)\s+)?(.+?)\s+in\s+(.+)$/i.exec(clean);
  const cityFirst = /^(?:请)?(?:帮我)?在([^\d]+?)(?:投递|投|找|推荐)(\d+)(?:个|份)?(.+)$/.exec(clean);
  const countFirst = /^(?:请)?(?:帮我)?(?:投递|投|找|推荐)(\d+)(?:个|份)?(纽约|波士顿|芝加哥|旧金山|伦敦|远程)(?:的)?(.+)$/.exec(clean);
  let count, role, place;
  if (english) [, count, role, place] = english;else if (cityFirst) [, place, count, role] = cityFirst;else if (countFirst) [, count, place, role] = countFirst;else throw Error('Enter a Lever link or a role and city, for example “Apply to 3 finance internships in New York”.');
  const aliases = {
    '纽约': 'New York',
    '波士顿': 'Boston',
    '芝加哥': 'Chicago',
    '旧金山': 'San Francisco',
    '伦敦': 'London',
    '远程': 'remote',
    '投行': 'investment banking',
    '金融': 'finance',
    '实习': 'internship',
    '软件工程': 'software engineer',
    '岗位': 'jobs',
    '职位': 'jobs'
  };
  function translate(s) {
    for (const [k, v] of Object.entries(aliases)) s = s.replaceAll(k, ' ' + v + ' ');
    return s.trim().replace(/\s+/g, ' ');
  }
  count = Number(count || 3);
  if (!Number.isInteger(count) || count < 1 || count > maxJobs) throw Error('Choose between 1 and 10 jobs per batch.');
  return {
    count,
    role: translate(role),
    place: translate(place)
  };
}
export async function similarBrief(input, fetcher = fetch) {
  const job = leverJob(input);
  if (!job) throw Error('Cannot identify this posting.');
  const region = new URL(job.url).hostname === 'jobs.eu.lever.co' ? 'api.eu.lever.co' : 'api.lever.co';
  const id = job.url.split('/').at(-2);
  const response = await fetcher('https://' + region + '/v0/postings/' + job.company + '/' + id + '?mode=json', {
    credentials: 'omit',
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw Error('The source posting has closed. Enter a role and city above.');
  const post = await response.json();
  if (leverJob(post.applyUrl)?.scope !== job.scope || !post.text || !post.categories?.location) throw Error('The employer did not provide a clear role and location. Enter them above.');
  return {
    count: 3,
    role: post.text,
    place: post.categories.location.split(',')[0].trim()
  };
}
export async function findJobs(brief, fetcher = fetch, excluded = new Set(), previousUrls = []) {
  const words = s => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const stem = s => /^intern(?:ship)?s?$/.test(s) ? 'intern' : s.replace(/s$/, '');
  const wanted = words(brief.role).map(stem).filter(w => !['job', 'role', 'position'].includes(w));
  const city = /^(nyc|new york city)$/i.test(brief.place) ? 'New York' : brief.place;
  const places = words(city);
  if (!places.length) throw Error('Include a location.');
  const sources = new Set(boards.map(board => 'https://api.lever.co/v0/postings/' + board));
  for (const url of previousUrls.slice(-25)) {
    const job = leverJob(url);
    if (job) sources.add('https://' + (new URL(job.url).hostname === 'jobs.eu.lever.co' ? 'api.eu.lever.co' : 'api.lever.co') + '/v0/postings/' + job.company);
  }
  const responses = await Promise.allSettled([...sources].map(async source => {
    const board = source.split('/').at(-1);
    const r = await fetcher(source + '?mode=json', {
      credentials: 'omit',
      signal: AbortSignal.timeout(10000)
    });
    if (!r.ok) throw Error('Unavailable board');
    const list = await r.json();
    return list.flatMap(p => {
      const job = leverJob(p.applyUrl);
      const location = [...new Set([p.categories?.location, ...(p.categories?.allLocations || [])].filter(Boolean))].join(' · ');
      const terms = words([p.text, p.categories?.team, p.categories?.commitment].join(' ')).map(stem);
      if (!job || excluded.has(job.scope) || job.company !== board || !wanted.every(w => terms.includes(w)) || !places.every(w => words(location + ' ' + (p.workplaceType || '')).includes(w))) return [];
      return [{
        ...job,
        title: p.text,
        location,
        created: Number(p.createdAt) || 0
      }];
    });
  }));
  const ok = responses.filter(r => r.status === 'fulfilled');
  if (!ok.length) throw Error('Job boards are unavailable. Try again or paste a Lever posting.');
  const unique = new Map(ok.flatMap(r => r.value).map(job => [job.scope, job]));
  return {
    jobs: [...unique.values()].sort((a, b) => b.created - a.created).slice(0, brief.count),
    available: ok.length,
    total: sources.size
  };
}

// A model can interpret a brief only. Its output cannot supply a job URL,
// start a task or change the number of applications after the preview.
export async function interpretBrief(input, model = globalThis.LanguageModel) {
  let parsed
  try { parsed = searchBrief(input) } catch (error) {
    if (!model || /between 1 and 10/.test(error.message)) throw error
  }
  const simple = /^(?:(?:apply(?: to| for)?|find|recommend|show me) )?\d+ [\w -]+ in [\w ,-]+[!.]?$/i
  if (parsed && (simple.test(input.trim()) || /[\u4e00-\u9fff]/.test(input))) return parsed
  const fallback = () => {
    if (parsed) return parsed
    throw Error('Include a role and city. For example: “Apply to 3 analyst internships in New York”.')
  }
  let session
  try {
    if (!model || await model.availability() !== 'available') return fallback()
    const signal = AbortSignal.timeout(8000)
    session = await model.create({signal})
    const schema={type:'object',properties:{role:{type:'string'},place:{type:'string'},count:{type:'integer'},unsupported:{type:'boolean'}},required:['role','place','count','unsupported'],additionalProperties:false}
    const answer=JSON.parse(await session.prompt(
      'Extract a job search as English role keywords, city and requested job count. Use 3 when count is unspecified. Set unsupported true for other mandatory constraints, missing city, or non-job requests. Never invent a city or silently drop requirements. Request: '+JSON.stringify(input.slice(0,1600)),
      {signal,responseConstraint:schema}))
    if(answer.unsupported || typeof answer.role !== 'string' || typeof answer.place !== 'string' ||
        !answer.role.trim() || !answer.place.trim() || answer.role.length>100 || answer.place.length>100 ||
        !Number.isInteger(answer.count) || answer.count<1 || answer.count>maxJobs)
      throw Error('Please specify a role, city, and up to 10 jobs.')
    return {role:answer.role.trim(),place:answer.place.trim(),count:answer.count}
  } catch(error) {
    if(error.message==='Please specify a role, city, and up to 10 jobs.') throw error
    return fallback()
  } finally {session?.destroy()}
}
