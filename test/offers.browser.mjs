// The first month after the free credits, upgrading, leaving with an offer, and
// invitations. Isolated API fixture; no payment page is ever reached.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import nodeTest from 'node:test';
import { chromium } from 'playwright';

process.env.SITE_TEST_ROOT='dist-web';
const { serve }=await import('./static-server.mjs');
const test=(name,run)=>nodeTest(name,{timeout:45000},run);
const shots=process.env.ORBIT_SCREENSHOT_DIR,CODE='abcdefghijklmnopqrstuvwx';
const auth={accountsEnabled:true,billingEnabled:true,stripeCheckoutEnabled:true,paidUpgradesEnabled:true,
  creditSystem:{version:2,unified:{person:10,opened:5,application:10,freeOnce:200,hirevueMembers:true,hirevueTrial:5}},
  plans:[{id:'free',priceUsd:0,credits:200},{id:'pro',priceUsd:39,credits:6000},{id:'basic',priceUsd:19,credits:2000},{id:'jobpass',priceUsd:99,credits:20000},{id:'power',priceUsd:149,credits:30000}]};
const USED={plan:'free',starterIntroEligible:true,welcomeOffer:{priceUsd:9.99},credits:{included:200,used:195,remaining:5,reserved:0}};
const MEMBER={plan:'basic',hasBilling:true,billingProvider:'stripe',subscriptionStatus:'active',starterIntroEligible:false,welcomeOffer:null,credits:{included:2000,used:140,remaining:1860,reserved:0}};
const SHARE={enabled:true,inviterCredits:150,friendCredits:100,rewarded:2,earnedCredits:300,maxInvites:5,inviteUrl:null};

async function start(t,{account,hash='',query='',api={},signedIn=true,viewport={width:1280,height:900},motion='reduce',jobs}={}){
  const server=await serve(),browser=await chromium.launch();
  t.after(async()=>{await browser.close();await server.close();});
  const context=await browser.newContext({viewport,permissions:['clipboard-read','clipboard-write'],reducedMotion:motion});
  context.setDefaultTimeout(6000);
  const token='fixture.'+Buffer.from(JSON.stringify({sub:'member'})).toString('base64url')+'.test';
  if(signedIn)await context.addInitScript(token=>{
    if(!location.protocol.startsWith('http') || !document.documentURI.includes('/app/'))return;
    sessionStorage.setItem('orbit.web.session.v1',token);
    for(const page of ['home','outreach','apply','task','contacts'])localStorage.setItem('orbit.web.feature-guide.v2.member.'+page,'1');
    localStorage.setItem('orbit.web.first-run.member.unified-onboarding',JSON.stringify({choice:'outreach'}));
    localStorage.setItem('orbit.web.first-run.member.outreach.deferred','1');
  },token);
  const errors=[],calls=[],visits=[],db={account};
  await context.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname,method=req.method(),reply=(json,status=200)=>route.fulfill({json,status});
    if(url.origin!==server.base){if(req.isNavigationRequest())visits.push(url.href);return route.abort();}
    if(!path.startsWith('/api/'))return route.continue();
    const body=method==='GET'?null:req.postDataJSON?.() ?? null;
    if(method!=='GET')calls.push([path,body]);
    const own=api[method+' '+path] ?? api[path];
    if(own)return reply(...[].concat(typeof own==='function'?own(body,db):own));
    if(path==='/api/workspace/config')return reply({enabled:true,plannerEnabled:true,desktopOutreachEnabled:true,nextStepEnabled:false,invitations:true});
    if(path==='/api/auth/config')return reply(auth);
    if(path==='/api/me')return reply({account:{email:'sam@example.test',onboardingCompleted:true,...db.account}});
    if(path==='/api/workspace/profile')return reply({profile:{name:'Sam Example',savedGoals:[]},firstRunEligible:false,firstRunEligibleByProduct:{outreach:false,'auto-apply':false}});
    if(path==='/api/workspace/application-credits')return reply({enabled:true,networking:120,applications:20});
    if(path==='/api/workspace/tasks')return reply({tasks:[]});
    return reply({},404);
  });
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(server.base+'/app/'+query+hash);
  const shot=async(name,wait=400)=>{if(shots){await mkdir(shots,{recursive:true});await page.waitForTimeout(wait);await page.screenshot({path:join(shots,name+'.png')});}};
  return {page,calls,visits,errors,db,shot,button:name=>page.getByRole('button',{name,exact:true}),fits:()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)};
}
const until=async check=>{for(let i=0;i<60 && !check();i++)await new Promise(done=>setTimeout(done,50));assert.ok(check());};

test('Used-up free credits open the lower first month once, and it stays next to the balance',async t=>{
  const {page,calls,visits,errors,shot,button,fits}=await start(t,{account:USED,hash:'#outreach',motion:'no-preference',api:{'POST /api/billing/checkout':{url:'https://checkout.stripe.com/c/pay/fixture'}}});
  const offer=page.getByRole('dialog',{name:'You unlocked a great deal.'});
  await offer.waitFor();
  await shot('offer-1-start',150);if(shots)for(let i=0;i<9;i++)await shot('offer-2-'+i,170);
  await offer.getByText('200 people',{exact:true}).waitFor();
  await shot('offer-3-done',1900);
  assert.match(await offer.innerText(),/10 times as many[\s\S]*\$9\.99[\s\S]*Then \$19 a month until you cancel/);
  // Nothing hides the button: it works from the first moment.
  assert.ok(await button('Get 2,000 credits for $9.99').isEnabled());
  assert.deepEqual(await offer.locator('.offer-price s').allTextContents(),['$19']);
  assert.ok(!(await offer.innerText()).includes('half the usual first month'));
  await offer.getByRole('button',{name:'Close'}).click();await offer.waitFor({state:'detached'});
  // Not again by itself, but one click away.
  await page.evaluate(()=>{location.hash='history';});await page.evaluate(()=>window.dispatchEvent(new Event('orbit:balance-changed')));await page.waitForTimeout(600);
  assert.equal(await offer.count(),0);
  await page.getByRole('link',{name:/2,000 more for \$9\.99/}).click();await offer.waitFor();
  await page.keyboard.press('Escape');await offer.waitFor({state:'detached'});
  await page.getByRole('link',{name:/2,000 more for \$9\.99/}).click();
  await page.setViewportSize({width:390,height:844});assert.ok(await fits());await shot('offer-phone',2600);
  await button('Get 2,000 credits for $9.99').click();await until(()=>visits.length);
  assert.deepEqual([calls,visits],[[['/api/billing/checkout',{plan:'basic'}]],['https://checkout.stripe.com/c/pay/fixture']]);
  assert.deepEqual(errors,[]);
});

test('Without the offer nothing opens, and credits from a friend are used first',async t=>{
  const {page,db,errors}=await start(t,{account:{...USED,welcomeOffer:null,credits:{included:200,used:60,remaining:140,reserved:0}},hash:'#outreach'});
  await page.locator('[data-credits]').filter({hasText:'140 credits'}).waitFor({state:'attached'});await page.waitForTimeout(400);
  assert.equal(await page.locator('.orbit-offer').count(),0);assert.equal(await page.locator('.rail-offer').isVisible(),false);
  db.account={...USED,credits:{included:300,used:200,remaining:100,reserved:0}};
  await page.evaluate(()=>window.dispatchEvent(new Event('orbit:balance-changed')));
  await page.locator('.rail-offer').filter({hasText:'$9.99'}).waitFor();await page.waitForTimeout(300);
  assert.equal(await page.locator('.orbit-offer').count(),0);assert.deepEqual(errors,[]);
});

test('A second account with the same LinkedIn is told once where its free credits are',async t=>{
  const {page,shot}=await start(t,{account:{plan:'free',starterIntroEligible:true,welcomeOffer:null,freeCreditsElsewhere:true,credits:{included:0,used:0,remaining:0,reserved:0}},hash:'#outreach'});
  const note=page.getByRole('dialog',{name:'This LinkedIn already got its free credits.'});
  await note.waitFor();await shot('free-elsewhere');
  await note.getByRole('button',{name:'See plans'}).click();
  await page.waitForFunction(()=>location.hash==='#plans');
  assert.equal(await page.locator('dialog[open]').count(),0);
  await page.evaluate(()=>{location.hash='#billing';});
  await page.getByText('This LinkedIn already got its free credits with another Orbit account.').waitFor();
  await page.evaluate(()=>{location.hash='#outreach';});
  await page.reload();await page.locator('.rail-credits').waitFor();await page.waitForTimeout(400);
  assert.equal(await page.locator('dialog[open]').count(),0);
  assert.equal(await page.locator('.rail-offer').isVisible(),false);
});

test('Plans and Billing show the same first month as the offer',async t=>{
  const {page,errors,shot}=await start(t,{account:USED,hash:'#plans'});
  await page.getByText('$9.99 today, then $19 a month until you cancel.',{exact:false}).waitFor();
  assert.match(await page.locator('.plans-choices label').first().innerText(),/\$9\.99[\s\S]*first month, then \$19/);
  await page.getByText('or 200 applications, every month.').waitFor();
  assert.equal(await page.locator('.orbit-offer').count(),0);
  await page.evaluate(()=>{location.hash='billing';});
  await page.getByRole('button',{name:'Get 2,000 credits for $9.99'}).waitFor();await shot('billing-used-up',1500);
  assert.match(await page.locator('.credit-prices').innerText(),/10 credits per person[\s\S]*10 credits per role/);
  assert.deepEqual(errors,[]);
});

test('A member sees Upgrade first, and the orbit never covers the rules below it',async t=>{
  const {page,calls,visits,errors,shot,fits}=await start(t,{account:MEMBER,hash:'#billing',api:{'/api/billing/stay':{accepted:false,endsAt:null,offer:null},
    'POST /api/billing/checkout':{url:'https://billing.stripe.com/fixture-upgrade'}}});
  const upgrade=page.getByRole('link',{name:'Upgrade plan'}),manage=page.getByRole('button',{name:'Manage subscription'});
  await upgrade.waitFor();await page.getByText('Pro gives you 6,000 credits a month instead of 2,000.').waitFor();
  const [big,small]=[await upgrade.boundingBox(),await manage.boundingBox()];assert.ok(big.height*big.width>small.height*small.width*1.5);
  await shot('billing-member',1500);
  for(const width of [1280,1000]){
    await page.setViewportSize({width,height:760});
    const overlap=await page.evaluate(async()=>{
      const orbit=document.querySelector('.billing-page .plans-stage'),rules=document.querySelector('.credit-prices');let worst=-Infinity;
      for(let y=0;y<=document.documentElement.scrollHeight;y+=60){scrollTo(0,y);await new Promise(requestAnimationFrame);worst=Math.max(worst,orbit.getBoundingClientRect().bottom-rules.getBoundingClientRect().top);}
      return worst;});
    assert.ok(overlap<=0,'orbit over rules by '+overlap+' at '+width);
  }
  await page.setViewportSize({width:1280,height:900});await page.evaluate(()=>scrollTo(0,9999));await shot('billing-member-scrolled',700);await page.evaluate(()=>scrollTo(0,0));
  assert.ok(await fits());
  await upgrade.click();
  await page.getByRole('button',{name:'Upgrade to Pro'}).waitFor();await shot('plans-upgrade',1500);
  await page.locator('.plans-choices label').filter({hasText:'Season Pass'}).click();
  assert.ok(await page.getByRole('button',{name:'Recruiting Season Pass'}).isDisabled());
  await page.locator('.plans-choices label').first().click();assert.ok(await page.getByRole('button',{name:'You have Starter'}).isDisabled());
  await page.locator('.plans-choices label').nth(1).click();await page.getByRole('button',{name:'Upgrade to Pro'}).click();await until(()=>visits.length);
  assert.deepEqual(calls,[['/api/billing/checkout',{plan:'pro'}]]);assert.deepEqual(errors,[]);
});

const offerFor=(plan,priceUsd,listUsd,more={})=>({accepted:false,endsAt:null,offer:{plan,priceUsd,listUsd,renewals:3,months:1,...more}});
test('Leaving starts with one offer for every plan, which changes nothing until it is taken',async t=>{
  for(const [plan,name,standing,heading,text] of [
    ['basic','Starter',offerFor('basic',4.99,19),'Keep Starter for $4.99 a month.','Your next 3 months cost $4.99 each instead of $19.'],
    ['pro','Pro',offerFor('pro',19.5,39),'Keep Pro for $19.50 a month.','Your next 3 months cost $19.50 each instead of $39.'],
    ['power','Power',offerFor('power',74.5,149),'Keep Power for $74.50 a month.','Your next 3 months cost $74.50 each instead of $149.'],
    ['jobpass','Recruiting Season Pass',offerFor('jobpass',49.5,99,{renewals:1,months:3}),'Keep Recruiting Season Pass for $49.50.','Your next renewal costs half: $49.50 instead of $99 for three months.']]){
    const {page,calls,errors,shot,button}=await start(t,{account:{...MEMBER,plan},hash:'#billing',api:{'GET /api/billing/stay':standing,'POST /api/billing/stay':{accepted:true,endsAt:null,offer:null}}});
    await button('Manage subscription').click();await button('Cancel plan').click();
    await page.getByRole('heading',{name:heading}).waitFor();await page.getByText(text,{exact:false}).waitFor();
    if(plan==='basic')await shot('leave-offer');
    assert.deepEqual(calls,[]);
    await button('Keep '+name+' for '+heading.match(/\$[\d.]*\d/)[0]).click();
    await page.getByRole('heading',{name:'You’re all set.'}).waitFor();
    if(plan==='basic')await shot('leave-stayed');
    assert.deepEqual(calls,[['/api/billing/stay',{}]]);assert.deepEqual(errors,[]);
  }
});
test('Cancelling still works: after the offer, without an offer, and when the offer cannot be read',async t=>{
  for(const [stay,offered] of [[offerFor('basic',4.99,19),true],[{accepted:true,endsAt:null,offer:null},false],[[{error:'Down'},503],false]]){
    const {page,calls,visits,button}=await start(t,{account:MEMBER,hash:'#billing',api:{'GET /api/billing/stay':stay,'POST /api/billing/portal':{url:'https://billing.stripe.com/p/session/fixture'}}});
    await button('Manage subscription').click();await button('Cancel plan').click();
    if(offered)await button('Cancel anyway').click();
    await until(()=>visits.length);
    assert.deepEqual(calls,[['/api/billing/portal',{intent:'cancel'}]]);
    await page.close();
  }
});
test('Billing says when a cancelled plan ends',async t=>{
  const {page}=await start(t,{account:MEMBER,hash:'#billing',api:{'/api/billing/stay':{accepted:false,endsAt:'2027-01-09T12:00:00Z',offer:null}}});
  await page.getByText('Starter ends on January 9, 2027.').waitFor();
});

test('Invite: a name, a link to copy, and one place on the ring for each friend',async t=>{
  let made=false;const url='https://app.orbit-reaches.com/invite/'+CODE;
  const {page,calls,errors,shot,button,fits}=await start(t,{account:MEMBER,hash:'#invite',api:{'/api/referrals':()=>({...SHARE,inviteUrl:made?url:null}),'POST /api/referrals/link':()=>{made=true;return {code:CODE,displayName:'Sam',inviteUrl:url};}}});
  await page.getByRole('heading',{name:'Bring a friend into orbit.'}).waitFor();
  await page.getByText('They start with 300 credits instead of 200. You get 150 as soon as they join.').waitFor();
  assert.equal(await page.locator('.invite-ring i[data-joined]').count(),2);assert.equal(await page.locator('.invite-ring i').count(),5);
  await page.getByLabel('Your name, as friends see it').fill('Sam');await button('Get my link').click();
  await button('Copy link').click();await button('Copied').waitFor();
  assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),url);
  assert.deepEqual(calls,[['/api/referrals/link',{displayName:'Sam',consentPublicName:true}]]);
  await shot('invite');await page.setViewportSize({width:390,height:844});assert.ok(await fits());await shot('invite-phone');
  assert.deepEqual(errors,[]);
});
test('An invited friend sees who invited them before signing in, and the credits arrive once after',async t=>{
  const {page,errors,shot}=await start(t,{signedIn:false,query:'?invite='+CODE,account:{...USED,welcomeOffer:null,credits:{included:200,used:0,remaining:200,reserved:0}},
    api:{['/api/referrals/invite/'+CODE]:{invite:{inviter:'Maya Chen',credits:100}},'POST /api/referrals/claim':(body,db)=>{db.claims=(db.claims || 0)+1;db.account.credits={included:300,used:0,remaining:300,reserved:0};return {referral:{inviter:'Maya Chen',status:'awarded'},credits:100};}}});
  await page.getByText('Maya Chen invited you.').waitFor();await page.getByText('start with 300 credits',{exact:false}).waitFor();await shot('invited-sign-in');
  assert.equal(new URL(page.url()).search,'');
  const token='fixture.'+Buffer.from(JSON.stringify({sub:'member'})).toString('base64url')+'.test',claims=[];
  page.on('request',request=>{if(request.url().endsWith('/api/referrals/claim'))claims.push(1);});
  await page.evaluate(token=>{sessionStorage.setItem('orbit.web.session.v1',token);localStorage.setItem('orbit.web.first-run.member.unified-onboarding',JSON.stringify({choice:'outreach'}));localStorage.setItem('orbit.web.first-run.member.outreach.deferred','1');},token);
  await page.reload();
  await page.getByText('Maya Chen invited you: 100 extra credits are in your balance.').waitFor();
  await page.locator('[data-credits]').filter({hasText:'300 credits'}).waitFor({state:'attached'});
  await page.reload();await page.locator('[data-credits]').waitFor({state:'attached'});await page.waitForTimeout(400);
  assert.equal(claims.length,1);assert.deepEqual(errors,[]);
});
