import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {taskIntent} from '../app/task-intent.js';
import {postingIntent} from '../app/jobs.js';
process.env.SITE_TEST_ROOT='dist-web';
const {serve}=await import('./static-server.mjs');

test('routes English and Chinese application instructions while retaining networking goals',()=>{
  assert.deepEqual(postingIntent('Apply to three finance internships in New York and find referral contacts'),
    {apply:true,role:'finance intern',location:'New York',limit:3});
  assert.deepEqual(postingIntent('帮我在纽约投三个金融实习'),{apply:true,role:'Finance Intern',location:'New York',limit:3});
  assert.equal(postingIntent('https://www.linkedin.com/in/sample-person/'),null);
  assert.equal(postingIntent('Find NYU alumni in finance for coffee chats'),null);
  const job='https://jobs.lever.co/northline/11111111-1111-4111-8111-111111111111';
  assert.equal(taskIntent('Email an NYU alum about this opening '+job).kind,'outreach');
  assert.equal(taskIntent('Find alumni to ask about internships and draft an email').kind,'outreach');
  assert.equal(taskIntent('Find alumni to ask about internships').kind,'people');
  assert.equal(taskIntent("Find NYU alumni but don't draft an email").kind,'people');
  for(const text of ['Find analyst jobs in Boston','Find jobs for analysts','Apply to two finance internships and then find alumni',job])assert.equal(taskIntent(text).kind,'jobs');
  assert.equal(taskIntent('帮我联系纽约做 VC 的 NYU 校友').kind,'outreach');
  assert.equal(taskIntent('给这家公司的招聘经理写封邮件 '+job).kind,'outreach');
  assert.equal(taskIntent('帮我投三个金融实习，然后找内推').kind,'jobs');
});
test('the public job CTA opens the application sign-in page',async()=>{
  const server=await serve(),browser=await chromium.launch();
  try {
    const page=await browser.newPage();
    await page.route('**/api/workspace/config',route=>route.fulfill({json:{enabled:true}}));
    await page.route('**/api/auth/config',route=>route.fulfill({json:{accountsEnabled:true}}));
    await page.goto(server.base+'/');
    await page.getByRole('link',{name:'Start with a job',exact:true}).click();
    await page.waitForURL(url=>url.pathname==='/app/' && url.hash==='#jobs');
    await page.getByRole('heading',{name:'Apply to the role. Meet the team.',exact:true}).waitFor();
    await page.getByText('You approve the employer form and the Gmail draft separately.',{exact:true}).waitFor();
  } finally {await browser.close();await server.close();}
});

test('the Cold Email link resumes its editable goal after sign-in and keeps it scoped to the account and entry',async()=>{
  const server=await serve(), browser=await chromium.launch();
  const token=owner=>'fixture.'+Buffer.from(JSON.stringify({sub:owner})).toString('base64url')+'.fixture';
  try {
    const page=await browser.newPage();
    page.setDefaultTimeout(6000);
    await page.addInitScript(()=>{
      window.google={accounts:{id:{
        initialize(options){this.login=options.callback;},
        renderButton(node){const button=document.createElement('button');button.textContent='Test sign-in';button.onclick=()=>this.login({credential:'test'});node.append(button);}
      }}};
    });
    const mutations=[];
    await page.route('**/api/**',route=>{
      const request=route.request(), path=new URL(request.url()).pathname, reply=json=>route.fulfill({json});
      if(path==='/api/workspace/config')return reply({enabled:true,plannerEnabled:true,outreachPreparationEnabled:true,capabilities:{job_search:{status:'Integrated'}}});
      if(path==='/api/auth/config')return reply({accountsEnabled:true,googleClientId:'local-test'});
      if(path==='/api/auth/google')return reply({token:token('first')});
      if(request.method()!=='GET')mutations.push(path);
      if(path==='/api/me')return reply({account:{email:'sample@example.test'}});
      if(path==='/api/workspace/profile')return reply({profile:{name:'Sample',goal:'Meet alumni'}});
      if(path==='/api/workspace/tasks')return reply({tasks:[]});
      if(path==='/api/workspace/outreach-preparation/pending')return reply({id:null});
      return route.fulfill({status:404,json:{}});
    });
    await page.goto(server.base+'/');
    assert.equal(await page.getByRole('link',{name:'Open Cold Email',exact:true}).getAttribute('href'),'/app/#cold-email');
    await page.getByRole('link',{name:'Cold Email',exact:true}).click();
    await page.getByRole('button',{name:'Test sign-in'}).click();
    const goal=page.getByLabel('Your task.',{exact:false});
    const prepare=page.getByLabel('Find an email and prepare outreach for one verified match');
    await page.getByRole('button',{name:'Find a match and draft an email'}).waitFor();
    assert.equal(new URL(page.url()).hash,'#cold-email');
    const example=await goal.inputValue();
    assert.match(example,/draft a cold email/i);
    await page.getByText(/newly obtained email costs 3 credits.*5 credits/).waitFor();
    const edited='Find NYU alumni at Northline and draft an email asking about product analytics.';
    await goal.fill(edited);
    await prepare.uncheck();
    await page.reload();
    assert.equal(await goal.inputValue(),edited);
    assert.equal(await prepare.isChecked(),false);
    await page.goto(server.base+'/app/#home');
    await page.getByRole('heading',{name:'What should Orbit do?'}).waitFor();
    assert.equal(await goal.inputValue(),'');
    await page.goto(server.base+'/app/#jobs');
    await page.getByRole('button',{name:'Prepare matching applications'}).waitFor();
    assert.match(await goal.inputValue(),/^Apply/);
    await page.evaluate(value=>sessionStorage.setItem('orbit.web.session.v1',value),token('second'));
    await page.goto(server.base+'/app/#cold-email');
    await page.reload();
    await page.getByRole('button',{name:'Find a match and draft an email'}).waitFor();
    assert.equal(await goal.inputValue(),example);
    await page.getByRole('button',{name:/^Apply to roles/}).click();
    await page.getByRole('heading',{name:'Which role would you like to apply to?'}).waitFor();
    await page.getByRole('button',{name:'Prepare matching applications'}).waitFor();
    await page.evaluate(value=>sessionStorage.setItem('orbit.web.session.v1',value),token('first'));
    await page.reload();
    assert.equal(await goal.inputValue(),edited);
    assert.equal(await prepare.isChecked(),false);
    assert.deepEqual(mutations,[]);
  } finally {await browser.close();await server.close();}
});
test('starts an application from the signed-in composer and restores its referral from task history',async()=>{
  const server=await serve(),browser=await chromium.launch(),ctx=await browser.newContext();
  const search='12345678-0000-4000-8000-000000000001',application='12345678-0000-4000-8000-000000000002',referral='12345678-0000-4000-8000-000000000003';
  const goal='Apply to three finance internships in New York',job={title:'Finance Intern',company:'Northline',location:'New York',url:'https://jobs.lever.co/northline/'+application};
  const requests=[];
  const searchTask={id:search,kind:'web_job_search',stage:'job_results',status:'completed',goal,jobs:[job],applications:[{url:job.url,id:application}]};
  let applicationTask={id:application,kind:'web_application',status:'completed',stage:'ready',goal:'Apply to Finance Intern at Northline',searchId:search,
    job,review:'b'.repeat(64),summary:'Alex · student@example.com · resume.pdf'};
  const people={id:referral,status:'paused_browser',stage:'authorization',goal:'Find a current employee at Northline',people:[]};
  try{
    await ctx.addInitScript(()=>sessionStorage.setItem('orbit.web.session.v1','fixture.'+btoa(JSON.stringify({sub:'student'}))+'.fixture'));
    await ctx.route('**/api/**',async route=>{
      const req=route.request(),path=new URL(req.url()).pathname,body=req.postDataJSON();
      const reply=json=>route.fulfill({json});
      requests.push({path,method:req.method(),body});
      if(path.endsWith('/workspace/config'))return reply({enabled:true,plannerEnabled:false,outreachPreparationEnabled:false,capabilities:{job_search:{status:'Integrated'},auto_fill:{status:'Integrated'}}});
      if(path.endsWith('/auth/config'))return reply({accountsEnabled:true});
      if(path==='/api/me')return reply({account:{email:'student@example.com'}});
      if(path.endsWith('/workspace/profile'))return reply({profile:{name:'Alex',goal:'Finance',preferences:'',savedGoals:[]}});
      if(path.endsWith('/operations/jobs.search'))return reply(body.previewOnly?{jobs:[job]}:{task:{id:search}});
      if(path.endsWith('/operations/application.submit')){
        assert.equal(body.review,applicationTask.review);
        applicationTask={...applicationTask,status:'queued',stage:'approved',updatedAt:new Date().toISOString()};
        return reply({task:{id:application}});
      }
      if(path.endsWith('/tasks') && req.method()==='POST'){
        assert.equal(body.sourceApplicationId,application);
        applicationTask.referralId=referral;return reply({task:people});
      }
      if(path.endsWith('/tasks'))return reply({tasks:[applicationTask]});
      if(path.endsWith('/'+search))return reply({task:searchTask});
      if(path.endsWith('/'+application))return reply({task:applicationTask});
      if(path.endsWith('/'+referral))return reply({task:people});
      return route.fulfill({status:404,json:{}});
    });
    const page=await ctx.newPage();
    await page.goto(server.base+'/app/#home');
    await page.getByRole('heading',{name:'Openings for your goal'}).waitFor();
    assert.equal(requests.filter(r=>r.path.endsWith('/operations/jobs.search') && !r.body.previewOnly).length,0);
    await page.getByLabel('Your task.',{exact:false}).fill(goal);
    await page.getByRole('button',{name:'Prepare matching applications'}).click();
    await page.getByRole('link',{name:'Continue application'}).click();
    const approve=page.getByRole('button',{name:'Approve and submit this application'});
    await approve.waitFor();
    // Let the initial 2.5 s poll expire while the worker has finished preparing the form.
    await new Promise(resolve=>setTimeout(resolve,2700));
    await approve.click();
    await page.getByText('Checking the employer confirmation…',{exact:true}).waitFor();
    const referralButton=page.getByRole('button',{name:'Find a referral contact'});
    assert.equal(await referralButton.count(),0);
    applicationTask={...applicationTask,status:'completed',stage:'submitted',updatedAt:new Date().toISOString(),
      receipt:{source:'Lever confirmation page',url:job.url,confirmedAt:new Date().toISOString()}};
    // Only a restarted polling loop can observe this later employer receipt.
    await page.getByRole('heading',{name:'Application submitted',exact:true}).waitFor({timeout:8000});
    await referralButton.click();
    await page.waitForURL('**/#task/'+referral);
    await page.goto(server.base+'/app/#history');
    await page.getByRole('link',{name:/Apply to Finance Intern/}).click();
    await page.reload();
    assert.equal(await page.getByRole('link',{name:'Open referral task'}).getAttribute('href'),'#task/'+referral);
    const saved=requests.filter(r=>r.path.endsWith('/operations/jobs.search') && !r.body.previewOnly);
    assert.equal(saved.length,1);assert.deepEqual(saved[0].body.filters,{role:'finance intern',location:'New York',limit:3});
    assert.equal(saved[0].body.prepareApplications,true);
    assert.equal(requests.filter(r=>r.path.endsWith('/operations/application.submit')).length,1);
    await page.goto(server.base+'/app/#preview/jobs');
    await page.getByRole('link',{name:'Review the sample application'}).click();
    await page.getByRole('link',{name:'Approve sample application'}).click();
    await page.getByRole('link',{name:'Read the referral email'}).click();
    await page.getByRole('heading',{name:'Review your referral email'}).waitFor();
  }finally{await browser.close();await server.close();}
});

test('cold outreach starts a people task directly and keeps email preparation under the student’s control',async()=>{
  const server=await serve(),browser=await chromium.launch(),ctx=await browser.newContext();
  const created=[],operations=[],id='32000000-0000-4000-8000-000000000001';
  const personGoal='帮我联系纽约做 VC 的 NYU 校友，约一次 coffee chat';
  const criteria=[{field:'education',value:'NYU'}];
  try{
    await ctx.addInitScript(()=>sessionStorage.setItem('orbit.web.session.v1','fixture.'+btoa(JSON.stringify({sub:'student'}))+'.fixture'));
    await ctx.route('**/api/**',async route=>{
      const req=route.request(),path=new URL(req.url()).pathname,body=req.postDataJSON(),reply=json=>route.fulfill({json});
      if(path.endsWith('/workspace/config'))return reply({enabled:true,plannerEnabled:true,outreachPreparationEnabled:true,capabilities:{job_search:{status:'Integrated'},auto_fill:{status:'Integrated'}}});
      if(path.endsWith('/auth/config'))return reply({accountsEnabled:true});
      if(path==='/api/me')return reply({account:{email:'student@example.com'}});
      if(path.endsWith('/workspace/profile'))return reply({profile:{name:'Alex',goal:'Meet NYU alumni',preferences:'',savedGoals:[]}});
      if(path.endsWith('/workspace/outreach-preparation/pending'))return reply({id:null});
      if(path.includes('/operations/')){operations.push(path);return reply({jobs:[]});}
      if(path.endsWith('/workspace/plan'))return reply({query:'NYU venture capital New York',qualificationCriteria:criteria,planSignature:'a'.repeat(64)});
      if(path.endsWith('/tasks') && req.method()==='POST'){created.push(body);return reply({task:{id}});}
      if(path.endsWith('/tasks'))return reply({tasks:[]});
      if(path.endsWith('/'+id))return reply({task:{id,status:'paused_browser',goal:personGoal,people:[]}});
      return route.fulfill({status:404,json:{}});
    });
    const page=await ctx.newPage();await page.goto(server.base+'/app/#home');
    const direct=page.getByRole('button',{name:/^Cold outreach/}),jobs=page.getByRole('button',{name:/^Apply to roles/});
    const prepare=page.getByLabel('Find an email and prepare outreach for one verified match');
    await direct.click();assert.equal(await prepare.isChecked(),true);
    await jobs.click();await page.getByRole('button',{name:'Prepare matching applications'}).waitFor();
    assert.equal(await prepare.isChecked(),false);
    await page.getByLabel('Your task.',{exact:false}).fill(personGoal);assert.equal(await prepare.isChecked(),true);
    await prepare.uncheck();await page.getByLabel('Your task.',{exact:false}).fill(personGoal+'。');
    assert.equal(await prepare.isChecked(),false);
    await direct.click();await page.getByText(/newly obtained email costs 3 credits/).waitFor();
    assert.equal(created.length,0);
    await page.getByRole('button',{name:'Find a match and draft an email'}).click();
    await page.waitForURL('**/#task/'+id);
    assert.equal(created.length,1);assert.equal(created[0].prepareOutreach,true);assert.deepEqual(created[0].qualificationCriteria,criteria);
    assert.equal(created[0].sourceApplicationId,undefined);assert.deepEqual(operations,[]);
    await page.goto(server.base+'/app/#preview/start');
    await page.getByRole('link',{name:/^Cold outreach/}).click();
    await page.getByRole('link',{name:/View profile evidence/}).click();await page.getByRole('link',{name:/View Gmail review/}).click();
    await page.getByRole('heading',{name:'Review this email'}).waitFor();
    await page.getByRole('link',{name:'Explore both workflows'}).click();
    await page.getByRole('link',{name:/^Apply to roles/}).click();await page.waitForURL('**/#preview/jobs');
  } finally {await browser.close();await server.close();}
});
