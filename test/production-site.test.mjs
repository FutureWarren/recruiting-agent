import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { pages } from '../scripts/build-continuum-pages.mjs';
const read = p => readFile(new URL('../'+p,import.meta.url),'utf8');
const html = await read('dist/index.html');
const main = value => value.match(/<main\b[^>]*>([\s\S]*?)<\/main>/)[1];
const scripts = value => [...value.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].map(m=>m[0]);
test('Production ships the approved design, not the old prototype or disabled preview', async()=>{
  assert.match(html,/class="continuum continuum-dark"/);
  for(const marker of ['data-continuum-scene','data-ambient-scene','data-email-story','ceramic-face','id="companies"','id="hero-demo"','id="mobile-handoff-form"']) assert.ok(html.includes(marker),marker);
  for(const page of ['',...pages]) {
    const value=await read(`dist/${page?page+'/':''}index.html`);
    assert.doesNotMatch(value,/\/preview\/|127\.0\.0\.1|localhost|guard\.js|design preview/i);
    if (!/<meta name="robots"[^>]*\bnoindex\b/i.test(value)) assert.match(value,/<link rel="canonical"/);
  }
  assert.match(html,/\/assets\/orbit\/continuum.js\?v=[0-9a-f]{12}/);
});
test('Production Resume Score uses Orbit brand master assets after the shared-page renderer', async()=>{
  const resume = await read('dist/resume-score/index.html');
  assert.match(resume,/rel="icon" type="image\/svg\+xml" href="\/resume-score\/orbit-mark\.svg"/);
  assert.match(resume,/class="rs-hero-mark" src="\/resume-score\/orbit-mark\.svg"/);
  assert.equal((resume.match(/class="rs-brand-icon"/g)||[]).length,2,'header and footer must use official Orbit mark');
  assert.doesNotMatch(resume,/class="orbit-mark"/,'generic logo must not overwrite approved Orbit branding');
  assert.match(await read('dist/resume-score/orbit-mark.svg'),/fill="#5c5cf2"/);
});
test('Deployed Hero positions Orbit as a finance recruiting agent without misrepresenting sending',async()=>{
  assert.match(html, /<title>Orbit \| AI Recruiting Agent for College Students &amp; Finance<\/title>/);
  assert.match(html, /property="og:title" content="Orbit \| AI Recruiting Agent for College Students &amp; Finance"/);
  assert.match(html, /name="twitter:title" content="Orbit \| AI Recruiting Agent for College Students &amp; Finance"/);
  assert.match(html, /<h1>Your AI for<br><span>Finance Recruiting\.<\/span><\/h1>/);
  assert.match(html, /BUILT FOR COLLEGE STUDENTS · FINANCE RECRUITING/);
  assert.match(html, /Find alumni and finance professionals, discover their work emails/);
  assert.match(html, /LinkedIn/);
  assert.match(html, /personalized cold email drafts in Gmail/);
  assert.match(html, /You review and approve before sending\./);
  assert.match(html, /Watch your cold email come together\./);
  assert.match(html, /Cold emailing\.<br><span>Without the busywork\.<\/span>/);
  assert.match(html, /Your next cold email<br><span>starts here\.<\/span>/);
  assert.match(html, /id="dl-btn" data-orbit-download/);
  assert.doesNotMatch(html,/class="resume-first"/);
  assert.match(html,/id="resume-evaluation"/);
  assert.match(html,/id="resume-embed-frame"[^>]+src="\/resume-score\/\?embedded=1/);
  assert.match(html,/01 \/ FREE RESUME EVALUATION/);
  assert.ok(html.indexOf('id="demo"')<html.indexOf('id="resume-evaluation"'));
  assert.ok(html.indexOf('id="resume-evaluation"')<html.indexOf('id="companies"'));
  assert.match(await read('dist/resume-score/index.html'),/\/resume-score\/embed\.js/);
  assert.match(html, /id="hero-demo"/);
  assert.doesNotMatch(html, /Install the Orbit Chrome Extension|Run in your browser with no install/);
});
test('All rendered pages retain prices, legal prose and executable business code',async()=>{
  for(const page of ['pricing','support','privacy','terms','refunds','unsubscribe']) assert.equal(main(await read(`dist/${page}/index.html`)),main(await read(`${page}/index.html`)),page);
  for(const page of pages) {
    const source=(await read(`${page}/index.html`)).replace(/(src|href)="((?:start|continue)\.(?:js|css)[^"]*)"/g,`$1="/${page}/$2"`);
    assert.deepEqual(scripts(await read(`dist/${page}/index.html`)),scripts(source),page);
  }
  for(const p of ['home.js','home.css','mobile.js','mobile.css','start/start.js','continue/continue.js','admin/index.html','pricing/credit-v2.json']) assert.equal(await read('dist/'+p),await read(p),p);
  const source=await read('home.js');
  assert.equal(await read('dist/assets/orbit/home-services.js'),source.slice(0,source.indexOf('\n(()=>{\n const $='))+'\n');
});
test('Orbit for Chrome privacy policy is published unchanged at its Chrome Web Store URL and linked from privacy and support',async()=>{
  const policy=await read('dist/chrome/privacy/index.html')
  assert.match(policy,/<link rel="canonical" href="https:\/\/orbit-reaches\.com\/chrome\/privacy\/">/)
  assert.equal(main(policy),main(await read('chrome/privacy/index.html')))
  for(const text of ["Orbit never clicks an employer's final Submit button",'Limited Use requirements','Never sent:','Delete saved draft','mailto:lw3405@nyu.edu']) assert.ok(policy.includes(text),text)
  for(const page of ['privacy','support']) assert.match(main(await read(`dist/${page}/index.html`)),/href="\/chrome\/privacy\/"/,page)
  assert.ok((await read('dist/sitemap.xml')).includes('<loc>https://orbit-reaches.com/chrome/privacy/</loc>'))
})
test('Public indexing restored while token and preference routes retain their policy',async()=>{
  for(const page of pages) {
    const robots=v=>v.match(/<meta name="robots"[^>]*>/g)||[];
    assert.deepEqual(robots(await read(`dist/${page}/index.html`)),robots(await read(`${page}/index.html`)),page);
  }
  for(const [,url] of (await read('dist/sitemap.xml')).matchAll(/<loc>([^<]+)<\/loc>/g)) assert.doesNotMatch(await read('dist'+new URL(url).pathname+'index.html'),/<meta[^>]+noindex/i);
  assert.equal((await read('dist/CNAME')).trim(),'orbit-reaches.com');
});
test('Production page links and assets all resolve inside the published artifact',async()=>{
  for(const page of ['',...pages,'finance-recruiting','investment-banking-networking','finance-internships','business','business/lead-generation','business/personalized-outreach']) {
    const value=await read(`dist/${page?page+'/':''}index.html`);
    for(const [,path] of value.matchAll(/(?:src|href|poster)="(\/[^"?#]+)(?:[?#][^"]*)?"/g)) {
      assert.ok((await stat(new URL('../dist'+path+(path.endsWith('/')?'index.html':''),import.meta.url))).size>0,`${page}: ${path}`);
    }
  }
});
test('Artifact excludes source, prototypes, private QA and credentials; release hashes are accurate',async()=>{
  const rootFiles=await readdir(new URL('../dist/',import.meta.url));
  for(const excluded of ['preview','test','src','scripts','artifacts','node_modules','.git','.github','package.json','package-lock.json','model','orbit.css','download.js','site.js']) assert.ok(!rootFiles.includes(excluded),excluded);
  const manifest=JSON.parse(await read('dist/site-release.json'));
  assert.equal(manifest.design,'orbit-continuum');
  assert.match(manifest.commit,/^[a-f0-9]{40}$/);
  for(const entry of manifest.files) {
    const bytes=await readFile(new URL('../dist/'+entry.path,import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),entry.sha256,entry.path);
    assert.doesNotMatch(entry.path,/\.env|secret|\.pem|\.key|^artifacts\//i);
  }
});

test('built acquisition pages preserve examples and student resources', async () => {
  for (const path of ['finance-recruiting','finance-internships','investment-banking-networking','business','business/lead-generation','business/personalized-outreach']) {
    const built = await read('dist/' + path + '/index.html');
    assert.ok(built.includes('class="example"'));
    for (const marker of ['orbit-pages acquisition','shell topbar','page-hero featured','site-footer','/assets/orbit/pages.css?v=', '/assets/orbit/acquisition.css?v=']) assert.ok(built.includes(marker), path + ' ' + marker);
    assert.ok(!built.includes('noindex'));
    assert.ok(built.includes(path.startsWith('business') ? 'mailto:future@orbit-reaches.com' : 'https://app.orbit-reaches.com/app/'));
    assert.ok(built.includes('rel="canonical" href="https://orbit-reaches.com/' + path + '/"'));
  }
  assert.match(await read('dist/finance-internships/finance-internship-tracker.csv'), /Next action date/);
  assert.match(await read('dist/assets/orbit/acquisition.css'), /\.example/);
});
