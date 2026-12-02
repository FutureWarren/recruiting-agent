import { legacyJobRequest, leverPostingUrl, profileJobFilters, requestJobSearch } from './jobs.js';
import { saveWorkspaceGoal } from './saved-goals.js';
import { recentTasks, taskRow } from './tasks.js';
import { action, announce, area, el, field, input, link, muted } from './ui.js';

const example='Apply to one software engineer role';
const counts=['one','two','three','four','five','six','seven','eight','nine','ten'];

function filtersFromGoal(value) {
  const description=value.trim().replace(/[.!?]+$/,'')
    .replace(/^(?:please\s+)?(?:apply\s+(?:to|for)|prepare applications? for|find|show|recommend|search(?:\s+for)?)(?:\s+me)?\s+/i,'');
  const count=description.match(/^(?:up to\s+)?(\d+|one|two|three|four|five|six|seven|eight|nine|ten|a|an)\s+/i);
  const [title,...places]=description.slice(count?.[0].length || 0).split(/\s+(?:in|near)\s+/i);
  const quantity=count?.[1].toLowerCase();
  return {
    role:title.replace(/(?:^|\s+)(?:job openings?|jobs?|roles?|positions?|openings?)$/i,'').replace(/\binternships?\b/gi,'intern').trim(),
    location:places.join(' in ').trim(),
    limit:quantity ? (/^\d+$/.test(quantity) ? Number(quantity) : Math.max(1,counts.indexOf(quantity)+1)) : 3
  };
}

export async function applicationsPage(ctx) {
  const recent=await recentTasks(ctx,task=>task.kind==='web_application' || task.kind==='web_job_search');
  const editorKey='orbit.web.auto-apply-editor.'+ctx.owner;
  const requestKey='orbit.web.auto-apply-request.'+ctx.owner;
  const reuseKey='orbit.web.reuse-application.'+ctx.owner;
  let saved;
  try { saved=JSON.parse(sessionStorage.getItem(editorKey)); } catch {}
  const previous=legacyJobRequest(ctx.owner);
  const previousBody=previous?.body;
  const defaults=previousBody?.filters || profileJobFilters(ctx.profile);
  const canSearch=ctx.config.capabilities?.job_search?.status==='Integrated';
  const canPrepare=ctx.config.capabilities?.auto_fill?.status==='Integrated';
  const useExample=!saved && !previousBody && !defaults && canSearch && canPrepare;
  const initial=useExample ? filtersFromGoal(example) : defaults;
  const role=input(saved?.role ?? initial?.role,{required:true,maxlength:120,placeholder:'e.g. Finance intern'});
  const place=input(saved?.location ?? initial?.location,{maxlength:100,placeholder:'Any location'});
  const limit=input(saved?.limit ?? initial?.limit ?? '3',{type:'number',min:1,max:10,step:1,required:true});
  const batch=input('',{type:'checkbox',checked:canPrepare && (saved?.batch ?? (useExample || Boolean(previousBody?.filters && previousBody.prepareApplications)))});
  const searchFields=el('div',{class:'job-filters'},
    field('Role or title keywords',role),field('Location',place),field('Number of roles',limit));
  const preference=canPrepare ? el('div',{class:'outreach-option'},
    el('label',{class:'check'},batch,' Prepare applications for matching roles')) : null;
  const searchTab=el('button',{type:'button'},'Search roles');
  const linkTab=el('button',{type:'button'},'Paste a job link');
  const choices=el('div',{class:'native-examples',role:'group','aria-label':'Choose how to start'},searchTab,linkTab);

  function describeFilters() {
    const title=role.value.trim();
    if (!title) return '';
    return (batch.checked?'Apply to ':'Find ')+[limit.value,title,Number(limit.value)===1?'role':'roles'].filter(Boolean).join(' ')+
      (place.value.trim()?' in '+place.value.trim():'');
  }

  let mode=(saved ? saved.mode==='link' : Boolean(previousBody?.url)) ? 'link' : 'search';
  let searchGoal=saved?.goal ?? (useExample ? example : previousBody?.filters ? previousBody.goal : describeFilters());
  let posting=saved?.url ?? previousBody?.url ?? '';
  const brief=area(mode==='link'?posting:searchGoal,{id:'application-brief',rows:3,required:true});
  const label=el('label',{for:'application-brief'});
  const hint=muted('');
  const caption=document.createTextNode('');
  const submit=el('button',{class:'primary',type:'submit'},caption,el('span',{'aria-hidden':'true'},'→'));
  const saveGoal=action('Save goal',async()=>{
    if (brief.reportValidity()) await saveWorkspaceGoal(ctx,brief.value.trim());
  },true);
  const form=el('form',{class:'native-task-editor','aria-labelledby':'application-title'},
    el('div',{class:'native-task-part'},label,brief),
    el('div',{class:'native-task-settings'},searchFields,hint,preference),
    el('div',{class:'native-task-actions'},saveGoal,submit));
  let busy=false;

  function remember() {
    sessionStorage.setItem(editorKey,JSON.stringify({
      mode,goal:searchGoal,role:role.value,location:place.value,limit:limit.value,url:posting,batch:batch.checked
    }));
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
    if (preference) preference.hidden=fromLink;
    role.setCustomValidity(role.value.trim().length>120?'Enter a job title of up to 120 characters.':'');
    place.setCustomValidity(place.value.trim().length>100?'Enter a location of up to 100 characters.':'');
    for (const control of [role,place,limit,batch]) control.disabled=fromLink || busy || !canSearch;
    saveGoal.disabled=busy || !brief.value.trim();
    submit.disabled=busy || !canSearch || !brief.value.trim();
    submit.setAttribute('aria-busy',String(busy));
    if (!canSearch) hint.textContent='Job search is unavailable in this workspace.';
    else if (fromLink) hint.textContent='Orbit checks this posting on the employer’s Lever board.';
    else hint.textContent='Orbit checks published employer boards for these title and location terms.';
    if (canSearch && canPrepare && (fromLink || batch.checked)) {
      hint.textContent+=' Orbit fills your contact details and adds your saved résumé when supported. You review each form and complete any employer verification.';
    }
    if (fromLink) caption.textContent=canPrepare ? 'Prepare application' : 'View posting';
    else caption.textContent=canPrepare && batch.checked ? 'Prepare matching applications' : 'Find matching roles';
  }

  function select(nextMode) {
    if (mode===nextMode || busy) return;
    mode=nextMode;
    brief.value=mode==='link'?posting:searchGoal;
    brief.setCustomValidity('');
    announce('');
    update();
    remember();
    brief.focus();
  }

  function readGoal(value) {
    // A posting pasted into the main editor uses the same validated link operation as the link tab.
    const url=value.match(/https?:\/\/[^\s)）]+/i)?.[0]?.replace(/[.,，。]$/,'');
    if (url) {
      mode='link';
      posting=url;
      brief.value=url;
      return;
    }
    searchGoal=value;
    const filters=filtersFromGoal(value);
    role.value=filters.role;
    place.value=filters.location;
    limit.value=String(filters.limit);
  }

  searchTab.addEventListener('click',()=>select('search'));
  linkTab.addEventListener('click',()=>select('link'));
  form.addEventListener('input',event=>{
    event.target.setCustomValidity('');
    if (event.target===brief) {
      if (mode==='link') posting=brief.value;
      else readGoal(brief.value);
    } else {
      searchGoal=describeFilters();
      brief.value=searchGoal;
    }
    update();
    remember();
  });
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if (submit.disabled || !form.reportValidity()) return;
    const prepareApplications=canPrepare && (mode==='link' || batch.checked);
    let body;
    if (mode==='link') {
      const target=leverPostingUrl(brief.value);
      if (!target) {
        brief.setCustomValidity('Enter a link to a specific job on jobs.lever.co or jobs.eu.lever.co.');
        brief.reportValidity();
        return;
      }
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
  const reused=sessionStorage.getItem(reuseKey);
  if (reused && !ctx.signal.aborted) {
    mode='search';
    batch.checked=canPrepare && /^(?:please\s+)?(?:apply|prepare applications?)\b/i.test(reused);
    brief.value=reused;
    readGoal(reused);
    remember();
    sessionStorage.removeItem(reuseKey);
  }
  update();

  const activity=el('section',{class:'native-recent','aria-label':'Recent applications and searches'},
    el('header',{},el('h2',{},'Pick up where you left off'),link('View history ↗','#history')),
    recent.length ? el('div',{class:'native-task-list'},...recent.map(taskRow)) : muted('Your searches and applications will appear here.'));
  return el('div',{class:'outreach-home applications-page'},
    el('header',{class:'native-task-intro'},
      el('orbit-native-orb',{size:132,state:'idle',class:'nt-brand-mark brand-original-orbit','aria-hidden':'true'}),
      el('h1',{id:'application-title'},'Which role would you like to apply to?'),
      el('p',{},'Paste a Lever posting or describe the role and location. You review the employer form before submission.')),
    choices,form,activity);
}
