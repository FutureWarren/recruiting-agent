import { api } from './api.js';
import { el, field, input, link } from './ui.js';
import { firstRunStep, readFirstRun, writeFirstRun, deferFirstRun } from './first-run.js';
import { browserConnection, extensionMessage, chromeSetupReady } from './browser-connection.js';
import { notifyStoreExtension } from './chrome-account.js';
import { releaseAccepted } from './release-compat.js';
import { ACCOUNT_APPLICATION_FIELDS } from './application-profile.js';
import { AUTOFILL_FIELD_LABELS, validateAutofillProfile } from '../apply/profile/profile-state.mjs';
import { dialogShell } from './setup-modal.js';

// Auto Apply setup as one short conversation: Orbit starts from the résumé
// and account details it already has and asks only for what is missing.
// Shared details are saved to the account with explicit consent on Review.
// Eligibility answers never go to the account: a current extension receives
// them directly; an older one asks them in its own Chrome page.
const KEY='apply-tutorial';
const QUESTIONS=[
  {id:'name',title:'What’s your name?',description:'As it should appear on your applications.',keys:['firstName','lastName'],
    autocomplete:{firstName:'given-name',lastName:'family-name'}},
  {id:'email',title:'Which email should employers use?',description:'Recruiters reply here.',keys:['email'],type:{email:'email'},autocomplete:{email:'email'}},
  {id:'phone',title:'What’s your phone number?',description:'Employers use it to schedule interviews.',keys:['phone'],type:{phone:'tel'},autocomplete:{phone:'tel'}},
  {id:'school',title:'Where do you go to school?',keys:['school'],placeholder:{school:'e.g. New York University'}},
  {id:'study',title:'What are you studying?',keys:['degree','major'],placeholder:{degree:'e.g. Bachelor of Science',major:'e.g. Economics'}},
  {id:'grad',title:'When do you graduate?',keys:['graduationYear'],placeholder:{graduationYear:'YYYY'},inputmode:{graduationYear:'numeric'}},
  {id:'place',title:'Where are you based?',keys:['city','state','country'],optional:['state'],autocomplete:{city:'address-level2',state:'address-level1',country:'country-name'}},
  {id:'linkedin',title:'Add your LinkedIn',description:'Optional. Many applications ask for it.',keys:['linkedin'],optional:['linkedin'],
    type:{linkedin:'url'},placeholder:{linkedin:'https://linkedin.com/in/…'}}
];
const ELIGIBILITY=[
  {key:'workAuthorizedUS',title:'Are you authorized to work in the United States?'},
  {key:'needsSponsorship',title:'Will you now or in the future need visa sponsorship?'}
];
const label=key=>AUTOFILL_FIELD_LABELS[key] || key;
const missing=(answers,question)=>question.keys.some(key=>!(question.optional || []).includes(key) && !String(answers[key] || '').trim());

async function accountResumeFile(signal){
  const response=await fetch('/api/profile/resume/content',{credentials:'same-origin',signal});
  if(!response.ok)return null;
  const blob=await response.blob();
  const name=/filename\*?=(?:UTF-8'')?"?([^";]+)/i.exec(response.headers.get('content-disposition') || '')?.[1];
  return new File([blob],decodeURIComponent(name || 'resume.pdf'),{type:blob.type});
}
const base64=file=>new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(String(reader.result).split(',')[1]);
  reader.onerror=()=>reject(Error('The résumé could not be read.'));
  reader.readAsDataURL(file);
});

export function applyTutorialModal(ctx){
  const modal=dialogShell(ctx,'Auto Apply',()=>deferFirstRun(ctx,KEY));
  modal.dialog.classList.add('apply-guide','apply-conversation');
  modal.dialog.addEventListener('close',()=>window.dispatchEvent(new Event('orbit:apply-guide')),{once:true});
  modal.heading.hidden=true;modal.sub.hidden=true;
  const local=modal.ctx, host=el('div',{class:'apply-setup'});
  modal.content.append(host);

  let account=null,resume=null,resumeFile=null,chosenFile=null,chrome={},connection=null,directSetup=false;
  let firstState;const known=new Promise(resolve=>{firstState=resolve;});
  const answers={},fromResume=new Set(),eligibility={};
  let steps=[],index=0,loadError='';

  const connected=()=>chromeSetupReady(chrome) && chrome.online;
  function getConnection(){
    connection??=browserConnection(local,{product:'auto-apply',compact:true,embeddedSetup:true,onConnectionChange:state=>{
      const before=connected();chrome=state;firstState();
      // Continue on its own as soon as Chrome connects.
      if(!before && connected() && steps[index]==='chrome')void detectDirect().then(()=>go(index+1));
    }});
    return connection;
  }
  async function detectDirect(){
    try{
      const ping=await extensionMessage(ctx.config.extensionId,'orbit-installed-ping');
      directSetup=ping?.capabilities?.applicationSetup>=1;
    }catch{directSetup=false;}
  }

  function plan(){
    // Fixed once the résumé is read, so the counter does not jump around.
    const questions=QUESTIONS.filter(question=>missing(answers,question) || (question.id==='linkedin' && !answers.linkedin));
    steps=['resume',...questions.map(q=>q.id),'review',...(connected()?[]:['chrome']),'private','done'];
  }
  function go(next){
    if(next>0 && !readFirstRun(ctx,KEY).completed)writeFirstRun(ctx,KEY,{...readFirstRun(ctx,KEY),step:next,completed:false});
    index=Math.max(0,Math.min(next,steps.length-1));
    render();
    modal.dialog.scrollTop=0;
    const answer=matchMedia('(pointer:fine)').matches && host.querySelector('.first-answer input');
    (answer || host.querySelector('h1'))?.focus({preventScroll:true});
  }
  const stepOf=id=>steps.indexOf(id);

  const laterButton=()=>el('button',{type:'button',class:'setup-skip',onclick:()=>modal.dismiss()},'Set up later');
  async function load(){
    host.replaceChildren(el('p',{class:'apply-setup-loading',role:'status'},'Getting your details…'),laterButton());
    const [profile,file]=await Promise.all([
      api('/api/workspace/application-profile',{signal:local.signal}),
      api('/api/profile/resume',{signal:local.signal}).catch(()=>({resume:null}))
    ]);
    if(profile.accountId!==ctx.owner || !Number.isSafeInteger(profile.version))throw Error('Reload Orbit to check your signed-in account.');
    account=profile;resume=file.resume || null;
    Object.assign(answers,profile.profile || {});
    if(!answers.firstName && !answers.lastName && ctx.profile?.name){
      const parts=ctx.profile.name.trim().split(/\s+/);
      if(parts.length>=2){answers.firstName=parts[0];answers.lastName=parts.slice(1).join(' ');}
    }
    if(!answers.email && ctx.account?.email)answers.email=ctx.account.email;
    if(!answers.school && ctx.profile?.school)answers.school=ctx.profile.school;
    // Learn whether Chrome is already connected, so a connected person never sees that step.
    getConnection();
    await Promise.race([known,new Promise(resolve=>setTimeout(resolve,2500))]);
    if(connected())await detectDirect();
    plan();
  }

  async function readResume(){
    const file=chosenFile || (resume?await accountResumeFile(local.signal).catch(()=>null):null);
    resumeFile=file;
    if(!file)return;
    try{
      const {suggestFromFile}=await import('./resume-read.js');
      const fields=await suggestFromFile(file,local.signal);
      for(const [key,value] of Object.entries(fields || {})){
        if(!ACCOUNT_APPLICATION_FIELDS.includes(key) || typeof value!=='string' || !value.trim() || String(answers[key] || '').trim())continue;
        try{validateAutofillProfile({[key]:value});}catch{continue;}
        answers[key]=value.trim();fromResume.add(key);
      }
    }catch{local.signal.throwIfAborted();}
  }
  async function uploadChosen(){
    const types={pdf:'application/pdf',doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'};
    const contentType=types[chosenFile.name.split('.').pop().toLowerCase()];
    if(!contentType || !chosenFile.size || chosenFile.size>5*1024*1024)throw Error('Choose a PDF or Word document up to 5 MB.');
    const body={filename:chosenFile.name,contentType,dataBase64:await base64(chosenFile),attachToOutreach:'preserve'};
    const result=await api('/api/profile/resume',{method:'PUT',body,signal:local.signal});
    if(!result.resume?.filename)throw Error('Upload not confirmed. Try again.');
    resume=result.resume;
  }

  async function save(){
    const reviewed=validateAutofillProfile(Object.fromEntries(ACCOUNT_APPLICATION_FIELDS.map(key=>[key,answers[key] || ''])));
    const profile=Object.fromEntries(ACCOUNT_APPLICATION_FIELDS.filter(key=>reviewed[key]).map(key=>[key,reviewed[key]]));
    const result=await api('/api/workspace/application-profile',{method:'PUT',body:{profile,expectedVersion:account.version,consent:true},signal:local.signal});
    if(result.accountId!==ctx.owner || result.profileSyncEnabled!==true || !Number.isSafeInteger(result.version))
      throw Error('Orbit could not confirm your details were saved. Try again.');
    account=result;
    notifyStoreExtension(ctx);
  }
  async function finishPrivate(){
    if(directSetup){
      const file=resumeFile || (resume?await accountResumeFile(local.signal).catch(()=>null):null);
      const result=await extensionMessage(ctx.config.extensionId,'orbit-application-setup',{
        expectedAccountId:ctx.owner,expectedVersion:account.version,answers:{...eligibility},
        ...(file?{resume:{name:file.name,type:file.type,data:await base64(file)}}:{})});
      if(result?.saved!==true)throw Error('Chrome did not confirm your answers. Try again.');
    }
    const readiness=await extensionMessage(ctx.config.extensionId,'orbit-apply-readiness',{expectedAccountId:ctx.owner});
    if(!readiness.ready)throw Error(directSetup?'Chrome saved your answers but still needs a detail. Open Orbit in Chrome to finish.':
      'Finish and save the questions in the Chrome tab, then try again.');
    writeFirstRun(ctx,KEY,{completed:true});
    go(stepOf('done'));
  }
  async function openChromeQuestions(status){
    status.textContent='Opening Chrome…';
    const result=await extensionMessage(ctx.config.extensionId,'orbit-application-profile-sync',{expectedAccountId:ctx.owner,expectedVersion:account.version,setup:true});
    if(result.version!==account.version || !releaseAccepted(ctx.config,result.releaseId))throw Error('Update Orbit for Chrome, then try again.');
    status.textContent='Answer the questions in the new Chrome tab and save. Then come back here.';
  }

  function questionStep(question){
    const controls=question.keys.map(key=>{
      const control=input(answers[key] || '',{name:key,maxlength:200,type:question.type?.[key] || 'text',
        autocomplete:question.autocomplete?.[key] || 'off',placeholder:question.placeholder?.[key] || '',
        ...(question.inputmode?.[key]?{inputmode:question.inputmode[key]}:{}),
        required:!(question.optional || []).includes(key)});
      control.addEventListener('input',()=>{control.setCustomValidity('');answers[key]=control.value;fromResume.delete(key);});
      const answer=field(label(key)+((question.optional || []).includes(key)?' (optional)':''),control);
      answer.classList.add('first-answer');
      return {key,control,answer};
    });
    return {content:controls.map(c=>c.answer),
      canSubmit:()=>controls.every(({key,control})=>(question.optional || []).includes(key) || control.value.trim()),
      onNext:()=>{
        for(const {key,control} of controls){
          try{validateAutofillProfile({[key]:control.value});}
          catch(error){control.setCustomValidity(error.message);control.reportValidity();return;}
        }
        go(index+1);
      },
      onSkip:(question.optional || []).length===question.keys.length?()=>go(index+1):undefined};
  }

  function render(){
    const id=steps[index], question=QUESTIONS.find(q=>q.id===id);
    const total=steps.length-1, number=Math.min(index+1,total);
    const later=()=>modal.dismiss();
    let options;
    if(id==='resume'){
      const picker=input('',{type:'file',accept:'.pdf,.doc,.docx','aria-label':'Choose a résumé'});
      const chosen=el('span',{class:'apply-file-name'},resume?resume.filename:'No résumé on file yet');
      picker.addEventListener('change',()=>{chosenFile=picker.files?.[0] || null;chosen.textContent=chosenFile?chosenFile.name:resume?.filename || 'No résumé on file yet';});
      options={kicker:'Your résumé',title:resume?'We’ll use your résumé':'Add your résumé',
        description:resume?'Orbit attaches it to applications and fills what it can from it.':'Orbit attaches it to applications and fills what it can from it.',
        content:[el('div',{class:'apply-file'},el('span',{class:'apply-file-icon','aria-hidden':'true'},'📄'),chosen,
          el('label',{class:'text-button apply-file-change'},resume?'Use a different file':'Choose file',picker))],
        nextLabel:resume || chosenFile?'Continue':'Continue without a résumé',busyLabel:'Reading your résumé…',
        onNext:async()=>{
          if(chosenFile)await uploadChosen();
          await readResume();
          plan();go(1);
        }};
      picker.addEventListener('change',()=>{const submit=host.querySelector('button[type=submit]');if(submit)submit.firstChild.textContent=chosenFile || resume?'Continue':'Continue without a résumé';});
    }else if(question){
      options={kicker:'About you',title:question.title,description:question.description,singleAnswer:question.keys.length===1,...questionStep(question)};
    }else if(id==='review'){
      const rows=QUESTIONS.flatMap(q=>q.keys.filter(key=>answers[key]).map(key=>el('div',{},el('dt',{},label(key)),
        el('dd',{},el('span',{},answers[key],fromResume.has(key)?el('small',{class:'from-resume'},' · from your résumé'):''),
          el('button',{type:'button','aria-label':'Edit '+label(key),onclick:()=>{if(!steps.includes(q.id)){steps.splice(stepOf('review'),0,q.id);}go(stepOf(q.id));}},'Edit')))));
      options={kicker:'Review',title:'Does this look right?',description:'Orbit saves these to your account and uses them in Orbit for Chrome to fill applications.',
        content:[el('dl',{class:'alumni-summary apply-summary','aria-label':'Your application details'},...rows),resume?el('p',{class:'muted'},'Résumé · '+resume.filename):null],
        nextLabel:'Save and continue',busyLabel:'Saving…',onNext:async()=>{await save();go(index+1);}};
    }else if(id==='chrome'){
      options={kicker:'Chrome',title:'Connect Orbit for Chrome',description:'Orbit fills applications in your own browser. Connect once.',
        content:[getConnection()],canSubmit:connected,onNext:async()=>{await detectDirect();go(index+1);}};
    }else if(id==='private'){
      if(directSetup){
        const groups=ELIGIBILITY.map(({key,title})=>el('fieldset',{class:'apply-yesno'},el('legend',{},title),
          ...['yes','no'].map(value=>el('button',{type:'button','aria-pressed':String(eligibility[key]===value),onclick:event=>{
            eligibility[key]=value;
            for(const b of event.target.parentElement.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b===event.target));
            event.target.closest('form')?.dispatchEvent(new Event('input'));
          }},value==='yes'?'Yes':'No'))));
        options={kicker:'Private',title:'Two questions about work eligibility',
          description:'These answers stay in Chrome on this computer. They are never saved to your Orbit account.',
          content:groups,canSubmit:()=>ELIGIBILITY.every(({key})=>eligibility[key]),nextLabel:'Finish setup',busyLabel:'Saving in Chrome…',onNext:finishPrivate};
      }else{
        const status=el('p',{class:'muted',role:'status'});
        const open=el('button',{type:'button',class:'secondary apply-open-chrome'},'Open the questions in Chrome');
        open.addEventListener('click',async()=>{open.disabled=true;try{await openChromeQuestions(status);}catch(error){status.textContent=error.message;}finally{open.disabled=false;}});
        options={kicker:'Private',title:'A few private questions in Chrome',
          description:'Work eligibility and voluntary disclosures stay in Chrome on this computer. Answer them in the Chrome tab, then come back.',
          content:[open,status],nextLabel:'I’ve finished',busyLabel:'Checking…',onNext:finishPrivate};
        queueMicrotask(()=>{if(steps[index]==='private' && !directSetup)open.click();});
      }
    }else{
      options={kicker:'All set',title:'You’re ready to apply',description:'Open a job application in Chrome, then choose Orbit in your toolbar. Orbit fills the form; you review and submit.',
        content:[el('ol',{class:'apply-how'},
          el('li',{},'Open the employer’s application in Chrome.'),
          el('li',{},'Click Orbit in the toolbar and choose Apply.'),
          el('li',{},'Check the filled answers, then submit yourself.')),
          el('a',{href:'#demo-application',target:'_blank',rel:'noopener noreferrer',class:'secondary'},'Try a practice application')],
        nextLabel:'Done',onNext:()=>{writeFirstRun(ctx,KEY,{completed:true});modal.finish();}};
    }
    const section=firstRunStep({product:'Auto Apply',step:number,total,onBack:index>0 && id!=='done'?()=>go(index-1):undefined,
      onSkip:options.onSkip || (id==='done'?undefined:later),skipLabel:options.onSkip?'Skip':'Set up later',...options,content:options.content.filter(Boolean)});
    host.replaceChildren(section);
  }

  load().then(()=>go(0)).catch(error=>{
    if(local.signal.aborted)return;
    loadError=error.message;
    host.replaceChildren(el('p',{role:'alert'},'Orbit couldn’t load your details. '+loadError),
      el('div',{class:'first-run-actions'},laterButton(),link('Open your profile','#profile/application','secondary')));
  });
  return modal;
}
