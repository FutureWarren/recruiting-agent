import { api } from './api.js';
import { recentActivity } from './tasks.js';
import { el, field, input, link, muted } from './ui.js';
import { savedApplications } from './saved-applications.js';
import { leverPostingUrl, profileJobFilters, requestJobSearch } from './jobs.js';
import { readComposer, writeComposer } from './composer-draft.js';
import { readFirstRun } from './first-run.js';
import { validTaskId } from './task-return.js';

const canSearch=ctx=>ctx.config.capabilities?.job_search?.status==='Integrated';

export function chromeApplicationsPage(ctx) {
  const {section}=recentActivity(ctx,{label:'Application task history',title:'Recent applications',
    matches:task=>task.kind==='web_application',empty:'No application tasks yet. Jobs saved from Chrome appear separately in the Tracker.'});
  const saved=ctx.config.releaseId || ctx.config.storeExtensionId ? savedApplications(ctx) : null;
  const resume=el('p',{class:'muted',role:'status'},'Use your résumé to fill missing details, then review them.');
  if(saved){
    // A file on the account says nothing about Chrome readiness or submission.
    api('/api/profile/resume',{signal:ctx.signal}).then(result=>{
      if(ctx.signal.aborted)return;
      if(result.resume?.filename)resume.textContent='On file · '+result.resume.filename;
      else if(result.resume===null)resume.textContent='Upload a résumé or enter your details by hand.';
    }).catch(()=>{
      if(!ctx.signal.aborted)resume.textContent='Couldn’t check your résumé. Open your profile to try again.';
    });
  }
  const step=(title,detail,control)=>el('li',{},el('div',{},el('h2',{},title),detail),control);
  const setup=el('button',{type:'button','data-apply-tutorial':''});
  const practice=el('a',{href:'#demo-application',target:'_blank',rel:'noopener noreferrer'},'Try practice application');
  function updateGuide(){
    const tutorial=readFirstRun(ctx,'apply-tutorial');
    setup.textContent=tutorial.completed?'Review setup':tutorial.step>0?'Continue setup':'Set up Auto Apply';
    setup.className=tutorial.completed?'secondary':'primary';
    practice.className=tutorial.completed?'primary':'secondary';
  }
  updateGuide();
  window.addEventListener('orbit:apply-guide',updateGuide,{signal:ctx.signal});
  return el('div',{class:'outreach-home applications-page chrome-applications-primary'},
    el('header',{class:'native-task-intro'},
      el('orbit-native-orb',{size:88,state:'idle','aria-hidden':'true'}),
      el('h1',{},'Auto Apply'),
      el('p',{},'Orbit fills the form in Chrome. You review and submit it.')),
    el('section',{class:'chrome-start-card native-task-editor','aria-label':'Apply with Orbit'},
      el('ol',{class:'apply-checklist'},
        step('Set up Chrome',muted('Connect Orbit and save private answers in this browser.'),setup),
        step('Review your details',resume,link('Your profile','#profile/application','secondary')),
        step('Practice first',muted('Try filling a sample form. Nothing goes to an employer.'),practice))),
    el('p',{class:'apply-discovery'},'Have a job in mind? Open the form in Chrome and choose Apply in Orbit.',
      canSearch(ctx)?link('Search employer job boards','#job-search'):null),
    section,saved);
}

// Secondary entry only for workspaces advertising their existing jobs.search
// operation. Search never opts into preparing an application.
export function jobSearchPage(ctx){
  const title=el('header',{class:'native-task-intro'},link('← Auto Apply','#auto-apply'),
    el('h1',{},'Search employer job boards'),el('p',{},'Browse roles from Lever. Searching won’t fill or submit an application.'));
  const page=el('div',{class:'outreach-home job-search-page'},title);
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
      fields,urlField,status),el('div',{class:'native-task-actions'},submit));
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
