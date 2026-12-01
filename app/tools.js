import { h, el, card, field, area, input, link, action, muted } from './ui.js';

export function toolsView() {
  return el('div',{},h('Recruiting tools'),
    el('div',{class:'tool-grid'},...[
      ['Resume Evaluation','Get feedback on your resume and find companies to research.','/resume-score/'],
      ['Face Match','Explore the public photo tool and choose a field for networking.','/face-match/'],
      ['Script Prompter','Rehearse an interview with your own notes.','#prompter']
    ].map(([title,detail,href])=>el('a',{class:'tool',href},el('h2',{},title),muted(detail)))),
    card(el('h2',{},'Job applications'),muted('Job search, browser autofill and automatic applications are unavailable in this workspace.')));
}

export function prompter(ctx) {
  const key='orbit.web.prompter.'+ctx.owner;
  const notes=area(localStorage.getItem(key) || '',{maxlength:30000,rows:8,placeholder:'Paste your interview notes…'});
  const speed=input('45',{type:'range',min:'22.5',max:90,step:'11.25'});
  const speedLabel=el('output',{},'1×');
  speed.addEventListener('input',()=>{speedLabel.textContent=(Number(speed.value)/45)+'×';});
  let frame=0,position=0,last=0;
  const stop=()=>{cancelAnimationFrame(frame); frame=0; button.textContent='Start scrolling';};
  const advance=stamp=>{
    if(ctx.signal.aborted || !notes.isConnected) return stop();
    const max=notes.scrollHeight-notes.clientHeight;
    // Same time-based units and wake-from-sleep cap as Desktop's prompter-scroll.
    position=Math.min(max,position+Math.min(120,Math.max(0,stamp-last))*Number(speed.value)/1000);
    notes.scrollTop=position; last=stamp;
    if(position>=max)return stop();
    frame=requestAnimationFrame(advance);
  };
  const button=action('Start scrolling',()=>{
    if(frame) return stop();
    if(notes.scrollTop+notes.clientHeight>=notes.scrollHeight)notes.scrollTop=0;
    position=notes.scrollTop; last=performance.now(); button.textContent='Pause scrolling'; frame=requestAnimationFrame(advance);
  });
  notes.addEventListener('input',()=>localStorage.setItem(key,notes.value));
  ctx.signal.addEventListener('abort',stop,{once:true});
  return el('div',{},link('← Recruiting tools','#tools'),h('Script Prompter','Your interview notes stay in this browser under your Orbit account.'),
    card(field('Interview script',notes),field('Scroll speed',speed),speedLabel,el('div',{class:'actions'},button,action('Return to top',()=>{stop();notes.scrollTop=0;},true))));
}
