import { api, resultKey } from './api.js';
import { action, el, input, link } from './ui.js';
import { dialogShell } from './setup-modal.js';
import { firstRunStep, readFirstRun, writeFirstRun } from './first-run.js';
import { readDetails } from './profile-answers.js';
import { readLinkedIn, resumeUpload } from './profile-pages.js';
import { AUTOFILL_FIELD_LABELS, validateAutofillProfile } from '../apply/profile/profile-state.mjs';
import { creditPrices } from './credit-prices.js';
import { connectChromeForOutreach } from './browser-connection.js';
import { draftAccount } from './gmail-account.js';

// The second half of the guided start. Orbit found the first person: one email
// to them, what it should know about the sender, the finished draft with what
// makes it personal, and then the first task in the person's own words.
const KEY='first-email',TOTAL=4;
export const firstEmailOffered=ctx=>ctx.config.firstEmailEnabled===true;
/** The search of the guided start ends here instead of on its result page. */
export const guideFirstEmail=(ctx,taskId)=>writeFirstRun(ctx,KEY,{taskId});
export const guidesFirstEmail=(ctx,taskId)=>{const saved=readFirstRun(ctx,KEY);return saved.taskId===taskId && !saved.done;};
/** Outreach then points at the prompt and the two buttons after it. */
export const firstPrompt=ctx=>readFirstRun(ctx,'first-prompt').open===true;
export const firstPromptDone=ctx=>writeFirstRun(ctx,'first-prompt',{});
export const promptExample=({school='',industry=''}={})=>'Reach out by email to one alum of '+(school || 'my school')+' who works in '+(industry || 'investment banking')+'.';

const STUDIES=['school','degree','major','graduationYear'];
const shortName=name=>{
  const words=(name || '').split(',')[0].trim().split(/\s+/).filter(Boolean);
  return words.length>1 && !/^(dr|mr|mrs|ms|prof)\.?$/i.test(words[0])?words[0]:words.join(' ') || 'them';
};
const wait=(ms,signal)=>new Promise(resolve=>{
  const timer=setTimeout(resolve,ms);
  signal.addEventListener('abort',()=>{clearTimeout(timer);resolve();},{once:true});
});

/** The email with the words that came from the two profiles marked in it. */
function markedBody(body,touches){
  const spots=touches.map(touch=>({...touch,at:body.indexOf(touch.text)})).filter(({text,at})=>text && at>=0).sort((a,b)=>a.at-b.at);
  const parts=[];let end=0;
  for(const {text,from,at} of spots){
    if(at<end)continue;
    parts.push(body.slice(end,at),el('mark',{'data-from':from},text));end=at+text.length;
  }
  parts.push(body.slice(end));
  return el('div',{class:'first-email-body'},...parts);
}

// The yes was for the draft, so Orbit connects this Chrome by itself and goes on with the same email.
async function withChrome(ctx,begin,connecting){
  const trouble=(message,setup)=>Object.assign(Error(message),{code:'chrome',setup}),{signal}=ctx;
  try{return await begin();}
  catch(error){if(error.code!=='chrome' || signal.aborted)throw error;}
  connecting();
  try{await connectChromeForOutreach(ctx);}
  catch(error){throw signal.aborted?error:trouble(error.message,true);}
  for(let n=0;;n++){
    // The server may take a moment to see a fresh connection.
    try{return await begin();}
    catch(error){if(error.code!=='chrome' || signal.aborted)throw error;if(n>=7)throw trouble('Chrome is connected, but it does not answer yet. Keep Chrome open and try again.');}
    await wait(1200,signal);
    signal.throwIfAborted();
  }
}
const STAGES=[['lookup','Finding a work address'],['writing','Writing with what you both have in common'],['gmail','Saving the draft in your Gmail']];
function stageList(){
  const list=el('ol',{class:'first-email-stages'});
  return {list,draw(stage){
    const now=STAGES.findIndex(([id])=>id===stage);
    list.replaceChildren(...STAGES.map(([,text],index)=>el('li',{'data-state':index<now?'done':index===now?'now':'next','aria-current':index===now?'step':null},text)));
  }};
}
const GUESSED='Orbit worked out this address from the company’s usual pattern. Check it before you send.';

/** Under a person the search found: one click looks up the address, writes the email and saves the draft. */
export function outreachCard(ctx,task,person,{started=false}={}){
  const {signal}=ctx,name=shortName(person.name),price=creditPrices(ctx)?.person,path='/api/workspace/tasks/'+encodeURIComponent(task.id)+'/first-email';
  const box=el('section',{class:'reach-out','aria-label':'Email to '+person.name});
  const look=()=>api(path+'?'+new URLSearchParams({person:person.profileUrl}),{signal});
  const problem=(...content)=>el('p',{class:'reach-out-problem',role:'alert'},...content);
  const show=(state,...content)=>{
    const focused=box.contains(document.activeElement);
    box.dataset.state=state;box.replaceChildren(...content.filter(Boolean));
    if(focused)(box.querySelector('button,input') || box.querySelector('a') || box).focus?.({preventScroll:true});
  };
  const terms=()=>el('p',{class:'reach-out-terms'},(price?price+' credits once the draft is saved. ':'')+'Nothing is sent.');
  function ask(trouble){
    show('ask',el('div',{class:'reach-out-ask'},el('h4',{},'Write to '+name+'?'),
      el('p',{},'Orbit finds their work email, writes a personal message and saves it in your Gmail drafts.')),
      el('button',{type:'button',class:'primary',onclick:()=>void write()},'Draft the email'),terms(),trouble);
  }
  // Without an employer there is no address to look up. That is the only thing Orbit may have to ask.
  function employer(){
    const company=input('',{maxlength:200,required:true,minlength:2,autocomplete:'off','aria-label':'Where '+name+' works',placeholder:'Company name'});
    show('employer',el('form',{class:'reach-out-employer',onsubmit:event=>{event.preventDefault();void write(company.value.trim());}},
      el('label',{},el('h4',{},'Where does '+name+' work?'),el('p',{},'Their profile doesn’t say. Orbit needs it to find the address.'),company),
      el('button',{type:'submit',class:'primary'},'Draft the email')),terms());
    company.focus({preventScroll:true});
  }
  async function write(company){
    const stages=stageList();stages.draw('lookup');
    const title=el('h4',{},'Writing to '+name+'…');
    show('working',title,stages.list);
    try{
      const {account}=await draftAccount(ctx,()=>void write(company)).catch(error=>{if(![404,503].includes(error.status) || signal.aborted)throw error;return {};});
      const begin=()=>api(path,{method:'POST',signal,body:{profileUrl:person.profileUrl,...(company?{company}:{}),...(account?{gmailAccount:account}:{})}});
      await follow(await withChrome(ctx,begin,()=>{title.textContent='Connecting your Chrome…';}));
    }catch(error){
      if(signal.aborted)return;
      if(error.code==='no_company')return employer();
      if(error.nodes)return show('gmail',el('h4',{},'Which Gmail account?'),el('div',{class:'reach-out-gmail',role:'alert'},...error.nodes),terms());
      ask(problem(...([error.message+' ',error.code==='name'?link('Add your name','#profile'):error.status===402?link('Get credits','#plans'):error.setup?link('Set up Chrome','#settings/outreach/chrome'):''])));
    }
  }
  async function follow(answer){
    const stages=stageList(),slow=el('p',{class:'reach-out-terms',role:'status'},'About a minute. Keep Chrome open.');
    for(let drawn=false,began=Date.now();!signal.aborted;){
      if(answer.state==='ready')return ready(answer);
      if(answer.state==='none')return ask();
      if(answer.state!=='working')return stopped(answer);
      if(!drawn){drawn=true;show('working',el('h4',{},'Writing to '+name+'…'),stages.list,slow);}
      stages.draw(answer.stage);
      if(answer.stage==='lookup' && Date.now()-began>45000)slow.textContent='Their mail server is slow to confirm the address. Orbit keeps asking.';
      await wait(1500,signal);
      if(signal.aborted)return;
      // A lost answer is asked again. The email itself goes on.
      try{answer=await look();}catch{/* next round */}
    }
  }
  const outside=({url,label},kind)=>el('a',{href:url,target:'_blank',rel:'noopener noreferrer',class:kind},label);
  function stopped({title,text,retry,link:to}){
    show('stopped',el('h4',{},title),el('p',{},text),el('div',{class:'actions'},
      retry?el('button',{type:'button',class:'primary',onclick:()=>void write()},retry):null,to?outside(to,'secondary button'):null));
  }
  function ready({email,touches=[]}){
    window.dispatchEvent(new Event('orbit:balance-changed'));
    show('ready',el('h4',{},'Your draft to '+name+' is in Gmail'),
      el('p',{},'To '+email.recipient+'. Nothing was sent.'+(email.guessed?' '+GUESSED:'')),
      el('article',{class:'reach-out-letter first-email','aria-label':'The email'},el('strong',{},email.subject),markedBody(email.body,touches)),
      outside({url:email.url,label:'Open in Gmail'},'primary button'));
  }
  ask();
  if(started)void look().then(answer=>answer.state==='none' || signal.aborted?null:follow(answer)).catch(()=>{/* the offer stays */});
  return box;
}
/** Whom of these results an email was already started for. */
export const startedEmails=(ctx,task)=>api('/api/workspace/tasks/'+encodeURIComponent(task.id)+'/first-email?all=1',{signal:ctx.signal}).then(({people})=>new Set(people || []),()=>new Set());

/** With home(), the way out leads back there instead of on to the first own task. */
export function firstEmailModal(ctx,task,person,{home=null,agreed=false}={}){
  const label=home?'Your email':'Your first email',done=()=>home?home():writeFirstRun(ctx,KEY,{taskId:task.id,done:true});
  const modal=dialogShell(ctx,label,done);
  modal.dialog.classList.add('outreach-onboarding-modal','first-email-modal');
  modal.dialog.setAttribute('aria-labelledby','first-run-title');
  modal.heading.hidden=true;modal.sub.hidden=true;
  const local=modal.ctx,host=el('div',{class:'desktop-intake first-email'}),name=shortName(person.name);
  modal.content.append(host);
  const path='/api/workspace/tasks/'+encodeURIComponent(task.id)+'/first-email';
  let view=0;

  function show(options){
    view++;
    const section=firstRunStep({product:label,total:TOTAL,...options,content:(options.content || []).filter(Boolean)});
    const old=section.querySelector(':scope > header > orbit-native-orb');old?.remove();
    if(options.orb)section.querySelector('.first-progress').after(el('orbit-native-orb',{size:76,state:options.orb,'aria-hidden':'true'}));
    if(options.next===false)section.querySelector('.first-run-actions').remove();
    host.replaceChildren(section);
    modal.dialog.scrollTop=0;
    if(modal.dialog.open)host.querySelector('h1')?.focus({preventScroll:true});
    return section;
  }
  // The guided start ends with the person's own first task.
  function ownTask(){
    if(home){modal.finish();home();return;}
    writeFirstRun(ctx,KEY,{taskId:task.id,done:true});
    writeFirstRun(ctx,'first-prompt',{open:true,example:promptExample(task.firstResearch)});
    modal.finish();
    location.hash='outreach';
  }
  // The same search once more. It leaves out everybody it has shown before.
  const canSearch=!home && Boolean(task.firstResearch?.school && task.firstResearch.industry);
  async function someoneElse(){
    if(!canSearch)return ownTask();
    const {school,industry}=task.firstResearch,firstResearch={school,industry};
    const plan=await api('/api/workspace/plan',{method:'POST',signal:local.signal,body:{firstResearch}});
    const {task:next}=await api('/api/workspace/tasks',{method:'POST',signal:local.signal,body:{firstResearch,goal:plan.goal,query:plan.query,
      qualificationCriteria:plan.qualificationCriteria,planSignature:plan.planSignature,
      requestId:await resultKey('first-alumni-research',task.id,JSON.stringify(firstResearch))}});
    if(local.signal.aborted)return;
    guideFirstEmail(ctx,next.id);
    modal.finish();
    location.hash='task/'+encodeURIComponent(next.id);
  }

  function ask(){
    const price=creditPrices(ctx)?.person,work=[person.title,person.company].filter(Boolean).join(' at ');
    if(!person.company)return show({step:1,orb:'success',kicker:home?'Orbit found somebody':'Your first connection',title:'Orbit found '+name,
      description:'Their profile names no employer, so Orbit can’t look up an email address. The next person will.',nextLabel:home?'Back to Home':'Find someone else',busyLabel:home?undefined:'One moment…',onNext:someoneElse});
    show({step:1,orb:'success',kicker:home?'Orbit found somebody':'Your first connection',title:'Write '+name+' an email?',
      description:(work?work+'. ':'')+(task.firstResearch?.school?name+' went to '+task.firstResearch.school+' too.':''),
      content:[el('p',{class:'muted'},'Orbit writes a draft in your Gmail. It sends nothing.'+(price?' A finished draft costs '+price+' credits.':''))],
      nextLabel:'Yes, write it',onNext:()=>about(),onSkip:home?ownTask:()=>void otherwise(),skipLabel:home?'Not now':'No, find someone else'});
  }

  async function otherwise(){
    const form=host.querySelector('form'),buttons=[...form.querySelectorAll('button')],problem=form.querySelector('[role=alert]');
    const pressed=buttons.find(button=>button.textContent.trim()==='No, find someone else'),orb=host.querySelector('orbit-native-orb');
    for(const button of buttons)button.disabled=true;
    // Preparing the next search takes a few seconds.
    if(pressed)pressed.textContent='One moment…';
    orb?.setAttribute('state','thinking');
    problem.hidden=true;
    try{await someoneElse();}
    catch(error){if(!local.signal.aborted){problem.textContent=error.message;problem.hidden=false;}}
    finally{for(const button of buttons)button.disabled=false;if(pressed)pressed.textContent='No, find someone else';orb?.setAttribute('state','success');}
  }

  async function about(){
    const details=await readDetails(local),saved=details?.profile || {};
    if(local.signal.aborted)return;
    // Without a place to keep them there is nothing to ask.
    if(!details || agreed && (saved.degree || saved.major))return write();
    const values=Object.fromEntries(Object.entries(saved).filter(([,value])=>typeof value==='string' && value.trim()));
    let used=Boolean(values.degree || values.major),reading=false;
    const fields=el('div',{class:'first-email-fields'}),note=el('p',{class:'list-note'});
    const controls=new Map();
    const changed=()=>host.querySelector('form')?.dispatchEvent(new Event('change'));
    function draw(found=[]){
      for(const key of [...STUDIES,...found])if(!controls.has(key)){
        const control=input(values[key] || '',{name:key,maxlength:200,autocomplete:'off'});
        control.addEventListener('input',()=>control.setCustomValidity(''));
        controls.set(key,control);
        fields.append(el('label',{class:'field'},el('span',{},AUTOFILL_FIELD_LABELS[key]),control));
      }
      note.textContent='Check these before Orbit uses them.';
      byHand.remove();
    }
    // What a source offers fills empty fields. The person sees it before it is saved.
    function offer(offered){
      const found=Object.entries(offered || {}).filter(([key,value])=>AUTOFILL_FIELD_LABELS[key] && typeof value==='string' && value.trim() && !(controls.get(key)?.value ?? saved[key] ?? '').trim());
      for(const [key,value] of found){values[key]=value.trim();if(controls.has(key))controls.get(key).value=value.trim();}
      used=true;draw(found.map(([key])=>key));changed();
      return found.length;
    }
    const byHand=el('button',{type:'button',class:'setup-skip',onclick:()=>{used=true;draw();changed();}},'Type it in instead');
    const upload=resumeUpload(local,{onFields:(offered,{feedback})=>{
      const count=offer(offered);
      feedback.textContent='Résumé uploaded.'+(count?' '+count+(count===1?' detail':' details')+' filled in below.':'');
    }});
    const said=el('p',{class:'resume-feedback',role:'status'});
    const linkedIn=el('button',{type:'button',class:'text-button',onclick:async()=>{
      if(reading || upload.busy())return;
      reading=true;linkedIn.disabled=true;linkedIn.textContent='Reading…';changed();
      said.textContent='Orbit opened your profile in its own Chrome window.';
      try{const count=offer(await readLinkedIn(local));said.textContent=count?count+(count===1?' detail':' details')+' filled in below.':'Read. Nothing new to fill in.';linkedIn.textContent='Read again';}
      catch(error){if(local.signal.aborted)return;said.textContent=error.message+' You can also type your details below.';linkedIn.textContent='Try again';used=true;draw();}
      finally{reading=false;linkedIn.disabled=false;changed();}
    }},'Read my profile');
    if(used)draw();
    const source=(title,text,...rest)=>el('section',{class:'first-email-source'},el('strong',{},title),el('p',{},text),...rest);
    show({step:2,kicker:'About you',title:'What should '+name+' know about you?',
      description:'Use one or both. Orbit picks what fits '+name+'.',
      content:[el('div',{class:'first-email-sources'},
        ctx.config.ownProfileEnabled===true?source('LinkedIn','Orbit opens your own profile and reads it. No link needed.',el('div',{class:'list-row'},linkedIn),said):null,
        source('Résumé','PDF or Word, up to 5 MB.',upload.row,upload.review)),
        el('div',{class:'first-email-details'},note,fields),
        used?null:byHand],
      canSubmit:()=>used && !reading,
      nextLabel:'Write the email',busyLabel:'Saving…',onBack:ask,onNext:async()=>{
        if(upload.busy())throw Error('Wait for your résumé to finish.');
        const given={};
        for(const [key,control] of controls){
          const value=control.value.trim();
          try{validateAutofillProfile({[key]:value});}catch(error){control.setCustomValidity(error.message);control.reportValidity();return;}
          if(value || saved[key])given[key]=value;
        }
        await keep(given);
        if(!local.signal.aborted)await write();
      }});
  }
  async function keep(given,again=true){
    const details=await readDetails(local);
    if(!details || Object.entries(given).every(([key,value])=>(details.profile[key] || '')===value))return;
    try{await api('/api/workspace/application-profile',{method:'PUT',signal:local.signal,body:{profile:{...details.profile,...given},expectedVersion:details.version}});}
    catch(error){if(error.status!==409 || !again)throw error;await keep(given,false);}
    const latest=await api('/api/workspace/profile',{signal:local.signal}).catch(()=>null);
    if(latest?.profile && !local.signal.aborted){Object.assign(ctx.profile,latest.profile);ctx.profileSaved?.(latest);}
  }

  async function write(){
    let answer;
    try{
      // A workspace that cannot say how drafts are saved decides that itself, as before.
      const {account}=await draftAccount(local,()=>void write()).catch(error=>{if(![404,503].includes(error.status) || local.signal.aborted)throw error;return {};});
      answer=await withChrome(local,()=>api(path,{method:'POST',body:account?{gmailAccount:account}:{},signal:local.signal}),
        ()=>show({step:3,orb:'thinking',kicker:'One moment',title:'Connecting your Chrome',description:'Then I go on with the email to '+name+'.',next:false}));
    }
    catch(error){
      if(local.signal.aborted)return;
      if(error.code==='chrome')return show({step:3,orb:'waiting',kicker:label,title:'Orbit needs your Chrome',description:error.message,nextLabel:error.setup?'Set up Chrome':'Try again',busyLabel:'One moment…',
        onNext:async()=>{if(!error.setup)return write();modal.finish();location.hash='settings/outreach/chrome';},onSkip:ownTask,skipLabel:'Not now'});
      if(error.code==='gmail')return show({step:3,orb:'waiting',kicker:label,title:'Which Gmail account?',content:[el('p',{class:'first-email-account'},...error.nodes)],nextLabel:'Check again',busyLabel:'One moment…',onNext:write,onSkip:ownTask,skipLabel:'Not now'});
      if(error.code==='no_company')return stopped({title:'No address for '+name,text:error.message});
      return stopped({title:'That did not start',text:error.message,retry:'Try again'});
    }
    follow(answer);
  }
  async function follow(answer){
    let mine=0,slow=null;
    const {list,draw}=stageList();
    for(const began=Date.now();!local.signal.aborted;){
      if(mine && mine!==view)return;
      if(answer.state==='ready')return ready(answer);
      if(answer.state==='none')return ask();
      if(answer.state!=='working')return stopped(answer);
      if(!mine){
        slow=el('p',{class:'muted',role:'status'},'This takes about a minute. Keep Chrome open.');
        show({step:3,orb:'thinking',kicker:'Orbit is writing',title:'Writing to '+name,content:[list,slow],next:false});
        mine=view;
      }
      draw(answer.stage);
      if(answer.stage==='lookup' && Date.now()-began>45000)slow.textContent='Their mail server is slow to confirm the address. Orbit keeps asking. You can close this and come back.';
      await wait(1500,local.signal);
      if(local.signal.aborted)return;
      // A lost answer is asked again. The email itself goes on.
      try{answer=await api(path,{signal:local.signal});}catch{/* next round */}
    }
  }
  function stopped({title,text,retry,link:to}){
    show({step:3,orb:retry?'waiting':'idle',kicker:label,title,description:text,
      content:[to?el('a',{href:to.url,target:'_blank',rel:'noopener noreferrer',class:'secondary button'},to.label):null],
      nextLabel:retry || (home?'Back to Home':'Find someone else'),busyLabel:retry || !home?'One moment…':undefined,onNext:retry?write:someoneElse,
      onSkip:retry?ownTask:undefined,skipLabel:'Go on without it'});
  }

  function ready({email,touches=[]}){
    window.dispatchEvent(new Event('orbit:balance-changed'));
    const from={them:'About '+name,you:'About you',both:'You share this'},groups=Object.keys(from).filter(key=>touches.some(touch=>touch.from===key));
    show({step:4,kicker:'Draft saved in your Gmail',title:'Your email to '+name,
      description:'Nothing was sent. You read it, change it and send it in Gmail.',
      content:[el('div',{class:'first-email-result','data-alone':String(!touches.length)},
        el('article',{class:'first-email-paper','aria-label':'The email'},
          el('p',{},el('b',{},'To'),el('span',{},email.recipient)),el('p',{},el('b',{},'Subject'),el('span',{},email.subject)),
          markedBody(email.body,touches)),
        touches.length?el('aside',{class:'first-email-why','aria-label':'What makes it personal'},el('h2',{},'What makes it personal'),
          ...groups.map(key=>el('section',{'data-from':key},el('h3',{},from[key]),
            el('ul',{},...touches.filter(touch=>touch.from===key).map(touch=>el('li',{},el('strong',{},touch.text),el('small',{},touch.label))))))):null),
        email.guessed?el('p',{class:'muted'},GUESSED):null,
        el('a',{href:email.url,target:'_blank',rel:'noopener noreferrer',class:'first-email-open'},'Open it in Gmail ↗')],
      ...(ctx.config.nextStepEnabled && !home?{
        nextLabel:'See my next step',onNext:()=>{done();modal.finish();location.hash='home';},
        skipLabel:'Start your own first task',onSkip:ownTask
      }:{nextLabel:home?'Back to Home':'Start your own first task',onNext:ownTask})});
  }

  // Coming back continues where the email stands.
  void (async()=>{
    let answer={state:'none'};
    try{answer=await api(path,{signal:local.signal});}catch{/* ask as usual */}
    if(local.signal.aborted)return;
    if(answer.state==='none'){if(agreed && person.company)await about();else ask();}else void follow(answer);
    if(!local.signal.aborted)modal.show();
  })();
  return modal;
}

/** The button on the result page, and the guide that opens by itself after the guided search. */
export function firstEmailControl(ctx,container){
  const back=ctx.config.nextStepEnabled===true?()=>{location.hash='home';}:null;
  let modal=null,offered='';
  const open=(task,person)=>{
    if(modal?.dialog.isConnected || ctx.signal.aborted)return;
    modal=firstEmailModal(ctx,task,person,{home:guidesFirstEmail(ctx,task.id)?null:back});
    (container.closest('#workspace main') || container).append(modal.dialog);
  };
  return {
    button(task,person){
      return action('Write '+shortName(person.name)+' an email',()=>open(task,person));
    },
    offer(task,person){
      if(offered===task.id || !guidesFirstEmail(ctx,task.id))return;
      offered=task.id;
      // The page itself is put in place right after its first drawing.
      setTimeout(()=>open(task,person),0);
    }
  };
}
