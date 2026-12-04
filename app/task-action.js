export const taskActions = [
  ['people_research','Research people'],
  ['email_outreach','Email outreach'],
  ['linkedin_connection_invite','LinkedIn connection invitation']
];

// Immediate UI guidance follows Desktop's source-bound resolver. The backend
// signs and enforces the actual plan; these hints never grant sending permission.
const EMAIL=/\b(?:e-?mails?|gmail)\b|邮件|邮箱/iu;
const LINKEDIN=/\blinked\s*in\b|领英/iu;
const INVITATION=/\bconnection\s+(?:invites?|invitations?|requests?|notes?)\b|\b(?:linkedin|linked in)\s+(?:invites?|invitations?)\b|\b(?:send|sent)\s+(?:(?:a|an|one|\d+|personalized|new|linkedin|linked in)\s+)*connections?\b|\b(?:make|establish)\b[^.;!?\n]{0,40}\bconnections?\b|\b(?:invite|invitation|request)\b[^.;!?\n]{0,80}\b(?:connect|connection|linkedin)\b|(?:领英|linkedin).{0,35}(?:邀请|加好友|添加好友|建立联系)|(?:连接|好友)邀请/iu;
const NEGATION=/\b(?:do not|don't|dont|never|no|without|avoid|stop|not|won't|will not|can't|cannot|should not|shouldn't)\b|(?:不要|别|不用|无需|不必|禁止|停止|请勿|先别|不再)/iu;
const negativeStart=/^\s*(?:do not|don't|dont|never|no|without|avoid|stop|not)\b|^(?:不要|别|不用|无需|不必|禁止|停止|请勿|先别)/iu;
export function suggestedTaskAction(goal) {
  const text=String(goal || '').normalize('NFKC').replace(/[‘’]/g,"'");
  const clauses=text.split(/[,.;!?\n，。；！？]+|\s+(?:but|instead|rather than)\s+/iu).map(row=>row.trim()).filter(Boolean);
  const positive=clauses.filter(clause=>!negativeStart.test(clause)).join('. ');
  const invitation=clauses.some(clause=>{
    const actionText=clause.replace(/\b(?:not (?:my|our|existing)|outside (?:my|our))\s+(?:linkedin\s+)?connections?\b/giu,'');
    const invite=INVITATION.test(actionText) || LINKEDIN.test(text) && /\b(?:connect|invites?|invitations?)\b|(?:邀请|加好友|添加好友)/iu.test(actionText);
    return invite && (!NEGATION.test(clause) || /\b(?:send|sent|draft|write|prepare)\b/iu.test(actionText) && !negativeStart.test(clause));
  });
  const email=EMAIL.test(positive) && /\b(?:send|sent|email|draft|write|prepare|compose|reach out|outreach|cold[- ]?email)\b|发送|发邮件|起草|撰写|草拟/iu.test(positive);
  const otherAction=/\b(?:inmail|dms?|direct messages?|private messages?|tweets?)\b|\b(?:post|leave|write|send|like|add)\b[^.;!?\n]{0,60}\b(?:comments?|posts?|reactions?)\b|\b(?:apply for|apply to|submit|purchase|buy|checkout|upload)\b|(?:发送|发|起草|写).{0,18}(?:私信|评论)|点赞|投递|提交申请|购买/iu.test(positive);
  const linkedInMessage=LINKEDIN.test(text) && /\b(?:send|write|draft|compose|prepare)\b[^.;!?\n]{0,100}\bmessages?\b|(?:发送|发|写|起草).{0,20}消息/iu.test(positive);
  const nonConnect=positive.replace(/\b(?:click|press)\s+(?:on\s+)?(?:the\s+)?["'“”‘’]?connect\b|(?:点击|点一下)\s*(?:Connect|连接|加好友)/giu,'');
  const arbitraryAction=/\b(?:click|press|fill(?: in| out)?|complete (?:a |the )?form)\b|(?:点击|点一下|填写|填表)/iu.test(nonConnect) ||
    (LINKEDIN.test(text) || invitation) && /\bfollow(?:ing)?\b(?!\s+up\b)|关注/iu.test(positive);
  if(otherAction || linkedInMessage || arbitraryAction || invitation && email)return 'unsupported';
  if(invitation)return 'linkedin_connection_invite';
  if(email)return 'email_outreach';
  if(/\b(?:find|search|research|identify|list|look for)\b|寻找|搜索|研究|找人|查找/iu.test(positive) || NEGATION.test(text))return 'people_research';
  return null;
}

// Keep note requirements aligned with Desktop and the authoritative Web API.
export function invitationNoteRequired(goal) {
  const text=String(goal || '').normalize('NFKC').replace(/[‘’]/g,"'").replace(/\s+/g,' ').trim();
  const note='(?:(?:a|an|any|the|short|brief|personalized|personalised|connection|invitation)\\s+)*notes?\\b';
  if(new RegExp('\\b(?:do not|don\'t|dont|never|must not)\\s+(?:send|invite|connect)\\b[^.;!?]{0,60}\\bwithout\\s+'+note,'i').test(text))return true;
  const omit=new RegExp('\\bwithout\\s+'+note+'|\\bno[-\\s]+notes?\\b|\\b(?:do not|don\'t|dont|never)\\s+(?:add|include|write|attach|draft|prepare)\\s+'+note,'i');
  if(omit.test(text)||/(?:不(?:要)?(?:添加|加|带|附)|无需(?:添加)?|不用(?:添加)?|不需要(?:添加)?)[^。；，]{0,10}(?:备注|附言)/u.test(text))return false;
  const affirmative=text.split(/[.;!?，。；！？]+|\s+(?:but|instead)\s+/iu)
    .filter(clause=>!/^\s*(?:please\s+)?(?:do not|don't|dont|never|no|not|without)\b|^\s*(?:不要|不必|无需|不用)/iu.test(clause)).join('. ');
  return /\bpersonali[sz](?:e|ed|ing|ation)\b|个性化/iu.test(affirmative)||
    new RegExp('\\b(?:with|add|include|write|prepare|draft|attach|send)\\s+'+note,'i').test(affirmative)||
    /(?:添加|附上|带上|撰写|写|准备).{0,10}(?:备注|附言)/u.test(affirmative);
}

export function invitationStatus(task) {
  const invitation = task.invitation;
  if (invitation) return ({requested:'Preparing invitation',queued_prepare:'Preparing invitation',queued_send:'Invitation queued',queued_receipt:'Checking invitation receipt',preparing:'Preparing invitation',ready:'Review invitation',
    approved:'Invitation queued',sending:'Sending invitation',attempted:'Checking invitation receipt',receipt_requested:'Checking invitation receipt',
    confirmed:'Invitation confirmed',already_pending:'Invitation already pending',already_connected:'Already connected',
    uncertain:'Check invitation receipt',blocked:'Invitation needs attention',failed:'Invitation stopped'})[invitation.status] || 'Invitation needs attention';
  if (task.status === 'completed') return 'Review invitation results';
  if (task.stage === 'results' || task.status === 'paused_user') return 'Choose an invitation recipient';
  return null;
}

export function invitationControlState(task,invitation) {
  if(['queued','running'].includes(task.status))return 'busy';
  if(['confirmed','already_pending','already_connected'].includes(invitation?.status))return 'result';
  if(invitation?.dispatchAttempted===true || ['uncertain','attempted','sending'].includes(invitation?.status))return 'receipt';
  if(task.status==='stopped' || task.invitationReadbackOnly===true)return 'stopped';
  const current=task.invitation;
  if(current && current.actionId!==invitation?.actionId &&
      (current.dispatchAttempted===true || ['uncertain','attempted','sending'].includes(current.status)) &&
      !['confirmed','already_pending','already_connected'].includes(current.status))return 'busy';
  return invitation?.status==='ready' && invitation.sourceProfileUrl!==invitation.profileUrl &&
    /^https:\/\/www\.linkedin\.com\/in\/[\p{L}\p{N}_.%~-]+$/u.test(invitation.sourceProfileUrl || '') ? 'review' : 'prepare';
}
