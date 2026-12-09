import { api } from './api.js';
import { el } from './ui.js';

const API='/api/workspace/interview';
const SHORTCUT='D';

// One capture stream per explicit session; no recording, audio or background uploads.
// The displayed answer and controls are the same DOM in the native PiP or fallback.
export function interviewCopilot(ctx) {
  const {signal}=ctx;
  let pip=null,stream=null,request=null,busy=false,ready=false,opening=false;
  let statusText='Connecting…';
  const guideKey='orbit.web.script-copilot.tutorial.v1.'+(ctx.owner||'local');
  let seenGuide=false;
  try{seenGuide=localStorage.getItem(guideKey)==='1';}catch{}
  let guideOpen=!seenGuide;
  const video=document.createElement('video');
  video.muted=true;video.autoplay=true;video.playsInline=true;
  video.setAttribute('aria-hidden','true');
  video.style.cssText='position:absolute;width:1px;height:1px;opacity:.01;pointer-events:none;';
  const answer=el('div',{class:'script-answer','aria-live':'polite',tabindex:'0',role:'region','aria-label':'Generated answer'},el('p',{class:'script-placeholder'},'Your answer appears here.'));
  const detected=el('p',{class:'script-question',hidden:true});
  const status=el('p',{class:'script-status',role:'status','aria-live':'polite'},statusText);
  const spinner=el('span',{class:'script-orbit-spinner','aria-hidden':'true',hidden:true});
  const detectLabel=el('span',{},'Share screen');
  const keyHint=el('kbd',{class:'script-key','aria-hidden':'true',hidden:true},SHORTCUT);
  const detect=el('button',{type:'button',class:'script-detect',disabled:true,'aria-label':'Share screen'},spinner,detectLabel,keyHint);
  const stop=el('button',{type:'button',class:'script-stop',hidden:true},'Stop sharing');
  const privacy=el('p',{class:'script-disclosure'},'Practice or expressly permitted AI assistance only. Detect sends one frame of your chosen screen and relevant saved background to AI.');
  const help=el('button',{type:'button',class:'script-help','aria-label':'How it works',title:'How it works','aria-expanded':String(guideOpen)},'?');
  const controls=el('div',{class:'script-controls'},detect,stop,help);
  const guide=el('div',{class:'script-guide',hidden:!guideOpen},
    el('strong',{},'How it works'),
    el('ol',{},el('li',{},'Share your screen, window or tab.'),el('li',{},'Open a practice or AI-permitted interview question.'),el('li',{},'Click Detect (or press D in this window) for an answer based on your background.')),
    el('p',{},'Free · No recording · About 1 minute per answer'));
  help.addEventListener('click',()=>{guideOpen=!guideOpen;guide.hidden=!guideOpen;help.setAttribute('aria-expanded',String(guideOpen));});
  const view=el('section',{class:'orbit-script-mini','aria-label':'Script Copilot'},
    el('header',{class:'script-head'},el('strong',{},'Script Copilot')),
    answer,detected,guide,status,controls,privacy,video);
  const originalDocument=document;
  function say(message,error=false){statusText=message;status.textContent=message;status.classList.toggle('script-error',error);}
  function update(){
    const label=busy?(stream?'Detecting…':'Connecting…'):(stream?'Detect question':'Share screen');
    detect.disabled=!ready||busy||signal.aborted;
    detectLabel.textContent=label;detect.setAttribute('aria-label',label);
    detect.setAttribute('aria-busy',String(busy));
    answer.setAttribute('aria-busy',String(busy));
    spinner.hidden=!busy||!stream;
    keyHint.hidden=busy||!stream;
    if(stream)detect.setAttribute('aria-keyshortcuts',SHORTCUT);else detect.removeAttribute('aria-keyshortcuts');
    stop.hidden=!stream;
  }
  function clearAnswer(message='Your answer appears here.'){answer.classList.remove('script-answer-enter');answer.replaceChildren(el('p',{class:'script-placeholder'},message));answer.scrollTop=0;detected.hidden=true;detected.textContent='';}
  function stopSharing(){
    request?.abort();request=null;busy=false;
    const old=stream;stream=null;
    if(old)for(const t of old.getTracks())t.stop();
    video.srcObject=null;clearAnswer();update();
  }
  function showReply(result){
    if(!result.question||!result.answer){clearAnswer('No question detected.');say('Try again with the question clearly visible.');return;}
    // Keep the full generated answer in a dedicated scroll region. Reset only for a new answer.
    guideOpen=false;guide.hidden=true;help.setAttribute('aria-expanded','false');
    const paragraphs=result.answer.trim().split(/\n\s*\n/).filter(Boolean);
    answer.replaceChildren(...paragraphs.map(paragraph=>el('p',{},paragraph.trim())));
    answer.scrollTop=0;
    answer.classList.add('script-answer-enter');
    if(result.missingFacts?.length){
      answer.append(el('p',{class:'script-note'},'Add your real details: '+result.missingFacts.join(' · ')));
    }
    detected.textContent=result.question;detected.hidden=false;
    say(result.resumeStatus==='used'?'Based on your saved resume.':'Based on your saved profile.');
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
  async function detectQuestion(){
    if(!ready||busy||signal.aborted)return;
    busy=true;update();
    // Clear previous answer before capture, including the secondary question label.
    clearAnswer(stream?'Reading the current question…':'Your answer appears here.');say(stream?'Reading question…':'Choose a screen, window or tab.');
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
        track.addEventListener('ended',()=>{if(stream===selected){stopSharing();say('Sharing ended. Detect to start again.');}},{once:true});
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
        clearAnswer('Your answer appears here.');say('Screen shared. Show a question, then Detect.');return;
      }
      if(signal.aborted||!stream)return;
      const selected=stream;
      const image=await freshSnapshot(selected);
      if(signal.aborted||stream!==selected)return;
      ownRequest=new AbortController();request=ownRequest;
      say('Reading question…');
      const started=performance.now();
      const result=await api(API+'/coach',{method:'POST',signal:ownRequest.signal,body:{mode:'practice',permission:true,company:'',role:'',description:'',background:'',image}});
      if(signal.aborted||request!==ownRequest||ownRequest.signal.aborted)return;
      showReply(result);
      if(result.question&&result.answer)status.textContent+=' · '+((performance.now()-started)/1000).toFixed(1)+'s';
    }catch(error){
      if(signal.aborted||ownRequest?.signal.aborted)return;
      if(error?.name==='NotAllowedError')say('Sharing cancelled. Click Detect to try again.');
      else if(error?.name==='InvalidStateError')say('Focus the Orbit window and click Detect again.',true);
      else say(error.message||'Could not detect the question. Try again.',true);
      clearAnswer('No new answer.');
    }finally{
      if(!ownRequest||request===ownRequest){request=null;busy=false;update();}
    }
  }
  detect.addEventListener('click',()=>void detectQuestion());
  stop.addEventListener('click',()=>{stopSharing();say('Sharing stopped.');});
  function keyboard(event){
    if(event.repeat||event.isComposing||event.defaultPrevented||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return;
    if(!stream||!ready||busy||signal.aborted||event.key?.toLowerCase()!=='d')return;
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
      const win=await window.documentPictureInPicture.requestWindow({width:350,height:340});
      if(signal.aborted){win.close();return false;}
      pip=win;
      const doc=win.document;doc.title='Script Copilot';
      const css=doc.createElement('link');css.rel='stylesheet';css.href=new URL('/app/interview-copilot.css',location.origin).href;doc.head.append(css);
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
  void api(API+'/config',{signal}).then(result=>{if(signal.aborted)return;ready=result.enabled===true;say(ready?'Ready':'AI service unavailable.',!ready);update();}).catch(()=>{if(!signal.aborted)say('AI service unavailable.',true);});
  update();
  return view;
}
