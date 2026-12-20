import { api } from './api.js';
import { action, area, el, field, input, link } from './ui.js';

const endpoint='/api/workspace/outreach-defaults';
const subjectMax=200, bodyMax=2000;
const tidy=value=>value.replace(/\r\n?/g,'\n').replace(/[ \t]+$/gm,'').trim();

// Desktop accepts a subject or body on its own. Null and false are explicit
// task overrides, so a missing profile response must never imply either one.
export function normalizeOutreach(value){
  if(typeof value?.attachResume!=='boolean')throw Error('Choose whether to attach your résumé.');
  const template=value.emailTemplate;
  if(template!==null && (typeof template?.subject!=='string' || typeof template?.body!=='string' ||
    /[\r\n]/.test(template.subject)))throw Error('Check the subject and email body.');
  const subject=tidy(template?.subject || ''),body=tidy(template?.body || '');
  if(subject.length>subjectMax || body.length>bodyMax)throw Error('Use up to 200 characters for the subject and 2,000 for the email body.');
  return {emailTemplate:subject || body?{subject,body}:null,attachResume:value.attachResume};
}

export function reviewedOutreach(value,resumeVersion){
  const outreach=normalizeOutreach(value);
  if(!outreach.attachResume)return {outreach};
  if(typeof resumeVersion!=='string' || !/^[a-f\d]{64}$/i.test(resumeVersion))throw Error('Upload a résumé or clear the attachment choice.');
  return {outreach,resumeVersion};
}

export function outreachEditor({signal,profile=false,saved,onChange=()=>{}}){
  const title=el('span',{class:'tos-state'});
  const subject=input('',{maxlength:subjectMax,placeholder:'NYU student interested in {{company}}'});
  const body=area('',{rows:6,maxlength:bodyMax,placeholder:'Hi Sarah,\n\nI’m a junior at NYU studying Economics…'});
  const count=el('span',{class:'tos-count'});
  const attach=input('',{type:'checkbox',autocomplete:'off'});
  const note=el('div',{class:'tos-resume-note'});
  const invite=el('button',{type:'button',class:'tos-invite',onclick:()=>{expand(true);subject.focus();}},
    el('strong',{},'Use my own email template'),el('span',{},'Customize →'));
  const preview=el('span',{class:'tos-preview-text'});
  const edit=action('Edit',()=>{expand(true);subject.focus();},true);
  edit.setAttribute('aria-label','Edit email template');
  const summary=el('div',{class:'tos-preview'},preview,edit);
  const clear=action('Clear and let Orbit write',()=>{
    subject.value=body.value='';changed();subject.focus();
  },true);
  const done=action('Done',()=>{expand(false);(invite.hidden?edit:invite).focus();});
  const editor=el('div',{class:'tos-editor'},
    el('p',{},profile?'Use these defaults for new tasks. You can change them when reviewing a task.':
      'Saved with this task only. Leave it empty and Orbit writes each email from your task.'),
    field('Subject',subject),field('Email body',body),el('div',{class:'tos-compose-foot'},clear,count,done));
  const controls=el('fieldset',{class:'tos',disabled:true,'aria-label':'Email template and résumé'},
    el('div',{class:'tos-head'},el('strong',{},'Email'),title),invite,summary,editor,
    el('label',{class:'check'},attach,'Attach my current résumé'),note);
  const status=el('div',{class:'tos-message',role:'status'});
  const element=el('div',{class:'outreach-settings'},status,controls);
  let revision=0,defaults,resume,expanded=false,loading=false,failed=false,custom=Boolean(saved),locked=false;
  const value=()=>({emailTemplate:subject.value || body.value?{subject:subject.value,body:body.value}:null,attachResume:attach.checked});
  function populate(settings){
    subject.value=settings.emailTemplate?.subject || '';
    body.value=settings.emailTemplate?.body || '';
    attach.checked=settings.attachResume;
    expand(false);
  }
  function expand(show){
    expanded=show;
    editor.hidden=!show;
    invite.setAttribute('aria-expanded',String(show));
    edit.setAttribute('aria-expanded',String(show));
    render();
  }
  function render(){
    controls.disabled=locked || !defaults || loading || failed;
    const template=value().emailTemplate;
    const usingProfile=!custom && !profile;
    invite.hidden=expanded || !!template;
    summary.hidden=expanded || !template;
    clear.disabled=!template;
    title.textContent=template?(usingProfile?'Your profile template':'Your template'):'Orbit writes each email from your task';
    preview.textContent=template?[template.subject,template.body].filter(Boolean).join(' · ').replace(/\s+/g,' ').slice(0,140):'';
    count.textContent=body.value.length+'/'+bodyMax;
    note.replaceChildren();
    if(loading || failed || !defaults)return;
    if(!attach.checked)note.textContent='No résumé will be attached.';
    else if(resume)note.textContent=resume.filename+' · Uses the latest file on your profile.';
    else note.append('No résumé file is on your profile yet. ',profile?'Upload one above.':link('Upload a résumé','#profile/resume'));
  }
  function changed(){
    custom=true;
    render();
    onChange();
  }
  subject.addEventListener('input',changed);
  body.addEventListener('input',changed);
  attach.addEventListener('change',changed);
  async function load(){
    if(signal.aborted)return;
    const version=++revision;
    loading=true;failed=false;status.textContent='Loading email preferences…';
    render();onChange();
    try{
      const data=await api(endpoint,{signal});
      if(signal.aborted || version!==revision)return;
      if(data.resume!==null && (!data.resume?.filename || !/^[a-f\d]{64}$/i.test(data.resume.version)))throw Error();
      defaults=normalizeOutreach(data.outreach);
      resume=data.resume;
      if(!custom)populate(defaults);
      status.replaceChildren();
    }catch{
      if(signal.aborted || version!==revision)return;
      failed=true;
      status.replaceChildren('Could not load your email preferences. ',action('Retry preferences',load,true));
    }finally{
      if(!signal.aborted && version===revision){loading=false;render();onChange();}
    }
  }
  if(saved)populate(saved);
  else expand(false);
  return {
    element,load,
    ensureLoaded(){if(!defaults && !failed && !loading)void load();},
    setDisabled(disabled){locked=disabled;render();},
    get snapshot(){return custom?value():undefined;},
    get summary(){
      if(!defaults || loading || failed)return '';
      const template=value().emailTemplate;
      return [template?'Using template: '+(template.subject || template.body).slice(0,60):'',attach.checked?'Résumé: '+(resume?.filename || 'File needed'):''].filter(Boolean).join(' · ');
    },
    get issue(){
      if(failed)return 'Retry email preferences to keep your saved résumé attachment choice.';
      if(!defaults || loading)return 'Loading email preferences…';
      if(attach.checked && !resume)return 'Upload a résumé or clear “Attach my current résumé” in email preferences.';
      return '';
    },
    reviewed(){
      if(this.issue)throw Error(this.issue);
      return reviewedOutreach(value(),resume?.version);
    },
    reset(){custom=false;if(defaults)populate(defaults);},
    async save(){
      if(!profile || !custom)return;
      const outreach=normalizeOutreach(value());
      if(this.issue)throw Error(this.issue);
      const body={outreach,...(resume?{resumeVersion:resume.version}:{})};
      const result=await api(endpoint,{method:'PUT',body,signal}).catch(async error=>{
        if(error.status===409)await load();
        throw error;
      });
      if(signal.aborted)return;
      defaults=normalizeOutreach(result.outreach);
      custom=false;
      populate(defaults);
    }
  };
}

export function profileOutreach(ctx){
  if(ctx.config.desktopOutreachEnabled!==true)return null;
  const editor=outreachEditor({signal:ctx.signal,profile:true});
  const element=el('section',{class:'list-group',id:'profile-outreach'},
    el('h2',{class:'list-title'},'Email preferences'),el('div',{class:'list-rows'},editor.element),
    el('p',{class:'list-note'},'These defaults apply to new outreach tasks. Tasks you already started keep their own settings.'));
  void editor.load();
  return {element,editor};
}
