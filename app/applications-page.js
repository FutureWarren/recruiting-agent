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
  const returning=readFirstRun(ctx,'apply-tutorial').completed;
  const step=(title,detail,control)=>el('li',{},el('div',{},el('h2',{},title),muted(detail)),control);
  return el('div',{class:'outreach-home applications-page chrome-applications-primary'},
    el('header',{class:'native-task-intro'},el('h1',{},'Auto Apply'),
      el('p',{},'Fill applications in Chrome. Review your answers and submit on the employer’s site.')),
    el('section',{class:'chrome-start-card native-task-editor','aria-label':'Apply with Orbit'},
      el('ol',{class:'apply-checklist'},
        step('Prepare your profile','Keep your résumé and answers up to date.',link('Your profile','#profile/application','secondary')),
        step('Open a job in Chrome','On a supported form, open Orbit and choose Apply.',
          el('button',{type:'button',class:returning?'secondary':'primary','data-apply-tutorial':''},returning?'Review setup':'Set up Auto Apply')),
        step('Check the form before submitting','Try filling a practice form without sending an application.',
          el('a',{href:'#demo-application',target:'_blank',rel:'noopener noreferrer',class:returning?'primary':'secondary'},'Try practice application')))),
    canSearch(ctx)?el('p',{class:'apply-discovery'},'Looking for an opening? ',link('Search employer job boards','#job-search')):null,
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
