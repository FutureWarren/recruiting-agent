// The explicit product selection is the authority. A saved request token is
// reusable only for the identical original goal, mode and recipient count.
export function buildGoalEmailRequest({goal,mode,count,sendEnabled=false,prior,newId}) {
  const value=goal.trim()
  if(!value||value.length>8000)throw Error('Enter a goal of up to 8,000 characters.')
  if(!['draft','send','research'].includes(mode))throw Error('Choose an email delivery mode.')
  if(mode==='send'&&!sendEnabled)throw Error('Automatic sending is not enabled.')
  if(mode!=='research'&&(!Number.isInteger(count)||count<1||count>20))throw Error('Choose between 1 and 20 recipients.')
  const selection=mode==='research'?undefined:{mode,targetCount:count}
  const same=prior?.goal===value&&prior.requestId&&JSON.stringify(prior.emailDelivery)===JSON.stringify(selection)
  return {goal:value,requestId:same?prior.requestId:newId(),...(selection?{emailDelivery:selection}:{})}
}

export function confirmedGoalEmailCount(receipts,mode) {
  const id=value=>typeof value==='string'&&value.trim().length>0&&value.length<=200;
  const unique=new Set();
  for(const row of Array.isArray(receipts)?receipts:[]) {
    if(!id(row?.messageId)||!id(row?.threadId))continue;
    if(mode==='draft'&&row.status==='draft_saved'&&id(row.draftId))unique.add(row.draftId);
    else if(mode==='send'&&row.status==='sent')unique.add(row.messageId);
  }
  return unique.size;
}
