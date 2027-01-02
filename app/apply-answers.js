import { api } from './api.js';
import { extensionMessage } from './browser-connection.js';
import { COMMON, MAX_RESUME, PRIVATE, base64 } from './apply-questions.js';
import { settingsPage } from './profile-pages.js';
import { leaveAgreements } from './agreements.js';
import { keepWorkHistory } from './work-history.js';
import { announce, area, el, input, link, muted } from './ui.js';

const ELIGIBILITY=PRIVATE.filter(q=>q.kicker==='Work eligibility'),PREFERENCES=PRIVATE.filter(q=>q.kicker==='Your preferences'),VOLUNTARY=PRIVATE.filter(q=>q.self);
// On unless turned off here.
const SWITCHES=[
  ['bestGuess','Fill a best guess','Preferences and short drafts, outlined for you to check.'],
  ['declineVoluntary','Decline voluntary questions','Sexual orientation, religion and age get “Prefer not to say”.']];

/** Forms that stopped on a question go on by themselves once an answer was saved here: when the person leaves Settings, or shortly after the last one. */
export function goOnWithForms(ctx,wait=15000){
  let timer=null;
  const go=async()=>{
    if(!timer)return;
    clearTimeout(timer);timer=null;
    const queue=(action,extra={})=>extensionMessage(ctx.config.extensionId,'orbit-apply-queue',{action,expectedAccountId:ctx.owner,...extra});
    try{
      const {jobs=[]}=await queue('status');
      // A tick or a sign-in stays the person's: no saved answer changes that.
      for(const job of jobs.filter(job=>job.status==='attention' && job.stop?.asks?.length && !/to agree to$/.test(job.stop.title)))await queue('retry',{scope:job.scope}).catch(()=>{});
    }catch{/* They still have “Open the form”. */}
  };
  ctx.signal?.addEventListener('abort',()=>void go(),{once:true});
  return ()=>{clearTimeout(timer);timer=setTimeout(()=>void go(),wait);};
}

/** What Chrome holds for this person. `level` 0: no Orbit there, 1: an older one. */
export async function applyAnswers(ctx){
  const send=(type,extra={})=>extensionMessage(ctx.config.extensionId,type,{expectedAccountId:ctx.owner,...extra});
  let level=0,status=null,problem='';
  try{
    const ping=await extensionMessage(ctx.config.extensionId,'orbit-installed-ping');
    level=ping?.capabilities?.applicationSetup || 0;
    if(level)status=await send('orbit-application-setup-status',{values:true});
  }catch(error){ctx.signal?.throwIfAborted();if(level)problem=error.message;}
  const answered=new Set(status?.answered || []),values=status?.values || {};
  // A switch alone is not a setup.
  const ready=[...ELIGIBILITY,...PREFERENCES].some(q=>answered.has(q.id));
  return {send,level,status,problem,answered,values,ready,
    open:[...ELIGIBILITY,...PREFERENCES,...(level>=2?COMMON:[])].filter(q=>!answered.has(q.id)).length};
}

/** Settings › Auto Apply: every answer Orbit fills in, and the place to change it. */
export async function applyAnswersPage(ctx,back){
  const page=settingsPage('Auto Apply','Everything Orbit fills in on application forms. You always check and submit yourself.',back),body=el('div',{class:'apply-answers'});
  page.append(body);
  // One after the other: each save carries the account version it was made for.
  let saving=Promise.resolve();
  const answeredHere=goOnWithForms(ctx);
  async function draw(){
    const state=await applyAnswers(ctx),{send,level,status,answered,values,ready}=state;
    if(ctx.signal?.aborted)return;
    const save=(answers,extra={})=>saving=saving.catch(()=>{}).then(async()=>{
      const account=await api('/api/workspace/application-profile',{signal:ctx.signal});
      await send('orbit-application-setup',{expectedVersion:account.version,answers,...extra});
      answeredHere();announce('Saved.');
    });
    const may=q=>ready && (level>=2 || !COMMON.includes(q));
    const row=(title,control,note)=>el('div',{class:'apply-answer'},el('span',{},el('strong',{},title),note),control);
    function question(q){
      const note=el('small',{role:'status'}),known=q.self?answered.has('selfIdentification'):answered.has(q.id);
      // Voluntary answers are never shown again, only that some are kept.
      const say=(text,error=false)=>{note.textContent=text;note.dataset.error=String(error);};
      const unknown=known && !values[q.id];
      say(q.self?'':unknown?'Saved in Chrome':known?'':may(q)?'Not answered yet':'');
      let value=values[q.id] || '';
      async function choose(next,show){
        const before=value;value=next;show();say('Saving…');
        try{await save({[q.id]:next});answered[next?'add':'delete'](q.id);say(next || q.self?'':'Not answered yet');}
        catch(error){if(ctx.signal?.aborted)return;value=before;show();say(error.message,true);}
      }
      if(q.type==='lines'){
        const box=area([values[q.id] || []].flat().join('\n'),{rows:2,maxlength:1000,placeholder:unknown?'Saved in Chrome':'New York\nBoston','aria-label':q.title,disabled:!may(q)});
        box.addEventListener('change',()=>void choose(box.value.trim(),()=>{}));
        return row(q.name,box,note);
      }
      if(q.select || q.choices.length>2){
        const pick=el('select',{'aria-label':q.title,disabled:!may(q)},el('option',{value:''},unknown && !q.self?'Saved in Chrome':'Choose'),...(q.select || q.choices).map(([key,text])=>el('option',{value:key},text)));
        pick.value=value;pick.addEventListener('change',()=>void choose(pick.value,()=>{pick.value=value;}));
        return row(q.self || q.select?q.title:q.name,pick,note);
      }
      const show=()=>{for(const b of group.children)b.setAttribute('aria-pressed',String(b.value===value));};
      const group=el('div',{class:'apply-answer-choices',role:'group','aria-label':q.title},...q.choices.map(([key,text])=>
        el('button',{type:'button',value:key,disabled:!may(q),onclick:()=>void choose(value===key?'':key,show)},text)));
      show();return row(q.title,group,note);
    }
    const group=(title,note,...rows)=>el('section',{class:'list-group'},el('h2',{class:'list-title'},title),note?muted(note):null,el('div',{class:'list-rows apply-answer-list'},...rows.filter(Boolean)));

    const jobs=values.workExperience || [],historyNote=el('small',{role:'status'},jobs.length?jobs.map(job=>job.employer).join(', '):answered.has('workExperience')?'Saved in Chrome':'Not read from your résumé yet');
    const reread=el('button',{type:'button',class:'secondary',disabled:!ready,onclick:async()=>{
      reread.disabled=true;historyNote.textContent='Reading your résumé…';
      const count=await keepWorkHistory(ctx,{again:true}).catch(()=>null);
      if(ctx.signal?.aborted)return;
      if(count){announce('Saved.');await draw();return;}
      reread.disabled=false;historyNote.textContent=count===0?'No jobs found in your résumé.':'Your résumé could not be read. Try again.';
    }},answered.has('workExperience')?'Read again':'Read my résumé');
    // Read from the résumé where it says so. Here for whoever's does not.
    const fact=(title,control,ids,read)=>{
      const note=el('small',{role:'status'},!may(COMMON[0])?'':values[ids[0]]?'':answered.has(ids[0])?'Saved in Chrome':'Not on your résumé');
      let before=control.value;
      control.disabled=!may(COMMON[0]);
      control.addEventListener('change',async()=>{
        const next=read(control.value.trim());
        if(!next){note.textContent=control.dataset.hint;note.dataset.error='true';return;}
        note.dataset.error='false';note.textContent='Saving…';
        try{await save(next);before=control.value;note.textContent=next[ids[0]]?'':'Not on your résumé';}
        catch(error){if(ctx.signal?.aborted)return;control.value=before;note.textContent=error.message;note.dataset.error='true';}
      });
      return row(title,control,note);
    };
    const gradeBox=input(values.gpa?[values.gpa,values.gpaScale].filter(Boolean).join(' / '):'',{maxlength:15,placeholder:'3.8 / 4.0','aria-label':'GPA','data-hint':'Write it like 3.8 / 4.0.'});
    const grade=fact('GPA',gradeBox,['gpa','gpaScale'],text=>{
      if(!text)return {gpa:'',gpaScale:''};
      const found=/^(\d{1,3}(?:\.\d{1,3})?)(?:\s*(?:\/|out of)\s*(\d{1,3}(?:\.\d{1,3})?))?$/i.exec(text);
      return found && (!found[2] || Number(found[1])<=Number(found[2]))?{gpa:found[1],gpaScale:found[2] || ''}:null;
    });
    const began=fact('College start',input(values.educationStart || '',{type:'month','aria-label':'When you started college','data-hint':'Choose the month and year.'}),['educationStart'],
      text=>!text || /^(?:19|20)\d\d-(?:0[1-9]|1[0-2])$/.test(text)?{educationStart:text}:null);
    // Asked by many banks and funds. The parts show once there is a total.
    const scores=(name,total,parts)=>{
      const note=el('small',{role:'status'}),boxes=[total,...parts].map(([id,title,hint])=>{
        const box=input(values[id]==='none'?'':values[id] || '',{inputmode:'numeric',maxlength:4,placeholder:hint,'aria-label':name+' '+title,disabled:!ready});
        box.addEventListener('change',()=>void keep({[id]:box.value.trim()}));return [id,box,title];
      });
      const none=el('button',{type:'button',disabled:!ready,onclick:()=>void keep(none.getAttribute('aria-pressed')==='true'?{[total[0]]:''}:Object.fromEntries(boxes.map(([id],index)=>[id,index?'':'none'])))},'Didn’t take it');
      const more=el('div',{class:'apply-answer-scores'},...boxes.slice(1).map(([,box,title])=>el('label',{},el('small',{},title),box)));
      const show=()=>{const value=values[total[0]] || '';none.setAttribute('aria-pressed',String(value==='none'));more.hidden=!value || value==='none';for(const [id,box] of boxes)box.value=values[id]==='none'?'':values[id] || '';
        note.dataset.error='false';note.textContent=value || answered.has(total[0])?'':'Not answered yet';};
      async function keep(next){
        note.dataset.error='false';note.textContent='Saving…';
        try{await save(next);Object.assign(values,next);if(!next[total[0]] && total[0] in next)answered.delete(total[0]);show();}
        catch(error){if(ctx.signal?.aborted)return;show();note.textContent=error.message;note.dataset.error='true';}
      }
      show();return row(name,el('div',{class:'apply-answer-test'},boxes[0][1],none,more),note);
    };
    const tests=level>=3?[
      scores('SAT',['satTotal','total','1480'],[['satMath','Math','780'],['satReading','Reading and writing','700']]),
      scores('ACT',['actTotal','composite','33'],[['actMath','Math','34'],['actEnglish','English','33'],['actReading','Reading','32'],['actScience','Science','33'],['actWriting','Writing','8']])]:[];
    const transcriptNote=el('small',{role:'status'},values.transcript || (status?.hasTranscript?'Saved in Chrome':'Not added')),picker=input('',{type:'file',accept:'.pdf,.doc,.docx','aria-label':'Choose a transcript',disabled:!ready || level<2});
    picker.addEventListener('change',async()=>{
      const file=picker.files?.[0];if(!file)return;
      if(file.size>MAX_RESUME){transcriptNote.textContent='Choose a transcript under 3 MB.';return;}
      transcriptNote.textContent='Saving…';
      try{await save({},{transcript:{name:file.name,type:file.type,data:await base64(file)}});transcriptNote.textContent=file.name;}
      catch(error){transcriptNote.textContent=error.message;}
    });

    const switches=SWITCHES.map(([name,title,detail])=>{
      const box=el('input',{type:'checkbox',role:'switch','aria-label':title,disabled:level<2}),note=el('small',{},detail);
      box.checked=level>=2 && !status?.off?.includes(name);
      box.addEventListener('change',async()=>{
        box.disabled=true;note.textContent=detail;
        try{await send('orbit-application-setup',{answers:{[name]:box.checked}});announce('Saved.');}
        catch(error){box.checked=!box.checked;note.textContent=error.message;}
        finally{box.disabled=false;}
      });
      return el('label',{class:'apply-switch'},el('span',{},el('strong',{},title),note),box);
    });

    const setUp=async()=>{const {setUpApply}=await import('./apply-ready.js');await setUpApply(ctx);if(!ctx.signal?.aborted)await draw();};
    const notice=(title,text,button)=>el('section',{class:'card settings-card apply-answers-notice'},el('div',{},el('h2',{},title),muted(text)),button);
    const top=!level?notice('Orbit for Chrome isn’t connected here','Your answers are kept in Chrome on your computer. Connect it to see and change them.',link('Connect Chrome','#settings/auto-apply/chrome','primary')):
      state.problem?notice('Your answers can’t be read right now',state.problem,link('Check the connection','#settings/auto-apply/chrome','secondary')):
      !ready?notice('Auto Apply isn’t set up yet','Takes about two minutes. Orbit reads your résumé and asks only what’s missing.',el('button',{type:'button',class:'primary',onclick:()=>void setUp()},'Set up Auto Apply')):
      level<2?notice('Chrome still runs an older Orbit','Reload it once to answer the questions that are greyed out. Open chrome://extensions, choose Reload on Orbit, then come back here.',el('button',{type:'button',class:'secondary',onclick:()=>void draw()},'Check again')):null;
    body.replaceChildren(...[top,
      group('Work eligibility','',...ELIGIBILITY.map(question)),
      group('Asked on most forms','',...COMMON.map(question)),
      group('Where you’d work','',...PREFERENCES.map(question)),
      group('From your résumé','',
        row('Work history',reread,historyNote),
        grade,began,...tests,
        row('Résumé',link('Change','#profile/resume','secondary'),el('small',{},values.resume || (status?.hasResume?'Saved in Chrome':'Not added'))),
        row('Transcript',el('label',{class:'secondary apply-answer-file'},'Choose file',picker),transcriptNote),
        row('Name, contact and education',link('Change','#profile','secondary'),el('small',{},'Saved to your Orbit account'))),
      group('Voluntary questions',answered.has('selfIdentification')?'You have answers saved in Chrome. They aren’t shown here; choose again to replace one.':'Only if you want to answer them.',...VOLUNTARY.map(question)),
      group('What Orbit does by itself','',...switches),
      group('What stays with you','',row('Terms and privacy notices',null,el('small',{},'Orbit fills in the rest, then shows you what to read and tick.'))),
      el('p',{class:'muted apply-answers-where'},'Your answers to these questions stay in Chrome on this computer. They’re never saved to your Orbit account.')].filter(Boolean));
  }
  await draw();
  void leaveAgreements(ctx).catch(()=>{});
  // Jobs from the résumé join by themselves for whoever set up Apply earlier.
  void keepWorkHistory(ctx).then(count=>count && !ctx.signal?.aborted?draw():null).catch(()=>{});
  return page;
}
