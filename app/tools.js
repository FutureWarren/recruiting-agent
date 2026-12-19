import { api } from './api.js';
import { h, el, card, field, area, input, link, action, muted } from './ui.js';

export function toolsView() {
  return el('div',{class:'tools-page'},h('Recruiting tools'),
    el('div',{class:'tool-list'},...[
      ['Resume Evaluation','Get feedback on your resume and find companies to research.','/resume-score/'],
      ['Face Match','Explore the public photo tool and choose a field for networking.','/face-match/'],
      ['Script Copilot','Practice one-way video interviews with personalized AI coaching.','#prompter'],
      ['Script Prompter','Rehearse an interview with your own notes.','#script'],
      ['Auto Apply','Fill supported fields in Chrome and review your application.','#auto-apply']
    ].map(([title,detail,href])=>el('a',{class:'tool',href},
      el('div',{},el('h2',{},title),muted(detail)),el('span',{'aria-hidden':'true'},href.startsWith('/')?'↗':'→')))));
}

export async function prompter(ctx) {
  const endpoint='/api/workspace/prompter';
  const signal=ctx.signal;
  const {script}=await api(endpoint,{signal});
  const oldDraft=localStorage.getItem('orbit.web.prompter.'+ctx.owner);
  const scratchKey='orbit.web.prompter.edit.'+ctx.owner;
  let working;
  try {working=JSON.parse(sessionStorage.getItem(scratchKey));} catch { /* Ignore unreadable browser state. */ }
  if(typeof working?.text!=='string' || !Number.isInteger(working?.version))working=null;
  let baseVersion=working?.version??script.version;
  let saved=script;
  const notes=area(working?.text??saved.text,{maxlength:30000,rows:8,placeholder:'Paste your interview notes…'});
  const status=el('p',{role:'status','aria-live':'polite'});
  const comparison=el('div',{});
  let busy=false, comparing=false;
  function update(message) {
    const dirty=notes.value!==saved.text;
    save.disabled=busy || comparing || !dirty;
    restore.disabled=busy;
    if(adopt)adopt.disabled=busy;
    if(dirty)sessionStorage.setItem(scratchKey,JSON.stringify({text:notes.value,version:baseVersion}));
    else {sessionStorage.removeItem(scratchKey);baseVersion=saved.version;}
    status.textContent=message || (dirty?'You have unsaved edits.':saved.version?'Account script loaded.':'Your account has no saved script yet.');
  }
  function review(latest) {
    saved=latest;
    comparison.replaceChildren();
    if(notes.value===latest.text) {comparing=false;update();return;}
    comparing=true;
    const accept=useRemote=>{
      if(signal.aborted)return;
      if(useRemote)notes.value=latest.text;
      baseVersion=latest.version;comparing=false;comparison.replaceChildren();update();
    };
    comparison.append(card(el('h2',{},'Review saved script'),field('Latest account version',area(latest.text,{readonly:true,rows:5})),
      el('div',{class:'actions'},action('Use account version',()=>accept(true),true),action('Keep my edits',()=>accept(false),true))));
    update('Compare the account version with your edits. Keeping your edits lets you save them over this version.');
  }
  const save=action('Save script to account',async()=>{
    if(signal.aborted || busy || comparing)return;
    const text=notes.value;
    busy=true;update('Saving…');
    try {
      const result=await api(endpoint,{method:'PUT',body:{text,expectedVersion:baseVersion},signal});
      if(signal.aborted)return;
      saved=result.script;baseVersion=saved.version;
      update(notes.value===text?'Script saved to your account.':'Script saved. Your newer edits are ready to save.');
    } catch(error) {
      if(error.status!==409){update('Your edits are still in this tab. Try saving again.');throw error;}
      const result=await api(endpoint,{signal});
      if(!signal.aborted)review(result.script);
    } finally {busy=false;if(!signal.aborted)update(status.textContent);}
  });
  const restore=action('Restore saved script',async()=>{
    if(signal.aborted || busy)return;
    busy=true;update('Loading account version…');
    try {
      const {script:latest}=await api(endpoint,{signal});
      if(signal.aborted)return;
      if(notes.value===saved.text){notes.value=latest.text;baseVersion=latest.version;}
      review(latest);
    } catch(error) {update('Could not load the account version. Your edits are still in this tab.');throw error;} finally {busy=false;if(!signal.aborted)update(status.textContent);}
  },true);
  const adopt=oldDraft? action('Use previous browser draft',()=>{
    if(signal.aborted || busy)return;
    if(notes.value!==saved.text && notes.value!==oldDraft && !confirm('Replace your current edits with the previous browser draft?'))return;
    notes.value=oldDraft;update('Browser draft loaded. Save it to make it available on your other devices.');
  },true):null;
  notes.addEventListener('input',()=>update());
  if(baseVersion!==saved.version && notes.value!==saved.text)review(saved);
  else update();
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
  ctx.signal.addEventListener('abort',stop,{once:true});
  return el('div',{},link('← Script Copilot','#prompter'),h('Script Prompter','Save your interview script to use it across your devices.'),
    card(field('Interview script',notes),el('div',{class:'actions'},save,restore,adopt),status,comparison,field('Scroll speed',speed),speedLabel,el('div',{class:'actions'},button,action('Return to top',()=>{stop();notes.scrollTop=0;},true))));
}
