import {test} from 'node:test'
import assert from 'node:assert/strict'
import {buildGoalEmailRequest,confirmedGoalEmailCount} from '../app/goal-email-preview.js'
const opts={goal:'Find founders and save Gmail drafts.',mode:'draft',count:3,newId:()=> 'new-id'}
test('preview carries the original goal and explicit count/draft selection, with no keyword pipeline',()=>{
  assert.deepEqual(buildGoalEmailRequest(opts),{goal:opts.goal,requestId:'new-id',emailDelivery:{mode:'draft',targetCount:3}})
})
test('retry reuses a request ID only for unchanged goal and authority',()=>{
  const prior={...buildGoalEmailRequest(opts),requestId:'previous'}
  assert.equal(buildGoalEmailRequest({...opts,prior}).requestId,'previous')
  assert.equal(buildGoalEmailRequest({...opts,prior,count:4}).requestId,'new-id')
  assert.equal(buildGoalEmailRequest({...opts,prior,mode:'action',deliverable:'research'}).requestId,'new-id')
})
test('send is gated independently of Gmail permissions; Action mode does not acquire email authority',()=>{
  assert.throws(()=>buildGoalEmailRequest({...opts,mode:'send'}),/not enabled/)
  const send={...opts,mode:'send',sendEnabled:true}
  assert.throws(()=>buildGoalEmailRequest(send),/Authorize/)
  const authorized=buildGoalEmailRequest({...send,sendConsent:true})
  assert.deepEqual(authorized.emailDelivery,{mode:'send',targetCount:3})
  assert.equal(authorized.sendConsent,true)
  assert.throws(()=>buildGoalEmailRequest({...send,prior:authorized}),/Authorize/)
  assert.equal(buildGoalEmailRequest({...opts,sendConsent:true}).sendConsent,undefined)
  assert.equal(buildGoalEmailRequest({...opts,count:25}).emailDelivery.targetCount,25)
  assert.throws(()=>buildGoalEmailRequest({...opts,count:26}),/1 and 25/)
  assert.throws(()=>buildGoalEmailRequest({...opts,mode:'send',sendEnabled:true,count:21}),/1 and 20/)
  assert.equal(buildGoalEmailRequest({...opts,mode:'action',deliverable:'research'}).emailDelivery,undefined)
})

test('public progress counts verified unique receipts of the requested type only',()=>{
  const valid={status:'draft_saved',draftId:'d',messageId:'m',threadId:'t'}
  assert.equal(confirmedGoalEmailCount([valid,valid,{...valid,draftId:"another"},{...valid,draftId:''},{status:'draft_saved'}],'draft'),1)
  assert.equal(confirmedGoalEmailCount([valid,{status:'sent',messageId:'s',threadId:'t'}],'send'),1)
})
test('a retry is bound to the ordered reference files, including legacy empty selections',()=>{
  const prior={...buildGoalEmailRequest(opts),requestId:'prior'}
  const retry=documentIds=>buildGoalEmailRequest({...opts,prior,documentIds}).requestId
  assert.equal(retry([]),'prior')
  assert.equal(retry(['a']),'new-id')
  prior.documentIds=['a','b']
  assert.equal(retry(['a','b']),'prior')
  assert.equal(retry(['b','a']),'new-id')
  assert.equal(retry([]),'new-id')
})

test('Desktop email selection is structured and binds name, attachment version and template to the receipt',()=>{
  const outreach={emailTemplate:{subject:'  Coffee?  ',body:'Hello  \r\nWorld  '},attachResume:true}
  const resumeVersion='a'.repeat(64)
  const desktop={...opts,desktop:true,count:200,name:'NYU',outreach,resumeVersion}
  const prior={...buildGoalEmailRequest(desktop),requestId:'prior'}
  assert.deepEqual(prior,{goal:opts.goal,name:'NYU',outreach:{emailTemplate:{subject:'Coffee?',body:'Hello\nWorld'},attachResume:true},
    resumeVersion,requestId:'prior',emailDelivery:{mode:'draft',targetCount:200}})
  assert.equal(buildGoalEmailRequest({...desktop,prior}).requestId,'prior')
  for(const change of [{count:199},{resumeVersion:'b'.repeat(64)},{name:'Columbia'},
    {outreach:{...outreach,emailTemplate:null}},{outreach:{...outreach,attachResume:false}}])
    assert.equal(buildGoalEmailRequest({...desktop,prior,...change}).requestId,'new-id')
  assert.throws(()=>buildGoalEmailRequest({...desktop,resumeVersion:''}),/résumé/)
  assert.throws(()=>buildGoalEmailRequest({...desktop,name:'a'.repeat(121)}),/120/)
  assert.throws(()=>buildGoalEmailRequest({...desktop,count:201}),/200/)
  assert.throws(()=>buildGoalEmailRequest({...desktop,mode:'send',sendEnabled:true}),/Authorize/)
  assert.equal(buildGoalEmailRequest({...desktop,mode:'send',sendEnabled:true,sendConsent:true}).emailDelivery.targetCount,200)
  assert.deepEqual(buildGoalEmailRequest({...desktop,mode:'action',deliverable:'research'}),{goal:opts.goal,name:'NYU',deliverable:'research',requestId:'new-id'})
  assert.throws(()=>buildGoalEmailRequest({...desktop,outreach:{emailTemplate:{subject:'bad\nsubject',body:''},attachResume:false}}),/subject/)
  assert.throws(()=>buildGoalEmailRequest({...desktop,outreach:{emailTemplate:{subject:'',body:'a'.repeat(2001)},attachResume:false}}),/2,000/)
})

test('a pasted address does not cut the short title of a goal off',async()=>{
  const {shortName}=await import('../app/task-review.js');
  assert.equal(shortName('Invite Noor Haddad (https://www.linkedin.com/in/noor-haddad-7a1) to connect with a short note.'),'Invite Noor Haddad to connect with a…');
  assert.equal(shortName('Message https://www.linkedin.com/in/noor-haddad-7a1/ and ask how the team hires.'),'Message Noor Haddad and ask how the…');
  assert.equal(shortName('Comment on this post: https://www.linkedin.com/feed/update/urn:li:activity:75/'),'Comment on this post');
  assert.equal(shortName('https://www.linkedin.com/feed/update/urn:li:activity:75/'),'Outreach');
  assert.equal(shortName('Write to www.linkedin.com/in/robinlee42 about the club'),'Write to robinlee42 about the club');
  assert.equal(shortName('给 https://www.linkedin.com/in/lin-wei-83b，请教入行经验'),'给 Lin Wei，请教入行经验');
  assert.equal(shortName('Find 5 NYU alumni at Evercore: write to them'),'5 NYU alumni at Evercore');
});
