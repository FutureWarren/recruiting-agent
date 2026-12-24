import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { lookupOutcome, preparationEmailMessage, withheldMessage } from '../app/email-lookup.js';

process.env.SITE_TEST_ROOT='dist-web';
const {serve}=await import('./static-server.mjs');
const taskId='498d1276-90e6-49dc-9849-7008ff0f3ae1',profileUrl='https://www.linkedin.com/in/test-only';

test('only a conclusive no-match response reports a missing work email',()=>{
  const noMatch=/no matching work email/i;
  assert.match(lookupOutcome({status:'not_found',email:null}).message,noMatch);
  for(const value of [null,{}, {status:'lookup_error',lookup:{source:'not_found'}}, {status:'verified',email:null},
    {status:'guessed',email:'unusable'}, {status:'unknown',email:'person@example.test'},
    {status:'verified',email:'person@example.test',lookup:{accepted:false}},
    {status:'not_found',email:null,lookup:{affiliationMismatch:true}}]){
    const result=lookupOutcome(value);assert.doesNotMatch(result.message,noMatch);assert.equal(result.email,undefined);
  }
  for(const status of ['verified','guessed'])assert.equal(lookupOutcome({status,email:'person@example.test'}).email,'person@example.test');
  assert.deepEqual(lookupOutcome({status:'not_found',failure:{kind:'claimed_email'}}),{withheld:true,message:withheldMessage});
  const receipts={provider_opt_out:/privacy request/,employer_mismatch:/current employer/,not_found:noMatch,provider_error:/did not authorize/,inconclusive:/inconclusive/};
  for(const [emailOutcome,message] of Object.entries(receipts)){
    assert.match(preparationEmailMessage({status:'failed',emailOutcome,failureKind:'auth'}),message);
  }
});

test('provider errors preserve a manually entered recipient and never trigger writing or an automatic repeat',async()=>{
  const server=await serve(),browser=await chromium.launch(),context=await browser.newContext(),page=await context.newPage();
  const calls=[];let reply={status:'lookup_error',email:null,failure:{provider:'apollo',kind:'auth',reason:'PRIVATE_DIAGNOSTIC'}},httpStatus=200;
  let preparation={status:'failed',reason:'Email discovery did not return a usable professional address.'},withheldProfiles=[],drafts=[];
  page.setDefaultTimeout(5000);
  await context.addInitScript(()=>sessionStorage.setItem('orbit.web.session.v1','fixture.'+btoa(JSON.stringify({sub:'owner'}))+'.test'));
  const person={name:'Example Contact',company:'Example Company',profileUrl,evidence:[{field:'current_employer',quote:'Example Company',sourceUrl:profileUrl}],
    qualification:{status:'matched',criteria:[{field:'current_employer',value:'Example Company',status:'met',evidenceIndex:0}]}};
  try{
    await context.route('**/*',route=>{
      const url=new URL(route.request().url()),path=url.pathname;
      if(url.origin!==server.base)throw Error('Unexpected external request');
      if(!path.startsWith('/api/'))return route.continue();
      const respond=(json,status=200)=>route.fulfill({json,status});
      if(path==='/api/workspace/config')return respond({enabled:true,outreachPreparationEnabled:true});
      if(path==='/api/auth/config')return respond({accountsEnabled:true});
      if(path==='/api/me')return respond({account:{email:'fixture@example.test'}});
      if(path==='/api/workspace/profile')return respond({profile:{name:'Sample',savedGoals:[]}});
      if(path==='/api/workspace/outreach-preparation/pending')return respond({id:null});
      if(path==='/api/workspace/tasks' && route.request().method()==='GET')return respond({tasks:[{id:taskId,goal:'Sample goal',status:'completed'}]});
      if(path==='/api/workspace/tasks/'+taskId)return respond({task:{id:taskId,goal:'Sample goal',status:'completed',people:[person],
        withheldProfiles,outreachPreparation:preparation}});
      if(path.endsWith('/outreach'))return respond({drafts});
      if(path==='/api/tracker/gmail-agent/capability')return respond({available:false});
      if(path==='/api/tracker/gmail-agent/drafts/test-receipt' && route.request().method()==='GET')return respond({receipt:{draftId:'fixture-confirmed'}});
      if(path==='/api/apollo/find-email'){calls.push(path);return respond(reply,httpStatus);}
      calls.push(path);throw Error('Unexpected operation '+path);
    });
    await page.goto(server.base+'/app/#task/'+taskId);
    await page.getByText(/The saved lookup did not confirm/).waitFor();
    assert.equal(await page.getByRole('button',{name:'Retry preparation'}).count(),0);
    await page.getByText('Prepare outreach',{exact:true}).click();
    const recipient=page.getByLabel('Recipient email');await recipient.fill('manual@example.test');
    await page.getByRole('button',{name:'Find email and prepare draft'}).click();
    await page.getByText(/Apollo did not authorize the lookup/).waitFor();
    assert.equal(await page.getByText('PRIVATE_DIAGNOSTIC').count(),0);
    assert.equal(await recipient.inputValue(),'manual@example.test');
    await page.clock.install();await page.clock.runFor(15000);assert.deepEqual(calls,['/api/apollo/find-email']);
    const find=page.getByRole('button',{name:'Find professional email'});
    httpStatus=409;reply={error:'The provider request is pending confirmation. Enter the details manually or retry to check its receipt.'};
    await find.click();await page.getByText(/awaiting|waiting for confirmation of the earlier lookup/i).waitFor();
    assert.equal(await recipient.inputValue(),'manual@example.test');
    httpStatus=200;reply={status:'not_found',email:null};await find.click();await page.getByText(/The lookup found no matching work email/).waitFor();
    assert.equal(await recipient.inputValue(),'manual@example.test');
    reply={status:'guessed',email:'discovered@example.test'};await find.click();await page.getByText(/Provider result · guessed/).waitFor();
    assert.equal(await recipient.inputValue(),'discovered@example.test');assert.equal(calls.length,4);
    reply={status:'not_found',email:null,failure:{kind:'claimed_email'}};
    await find.click();
    const card=page.locator('.result-person');
    const capture=async name=>{
      if(!process.env.ORBIT_SCREENSHOT_DIR)return;
      await mkdir(process.env.ORBIT_SCREENSHOT_DIR,{recursive:true});
      await card.screenshot({path:join(process.env.ORBIT_SCREENSHOT_DIR,name+'.png')});
    };
    await card.getByText(withheldMessage,{exact:true}).waitFor();
    assert.equal(await card.getByRole('button',{name:'Find professional email'}).count(),0);
    assert.equal(await card.getByLabel('Recipient email').count(),0);
    assert.equal(await card.getByRole('button',{name:'Approve Gmail draft'}).count(),0);
    assert.equal(await card.getByRole('link',{name:/Open in Gmail/}).count(),0);
    await card.getByRole('button',{name:'Save to Contacts'}).waitFor();
    const stopAt=calls.length;
    withheldProfiles=[profileUrl];
    preparation={status:'failed',profileUrl,emailOutcome:'provider_opt_out',emailStatus:'not_found'};
    drafts=[{requestId:'test-receipt',profileUrl,recipient:'previous@example.test',subject:'Prior draft',body:'Previously saved',approvedMailbox:'member@example.test'}];
    await page.reload();
    await card.getByText(withheldMessage,{exact:true}).waitFor();
    await card.getByText('View previously saved outreach').click();
    await card.getByText('Gmail confirmed your draft in member@example.test.').waitFor();
    await capture('withheld-saved-outreach');
    assert.equal(await page.getByRole('button',{name:'Retry preparation'}).count(),0);
    assert.equal(await card.getByLabel('Recipient email').count(),0);
    // A manual-only withheld receipt also applies after reload with no automatic preparation.
    preparation=undefined;await page.reload();await card.getByText(withheldMessage,{exact:true}).waitFor();
    assert.equal(await card.getByText('Prepare outreach',{exact:true}).count(),0);
    // Automatic preparation can save a suggested address using just the account profile.
    withheldProfiles=[];delete drafts[0].approvedMailbox;
    preparation={status:'awaiting_approval',requestId:'test-receipt',profileUrl,emailStatus:'guessed',resumeStatus:'on_file_unreadable'};
    await page.reload();await card.getByText('Review saved outreach').click();
    await card.getByText(/provider guessed this address. Check it before you send/i).waitFor();
    await card.getByText(/used your saved profile for this message.*could not read your uploaded résumé/i).waitFor();
    await capture('suggested-address-review');
    assert.equal(calls.length,stopAt);
  }finally{await browser.close();await server.close();}
});
