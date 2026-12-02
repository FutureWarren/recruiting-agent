import { legacyJobRequest, leverPostingUrl, profileJobFilters, requestJobSearch } from './jobs.js';
import { recentTasks, taskRow } from './tasks.js';
import { announce, el, field, input, link, muted } from './ui.js';

export async function applicationsPage(ctx) {
  const recent=await recentTasks(ctx,task=>task.kind==='web_application' || task.kind==='web_job_search');
  const editorKey='orbit.web.auto-apply-editor.'+ctx.owner;
  const requestKey='orbit.web.auto-apply-request.'+ctx.owner;
  let saved;
  try { saved=JSON.parse(sessionStorage.getItem(editorKey)); } catch {}
  const previous=legacyJobRequest(ctx.owner);
  const previousBody=previous?.body;
  const defaults=previousBody?.filters || profileJobFilters(ctx.profile);

  const canSearch=ctx.config.capabilities?.job_search?.status==='Integrated';
  const canPrepare=ctx.config.capabilities?.auto_fill?.status==='Integrated';
  const role=input(saved?.role ?? defaults?.role,{required:true,maxlength:120,placeholder:'e.g. Finance intern'});
  const place=input(saved?.location ?? defaults?.location,{maxlength:100,placeholder:'Any location'});
  const limit=input(saved?.limit ?? defaults?.limit ?? '3',{type:'number',min:1,max:10,step:1,required:true});
  const url=input(saved?.url ?? previousBody?.url,{type:'url',required:true,maxlength:700,placeholder:'https://jobs.lever.co/…'});
  const batch=input('',{type:'checkbox',checked:canPrepare && (saved?.batch ?? Boolean(previousBody?.filters && previousBody.prepareApplications))});
  const searchFields=el('div',{},
    el('div',{class:'feature-inputs'},
      field('Role or title keywords',role),field('Location',place),field('Number of roles',limit)),
    canPrepare ? el('label',{class:'check'},batch,' Prepare applications for matching roles') : null);
  const linkFields=el('div',{class:'feature-inputs'},field('Lever job URL',url));
  const hint=muted('');
  const submit=el('button',{class:'primary',type:'submit'});
  const searchTab=el('button',{type:'button'},'Search roles');
  const linkTab=el('button',{type:'button'},'Paste a job link');
  const form=el('form',{class:'feature-panel','aria-labelledby':'application-start'},
    el('h2',{id:'application-start'},'Start an application'),
    el('div',{class:'feature-tabs',role:'group','aria-label':'Choose how to start'},searchTab,linkTab),
    searchFields,linkFields,hint,el('div',{class:'feature-actions'},submit));
  let mode=saved ? saved.mode : previousBody?.url ? 'link' : 'search';
  let busy=false;

  function remember() {
    sessionStorage.setItem(editorKey,JSON.stringify({
      mode,role:role.value,location:place.value,limit:limit.value,url:url.value,batch:batch.checked
    }));
  }

  function update() {
    const fromLink=mode==='link';
    searchTab.setAttribute('aria-pressed',String(!fromLink));
    linkTab.setAttribute('aria-pressed',String(fromLink));
    searchTab.disabled=linkTab.disabled=busy;
    searchFields.hidden=fromLink;
    linkFields.hidden=!fromLink;
    for (const control of [role,place,limit,batch]) control.disabled=fromLink || busy || !canSearch;
    url.disabled=!fromLink || busy || !canSearch;
    submit.disabled=busy || !canSearch;
    submit.setAttribute('aria-busy',String(busy));
    if (!canSearch) hint.textContent='Job search is unavailable in this workspace.';
    else if (fromLink || batch.checked) hint.textContent=canPrepare
      ? 'Review the filled form in your authorized Chrome tab before submitting.'
      : 'Orbit checks the posting on the employer’s Lever board.';
    else hint.textContent='Orbit searches published employer boards for this job title and location.';
    if (fromLink) submit.textContent=canPrepare ? 'Prepare application' : 'View posting';
    else submit.textContent=canPrepare && batch.checked ? 'Prepare matching applications' : 'Find matching roles';
  }

  function select(nextMode) {
    if (mode===nextMode || busy) return;
    mode=nextMode;
    announce('');
    update();
    remember();
  }
  searchTab.addEventListener('click',()=>select('search'));
  linkTab.addEventListener('click',()=>select('link'));
  form.addEventListener('input',event=>{
    event.target.setCustomValidity('');
    if (event.target===batch) update();
    remember();
  });
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if (busy || !canSearch || !form.reportValidity()) return;
    const prepareApplications=canPrepare && (mode==='link' || batch.checked);
    let body;
    if (mode==='link') {
      const target=leverPostingUrl(url.value);
      if (!target) {
        url.setCustomValidity('Enter a link to a specific job on jobs.lever.co or jobs.eu.lever.co.');
        url.reportValidity();
        return;
      }
      body={goal:(prepareApplications?'Prepare application for ':'View job posting ')+target,url:target,prepareApplications};
    } else {
      const filters={role:role.value.trim(),location:place.value.trim(),limit:limit.valueAsNumber};
      if (!filters.role) {
        role.setCustomValidity('Enter a role or job title.');
        role.reportValidity();
        return;
      }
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
        sessionStorage.removeItem(editorKey);
        location.hash='task/'+encodeURIComponent(id);
      }
    } catch (error) {
      if (!ctx.signal.aborted) announce(error.message,true);
    } finally {
      busy=false;
      update();
    }
  });
  update();

  const activity=el('section',{class:'feature-panel feature-recent','aria-labelledby':'application-activity'},
    el('h2',{id:'application-activity'},'Recent applications and searches'),
    ...(recent.length ? recent.map(taskRow) : [muted('Your searches and applications will appear here.')]),
    link('View task history','#history'));
  return el('div',{class:'feature-page applications-page'},
    el('header',{class:'feature-intro'},el('h1',{},'Auto Apply'),
      el('p',{},'Find openings, review applications, and follow up after an employer confirms your submission.')),
    el('div',{class:'feature-layout'},form,activity));
}
