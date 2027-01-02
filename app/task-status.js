import { isActionTask, outcomeCounts } from './action-outcomes.js';
import { confirmedGoalEmailCount } from './goal-email-preview.js';
// Someone Orbit matched is found from that moment, not once their email starts.
export function foundPeople(task){
  const people=Array.isArray(task.people)?task.people:[],known=new Set(people.map(person=>person.profileUrl));
  return [...people,...(task.reviewedPeople || []).filter(person=>person.decision==='match' && !known.has(person.profileUrl))];
}
// Whose profile Orbit has open now. Null while it searches or writes an email.
export function lookingNow(task){
  const now=task.lookingAt;
  if(task.status!=='running' || task.stage==='linkedin_search' || !now?.profileUrl)return null;
  const read=(task.reviewedPeople || []).find(person=>person.profileUrl===now.profileUrl);
  return {...read,...now,name:now.name || read?.name || '',decided:Boolean(read?.decision)};
}
// Until the profile is read, only LinkedIn's own short line about them is known.
export const roleOf=(person,join=' at ')=>[person.title,person.company].filter(Boolean).join(join) || (person.headline?.length<=90?person.headline:'') || '';
export function lookingText(task){
  const person=lookingNow(task);
  if(!person)return '';
  const name=person.name || 'this person';
  if(person.decided)return {match:name+' is a match.',skip:name+' isn’t a match. Moving on.',unconfirmed:'Orbit couldn’t confirm '+name+' yet. Moving on.'}[person.decision];
  return 'Looking at '+(person.name || 'a LinkedIn profile')+(roleOf(person)?', '+roleOf(person):'')+'.';
}
// Status is a projection of server checkpoints. A completed search may still
// have an outstanding email operation or an unconfirmed employer receipt.
export function personCount(task) {
  if(Array.isArray(task.reviewedPeople) && task.goalContract?.emailDelivery)return foundPeople(task).length;
  const count=task.peopleCount ?? task.foundCount ?? task.peopleFound ?? task.people?.length;
  return Number.isSafeInteger(count) && count>=0 ? count : null;
}

export function productName(task) {
  if(task.kind==='web_application')return 'Apply';
  if(task.kind==='web_job_search')return 'Job search';
  if(task.kind==='web_goal')return 'Outreach';
  return task.outreachPreparation?'Outreach':'People search';
}

export const submitted=task=>Boolean(task.stage==='submitted' && task.job?.url &&
  task.receipt?.source==='Lever confirmation page' && task.receipt.url===task.job.url);
export const preparingOutreach=task=>task.status==='completed' && ['requested','preparing'].includes(task.outreachPreparation?.status);
export const isActiveTask=task=>Boolean(task && task.kind!=='web_job_search' &&
  ['running','queued','paused_user','paused_browser','paused_attention'].includes(task.status));

export function needsRefresh(task) {
  if(['stopped','failed'].includes(task.status))return false;
  if(isActiveTask(task) || preparingOutreach(task))return true;
  if(task.kind!=='web_application' || !task.referralId || task.confirmedDraftCount>0)return false;
  return !['stopped','failed'].includes(task.referralStatus) && !['failed','no_match','uncertain'].includes(task.referralPreparationStatus);
}

// Only a fresh, paused draft task can ask for mailbox confirmation.
export function draftConnection(task) {
  if(task.kind!=='web_goal' || task.goalContract?.emailDelivery?.mode!=='draft' ||
      !task.status?.startsWith('paused_') || !task.draftConnection)return null;
  const {status,email,revision}=task.draftConnection;
  if(typeof email==='string' && email.trim()){
    if(status==='reconnect')return {status,email};
    if(status==='confirm' && typeof revision==='string' && revision.trim())return {status,email,revision};
  }
  return {status:'locked'};
}

const emailIssues={
  CREDITS_REQUIRED:'You’re out of Orbit credits, so this email isn’t finished. Everything found so far is saved. Resume once you have more credits.',
  DRAFT_WRITING_UNCONFIRMED:'Orbit couldn’t confirm the email text.',
  EMAIL_LOOKUP_UNCONFIRMED:'Orbit couldn’t confirm the recipient’s email address.',
  DRAFT_RECORD_UNCONFIRMED:'Orbit couldn’t confirm that the draft was saved in Orbit.',
  GMAIL_SIGN_IN_REQUIRED:'Sign in to Gmail in Orbit’s Chrome window, then resume.',
  GMAIL_ACCOUNT_MISMATCH:'This task saves drafts in another Gmail account. Sign in to it in Orbit’s Chrome window, then resume.',
  GMAIL_PAGE_UNREADABLE:'Gmail didn’t open properly, so nothing was written. Resume to try again.',
  GMAIL_STOPPED:'Orbit was stopped while writing this email. Resume to check it.',
  GMAIL_ATTACHMENT_FAILED:'Orbit couldn’t attach your résumé, so the draft wasn’t finished. Check the file, then resume.',
  GMAIL_RECIPIENT_REJECTED:'Gmail didn’t accept this address.',
  GMAIL_DRAFT_NEEDS_CHECK:'Look for this email in your Gmail drafts. Orbit couldn’t confirm it was saved.',
  GMAIL_PAGE_UNSUPPORTED:'Update Orbit for Chrome, then resume to save drafts in Gmail.',
  GMAIL_PAGE_TIMEOUT:'Gmail took too long to open, so nothing was written. Resume to try again.',
  GMAIL_TAB_CLOSED:'The Gmail tab was closed before anything was written. Resume to try again.',
  GMAIL_BUSY:'Orbit was still finishing another email. Resume to try again.',
  GMAIL_LIMIT_REACHED:'Gmail isn’t accepting more from your account right now, so this email isn’t finished. Resume later to try again.'
};
export const emailIssue=(reason,account)=>reason==='GMAIL_ACCOUNT_MISMATCH' && account?
  'This task saves drafts in '+account+', and Chrome opened another Gmail account. Sign in to '+account+' in Chrome, then resume.':
  Object.hasOwn(emailIssues,reason)?emailIssues[reason]:'';
export const outOfCredits=task=>task.status==='paused_attention' && (isActionTask(task)?task.errorCode==='CREDITS_REQUIRED':
  Array.isArray(task.agentState?.emailOutcomes) && task.agentState.emailOutcomes.at(-1)?.reason==='CREDITS_REQUIRED');
// Permission to send belongs to one Gmail connection and never moves to a new one.
export const sendingLostGmail=task=>task.status==='paused_attention' && task.goalContract?.emailDelivery?.mode==='send' &&
  Array.isArray(task.agentState?.emailOutcomes) && task.agentState.emailOutcomes.at(-1)?.reason==='GMAIL_RECONNECT_REQUIRED';

// Orbit's own daily limit. The task goes on by itself, so there is nothing to fix.
export const waitsForLinkedIn=task=>task.status==='paused_attention' && task.errorCode==='LINKEDIN_DAILY_LIMIT';

export function statusText(task) {
  const state=task.status;
  if(state==='stopped')return isActionTask(task) && task.errorCode==='GOAL_PARTIAL'?'Partial results':'Stopped';
  if(state==='failed')return 'Failed';
  if(state==='paused_user' && task.kind==='web_goal' && task.pendingBrowserAction?.status==='pending')return 'Waiting for you';
  const connection=draftConnection(task);
  if(connection)return ({reconnect:'Reconnect Gmail',confirm:'Confirm Gmail account',locked:'Check Gmail'})[connection.status];
  if(state==='paused_user')return 'Paused';
  if(state==='paused_browser')return 'Waiting for Chrome';
  if(task.kind==='web_people_search' && state==='paused_attention' && task.errorCode==='RESEARCH_PARTIAL')return 'Partial results';
  if(task.kind==='web_people_search' && state==='paused_attention' && task.errorCode?.startsWith('RESEARCH_'))return 'Research incomplete';
  if(outOfCredits(task))return 'Out of credits';
  if(sendingLostGmail(task))return 'Reconnect Gmail';
  if(waitsForLinkedIn(task))return 'Paused until tomorrow';
  if(state==='paused_attention')return 'Action needed';
  if(state==='queued')return 'Queued';
  if(task.kind==='web_application') {
    if(task.stage==='submitted')return submitted(task)?'Submitted':'Receipt missing';
    return ({attempted:'Checking receipt',ready:'Ready to review',manual_submit:'Finish on employer site',
      needs_input:'Action needed',preparing:'Preparing form',approved:'Approved'})[task.stage] || 'Check application';
  }
  if(state==='running')return task.kind==='web_goal'?'Working':'Searching';
  if(state!=='completed')return 'Status unavailable';
  if(task.kind==='web_job_search')return task.jobs?.length?'Postings found':'No postings';
  if(isActionTask(task))return task.agentState?.result?'Target reached':'Task ended';
  if(task.kind==='web_goal'){
    const email=task.goalContract.emailDelivery;
    const n=confirmedGoalEmailCount(task.agentState?.emailOutcomes,email.mode);
    const send=email.mode==='send';
    return n>=email.targetCount && n>0 ? (send?'All emails sent':'All drafts saved') :
      n?(send?'Some emails sent':'Some drafts saved'):(send?'No emails sent':'No drafts saved');
  }
  if(task.approvedDraftCount>task.confirmedDraftCount)return 'Gmail confirmation pending';
  if(task.confirmedDraftCount>0)return 'Gmail draft saved';
  const prep=task.outreachPreparation?.status;
  if(prep==='awaiting_approval' && task.confirmedDraftCount==null)return 'Outreach prepared';
  if(prep)return ({requested:'Outreach queued',preparing:'Preparing outreach',awaiting_approval:'Review outreach',
    uncertain:'Confirmation needed',failed:'Preparation stopped',no_match:'No eligible match'})[prep] || 'Check outreach';
  return personCount(task)===0?'No profiles found':'Search finished';
}

// The desktop's result for a finished run: confirmed outcomes against the
// reviewed target. Null for tasks without a target, or still under way.
export function runResult(task) {
  if(task.status!=='completed' || task.firstResearch || task.outreachPreparation)return null;
  if(isActionTask(task))return task.agentState?.result?{count:1,target:1,reached:true,heading:'Target reached',detail:'Here’s what Orbit produced.'}:null;
  const email=task.kind==='web_goal'?task.goalContract?.emailDelivery:null;
  const research=task.kind==='web_people_search' && task.desktopResearch?task.researchProgress:null;
  const target=Number((email ?? research)?.targetCount);
  if(!Number.isSafeInteger(target) || target<1)return null;
  const count=email?confirmedGoalEmailCount(task.agentState?.emailOutcomes,email.mode):research.matched;
  if(!Number.isSafeInteger(count) || count<0)return null;
  return {count,target,reached:count>=target,
    heading:count>=target?'Target reached':count?'Run ended — target not reached':'No target results yet',
    detail:count?'Here’s what Orbit produced.':'No target outcome was confirmed. You can retry or change your goal.'};
}

export function progressText(task) {
  if(task.kind==='web_goal' && task.goalContract?.emailDelivery){
    const {mode,targetCount}=task.goalContract.emailDelivery;
    return confirmedGoalEmailCount(task.agentState?.emailOutcomes,mode)+(Number(targetCount)>0?' / '+targetCount:'')+(mode==='send'?' sent':' drafts confirmed');
  }
  if(task.kind==='web_application'){
    if(task.stage==='submitted')return submitted(task)?'Receipt received':'Receipt missing';
    if(task.stage==='attempted')return 'Receipt pending';
    if(task.job?.company)return task.job.company;
    return 'Apply';
  }
  if(task.kind==='web_job_search')return task.jobs?.length===1?'1 posting':(task.jobs?.length ?? 0)+' postings';
  if(isActionTask(task))return outcomeCounts(task).map(item=>item.text).join(' · ') || 'Action mode';
  if(task.desktopResearch && task.researchProgress){
    const {matched,targetCount}=task.researchProgress;
    return matched+' / '+targetCount+' matches';
  }
  const count=personCount(task);
  return count===null?'':count+' '+(count===1?'person':'people')+' found';
}

export function activeSummary(tasks){
  const running=tasks.filter(t=>t.status==='running').length;
  const queued=tasks.filter(t=>t.status==='queued').length;
  const paused=tasks.filter(t=>t.status?.startsWith('paused_')).length;
  const preparing=tasks.filter(preparingOutreach).length;
  return [running && running+' running',queued && queued+' queued',paused && paused+' paused',preparing && preparing+' preparing'].filter(Boolean).join(' · ');
}

const linkedInRecovery={
  LINKEDIN_ATTENTION:'LinkedIn search results didn’t load after two tries. Make sure you’re signed in to LinkedIn in Chrome, then resume.',
  LINKEDIN_PAGE_CHANGED:'The selected LinkedIn page changed. Return to the page you want Orbit to use in Chrome, then resume.',
  LINKEDIN_PAGE_NOT_READY:'The LinkedIn page wasn’t ready. Wait for it to finish loading in Chrome, then resume.',
  LINKEDIN_VERIFICATION_REQUIRED:'LinkedIn needs you to sign in or complete verification. Finish that step in Chrome, then resume.',
  LINKEDIN_DAILY_LIMIT:'Orbit opened 100 LinkedIn profiles in 24 hours and stopped, to help keep LinkedIn from restricting your account. Everything is saved. Orbit continues by itself when there’s room again, usually tomorrow, while Chrome is open. Or continue now, and Orbit won’t stop for this again for 24 hours.',
  LINKEDIN_PAGE_UNCONFIRMED:'Orbit couldn’t confirm the LinkedIn page. Check the selected tab in Chrome and reload it before resuming.'
};

const recovery={
  RESEARCH_PARTIAL:'Orbit saved the matches it could verify. Check the results or adjust your search criteria.',
  RESEARCH_LIMIT_REACHED:'Orbit reached the research limit. Your results are saved. Adjust the search criteria to start another search.',
  RESEARCH_NO_PROFILES:'No LinkedIn profiles were returned. Check the search in your authorized tab before resuming.',
  RESEARCH_EDUCATION_UNAVAILABLE:'Orbit found profiles but could not read their education. Check that LinkedIn shows Education and that you have the latest Orbit extension, then resume.',
  RESEARCH_NO_VERIFIED_MATCH:'Orbit could not verify the requested match. Resume to check again or start a new search with different criteria.',
  AGENT_DISABLED:'Browser tasks are unavailable in this workspace. Try again when access is restored.',
  AUTH_REVOKED:'Access expired. Reconnect Chrome before resuming.',
  LEASE_LOST:'Orbit lost contact with the active browser. Reconnect before resuming.',
  OPENCLAW_SEARCH_UNCONFIRMED:'Orbit couldn’t start the LinkedIn search this time. Resume to run the search you approved.',
  GOAL_UNCONFIRMED:'Orbit couldn’t confirm the last step and paused. Your results are saved. Resume to continue.',
  GOAL_ACTION_UNCERTAIN:'Check the original page before taking another action. Orbit couldn’t confirm the last step.',
  GOAL_MODEL_FAILED:'Orbit had a temporary problem and paused. Your results are saved. Resume to continue.',
  GOAL_BUDGET_REACHED:'Orbit found nobody new for a long while and paused. Your results are saved. Resume to keep looking, or start a task with a wider goal.',
  GOAL_CAPABILITY_DISABLED:'This action is unavailable in your workspace.',
  GOAL_RUNTIME_UNAVAILABLE:'The browser agent is unavailable right now. Check your connection and try later.',
  GOAL_BROWSER_AUTHORIZATION_REQUIRED:'Orbit needs its LinkedIn window in Chrome to continue.'
};
// The same pauses in Action mode, where a task is about more than people and emails.
const actionRecovery={
  CREDITS_REQUIRED:'You’re out of Orbit credits. Everything done so far is saved. Resume once you have more credits.',
  GOAL_BUDGET_REACHED:'Orbit made no progress for a long while and paused. Your results are saved. Resume to keep going, or start a task with a clearer goal.'
};
export function statusDetail(task){
  if(task.status==='completed')return '';
  if(task.status==='stopped')return isActionTask(task) && task.errorCode==='GOAL_PARTIAL'?'Here’s what Orbit produced.':
    'This task has ended. Saved results are still available.';
  const connection=draftConnection(task);
  if(connection?.status==='reconnect')
    return 'Reconnect '+connection.email+' with permission to create drafts. Return here to confirm before Orbit continues.';
  if(connection?.status==='confirm')
    return 'Confirm that Orbit may save drafts in '+connection.email+' for this task. Orbit won’t send them.';
  if(connection)return 'Check Gmail for an existing draft. Orbit can’t safely resume or switch accounts until the previous request is resolved.';
  // The current browser blocker takes precedence over a previous recipient's issue.
  if(Object.hasOwn(linkedInRecovery,task.errorCode))return linkedInRecovery[task.errorCode];
  if(task.status==='paused_browser')return Object.hasOwn(recovery,task.errorCode)?recovery[task.errorCode]:'';
  if(sendingLostGmail(task))return 'Gmail is no longer connected, so sending stopped. Reconnect Gmail, then start a new task for the rest.';
  if(task.goalContract?.emailDelivery){
    const outcomes=task.agentState?.emailOutcomes;
    const issue=emailIssue(task.errorCode,task.gmailAccount) || (Array.isArray(outcomes) && emailIssue(outcomes.at(-1)?.reason,task.gmailAccount));
    if(issue && (task.status?.startsWith('paused_') || task.status==='failed'))return issue;
  }
  if(task.goalContract?.emailDelivery && task.errorCode==='GOAL_UNCONFIRMED')
    return 'Orbit couldn’t confirm the email. Check Gmail before retrying. Resume to check this request again.';
  if(task.researchProgress?.reason==='unsupported_criteria')return 'Orbit cannot verify one or more criteria. Review the search before trying again.';
  if(isActionTask(task) && Object.hasOwn(actionRecovery,task.errorCode))return actionRecovery[task.errorCode];
  if(Object.hasOwn(recovery,task.errorCode))return recovery[task.errorCode];
  if(task.status==='paused_user')return 'Resume when you’re ready to continue.';
  if(task.status==='paused_attention')return 'Check your browser tab for a prompt, then resume.';
  if(task.status==='queued')return 'Waiting its turn. Orbit starts it on its own.';
  if(task.status==='failed')return 'Something went wrong and this task ended. Everything it found is saved. Start a new task to try again.';
  if(task.status!=='running')return '';
  const looking=lookingText(task);
  if(looking)return looking;
  if(task.stage!=='linkedin_search' && task.reviewedPeople?.length)return 'Choosing the next person.';
  return ({authorization:'Checking access to your browser.',relay:'Opening a connection to Chrome.',
    openclaw:'Preparing the search.',linkedin_search:'Searching LinkedIn for people matching your goal.',
    profile_read:'Checking the current profile against your criteria.',results:'Checking the results.'})[task.stage] || '';
}
