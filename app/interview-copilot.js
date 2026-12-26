import { api } from './api.js';
import { el } from './ui.js';
import { captureVoiceQuestion } from './voice-capture.js';

const API='/api/workspace/interview';
const SHORTCUT='D';
const LENGTHS=[[null,'Auto'],[30,'30s'],[60,'60s'],[90,'90s'],[120,'2 min']];
const MAX_REHEARSAL=180;
const clock=seconds=>Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0');
// The writer may wrap a detail in double brackets. The practice answer reads as plain speech.
const plain=text=>String(text||'').replace(/\[\[([\s\S]*?)\]\]/g,'$1');

// Explicit practice sessions only. No background audio recording or upload.
// The displayed answer and controls are the same DOM in the native PiP or fallback.
export function interviewCopilot(ctx) {
  const {signal}=ctx;
  let pip=null,stream=null,request=null,busy=false,ready=false,opening=false;
  let statusText='Connecting…',inputMode='screen',voiceAvailable=false;
  let voiceRequest=null,voiceListening=false;
  const guideKey='orbit.web.script-copilot.tutorial.v2.'+(ctx.owner||'local');
  let seenGuide=false;
  try{seenGuide=localStorage.getItem(guideKey)==='1';}catch{}
  let guideOpen=!seenGuide;
  const styleKey='orbit.web.script-copilot.style.v1.'+ctx.owner;
  let answerStyle='full',styleExample='';
  try{if(ctx.owner){const saved=JSON.parse(localStorage.getItem(styleKey)||'{}');answerStyle=saved.mode==='outline'?'outline':'full';styleExample=typeof saved.example==='string'?saved.example.slice(0,6000):'';}}catch{}
  const lengthKey='orbit.web.script-copilot.length.v1.'+ctx.owner;
  const jobKey='orbit.web.script-copilot.interview.v1.'+ctx.owner;
  let answerSeconds=null,job={company:'',role:'',description:''};
  try{if(ctx.owner){
    const seconds=Number(localStorage.getItem(lengthKey));if(LENGTHS.some(([value])=>value===seconds))answerSeconds=seconds;
    const saved=JSON.parse(localStorage.getItem(jobKey)||'{}');
    for(const [key,max] of [['company',160],['role',180],['description',4000]])if(typeof saved[key]==='string')job[key]=saved[key].slice(0,max);
  }}catch{}
  // premium stays true until plans are switched on. freeRemaining is only set for accounts with a daily limit.
  let premium=true,freePerDay=null,freeRemaining=null;
  let current=null,rehearsing=false,rehearsalStop=null;
  const video=document.createElement('video');
  video.muted=true;video.autoplay=true;video.playsInline=true;
  video.setAttribute('aria-hidden','true');
  video.style.cssText='position:absolute;width:1px;height:1px;opacity:.01;pointer-events:none;';
  const answer=el('div',{class:'script-answer','aria-live':'polite',tabindex:'0',role:'region','aria-label':'Generated answer',hidden:true});
  const detectedText=el('p',{});
  const detected=el('details',{class:'script-question',hidden:true},el('summary',{},'Question'),detectedText);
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
    const button=el('button',{type:'button','aria-pressed':String(id==='screen')},icon,label);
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
  const natural=el('button',{type:'button',onclick:()=>void reviseAnswer('natural')},'More natural');
  const another=el('button',{type:'button',onclick:()=>void reviseAnswer('another')},'Try another');
  const saveAnswer=el('button',{type:'button',onclick:()=>void keepAnswer()},'Save');
  const practiseAnswer=el('button',{type:'button',class:'script-practise','aria-label':'Practice aloud',onclick:()=>openRehearsal()},'Practice');
  const actions=el('div',{class:'script-actions',role:'group','aria-label':'This answer',hidden:true},natural,another,saveAnswer,practiseAnswer);
  const savedButton=el('button',{type:'button',class:'script-saved-button','aria-expanded':'false',onclick:()=>void openSaved()},'Saved');
  const detectLabel=el('span',{},'Share screen');
  const keyHint=el('kbd',{class:'script-key','aria-hidden':'true',hidden:true},SHORTCUT);
  const detect=el('button',{type:'button',class:'script-detect',disabled:true,'aria-label':'Share screen'},spinner,detectLabel,keyHint);
  const stop=el('button',{type:'button',class:'script-stop',hidden:true},'Stop sharing');
  const disclosure=el('span',{class:'script-data-use'});
  const privacy=el('p',{class:'script-disclosure'},'Practice or permitted AI use only. ',disclosure);
  const help=el('button',{type:'button',class:'script-help','aria-label':'How it works',title:'How it works','aria-expanded':String(guideOpen)},'?');
  const styleButton=el('button',{type:'button',class:'script-style-button','aria-label':'Answer style',title:'Answer style','aria-expanded':'false'},'Style');
  const controls=el('div',{class:'script-controls'},detect,stop,styleButton,help);
  const format=el('select',{'aria-label':'Answer format'},el('option',{value:'full'},'Full answer'),el('option',{value:'outline'},'Outline only'));
  const example=el('textarea',{'aria-label':'Example answer',placeholder:'Paste an answer in your own speaking style…',maxlength:6000,rows:5});
  const company=el('input',{type:'text',maxlength:160,'aria-label':'Company',placeholder:'e.g. Evercore',autocomplete:'off'});
  const role=el('input',{type:'text',maxlength:180,'aria-label':'Role',placeholder:'e.g. Summer analyst',autocomplete:'off'});
  const description=el('textarea',{'aria-label':'Job description',placeholder:'Paste the job description…',maxlength:4000,rows:3});
  const jobPlan=el('p',{class:'script-style-note',hidden:true},'Company answers are part of paid plans. ',el('button',{type:'button',class:'script-inline',onclick:()=>openPlans()},'See what’s included'));
  const jobFields=el('fieldset',{class:'script-job'},el('div',{class:'script-job-row'},el('label',{},'Company',company),el('label',{},'Role',role)),el('label',{},'Job description (optional)',description));
  const upload=el('input',{type:'file',accept:'.txt,.md,text/plain,text/markdown','aria-label':'Upload example'});
  const styleStatus=el('p',{class:'script-style-status',role:'status'});
  const saveStyle=el('button',{type:'button',class:'script-style-save'},'Save');
  const cancelStyle=el('button',{type:'button',class:'script-style-cancel'},'Cancel');
  const stylePanel=el('section',{class:'script-style-panel',hidden:true,'aria-label':'Customize answer style'},
    el('h2',{},'Answer style'),
    el('p',{class:'script-style-note'},'Orbit uses your saved profile and résumé. Add the interview you are preparing for and an example of your tone.'),
    jobFields,jobPlan,el('label',{},'Format',format),
    el('label',{},'Example answer (optional)',example),
    el('label',{class:'script-style-upload'},'Upload example (.txt / .md)',upload),
    el('p',{class:'script-style-note'},'Your example stays in this browser until you generate an answer. Then Orbit shares it with AI as a style reference.'),
    styleStatus,el('div',{class:'script-style-actions'},cancelStyle,saveStyle));
  const savedList=el('div',{class:'script-saved-list'});
  const savedPanel=el('section',{class:'script-style-panel script-saved-panel',hidden:true,'aria-label':'Saved answers'},
    el('h2',{},'Saved answers'),savedList,el('div',{class:'script-style-actions'},el('button',{type:'button',class:'script-style-cancel',onclick:()=>closePanel()},'Close')));
  const plansNote=el('p',{class:'script-style-note'});
  const plansPanel=el('section',{class:'script-style-panel script-plans-panel',hidden:true,'aria-label':'Paid plans'},
    el('h2',{},'Included in paid plans'),plansNote,
    el('ul',{class:'script-plans-list'},...[['Unlimited questions','No daily limit.'],['Answers for each company','Add the company, role and job description.'],
      ['Saved answers','Build your own set and reuse it for the next interview.'],['Practice aloud','Say it yourself and see what you missed.']]
      .map(([title,text])=>el('li',{},el('strong',{},title),el('span',{},text)))),
    el('div',{class:'script-style-actions'},el('button',{type:'button',class:'script-style-cancel',onclick:()=>closePanel()},'Not now'),
      el('button',{type:'button',class:'script-style-save',onclick:()=>{closePanel();const main=originalDocument.defaultView;main.location.hash='#billing';main.focus();}},'View plans')));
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
    styleButton.setAttribute('aria-expanded','false');savedButton.setAttribute('aria-expanded','false');
    const back=panelTrigger;panelTrigger=null;update();back?.focus();
  }
  const closeStyle=closePanel;
  function openPlans(note=''){plansNote.textContent=note;plansNote.hidden=!note;showPanel(plansPanel,null,plansPanel.querySelector('.script-style-save'));}
  styleButton.addEventListener('click',()=>{
    if(styleOpen){closeStyle();return;}
    if(busy)return;
    company.value=job.company;role.value=job.role;description.value=job.description;jobFields.disabled=!premium;jobPlan.hidden=premium;
    format.value=answerStyle;example.value=styleExample;upload.value='';styleStatus.textContent='';
    showPanel(stylePanel,styleButton,premium?company:format);
  });
  upload.addEventListener('change',async()=>{
    const version=++uploadVersion;const file=upload.files?.[0];if(!file)return;
    if(!/\.(txt|md)$/i.test(file.name)||file.size>24000){styleStatus.textContent='Choose a TXT or Markdown file under 24 KB.';return;}
    try{const value=await file.text();if(!styleOpen||version!==uploadVersion||signal.aborted)return;if(value.length>6000){styleStatus.textContent='Example must be 6,000 characters or fewer.';return;}example.value=value;styleStatus.textContent='Example loaded. Click Save to apply.';}
    catch{if(styleOpen&&version===uploadVersion)styleStatus.textContent='Could not read that file.';}
  });
  cancelStyle.addEventListener('click',closeStyle);
  saveStyle.addEventListener('click',()=>{
    answerStyle=format.value==='outline'?'outline':'full';styleExample=example.value.trim().slice(0,6000);
    try{if(ctx.owner)localStorage.setItem(styleKey,JSON.stringify({mode:answerStyle,example:styleExample}));}catch{say('Style saved for this session only.');}
    if(premium){
      job={company:company.value.trim(),role:role.value.trim(),description:description.value.trim()};
      try{if(ctx.owner)localStorage.setItem(jobKey,JSON.stringify(job));}catch{}
    }
    closeStyle();
    if(premium&&!busy&&ready)say(job.company?'Ready · '+job.company:'Ready');
  });
  let guideStep=0;
  const guideSteps=[
    ['Practice an interview question','Share a question on screen, say it aloud, or type it below.'],
    ['Get a practice answer','Share a window, then press D to read one question. Orbit waits for you before taking a snapshot.'],
    ['Make it sound like you','Pick a length. Open Style to add the company, an outline or a writing sample.']
  ];
  const guideDone=el('button',{type:'button',class:'script-guide-done'},'Next →');
  const guideSkip=el('button',{type:'button',class:'script-guide-skip'},'Skip');
  const guideBack=el('button',{type:'button',class:'script-guide-back',hidden:true},'Back');
  const guideCount=el('span',{class:'script-tour-count'});
  const orb=()=>el('orbit-native-orb',{size:104,'aria-hidden':'true',state:'idle'});
  const guideTitle=el('h2'),guideText=el('p');
  const guide=el('section',{class:'script-guide',hidden:!guideOpen,'aria-label':'How to use Script Copilot'},
    orb(),el('div',{'aria-live':'polite'},guideTitle,guideText),
    el('div',{class:'script-tour-footer'},guideBack,guideCount,guideDone,guideSkip));
  function renderGuide(){
    const [title,body]=guideSteps[guideStep];
    guideCount.textContent='GET STARTED · '+(guideStep+1)+'/'+guideSteps.length;
    guideTitle.textContent=title;guideText.textContent=body;
    guideBack.hidden=guideStep===0;guideDone.textContent=guideStep===guideSteps.length-1?'Done':'Next →';
  }
  function dismissGuide(){
    guideOpen=false;guide.hidden=true;help.setAttribute('aria-expanded','false');
    try{localStorage.setItem(guideKey,'1');}catch{}
  }
  const finishTour=()=>{dismissGuide();modeButtons.get(inputMode).focus();};
  guideSkip.addEventListener('click',finishTour);
  guideBack.addEventListener('click',()=>{if(guideStep>0){guideStep--;renderGuide();if(guideBack.hidden)guideDone.focus();}});
  guideDone.addEventListener('click',()=>{if(guideStep===guideSteps.length-1)finishTour();else{guideStep++;renderGuide();}});
  help.addEventListener('click',()=>{
    if(guideOpen){dismissGuide();return;}
    guideStep=0;guideOpen=true;guide.hidden=false;help.setAttribute('aria-expanded','true');renderGuide();guideDone.focus();
  });
  renderGuide();
  const introTitle=el('h2'),introText=el('p');
  const intro=el('div',{class:'script-intro'},orb(),introTitle,introText);
  const header=el('header',{class:'script-head'},el(ctx.onClose?'strong':'h1',{},'Script Copilot'),
    el('a',{href:'#script',onclick:()=>ctx.onClose?.()},'Script Prompter'));
  const rehearsal=el('section',{class:'script-rehearsal','aria-label':'Practice aloud',hidden:true});
  const dock=el('div',{class:'script-dock'},modes,lengths,voiceNotice,signalHint,transcript,micControl,typed,controls);
  const fee=el('span',{class:'script-free',hidden:true});
  const practice=el('div',{class:'script-practice'},header,answer,actions,detected,intro,guide,rehearsal,
    el('div',{class:'script-feedback'},status,savedButton,fee),dock,privacy);
  const view=el('section',{class:'orbit-script-mini','aria-label':'Script Copilot'},practice,stylePanel,savedPanel,plansPanel,video);
  const originalDocument=document;
  function say(message,error=false){statusText=message;status.textContent=message;status.classList.toggle('script-error',error);}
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
    actions.hidden=!current;
    for(const button of actions.children)button.disabled=busy||!ready||signal.aborted;
    saveAnswer.textContent=current?.saved?'Saved ✓':'Save';
    savedButton.disabled=busy||!ready||signal.aborted;
    view.classList.toggle('script-rehearsing',rehearsing);rehearsal.hidden=!rehearsing;
    if(freePerDay!==null)fee.textContent=freeRemaining===null?'':freeRemaining+' of '+freePerDay+' free left today';
    view.dataset.mode=inputMode;
    const hints={
      screen:stream?['Show a question','Choose Detect question or press D while Copilot is focused.']:
        ['Practice from your screen','Share a tab or window with a question. You choose when Orbit reads it.'],
      voice:['Ask a question aloud','Choose your microphone and start listening when you’re ready.'],
      text:['Practice in your own words','Type an interview question. Press Enter to generate an answer.']
    };
    const [heading,detail]=hints[inputMode];
    introTitle.textContent=heading;introText.textContent=detail;
    disclosure.textContent=inputMode==='voice'?'While listening, Qwen receives microphone audio. AI uses the transcript and saved context.':
      inputMode==='screen'?'Detect sends one frame and relevant saved context to AI.':
      'Generate sends your question and relevant saved context to AI.';
    styleButton.textContent=answerStyle==='outline'?'Outline':'Style';
    detectLabel.textContent=label;detect.setAttribute('aria-label',label);
    detect.setAttribute('aria-busy',String(busy));
    answer.setAttribute('aria-busy',String(busy));
    spinner.hidden=!busy||inputMode==='voice'||(inputMode==='screen'&&!stream);
    keyHint.hidden=busy||!stream||inputMode!=='screen';
    if(stream&&inputMode==='screen')detect.setAttribute('aria-keyshortcuts',SHORTCUT);else detect.removeAttribute('aria-keyshortcuts');
    stop.hidden=inputMode!=='screen'||!stream;
  }
  function clearAnswer(message=''){
    current=null;actions.hidden=true;
    answer.hidden=!message;answer.classList.remove('script-answer-enter');
    answer.replaceChildren(el('p',{class:'script-placeholder'},message));answer.scrollTop=0;
    detected.hidden=true;detected.open=false;detectedText.textContent='';
  }
  function stopSharing(){
    request?.abort();request=null;voiceRequest?.abort();voiceRequest=null;voiceListening=false;partialText.textContent='';busy=false;
    const old=stream;stream=null;
    if(old)for(const t of old.getTracks())t.stop();
    video.srcObject=null;clearAnswer();update();
  }
  function showReply(result){
    if(result.assistanceRestricted){clearAnswer('AI assistance is restricted for this question.');say('Use Script Copilot only for practice or expressly permitted assistance.');return;}
    if(!result.question||!result.answer){clearAnswer('No question detected.');say('Try again with a clear practice question.');return;}
    // Keep the full generated answer in a dedicated scroll region. Reset only for a new answer.
    dismissGuide();
    const outline=result.answerStyle==='outline'&&result.bullets?.length;
    const spoken=plain(outline?result.bullets.join('\n'):result.answer).trim();
    const paragraphs=spoken.split(/\n\s*\n/).filter(Boolean);
    current={question:result.question,answer:spoken,outline:Boolean(outline),seconds:result.targetSeconds||null,company:job.company,role:job.role,id:result.id||null,saved:Boolean(result.id)};
    if(Number.isInteger(result.freeRemaining))freeRemaining=result.freeRemaining;
    if(outline)answer.replaceChildren(el('ul',{class:'script-outline'},...spoken.split('\n').map(bullet=>el('li',{},bullet))));
    else answer.replaceChildren(...paragraphs.map(paragraph=>el('p',{},paragraph.trim())));
    answer.hidden=false;answer.scrollTop=0;
    answer.classList.add('script-answer-enter');
    if(result.missingFacts?.length){
      answer.append(el('p',{class:'script-note'},'Add your real details: '+result.missingFacts.join(' · ')));
    }
    detectedText.textContent=result.question;detected.open=false;detected.hidden=false;
    say(result.id?'Saved answer':(result.resumeStatus==='used'?'Built on your résumé.':'Built on your profile.')+' Make the details yours.');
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
    if(image.length>600000)throw Error('Frame too large. Select a smaller window.');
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
  const settings=()=>({mode:'practice',permission:true,...(premium?job:{company:'',role:'',description:''}),background:'',answerStyle,styleExample,answerSeconds});
  // 402 always means the plan: a used-up day or a paid part.
  function refused(error){
    if(error?.status!==402)return false;
    if(/free (answers|rewrites)/.test(error.message)){if(/answers/.test(error.message))freeRemaining=0;openPlans(error.message);}
    else{premium=false;openPlans();}
    return true;
  }
  // Changes keep the answer on screen: a failed rewrite must not cost the one the person has.
  async function reviseAnswer(change,seconds=answerSeconds){
    if(!current||busy||styleOpen||!ready||signal.aborted)return;
    const before=current,ownRequest=new AbortController();
    request=ownRequest;busy=true;say(change==='fit'?'Changing the length…':change==='natural'?'Making it sound natural…':'Writing another answer…');update();
    try{
      const result=await api(API+'/coach',{method:'POST',signal:ownRequest.signal,body:{...settings(),answerStyle:before.outline?'outline':answerStyle,answerSeconds:seconds,
        ...(before.company?{company:before.company,role:before.role}:{}),question:before.question,revise:{answer:before.answer,change}}});
      if(signal.aborted||request!==ownRequest)return;
      if(!result.answer)throw Error('Could not change this answer. Try again.');
      const kept={id:before.id,company:before.company,role:before.role};
      showReply({...result,question:before.question});
      // Saving again updates the same saved answer.
      if(current)Object.assign(current,kept,{saved:Boolean(before.saved&&current.answer===before.answer)});
    }catch(error){if(!signal.aborted&&!ownRequest.signal.aborted){say('Your answer is unchanged.');if(!refused(error))say(error.message||'Could not change this answer. Try again.',true);}}
    finally{if(request===ownRequest){request=null;busy=false;update();}}
  }
  function pickLength(seconds){
    if(busy||signal.aborted)return;
    answerSeconds=seconds;
    try{if(ctx.owner)seconds?localStorage.setItem(lengthKey,seconds):localStorage.removeItem(lengthKey);}catch{}
    update();
    if(seconds&&current&&!current.outline)void reviseAnswer('fit',seconds);
  }
  async function keepAnswer(){
    if(!current||current.saved||busy||signal.aborted)return;
    if(!premium){openPlans();return;}
    const item=current;saveAnswer.disabled=true;
    try{
      const {answer:saved}=await api(API+'/answers',{method:'POST',signal,body:{...(item.id?{id:item.id}:{}),question:item.question,answer:item.answer,company:item.company,role:item.role}});
      item.id=saved.id;item.saved=true;if(current===item)say('Saved. Open it any time from Saved.');
    }catch(error){if(!signal.aborted&&!refused(error))say(error.message||'Could not save this answer. Try again.',true);}
    finally{if(!signal.aborted)update();}
  }
  async function openSaved(){
    if(busy||signal.aborted)return;
    savedList.replaceChildren(el('p',{class:'script-style-note'},'Loading…'));
    showPanel(savedPanel,savedButton);
    try{
      const {answers=[]}=await api(API+'/answers',{signal});
      if(signal.aborted||openPanel!==savedPanel)return;
      const empty=()=>savedList.replaceChildren(el('p',{class:'script-style-note'},premium?'Nothing saved yet. Save an answer to use it again in your next interview.':'Saved answers are part of paid plans.'),
        ...(premium?[]:[el('button',{type:'button',class:'script-inline',onclick:()=>openPlans()},'See what’s included')]));
      if(!answers.length){empty();return;}
      savedList.replaceChildren(...answers.map(item=>{
        const open=el('button',{type:'button',class:'script-saved-item'},el('strong',{},item.question),
          el('span',{},[item.company,item.role].filter(Boolean).join(' · ')||item.answer.slice(0,90)));
        const remove=el('button',{type:'button',class:'script-saved-remove','aria-label':'Delete: '+item.question},'Delete');
        const row=el('div',{class:'script-saved-row'},open,remove);
        open.addEventListener('click',()=>{
          closePanel();showReply({...item,answerStyle:'full'});
          if(current)Object.assign(current,{company:item.company||'',role:item.role||''});
          update();answer.focus();
        });
        // The second press deletes, so one slip never costs an answer.
        remove.addEventListener('click',async()=>{
          if(remove.dataset.sure!=='1'){remove.dataset.sure='1';remove.textContent='Delete?';return;}
          remove.disabled=true;
          try{
            await api(API+'/answers/'+item.id,{method:'DELETE',signal});row.remove();
            if(current?.id===item.id)Object.assign(current,{id:null,saved:false});
            if(!savedList.childElementCount)empty();
          }catch(error){if(!signal.aborted){remove.disabled=false;remove.textContent='Try again';}}
        });
        return row;
      }));
    }catch(error){if(!signal.aborted)savedList.replaceChildren(el('p',{class:'script-style-note script-error'},error.message||'Could not load saved answers. Try again.'));}
  }
  function closeRehearsal(){
    rehearsalStop?.();rehearsalStop=null;rehearsing=false;rehearsal.replaceChildren();update();
    if(current)practiseAnswer.focus();
  }
  function openRehearsal(){
    if(!current||busy||signal.aborted)return;
    if(!premium){openPlans();return;}
    const item=current,goal=answerSeconds||item.seconds||60;
    rehearsing=true;
    const show=(...nodes)=>{rehearsal.replaceChildren(el('p',{class:'script-rehearsal-question'},item.question),...nodes.filter(Boolean));rehearsal.scrollTop=0;};
    const button=(label,run,main=false)=>el('button',{type:'button',class:main?'script-detect':'script-stop',onclick:run},label);
    function begin(problem=''){
      const start=button('Start speaking',()=>void speak(),true);start.disabled=!voiceAvailable;
      show(el('p',{class:'script-rehearsal-hint'},'Your sample answer is hidden. Say it in your own words, in about '+clock(goal)+'.'),
        problem||!voiceAvailable?el('p',{class:'script-error',role:'alert'},problem||'Voice service unavailable. Try again later.'):null,
        el('div',{class:'script-rehearsal-actions'},button('Back',closeRehearsal),start),
        el('p',{class:'script-rehearsal-note'},'Qwen receives your microphone audio while you speak. AI reviews the transcript. Orbit does not keep the recording.'));
      update();(start.disabled?rehearsal.querySelector('.script-stop'):start).focus();
    }
    async function speak(){
      const abort=new AbortController(),finish=new AbortController();
      let started=0,ticking=0;
      const time=el('p',{class:'script-rehearsal-time',role:'timer'},'0:00');
      const words=el('p',{class:'script-rehearsal-words'},'Connecting microphone…');
      const level=el('meter',{min:0,max:1,value:0,'aria-label':'Microphone signal'});
      const done=button('Finish',()=>{done.disabled=true;done.textContent='Finishing…';finish.abort();},true);done.disabled=true;
      show(el('div',{class:'script-rehearsal-live'},time,el('span',{},'of '+clock(goal)),level),words,
        el('div',{class:'script-rehearsal-actions'},button('Cancel',()=>{rehearsalStop?.();begin();}),done));
      const halt=()=>{clearInterval(ticking);abort.abort();};
      rehearsalStop=halt;signal.addEventListener('abort',halt,{once:true});
      let seconds=0;finish.signal.addEventListener('abort',()=>{seconds=(performance.now()-started)/1000;clearInterval(ticking);},{once:true});
      try{
        const spoken=await captureVoiceQuestion(abort.signal,()=>{
          started=performance.now();done.disabled=false;words.textContent='Listening. Take your time.';done.focus();
          ticking=setInterval(()=>{
            const now=(performance.now()-started)/1000;time.textContent=clock(now);time.classList.toggle('script-over',now>goal);
            if(now>=MAX_REHEARSAL)finish.abort();
          },250);
        },text=>{if(text){words.textContent=text;words.scrollTop=words.scrollHeight;}},value=>{level.value=Math.min(1,value*12);},micSelect.value,finish.signal);
        if(abort.signal.aborted||rehearsalStop!==halt)return;
        if(!spoken){begin('Nothing was heard. Check the microphone and try again.');return;}
        words.textContent=spoken;done.textContent='Reviewing…';
        const result=await api(API+'/feedback',{method:'POST',signal:abort.signal,body:{question:item.question,sampleAnswer:item.answer,spokenAnswer:spoken,seconds:Math.max(1,Math.min(600,seconds))}});
        if(abort.signal.aborted||rehearsalStop!==halt)return;
        report(result,spoken);
      }catch(error){
        if(abort.signal.aborted||signal.aborted||rehearsalStop!==halt)return;
        if(error?.status===402){closeRehearsal();refused(error);return;}
        begin(error?.name==='NotAllowedError'?'Allow microphone access for this site in your browser, then try again.':error.message||'Could not review this answer. Try again.');
      }finally{clearInterval(ticking);signal.removeEventListener('abort',halt);}
    }
    function report(result,spoken){
      const over=result.seconds-goal;
      const timing=Math.abs(over)<=Math.max(5,goal*.12)?'On time':over>0?over+'s over':-over+'s short';
      const points=(title,list,mark)=>list?.length?el('div',{class:'script-points script-points-'+mark},el('h3',{},title),el('ul',{},...list.map(text=>el('li',{},text)))):null;
      show(el('p',{class:'script-rehearsal-facts'},el('strong',{},clock(result.seconds)),' · '+timing+' · '+result.perMinute+' '+result.unit+' a minute'),
        el('p',{class:'script-rehearsal-summary'},result.summary),points('Worked',result.good,'good'),points('Missing',result.missing,'missing'),
        result.next?points('Next try',[result.next],'next'):null,
        el('details',{class:'script-question script-heard'},el('summary',{},'What you said'),el('p',{},spoken)),
        el('div',{class:'script-rehearsal-actions'},button('Show answer',closeRehearsal),button('Try again',()=>void speak(),true)));
      rehearsal.querySelector('.script-detect').focus();
    }
    begin();
  }
  async function detectQuestion(){
    if(!ready||busy||styleOpen||rehearsing||signal.aborted)return;
    busy=true;update();
    // Clear previous answer before capture, including the secondary question label.
    clearAnswer(stream?'Reading the current question…':'');say(stream?'Reading question…':'Choose a screen, window or tab.');
    let ownRequest=null;
    try{
      if(!stream){
        if(!navigator.mediaDevices?.getDisplayMedia)throw Error('Use desktop Chrome or Edge to share a screen.');
        say('Choose a screen, window or tab.');
        // Browser must ask the user. Never bypass the picker or force a capture source.
        const selected=await navigator.mediaDevices.getDisplayMedia({video:{displaySurface:'monitor'},audio:false,selfBrowserSurface:'exclude',surfaceSwitching:'exclude'});
        if(signal.aborted){for(const t of selected.getTracks())t.stop();return;}
        const track=selected.getVideoTracks()[0];
        if(!track){for(const t of selected.getTracks())t.stop();throw Error('No screen was selected.');}
        stream=selected;video.srcObject=selected;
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
        guideOpen=false;guide.hidden=true;help.setAttribute('aria-expanded','false');
        try{localStorage.setItem(guideKey,'1');}catch{}
        clearAnswer();say('Screen shared. Show a question, then Detect.');return;
      }
      if(signal.aborted||!stream)return;
      const selected=stream;
      const image=await freshSnapshot(selected);
      if(signal.aborted||stream!==selected)return;
      ownRequest=new AbortController();request=ownRequest;
      say('Reading question…');
      const started=performance.now();
      const result=await api(API+'/coach',{method:'POST',signal:ownRequest.signal,body:{...settings(),image}});
      if(signal.aborted||request!==ownRequest||ownRequest.signal.aborted)return;
      showReply(result);
      if(result.question&&result.answer)status.textContent+=' · '+((performance.now()-started)/1000).toFixed(1)+'s';
    }catch(error){
      if(signal.aborted||ownRequest?.signal.aborted)return;
      if(refused(error))say('No new answer.');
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
    guideOpen=false;guide.hidden=true;help.setAttribute('aria-expanded','false');
    try{localStorage.setItem(guideKey,'1');}catch{}
    if(ready)say(next==='voice'&&!voiceAvailable?'Voice service unavailable. Use Screen or Text.':'Ready');
    update();
    if(next==='text')typed.focus();
  }
  function stopVoice(){
    voiceRequest?.abort();request?.abort();voiceListening=false;say('Stopping…');update();
  }
  async function generateFromInput(){
    if(!ready||busy||styleOpen||rehearsing||signal.aborted)return;
    const selected=inputMode;
    if(selected==='voice'&&!voiceAvailable)return;
    if(selected==='text'&&!typed.value.trim())return;
    const ownRequest=new AbortController();
    request=ownRequest;
    if(selected==='voice')voiceRequest=ownRequest;
    busy=true;partialText.textContent='';voiceListening=false;
    guideOpen=false;guide.hidden=true;help.setAttribute('aria-expanded','false');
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
        if(!spoken){say('No clear question detected. Start again.');clearAnswer();return;}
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
    if(event.key==='Escape'&&(styleOpen||rehearsing)&&!event.isComposing){
      event.preventDefault();event.stopPropagation();styleOpen?closeStyle():closeRehearsal();return;
    }
    if(event.repeat||event.isComposing||event.defaultPrevented||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return;
    if(inputMode!=='screen'||!stream||!ready||busy||styleOpen||rehearsing||signal.aborted||event.key?.toLowerCase()!=='d')return;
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
      const win=await window.documentPictureInPicture.requestWindow({width:400,height:600});
      if(signal.aborted){win.close();return false;}
      pip=win;
      const doc=win.document;doc.title='Script Copilot';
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
        if(pip===win){pip=null;closeRehearsal();stopSharing();ctx.onClose?.();}
      },{once:true});
      return true;
    }catch{say('Floating window unavailable. Use Detect here.');return false;}
    finally{opening=false;}
  };
  signal.addEventListener('abort',()=>{rehearsalStop?.();stopSharing();if(pip&&!pip.closed){const win=pip;pip=null;win.close();}},{once:true});
  const retry=el('button',{type:'button',class:'script-retry',hidden:true,onclick:connect},'Retry');
  status.after(retry);
  let connecting=false;
  async function connect(){
    if(connecting||signal.aborted)return;
    connecting=true;retry.hidden=true;say('Connecting…');
    try{
      const result=await api(API+'/config',{signal});
      if(signal.aborted)return;
      ready=result.enabled===true;
      premium=result.premium!==false;freePerDay=Number.isInteger(result.freePerDay)&&!premium?result.freePerDay:null;
      freeRemaining=Number.isInteger(result.freeRemaining)?result.freeRemaining:null;
      fee.hidden=!ready||!Number.isInteger(result.creditsPerAnswer)||(premium&&Number.isInteger(result.freePerDay));
      fee.textContent=result.creditsPerAnswer===0?'Free':result.creditsPerAnswer+' credits per answer';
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
