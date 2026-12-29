import { api } from './api.js';
import { el } from './ui.js';
import { extensionMessage } from './browser-connection.js';
import { captureVoiceQuestion } from './voice-capture.js';
import { LESSON, lesson } from './practice-interview.js';

const API='/api/workspace/interview';
const SHORTCUT='D';
const LENGTHS=[[null,'Auto'],[30,'30s'],[60,'60s'],[90,'90s'],[120,'2 min']];
// The small window opens in the size it was last given.
const SIZE_KEY='orbit.web.hirevue-size.v1';
function floatingSize(){
  try{
    const [width,height]=JSON.parse(localStorage.getItem(SIZE_KEY));
    if([width,height].every(value=>Number.isInteger(value) && value>0 && value<4000))return {width,height};
  }catch{}
  return {width:360,height:520};
}
async function placeAtTop(extensionId){
  await extensionMessage(extensionId,'orbit-place-window',{top:Math.round(screen.availTop ?? 0),center:Math.round((screen.availLeft ?? 0)+screen.availWidth/2)});
}
// The writer may wrap a detail in double brackets. The practice answer reads as plain speech.
const plain=text=>String(text||'').replace(/\[\[([\s\S]*?)\]\]/g,'$1');

// Explicit practice sessions only. No background audio recording or upload.
// The displayed answer and controls are the same DOM in the native PiP or fallback.
const WHOLE='Choose Entire Screen, then Share.';
export function interviewCopilot(ctx,{application=null}={}) {
  const {signal}=ctx;
  let pip=null,stream=null,partial=false,request=null,busy=false,ready=false,opening=false;
  let statusText='Connecting…',inputMode='screen',voiceAvailable=false;
  let voiceRequest=null,voiceListening=false;
  const styleKey='orbit.web.script-copilot.style.v1.'+ctx.owner;
  let answerStyle='full',styleExample='';
  try{if(ctx.owner){const saved=JSON.parse(localStorage.getItem(styleKey)||'{}');answerStyle=saved.mode==='outline'?'outline':'full';styleExample=typeof saved.example==='string'?saved.example.slice(0,6000):'';}}catch{}
  const lengthKey='orbit.web.script-copilot.length.v1.'+ctx.owner;
  const jobKey='orbit.web.script-copilot.interview.v1.'+ctx.owner;
  let answerSeconds=null,job={company:'',role:'',description:''};
  try{if(ctx.owner){
    const seconds=Number(localStorage.getItem(lengthKey));if(LENGTHS.some(([value])=>value===seconds))answerSeconds=seconds;
    // Practicing for one application uses that one only, never the role typed in last.
    const saved=application?{company:application.company,role:application.title,description:application.description}:JSON.parse(localStorage.getItem(jobKey)||'{}');
    for(const [key,max] of [['company',160],['role',180],['description',4000]])if(typeof saved[key]==='string')job[key]=saved[key].slice(0,max);
  }}catch{}
  // premium stays true until plans are switched on. freeRemaining is only set for accounts with a daily limit.
  let premium=true,freePerDay=null,freeRemaining=null,freeOnce=false;
  let current=null;
  const video=document.createElement('video');
  video.muted=true;video.autoplay=true;video.playsInline=true;
  video.setAttribute('aria-hidden','true');
  video.style.cssText='position:absolute;width:1px;height:1px;opacity:.01;pointer-events:none;';
  const answer=el('div',{class:'script-answer','aria-live':'polite',tabindex:'0',role:'region','aria-label':'Generated answer',hidden:true});
  const typed=el('textarea',{class:'script-typed',rows:2,maxlength:1200,'aria-label':'Practice question',placeholder:'Type a question · Enter to generate',hidden:true});
  const voiceMeter=el('meter',{min:0,max:1,value:0,'aria-label':'Microphone signal'});
  const voiceNotice=el('p',{class:'script-listening',role:'status',hidden:true},'● Listening · Microphone on',voiceMeter);
  const micSelect=el('select',{'aria-label':'Microphone'},el('option',{value:''},'System default'));
  const micControl=el('label',{class:'script-mic-select',hidden:true},'Microphone',micSelect);
  const signalHint=el('p',{class:'script-signal-hint',hidden:true},'Speak into the selected microphone.');
  async function refreshMics(){
    try{const current=micSelect.value;const devices=await navigator.mediaDevices.enumerateDevices();if(signal.aborted)return;micSelect.replaceChildren(el('option',{value:''},'System default'),...devices.filter(d=>d.kind==='audioinput'&&d.deviceId&&d.deviceId!=='default').map((d,i)=>el('option',{value:d.deviceId},d.label||'Microphone '+(i+1))));micSelect.value=Array.from(micSelect.options).some(o=>o.value===current)?current:'';}catch{}
  }
  const partialText=el('p',{});
  const transcript=el('div',{class:'script-transcript',hidden:true,'aria-live':'polite'},partialText);
  const modes=el('div',{class:'script-modes',role:'group','aria-label':'Question input'});
  const modeButtons=new Map();
  const icons={
    screen:'M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1 M12 17v3 M8 20h8',
    voice:'M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z M5 10v1a7 7 0 0 0 14 0v-1 M12 18v3',
    text:'M5 8V5h14v3 M12 5v14 M9 19h6'
  };
  for(const [id,label] of [['screen','Screen'],['voice','Voice'],['text','Text']]){
    const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');
    icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');
    const path=document.createElementNS(icon.namespaceURI,'path');
    path.setAttribute('d',icons[id]);icon.append(path);
    const button=el('button',{type:'button','aria-pressed':String(id==='screen'),title:label},icon,el('span',{},label));
    button.addEventListener('click',()=>switchMode(id));modeButtons.set(id,button);modes.append(button);
  }
  const status=el('p',{class:'script-status',role:'status','aria-live':'polite'},statusText);
  const spinner=el('span',{class:'script-orbit-spinner','aria-hidden':'true',hidden:true});
  const lengths=el('div',{class:'script-length',role:'group','aria-label':'Answer length'},el('span',{},'Length'));
  const lengthButtons=new Map();
  for(const [seconds,label] of LENGTHS){
    const button=el('button',{type:'button',title:seconds?'':'Uses the time shown with the question, or about a minute'},label);
    button.addEventListener('click',()=>pickLength(seconds));lengthButtons.set(seconds,button);lengths.append(button);
  }
  const detectLabel=el('span',{},'Share screen');
  const keyHint=el('kbd',{class:'script-key','aria-hidden':'true',hidden:true},SHORTCUT);
  const detect=el('button',{type:'button',class:'script-detect',disabled:true,'aria-label':'Share screen'},spinner,detectLabel,keyHint);
  const stop=el('button',{type:'button',class:'script-stop',hidden:true},'Stop sharing');
  const help=el('button',{type:'button',class:'script-help','aria-label':'How it works',title:'How it works',hidden:!lesson.possible()},'?');
  const styleButton=el('button',{type:'button',class:'script-style-button','aria-label':'Answer style',title:'Answer style','aria-expanded':'false'},'Style');
  const controls=el('div',{class:'script-controls'},detect,stop,styleButton,help);
  const format=el('select',{'aria-label':'Answer format'},el('option',{value:'full'},'Full answer'),el('option',{value:'outline'},'Outline only'));
  const example=el('textarea',{'aria-label':'How you speak',placeholder:'Paste answers you have practiced, or anything you have said in your own words…',maxlength:6000,rows:6});
  const company=el('input',{type:'text',maxlength:160,'aria-label':'Company',placeholder:'e.g. Evercore',autocomplete:'off'});
  const role=el('input',{type:'text',maxlength:180,'aria-label':'Role',placeholder:'e.g. Summer analyst',autocomplete:'off'});
  const description=el('textarea',{'aria-label':'Job description',placeholder:'Paste the job description…',maxlength:4000,rows:3});
  const jobPlan=el('p',{class:'script-style-note',hidden:true},'Company answers are part of paid plans. ',el('button',{type:'button',class:'script-inline',onclick:()=>openPlans()},'See what’s included'));
  const notes=new Map((application?.people || []).filter(one=>one.notes).map(one=>[one.id,el('input',{type:'checkbox'})]));
  if(application)company.readOnly=role.readOnly=true;
  const jobFields=el('fieldset',{class:'script-job'},el('div',{class:'script-job-row'},el('label',{},'Company',company),el('label',{},'Role',role)),el('label',{},'Job description (optional)',description),
    ...[...notes].map(([id,box])=>el('label',{class:'script-notes'},box,'Use my notes on '+application.people.find(one=>one.id===id).name)));
  const upload=el('input',{type:'file',accept:'.txt,.md,text/plain,text/markdown','aria-label':'Upload example'});
  const styleStatus=el('p',{class:'script-style-status',role:'status'});
  const saveStyle=el('button',{type:'button',class:'script-style-save'},'Save');
  const cancelStyle=el('button',{type:'button',class:'script-style-cancel'},'Cancel');
  const stylePanel=el('section',{class:'script-style-panel',hidden:true,'aria-label':'Customize answer style'},
    el('h2',{},'Answer style'),
    el('label',{},'How you speak',example),
    el('p',{class:'script-style-note'},'Orbit writes answers the way you talk here. It copies your wording and rhythm, not the facts.'),
    el('label',{class:'script-style-upload'},'Or upload it (.txt / .md)',upload),
    jobFields,jobPlan,el('label',{},'Format',format),
    el('p',{class:'script-style-note'},'For practice or permitted AI use only. When you ask for an answer, AI gets the question, this text, your profile and résumé. Screen sends one picture, Voice sends microphone audio to Qwen while it listens.'),
    styleStatus,el('div',{class:'script-style-actions'},cancelStyle,saveStyle));
  const plansNote=el('p',{class:'script-style-note'});
  const plansPanel=el('section',{class:'script-style-panel script-plans-panel',hidden:true,'aria-label':'Paid plans'},
    el('h2',{},'Included in paid plans'),plansNote,
    el('ul',{class:'script-plans-list'},...[['Unlimited questions','No daily limit.'],['Answers for each company','Add the company, role and job description.']]
      .map(([title,text])=>el('li',{},el('strong',{},title),el('span',{},text)))),
    el('div',{class:'script-style-actions'},el('button',{type:'button',class:'script-style-cancel',onclick:()=>closePanel()},'Not now'),
      el('button',{type:'button',class:'script-style-save',onclick:()=>{closePanel();const main=originalDocument.defaultView;main.location.hash='#plans';main.focus();}},'View plans')));
  // styleOpen covers every panel laid over the practice view.
  let styleOpen=false,openPanel=null,panelTrigger=null,uploadVersion=0;
  function showPanel(panel,trigger,first){
    if(openPanel)openPanel.hidden=true;
    openPanel=panel;panelTrigger=trigger;styleOpen=true;panel.hidden=false;practice.inert=true;panel.scrollTop=0;
    trigger?.setAttribute('aria-expanded','true');update();(first||panel.querySelector('button')).focus();
  }
  function closePanel(){
    if(!openPanel)return;
    uploadVersion++;styleOpen=false;openPanel.hidden=true;openPanel=null;practice.inert=false;
    styleButton.setAttribute('aria-expanded','false');
    const back=panelTrigger;panelTrigger=null;update();back?.focus();
  }
  const closeStyle=closePanel;
  function openPlans(note=''){plansNote.textContent=note;plansNote.hidden=!note;showPanel(plansPanel,null,plansPanel.querySelector('.script-style-save'));}
  styleButton.addEventListener('click',()=>{
    if(styleOpen){closeStyle();return;}
    if(busy)return;
    company.value=job.company;role.value=job.role;description.value=job.description;jobFields.disabled=!premium;jobPlan.hidden=premium;
    format.value=answerStyle;example.value=styleExample;upload.value='';styleStatus.textContent='';
    showPanel(stylePanel,styleButton,example);
  });
  upload.addEventListener('change',async()=>{
    const version=++uploadVersion;const file=upload.files?.[0];if(!file)return;
    if(!/\.(txt|md)$/i.test(file.name)||file.size>24000){styleStatus.textContent='Choose a TXT or Markdown file under 24 KB.';return;}
    try{const value=await file.text();if(!styleOpen||version!==uploadVersion||signal.aborted)return;if(value.length>6000){styleStatus.textContent='Use 6,000 characters or fewer.';return;}example.value=value;styleStatus.textContent='Loaded. Click Save to use it.';}
    catch{if(styleOpen&&version===uploadVersion)styleStatus.textContent='Could not read that file.';}
  });
  cancelStyle.addEventListener('click',closeStyle);
  saveStyle.addEventListener('click',()=>{
    answerStyle=format.value==='outline'?'outline':'full';styleExample=example.value.trim().slice(0,6000);
    try{if(ctx.owner)localStorage.setItem(styleKey,JSON.stringify({mode:answerStyle,example:styleExample}));}catch{say('Style saved for this session only.');}
    if(premium){
      job={company:company.value.trim(),role:role.value.trim(),description:description.value.trim()};
      if(!application)try{if(ctx.owner)localStorage.setItem(jobKey,JSON.stringify(job));}catch{}
      if(application && job.description!==application.description){
        const text=application.description=job.description;
        void api('/api/workspace/next/applications/'+application.id,{method:'PUT',body:{description:text}}).catch(()=>say('The job description was not saved. Try again.',true));
      }
    }
    closeStyle();
    if(premium&&!busy&&ready)say(job.company?'Ready · '+job.company:'Ready');
  });
  // One line that leads through the sample interview, with a ring around the control to use next.
  const lessonText=el('p',{role:'status'}),lessonSkip=el('button',{type:'button',onclick:()=>{lesson.remember(ctx.owner);endLesson();}},'Skip');
  const lessonLine=el('div',{class:'script-lesson',hidden:true},lessonText,lessonSkip);
  let lessonHint='';
  const orb=()=>el('orbit-native-orb',{size:104,'aria-hidden':'true',state:'idle'});
  let lessonLength;
  function endLesson(){lesson.end();lesson.leave();window.focus();}
  // Ended here or on the page: nothing of the sample stays, not even the length tried out.
  function followLesson(){
    if(lesson.step!==null){if(lessonLength===undefined)lessonLength=answerSeconds;}
    else if(lessonLength!==undefined){const before=lessonLength;lessonLength=undefined;stopSharing();pickLength(before);if(ready)say('Ready');}
    update();
  }
  help.addEventListener('click',()=>{stopSharing();if(inputMode!=='screen')switchMode('screen');lesson.begin();window.focus();});
  const introTitle=el('h2'),introText=el('p');
  const intro=el('div',{class:'script-intro'},orb(),introTitle,introText);
  const header=el('header',{class:'script-head'},el(ctx.onClose?'strong':'h1',{},'HireVue'),
    application?el('span',{class:'script-for'},[application.title,application.company].filter(Boolean).join(' at ')):null,
    el('a',{href:'#script',onclick:()=>ctx.onClose?.()},'Script Prompter'));
  const dock=el('div',{class:'script-dock'},modes,lengths,voiceNotice,signalHint,transcript,micControl,typed,controls);
  const fee=el('span',{class:'script-free',hidden:true});
  // Read aloud always, on screen only when something went wrong or a daily limit counts down.
  const feedback=el('div',{class:'script-feedback'},status,fee);
  const practice=el('div',{class:'script-practice'},header,answer,intro,feedback,lessonLine,dock);
  const view=el('section',{class:'orbit-script-mini','aria-label':'HireVue'},practice,stylePanel,plansPanel,video);
  const originalDocument=document;
  function say(message,error=false){statusText=message;status.textContent=message;status.classList.toggle('script-error',error);quiet();}
  function quiet(){feedback.classList.toggle('script-quiet',!status.classList.contains('script-error')&&(fee.hidden||!fee.textContent));}
  function update(){
    const label=inputMode==='voice'?(busy?'Stop':'Start listening'):inputMode==='text'?(busy?'Generating…':'Generate answer'):busy?(stream?'Detecting…':'Connecting…'):(stream?'Detect question':'Share screen');
    detect.disabled=signal.aborted||styleOpen||(inputMode==='voice'?(busy?false:!ready||!voiceAvailable):!ready||busy||(inputMode==='text'&&!typed.value.trim()));
    for(const [id,button] of modeButtons){button.disabled=busy||signal.aborted;button.setAttribute('aria-pressed',String(id===inputMode));}
    typed.hidden=inputMode!=='text';typed.disabled=busy;
    voiceNotice.hidden=!voiceListening;
    signalHint.hidden=!voiceListening||Boolean(partialText.textContent);
    micControl.hidden=inputMode!=='voice'||busy||!voiceAvailable;
    transcript.hidden=inputMode!=='voice'||!partialText.textContent;
    styleButton.disabled=help.disabled=busy||signal.aborted;
    for(const [seconds,button] of lengthButtons){button.disabled=busy||signal.aborted;button.setAttribute('aria-pressed',String(seconds===answerSeconds));}
    view.classList.toggle('script-reading',Boolean(current));
    if(freePerDay!==null)fee.textContent=freeRemaining===null?'':freeRemaining+' of '+freePerDay+(freeOnce?' free answers left':' free left today');
    quiet();
    view.dataset.mode=inputMode;
    const hints={
      screen:partial?['Share your entire screen','Orbit sees only the tab or window you picked, so it misses questions anywhere else. Stop sharing, then choose Entire Screen.']:
        stream?['Show a question','Click Detect question, or press D in this window.']:
        ['Practice from your screen','Share your entire screen, so Orbit finds the question wherever it is. It sends one picture to AI, only when you ask.'],
      voice:['Ask a question aloud','Choose your microphone and start listening when you’re ready. Qwen hears it only while listening.'],
      text:['Practice in your own words','Type an interview question. Press Enter to generate an answer.']
    };
    const [heading,detail]=hints[inputMode];
    introTitle.textContent=heading;introText.textContent=detail;
    styleButton.textContent=answerStyle==='outline'?'Outline':'Style';
    detectLabel.textContent=label;detect.setAttribute('aria-label',label);
    detect.setAttribute('aria-busy',String(busy));
    answer.setAttribute('aria-busy',String(busy));
    spinner.hidden=!busy||inputMode==='voice'||(inputMode==='screen'&&!stream);
    keyHint.hidden=busy||!stream||inputMode!=='screen';
    if(stream&&inputMode==='screen')detect.setAttribute('aria-keyshortcuts',SHORTCUT);else detect.removeAttribute('aria-keyshortcuts');
    stop.hidden=inputMode!=='screen'||!stream;controls.classList.toggle('script-sharing',!stop.hidden);
    const step=lesson.step;
    lessonLine.hidden=step===null;
    if(step!==null){
      const text=step>LESSON.length?'That’s it. You know the basics.':lessonHint||step+' of '+LESSON.length+' · '+LESSON[step-1][1];
      if(lessonText.textContent!==text)lessonText.textContent=text;
      lessonSkip.textContent=step>LESSON.length?'Finish':'Skip';
    }
    detect.classList.toggle('script-lesson-target',!busy&&inputMode==='screen'&&(step===1||step===2));
    lengths.classList.toggle('script-lesson-target',!busy&&step===3);
  }
  function clearAnswer(message=''){
    current=null;
    answer.hidden=!message;answer.classList.remove('script-answer-enter');
    answer.replaceChildren(el('p',{class:'script-placeholder'},message));answer.scrollTop=0;
  }
  function stopSharing(){
    lessonHint='';lesson.again();
    request?.abort();request=null;voiceRequest?.abort();voiceRequest=null;voiceListening=false;partialText.textContent='';busy=false;
    const old=stream;stream=null;partial=false;
    if(old)for(const t of old.getTracks())t.stop();
    video.srcObject=null;clearAnswer();update();
  }
  function showReply(result){
    if(result.assistanceRestricted){clearAnswer('AI assistance is restricted for this question.');say('Use HireVue only for practice or expressly permitted assistance.');return;}
    if(!result.question||!result.answer){if(lesson.step===2)lessonHint='Orbit did not see the sample question. Click Stop sharing, share your entire screen, and keep this page in view.';clearAnswer('No question detected.');say('Try again with a clear practice question.');return;}
    // Keep the full generated answer in a dedicated scroll region. Reset only for a new answer.
    lessonHint='';lesson.reach(3);if(lesson.step!==null)lesson.remember(ctx.owner);
    const outline=result.answerStyle==='outline'&&result.bullets?.length;
    const spoken=plain(outline?result.bullets.join('\n'):result.answer).trim();
    const paragraphs=spoken.split(/\n\s*\n/).filter(Boolean);
    current={question:result.question,answer:spoken,outline:Boolean(outline),company:job.company,role:job.role};
    if(Number.isInteger(result.freeRemaining))freeRemaining=result.freeRemaining;
    if(outline)answer.replaceChildren(el('ul',{class:'script-outline'},...spoken.split('\n').map(bullet=>el('li',{},bullet))));
    else answer.replaceChildren(...paragraphs.map(paragraph=>el('p',{},paragraph.trim())));
    answer.hidden=false;answer.scrollTop=0;
    answer.classList.add('script-answer-enter');
    if(result.missingFacts?.length){
      answer.append(el('p',{class:'script-note'},'Add your real details: '+result.missingFacts.join(' · ')));
    }
    // At the end of the text: which question Orbit read, without taking room from the answer.
    if(inputMode!=='text')answer.append(el('p',{class:'script-note script-asked'},result.question));
    say((result.resumeStatus==='used'?'Built on your résumé.':'Built on your profile.')+' Make the details yours.');
  }
  function snapshot(){
    const w=video.videoWidth,h=video.videoHeight;
    if(!w||!h)throw Error('The shared screen is not ready. Try Detect again.');
    const ratio=Math.min(1,1600/w,1100/h);
    const canvas=originalDocument.createElement('canvas');
    canvas.width=Math.max(1,Math.round(w*ratio));canvas.height=Math.max(1,Math.round(h*ratio));
    const c=canvas.getContext('2d');if(!c)throw Error('Screen capture is unavailable.');
    c.drawImage(video,0,0,canvas.width,canvas.height);
    let image=canvas.toDataURL('image/jpeg',.84);
    if(image.length>590000)image=canvas.toDataURL('image/jpeg',.62);
    if(image.length>590000){canvas.width=Math.round(canvas.width*.7);canvas.height=Math.round(canvas.height*.7);canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);image=canvas.toDataURL('image/jpeg',.65);}
    if(image.length>600000)throw Error('Frame too large. Try Detect again.');
    return image;
  }
  // The previous answer/question must not be visible in the next shared-desktop
  // screenshot. Wait for a newly presented video frame after clearing the UI.
  async function freshSnapshot(selected){
    if(typeof video.requestVideoFrameCallback!=='function')throw Error('Use an up-to-date Chrome or Edge for fresh screen capture.');
    await new Promise(resolve=>setTimeout(resolve,180));
    if(signal.aborted||stream!==selected)throw Error('Sharing ended.');
    return new Promise((resolve,reject)=>{
      const track=selected.getVideoTracks()[0];
      let callback=0,finished=false;
      const cleanup=()=>{clearTimeout(timeout);if(callback)video.cancelVideoFrameCallback(callback);signal.removeEventListener('abort',ended);track?.removeEventListener('ended',ended);};
      function finish(error,value){if(finished)return;finished=true;cleanup();if(error)reject(error);else resolve(value);}
      function ended(){finish(Error('Sharing ended.'));}
      const timeout=setTimeout(()=>finish(Error('No fresh screen frame. Keep the question visible and try Detect again.')),3000);
      signal.addEventListener('abort',ended,{once:true});track?.addEventListener('ended',ended,{once:true});
      callback=video.requestVideoFrameCallback(()=>{
        callback=0;
        if(signal.aborted||stream!==selected||track?.readyState!=='live'){ended();return;}
        try{finish(null,snapshot());}catch(error){finish(error);}
      });
    });
  }
  // Notes about people stay out unless the person ticks them for this practice.
  const noted=()=>(application?.people || []).filter(one=>notes.get(one.id)?.checked).map(one=>'My notes on '+one.name+': '+one.notes).join('\n').slice(0,2000);
  const settings=()=>({mode:'practice',permission:true,...(premium?job:{company:'',role:'',description:''}),...(application?{applicationId:application.id}:{}),background:premium?noted():'',answerStyle,styleExample,answerSeconds});
  // 402 always means the plan: a used-up day or a paid part.
  function refused(error){
    if(error?.status!==402)return false;
    if(/free (answers|rewrites)/.test(error.message)){if(/answers/.test(error.message))freeRemaining=0;openPlans(error.message);}
    else{premium=false;openPlans();}
    return true;
  }
  // Changes keep the answer on screen: a failed rewrite must not cost the one the person has.
  async function reviseAnswer(seconds){
    if(!current||busy||styleOpen||!ready||signal.aborted)return;
    const before=current,ownRequest=new AbortController();
    request=ownRequest;busy=true;say('Changing the length…');update();
    try{
      const result=await api(API+'/coach',{method:'POST',signal:ownRequest.signal,body:{...settings(),answerStyle:before.outline?'outline':answerStyle,answerSeconds:seconds,
        ...(before.company?{company:before.company,role:before.role}:{}),question:before.question,revise:{answer:before.answer,change:'fit'}}});
      if(signal.aborted||request!==ownRequest)return;
      if(!result.answer)throw Error('Could not change this answer. Try again.');
      showReply({...result,question:before.question});
      if(current)Object.assign(current,{company:before.company,role:before.role});
      lesson.reach(4);
    }catch(error){if(!signal.aborted&&!ownRequest.signal.aborted){say('Your answer is unchanged.');if(!refused(error))say(error.message||'Could not change this answer. Try again.',true);}}
    finally{if(request===ownRequest){request=null;busy=false;update();}}
  }
  function pickLength(seconds){
    if(busy||signal.aborted)return;
    answerSeconds=seconds;
    try{if(ctx.owner)seconds?localStorage.setItem(lengthKey,seconds):localStorage.removeItem(lengthKey);}catch{}
    update();
    if(seconds&&current&&!current.outline)void reviseAnswer(seconds);
  }
  async function detectQuestion(){
    if(!ready||busy||styleOpen||signal.aborted)return;
    busy=true;update();
    // Clear previous answer before capture, including the secondary question label.
    clearAnswer(stream?'Reading the current question…':'');say(stream?'Reading question…':WHOLE);
    let ownRequest=null;
    try{
      if(!stream){
        if(!navigator.mediaDevices?.getDisplayMedia)throw Error('Use desktop Chrome or Edge to share a screen.');
        say(WHOLE);
        // Browser must ask the user. Never bypass the picker or force a capture source.
        // The whole screen is what Orbit can follow from one question to the next.
        const selected=await navigator.mediaDevices.getDisplayMedia({video:{displaySurface:'monitor'},audio:false,monitorTypeSurfaces:'include',selfBrowserSurface:'exclude',surfaceSwitching:'exclude'});
        if(signal.aborted){for(const t of selected.getTracks())t.stop();return;}
        const track=selected.getVideoTracks()[0];
        if(!track){for(const t of selected.getTracks())t.stop();throw Error('No screen was selected.');}
        stream=selected;video.srcObject=selected;
        partial=['browser','window'].includes(track.getSettings?.().displaySurface);
        track.addEventListener('ended',()=>{if(stream===selected){stopSharing();say('Sharing ended. Choose Share screen to start again.');}},{once:true});
        update();
        await video.play();
        if(signal.aborted||stream!==selected)return;
        // The first video frame may arrive just after play resolves.
        if(!video.videoWidth||!video.videoHeight)await new Promise((resolve,reject)=>{
          const timeout=setTimeout(()=>{video.removeEventListener('loadeddata',done);reject(Error('Screen is still loading. Try Detect again.'));},4000);
          function done(){clearTimeout(timeout);resolve();}
          video.addEventListener('loadeddata',done,{once:true});
        });
        if(signal.aborted||stream!==selected)return;
        // Sharing grants access, not permission to generate a speculative answer.
        lesson.reach(2);clearAnswer();say(partial?'Only part of your screen is shared.':'Screen shared. Show a question, then Detect.');return;
      }
      if(signal.aborted||!stream)return;
      const selected=stream;
      const image=await freshSnapshot(selected);
      if(signal.aborted||stream!==selected)return;
      ownRequest=new AbortController();request=ownRequest;
      say('Reading question…');
      const result=await api(API+'/coach',{method:'POST',signal:ownRequest.signal,body:{...settings(),image}});
      if(signal.aborted||request!==ownRequest||ownRequest.signal.aborted)return;
      showReply(result);
    }catch(error){
      if(signal.aborted||ownRequest?.signal.aborted)return;
      if(refused(error))say('No new answer.');
      // macOS itself refuses until Chrome may record the screen.
      else if(error?.name==='NotAllowedError' && /system/i.test(error.message))say('Your Mac blocked it. Open System Settings, Privacy & Security, Screen Recording, and turn on Chrome.',true);
      else if(error?.name==='NotAllowedError')say('Sharing cancelled. Choose Share screen to try again.');
      else if(error?.name==='InvalidStateError')say('Focus the Orbit window and click Detect again.',true);
      else say(error.message||'Could not detect the question. Try again.',true);
      clearAnswer('No new answer.');
    }finally{
      if(!ownRequest||request===ownRequest){request=null;busy=false;update();}
    }
  }
  function switchMode(next){
    if(busy||next===inputMode||signal.aborted)return;
    if(styleOpen)closeStyle();
    stopSharing();inputMode=next;if(next==='voice')void refreshMics();
    if(ready)say(next==='voice'&&!voiceAvailable?'Voice service unavailable. Use Screen or Text.':'Ready');
    update();
    if(next==='text')typed.focus();
  }
  function stopVoice(){
    voiceRequest?.abort();request?.abort();voiceListening=false;say('Stopping…');update();
  }
  async function generateFromInput(){
    if(!ready||busy||styleOpen||signal.aborted)return;
    const selected=inputMode;
    if(selected==='voice'&&!voiceAvailable)return;
    if(selected==='text'&&!typed.value.trim())return;
    const ownRequest=new AbortController();
    request=ownRequest;
    if(selected==='voice')voiceRequest=ownRequest;
    busy=true;partialText.textContent='';voiceListening=false;
    clearAnswer(selected==='voice'?'Waiting for a practice question…':'Generating answer…');
    say(selected==='voice'?'Connecting microphone…':'Generating answer…');update();
    try{
      let input;
      if(selected==='voice'){
        const spoken=await captureVoiceQuestion(ownRequest.signal,()=>{
          if(request!==ownRequest||ownRequest.signal.aborted)return;
          voiceListening=true;say('Listening · microphone on');update();void refreshMics();
        },text=>{
          if(request!==ownRequest||ownRequest.signal.aborted)return;
          partialText.textContent=text;update();
        },level=>{
          if(request!==ownRequest||ownRequest.signal.aborted)return;
          voiceMeter.value=Math.min(1,level*12);
          signalHint.textContent=level<0.003?'No signal yet. Speak into the selected microphone.':'Audio detected. Waiting for transcription…';
        },micSelect.value);
        if(request!==ownRequest||signal.aborted||ownRequest.signal.aborted)return;
        voiceListening=false;partialText.textContent=spoken;update();
        if(!spoken){say('No clear question detected. Start again.',true);clearAnswer();return;}
        input={voiceTranscript:spoken};say('Identifying question…');
      }else input={question:typed.value.trim()};
      const result=await api(API+'/coach',{method:'POST',signal:ownRequest.signal,body:{...settings(),...input}});
      if(signal.aborted||request!==ownRequest||ownRequest.signal.aborted)return;
      showReply(result);
    }catch(error){
      if(signal.aborted||request!==ownRequest||ownRequest.signal.aborted)return;
      clearAnswer('No new answer.');
      if(refused(error))say('No new answer.');
      else say(error?.name==='NotAllowedError'?'Microphone permission denied. Allow microphone access in browser site settings and your operating system.':error.message||'Could not generate an answer.',true);
    }finally{
      if(request===ownRequest){
        request=null;voiceRequest=null;busy=false;voiceListening=false;
        if(ownRequest.signal.aborted)say('Voice stopped.');
        update();
      }
    }
  }
  typed.addEventListener('input',update);
  typed.addEventListener('keydown',event=>{
    if(event.key!=='Enter'||event.shiftKey||event.isComposing||event.keyCode===229)return;
    event.preventDefault();
    if(!event.repeat&&inputMode==='text'&&!detect.disabled)void generateFromInput();
  },{signal});
  detect.addEventListener('click',()=>{
    if(inputMode==='screen')void detectQuestion();
    else if(inputMode==='voice'&&busy)stopVoice();
    else void generateFromInput();
  });
  stop.addEventListener('click',()=>{stopSharing();say('Sharing stopped.');});
  function keyboard(event){
    if(event.key==='Escape'&&styleOpen&&!event.isComposing){
      event.preventDefault();event.stopPropagation();closeStyle();return;
    }
    if(event.repeat||event.isComposing||event.defaultPrevented||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return;
    if(inputMode!=='screen'||!stream||!ready||busy||styleOpen||signal.aborted||event.key?.toLowerCase()!=='d')return;
    const target=event.target;
    if(target?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]'))return;
    // Only the focused native window or the inline Copilot itself can consume D.
    if(event.currentTarget!==pip&&!view.contains(target))return;
    event.preventDefault();void detectQuestion();
  }
  view.addEventListener('keydown',keyboard,{signal});
  view.openFloating=async()=>{
    if(!window.documentPictureInPicture||opening||signal.aborted)return false;
    if(pip&&!pip.closed){pip.focus();return true;}
    opening=true;
    try{
      // Must be invoked synchronously from the navigation click's user activation.
      const win=await window.documentPictureInPicture.requestWindow({...floatingSize(),preferInitialWindowPlacement:true});
      if(signal.aborted){win.close();return false;}
      pip=win;
      // Top middle, near the camera. Chrome opens it in a corner and only the extension can move it.
      void placeAtTop(ctx.config?.extensionId || '').catch(()=>{});
      win.addEventListener('resize',()=>{
        try{if(win.innerWidth>0 && win.innerHeight>0)localStorage.setItem(SIZE_KEY,JSON.stringify([win.innerWidth,win.innerHeight]));}catch{}
      },{signal});
      const doc=win.document;doc.title='HireVue';
      // Chromium can leave a new PiP document unstyled while its stylesheet request is pending.
      // Carry the exact Copilot rules already loaded by this version of the workspace.
      const sources=['/app/bundle/styles.css','/app/interview-copilot.css'].map(path=>new URL(path,location.origin).href);
      try{
        const source=Array.from(originalDocument.styleSheets).find(sheet=>sources.includes(sheet.href?.split('?')[0]));
        const rules=Array.from(source.cssRules,rule=>rule.cssText).filter(css=>css.includes('script-'));
        if(!rules.length)throw Error('Copilot styles missing');
        const sheet=new win.CSSStyleSheet();
        sheet.replaceSync(rules.join('\n'));
        doc.adoptedStyleSheets=[sheet];
      }catch{
        const css=doc.createElement('link');css.rel='stylesheet';css.href=sources[1];doc.head.append(css);
      }
      doc.body.classList.add('orbit-script-pip');
      doc.body.append(view);
      win.addEventListener('keydown',keyboard,{signal});
      win.addEventListener('pagehide',()=>{
        if(pip===win){pip=null;stopSharing();ctx.onClose?.();}
      },{once:true});
      return true;
    }catch{say('Floating window unavailable. Use Detect here.');return false;}
    finally{opening=false;}
  };
  signal.addEventListener('abort',()=>{stopSharing();if(pip&&!pip.closed){const win=pip;pip=null;win.close();}},{once:true});
  const retry=el('button',{type:'button',class:'script-retry',hidden:true,onclick:connect},'Retry');
  status.after(retry);
  lesson.opened(true);signal.addEventListener('abort',()=>lesson.opened(false),{once:true});
  lesson.watch(followLesson,signal);
  let connecting=false;
  async function connect(){
    if(connecting||signal.aborted)return;
    connecting=true;retry.hidden=true;say('Connecting…');
    try{
      const result=await api(API+'/config',{signal});
      if(signal.aborted)return;
      ready=result.enabled===true;
      premium=result.premium!==false;freeOnce=result.freeOnce===true;freePerDay=Number.isInteger(result.freePerDay)&&!premium?result.freePerDay:null;
      freeRemaining=Number.isInteger(result.freeRemaining)?result.freeRemaining:null;
      fee.hidden=!ready||!Number.isInteger(result.creditsPerAnswer)||(premium&&Number.isInteger(result.freePerDay));
      fee.textContent=result.creditsPerAnswer>0?result.creditsPerAnswer+' credits per answer':'';
    }catch{ready=false;}finally{connecting=false;}
    if(signal.aborted)return;
    retry.hidden=ready;
    say(!ready?'AI service unavailable.':inputMode==='voice'&&!voiceAvailable?'Voice service unavailable. Use Screen or Text.':premium&&job.company?'Ready · '+job.company:'Ready',!ready);
    update();
  }
  void connect();
  void api(API+'/voice/config',{signal}).then(result=>{if(!signal.aborted){voiceAvailable=result.enabled===true;if(ready&&inputMode==='voice'&&!busy)say(voiceAvailable?'Ready':'Voice service unavailable. Use Screen or Text.',!voiceAvailable);update();}}).catch(()=>{});
  update();
  return view;
}
