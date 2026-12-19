// The explicit product selection is the authority. A saved request token is
// reusable only for the identical original goal, mode, recipient count and file selection.
export function buildGoalEmailRequest({goal,mode,count,sendEnabled=false,sendConsent=false,prior,newId,documentIds=[]}) {
  const value=goal.trim()
  if(!value||value.length>8000)throw Error('Enter a goal of up to 8,000 characters.')
  if(!['draft','send','research'].includes(mode))throw Error('Choose an email delivery mode.')
  if(mode==='send'&&!sendEnabled)throw Error('Automatic sending is not enabled.')
  const limit=mode==='draft'?25:20
  if(mode!=='research'&&(!Number.isInteger(count)||count<1||count>limit))throw Error('Choose between 1 and '+limit+' recipients.')
  if(mode==='send'&&sendConsent!==true)throw Error('Authorize automatic sending for this task first.')
  const selection=mode==='research'?undefined:{mode,targetCount:count}
  const same=prior?.goal===value&&prior.requestId&&JSON.stringify(prior.emailDelivery)===JSON.stringify(selection)
    &&JSON.stringify(prior.documentIds??[])===JSON.stringify(documentIds)
  return {goal:value,requestId:same?prior.requestId:newId(),...(documentIds.length?{documentIds:[...documentIds]}:{}),...(selection?{emailDelivery:selection}:{}),...(mode==='send'?{sendConsent:true}:{})}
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
