import test from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
process.env.SITE_TEST_ROOT='dist-web'
const {serve}=await import('./static-server.mjs')

test('the built Outreach view submits a draft-only goal, preserves verified progress and exposes lifecycle controls',async t=>{
  const server=await serve()
  t.after(()=>server.close())
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  page.setDefaultTimeout(6000)
  const id='d92b54ad-b96d-4384-8732-6c675ae997fa',writes=[]
  const goal='Find 25 analysts and save personalized Gmail drafts. Do not send.'
  const receipt={status:'draft_saved',draftId:'draft-1',messageId:'message-1',threadId:'thread-1'}
  const task={id,kind:'web_goal',goal,goalContract:{emailDelivery:{mode:'draft',targetCount:25}},status:'running',
    people:[],agentState:{emailOutcomes:[receipt,receipt,{status:'uncertain'}]}}
  await page.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url())
    if(url.origin!==server.base)return route.abort()
    if(url.pathname==='/fixture')return route.fulfill({contentType:'text/html',body:'<main></main>'})
    if(!url.pathname.startsWith('/api/'))return route.continue()
    const op=url.pathname.split('/').at(-1)
    if(req.method()==='POST'){
      writes.push([op,req.postDataJSON()])
      task.status=({'goal-tasks':'running',pause:'paused_user',resume:'running',stop:'stopped'})[op]
    }
    return route.fulfill({json:op==='tasks'?{tasks:[]}:op==='outreach'?{drafts:[]}:{task}})
  })
  await page.goto(server.base+'/fixture')
  await page.evaluate(async()=>{
    const {outreachPage}=await import('/app/tasks.js')
    document.body.replaceChildren(await outreachPage({signal:new AbortController().signal,owner:'fixture',
      config:{goalEmailEnabled:true,plannerEnabled:true},profile:{name:'Fixture',goal:'Research'}}))
  })
  await page.locator('#outreach-goal').fill(goal)
  await page.getByLabel(/Use Action Mode/).check()
  const count=page.getByRole('spinbutton')
  assert.equal(await count.inputValue(),'')
  await count.fill('25')
  await page.getByRole('button',{name:'Run Action Mode'}).click()
  await page.waitForURL('**#task/*')
  assert.equal(writes[0][1].goal,goal)
  assert.deepEqual(writes[0][1].emailDelivery,{mode:'draft',targetCount:25})
  await page.evaluate(async id=>{
    const {taskView}=await import('/app/tasks.js')
    document.body.replaceChildren(await taskView({signal:new AbortController().signal,config:{}},id))
  },id)
  const click=name=>page.getByRole('button',{name,exact:true}).click()
  await click('Pause')
  await click('Resume')
  await page.getByRole('region',{name:'Action Mode progress'}).getByText('1 / 25 Gmail drafts confirmed',{exact:true}).waitFor()
  await click('Stop')
  await click('End task')
  await page.getByRole('heading',{name:'Stopped'}).waitFor()
  assert.deepEqual(writes.map(row=>row[0]),['goal-tasks','pause','resume','stop'])
})
