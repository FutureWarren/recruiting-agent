import { normalizeOutreach, reviewedOutreach } from './outreach-settings.js';

export function reviewedName(name){
  if(typeof name!=='string' || /[\r\n\0]/.test(name) || !name.trim() || name.trim().length>120)throw Error('Choose a campaign name of up to 120 characters.');
  return name.trim();
}

// A retry belongs to exactly the same reviewed scope, including the selected
// profile file. Consent is always acquired again and never stored.
export function sameReviewedOptions(prior,options){
  return prior?.name===options.name && prior?.resumeVersion===options.resumeVersion &&
    JSON.stringify(prior?.outreach)===JSON.stringify(options.outreach) &&
    (!prior?.gmailAccount || prior.gmailAccount===options.gmailAccount) &&
    JSON.stringify(prior?.documentIds??[])===JSON.stringify(options.documentIds??[]);
}

// A mixed deployment can acknowledge an older scope. Keep the retry identity
// and direct the user to history unless the task matches the reviewed request.
export function verifyReviewedTask(task,body,permission){
  const unconfirmed=()=>Error('Orbit could not confirm the reviewed task settings. Check task history before retrying.');
  // Action mode does what its review said, no more and no less.
  if(body.deliverable && (task.goal!==body.goal || task.goalContract?.deliverable!==body.deliverable ||
      task.goalContract.permission!==permission))throw unconfirmed();
  // The drafts go where the person said, or the task is not the reviewed one.
  if(body.gmailAccount && task.gmailAccount!==body.gmailAccount)throw unconfirmed();
  if(!body.name)return;
  const email=task.goalContract?.emailDelivery;
  const different=task.name!==body.name || task.goal!==body.goal ||
    (body.targetCount!==undefined && (task.targetCount!==body.targetCount || task.requestedAction!==body.requestedAction)) ||
    email?.mode!==body.emailDelivery?.mode || email?.targetCount!==body.emailDelivery?.targetCount ||
    (task.outreach && (!body.outreach || JSON.stringify(normalizeOutreach(task.outreach))!==JSON.stringify(body.outreach) ||
      (task.outreach.resume?.sha256 && task.outreach.resume.sha256!==body.resumeVersion)));
  if(different)throw unconfirmed();
}

export function buildGoalEmailRequest({goal,mode,count,sendEnabled=false,sendConsent=false,prior,newId,documentIds=[],
  desktop=false,name,outreach,resumeVersion,deliverable,gmailAccount}) {
  const value=goal.trim()
  if(!value||value.length>8000)throw Error('Enter a goal of up to 8,000 characters.')
  if(!['draft','send','action'].includes(mode))throw Error('Choose an email delivery mode.')
  if(mode==='action'&&!deliverable)throw Error('Review this goal again before starting.')
  if(mode==='send'&&!sendEnabled)throw Error('Automatic sending is not enabled.')
  const limit=desktop?200:mode==='draft'?25:20
  if(mode!=='action'&&(!Number.isInteger(count)||count<1||count>limit))throw Error('Choose between 1 and '+limit+' recipients.')
  if(mode==='send'&&sendConsent!==true)throw Error('Authorize automatic sending for this task first.')
  const selection=mode==='action'?undefined:{mode,targetCount:count}
  const options={
    ...(selection?{}:{deliverable}),
    ...(mode==='draft' && gmailAccount?{gmailAccount}:{}),
    ...(documentIds.length?{documentIds:[...documentIds]}:{}),
    ...(desktop?{name:reviewedName(name)}:{}),
    ...(desktop && selection?reviewedOutreach(outreach,resumeVersion):{})
  }
  const same=prior?.goal===value&&prior.requestId&&JSON.stringify(prior.emailDelivery)===JSON.stringify(selection)
    &&prior.deliverable===options.deliverable&&sameReviewedOptions(prior,options)
  return {goal:value,requestId:same?prior.requestId:newId(),...options,...(selection?{emailDelivery:selection}:{}),...(mode==='send'?{sendConsent:true}:{})}
}
export function confirmedGoalEmailCount(receipts,mode) {
  const id=value=>typeof value==='string'&&value.trim().length>0&&value.length<=200;
  const unique=new Set(), messages=new Set();
  for(const row of Array.isArray(receipts)?receipts:[]) {
    if(!id(row?.messageId)||!id(row?.threadId))continue;
    if(mode==='draft'&&row.status==='draft_saved'&&id(row.draftId)&&!messages.has(row.messageId)&&!unique.has(row.draftId)){
      unique.add(row.draftId);messages.add(row.messageId);
    }
    else if(mode==='send'&&row.status==='sent')unique.add(row.messageId);
  }
  return unique.size;
}
