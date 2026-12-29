import { el } from './ui.js';

const WORKING=['applying','advancing'],OPEN=['queued',...WORKING],NEEDS=['attention','stopped'],RECENT=43200000;
const forms=n=>n===1?'1 form':n+' forms';
const initials=name=>name.split(/\s+/).filter(Boolean).slice(0,2).map(word=>word[0]).join('').toUpperCase();
// A role is handed over as "Title at Company".
const parts=job=>{const at=(job.title || '').lastIndexOf(' at ');return at>0?{role:job.title.slice(0,at),company:job.title.slice(at+4)}:{role:'',company:job.title || 'this application'};};
// What was sent off on another day belongs to the Tracker, not to this run.
const current=queue=>queue.jobs().filter(job=>job.status!=='submitted' || Date.now()-(job.finishedAt || 0)<RECENT);
const count=(jobs,states)=>jobs.filter(job=>states.includes(job.status)).length;

function tally(queue){
  const jobs=current(queue),now=jobs.find(job=>WORKING.includes(job.status));
  return {jobs,now,open:count(jobs,OPEN),waiting:count(jobs,['queued']),needs:count(jobs,NEEDS),review:count(jobs,['review']),unsure:count(jobs,['confirming','uncertain']),applied:count(jobs,['submitted'])};
}

/** One line above the roles while applications are still on their way. */
export function applyStrip(queue,show){
  const orb=el('orbit-native-orb',{size:34,'aria-hidden':'true'}),text=el('p',{role:'status'}),go=el('button',{type:'button',class:'secondary',onclick:show});
  const node=el('section',{class:'apply-strip','aria-label':'Applications under way',hidden:true},orb,text,go);
  function draw(){
    const {now,open,needs,review}=tally(queue);
    node.hidden=!open && !needs && !review;
    orb.setAttribute('state',open?'working':'waiting');
    const said=open?(now?'Orbit is filling in '+parts(now).company+'.':'Orbit is about to start.')+(open>1?' '+(open-1)+' more to go.':''):
      [needs?forms(needs)+(needs===1?' needs':' need')+' you':'',review?(needs?review:forms(review))+(review===1?' is':' are')+' ready to submit':''].filter(Boolean).join(', ')+'.';
    if(text.textContent!==said)text.textContent=said;
    go.textContent=open?'See progress':'Continue';
  }
  queue.watch(draw);draw();
  return node;
}

/** The run itself, laid out like an Outreach task: Orbit at work in the middle, every role beside it. */
export function applyRun(ctx,queue,{back}){
  const orb=el('orbit-native-orb',{size:112,state:'waiting','aria-hidden':'true'}),heading=el('h1',{'aria-live':'polite',tabindex:'-1'}),stage=el('p',{class:'task-stage'}),notice=el('p',{class:'task-stage run-notice',role:'status'});
  const figure=el('div',{class:'run-figure'}),bar=el('progress',{'aria-label':'Forms complete'}),facts=el('div',{class:'run-facts'}),next=el('div',{class:'actions'});
  const total=el('span',{}),live=el('span',{class:'run-live',hidden:true},'Live'),looking=el('div',{class:'looking-now',hidden:true}),rows=el('div',{class:'action-results'});
  const progress=el('section',{class:'task-progress','aria-label':'Progress'},orb,heading,stage,el('div',{class:'run-counts'},figure,bar,el('div',{class:'run-unit'},'forms complete'),facts),next,notice);
  const main=el('div',{class:'native-run-main'},el('button',{type:'button',class:'task-history-link run-back',onclick:back},'← All roles'),progress);
  const people=el('section',{class:'native-people','aria-label':'Your applications'},el('header',{class:'native-people-title'},el('h2',{},'Roles'),total,live),looking,rows);
  let shown='',told='';
  const act=(job,label,action,{name='secondary',done='',described=label}={})=>{
    const button=el('button',{type:'button',class:name,'data-do':action+job.scope,'aria-label':described+': '+job.title},label);
    button.addEventListener('click',async()=>{
      button.disabled=true;
      try{await queue.act(action,job.scope);told=done;}catch(error){told=error.message;button.disabled=false;}
      if(!ctx.signal.aborted){shown='';draw();}
    });
    return button;
  };
  const LISTED='The form is open. Orbit lists what is left right beside it, and goes on by itself once you answered.';
  const open=(job,name)=>act(job,job.status==='review'?'Check and submit':job.stop?.title.startsWith('Sign in')?'Open to sign in':'Open the form','open',{name,done:job.status==='review'?'The form is open. Check it, then submit it yourself.':job.stop?.asks?.length || !job.stop?LISTED:'The form is open.'});
  // Which questions they are is said at the form, where they can be answered.
  function why(job){
    if(job.status==='review')return 'Filled in. Check it, then submit it yourself.';
    if(job.status==='queued')return job.waiting?'Open its tab once so Orbit can go on.':'';
    if(job.status==='submitted')return '';
    if(job.status==='confirming')return 'Waiting for the employer’s receipt.';
    if(job.status==='uncertain')return 'Not confirmed. Check the employer’s portal.';
    if(!job.stop)return 'Something on the form is left for you.';
    if(job.stop.asks?.length)return (job.stop.title==='Add your resume'?'Your résumé is missing':job.stop.title.replace(/ for you$/,' left for you'))+'. '+(job.stop.auto===false?'Read them on the form, then choose Continue.':'You answer on the form.');
    return job.stop.title+'. '+job.stop.text;
  }
  const STATUS={queued:['Up next','waiting'],attention:['Needs you','attention'],stopped:['Needs you','attention'],review:['Ready','progress'],confirming:['Check receipt','attention'],uncertain:['Check receipt','attention'],submitted:['Applied','done']};
  function row(job){
    const {role,company}=parts(job),[label,tone]=STATUS[job.status] || STATUS.queued,reason=why(job),needs=NEEDS.includes(job.status);
    const acts=[needs || job.status==='review' || job.waiting?open(job,'secondary'):null,
      needs && job.stop?.auto===false?act(job,'Continue','retry',{name:'followup-quiet',done:'Orbit is going on with '+company+'.'}):null,
      job.status==='review'?act(job,'I submitted it','submitted',{name:'followup-quiet'}):null,
      ['confirming','uncertain','submitted'].includes(job.status)?null:act(job,'Remove','remove',{name:'followup-quiet'})].filter(Boolean);
    return el('article',{class:'person-row','data-tone':tone,'data-scope':job.scope},el('span',{class:'person-initials','aria-hidden':'true'},initials(company)),
      el('h3',{},company),el('p',{},role),el('span',{class:'person-status'},label),reason?el('p',{class:'run-why'},reason):null,acts.length?el('div',{class:'run-acts'},...acts):null);
  }
  function words({jobs,now,open:going,needs,review,unsure,applied}){
    if(now){
      const {role,company}=parts(now);
      return ['Orbit is filling in '+company,now.waiting?'Open its tab once so Orbit can go on.':(role?role+'. ':'')+(now.status==='advancing'?'This page is done. Moving on to the next one.':'Putting in your details and answering the questions it can.')];
    }
    if(going)return ['Orbit is starting','Opening the form for '+parts(jobs.find(job=>job.status==='queued')).company+'.'];
    if(needs)return [forms(needs)+(needs===1?' needs':' need')+' you','Orbit filled in what it could. Open a form, and it shows you there what is left.'];
    if(review)return [forms(review)+(review===1?' is':' are')+' ready','Check what Orbit filled in, then submit it yourself.'];
    if(unsure)return ['Did it arrive?','Orbit has not seen the employer’s receipt yet.'];
    return applied?['You applied to '+applied+(applied===1?' role':' roles'),'They are in your Tracker.']:['Nothing is running','Choose roles, and Orbit fills in the forms.'];
  }
  function draw(){
    const state=tally(queue),{jobs,now,open:going,waiting,needs,review,unsure,applied}=state;
    const print=JSON.stringify([jobs,queue.notice(),told]);
    if(print===shown)return;
    shown=print;
    const [title,detail]=words(state),filled=review+unsure+applied;
    if(heading.textContent!==title)heading.textContent=title;
    stage.textContent=detail;notice.textContent=told || queue.notice();notice.hidden=!notice.textContent;
    progress.dataset.state=going?'running':'waiting';
    orb.setAttribute('state',going?'working':needs || review?'waiting':'idle');orb.setAttribute('size',going?112:92);
    figure.replaceChildren(String(filled),el('small',{},' / '+jobs.length));bar.max=Math.max(1,jobs.length);bar.value=filled;
    facts.textContent=[needs?needs+(needs===1?' needs':' need')+' you':'',waiting?waiting+' up next':'',applied?applied+' applied':''].filter(Boolean).join(' · ');
    // Once Orbit is done, the one next step stands in the middle.
    const turn=going?null:jobs.find(job=>NEEDS.includes(job.status)) || jobs.find(job=>job.status==='review');
    const held=document.activeElement?.closest?.('.apply-run')?document.activeElement.dataset.do:'';
    next.replaceChildren(...(turn?[open(turn,'primary')]:going?[]:[el('button',{type:'button',class:'primary',onclick:back},'Choose more roles')]));
    if(turn && jobs.length>1)next.firstChild.textContent=(turn.status==='review'?'Check ':'Open ')+parts(turn).company;
    total.textContent=String(jobs.length);live.hidden=!going;
    looking.hidden=!now;
    if(now){
      const {role,company}=parts(now);
      looking.replaceChildren(el('span',{class:'person-initials','aria-hidden':'true'},initials(company)),el('div',{},el('small',{},'Filling in now'),el('h3',{},company),role?el('p',{},role):null),el('span',{class:'writing-badge'},now.status==='advancing'?'Next page':'Filling in'));
    }
    const order=[...NEEDS,'review','queued','confirming','uncertain','submitted'];
    rows.replaceChildren(...jobs.filter(job=>!WORKING.includes(job.status)).sort((a,b)=>order.indexOf(a.status)-order.indexOf(b.status)).map(row));
    if(held)[...people.querySelectorAll('[data-do]'),...next.children].find(button=>button.dataset.do===held)?.focus({preventScroll:true});
  }
  queue.watch(draw);draw();
  return {nodes:[main,people],busy:()=>tally(queue).open>0,focus:()=>heading.focus({preventScroll:true}),fresh(){told='';shown='';draw();}};
}
