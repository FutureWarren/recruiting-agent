import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {serve} from './static-server.mjs';

const taskId='11111111-1111-4111-8111-111111111111',actionId='22222222-2222-4222-8222-222222222222';
const profileUrl='https://www.linkedin.com/in/jordan-fixture';
const sourceProfileUrl='https://www.linkedin.com/in/sender-fixture';
const person={name:'Jordan Fixture',title:'Analyst',company:'Northline',profileUrl,
  evidence:[{field:'current_role',quote:'Analyst',sourceUrl:profileUrl}],
  qualification:{status:'matched',criteria:[{field:'current_role',value:'Analyst',status:'met',evidenceIndex:0}]}};

test('invitation UI requires exact-note review, separates receipt checks, and never calls Gmail',async()=>{
  const server=await serve(),browser=await chromium.launch(),context=await browser.newContext(),page=await context.newPage();
  const writes=[];
  let task={id:taskId,goal:'Find one analyst and send a personalized LinkedIn invitation.',requestedAction:'linkedin_connection_invite',targetCount:1,status:'paused_user',stage:'results',people:[person],invitationOutcomes:[]};
  try{
    await context.route('**/*',route=>{
      const request=route.request(),url=new URL(request.url());assert.equal(url.origin,server.base,'fixture must never use a real service');
      if(url.pathname==='/fixture')return route.fulfill({contentType:'text/html',body:'<div id="notice" role="alert"></div><main id="root"></main>'});
      if(!url.pathname.startsWith('/api/'))return route.continue();
      const body=request.postDataJSON();writes.push({path:url.pathname,body});
      if(url.pathname.endsWith('/prepare'))task={...task,invitation:{actionId,revision:1,profileUrl,sourceProfileUrl,note:body.note,status:'ready',dispatchAttempted:false}};
      else if(url.pathname.endsWith('/send'))task={...task,invitation:{...task.invitation,status:'uncertain',dispatchAttempted:true}};
      else if(url.pathname.endsWith('/receipt'))task={...task,invitation:{...task.invitation,status:'confirmed'},invitationOutcomes:[{...task.invitation,status:'confirmed'}]};
      else throw Error('Unexpected request '+url.pathname);
      return route.fulfill({json:{task}});
    });
    await page.goto(server.base+'/fixture');
    await page.exposeFunction('readFixture',()=>task);
    await page.evaluate(async initial=>{
      const {invitationReview}=await import('/app/linkedin-invitations.js');
      const ctx={owner:'fixture-owner',config:{linkedinInvitationsEnabled:true},signal:new AbortController().signal};
      const render=task=>document.querySelector('#root').replaceChildren(invitationReview(task,ctx,async()=>render(await window.readFixture())));
      render(initial);
    },task);
    const note='Hi Jordan, I read about your work at Northline and would like to connect.';
    assert.equal(await page.getByLabel('Invitation note for Jordan Fixture',{exact:true}).getAttribute('required'),'');
    await page.getByRole('button',{name:'Prepare this LinkedIn invitation',exact:true}).click();assert.equal(writes.length,0);
    await page.getByLabel('Invitation note for Jordan Fixture',{exact:true}).fill(note);
    await page.getByRole('button',{name:'Prepare this LinkedIn invitation',exact:true}).click();
    const send=page.getByRole('button',{name:'Send this LinkedIn invitation',exact:true});
    assert.equal(await send.isDisabled(),true);assert.equal(writes.length,1);
    assert.deepEqual(writes[0].body,{profileUrl,note,expectedRevision:0});
    await page.getByText('Sender · '+sourceProfileUrl,{exact:true}).waitFor();
    await page.getByLabel('Send this exact invitation note from this sending account to this LinkedIn profile.',{exact:true}).check();await send.click();
    await page.getByText('Invitation receipt is unconfirmed',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Send this LinkedIn invitation',exact:true}).count(),0);
    assert.equal(writes[1].body.note,note);assert.equal(writes[1].body.revision,1);assert.equal(writes[1].body.consent,true);assert.equal(writes[1].body.sourceProfileUrl,sourceProfileUrl);
    await page.getByRole('button',{name:'Check LinkedIn invitation receipt',exact:true}).click();
    await page.getByText('New invitation confirmed',{exact:true}).waitFor();
    assert.equal(writes.filter(item=>item.path.endsWith('/send')).length,1);
    assert.ok(writes.every(item=>item.path.includes('/invitation/')),'no email lookup, Gmail or mail send operation');
  }finally{await browser.close();await server.close();}
});

test('recovering an inactive invitation keeps its revision, exact no-note approval and stopped readback boundary',async()=>{
  const server=await serve(),browser=await chromium.launch(),context=await browser.newContext(),page=await context.newPage();
  const writes=[];
  const pending={actionId,revision:3,profileUrl,note:'',status:'queued_prepare',dispatchAttempted:false};
  let task={id:taskId,goal:'Find one analyst and send a LinkedIn connection without a note.',requestedAction:'linkedin_connection_invite',targetCount:1,status:'failed',stage:'results',people:[person],
    invitation:{actionId:'33333333-3333-4333-8333-333333333333',profileUrl:'https://www.linkedin.com/in/someone-else',status:'blocked'},
    invitationRecords:[pending],invitationOutcomes:[]};
  try{
    await context.route('**/*',route=>{
      const request=route.request(),url=new URL(request.url());assert.equal(url.origin,server.base);
      if(url.pathname==='/fixture')return route.fulfill({contentType:'text/html',body:'<div id="notice" role="alert"></div><main id="root"></main>'});
      if(!url.pathname.startsWith('/api/'))return route.continue();
      const body=request.postDataJSON();writes.push({path:url.pathname,body});
      if(url.pathname.endsWith('/prepare'))task={...task,status:'paused_user',invitation:{...pending,revision:4,sourceProfileUrl,status:'ready'}};
      else if(url.pathname.endsWith('/send'))task={...task,status:'stopped',invitationReadbackOnly:true,invitation:{...task.invitation,status:'uncertain',dispatchAttempted:true}};
      else if(url.pathname.endsWith('/receipt'))task={...task,invitation:{...task.invitation,status:'confirmed'},invitationOutcomes:[{...task.invitation,status:'confirmed'}]};
      else throw Error('Unexpected request '+url.pathname);
      return route.fulfill({json:{task}});
    });
    await page.goto(server.base+'/fixture');await page.exposeFunction('readFixture',()=>task);
    await page.evaluate(async()=>{
      const {invitationReview}=await import('/app/linkedin-invitations.js');
      const ctx={owner:'fixture-owner',config:{linkedinInvitationsEnabled:true},signal:new AbortController().signal};
      window.refreshFixture=async()=>document.querySelector('#root').replaceChildren(invitationReview(await window.readFixture(),ctx,window.refreshFixture));
      await window.refreshFixture();
    });
    await page.getByRole('button',{name:'Re-prepare this LinkedIn invitation',exact:true}).click();
    assert.deepEqual(writes[0].body,{profileUrl,note:'',expectedRevision:3});
    await page.getByText('No note will be included.',{exact:true}).waitFor();
    const send=page.getByRole('button',{name:'Send this LinkedIn invitation',exact:true});assert.equal(await send.isDisabled(),true);
    await page.getByLabel('Connect without a note from this sending account to this LinkedIn profile.',{exact:true}).check();await send.click();
    assert.equal(writes[1].body.note,'');assert.equal(writes[1].body.sourceProfileUrl,sourceProfileUrl);assert.equal(writes[1].body.revision,4);
    await page.getByRole('button',{name:'Check LinkedIn invitation receipt',exact:true}).click();
    await page.getByText('New invitation confirmed',{exact:true}).waitFor();
    task={...task,status:'paused_user',invitationReadbackOnly:true,invitation:{...task.invitation,status:'ready',dispatchAttempted:false},invitationOutcomes:[]};
    await page.evaluate(()=>window.refreshFixture());
    assert.equal(await page.getByRole('button',{name:'Send this LinkedIn invitation',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:/[Pp]repare this LinkedIn invitation/}).count(),0);
    await page.getByText(/This task is stopped/).waitFor();
    assert.equal(writes.filter(item=>item.path.endsWith('/send')).length,1);
  }finally{await browser.close();await server.close();}
});

test('task composer recognizes invitation intent and feature-off workspaces never fall back to email',async()=>{
  const server=await serve(),browser=await chromium.launch(),page=await browser.newPage();const writes=[];
  try{
    await page.route('**/*',route=>{
      const request=route.request(),url=new URL(request.url());assert.equal(url.origin,server.base);
      if(url.pathname==='/fixture')return route.fulfill({contentType:'text/html',body:'<div id="notice" role="alert"></div><main id="root"></main>'});
      if(url.pathname==='/api/workspace/tasks' && request.method()==='GET')return route.fulfill({json:{tasks:[]}});
      if(url.pathname.startsWith('/api/')){writes.push(url.pathname);throw Error('No writes are allowed in the disabled fixture');}
      return route.continue();
    });
    await page.goto(server.base+'/fixture');
    await page.evaluate(async()=>{
      const {outreachPage}=await import('/app/tasks.js');
      document.querySelector('#root').append(await outreachPage({owner:'fixture-owner',config:{plannerEnabled:true,outreachPreparationEnabled:true,linkedinInvitationsEnabled:false},
        profile:{name:'Fixture'},signal:new AbortController().signal}));
    });
    await page.getByLabel('Your task. Who do you want to reach?',{exact:true}).fill('Find one analyst on LinkedIn and send a personalized connection invite, not cold emails.');
    assert.equal(await page.getByLabel('Task action',{exact:true}).inputValue(),'linkedin_connection_invite');
    assert.equal(await page.getByRole('button',{name:'Find people for LinkedIn invitations',exact:true}).isDisabled(),true);
    await page.getByText(/will not be converted to email outreach/).waitFor();
    assert.equal(await page.getByText('Find an email and prepare outreach for one verified match',{exact:true}).isVisible(),false);
    assert.deepEqual(writes,[]);
  }finally{await browser.close();await server.close();}
});
