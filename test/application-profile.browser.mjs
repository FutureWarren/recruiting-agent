import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { resolve, extname, sep } from 'node:path'
import { chromium } from 'playwright'
const root=resolve('dist');let browser,server,origin
before(async()=>{
  server=createServer(async(req,res)=>{try { let p=resolve(root,'.'+new URL(req.url,'http://localhost').pathname); if(p!==root&&!p.startsWith(root+sep))return res.writeHead(403).end(); if((await stat(p)).isDirectory())p=resolve(p,'index.html');const bytes=await readFile(p);res.writeHead(200,{'content-type':{'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'}[extname(p)]||'application/octet-stream'}).end(bytes)}catch{res.writeHead(404).end()}})
  await new Promise(r=>server.listen(0,'127.0.0.1',r));origin=`http://127.0.0.1:${server.address().port}`
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,headless:true})
})
after(async()=>{await browser?.close();if(server)await new Promise(r=>server.close(r))})
test('production page is linked, supports explicit transfer and sends no personal data over the network',async t=>{
  const ctx=await browser.newContext({acceptDownloads:true});t.after(()=>ctx.close());await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());const page=await ctx.newPage(),outside=[],nonGet=[],errors=[]
  page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>{if(!request.url().startsWith(origin+'/'))outside.push(request.url());if(request.method()!=='GET')nonGet.push(request.url())})
  await page.goto(origin+'/');assert.ok(await page.locator('a[href="/apply/profile/"]').count()>0)
  outside.length=0;nonGet.length=0;errors.length=0;await page.goto(origin+'/apply/profile/');assert.equal(await page.locator('#orbit-application-profile-transfer').inputValue(),'')
  await page.locator('#profile-firstName').fill('Ada');await page.locator('#profile-gpa').fill('3.8');await page.locator('#profile-needsSponsorship').selectOption('no')
  await page.locator('#add-language').click();await page.locator('.language-name').fill('English');await page.locator('.skill-reading').selectOption('advanced')
  assert.equal(await page.locator('#orbit-application-profile-transfer').inputValue(),'')
  await page.locator('#use-in-orbit').click()
  assert.ok((await page.locator('#status').innerText()).includes('0.9.1 or newer')); assert.ok((await page.locator('#status').innerText()).includes('test build'))
  const expected={format:'orbit-application-profile',version:1,profile:{firstName:'Ada',gpa:'3.8',needsSponsorship:'no'},languages:[{language:'English',fluent:false,comprehension:'',reading:'advanced',speaking:'',writing:''}]}
  assert.deepEqual(JSON.parse(await page.locator('#orbit-application-profile-transfer').inputValue()),expected)
  await page.locator('#profile-city').fill('Boston');assert.equal(await page.locator('#orbit-application-profile-transfer').inputValue(),'')
  const downloading=page.waitForEvent('download');await page.locator('button[type=submit]').click();const file=JSON.parse(await readFile(await (await downloading).path(),'utf8'));assert.equal(file.profile.city,'Boston')
  await page.locator('#profile-gpa').fill('5.0');await page.locator('#profile-gpaScale').fill('4.0');await page.locator('#use-in-orbit').click();assert.equal(await page.locator('#orbit-application-profile-transfer').inputValue(),'');assert.match(await page.locator('#status').innerText(),/higher than its scale/)
  assert.deepEqual(outside,[]);assert.deepEqual(nonGet,[]);assert.deepEqual(errors,[])
})
test('saved draft is local, and another tab cannot overwrite it silently',async t=>{
  const ctx=await browser.newContext();t.after(()=>ctx.close());const first=await ctx.newPage(),second=await ctx.newPage()
  await first.goto(origin+'/apply/profile/');await second.goto(origin+'/apply/profile/');await first.locator('#profile-firstName').fill('Ada');await first.locator('#save-draft').click();await second.locator('#profile-firstName').fill('Grace');await second.locator('#save-draft').click();assert.match(await second.locator('#status').innerText(),/changed in another tab/);await first.reload();assert.equal(await first.locator('#profile-firstName').inputValue(),'Ada')
})
test('mobile layout exposes the transfer action without horizontal overflow',async t=>{
  const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true});t.after(()=>ctx.close());const page=await ctx.newPage();await page.goto(origin+'/apply/profile/');assert.ok(await page.locator('#use-in-orbit').isVisible());assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
})

test('Auto Apply opens from the production site and preserves the job when Chrome is unavailable', async t => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  t.after(() => ctx.close())
  const page = await ctx.newPage()
  await page.goto(origin + '/')
  assert.ok(await page.locator('a[href="/apply/"]').count())
  const job = 'https://jobs.lever.co/sample/00000000-0000-4000-8000-000000000001'
  await page.goto(origin + '/apply/?job=' + encodeURIComponent(job))
  assert.equal(await page.locator('#brief').inputValue(), job)
  await page.locator('#orbit-start').click()
  assert.match(await page.locator('#apply-status').innerText(), /desktop Chrome/)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
})

test('Store outreach carries the approved employer and role into the actual handoff request', async t => {
  const ctx = await browser.newContext()
  t.after(() => ctx.close())
  const page = await ctx.newPage()
  const bodies = []
  await ctx.route('https://backend-production-2b40.up.railway.app/**', route => {
    if (route.request().method() === 'POST') bodies.push([new URL(route.request().url()).pathname,route.request().postDataJSON()])
    return route.fulfill({json:{continueUrl:origin+'/continue/',emailStatus:'accepted'}})
  })
  await page.goto(origin + '/start/?source=auto_apply#company=Example+Capital&role=Summer+Analyst')
  assert.match(await page.locator('#networking-prep-goal').innerText(), /Example Capital.*Summer Analyst/)
  assert.ok(!bodies.some(([path,body])=>path.endsWith('/start') || JSON.stringify(body).includes('Example Capital')))
  await page.locator('#email').fill('fixture@example.com')
  await page.locator('#submit').click()
  await page.locator('#success:visible').waitFor()
  const handoff=bodies.find(([path])=>path==='/api/handoff/start')
  assert.match(handoff[1].goal,/Example Capital.*Summer Analyst/)
  assert.match(handoff[1].detail,/draft for my review/)
})
