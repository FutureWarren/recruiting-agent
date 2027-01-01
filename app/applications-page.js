import { recentActivity } from './tasks.js';
import { el, field, input, link, muted } from './ui.js';
import { openRoles } from './job-board.js';
import { applyRun, applyStrip } from './apply-run.js';
import { setUpApply } from './apply-ready.js';
import { applyAnswers } from './apply-answers.js';
import { savedApplications } from './saved-applications.js';
import { leverPostingUrl, profileJobFilters, requestJobSearch } from './jobs.js';
import { readComposer, writeComposer } from './composer-draft.js';
import { validTaskId } from './task-return.js';

const canSearch=ctx=>ctx.config.capabilities?.job_search?.status==='Integrated';

export function chromeApplicationsPage(ctx) {
  const {section}=recentActivity(ctx,{label:'Application task history',title:'Recent applications',
    matches:task=>task.kind==='web_application',empty:'No applications yet. Find saved jobs in the Chrome Tracker.'});
  const saved=ctx.config.releaseId || ctx.config.storeExtensionId ? savedApplications(ctx) : null;
  const board=openRoles(ctx,{setup:()=>void setUpApply(ctx,'the roles you chose')}),queue=board.queue;
  const part=(eyebrow,title,...content)=>el('div',{class:'apply-part'},el('header',{class:'insight-header'},
    el('div',{},el('span',{class:'insight-eyebrow'},eyebrow),el('h2',{},title))),...content);
  // Two views of one page, like Outreach: choosing roles, and Orbit at work on them.
  const page=el('div',{}),run=applyRun(ctx,queue,{back:()=>show('choose')});
  // Where the answers Orbit fills in can be seen and changed.
  const open=el('small',{}),answers=ctx.config.extensionId?el('a',{class:'apply-answers-link',href:'#settings/apply'},'Your answers for forms',open):null;
  if(answers)void applyAnswers(ctx).then(state=>{if(state.ready && state.open)open.textContent=state.open+(state.open===1?' is':' are')+' still open';},()=>{});
  const choose=[el('header',{class:'network-page-top'},el('div',{class:'page-title'},el('h1',{tabindex:'-1'},'Apply'),
      el('p',{},'Choose where to apply. Orbit fills in the form, you review and submit it.')),answers),
    board.map,part('ROLE LIST','Every role, in one sheet.',applyStrip(queue,()=>show('run')),board.node),
    canSearch(ctx)?el('p',{class:'apply-discovery'},'Looking for a role? ',link('Search employer job boards','#job-search')):null,
    section,saved].filter(Boolean);
  let view='',known=null;
  function show(next,moved=true){
    if(view===next)return;
    view=next;
    page.className=next==='run'?'outreach-task email-goal apply-run':'network-page contacts-list applications-page chrome-applications-primary';
    if(next==='run'){page.dataset.product='outreach';run.fresh();}else delete page.dataset.product;
    page.replaceChildren(...(next==='run'?run.nodes:choose));
    if(!moved)return;
    window.scrollTo(0,0);
    if(next==='run')run.focus();else page.querySelector('h1').focus({preventScroll:true});
  }
  // Apply opens on the map. Work started from the sheet can still open its progress view.
  function follow(){
    const scopes=new Set(queue.jobs().map(job=>job.scope+' '+job.from));
    const added=known && [...scopes].some(scope=>!known.has(scope));
    known=scopes;
    if(added)show('run');
  }
  show('choose',false);
  void queue.checked.then(()=>{if(!ctx.signal.aborted){follow();queue.watch(follow);}});
  window.addEventListener('orbit:apply-run',()=>show('run'),{signal:ctx.signal});
  return page;
}

// Secondary entry only for workspaces advertising their existing jobs.search
// operation. Search never opts into preparing an application.
export function jobSearchPage(ctx){
  const title=el('header',{class:'native-task-intro'},
    el('orbit-native-orb',{size:104,state:'idle','aria-hidden':'true'}),
    el('h1',{},'Search employer job boards'),el('p',{},'Find a role on Lever or open a specific posting.'));
  const page=el('div',{class:'outreach-home job-search-page'},link('← Apply','#auto-apply','apply-back'),title);
  if(!canSearch(ctx)){
    page.append(muted('Job search isn’t available in this workspace. You can still open an employer form in Chrome.'));
    return page;
  }
  const key='orbit.web.job-search.'+ctx.owner;
  const draft=readComposer(key) || profileJobFilters(ctx.profile) || {};
  const role=input(draft.role,{required:true,maxlength:120,placeholder:'Product designer'});
  const place=input(draft.location,{maxlength:100,placeholder:'Any location'});
  const limit=input(draft.limit || '3',{type:'number',min:1,max:10,step:1,required:true});
  const posting=input(draft.url,{type:'url',required:true,maxlength:700,placeholder:'https://jobs.lever.co/…'});
  const fields=el('div',{class:'job-filters'},field('Job title',role),field('Location',place),field('Number of roles',limit));
  const urlField=field('Lever job URL',posting);
  const chooseFilters=el('button',{type:'button'},'Search roles');
  const choosePosting=el('button',{type:'button'},'Paste a job link');
  const submit=el('button',{type:'submit',class:'primary'});
  const status=el('div',{role:'status',class:'task-inline-error'});
  const form=el('form',{class:'native-task-editor'},
    el('div',{class:'native-task-part'},
      el('div',{class:'job-method',role:'group','aria-label':'Search method'},chooseFilters,choosePosting),
      fields,urlField,status),el('div',{class:'native-task-actions'},muted('Searching won’t fill or submit an application.'),submit));
  let byLink=draft.byLink===true,busy=false;
  const remember=()=>writeComposer(key,{role:role.value,location:place.value,limit:limit.value,url:posting.value,byLink});
  function update(){
    chooseFilters.setAttribute('aria-pressed',String(!byLink));
    choosePosting.setAttribute('aria-pressed',String(byLink));
    chooseFilters.disabled=choosePosting.disabled=submit.disabled=busy;
    fields.hidden=byLink;urlField.hidden=!byLink;
    role.disabled=place.disabled=limit.disabled=byLink || busy;
    posting.disabled=!byLink || busy;
    submit.textContent=busy?'Checking job boards…':byLink?'View posting':'Find matching roles';
    form.setAttribute('aria-busy',String(busy));
  }
  for(const button of [chooseFilters,choosePosting])button.addEventListener('click',()=>{
    byLink=button===choosePosting;
    status.textContent='';update();remember();(byLink?posting:role).focus();
  });
  form.addEventListener('input',event=>{event.target.setCustomValidity('');remember();});
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(busy)return;
    const url=leverPostingUrl(posting.value);
    if(byLink && !url){
      posting.setCustomValidity('Enter a specific posting from jobs.lever.co or jobs.eu.lever.co.');
      posting.reportValidity();return;
    }
    const filters={role:role.value.trim(),location:place.value.trim(),limit:Number(limit.value)};
    if(!byLink && !filters.role){role.setCustomValidity('Enter a job title.');role.reportValidity();return;}
    const body=byLink?{goal:'View job posting '+url,url}:{goal:'Find '+filters.role+(filters.location?' in '+filters.location:''),filters};
    busy=true;status.textContent='';update();
    try{
      const id=await requestJobSearch(ctx,{...body,prepareApplications:false},'orbit.web.auto-apply-request.'+ctx.owner);
      if(ctx.signal.aborted)return;
      if(!validTaskId(id))throw Error('Orbit couldn’t confirm this search. Check your task history before trying again.');
      location.hash='task/'+id;
    }catch(error){
      if(!ctx.signal.aborted)status.replaceChildren(error.message,' ',link('Check task history','#history'));
    }finally{busy=false;update();}
  });
  update();
  const {section}=recentActivity(ctx,{label:'Recent job searches',title:'Recent job searches',
    matches:task=>task.kind==='web_job_search',empty:'Your saved job searches will appear here.'});
  page.append(form,section);
  return page;
}
