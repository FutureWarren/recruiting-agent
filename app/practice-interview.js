import { milestone } from './student-pilot.js';
import { el } from './ui.js';
import { readFirstRun } from './first-run.js';

// The first time someone opens HireVue, a sample interview opens behind it and
// each step waits for the real click in the real window. Nothing is recorded.
export const PRACTICE='#practice-interview';
const QUESTION='Tell me about a time you worked with a team under a tight deadline.';
export const LESSON=[
  ['Share your entire screen','Click Share screen, choose Entire Screen, then Share. With one tab or window, Orbit would miss questions anywhere else.'],
  ['Read the question','Click Detect question, or press D. Orbit looks at your screen only when you ask.'],
  ['Make it yours','Choose 30s. Orbit rewrites the answer to fit the time.']
];
const changes=new EventTarget(),key=owner=>'orbit.web.script-copilot.tutorial.v2.'+(owner || 'local');
let step=null,open=false,back='',returning=false;
const tell=()=>changes.dispatchEvent(new Event('change'));
export const lesson={
  // null: not running, 1 to 3: the step the person is on, 4: done.
  get step(){return step;},get open(){return open;},
  watch(run,signal){changes.addEventListener('change',run,{signal});},
  possible:()=>Boolean(navigator.mediaDevices?.getDisplayMedia) && innerWidth>=860,
  seen(owner){try{return localStorage.getItem(key(owner))==='1';}catch{return false;}},
  remember(owner){try{localStorage.setItem(key(owner),'1');}catch{/* offered again next time */}},
  begin(){
    if(location.hash!==PRACTICE)back=location.hash;
    step=1;location.hash=PRACTICE;tell();
  },
  reach(next){if(step!==null && next>step){step=next;tell();}},
  again(){if(step===2){step=1;tell();}},
  end(){if(step!==null){step=null;tell();}},
  opened(value){open=value;tell();},
  // Finishing keeps the HireVue window; any other page change closes it, as before.
  leave(){returning=true;location.hash=back || '#outreach';},
  keeps(hash){const keep=hash===PRACTICE || returning;returning=false;return keep;}
};

export function practiceInterviewPage(ctx){
  const time=el('span',{role:'timer'},'0:00'),steps=el('ol',{class:'practice-steps'}),actions=el('div',{class:'practice-actions'}),began=Date.now();
  const ticking=setInterval(()=>{const seconds=Math.floor((Date.now()-began)/1000);time.textContent=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');},1000);
  const start=()=>document.querySelector('[aria-controls="orbit-script-drawer"]')?.click();
  const finish=()=>{lesson.remember(ctx.owner);lesson.end();lesson.leave();};
  function draw(){
    const now=step,done=now===4,ready=open && now!==null;
    steps.replaceChildren(...LESSON.map(([title,text],index)=>{
      const state=done || now>index+1?'done':ready && now===index+1?'now':'next';
      return el('li',{'data-state':state,'aria-current':state==='now'?'step':null},el('strong',{},title),state==='now'?el('p',{},text):null);
    }));
    // Whoever chose HireVue when signing up came for this practice.
    const chosen=readFirstRun(ctx,'unified-onboarding').choice==='hirevue' && !lesson.seen(ctx.owner);
    const skip=chosen?null:el('button',{type:'button',class:'secondary',onclick:finish},'Skip tutorial');
    actions.replaceChildren(...(done?[el('p',{role:'status'},el('strong',{},'You’re ready.'),' For your own practice, share your entire screen, bring up the question and press D. To make answers sound like you, open Style and paste something you have said before. Voice and Text work without sharing.'),
      el('button',{type:'button',class:'primary',onclick:()=>{milestone(ctx,'practice');finish();}},'Finish')]:
      ready?[el('p',{},'Use the small HireVue window. This page follows along.'),...(skip?[skip]:[])]:
        [el('p',{},'HireVue opens in a small window next to this page.'),...(skip?[skip]:[]),el('button',{type:'button',class:'primary',onclick:start},'Open HireVue')]));
  }
  lesson.watch(draw,ctx.signal);draw();
  ctx.signal.addEventListener('abort',()=>{clearInterval(ticking);lesson.end();},{once:true});
  return el('div',{class:'practice-interview'},el('header',{class:'page-title'},el('h1',{},'Practice interview'),el('p',{},'A sample question to learn HireVue with. Nothing here is recorded or sent to an employer.')),
    el('section',{class:'practice-stage','aria-label':'Sample question'},
      el('div',{class:'practice-bar'},el('span',{},'Sample interview · Summer Analyst'),el('span',{},'Question 1 of 1 · ',time)),
      el('h2',{},QUESTION),el('p',{},'You have 30 seconds to prepare and 60 seconds to answer.')),
    el('section',{class:'practice-guide','aria-label':'Tutorial'},steps,actions));
}
