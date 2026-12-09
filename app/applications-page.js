import { clearComposer, readComposer, writeComposer } from './composer-draft.js';
import { legacyJobRequest, leverPostingUrl, profileJobFilters, requestJobSearch } from './jobs.js';
import { saveWorkspaceGoal } from './saved-goals.js';
import { recentTasks, taskRow } from './tasks.js';
import { action, announce, area, el, field, input, link } from './ui.js';
import { savedApplications } from './saved-applications.js';

const example='Apply to one software engineer role';
const counts={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,
  一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10};

// The original job composer supported English and Chinese application goals.
// Bare titles also belong to this editor. Only an explicit verb changes the preparation choice.
function parseJobGoal(value) {
  const request=value.trim().replace(/[,，]?\s+(?:and then|and|then)\s+(?:find|draft|prepare|ask|reach out).*(?:referral|email|contact|employee|alumn).*/i,'')
    .replace(/[，,。]?\s*(?:再|然后)(?:帮我)?(?:找|写|联系|准备).*(?:内推|邮件|联系人|校友).*/,'');
  const apply=/^(?:please\s+)?(?:apply\b|prepare (?:an? )?applications?\b)|^(?:请帮我|帮我|请)?(?:在[\u3400-\u9fff]{2,5})?(?:申请|投递|投)/i;
  const search=/^(?:please\s+)?(?:find|recommend|show|search|view)\b|^(?:请帮我|帮我|请)?(?:在[\u3400-\u9fff]{2,5})?(?:推荐|找)/i;
  const verb=apply.test(request)?'apply':search.test(request)?'search':null;
  const url=request.match(/https?:\/\/[^\s)）]+/i)?.[0]?.replace(/[.,，。]$/,'');
  if (url) return {verb,url};

  let role,location,quantity;
  if (/[\u3400-\u9fff]/.test(request)) {
    const text=request.replace(/([一二两三四五六七八九十])(?=[个份])/g,w=>String(counts[w]));
    const city=text.match(/(?:在)?(纽约|旧金山|波士顿|远程|西雅图|洛杉矶|芝加哥|伦敦)/);
    const cities={纽约:'New York',旧金山:'San Francisco',波士顿:'Boston',远程:'Remote',西雅图:'Seattle',洛杉矶:'Los Angeles',芝加哥:'Chicago',伦敦:'London'};
    location=cities[city?.[1]]||'';
    quantity=text.match(/(\d+)\s*[个份]/)?.[1];
    role=text.replace(city?.[0]||'\0','').replace(/^(?:请帮我|帮我|请)?(?:推荐|找|申请|投递|投)(?:给我)?/,'')
      .replace(/\d+\s*[份个]?|岗位|工作|的/g,'').trim();
    for (const [cn,en] of [['软件工程','Software Engineering'],['数据分析','Data Analyst'],['金融','Finance'],['产品经理','Product Manager'],['实习',' Intern']]) role=role.replaceAll(cn,en);
  } else {
    const description=request.replace(/^(?:please\s+)?(?:apply(?:\s+(?:to|for))?|prepare (?:an? )?applications? for|find|show|recommend|search(?:\s+for)?|view)(?:\s+me)?\s+/i,'');
    const count=description.match(/^(?:up to\s+)?(\d+|one|two|three|four|five|six|seven|eight|nine|ten|a|an|some)\s+/i);
    quantity=count?.[1].toLowerCase();
    const parts=description.slice(count?.[0].length || 0).replace(/[.!?]+$/,'').split(/\s+(?:in|near)\s+/i);
    role=parts.shift().replace(/(?:^|\s+)(?:job openings?|jobs?|roles?|positions?|openings?)$/i,'').replace(/\binternships?\b/gi,'intern');
    location=parts.join(' in ').trim();
  }
  const limit=/^\d+$/.test(quantity)?Number(quantity):counts[quantity] ?? (quantity==='a' || quantity==='an'?1:3);
  return {verb,role:role.trim(),location,limit};
}

export async function applicationsPage(ctx) {
  const recent=await recentTasks(ctx,task=>task.kind==='web_application' || task.kind==='web_job_search');
  const editorKey='orbit.web.auto-apply-editor.'+ctx.owner;
  const requestKey='orbit.web.auto-apply-request.'+ctx.owner;
  const reuseKey='orbit.web.reuse-application.'+ctx.owner;
  const saved=readComposer(editorKey);
  const previous=await legacyJobRequest(ctx,requestKey);
  const previousBody=previous?.body;
  let firstTarget;
  try { firstTarget=JSON.parse(localStorage.getItem('orbit.web.apply-target.'+ctx.owner)); } catch {}
  const defaults=previousBody?.filters || firstTarget || profileJobFilters(ctx.profile);
  const canSearch=ctx.config.capabilities?.job_search?.status==='Integrated';
  const canPrepare=ctx.config.capabilities?.auto_fill?.status==='Integrated';
  const useExample=!saved && !previousBody && !defaults && canSearch && canPrepare;
  const initial=useExample ? parseJobGoal(example) : defaults;
  const role=input(saved?.role ?? initial?.role,{required:true,maxlength:120,placeholder:'e.g. Finance intern'});
  const place=input(saved?.location ?? initial?.location,{maxlength:100,placeholder:'Any location'});
  const limit=input(saved?.limit ?? initial?.limit ?? '3',{type:'number',min:1,max:10,step:1,required:true});
  const searchPrepare=canPrepare && (saved?.batch ?? (useExample || (!previousBody && Boolean(firstTarget)) || Boolean(previousBody?.filters && previousBody.prepareApplications)));
  const linkPrepare=canPrepare && (saved?.linkPrepare ?? (previousBody?.url ? previousBody.prepareApplications : true));
  const batch=input('',{type:'checkbox','aria-labelledby':'apply-option-title'});
  const searchFields=el('div',{class:'job-filters'},
    field('Job title',role),field('Location',place),field('Number of roles',limit));
  const optionTitle=el('span',{class:'apply-option-title',id:'apply-option-title'});
  const optionHelp=el('small',{id:'application-prepare-help',class:'apply-option-help'},
    'Orbit fills in your details. You review and submit on the employer’s site.');
  const preference=canPrepare ? el('label',{class:'apply-option'},
    el('span',{class:'apply-option-copy'},optionTitle,optionHelp),batch) : null;
  const searchTab=el('button',{type:'button'},'Search roles');
  const linkTab=el('button',{type:'button'},'Paste a job link');
  const choices=el('div',{class:'apply-modes',role:'group','aria-label':'Choose how to start'},searchTab,linkTab);

  function describeFilters(prepare) {
    const title=role.value.trim();
    if (!title) return '';
    return (prepare?'Apply to ':'Find ')+[limit.value,title,Number(limit.value)===1?'role':'roles'].filter(Boolean).join(' ')+
      (place.value.trim()?' in '+place.value.trim():'');
  }

  let mode=(saved ? saved.mode==='link' : Boolean(previousBody?.url)) ? 'link' : 'search';
  const searchGoal=saved?.goal || (useExample ? example : !saved && previousBody?.filters ? previousBody.goal : describeFilters(searchPrepare));
  const posting=saved?.url ?? previousBody?.url ?? '';
  const drafts={
    search:{text:searchGoal,prepare:searchPrepare,verb:saved?.searchVerb ?? parseJobGoal(searchGoal).verb},
    link:{text:posting,prepare:linkPrepare,verb:saved?.linkVerb ?? parseJobGoal(posting).verb}
  };
  const brief=area(drafts[mode].text,{id:'application-brief',rows:3,required:true});
  const label=el('label',{for:'application-brief'});
  const status=canSearch ? null : el('p',{class:'muted apply-status'},'Job search is unavailable in this workspace.');
  const details=el('div',{class:'apply-details'},searchFields,preference,status);
  const caption=document.createTextNode('');
  const submit=el('button',{class:'primary',type:'submit'},caption,el('span',{'aria-hidden':'true'},'→'));
  function validatedPosting() {
    const target=leverPostingUrl(parseJobGoal(brief.value).url || '');
    if (!target) {
      brief.setCustomValidity('Enter a link to a specific job on jobs.lever.co or jobs.eu.lever.co.');
      brief.reportValidity();
    }
    return target;
  }

  const saveGoal=action('Save goal',async()=>{
    if (!brief.reportValidity()) return;
    let value=brief.value.trim();
    if (mode==='link') {
      const target=validatedPosting();
      if (!target) return;
      value=(drafts.link.prepare?'Prepare application for ':'View job posting ')+target;
    } else if (drafts.search.prepare!==(parseJobGoal(value).verb==='apply')) {
      value=describeFilters(drafts.search.prepare);
    }
    if (value.length>500) throw Error('Save a goal of up to 500 characters.');
    await saveWorkspaceGoal(ctx,value);
  },true);
  const form=el('form',{id:'application-form',class:'native-task-editor','aria-labelledby':'application-title'},
    choices,el('div',{class:'native-task-part'},label,brief),details,
    el('div',{class:'native-task-actions'},saveGoal,submit));
  let busy=false;

  function remember() {
    writeComposer(editorKey,{
      mode,goal:drafts.search.text,role:role.value,location:place.value,limit:limit.value,url:drafts.link.text,
      batch:drafts.search.prepare,linkPrepare:drafts.link.prepare,searchVerb:drafts.search.verb,linkVerb:drafts.link.verb
    });
  }

  function update() {
    const fromLink=mode==='link';
    label.textContent=fromLink?'Lever job URL':'Your task';
    brief.placeholder=fromLink?'https://jobs.lever.co/…':example;
    brief.maxLength=fromLink?700:500;
    brief.disabled=busy || !canSearch;
    searchTab.setAttribute('aria-pressed',String(!fromLink));
    linkTab.setAttribute('aria-pressed',String(fromLink));
    searchTab.disabled=linkTab.disabled=busy;
    searchFields.hidden=fromLink;
    details.hidden=fromLink && !preference && !status;
    batch.checked=drafts[mode].prepare;
    batch.disabled=busy || !canSearch;
    optionTitle.textContent=fromLink?'Autofill this application':'Autofill applications';
    optionHelp.hidden=!canSearch || !batch.checked;
    if (optionHelp.hidden) batch.removeAttribute('aria-describedby');
    else batch.setAttribute('aria-describedby',optionHelp.id);
    role.setCustomValidity(role.value.trim().length>120?'Enter a job title of up to 120 characters.':'');
    place.setCustomValidity(place.value.trim().length>100?'Enter a location of up to 100 characters.':'');
    for (const control of [role,place,limit]) control.disabled=fromLink || busy || !canSearch;
    saveGoal.disabled=busy || !brief.value.trim();
    submit.disabled=busy || !canSearch || !brief.value.trim();
    submit.setAttribute('aria-busy',String(busy));
    if (fromLink) caption.textContent=batch.checked ? 'Prepare application' : 'View posting';
    else caption.textContent=canPrepare && batch.checked ? 'Prepare applications' : 'Find matching roles';
  }

  function select(nextMode) {
    if (mode===nextMode || busy) return;
    mode=nextMode;
    brief.value=drafts[mode].text;
    brief.setCustomValidity('');
    announce('');
    update();
    remember();
    brief.focus();
  }

  function readGoal(value) {
    const parsed=parseJobGoal(value);
    if (parsed.url && mode==='search') {
      drafts.link.prepare=drafts.search.prepare;
      drafts.link.verb=drafts.search.verb;
      mode='link';
    }
    const draft=drafts[mode];
    draft.text=value;
    // A new explicit verb changes the requested operation. Editing other words keeps a manual override.
    if (parsed.verb && parsed.verb!==draft.verb) {
      draft.verb=parsed.verb;
      draft.prepare=canPrepare && parsed.verb==='apply';
    }
    if (mode==='search') {
      role.value=parsed.role;
      place.value=parsed.location;
      limit.value=String(parsed.limit);
    }
  }

  searchTab.addEventListener('click',()=>select('search'));
  linkTab.addEventListener('click',()=>select('link'));
  batch.addEventListener('change',()=>{
    drafts[mode].prepare=batch.checked;
    update();
    remember();
  });
  form.addEventListener('input',event=>{
    if (event.target===batch) return;
    event.target.setCustomValidity('');
    if (event.target===brief) readGoal(brief.value);
    else {
      drafts.search.text=describeFilters(drafts.search.prepare);
      drafts.search.verb=parseJobGoal(drafts.search.text).verb;
      brief.value=drafts.search.text;
    }
    update();
    remember();
  });
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if (submit.disabled || !form.reportValidity()) return;
    const prepareApplications=drafts[mode].prepare;
    let body;
    if (mode==='link') {
      const target=validatedPosting();
      if (!target) return;
      body={goal:(prepareApplications?'Prepare application for ':'View job posting ')+target,url:target,prepareApplications};
    } else {
      const filters={role:role.value.trim(),location:place.value.trim(),limit:limit.valueAsNumber};
      const goal=(prepareApplications?'Prepare applications for ':'Search for ')+filters.role+(filters.location?' in '+filters.location:'');
      body={goal,filters,prepareApplications};
    }
    remember();
    announce('');
    busy=true;
    update();
    try {
      // The old request ID is bound to its original goal and posting URL on the server.
      // Replay that exact body when the user retries the same selection after upgrading.
      const retryPrevious=previousBody?.prepareApplications===body.prepareApplications &&
        (body.url ? body.url===leverPostingUrl(previousBody.url) :
          previousBody.filters?.role===body.filters.role && previousBody.filters.location===body.filters.location &&
          previousBody.filters.limit===body.filters.limit);
      const id=retryPrevious
        ? await requestJobSearch(ctx,previousBody,previous.key)
        : await requestJobSearch(ctx,body,requestKey);
      if (id && !ctx.signal.aborted) {
        clearComposer(editorKey);
        location.hash='task/'+encodeURIComponent(id);
      }
    } catch (error) {
      if (!ctx.signal.aborted) announce(error.message,true);
    } finally {
      busy=false;
      update();
    }
  });
  const reused=sessionStorage.getItem(reuseKey);
  if (reused && !ctx.signal.aborted) {
    mode='search';
    drafts.search.verb=null;
    drafts.search.prepare=false;
    brief.value=reused;
    readGoal(reused);
    remember();
    sessionStorage.removeItem(reuseKey);
  }
  update();

  const activity=recent.length ? el('section',{class:'native-recent','aria-label':'Recent applications and searches'},
    el('header',{},el('h2',{},'Pick up where you left off'),link('View history ↗','#history')),
    el('div',{class:'native-task-list'},...recent.map(taskRow))) : null;
  return el('div',{class:'outreach-home applications-page'},
    el('header',{class:'native-task-intro'},
      el('orbit-native-orb',{size:132,state:'idle',class:'nt-brand-mark brand-original-orbit','aria-hidden':'true'}),
      el('h1',{id:'application-title'},'Which role would you like to apply to?'),
      el('p',{},'Search employer job boards or paste a Lever posting.')),
    form,el('nav',{class:'apply-setup-links','aria-label':'Application setup'},
      link('Application setup','#details/auto-apply'),link('Connect Chrome','#settings/auto-apply/chrome')),activity,
    ctx.config.releaseId?savedApplications(ctx):null);
}


// Primary Web product: applications are chosen and opened by the person.
// The legacy job-search composer remains reachable through /app/#jobs.
export async function chromeApplicationsPage(ctx) {
  const recent=await recentTasks(ctx,task=>task.kind==='web_application' || task.kind==='web_job_search');
  const saved=ctx.config.releaseId || ctx.config.storeExtensionId ? savedApplications(ctx) : null;
  if(saved){saved.open=true; queueMicrotask(()=>saved.dispatchEvent(new Event('toggle')));}
  return el('div',{class:'outreach-home applications-page chrome-applications-primary'},
    el('header',{class:'native-task-intro'},
      el('orbit-native-orb',{size:96,state:'idle',class:'nt-brand-mark brand-original-orbit','aria-hidden':'true'}),
      el('h1',{},'Auto Apply'),
      el('p',{},'You find the job. Orbit fills the application.')),
    el('section',{class:'native-task-editor chrome-start-card'},
      el('div',{class:'native-task-part'},
        el('h2',{},'Apply on the employer’s website'),
        el('ol',{},el('li',{},'Open the job application you want to complete.'),
          el('li',{},'Open Orbit in Chrome and start Autopilot.'),
          el('li',{},'Review your answers and click Submit yourself.')),
        el('div',{class:'actions'},link('Connect Chrome','#settings/auto-apply/chrome','primary'),link('Edit application profile','#profile','secondary')),
        el('p',{class:'native-task-assurance'},'Autopilot support depends on your installed extension and the employer site.'))),
    saved,
    el('section',{class:'native-recent','aria-label':'Application task history'},
      el('header',{},el('h2',{},'Recent application tasks'),link('View history ↗','#history')),
      recent.length?el('div',{class:'native-task-list'},...recent.map(taskRow)):el('p',{},'No application tasks yet.')),
    el('details',{class:'native-recent'},el('summary',{},'Other application tools'),
      el('p',{},'The earlier job-search and link workflow remains available for supported job boards.'),link('Open job search','#jobs')));
}
