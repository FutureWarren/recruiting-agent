import { outcomeCounts, outcomeLabel, uniqueOutcomes } from './action-outcomes.js';
import { validTaskId } from './task-return.js';
import { action, el, link, muted } from './ui.js';

// Desktop's goal panel (components/dashboard/GoalAgentPanel.tsx).
const effectLabels={linkedin_message:'Send a LinkedIn message',linkedin_comment:'Post a LinkedIn comment',
  linkedin_invitation:'Send a connection invitation',linkedin_follow:'Follow on LinkedIn',linkedin_reaction:'React to a LinkedIn post',
  form_submit:'Submit the form',record_change:'Update this record'};
const effectLabel=effect=>Object.hasOwn(effectLabels,effect)?effectLabels[effect]:'';
const fine=(...text)=>el('p',{class:'fine'},...text);
function webAddress(value){
  try{
    const url=new URL(value);
    return url.protocol==='https:' && !url.username && !url.password?url:null;
  }catch{return null;}
}
function sourceLink(address,label){
  const url=webAddress(address);
  if(!url)return null;
  const a=link((label || url.hostname)+' ↗',url.href);
  a.target='_blank';a.rel='noopener noreferrer';
  return a;
}
// A rule arrives as a code, what the person has to know as a sentence.
const reviewReason=text=>/^[A-Z\d_]+$/.test(text)?fine(text.replaceAll('_',' ').toLowerCase()):el('p',{},text);
const reviewText=(text,label)=>el('pre',{class:'goal-review-text',tabindex:'0',role:'group','aria-label':label},text);

// The desktop's review of one prepared action: whom it reaches and the exact
// text, before anything is pressed.
export function actionReview(task,decide,problem=null){
  const {proposal,goalRevision,actionId,authorizationReason}=task.pendingBrowserAction;
  const op=proposal?.action,target=proposal?.target,person=proposal?.person,title=effectLabel(proposal?.effect);
  const text=typeof op?.value==='string'?op.value:proposal?.text;
  const controls=el('div',{class:'actions goal-review-buttons'});
  const panel=el('section',{class:'dash-card goal-review-card action-review','aria-label':title || 'Review the next action'},
    el('span',{class:'goal-section-eyebrow'},'YOUR INPUT NEEDED'),
    el('h2',{},title || 'Review the next action'),
    el('strong',{},person?.name || proposal?.title || 'Current page'),
    fine(person?.url || proposal?.url || ''),
    el('p',{},el('strong',{},op?.kind==='fill'?'Text for':op?.kind==='press'?'Key action on':'Selected control:'),' '+(target?.name || target?.role || 'Selected control')),
    authorizationReason?reviewReason(authorizationReason):null,
    op?.key?el('p',{},'Key: '+op.key):null,
    typeof text==='string'?reviewText(text || '(empty text)','Text'):null,
    target?.href?fine('Destination · '+target.href):null,
    proposal?.pageContext?el('details',{},el('summary',{},'Page context'),el('p',{class:'goal-review-context'},proposal.pageContext)):null);
  const choose=decision=>decide({actionId,goalRevision,decision},controls);
  if(!validTaskId(actionId) || !Number.isInteger(goalRevision) || goalRevision<1 || goalRevision!==task.goalContract?.revision){
    panel.append(muted('This review is out of date. Refresh the task before deciding.'));
    if(problem)panel.append(problem);
    return panel;
  }
  controls.append(action('Decline and replan',()=>choose('reject'),true));
  const known=op?.kind==='click' || (op?.kind==='press' && op.key) || (op?.kind==='fill' && typeof op.value==='string');
  if(task.goalContract?.permission==='send_authorized' && known && proposal.actionId===actionId && proposal.url && target){
    panel.append(fine('This confirmation applies to the exact action and content shown here. Orbit will check the page afterward.'));
    controls.append(action(title?'Confirm: '+title:'Approve this action',()=>choose('approve')));
  }
  panel.append(controls);
  if(problem)panel.append(problem);
  return panel;
}

// Details a person opened stay open while the task keeps reporting.
const openDetails=new Set();
function fold(key,summary,attributes,...children){
  const node=el('details',{...attributes,open:openDetails.has(key)},el('summary',{},summary),...children);
  node.addEventListener('toggle',()=>{if(node.isConnected)openDetails[node.open?'add':'delete'](key);});
  return node;
}
const quotes=rows=>(Array.isArray(rows)?rows:[]).map(item=>el('blockquote',{},item.quote));
const observed='observed_browser_evidence';

function outcomesCard(task){
  const counts=outcomeCounts(task),outcomes=uniqueOutcomes(task.agentState?.outcomes);
  if(!counts.length)return null;
  return el('div',{class:'dash-card goal-outcomes-card'},
    el('header',{},el('h2',{},'Results so far'),el('span',{},outcomes.every(item=>item.verification===observed)?'Observed in the browser':'Reported by the agent')),
    el('div',{class:'goal-outcome-counts'},...counts.map(({count,label})=>el('div',{},el('strong',{},String(count)),el('span',{},label)))),
    fold(task.id+':people','View people and evidence',{},el('div',{class:'goal-outcome-list'},...outcomes.map(item=>el('article',{},
      el('div',{},el('strong',{},item.recipientName || 'LinkedIn member'),el('span',{},outcomeLabel(item.kind))),
      sourceLink(item.resourceUrl || item.targetUrl,'View source'),...quotes(item.evidence))))));
}

const checks={[observed]:'Observed browser evidence',source_backed:'Source checked',needs_verification:'Needs a source — not counted'};
function savedResultsCard(task,ledger){
  const results=Array.isArray(ledger?.results)?ledger.results:[],{unit,requestedCount,successCriteria}=ledger?.definition || {};
  if(!results.length)return null;
  const waiting=results.filter(item=>item.verification==='needs_verification').length;
  const backed=results.filter(item=>[observed,'source_backed'].includes(item.verification)).length;
  return el('div',{class:'dash-card goal-outcomes-card'},
    el('header',{},el('h2',{},'Saved results'),el('span',{},'Agent-reported progress')),
    el('p',{},el('strong',{},String(results.length-waiting)),' counted · ',el('strong',{},String(backed)),' backed by a page Orbit opened',
      ...(waiting?[' · ',el('strong',{},String(waiting)),' not verified yet (not counted)']:[])),
    unit?fine('Goal as described by the agent: '+unit+(Number.isFinite(requestedCount)?' (target '+requestedCount+')':'')+'. '+(successCriteria || '')):null,
    el('div',{class:'goal-outcome-list'},...results.map(item=>{
      const sources=(item.sourceUrls || []).slice(0,3).map(url=>sourceLink(url)).filter(Boolean);
      return el('article',{},el('div',{},el('strong',{},item.title),el('span',{},checks[item.verification] || 'Agent-reported')),
        sources.length?el('div',{class:'fine goal-sources'},...sources):null,
        reviewText(item.content,item.title),
        fold(task.id+':basis:'+item.id,'Basis for this result',{},el('p',{class:'goal-review-context'},item.basis)));
    })),
    fine('Saved work is not permission to send. Agent-reported results are not provider-confirmed delivery receipts.'));
}

const steps={prepared:'Prepared for review',executed:'Browser action applied',uncertain:'Result needs checking',blocked:'Could not run',denied:'Skipped at review'};
// What the task has so far, in the desktop's order. Null before the first plan.
export function actionPanel(task,review){
  const state=task.agentState || {},run=state.action || {},result=state.result ?? run.result;
  const plan=(run.plan?.length?run.plan:Array.isArray(state.plan)?state.plan:[]).map(step=>typeof step==='string'?step:step?.title).filter(Boolean);
  const actions=Array.isArray(run.actions)?run.actions:[];
  const parts=[review,outcomesCard(task),savedResultsCard(task,run.reportedProgress),
    run.completion?.unresolvedActionIds?.length?fine('Some external actions still need reconciliation. Do not repeat uncertain actions.'):null,
    // Once there is a result, the plan is only the agent's last working notes.
    !plan.length?null:result?
      fold(task.id+':notes','Agent’s working notes',{class:'dash-card goal-history-card'},el('ol',{},...plan.map(step=>el('li',{},step)))):
      el('div',{class:'dash-card goal-plan-card'},el('h2',{},'Plan for your goal'),
        el('ol',{},...plan.map((step,index)=>el('li',{},el('span',{'aria-hidden':'true'},String(index+1)),el('p',{},step)))),
        fine('Orbit adapts these steps as it learns from the pages.')),
    result?el('div',{class:'dash-card goal-result-card'},
      el('h2',{},result.disposition==='partial'?'Partial results':result.disposition==='completed'?'Agent reported complete':'Agent report'),
      el('p',{},String(result.summary ?? '').replace(/\*\*([^*\n]+)\*\*/g,'$1')),
      result.evidence?.length?fold(task.id+':completion','View completion evidence',{},...quotes(result.evidence)):null):null,
    actions.length?fold(task.id+':activity','Browser activity · '+actions.length+(actions.length===1?' action':' actions'),{class:'dash-card goal-history-card'},
      ...actions.map(item=>el('article',{},el('strong',{},effectLabel(item.effect) || item.label),fine(steps[item.status] || ''),
        item.value===undefined?null:el('p',{class:'goal-review-context'},item.value),fine(item.evidence)))):null].filter(Boolean);
  return parts.length?el('section',{class:'goal-agent-panel','aria-label':'Goal plan and action history'},...parts):null;
}
