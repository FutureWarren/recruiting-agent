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
  assert.equal(buildGoalEmailRequest({...opts,prior,mode:'research'}).requestId,'new-id')
})
test('send is gated independently of Gmail permissions; research does not acquire email authority',()=>{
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
  assert.equal(buildGoalEmailRequest({...opts,mode:'research'}).emailDelivery,undefined)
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
