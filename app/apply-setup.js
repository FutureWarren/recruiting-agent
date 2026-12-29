import { api, session } from './api.js';
import { area, el, field, input, link } from './ui.js';
import { firstRunStep, readFirstRun, writeFirstRun, deferFirstRun } from './first-run.js';
import { browserConnection, extensionMessage, chromeSetupReady } from './browser-connection.js';
import { notifyStoreExtension } from './chrome-account.js';
import { ACCOUNT_APPLICATION_FIELDS } from './application-profile.js';
import { AUTOFILL_FIELD_LABELS, validateAutofillProfile } from '../apply/profile/profile-state.mjs';
import { dialogShell } from './setup-modal.js';
import { chromeInstallGuide } from './chrome-install-guide.js';

// Apply setup as one conversation in one dialog: Orbit starts from the
// résumé, the account and what Chrome already holds, asks only for what is
// missing, shows everything once on Review, and never sends anyone to another
// page. Each answer is kept in the account as it is given, so leaving halfway
// loses nothing. Chrome may use the shared details only after Review.
// Private answers never go to the account: they are held in this dialog and
// handed straight to Orbit for Chrome.
const KEY='apply-tutorial';
const QUESTIONS=[
  {id:'name',title:'What’s your name?',description:'As it should appear on your applications.',keys:['firstName','lastName'],
    autocomplete:{firstName:'given-name',lastName:'family-name'}},
  {id:'email',title:'Which email should employers use?',description:'Recruiters reply here.',keys:['email'],type:{email:'email'},autocomplete:{email:'email'}},
  {id:'phone',title:'What’s your phone number?',description:'Employers use it to schedule interviews.',keys:['phone'],type:{phone:'tel'},autocomplete:{phone:'tel'}},
  {id:'school',title:'Where do you go to school?',keys:['school'],placeholder:{school:'e.g. New York University'}},
  {id:'study',title:'What are you studying?',keys:['degree','major'],placeholder:{degree:'e.g. Bachelor of Science',major:'e.g. Economics'}},
  {id:'grad',title:'When do you graduate?',keys:['graduationMonth','graduationYear'],placeholder:{graduationYear:'YYYY'},inputmode:{graduationYear:'numeric'}},
  {id:'place',title:'Where are you based?',keys:['city','state','country'],optional:['state'],autocomplete:{city:'address-level2',state:'address-level1',country:'country-name'}},
  {id:'linkedin',title:'Add your LinkedIn',description:'Optional. Many applications ask for it.',keys:['linkedin'],optional:['linkedin'],
    type:{linkedin:'url'},placeholder:{linkedin:'https://linkedin.com/in/…'}}
];
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
const YES_NO=[['yes','Yes'],['no','No']];
const DECLINE=['decline','I prefer not to answer'];
const STAYS='This answer stays in Chrome on this computer. It is never saved to your Orbit account.';
const VOLUNTARY='Voluntary. Employers ask this for equal-opportunity reporting. '+STAYS;
// Answered in this dialog, kept only in Chrome. Values match Orbit for Chrome.
const PRIVATE=[
  {id:'workAuthorizedUS',kicker:'Work eligibility',title:'Are you authorized to work in the United States?',description:STAYS,choices:YES_NO,name:'Authorized to work in the US'},
  {id:'needsSponsorship',kicker:'Work eligibility',title:'Will you now or in the future need visa sponsorship?',description:STAYS,choices:YES_NO,name:'Needs visa sponsorship'},
  {id:'workLocations',kicker:'Your preferences',title:'Where would you like to work?',description:'One city per line, your favorite first.',type:'lines',name:'Preferred cities'},
  {id:'willingToRelocate',kicker:'Your preferences',title:'Are you willing to relocate?',choices:YES_NO,name:'Willing to relocate',optional:true},
  {id:'availableFrom',kicker:'Your preferences',title:'When can you start?',description:'Optional. The earliest date you could begin.',type:'date',name:'Earliest start date',optional:true},
  {id:'ai',kicker:'Your preferences',title:'Should AI help with unusual questions?',
    description:'For unfamiliar fields and written answers, Orbit sends the question, the job description, your résumé text, contact, education and work details through its server to its AI provider (Qwen, Alibaba Cloud). Work eligibility and voluntary answers are never sent. You review everything before you submit.',
    choices:[['yes','Yes, draft answers for me'],['no','No, leave them for me']],name:'AI help'},
  {id:'gender',self:true,title:'What is your gender?',choices:[['female','Female'],['male','Male'],['nonbinary','Non-binary'],DECLINE],name:'Gender'},
  {id:'hispanicLatino',self:true,title:'Are you Hispanic or Latino?',choices:[...YES_NO,DECLINE],name:'Hispanic or Latino'},
  {id:'race',self:true,title:'How do you describe your race?',choices:[['american-indian','American Indian or Alaska Native'],['asian','Asian'],['black','Black or African American'],
    ['pacific-islander','Native Hawaiian or Other Pacific Islander'],['white','White'],['two-or-more','Two or more races'],DECLINE],name:'Race'},
  {id:'veteran',self:true,title:'Are you a protected veteran?',choices:[...YES_NO,DECLINE],name:'Veteran status'},
  {id:'disability',self:true,title:'Do you have a disability?',choices:[['yes','Yes, or I had one'],['no','No'],DECLINE],name:'Disability status'}
].map(q=>q.self?{...q,kicker:'About you · voluntary',description:VOLUNTARY,optional:true}:q);
const MAX_RESUME=3*1024*1024; // What Orbit for Chrome can attach.
const label=key=>key==='graduationMonth'?'Graduation month':AUTOFILL_FIELD_LABELS[key] || key;

async function accountResumeFile(saved,signal){
  const token=session();
  const response=await fetch('/api/profile/resume/content',{credentials:'same-origin',cache:'no-store',signal,
    headers:token?{Authorization:'Bearer '+token}:{}});
  if(!response.ok || session()!==token)return null;
  const blob=await response.blob();
  return new File([blob],saved?.filename || 'resume.pdf',{type:blob.type});
}
const base64=file=>new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(String(reader.result).split(',')[1]);
  reader.onerror=()=>reject(Error('The résumé could not be read.'));
  reader.readAsDataURL(file);
});

export function applyTutorialModal(ctx){
  const modal=dialogShell(ctx,'Apply',()=>deferFirstRun(ctx,KEY));
  modal.dialog.classList.add('outreach-onboarding-modal','apply-conversation');
  modal.dialog.addEventListener('close',()=>window.dispatchEvent(new Event('orbit:apply-guide')),{once:true});
  modal.heading.hidden=true;modal.sub.hidden=true;
  const local=modal.ctx, host=el('div',{class:'apply-setup desktop-intake'});
  modal.content.append(host);

  let account=null,resume=null,resumeFile=null,chosenFile=null,chrome={},connection=null,directSetup=false;
  let inChrome={answered:[],hasResume:false},experience=[],returnToReview=false,updateTimer;
  let firstState;const known=new Promise(resolve=>{firstState=resolve;});
  const answers={},fromResume=new Set(),secret={};
  let steps=[],index=0,counted=false;
  local.signal.addEventListener('abort',()=>clearTimeout(updateTimer),{once:true});

  const connected=()=>chromeSetupReady(chrome) && chrome.online;
  function getConnection(){
    connection??=browserConnection(local,{product:'auto-apply',compact:true,embeddedSetup:true,onConnectionChange:state=>{
      const before=connected();chrome=state;firstState();
      // Continue on its own as soon as Chrome connects.
      if(!before && connected() && steps[index]==='chrome')void chromeReady();
    }});
    return connection;
  }
  async function detectDirect(){
    try{
      const ping=await extensionMessage(ctx.config.extensionId,'orbit-installed-ping');
      directSetup=ping?.capabilities?.applicationSetup>=1;
    }catch{directSetup=false;}
    if(!directSetup)return;
    // Chrome reports which questions are done, never the answers.
    try{inChrome=await extensionMessage(ctx.config.extensionId,'orbit-application-setup-status',{expectedAccountId:ctx.owner});}
    catch{inChrome={answered:[],hasResume:false};}
  }
  const usable=()=>connected() && directSetup;
  // Moves on by itself once Chrome is connected and current.
  async function chromeReady(){
    await detectDirect();
    if(local.signal.aborted || steps[index]!=='chrome')return;
    if(!usable()){if(connected())render();return;}
    plan();go(1);
  }

  const held=id=>inChrome.answered.includes(id);
  const answeredInChrome=q=>q.self?held('selfIdentification'):q.id==='ai'?held('aiControls'):held(q.id);
  function plan(){
    // Fixed once the résumé and Chrome are read, so the counter does not jump around.
    const gap=question=>question.keys.some(key=>key==='graduationMonth'?!answers[key] && !held(key):
      !(question.optional || []).includes(key) && !String(answers[key] || '').trim());
    const questions=QUESTIONS.filter(question=>gap(question) || (question.id==='linkedin' && !answers.linkedin));
    steps=['resume',...(usable()?[]:['chrome']),...questions.map(q=>q.id),...PRIVATE.filter(q=>!answeredInChrome(q)).map(q=>q.id),'review','done'];
  }
  const advance=()=>{const back=returnToReview;returnToReview=false;go(back?stepOf('review'):index+1);};
  // Opens one question from Review and comes straight back to it.
  function edit(ids){
    for(const id of ids)if(!steps.includes(id))steps.splice(stepOf('review'),0,id);
    returnToReview=ids.length===1;go(stepOf(ids[0]));
  }
  function go(next){
    if(next>0 && !readFirstRun(ctx,KEY).completed)writeFirstRun(ctx,KEY,{...readFirstRun(ctx,KEY),step:next,completed:false});
    index=Math.max(0,Math.min(next,steps.length-1));
    render();
    modal.dialog.scrollTop=0;
    const answer=matchMedia('(pointer:fine)').matches && host.querySelector('.first-answer :is(input,select,textarea)');
    (answer || host.querySelector('h1'))?.focus({preventScroll:true});
  }
  const stepOf=id=>steps.indexOf(id);

  // Whoever chose Apply when signing up is asked to finish it. Only a missing
  // Chrome can wait. Everyone else can put it off at any step.
  const mayWait=id=>id==='chrome' || readFirstRun(ctx,'unified-onboarding').choice!=='auto-apply' || readFirstRun(ctx,KEY).completed===true;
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
    const file=chosenFile || await accountResumeFile(resume,local.signal).catch(()=>null);
    if(!file)throw Error('Orbit couldn’t open the résumé on file. Try again, or choose the file here.');
    if(file.size>MAX_RESUME)throw Error('Choose a résumé under 3 MB so Orbit can attach it to applications.');
    resumeFile=file;
    try{
      const {readForApplications}=await import('./resume-read.js');
      const {fields,experience:positions,graduationMonth}=await readForApplications(file,local.signal);
      if(!held('workExperience'))experience=positions;
      if(graduationMonth && !answers.graduationMonth){answers.graduationMonth=graduationMonth;fromResume.add('graduationMonth');}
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
    if(!contentType || !chosenFile.size || chosenFile.size>MAX_RESUME)throw Error('Choose a PDF or Word document up to 3 MB.');
    const body={filename:chosenFile.name,contentType,dataBase64:await base64(chosenFile),attachToOutreach:'preserve'};
    const result=await api('/api/profile/resume',{method:'PUT',body,signal:local.signal});
    if(!result.resume?.filename)throw Error('Upload not confirmed. Try again.');
    resume=result.resume;
  }

  let keeping=Promise.resolve();
  function keep(keys){
    const given=Object.fromEntries(keys.filter(key=>ACCOUNT_APPLICATION_FIELDS.includes(key) && String(answers[key] || '').trim()).map(key=>[key,answers[key].trim()]));
    keeping=keeping.catch(()=>{}).then(async()=>{
      if(!account || Object.entries(given).every(([key,value])=>account.profile[key]===value))return;
      const result=await api('/api/workspace/application-profile',{method:'PUT',body:{profile:{...account.profile,...given},expectedVersion:account.version},signal:local.signal});
      if(result.accountId!==ctx.owner || !Number.isSafeInteger(result.version) || !result.profile)return;
      account=result;
      if(ctx.profile && given.firstName)ctx.profile.name=[result.profile.firstName,result.profile.lastName].filter(Boolean).join(' ');
    });
    // Review saves everything again and says so if it cannot.
    keeping.catch(()=>{});
  }
  async function save(){
    await keeping.catch(()=>{});
    const reviewed=validateAutofillProfile(Object.fromEntries(ACCOUNT_APPLICATION_FIELDS.map(key=>[key,answers[key] || ''])));
    const profile=Object.fromEntries(ACCOUNT_APPLICATION_FIELDS.filter(key=>reviewed[key]).map(key=>[key,reviewed[key]]));
    const result=await api('/api/workspace/application-profile',{method:'PUT',body:{profile,expectedVersion:account.version,consent:true},signal:local.signal});
    if(result.accountId!==ctx.owner || result.profileSyncEnabled!==true || !Number.isSafeInteger(result.version))
      throw Error('Orbit could not confirm your details were saved. Try again.');
    account=result;
    // The server names the account after these details.
    if(ctx.profile)ctx.profile.name=[profile.firstName,profile.lastName].filter(Boolean).join(' ') || ctx.profile.name;
    notifyStoreExtension(ctx);
  }
  async function finish(){
    const sent={...secret};
    if(sent.ai){sent.aiControls=sent.aiEssay=sent.ai==='yes';delete sent.ai;}
    if(answers.graduationMonth)sent.graduationMonth=answers.graduationMonth;
    if(experience.length)sent.workExperience=experience;
    const result=await extensionMessage(ctx.config.extensionId,'orbit-application-setup',{
      expectedAccountId:ctx.owner,expectedVersion:account.version,answers:sent,
      resume:{name:resumeFile.name,type:resumeFile.type,data:await base64(resumeFile)}});
    if(result.ready!==true)throw Error('Still needed: '+(result.missing || ['a detail in Chrome']).join(', ')+'.');
    writeFirstRun(ctx,KEY,{completed:true});
    go(stepOf('done'));
  }

  // One private question. Choosing an answer moves on, like the rest of the conversation.
  function privateStep(q){
    const base={kicker:q.kicker,title:q.title,description:q.description,onNext:advance,
      onSkip:q.optional?()=>{delete secret[q.id];advance();}:undefined};
    if(q.self && !returnToReview){
      const last=steps.findLastIndex(id=>PRIVATE.some(p=>p.self && p.id===id));
      base.onSkip=()=>{for(const p of PRIVATE)if(p.self && steps.indexOf(p.id)>=index)delete secret[p.id];go(last+1);};
      base.skipLabel='Skip these questions';
    }
    if(q.choices){
      const group=el('div',{class:'apply-choices'+(q.choices.length===2?' two':''),role:'group','aria-labelledby':'first-run-title'},...q.choices.map(([value,text])=>
        el('button',{type:'button','aria-pressed':String(secret[q.id]===value),onclick:event=>{
          secret[q.id]=value;
          for(const b of group.children)b.setAttribute('aria-pressed',String(b===event.currentTarget));
          const form=group.closest('form');form.dispatchEvent(new Event('input'));
          // Long enough to see the choice land.
          setTimeout(()=>{if(form.isConnected)form.requestSubmit();},180);
        }},text)));
      return {...base,content:[group],canSubmit:()=>Boolean(secret[q.id])};
    }
    const control=q.type==='lines'?area(secret[q.id] ?? answers.city ?? '',{name:q.id,rows:3,maxlength:1000,placeholder:'New York\nBoston'}):
      input(secret[q.id] || '',{name:q.id,type:q.type});
    const answer=field(q.name,control);answer.classList.add('first-answer');
    return {...base,content:[answer],canSubmit:()=>Boolean(control.value.trim()),onNext:()=>{secret[q.id]=control.value.trim();advance();}};
  }
  // An older extension cannot take the answers. Update it here, without leaving setup.
  function updateStep(){
    const store=ctx.config.storeExtensionId && ctx.config.storeExtensionId===ctx.config.extensionId?'https://chromewebstore.google.com/detail/'+ctx.config.storeExtensionId:null;
    const guide=chromeInstallGuide({storeUrl:store,downloadUrl:store?null:'/app/assets/orbit-apply-preview.zip'});
    guide.classList.add('compact-install-guide');guide.update({installed:true,compatible:false});
    const poll=async()=>{
      if(local.signal.aborted || steps[index]!=='chrome')return;
      await detectDirect();
      if(steps[index]!=='chrome' || local.signal.aborted)return;
      if(directSetup)void chromeReady();else updateTimer=setTimeout(poll,3000);
    };
    clearTimeout(updateTimer);updateTimer=setTimeout(poll,3000);
    return {kicker:'Chrome',title:'Update Orbit for Chrome',description:'Your version can’t save setup answers from this page. Update once and Orbit continues here by itself.',
      content:[guide],nextLabel:'Check again',busyLabel:'Checking…',onNext:async()=>{await chromeReady();if(steps[index]==='chrome')throw Error('Orbit still sees the earlier version. Choose Reload on Orbit in chrome://extensions, then check again.');}};
  }

  function questionStep(question){
    const controls=question.keys.map(key=>{
      if(key==='graduationMonth'){
        const control=el('select',{name:key,required:true,'aria-label':'Graduation month'},el('option',{value:''},'Choose a month'),...MONTHS.map((name,i)=>el('option',{value:String(i+1)},name)));
        control.value=answers[key] || '';
        control.addEventListener('input',()=>{answers[key]=control.value;fromResume.delete(key);});
        const answer=field('Month',control);answer.classList.add('first-answer');
        return {key,control,answer};
      }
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
          if(key==='graduationMonth')continue;
          try{validateAutofillProfile({[key]:control.value});}
          catch(error){control.setCustomValidity(error.message);control.reportValidity();return;}
        }
        keep(question.keys);
        advance();
      },
      onSkip:(question.optional || []).length===question.keys.length?()=>advance():undefined};
  }

  function render(){
    clearTimeout(updateTimer);
    const id=steps[index], question=QUESTIONS.find(q=>q.id===id), privateQuestion=PRIVATE.find(q=>q.id===id);
    const last=steps.length-1, number=Math.min(index+1,last), total=index || counted?last:0;
    const later=()=>modal.dismiss();
    let options;
    if(id==='resume'){
      const picker=input('',{type:'file',accept:'.pdf,.doc,.docx','aria-label':'Choose a résumé'});
      const chosen=el('span',{class:'apply-file-name'});
      const pick=el('span',{});
      const show=()=>{
        chosen.textContent=chosenFile?.name || resume?.filename || 'No résumé on file yet';
        pick.textContent=chosenFile || resume?'Use a different file':'Choose file';
      };
      picker.addEventListener('change',()=>{chosenFile=picker.files?.[0] || null;show();});
      show();
      options={kicker:'Your résumé',title:resume?'We’ll use your résumé':'Add your résumé',
        description:'Orbit attaches it to applications and fills what it can from it.',
        content:[el('div',{class:'apply-file'},chosen,
          el('label',{class:'text-button apply-file-change'},pick,picker))],
        canSubmit:()=>Boolean(resume || chosenFile),busyLabel:'Reading your résumé…',
        onNext:async()=>{
          if(chosenFile)await uploadChosen();
          if(connected())await detectDirect();
          await readResume();
          plan();counted=true;go(1);
        }};
    }else if(question){
      options={kicker:'About you',title:question.title,description:question.description,singleAnswer:question.keys.length===1,...questionStep(question)};
    }else if(id==='review'){
      const line=(name,value,onEdit,note)=>el('div',{},el('dt',{},name),el('dd',{},el('span',{},value,note?el('small',{class:'from-resume'},' · '+note):''),
        el('button',{type:'button','aria-label':'Edit '+name,onclick:onEdit},'Edit')));
      const shown=key=>key==='graduationMonth'?MONTHS[answers[key]-1]:answers[key];
      const rows=QUESTIONS.flatMap(q=>q.keys.filter(key=>key!=='graduationMonth' && answers[key]).map(key=>
        line(label(key),key==='graduationYear' && answers.graduationMonth?shown('graduationMonth')+' '+answers[key]:answers[key],()=>edit([q.id]),fromResume.has(key)?'from your résumé':'')));
      const text=q=>q.choices?q.choices.find(([value])=>value===secret[q.id])?.[1]:q.id==='availableFrom'?new Date(secret[q.id]+'T12:00:00').toLocaleDateString(undefined,{year:'numeric',month:'long',day:'numeric'}):secret[q.id].split(/\n+/).join(', ');
      const own=PRIVATE.filter(q=>!q.self || !held('selfIdentification') || secret[q.id]).map(q=>secret[q.id]?line(q.name,text(q),()=>edit([q.id])):
        answeredInChrome(q) && !q.self?line(q.name,'Saved in Chrome',()=>edit([q.id])):q.self?null:line(q.name,'Ask me each time',()=>edit([q.id])));
      const selfIds=PRIVATE.filter(q=>q.self).map(q=>q.id);
      if(!selfIds.some(key=>secret[key]))own.push(line('Voluntary questions',held('selfIdentification')?'Saved in Chrome':'Left for you',()=>edit(selfIds)));
      const jobs=experience.map(job=>el('div',{class:'apply-job'},el('dt',{},job.title),el('dd',{},el('span',{},job.employer,
        el('small',{class:'from-resume'},' · '+[job.startDate,job.current?'now':job.endDate].filter(Boolean).join(' to '))),
        el('button',{type:'button','aria-label':'Remove '+job.title+' at '+job.employer,onclick:event=>{experience=experience.filter(x=>x!==job);event.currentTarget.closest('.apply-job').remove();}},'Remove'))));
      const list=(title,note,items)=>items.length?el('section',{class:'apply-review-group'},el('h2',{},title),el('p',{class:'muted'},note),el('dl',{class:'alumni-summary apply-summary','aria-label':title},...items.filter(Boolean))):null;
      options={kicker:'Review',title:'Does this look right?',description:'Check it once. Orbit reuses these answers on every application.',
        content:[list('Your details','Saved to your Orbit account and used in Chrome.',rows),
          list('Work experience','From your résumé. Stays in Chrome. Remove anything that’s wrong.',jobs),
          list('Private answers','Stays in Chrome on this computer. Never saved to your Orbit account.',own),
          resumeFile?el('p',{class:'muted'},'Résumé · '+resumeFile.name):null],
        nextLabel:'Save and finish',busyLabel:'Saving…',onNext:async()=>{await save();await finish();}};
    }else if(id==='chrome'){
      options=connected() && !directSetup?updateStep():{kicker:'Chrome',title:'Connect Orbit for Chrome',description:'Orbit fills applications in your own browser. Connect once.',
        content:[getConnection()],canSubmit:connected,onNext:chromeReady};
    }else if(privateQuestion){
      options=privateStep(privateQuestion);
    }else{
      options={kicker:'All set',title:'You’re ready to apply',description:'Orbit fills in the form. You check it and submit.',
        content:[el('ol',{class:'apply-how'},
          el('li',{},'Tick the roles you want in the list.'),
          el('li',{},'Orbit opens each form and fills it in.'),
          el('li',{},'You check the answers and submit.')),
          el('p',{class:'hint'},'On any other application, click Orbit in the toolbar and choose Apply.'),
          el('a',{href:'#demo-application',target:'_blank',rel:'noopener noreferrer',class:'secondary'},'Try a practice application')],
        nextLabel:'Choose roles',onNext:()=>{writeFirstRun(ctx,KEY,{completed:true});modal.finish();document.querySelector('.job-board')?.scrollIntoView({behavior:'smooth'});}};
    }
    const section=firstRunStep({product:'Apply',step:number,total,onBack:index>0 && id!=='done'?()=>{if(returnToReview)advance();else go(index-1);}:undefined,
      ...options,onSkip:options.onSkip || (id==='done' || !mayWait(id)?undefined:later),skipLabel:options.onSkip?options.skipLabel || 'Skip':'Set up later',content:options.content.filter(Boolean)});
    host.replaceChildren(section);
  }

  load().then(()=>go(0)).catch(error=>{
    if(local.signal.aborted)return;
    host.replaceChildren(el('p',{role:'alert'},'Orbit couldn’t load your details. '+error.message),
      el('div',{class:'first-run-actions'},laterButton(),link('Open your profile','#profile/application','secondary')));
  });
  return modal;
}
