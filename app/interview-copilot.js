import { api } from './api.js';
import { h, el, card, field, input, area, link, action, muted } from './ui.js';

const PRACTICE_QUESTIONS = [
  'Tell me about yourself and why you are interested in this role.',
  'Why this company, and why this industry?',
  'Tell me about a time you demonstrated leadership under pressure.',
  'Describe a difficult problem you solved and what you learned.',
  'Tell me about a time you worked with a team to meet a difficult deadline.',
  'What are your strengths, and what is one area you are working to improve?'
];
const API='/api/workspace/interview';

export async function interviewCopilot(ctx) {
  const {signal}=ctx;
  const mode=el('select',{},el('option',{value:'practice'},'Practice'),el('option',{value:'authorized'},'Explicitly permitted AI assistance'));
  const company=input('',{placeholder:'e.g. Morgan Stanley',maxlength:160});
  const role=input('',{placeholder:'e.g. Investment Banking Analyst',maxlength:180});
  const description=area('',{placeholder:'Paste the job description (optional)',rows:3,maxlength:4000});
  const background=area('',{placeholder:'Add true experiences or details not on your resume (optional)',rows:3,maxlength:4000});
  const question=area('',{placeholder:'Paste a practice question, or choose a sample below.',rows:3,maxlength:1200});
  const permission=el('input',{type:'checkbox'});
  const capturePermission=permission;
  const consentCopy=el('span',{},'I am practicing or AI assistance is expressly permitted. Orbit may send my selected question and relevant saved background to its AI service.');
  
  const status=el('p',{role:'status','aria-live':'polite',class:'interview-status'},'Checking availability…');
  const resumeLabel=muted('Checking your saved resume…');
  const timerLabel=el('output',{class:'interview-timer','aria-live':'off'},'30s');
  const questionNumber=muted('Practice questions are examples, not a company’s actual interview.');
  const output=el('div',{class:'interview-output','aria-live':'polite'});
  const video=el('video',{autoplay:true,muted:true,playsinline:true});
  const canvas=el('canvas',{class:'interview-region',tabindex:'0','aria-label':'Select the question area in your practice screen'});
  const preview=el('div',{class:'interview-preview',hidden:true},canvas);
  const selectionNote=muted('Optional: select just the question area to watch for new practice questions.');
  selectionNote.hidden=true;
  const file=el('input',{type:'file',accept:'image/png,image/jpeg,image/webp'});
  const sharingLabel=el('p',{role:'status',class:'muted'},'Not sharing a screen.');
  let config={enabled:false}, busy=false, request=null, pip=null, result=null;
  let stream=null, region=null, drag=null, previewFrame=0, autoTimer=0, autoEnabled=false;
  let lastFingerprint=null, candidateFingerprint=null, candidateSince=0, lastDetection=0;
  let deadline=0, clock=0, sampleIndex=-1;
  let pipStatus=null, pipBody=null, pipDetect=null, pipAuto=null;
  const cache=new Map();

  function say(message,error=false) {
    status.textContent=message;status.classList.toggle('error',error);
    if(pipStatus){pipStatus.textContent=message;pipStatus.classList.toggle('error',error);}
  }
  function draw(target, doc=document) {
    target.replaceChildren();
    const make=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
    if(!result) {target.append(make('p','Your answer will appear here.','muted'));return;}
    if(!result.question){target.append(make('p','No question found. Select the question area again or enter a practice question.','muted'));return;}
    target.append(make('p','DETECTED QUESTION','interview-eyebrow'),make('h3',result.question));
    if(result.bullets?.length){
      target.append(make('p','TALKING POINTS','interview-eyebrow'));
      const ul=make('ul');for(const point of result.bullets)ul.append(make('li',point));target.append(ul);
    }
    if(result.answer)target.append(make('p','PRACTICE RESPONSE','interview-eyebrow'),make('p',result.answer,'interview-response'));
    if(result.missingFacts?.length) {
      target.append(make('p','ADD YOUR REAL DETAILS','interview-eyebrow'));
      const ul=make('ul');for(const fact of result.missingFacts)ul.append(make('li',fact));target.append(ul);
    }
    target.append(make('p',result.resumeStatus==='used'?'Grounded in your saved resume and profile.':result.resumeStatus==='unreadable'?'Resume on file could not be read; used your profile and notes.':'Based on your profile and supplied notes.','muted'));
  }
  function refresh(){draw(output);if(pipBody&&!pip?.closed)draw(pipBody,pip.document);}
  function allowed(){return config.enabled && permission.checked && !signal.aborted;}
  function captureAllowed(){return allowed();}
  function buttons(){
    generate.disabled=!allowed()||busy||!question.value.trim();
    next.disabled=!allowed()||busy||mode.value!=='practice';
    share.disabled=!config.enabled||signal.aborted||busy||Boolean(stream);
    share.textContent=stream?'Detection active':'Start detection';
    detect.disabled=!captureAllowed()||busy||!stream||!video.videoWidth;
    upload.disabled=!captureAllowed()||busy||!file.files?.length;
    stopShare.disabled=!stream;
    resetRegion.disabled=!stream;
    preview.hidden=!stream||Boolean(region);
    selectionNote.hidden=!stream||Boolean(region);
    auto.disabled=!captureAllowed()||!stream||!region||mode.value!=='practice';
    auto.textContent=autoEnabled?'Pause auto-detect':'Resume auto-detect';
    if(pipDetect)pipDetect.disabled=detect.disabled;
    if(pipAuto)pipAuto.disabled=auto.disabled;
  }
  function context() {return {mode:mode.value,permission:true,company:company.value.trim(),role:role.value.trim(),description:description.value.trim(),background:background.value.trim()};}
  function questionKey(q,scope=context()) {return JSON.stringify([scope,q.trim().replace(/\s+/g,' ').toLowerCase()]);}
  function cancelRequest(){request?.abort();request=null;busy=false;buttons();}
  async function coach(text,image) {
    if(!allowed()||busy||(image&&!captureAllowed()))return;
    const body=context(), key=text?questionKey(text,body):null;
    if(key&&cache.has(key)){result=cache.get(key);refresh();say('Loaded this question from your session.');return;}
    const controller=new AbortController();request=controller;busy=true;buttons();
    const started=performance.now();
    result=null;refresh();say(image?'Detecting question…':'Preparing your response…');
    try {
      const response=await api(API+'/coach',{method:'POST',body:{...body,...(image?{image}:{question:text.trim()})},signal:controller.signal});
      if(signal.aborted||controller.signal.aborted||request!==controller||!permission.checked)return;
      result=response;
      if(response.question&&response.answer)cache.set(questionKey(response.question,body),response);
      if(key)cache.set(key,response);
      refresh();
      say(response.question?'Response ready · '+((performance.now()-started)/1000).toFixed(1)+'s':'No question detected. Select the question text or type it in.');
    } catch(error) {
      if(!controller.signal.aborted&&!signal.aborted&&request===controller){
        if(error.status===429||error.status===503)stopAuto();
        say(error.message,true);
      }
    } finally {
      if(request===controller){request=null;busy=false;buttons();}
    }
  }
  function tick(){const remaining=Math.max(0,Math.ceil((deadline-Date.now())/1000));timerLabel.value=remaining+'s';timerLabel.textContent=remaining+'s';if(!remaining){clearInterval(clock);clock=0;}}
  function startClock(){clearInterval(clock);deadline=Date.now()+30000;tick();clock=setInterval(tick,250);}
  const generate=action('Generate practice response',()=>coach(question.value));
  const next=action('Next mock question',async()=>{
    sampleIndex=(sampleIndex+1)%PRACTICE_QUESTIONS.length;
    question.value=PRACTICE_QUESTIONS[sampleIndex];
    questionNumber.textContent='Mock question '+(sampleIndex+1)+' of '+PRACTICE_QUESTIONS.length+' · 30s preparation';
    startClock();buttons();await coach(question.value);
  },true);

  function stopAuto(){clearTimeout(autoTimer);autoTimer=0;autoEnabled=false;candidateFingerprint=null;candidateSince=0;buttons();}
  function stopCapture(){
    stopAuto();cancelAnimationFrame(previewFrame);previewFrame=0;
    const old=stream;stream=null;if(old)for(const track of old.getTracks())track.stop();
    video.srcObject=null;region=null;drag=null;preview.hidden=true;selectionNote.hidden=true;
    sharingLabel.textContent='Not sharing a screen.';lastFingerprint=null;buttons();
  }
  function showPreview(){
    if(!stream||signal.aborted)return;
    if(video.videoWidth&&video.videoHeight) {
      const w=Math.min(640,video.videoWidth),height=Math.max(1,Math.round(w*video.videoHeight/video.videoWidth));
      if(canvas.width!==w||canvas.height!==height){canvas.width=w;canvas.height=height;region=null;stopAuto();}
      if(canvas.closest('[hidden]')){previewFrame=requestAnimationFrame(showPreview);return;}
      const c=canvas.getContext('2d');c.drawImage(video,0,0,w,height);
      const box=drag?{x:Math.min(drag.x,drag.x2),y:Math.min(drag.y,drag.y2),w:Math.abs(drag.x2-drag.x),h:Math.abs(drag.y2-drag.y)}:region;
      if(box){c.strokeStyle='#635bff';c.lineWidth=3;c.strokeRect(box.x,box.y,box.w,box.h);}
    }
    previewFrame=requestAnimationFrame(showPreview);
  }
  function point(event){const bounds=canvas.getBoundingClientRect();return {x:Math.min(canvas.width,Math.max(0,(event.clientX-bounds.left)*canvas.width/bounds.width)),y:Math.min(canvas.height,Math.max(0,(event.clientY-bounds.top)*canvas.height/bounds.height))};}
  canvas.addEventListener('pointerdown',event=>{
    if(!stream)return;stopAuto();const p=point(event);drag={...p,x2:p.x,y2:p.y};canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove',event=>{if(drag){const p=point(event);drag.x2=p.x;drag.y2=p.y;}});
  canvas.addEventListener('pointerup',event=>{
    if(!drag)return;const p=point(event);
    const box={x:Math.min(drag.x,p.x),y:Math.min(drag.y,p.y),w:Math.abs(p.x-drag.x),h:Math.abs(p.y-drag.y)};
    region=box.w>=30&&box.h>=20?box:null;drag=null;lastFingerprint=null;buttons();
    if(region&&mode.value==='practice'&&captureAllowed()){autoEnabled=true;candidateFingerprint=null;candidateSince=0;buttons();say('Watching the selected practice question area…');void autoCheck();}
    else if(region&&captureAllowed())void detectFrame();
  });
  canvas.addEventListener('pointercancel',()=>{drag=null;});
  const resetRegion=action('Change question area',()=>{stopAuto();region=null;lastFingerprint=null;buttons();},true);

  function sampleFrame() {
    if(!stream||!video.videoWidth||!video.videoHeight)return null;
    const scaleX=video.videoWidth/canvas.width,scaleY=video.videoHeight/canvas.height;
    const selected=region||{x:0,y:0,w:canvas.width,h:canvas.height};
    const x=Math.max(0,Math.floor(selected.x*scaleX)),y=Math.max(0,Math.floor(selected.y*scaleY));
    const sw=Math.min(video.videoWidth-x,Math.max(1,Math.round(selected.w*scaleX)));
    const sh=Math.min(video.videoHeight-y,Math.max(1,Math.round(selected.h*scaleY)));
    const frame=document.createElement('canvas');
    const scale=Math.min(1,1100/sw,850/sh);
    frame.width=Math.max(1,Math.round(sw*scale));frame.height=Math.max(1,Math.round(sh*scale));
    frame.getContext('2d').drawImage(video,x,y,sw,sh,0,0,frame.width,frame.height);
    const signature=document.createElement('canvas');signature.width=64;signature.height=32;
    const c=signature.getContext('2d',{willReadFrequently:true});c.drawImage(frame,0,0,64,32);
    const pixels=c.getImageData(0,0,64,32).data;
    const fingerprint=Uint8Array.from({length:64*32},(_,i)=>Math.round((pixels[i*4]*.3+pixels[i*4+1]*.59+pixels[i*4+2]*.11)/16));
    return {image:frame.toDataURL('image/jpeg',.77),fingerprint};
  }
  function distance(a,b){if(!a||!b)return Infinity;let diff=0;for(let i=0;i<a.length;i++)diff+=Math.abs(a[i]-b[i]);return diff/a.length;}
  async function detectFrame(){
    if(!captureAllowed()||busy)return;
    const sample=sampleFrame();if(!sample){say('Wait for the selected screen to load.',true);return;}
    if(sample.image.length>600000){say('Select a smaller question region.',true);return;}
    lastFingerprint=sample.fingerprint;lastDetection=Date.now();await coach(null,sample.image);
  }
  async function autoCheck(){
    if(!autoEnabled||!captureAllowed()||mode.value!=='practice'||!stream||!region){stopAuto();return;}
    try {
      if(!busy&&Date.now()-lastDetection>=8000){
        const sample=sampleFrame();
        if(sample&&sample.image.length<=600000&&distance(lastFingerprint,sample.fingerprint)>.25){
          const now=Date.now();
          if(!candidateFingerprint||distance(candidateFingerprint,sample.fingerprint)>.15){candidateFingerprint=sample.fingerprint;candidateSince=now;}
          else if(now-candidateSince>=1200){
            candidateFingerprint=null;lastFingerprint=sample.fingerprint;lastDetection=now;
            await coach(null,sample.image);
          }
        }
      }
    } catch {stopAuto();say('Automatic detection stopped. You can detect manually.',true);}
    if(autoEnabled)autoTimer=setTimeout(autoCheck,1500);
  }
  const share=action('Start detection',async()=>{
    if(!config.enabled||signal.aborted||stream)return;
    // The adjacent disclosure explicitly makes Start detection the consent action.
    permission.checked=true;buttons();
    if(!navigator.mediaDevices?.getDisplayMedia){say('Screen sharing is unavailable in this browser. Use a screenshot or type your question.',true);return;}
    let selected;
    try {selected=await navigator.mediaDevices.getDisplayMedia({video:{displaySurface:'browser'},audio:false,selfBrowserSurface:'exclude',surfaceSwitching:'exclude'});}
    catch {say('Screen sharing was not started. You can still type or upload a question.');return;}
    if(!captureAllowed()){for(const t of selected.getTracks())t.stop();return;}
    const track=selected.getVideoTracks()[0];
    // A whole desktop or unrelated window can include private material. Only accept a selected tab.
    if(!track||track.getSettings().displaySurface!=='browser'){
      for(const t of selected.getTracks())t.stop();say('Choose a browser tab containing only your permitted practice material.',true);return;
    }
    stream=selected;video.srcObject=selected;track.addEventListener('ended',stopCapture,{once:true});
    preview.hidden=false;selectionNote.hidden=false;
    sharingLabel.textContent='Sharing the browser tab you selected · no audio.';
    try {await video.play();}catch{stopCapture();say('The shared tab could not be read.',true);return;}
    if(stream!==selected||signal.aborted)return;
    previewFrame=requestAnimationFrame(showPreview);buttons();
    // First answer requires no additional setup beyond choosing the practice tab.
    // Crop selection is optional and required for repeated automatic scanning.
    if(video.videoWidth&&video.videoHeight){canvas.width=Math.min(640,video.videoWidth);canvas.height=Math.max(1,Math.round(canvas.width*video.videoHeight/video.videoWidth));await detectFrame();}
    else say('Tab shared. Detect when the preview is ready.');
  },true);
  const stopShare=action('Stop sharing',()=>{stopCapture();if(request)cancelRequest();say('Screen sharing stopped.');},true);
  const detect=action('Detect question',detectFrame);
  const auto=action('Auto-detect practice questions',()=>{
    if(autoEnabled){stopAuto();say('Automatic detection stopped.');return;}
    if(!captureAllowed()||!stream||!region||mode.value!=='practice')return;
    lastFingerprint=null;candidateFingerprint=null;candidateSince=0;autoEnabled=true;buttons();
    say('Automatic detection is on for the selected practice region.');void autoCheck();
  },true);
  const upload=action('Analyze practice screenshot',async()=>{
    const selected=file.files?.[0];if(!captureAllowed()||!selected)return;
    if(selected.size>5*1024*1024){say('Choose an image up to 5 MB.',true);return;}
    let bitmap;
    try{
      bitmap=await createImageBitmap(selected);
      if(!captureAllowed())return;
      const frame=document.createElement('canvas'),scale=Math.min(1,1100/bitmap.width,850/bitmap.height);
      frame.width=Math.max(1,Math.round(bitmap.width*scale));frame.height=Math.max(1,Math.round(bitmap.height*scale));
      frame.getContext('2d').drawImage(bitmap,0,0,frame.width,frame.height);
      const image=frame.toDataURL('image/jpeg',.77);if(image.length>600000){say('Choose a smaller cropped image.',true);return;}
      await coach(null,image);
    }catch{say('Could not read this screenshot.',true);}finally{bitmap?.close();file.value='';buttons();}
  },true);
  const floating=action('Float ↗',async()=>{
    if(!window.documentPictureInPicture){say('This browser does not support a floating window. The answer is available on this page.',true);return;}
    if(pip&&!pip.closed){pip.focus();return;}
    try{
      const win=await window.documentPictureInPicture.requestWindow({width:390,height:540});
      if(signal.aborted){win.close();return;}pip=win;
      const doc=win.document;doc.title='Orbit · Interview Copilot';
      const style=doc.createElement('style');
      style.textContent=':root{color-scheme:light dark;font:15px/1.5 -apple-system,BlinkMacSystemFont,system-ui}body{margin:0;padding:16px;background:Canvas;color:CanvasText}h2{font-size:17px;margin:0 0 6px}h3{font-size:17px;margin:0 0 12px}p{margin:8px 0;white-space:pre-wrap}ul{padding-left:20px}li{margin:5px 0}button{font:inherit;padding:6px 10px;margin:4px 4px 4px 0;cursor:pointer}.muted,.interview-eyebrow{opacity:.65;font-size:12px}.interview-eyebrow{letter-spacing:.08em;font-weight:600}.error{color:#b91c1c}.interview-response{line-height:1.65}header{border-bottom:1px solid #9995;padding-bottom:10px;margin-bottom:12px}';
      doc.head.append(style);
      const header=doc.createElement('header'),title=doc.createElement('h2');title.textContent='Orbit Script';
      const label=doc.createElement('p');label.className='muted';label.textContent='Practice / explicitly permitted AI assistance';
      const small=doc.createElement('button'),large=doc.createElement('button');
      small.textContent='A−';large.textContent='A+';
      let font=15;small.onclick=()=>{font=Math.max(12,font-1);doc.documentElement.style.fontSize=font+'px';};
      large.onclick=()=>{font=Math.min(23,font+1);doc.documentElement.style.fontSize=font+'px';};
      pipDetect=doc.createElement('button');pipDetect.textContent='Detect question';pipDetect.onclick=()=>{void detectFrame();};
      const stop=doc.createElement('button');stop.textContent='Stop sharing';stop.onclick=()=>{stopCapture();cancelRequest();say('Screen sharing stopped.');};
      pipStatus=doc.createElement('p');pipStatus.className='muted';pipStatus.setAttribute('role','status');pipStatus.textContent=status.textContent;
      header.append(title,label,small,large,pipDetect,stop,pipStatus);
      pipBody=doc.createElement('main');doc.body.append(header,pipBody);
      win.addEventListener('pagehide',()=>{if(pip===win){pip=null;pipBody=null;pipStatus=null;pipDetect=null;pipAuto=null;}},{once:true});
      refresh();buttons();
    }catch{say('Could not open a floating window. The answer is available on this page.',true);}
  },true);
  permission.addEventListener('change',()=>{if(!permission.checked){stopCapture();cancelRequest();result=null;cache.clear();refresh();pip?.close();say('Consent withdrawn.');}buttons();});
  mode.addEventListener('change',()=>{stopCapture();cancelRequest();permission.checked=false;capturePermission.checked=false;result=null;cache.clear();refresh();say('Review the permission for the selected mode.');buttons();});
  for(const control of [company,role,description,background])control.addEventListener('input',()=>{stopAuto();if(request)cancelRequest();result=null;refresh();say('Interview context updated. Generate a new response.');});
  question.addEventListener('input',()=>{if(request)cancelRequest();result=null;refresh();buttons();});file.addEventListener('change',buttons);
  video.addEventListener('loadedmetadata',buttons);
  signal.addEventListener('abort',()=>{stopCapture();cancelRequest();clearInterval(clock);pip?.close();cache.clear();result=null;},{once:true});
  refresh();buttons();

  const practice=el('details',{class:'copilot-details'},el('summary',{},'Practice questions'),timerLabel,questionNumber,field('Question',question),el('div',{class:'actions'},generate,next));
  const screen=el('div',{class:'copilot-screen'},sharingLabel,preview,selectionNote,
    el('div',{class:'copilot-capture-controls'},detect,auto,resetRegion,stopShare));
  const options=el('details',{class:'copilot-details'},el('summary',{},'Context & options'),
    el('label',{class:'interview-consent'},permission,consentCopy),field('Session mode',mode),field('Company (optional)',company),field('Role (optional)',role),
    field('Job description',description),field('Additional real background',background),
    field('Upload a cropped practice question',file),upload,link('Saved script →','#script'));
  const header=el('div',{class:'copilot-header'},el('div',{},el('h2',{},'Orbit Script'),muted('Interview Copilot · Free')),floating);
  const view=el('section',{class:'interview-copilot','aria-label':'Orbit Script'},header,
    el('div',{class:'copilot-profile'},resumeLabel,link('Profile','#profile/resume')),
    muted('Start only for practice or expressly permitted AI assistance. By starting, you agree to send a frame of the selected practice tab and relevant saved background to AI.'),
    el('div',{class:'copilot-start'},share),status,screen,
    el('div',{class:'copilot-answer'},output),options,practice,
    muted('No microphone or recording. Only share a practice tab or permitted material.'));
  void api(API+'/config',{signal}).then(value=>{if(signal.aborted)return;config=value;say(value.enabled?'Ready to detect.':'AI coaching is unavailable.');buttons();}).catch(()=>{if(!signal.aborted)say('AI coaching is unavailable on this deployment.',true);});
  void api('/api/profile/resume',{signal}).then(({resume})=>{if(!signal.aborted)resumeLabel.textContent=resume?'Resume on file · '+resume.filename:'No saved resume. Add one for more relevant coaching.';}).catch(()=>{if(!signal.aborted)resumeLabel.textContent='Resume status unavailable.';});
  return view;
}
