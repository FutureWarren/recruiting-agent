import { api } from './api.js';
import { recentActivity } from './tasks.js';
import { el, field, input, link, muted } from './ui.js';
import { openRoles } from './job-board.js';
import { applyPicks } from './apply-picks.js';
import { savedApplications } from './saved-applications.js';
import { leverPostingUrl, profileJobFilters, requestJobSearch } from './jobs.js';
import { readComposer, writeComposer } from './composer-draft.js';
import { readFirstRun } from './first-run.js';
import { validTaskId } from './task-return.js';

const canSearch=ctx=>ctx.config.capabilities?.job_search?.status==='Integrated';

export function chromeApplicationsPage(ctx) {
  const {section}=recentActivity(ctx,{label:'Application task history',title:'Recent applications',
    matches:task=>task.kind==='web_application',empty:'No applications yet. Find saved jobs in the Chrome Tracker.'});
  const saved=ctx.config.releaseId || ctx.config.storeExtensionId ? savedApplications(ctx) : null;
  const resume=el('span',{class:'muted',role:'status'},saved?'Checking your résumé…':'Review your application details');
  async function checkResume(){
    if(!saved)return;
    // A file on the account says nothing about Chrome readiness or submission.
    try{
      const {resume:file}=await api('/api/profile/resume',{signal:ctx.signal});
      resume.textContent=file?.filename?'On file · '+file.filename:'Add a résumé or enter your details';
    }catch{
      if(!ctx.signal.aborted)resume.textContent='Couldn’t check your résumé. Open your profile to try again.';
    }
  }
  const setup=el('button',{type:'button','data-apply-tutorial':''});
  const practice=el('a',{href:'#demo-application',target:'_blank',rel:'noopener noreferrer'},'Try practice application');
  const profile=link('Your profile','#profile/application');
  const options=el('ul',{class:'apply-options',role:'list'});
  const intro=el('h2',{});
  const detail=el('p',{class:'muted'});
  const main=el('li',{class:'apply-next'},el('div',{},intro,detail));
  const alternative=el('span',{class:'muted'}),trial=el('span',{class:'muted'},'No application is submitted');
  const choose=el('button',{type:'button',class:'primary',onclick:()=>board.node.scrollIntoView({behavior:'smooth'})},'Choose roles');
  function option(control,description,id){
    description.id=id;
    control.setAttribute('aria-label',control.textContent);
    control.setAttribute('aria-describedby',id);
    control.append(description);
    return el('li',{class:'apply-option'},control);
  }
  const profileOption=option(profile,resume,'apply-resume');
  const practiceOption=option(practice,trial,'apply-practice');
  let lastCompleted;
  function updateGuide(){
    const tutorial=readFirstRun(ctx,'apply-tutorial');
    const completed=tutorial.completed===true;
    if(!completed)setup.textContent=tutorial.step>0?'Continue setup':'Set up Apply';
    // Saved progress selects a next step. Only the guide checks the live Chrome grant.
    intro.textContent=completed?'Choose roles, Orbit fills them in':tutorial.step>0?'Finish setting up Chrome':'Set up Orbit for Chrome';
    detail.textContent=completed?'Tick them in the role list. Or open any role in Chrome and choose Apply in the Orbit extension.':
      'Connect the extension to reuse your answers across forms.';
    if(completed===lastCompleted)return;
    lastCompleted=completed;
    if(completed)setup.textContent='Review setup';
    const primary=completed?choose:setup;
    choose.remove();
    setup.className=completed?'':'primary';
    setup.removeAttribute('aria-describedby');
    setup.removeAttribute('aria-label');
    alternative.textContent='Chrome and private answers';
    // Keep the original nodes and listeners as the primary action changes.
    main.append(primary);
    options.replaceChildren(main,profileOption,...(completed?[option(setup,alternative,'apply-alternative')]:[]),practiceOption);
  }
  updateGuide();
  void checkResume();
  window.addEventListener('orbit:apply-guide',()=>{updateGuide();void checkResume();},{signal:ctx.signal});
  const board=openRoles(ctx,{setup:()=>setup.click()});
  const part=(eyebrow,title,...content)=>el('div',{class:'apply-part'},el('header',{class:'insight-header'},
    el('div',{},el('span',{class:'insight-eyebrow'},eyebrow),el('h2',{},title))),...content);
  // Applications under way come first on the page; otherwise the map does.
  const top=el('div',{class:'apply-under-way'}),place=el('div',{});
  place.append(board.queue.node);
  function arrange(){
    const home=board.queue.active()?top:place,node=board.queue.node;
    // Never moved from under the person's hands.
    if(node.parentNode!==home && !node.contains(document.activeElement))home.append(node);
  }
  board.queue.watch(arrange);
  const picks=ctx.config.nextStepEnabled===true?applyPicks(ctx,board.queue,{changed:board.reload}):null;
  return el('div',{class:'network-page contacts-list applications-page chrome-applications-primary'},
    el('header',{class:'network-page-top'},el('div',{class:'page-title'},el('h1',{},'Apply'),
      el('p',{},'See who is hiring. Orbit fills in the application, you review and submit it.'))),
    top,picks,board.map,
    part('AUTO APPLY','Let Orbit fill in the form.',
      el('section',{class:'chrome-start-card native-task-editor','aria-label':'Apply with Orbit'},options),place),
    part('ROLE LIST','Every role, in one sheet.',board.node),
    canSearch(ctx)?el('p',{class:'apply-discovery'},'Looking for a role? ',link('Search employer job boards','#job-search')):null,
    section,saved);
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
