import test from 'node:test';
import assert from 'node:assert/strict';
import {suggestedTaskAction,invitationStatus,invitationControlState,invitationNoteRequired} from '../app/task-action.js';

test('LinkedIn invitation language is preserved even when the prompt rejects email',()=>{
  assert.equal(suggestedTaskAction('Get on LinkedIn and send a personalized connection invite, not writing cold emails.'),'linkedin_connection_invite');
  assert.equal(suggestedTaskAction('Find analysts and draft cold emails'),'email_outreach');
  assert.equal(suggestedTaskAction('Find analysts without outreach'),'people_research');
  assert.equal(suggestedTaskAction('Find people on LinkedIn, do not send invitations'),'people_research');
  assert.equal(suggestedTaskAction('Send LinkedIn connection invitations and cold emails'),'unsupported');
  assert.equal(suggestedTaskAction('Send LinkedIn direct messages'),'unsupported');
  assert.equal(suggestedTaskAction('在领英找一位分析师并发送邀请'),'linkedin_connection_invite');
});
test('invitation hints match Desktop source intent, audience references and unsupported mixed actions',()=>{
  for(const goal of [
    'Go to LinkedIn and click Connect for this person.',
    'Click on the Connect button on LinkedIn.',
    'help me get on linkedin, and sent 1 linkedin connection. Find an Analyst in VC.',
    'Find an analyst and send a personalized connection invite.',
    'Find potential customers and send LinkedIn invitations. Do not write cold emails.',
    'Find potential customers and send LinkedIn invitations. Do not send emails.',
    '请去 LinkedIn 找潜在客户，给他们发 LinkedIn connection invites，不要发邮件。'
  ])assert.equal(suggestedTaskAction(goal),'linkedin_connection_invite',goal);
  for(const goal of [
    'Find people who are not my LinkedIn connections and send them cold emails.',
    'Find founders in my LinkedIn connections and draft a personalized email.',
    'Send personalized emails to my LinkedIn connections.'
  ])assert.equal(suggestedTaskAction(goal),'email_outreach',goal);
  for(const goal of [
    'Find prospects on LinkedIn and send personalized messages.',
    'Send LinkedIn invitations and then send direct messages.',
    'Leave comments on LinkedIn posts.',
    'Find a job and submit my application.',
    'Visit a company website and click its contact button.',
    'Send a LinkedIn connection invite then click the job application button.',
    'Send LinkedIn invitations and fill in their contact forms.',
    'Click Connect on LinkedIn and then follow their company.',
    '给他发送 LinkedIn 连接邀请，然后点击申请职位。'
  ])assert.equal(suggestedTaskAction(goal),'unsupported',goal);
});
test('search completion is never presented as invitation completion',()=>{
  assert.equal(invitationStatus({status:'paused_user',stage:'results'}),'Choose an invitation recipient');
  assert.equal(invitationStatus({status:'completed'}),'Review invitation results');
  assert.equal(invitationStatus({invitation:{status:'uncertain'}}),'Check invitation receipt');
  assert.equal(invitationStatus({invitation:{status:'confirmed'}}),'Invitation confirmed');
});
test('inactive undispatched invitations can be prepared again but attempted or stopped tasks cannot send',()=>{
  const ready={actionId:'first',status:'ready',sourceProfileUrl:'https://www.linkedin.com/in/sender',dispatchAttempted:false};
  for(const status of ['queued_prepare','preparing','queued_send','blocked'])
    for(const taskStatus of ['paused_user','failed'])assert.equal(invitationControlState({status:taskStatus},{...ready,status}),'prepare');
  assert.equal(invitationControlState({status:'paused_user'},ready),'review');
  assert.equal(invitationControlState({status:'paused_user'},{...ready,sourceProfileUrl:null}),'prepare');
  assert.equal(invitationControlState({status:'paused_user'},{...ready,dispatchAttempted:true}),'receipt');
  assert.equal(invitationControlState({status:'stopped'},{...ready,status:'uncertain',dispatchAttempted:true}),'receipt');
  assert.equal(invitationControlState({status:'stopped'},ready),'stopped');
  assert.equal(invitationControlState({status:'paused_user',invitationReadbackOnly:true},ready),'stopped');
  assert.equal(invitationControlState({status:'running',invitationReadbackOnly:true},ready),'busy');
  assert.equal(invitationControlState({status:'paused_user',invitation:{...ready,status:'uncertain',dispatchAttempted:true}},undefined),'busy');
});
test('requested personalized notes cannot disappear while explicit no-note connections remain available',()=>{
  for(const goal of [
    'Send a personalized LinkedIn invitation.',
    'Send a personalised LinkedIn invitation.',
    'Send a LinkedIn connection with a note.',
    'Add a short note to the LinkedIn invitation.',
    'Do not send a LinkedIn invitation without a note.',
    '发送个性化领英邀请。'
  ])assert.equal(invitationNoteRequired(goal),true,goal);
  for(const goal of [
    'Send a LinkedIn connection without a note.',
    'Send a personalized LinkedIn connection without a note.',
    'Send a LinkedIn invitation. Do not add a note.',
    'Send a no-note LinkedIn connection.',
    '发送领英邀请，不添加备注。',
    'Find a VC analyst and send a LinkedIn connection. Note: use the current role.',
    'Not personalized.'
  ])assert.equal(invitationNoteRequired(goal),false,goal);
});
