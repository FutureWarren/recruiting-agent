import {test} from 'node:test'
import assert from 'node:assert/strict'
import {actionRoute,isActionTask,outcomeCounts,uniqueOutcomes} from '../app/action-outcomes.js'
import {buildGoalEmailRequest,verifyReviewedTask} from '../app/goal-email-preview.js'
import {outOfCredits,progressText,runResult,statusDetail,statusText} from '../app/task-status.js'

import {applicationOutcome} from '../app/credit-prices.js'

const at=slug=>'https://www.linkedin.com/in/'+slug+'/'
const done=(id,kind,slug,more={})=>({id,kind,result:'done',targetUrl:at(slug),...more})
const task=(more={})=>({kind:'web_goal',status:'running',goalContract:{permission:'send_authorized'},agentState:{},...more})

test('one person counts once per kind of contact, and only what worked counts',()=>{
  const outcomes=[done('1','linkedin_message','sam'),done('2','linkedin_message','Sam',{targetUrl:'https://linkedin.com/in/Sam/details/'}),
    done('3','linkedin_invitation','sam'),done('4','linkedin_message','kai',{result:'failed'}),done('5','linkedin_message','lou',{result:'unknown'}),
    done('6','linkedin_comment','sam'),done('7','linkedin_comment','sam'),done('8','research','sam'),done('9','research','sam')]
  assert.deepEqual(uniqueOutcomes(outcomes).map(item=>item.id),['1','3','6','7','8','9'])
  const running=task({agentState:{outcomes}})
  assert.deepEqual(outcomeCounts(running).map(item=>item.text),['1 person researched','1 message sent','2 comments posted','1 invitation sent'])
  assert.equal(progressText(running),'1 person researched · 1 message sent · 2 comments posted · 1 invitation sent')
  // The task list sends the same numbers instead of every result.
  const row=task({agentState:{result:null,outcomeCounts:{research:1,linkedin_message:1,linkedin_comment:2,linkedin_invitation:1}}})
  assert.deepEqual(outcomeCounts(row),outcomeCounts(running))
  for(const agentState of [null,undefined,{},{outcomes:[]},{outcomeCounts:null},{outcomes:'none'}])assert.equal(progressText(task({agentState})),'Action mode')
})

test('an application costs credits only once it is filled in',()=>{
  const ends=(status,reason='')=>applicationOutcome({status,reason})
  for(const status of ['queued','applying','advancing'])assert.equal(ends(status),'open')
  assert.equal(ends('review','Filled in. Check it, then submit it yourself.'),'filled')
  assert.equal(ends('attention','Start date month · Do you have a notice period?'),'filled')
  assert.equal(ends('attention','This site asks you to sign in or create an account. Do that in the application’s tab, then choose Resume.'),'open')
  // As Orbit for Chrome 0.11.13 says it, with what goes on by itself.
  for(const reason of ['This site asks you to sign in or create an account. Do that on the application page. Orbit continues on its own once you’re in.','This site needs an account first. Orbit filled in your name and contact details.',
    'Your saved Workday login did not sign in on this site.','Orbit filled this Workday site’s form with your saved email and password.','Workday sent a verification email. Open it, confirm your account, then sign in on the application page.',
    'This site asks you to prove you’re human. Do that on the application page.'])assert.equal(ends('attention',reason),'open',reason)
  for(const reason of ['','scope_changed','unreadable','Site access is missing.','The employer page did not finish loading.','The tab left this posting. Check the application or sign in.',
    'Orbit could not read this page. Open it to check, then choose Resume.','Orbit could not read this page. Check it, then choose Continue.','The tab left this posting, often to sign in. Finish that step there.','TypeError: x is undefined','No tab with id: 12.'])assert.equal(ends('attention',reason),'failed',reason)
  assert.equal(ends('stopped','The tab you handed to Autopilot was closed.'),'failed')
  assert.equal(ends('review','This application opened at Review with an existing draft.'),'failed')
  assert.equal(ends('submitted','You submitted this application.'),'failed')
  assert.equal(ends('submitted','You submitted it. The employer confirmed receipt.'),'filled')
})

test('email tasks and people searches are no Action tasks',()=>{
  assert.ok(isActionTask(task()))
  assert.ok(!isActionTask(task({goalContract:{emailDelivery:{mode:'draft',targetCount:2}}})))
  assert.ok(!isActionTask({kind:'web_people_search'}))
  assert.ok(!isActionTask(null))
})

test('an Action task ends in the desktop’s words',()=>{
  const result={disposition:'completed'}
  assert.equal(statusText(task({status:'completed',agentState:{result}})),'Target reached')
  assert.equal(runResult(task({status:'completed',agentState:{result}})).reached,true)
  assert.equal(statusText(task({status:'completed'})),'Task ended')
  assert.equal(runResult(task({status:'completed'})),null)
  const partial=task({status:'stopped',errorCode:'GOAL_PARTIAL'})
  assert.deepEqual([statusText(partial),statusDetail(partial)],['Partial results','Here’s what Orbit produced.'])
  assert.equal(statusText(task({status:'stopped'})),'Stopped')
  assert.equal(statusText(task({status:'paused_user',pendingBrowserAction:{status:'pending'}})),'Waiting for you')
  const unpaid=task({status:'paused_attention',errorCode:'CREDITS_REQUIRED'})
  assert.ok(outOfCredits(unpaid))
  assert.match(statusDetail(unpaid),/^You’re out of Orbit credits\. Everything done so far is saved\./)
  assert.match(statusDetail(task({status:'paused_attention',errorCode:'GOAL_BUDGET_REACHED'})),/^Orbit made no progress for a long while/)
})

test('a saved reading belongs to its exact goal and holds nothing unknown',()=>{
  const read={mode:'action',goal:'Message Sam',deliverable:'send',permission:'send_authorized'}
  assert.deepEqual(actionRoute(read,'Message Sam'),read)
  for(const [value,goal] of [[read,'Message Kai'],[{...read,mode:'email'},read.goal],[{...read,permission:'everything'},read.goal],
    [{...read,permission:'toString'},read.goal],[{...read,deliverable:undefined},read.goal],[null,read.goal]])assert.equal(actionRoute(value,goal),null)
})

test('a start carries the reviewed result and accepts only the reviewed permission',()=>{
  const opts={goal:'Message Sam',mode:'action',newId:()=>'new-id',desktop:true,name:'Sam',deliverable:'send'}
  const body=buildGoalEmailRequest(opts)
  assert.deepEqual(body,{goal:'Message Sam',requestId:'new-id',deliverable:'send',name:'Sam'})
  const prior={...body,requestId:'earlier'}
  assert.equal(buildGoalEmailRequest({...opts,prior}).requestId,'earlier')
  assert.equal(buildGoalEmailRequest({...opts,prior,deliverable:'draft'}).requestId,'new-id')
  assert.throws(()=>buildGoalEmailRequest({...opts,deliverable:undefined}),/Review this goal again/)
  const created=permission=>({goal:body.goal,name:'Sam',goalContract:{deliverable:'send',permission}})
  assert.equal(verifyReviewedTask(created('send_authorized'),body,'send_authorized'),undefined)
  assert.throws(()=>verifyReviewedTask(created('draft_only'),body,'send_authorized'),/could not confirm the reviewed task/)
  assert.throws(()=>verifyReviewedTask({...created('send_authorized'),goal:'Message Kai'},body,'send_authorized'),/could not confirm/)
})
