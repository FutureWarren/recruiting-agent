import { actionDescriptions, isActionTask, outcomeCounts } from './action-outcomes.js';
import { api } from './api.js';
import { el, action, announce, muted } from './ui.js';
import { validTaskId } from './task-return.js';
import { activeSummary, isActiveTask, personCount, preparingOutreach, progressText, statusText, submitted } from './task-status.js';

export { isActiveTask };
const taskBase='/api/workspace/tasks';
export const canStopTask=task=>isActiveTask(task) && ['web_people_search','web_goal'].includes(task.kind);
const taskLink=task=>'#task/'+encodeURIComponent(task.id);

// A route has one page-one request stream. Its consumers share its lifetime,
// including pending loading, errors, retries and visibility changes.
const subscribers=new WeakMap();
export function observeTasks(signal,receive){
  subscribers.set(signal,receive);
  signal.addEventListener('abort',()=>subscribers.delete(signal),{once:true});
}

// The navigation element survives route changes but belongs to a single signed-in
// shell. Compare successful snapshots only. Row order, text and timestamps can
// change without a new outcome. The account API remains the source of credits.
const balanceSnapshots=new WeakMap();
function checkBackgroundTasks(nav,tasks){
  const previous=balanceSnapshots.get(nav);
  const current=new Map(tasks.map(task=>[task.id,JSON.stringify([
    task.status,task.agentState?.emailOutcomes ?? outcomeCounts(task),task.outreachPreparation?.status,task.approvedDraftCount,task.confirmedDraftCount,submitted(task)
  ])]));
  balanceSnapshots.set(nav,current);
  if(!previous)return;
  // The open task's detail poll already reports its own changes.
  const changed=tasks.some(task=>location.hash!==taskLink(task) && current.get(task.id)!==previous.get(task.id));
  if(changed || current.size<previous.size)window.dispatchEvent(new Event('orbit:balance-changed'));
}

export function watchActiveTasks(signal,nav) {
  let timer,inFlight=false,again=false,lastSignature,lastTasks=[],lastPage;
  function show(tasks,stale){
    const summary=activeSummary(tasks);
    const signature=JSON.stringify([stale,summary,tasks[0]?.id]);
    if(signature===lastSignature)return;
    lastSignature=signature;
    nav.hidden=!tasks.length;
    if(tasks.length){
      nav.textContent=stale?'Check task status':summary;
      nav.dataset.activity=!stale && tasks.some(t=>t.status==='running')?'running':'idle';
      nav.href=taskLink(tasks[0]);
      nav.title=stale?'Status unavailable. Open your most recent active task.':'Open the most recent active task on the first page of history';
    }else{
      nav.removeAttribute('href');nav.removeAttribute('title');nav.textContent='';
    }
  }
  async function refresh(){
    clearTimeout(timer);
    if(signal.aborted || document.hidden)return;
    if(inFlight){again=true;return;}
    inFlight=true;
    try{
      let stale=false;
      try{
        const page=await api(taskBase,{signal});
        if(!Array.isArray(page.tasks))throw Error('Task list unavailable');
        const seen=new Set();
        const tasks=page.tasks.filter(task=>{
          if(!validTaskId(task?.id) || seen.has(task.id))return false;
          seen.add(task.id);return true;
        });
        lastTasks=tasks.filter(task=>isActiveTask(task)||preparingOutreach(task));
        lastPage={...page,tasks};
      }catch{stale=true;}
      if(signal.aborted || document.hidden)return;
      nav.closest?.('.orbit-shell')?.querySelector('.quick-switch')?.setTasks?.(stale?[]:lastPage.tasks);
      if(!stale)checkBackgroundTasks(nav,lastPage.tasks);
      show(lastTasks,stale);
      subscribers.get(signal)?.(lastPage,stale,refresh);
    }finally{
      inFlight=false;
      if(!signal.aborted && !document.hidden){
        if(again){again=false;void refresh();}
        // Only work in progress moves on its own. A paused task waits for its owner.
        else timer=setTimeout(refresh,lastTasks.some(task=>['running','queued'].includes(task.status) || preparingOutreach(task))?5000:30000);
      }else again=false;
    }
  }
  window.addEventListener('orbit:task-progress',refresh,{signal});
  window.addEventListener('online',refresh,{signal});
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){clearTimeout(timer);again=false;}
    else void refresh();
  },{signal});
  signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
  void refresh();
}

// Export an explicit operational projection, not a raw API dump. Free text,
// names, email addresses, phone numbers, URLs, credentials, provider receipts,
// profile metadata and draft bodies are intentionally excluded at every depth.
const safeTokens=new Set(['kind','status','stage','type','errorCode','emailStatus','resumeStatus','referralStatus','referralPreparationStatus','field','outcome','phase','mode']);
const safeDates=new Set(['createdAt','updatedAt','startedAt','completedAt','stoppedAt','timestamp','at','observedAt','confirmedAt','finishedAt']);
const safeContainers=new Set(['task','events','timeline','permissions','limits','progress','researchProgress','outreachPreparation','qualification','criteria','latestResult','lastResult','people','results','goalContract','emailDelivery','agentState','emailOutcomes','plan','history']);
function reportProjection(value){
  if(Array.isArray(value))return value.map(reportProjection).filter(item=>item!==undefined);
  if(!value || typeof value!=='object')return undefined;
  const safe={};
  for(const [key,item] of Object.entries(value)){
    if(safeContainers.has(key) && item && typeof item==='object'){
      safe[key]=reportProjection(item);
    }else if(safeTokens.has(key) && typeof item==='string' && /^[a-z0-9_-]{1,64}$/i.test(item)){
      safe[key]=item;
    }else if(safeDates.has(key) && typeof item==='string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(item)){
      safe[key]=item;
    }else if(/^(?:limit|target|total|found|processed|page|examined|remaining|used|approved|confirmed|matched|count|[a-zA-Z]+Count|[a-zA-Z]+Limit)$/.test(key) && typeof item==='number' && Number.isFinite(item)){
      safe[key]=item;
    }else if(['allowed','enabled','authorized','limited','matched','qualified'].includes(key) && typeof item==='boolean'){
      safe[key]=item;
    }
  }
  return safe;
}
export function sanitizedTaskReport(payload,id){
  if(!validTaskId(id) || payload?.task?.id!==id)throw Error('Could not verify the task report.');
  const report=reportProjection(payload);
  report.task.id=id;
  const count=personCount(payload.task);
  if(count!==null)report.task.peopleCount=count;
  return {schemaVersion:1,privacy:'Personal identifiers and free text omitted.',...report};
}
async function exportReport(id,signal){
  const payload=await api(taskBase+'/'+encodeURIComponent(id),{signal});
  if(signal.aborted)return;
  const report=sanitizedTaskReport(payload,id);
  const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)+'\n'],{type:'application/json'}));
  const a=el('a',{href:url,download:'orbit-report-task-'+id+'.json',hidden:true});
  document.body.append(a);
  try{a.click();}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
function focusSection(section){
  if(!section)return;
  section.tabIndex=-1;
  section.focus({preventScroll:true});
  section.scrollIntoView({block:'start',behavior:'auto'});
}
function textValue(value){
  if(value===undefined || value===null || value==='')return null;
  return typeof value==='object'?JSON.stringify(value,null,2):String(value);
}
// As in Desktop's technical trace, only product labels are displayed and
// consecutive repeats collapse. Observations/plans are not recipient events.
function emailTimeline(history){
  const labels={not_found:'No verified address',review_required:'Recipient review requested',
    uncertain:'Confirmation needed',failed:'Email step failed',withheld:'Email withheld',blocked:'Step blocked',
    pending_review:'Browser action awaiting review',rejected:'Browser action rejected',stale:'Browser authorization changed'};
  const rows=[];
  for(const event of Array.isArray(history)?history.slice().reverse():[]){
    if(!Object.hasOwn(labels,event?.status))continue;
    const label=labels[event.status],last=rows.at(-1);
    if(last?.label===label){last.count++;continue;}
    if(rows.length===12)break;
    const time=Date.parse(event.observedAt);
    rows.push({label,count:1,time:Number.isFinite(time)?new Date(time).toLocaleTimeString():''});
  }
  return rows.map(({label,count,time})=>(time?time+' · ':'')+label+(count>1?' (×'+count+')':''));
}
function consoleContent(task,payload){
  const apply=task.kind==='web_application';
  const email=task.kind==='web_goal' && task.goalContract?.emailDelivery,acting=isActionTask(task);
  const permissions=email?(email.mode==='send'?'Send emails from Gmail.':'Save Gmail drafts. Nothing is sent.'):
    textValue(task.permissions ?? payload?.permissions) ||
    (task.kind==='web_job_search'?'Orbit reads available employer job postings.':
      acting?actionDescriptions[task.goalContract?.permission] || 'Check the selected tab and your permissions in Chrome.':
      apply?'Orbit uses the employer form authorized in Chrome. Review and submit on the employer site.':
      'Searches use your authorized LinkedIn tab. Review outreach before Orbit creates a Gmail draft.');
  const limits=email?email.targetCount:acting?task.goalContract?.targetCount:textValue(task.limits ?? payload?.limits ?? task.limit ?? task.outreachPreparation?.limit ?? task.researchProgress?.targetCount ?? task.goalContract?.budget);
  const last=task.latestResult ?? task.lastResult ?? payload?.latestResult ?? payload?.lastResult ?? task.agentState?.summary;
  const lastListed=task.people?.at(-1);
  const result=email?progressText(task):textValue(last) || task.summary || (lastListed?[lastListed.name,lastListed.title,lastListed.company].filter(Boolean).join(' · '):null);
  const events=task.events ?? task.timeline ?? payload?.events ?? payload?.timeline ?? task.agentState?.history;
  const timeline=email?emailTimeline(task.agentState?.history):Array.isArray(events)?events.map(event=>{
    if(!event || typeof event!=='object')return null;
    const at=event.timestamp ?? event.createdAt ?? event.at ?? event.observedAt,text=event.message ?? event.summary;
    return (acting?[Date.parse(at)?new Date(at).toLocaleTimeString():null,text]:
      [at,event.type ?? event.status,text]).map(textValue).filter(Boolean).join(' · ');
  }).filter(Boolean):[];
  if(!timeline.length){
    if(task.createdAt)timeline.push('Created · '+task.createdAt);
    if(task.updatedAt)timeline.push('Last updated · '+task.updatedAt);
  }
  return [
    el('h2',{},'Agent console'),
    ...(email || acting?[muted(statusText(task))]:[task.stage,task.errorCode].some(Boolean)?[muted([task.stage,task.errorCode].filter(Boolean).join(' · '))]:[]),
    el('h3',{},'Permissions'),el('p',{},permissions),
    el('h3',{},'Limits'),el('p',{},limits ?? 'No limit reported by this task.'),
    el('h3',{},'Latest result'),el('p',{},result || (apply?'No result reported yet.':progressText(task))),
    el('h3',{},'Event timeline'),
    timeline.length?el('ol',{},...timeline.map(event=>el('li',{},event))):muted('No events reported yet.')
  ];
}

// A single menu/dialog per task route; listeners are removed by the route signal.
export function taskControls(ctx,id,render){
  const {signal}=ctx;
  let task,resultSection,menuOpen=false,stopping=false,stopOrigin;
  const toolbar=el('header',{class:'task-option-toolbar'});
  const menu=el('div',{id:'task-more-options',class:'task-option-menu',role:'menu',hidden:true});
  const trigger=el('button',{type:'button',class:'task-option-trigger','aria-label':'More options','aria-haspopup':'menu','aria-controls':menu.id,'aria-expanded':'false'},'⋯');
  const consolePanel=el('section',{id:'task-agent-console',class:'task-agent-console','aria-label':'Agent console',hidden:true});
  const footer=el('footer',{class:'task-end-footer',hidden:true});
  const dialog=el('dialog',{class:'task-end-dialog','aria-labelledby':'task-end-title','aria-describedby':'task-end-description'});
  const error=el('p',{role:'alert',class:'task-end-error'});
  const keep=el('button',{type:'button',class:'secondary'},'Keep working');
  const end=el('button',{type:'button',class:'primary task-end-destructive'},'End task');
  const kept=el('p',{id:'task-end-description'});
  dialog.append(el('h2',{id:'task-end-title'},'End this task?'),kept,
    error,el('div',{class:'actions'},keep,end));
  const menuItems=()=>[...menu.querySelectorAll('[role="menuitem"]')].filter(item=>!item.hidden);
  function closeMenu(restoreFocus=false){
    menuOpen=false;menu.hidden=true;trigger.setAttribute('aria-expanded','false');
    if(restoreFocus && trigger.isConnected)trigger.focus();
  }
  function openMenu(last=false){
    menuOpen=true;menu.hidden=false;trigger.setAttribute('aria-expanded','true');
    const items=menuItems();(last?items.at(-1):items[0])?.focus();
  }
  function item(label,run){
    return el('button',{type:'button',role:'menuitem',onclick:()=>{
      closeMenu(true);
      Promise.resolve().then(run).catch(e=>{if(!signal.aborted)announce(e.message,true);});
    }},label);
  }
  const details=item('Results & details',()=>focusSection(resultSection));
  const consoleItem=item('Agent console',()=>{
    consolePanel.hidden=!consolePanel.hidden;
    consoleItem.setAttribute('aria-expanded',String(!consolePanel.hidden));
    if(!consolePanel.hidden)focusSection(consolePanel);
  });
  consoleItem.setAttribute('aria-controls',consolePanel.id);
  consoleItem.setAttribute('aria-expanded','false');
  const exportItem=item('Export report',()=>exportReport(id,signal));
  function confirmStop(origin){
    if(!canStopTask(task)||stopping||signal.aborted||dialog.open)return;
    stopOrigin=origin;
    error.textContent='';dialog.showModal();keep.focus();
  }
  const endItem=item('End task',()=>confirmStop(trigger));
  const stopButton=el('button',{type:'button',class:'secondary task-stop-button',hidden:true,onclick:()=>confirmStop(stopButton)},'Stop');
  const newTask=()=>{
    if(task?.kind==='web_job_search' && ctx.config.capabilities?.job_search?.status==='Integrated')location.hash='#job-search';
    else location.hash=['web_application','web_job_search'].includes(task?.kind)?'#auto-apply':'#outreach';
  };
  menu.append(details,consoleItem,exportItem,endItem,item('New task',newTask),item('Settings',()=>{location.hash='#settings/'+encodeURIComponent(id);}));
  toolbar.append(trigger,menu,dialog);
  trigger.addEventListener('click',()=>menuOpen?closeMenu(true):openMenu());
  trigger.addEventListener('keydown',event=>{
    if(['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();openMenu(event.key==='ArrowUp');}
  });
  toolbar.addEventListener('keydown',event=>{
    if(!menuOpen)return;
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeMenu(true);return;}
    const items=menuItems(),index=items.indexOf(document.activeElement);
    if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
      event.preventDefault();
      const target=event.key==='Home'?0:event.key==='End'?items.length-1:
        (index+(event.key==='ArrowDown'?1:-1)+items.length)%items.length;
      items[target]?.focus();
    }
  });
  toolbar.addEventListener('focusout',event=>{if(menuOpen && !toolbar.contains(event.relatedTarget))closeMenu();});
  // Keep layout stable until the outside click has been hit-tested. Suppress
  // the first outside click so it dismisses the menu without activating another
  // control (or retargeting the click as the toolbar collapses).
  document.addEventListener('pointerdown',event=>{
    if(menuOpen && !toolbar.contains(event.target) && event.button===0)event.preventDefault();
  },{capture:true,signal});
  document.addEventListener('click',event=>{
    if(menuOpen && !toolbar.contains(event.target)){
      event.preventDefault();event.stopPropagation();closeMenu(true);
    }
  },{capture:true,signal});
  keep.addEventListener('click',()=>dialog.close());
  dialog.addEventListener('cancel',event=>{if(stopping)event.preventDefault();});
  dialog.addEventListener('close',()=>{if(!signal.aborted && trigger.isConnected){
    const origin=stopOrigin?.isConnected&&!stopOrigin.hidden?stopOrigin:trigger;
    origin.focus();
  }});
  end.addEventListener('click',async()=>{
    if(stopping || !canStopTask(task) || !dialog.open)return;
    stopping=true;keep.disabled=end.disabled=true;error.textContent='';
    try{
      const payload=await api(taskBase+'/'+encodeURIComponent(id)+'/stop',{method:'POST',body:{},signal});
      if(signal.aborted)return;
      if(payload.task?.id!==id || payload.task.status!=='stopped')throw Error('Orbit could not confirm that this task stopped. Please try again.');
      dialog.close();
      await render(payload.task,payload);
      window.dispatchEvent(new Event('orbit:task-progress'));
    }catch(e){
      if(!signal.aborted){
        if(dialog.open)error.textContent=e.message;
        else announce(e.message,true);
      }
    }finally{stopping=false;keep.disabled=end.disabled=false;}
  });
  signal.addEventListener('abort',()=>{if(dialog.open)dialog.close();},{once:true});
  return {
    toolbar,consolePanel,footer,stopButton,
    isInteracting:()=>menuOpen || dialog.open || stopping,
    update(next,payload,results){
      task=next;resultSection=results;
      endItem.hidden=stopButton.hidden=!canStopTask(task);
      kept.textContent=isActionTask(task)?'Your goal, plan, observations and action history stay saved.':
        'Orbit will stop this task. People already found and drafts already created will be kept.';
      consolePanel.replaceChildren(...consoleContent(task,payload));
      const terminal=['completed','stopped','failed'].includes(task.status);
      footer.hidden=!terminal || preparingOutreach(task);
      footer.replaceChildren(action('New task',newTask),...(task.people?.length?[action('See people',()=>focusSection(resultSection),true)]:[]));
    }
  };
}
