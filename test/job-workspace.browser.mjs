import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
process.env.SITE_TEST_ROOT='dist-web';
const {serve}=await import('./static-server.mjs');

async function reviewOutreach(page) {
  await page.getByRole('button',{name:'Review task',exact:true}).click();
  await page.getByRole('heading',{name:'Review task',exact:true}).waitFor();
  assert.ok(await page.locator('#outreach-goal').isHidden());
}

async function checkMobileNavigation(page) {
  const products=page.getByRole('navigation',{name:'Workspace tools'});
  for(const name of ['Auto Apply','Outreach']) {
    const link=products.getByRole('link',{name,exact:true});
    const visible=await link.evaluate(node=>{
      const bounds=node.getBoundingClientRect();
      return bounds.width>0 && bounds.left>=0 && bounds.right<=innerWidth;
    });
    assert.ok(visible,name+' is reachable on mobile');
  }
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'page fits the viewport');
}

test('neutral and product links show the same sign-in and open the two sample journeys',async()=>{
  const server=await serve(),browser=await chromium.launch();
  try {
    const page=await browser.newPage({viewport:{width:360,height:760}});
    page.setDefaultTimeout(6000);
    await page.addInitScript(()=>{
      window.google={accounts:{id:{initialize(){},renderButton(container,{width,locale}){
        container.dataset.locale=locale;
        const button=document.createElement('button');
        button.textContent='Continue with Google';
        button.style.width=width+'px';
        container.append(button);
      }}}};
    });
    await page.route('**/api/workspace/config',route=>route.fulfill({json:{enabled:true}}));
    await page.route('**/api/auth/config',route=>route.fulfill({json:{
      accountsEnabled:true,linkedinEnabled:true,googleClientId:'fixture'
    }}));
    for(const [hash,headline] of [['','Your next opportunity starts here.'],['#jobs','Prepare your application.'],['#cold-email','Meet the right people.'],
      ['#auto-apply','Prepare your application.'],['#outreach','Meet the right people.']]) {
      await page.goto(server.base+'/app/'+hash);
      await page.getByRole('heading',{name:'Log in or create an account',exact:true}).waitFor();
      await page.getByRole('heading',{level:1,name:headline,exact:true}).waitFor();
      const signIn=page.getByRole('button',{name:'Continue with LinkedIn',exact:true});
      const googleSignIn=page.getByRole('button',{name:'Continue with Google',exact:true});
      const samples=page.getByRole('link',{name:'Explore sample tasks'});
      await signIn.waitFor();
      await googleSignIn.waitFor();
      assert.equal(await googleSignIn.evaluate(btn=>btn.parentElement.dataset.locale),'en');
      await samples.waitFor();
      assert.equal(await page.locator('orbit-native-demo').count(),0);
      assert.equal(await page.getByRole('link',{name:'Auto Apply',exact:true}).count(),0);
      assert.equal(await page.getByRole('link',{name:'Outreach',exact:true}).count(),0);
      const example = page.getByRole('complementary',{name:'Product example',includeHidden:true});
      const destination = ['#jobs','#auto-apply'].includes(hash) ? '#preview/jobs' : '#preview/goal';
      assert.equal(await example.locator('a').getAttribute('href'),destination);
      assert.equal(await page.locator('a[href^="#preview/"]').count(),2);
      assert.equal(await samples.getAttribute('href'),'#preview/start');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      for(const action of [signIn,googleSignIn,samples]) {
        const box=await action.boundingBox();
        assert.ok(box.x>=0 && box.x+box.width<=360,'Mobile sign-in and sample links fit on screen');
      }
    }
    await page.getByRole('link',{name:'Explore sample tasks'}).click();
    for(const [label,hash] of [['Auto Apply','#preview/jobs'],['Outreach','#preview/goal']]) {
      const sample=page.getByRole('link',{name:new RegExp('^'+label)});
      assert.equal(await sample.getAttribute('href'),hash);
      await sample.click();
      await page.getByRole('heading',{name:label,exact:true}).waitFor();
      await page.getByRole('link',{name:'Explore both workflows'}).click();
    }
  } finally {await browser.close();await server.close();}
});

test('product navigation on mobile preserves separate editors and filters recent tasks by product',async()=>{
  const server=await serve(), browser=await chromium.launch();
  const token=owner=>'fixture.'+Buffer.from(JSON.stringify({sub:owner})).toString('base64url')+'.fixture';
  try {
    const page=await browser.newPage({viewport:{width:360,height:760}});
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
      if(path==='/api/workspace/plan')return reply({query:'Northline researcher',qualificationCriteria:[{field:'company',value:'Northline'}],planSignature:'a'.repeat(64)});
      if(path==='/api/me')return reply({account:{email:'sample@example.test'}});
      if(path==='/api/workspace/profile')return reply({profile:{name:'Sample',goal:'Meet alumni'}});
      if(path==='/api/workspace/tasks')return reply({tasks:[
        {id:'12000000-0000-4000-8000-000000000001',goal:'Meet a climate researcher',status:'completed'},
        {id:'12000000-0000-4000-8000-000000000002',kind:'web_application',goal:'Apply for a climate researcher role',stage:'ready',status:'completed'}
      ]});
      if(path==='/api/workspace/outreach-preparation/pending')return reply({id:null});
      return route.fulfill({status:404,json:{}});
    });
    await page.goto(server.base+'/app/#cold-email');
    await page.getByRole('button',{name:'Test sign-in'}).click();
    const goal=page.locator('#outreach-goal');
    const people=page.getByRole('radio',{name:'Research',exact:true});
    const review=page.getByRole('radio',{name:'Draft',exact:true});
    const products=page.getByRole('navigation',{name:'Workspace tools'});
    const outreach=products.getByRole('link',{name:'Outreach',exact:true});
    const apply=products.getByRole('link',{name:'Auto Apply',exact:true});
    const role=page.getByLabel('Job title',{exact:true});
    const personRow=page.getByRole('link',{name:/Meet a climate researcher/});
    const jobRow=page.getByRole('link',{name:/Apply for a climate researcher role/});
    await page.getByRole('heading',{name:'What should Orbit do?',exact:true}).waitFor();
    assert.equal(new URL(page.url()).hash,'#cold-email');
    assert.equal(await outreach.getAttribute('aria-current'),'page');
    assert.equal(await goal.inputValue(),'');
    assert.ok(await page.getByRole('button',{name:'Review task',exact:true}).isDisabled());
    assert.equal(await page.getByRole('group',{name:'Task outcome'}).count(),0);
    assert.ok(await page.getByText(/3 credits per new email address/).isHidden());
    await personRow.waitFor();assert.equal(await jobRow.count(),0);
    await checkMobileNavigation(page);
    const edited='Find a Northline researcher and ask about product analytics.';
    await goal.fill(edited);
    await reviewOutreach(page);
    await review.check();
    await page.getByText(/3 credits per new email address.*5 per confirmed Gmail draft/).waitFor();
    await people.check();
    await apply.click();
    await page.locator('.chrome-applications-primary h1').waitFor();
    if(await page.locator('dialog[open]').count())await page.locator('dialog[open]').getByRole('button',{name:'Set up later',exact:true}).click();
    assert.equal(await page.locator('.chrome-applications-primary form').count(),0);
    await jobRow.waitFor();assert.equal(await personRow.count(),0);
    await page.getByRole('link',{name:'Search employer job boards'}).click();
    await page.getByRole('heading',{name:'Search employer job boards',exact:true}).waitFor();
    assert.equal(new URL(page.url()).hash,'#job-search');
    assert.equal(await apply.getAttribute('aria-current'),'page');
    assert.equal(await goal.count(),0);
    assert.equal(await jobRow.count(),0);
    assert.equal(await personRow.count(),0);
    assert.equal(await role.inputValue(),'');
    await role.fill('Product analytics');
    await checkMobileNavigation(page);
    await outreach.click();
    assert.equal(await goal.inputValue(),edited);
    await reviewOutreach(page);
    assert.ok(await people.isChecked());
    await page.reload();
    assert.equal(await goal.inputValue(),edited);
    await reviewOutreach(page);
    assert.ok(await people.isChecked());
    await page.goto(server.base+'/app/#job-search');
    assert.equal(await role.inputValue(),'Product analytics');
    await page.locator('.account-menu summary').click();
    await page.getByRole('link',{name:'Task history',exact:true}).click();
    await personRow.waitFor();await jobRow.waitFor();
    await page.goto(server.base+'/app/#home');
    assert.equal(await goal.inputValue(),edited);
    await page.evaluate(value=>sessionStorage.setItem('orbit.web.session.v1',value),token('second'));
    await page.reload();
    assert.equal(await goal.inputValue(),'');
    assert.ok(await page.getByRole('button',{name:'Review task',exact:true}).isDisabled());
    await apply.click();
    await page.locator('.chrome-applications-primary h1').waitFor();
    if(await page.locator('dialog[open]').count())await page.locator('dialog[open]').getByRole('button',{name:'Set up later',exact:true}).click();
    assert.equal(await page.locator('.chrome-applications-primary form').count(),0);
    await page.getByRole('link',{name:'Search employer job boards'}).click();
    assert.equal(await role.inputValue(),'');
    await page.evaluate(value=>sessionStorage.setItem('orbit.web.session.v1',value),token('first'));
    await page.reload();
    assert.equal(await role.inputValue(),'Product analytics');
    await outreach.click();
    assert.equal(await goal.inputValue(),edited);
    await reviewOutreach(page);
    assert.ok(await people.isChecked());
    assert.deepEqual(mutations,['/api/workspace/plan']);
  } finally {await browser.close();await server.close();}
});
test('Auto Apply searches structured roles, confirms a reviewed application and restores the referral from history',async()=>{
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
      if(path.endsWith('/operations/application.fill')){
        assert.equal(body.url,job.url);
        applicationTask={...applicationTask,status:'queued',stage:'manual_submit',updatedAt:new Date().toISOString()};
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
    page.setDefaultTimeout(6500);
    await page.goto(server.base+'/app/#job-search');
    const apply=page.getByRole('navigation',{name:'Workspace tools'}).getByRole('link',{name:'Auto Apply',exact:true});
    const outreach=page.getByRole('navigation',{name:'Workspace tools'}).getByRole('link',{name:'Outreach',exact:true});
    await page.getByRole('heading',{name:'Search employer job boards',exact:true}).waitFor();
    await page.getByLabel('Job title',{exact:true}).fill('finance intern');
    await page.getByLabel('Location',{exact:true}).fill('New York');
    await page.getByLabel('Number of roles').fill('3');
    assert.equal(await page.getByLabel('Autofill applications').count(),0);
    assert.equal(requests.filter(r=>r.method!=='GET').length,0);
    await page.getByRole('button',{name:'Find matching roles'}).click();
    await page.getByRole('link',{name:/Continue application/}).click();
    assert.equal(requests.filter(r=>r.path.endsWith('/operations/application.fill')).length,0);
    const approve=page.getByRole('button',{name:'Prepare for my final review'});
    await approve.waitFor();
    assert.equal(await apply.getAttribute('aria-current'),'location');
    assert.ok(!requests.some(r=>r.path.endsWith('/tasks') && r.method==='POST'));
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
    await page.getByRole('heading',{name:'Waiting for Chrome',exact:true}).waitFor();
    assert.equal(await outreach.getAttribute('aria-current'),'location');
    await page.locator('.account-menu summary').click();
    await page.getByRole('link',{name:'Task history',exact:true}).click();
    await page.getByRole('link',{name:/Apply to Finance Intern/}).click();
    await page.reload();
    assert.equal(await page.getByRole('link',{name:'Open referral task'}).getAttribute('href'),'#task/'+referral);
    const saved=requests.filter(r=>r.path.endsWith('/operations/jobs.search') && !r.body.previewOnly);
    assert.equal(saved.length,1);assert.deepEqual(saved[0].body.filters,{role:'finance intern',location:'New York',limit:3});
    assert.equal(saved[0].body.prepareApplications,false);
    assert.equal(requests.filter(r=>r.path.endsWith('/tasks') && r.method==='POST').length,1);
    assert.ok(!requests.some(r=>r.path.endsWith('/workspace/plan')));
    assert.equal(requests.filter(r=>r.path.endsWith('/operations/application.submit')).length,0);
    assert.equal(requests.filter(r=>r.path.endsWith('/operations/application.fill')).length,1);
    await page.goto(server.base+'/app/#preview/jobs');
    await page.getByRole('link',{name:'Review the sample application'}).click();
    await page.getByRole('link',{name:'View sample employer confirmation'}).click();
    await page.getByRole('link',{name:'Read the referral email'}).click();
    await page.getByRole('heading',{name:'Review your referral email'}).waitFor();
  }finally{await browser.close();await server.close();}
});

test('cold outreach reviews the search before starting and keeps email preparation under the student’s control',async()=>{
  const server=await serve(),browser=await chromium.launch(),ctx=await browser.newContext();
  const created=[],operations=[],id='32000000-0000-4000-8000-000000000001';
  const personGoal='Apply to finance internships in New York, then meet alumni from NYU for a coffee chat';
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
    const page=await ctx.newPage();
    page.setDefaultTimeout(6500);
    await page.goto(server.base+'/app/#outreach');
    const goal=page.locator('#outreach-goal');
    const people=page.getByRole('radio',{name:'Research',exact:true});
    const review=page.getByRole('radio',{name:'Draft',exact:true});
    await goal.fill(personGoal);
    await reviewOutreach(page);
    await people.check();
    await page.getByRole('button',{name:'Adjust task',exact:true}).click();
    assert.equal(await goal.inputValue(),personGoal);
    await goal.fill(personGoal+'.');
    await reviewOutreach(page);
    assert.ok(await people.isChecked());
    assert.equal(await page.getByLabel('Job title',{exact:true}).count(),0);
    assert.equal(created.length,0);
    await page.getByRole('button',{name:'Start research',exact:true}).click();
    await page.getByRole('heading',{name:'Waiting for Chrome',exact:true}).waitFor();
    assert.equal(created[0].prepareOutreach,undefined);
    assert.equal(created[0].goal,personGoal+'.');
    await page.getByRole('navigation',{name:'Workspace tools'}).getByRole('link',{name:'Outreach',exact:true}).click();
    await goal.fill(personGoal);
    await reviewOutreach(page);
    await review.check();
    await page.getByText(/3 credits per new email address/).waitFor();
    await page.getByRole('button',{name:'Start with drafts',exact:true}).click();
    await page.waitForURL('**/#task/'+id);
    assert.equal(created.length,2);assert.equal(created[1].prepareOutreach,true);
    assert.deepEqual(created[1].qualificationCriteria,criteria);assert.equal(created[1].sourceApplicationId,undefined);
    assert.deepEqual(operations,[]);
    await page.goto(server.base+'/app/#preview/start');
    await page.getByRole('link',{name:/^Outreach/}).click();
    await page.getByRole('link',{name:/View profile evidence/}).click();await page.getByRole('link',{name:/View Gmail review/}).click();
    await page.getByRole('heading',{name:'Review this email'}).waitFor();
    await page.getByRole('link',{name:'Explore both workflows'}).click();
    await page.getByRole('link',{name:/^Auto Apply/}).click();await page.waitForURL('**/#preview/jobs');
  } finally {await browser.close();await server.close();}
});

test('a pasted Lever posting resumes after a failed request and opens the application for review',async()=>{
  const server=await serve(),browser=await chromium.launch();
  const applicationId='1c45a900-0000-4000-8000-000000000001',searchId='1c45a900-0000-4000-8000-000000000002';
  const url='https://jobs.eu.lever.co/example/'+applicationId;
  const posting={url,title:'Climate analyst',company:'Example',location:'London'};
  const writes=[];
  try {
    const page=await browser.newPage();
    page.setDefaultTimeout(6000);
    await page.addInitScript(()=>sessionStorage.setItem('orbit.web.session.v1','fixture.'+btoa(JSON.stringify({sub:'applicant'}))+'.fixture'));
    await page.route('**/api/**',route=>{
      const request=route.request(),path=new URL(request.url()).pathname;
      if(request.method()==='POST')writes.push({path,body:request.postDataJSON()});
      const reply=json=>route.fulfill({json});
      if(path==='/api/workspace/config')return reply({enabled:true,capabilities:{job_search:{status:'Integrated'},auto_fill:{status:'Integrated'}}});
      if(path==='/api/auth/config')return reply({accountsEnabled:true});
      if(path==='/api/me')return reply({account:{email:'applicant@example.test'}});
      if(path==='/api/workspace/profile')return reply({profile:{name:'Alex',goal:'',preferences:'',savedGoals:[]}});
      if(path==='/api/workspace/tasks')return reply({tasks:[]});
      if(path==='/api/workspace/operations/jobs.search'){
        if(writes.length===1)return route.fulfill({status:503,json:{error:'Try the posting again.'}});
        return reply({task:{id:searchId}});
      }
      if(path==='/api/workspace/tasks/'+searchId)return reply({task:{id:searchId,kind:'web_job_search',status:'completed',goal:'Review a posting',jobs:[posting]}});
      if(path==='/api/workspace/operations/application.fill'){
        assert.deepEqual(request.postDataJSON(),{searchId,url});
        return reply({task:{id:applicationId}});
      }
      if(path==='/api/workspace/tasks/'+applicationId)return reply({task:{id:applicationId,searchId,kind:'web_application',
        status:'completed',stage:'ready',job:posting,summary:'Review the employer form.',review:'b'.repeat(64)}});
      return route.fulfill({status:404,json:{}});
    });
    await page.goto(server.base+'/app/#job-search');
    await page.getByRole('button',{name:'Paste a job link'}).click();
    const target=page.getByLabel('Lever job URL');
    const lookup=page.getByRole('button',{name:'View posting',exact:true});
    await target.fill('https://jobs.lever.co/example');
    await lookup.click();
    assert.equal(await target.evaluate(node=>node.validity.customError),true);
    assert.equal(writes.length,0);
    await target.fill(url+'/apply?ref=campus');
    await lookup.click();
    await page.getByText('Try the posting again.').waitFor();
    await page.reload();
    assert.equal(await target.inputValue(),url+'/apply?ref=campus');
    await lookup.click();
    await page.getByRole('heading',{name:'Job search results'}).waitFor();
    assert.equal(new URL(page.url()).hash,'#task/'+searchId);
    assert.equal(writes.length,2);
    assert.deepEqual(writes[1],writes[0]);
    assert.equal(writes[0].path,'/api/workspace/operations/jobs.search');
    assert.equal(writes[0].body.url,url);
    assert.equal(writes[0].body.prepareApplications,false);
    await page.getByRole('button',{name:'Prepare application',exact:true}).click();
    await page.getByRole('heading',{name:'Review your application'}).waitFor();
    assert.equal(new URL(page.url()).hash,'#task/'+applicationId);
    assert.deepEqual(writes.slice(2),[{path:'/api/workspace/operations/application.fill',body:{searchId,url}}]);
    assert.match(writes[0].body.requestId,/^[a-f0-9-]{36}$/i);
  } finally {await browser.close();await server.close();}
});

test('structured search preserves draft filters and clean posting URLs without opting into fill; saved goals remain independent',async()=>{
  const server=await serve(),browser=await chromium.launch();
  const id='32000000-0000-4000-8000-000000000007';
  const posting='https://jobs.lever.co/example/'+id;
  const profile={name:'Sam',goal:'',preferences:'',savedGoals:[]};
  const writes=[];
  try {
    const page=await browser.newPage();
    page.setDefaultTimeout(6000);
    await page.addInitScript(()=>sessionStorage.setItem('orbit.web.session.v1','fixture.'+btoa(JSON.stringify({sub:'brief-owner'}))+'.fixture'));
    await page.route('**/api/**',route=>{
      const request=route.request(),path=new URL(request.url()).pathname;
      const reply=json=>route.fulfill({json});
      if(request.method()!=='GET')writes.push({path,body:request.postDataJSON()});
      if(path==='/api/workspace/config')return reply({enabled:true,plannerEnabled:true,outreachPreparationEnabled:true,
        capabilities:{job_search:{status:'Integrated'},auto_fill:{status:'Integrated'}}});
      if(path==='/api/auth/config')return reply({accountsEnabled:true});
      if(path==='/api/me')return reply({account:{email:'sam@example.test'}});
      if(path==='/api/workspace/profile'){
        if(request.method()==='PUT')profile.savedGoals=request.postDataJSON().savedGoals;
        return reply({profile});
      }
      if(path==='/api/workspace/outreach-preparation/pending')return reply({id:null});
      if(path==='/api/workspace/tasks')return reply({tasks:[]});
      if(path==='/api/workspace/operations/jobs.search')return reply({task:{id}});
      if(path==='/api/workspace/tasks/'+id)return reply({task:{id,kind:'web_job_search',status:'completed',goal:'Search results',jobs:[]}});
      return route.fulfill({status:404,json:{}});
    });
    await page.goto(server.base+'/app/#job-search');
    const nav=page.getByRole('navigation',{name:'Workspace tools'});
    const apply=nav.getByRole('link',{name:'Auto Apply',exact:true});
    const role=page.getByLabel('Job title',{exact:true});
    const place=page.getByLabel('Location',{exact:true});
    const limit=page.getByLabel('Number of roles');
    const search=page.getByRole('button',{name:'Find matching roles',exact:true});
    const results=page.getByRole('heading',{name:'Job search results',exact:true});
    const searchGoal='Find 3 finance internships in New York';
    const gotoSearch=async()=>{
      await apply.click();
      await page.locator('.chrome-applications-primary h1').waitFor();
      const tutorial=page.locator('dialog[open]');
      if(await tutorial.count())await tutorial.getByRole('button',{name:'Set up later',exact:true}).click();
      assert.equal(await page.locator('.chrome-applications-primary form').count(),0);
      await page.getByRole('link',{name:'Search employer job boards'}).click();
      await role.waitFor();
    };

    assert.equal(await role.inputValue(),'');
    assert.equal(await role.evaluate(node=>node.maxLength),120);
    await search.click();
    assert.equal(await role.evaluate(node=>node.validity.valueMissing),true);
    await role.fill('finance intern');
    await place.fill('New York');
    await limit.fill('11');
    await search.click();
    assert.equal(await limit.evaluate(node=>node.validity.rangeOverflow),true);
    await limit.fill('3');
    assert.deepEqual(writes,[]);

    // The retired free-form application brief is no longer a goal parser.
    // Saved goals live in Outreach. Reusing one must not start either workflow.
    await nav.getByRole('link',{name:'Outreach',exact:true}).click();
    const brief=page.locator('#outreach-goal');
    await brief.fill(searchGoal);
    await page.getByRole('button',{name:'Save as quick pick',exact:true}).click();
    await page.getByText('Goal saved to Task history.',{exact:true}).waitFor();
    assert.deepEqual(profile.savedGoals,[searchGoal]);
    await brief.fill('Apply to one data analyst role');
    await page.locator('.account-menu summary').click();
    await page.getByRole('link',{name:'Task history',exact:true}).click();
    await page.getByRole('button',{name:'Use goal',exact:true}).click();
    assert.equal(await brief.inputValue(),searchGoal);
    await gotoSearch();
    assert.equal(await role.inputValue(),'finance intern');
    assert.equal(await place.inputValue(),'New York');
    assert.equal(await limit.inputValue(),'3');
    await search.click();
    await results.waitFor();
    assert.deepEqual(writes[1].body.filters,{role:'finance intern',location:'New York',limit:3});
    assert.equal(writes[1].body.prepareApplications,false);

    await gotoSearch();
    await role.fill('data analyst');
    await place.fill('London');
    await limit.fill('2');
    await page.getByRole('button',{name:'Paste a job link'}).click();
    const target=page.getByLabel('Lever job URL');
    await target.fill(posting+'/apply?ref=campus');
    await nav.getByRole('link',{name:'Outreach',exact:true}).click();
    await page.getByRole('heading',{name:'What should Orbit do?'}).waitFor();
    await page.goto(server.base+'/app/#job-search');
    assert.equal(await target.inputValue(),posting+'/apply?ref=campus');
    await page.getByRole('button',{name:'Search roles'}).click();
    assert.equal(await role.inputValue(),'data analyst');
    await search.click();
    await results.waitFor();
    assert.deepEqual(writes[2].body.filters,{role:'data analyst',location:'London',limit:2});
    assert.equal(writes[2].body.prepareApplications,false);
    assert.equal('url' in writes[2].body,false);

    await gotoSearch();
    await page.getByRole('button',{name:'Paste a job link'}).click();
    await page.getByRole('button',{name:'View posting',exact:true}).click();
    await results.waitFor();
    assert.equal(writes[3].body.url,posting);
    assert.ok(!JSON.stringify(writes[3]).includes('?ref=campus'));
    assert.equal(writes[3].body.prepareApplications,false);
    assert.equal('filters' in writes[3].body,false);
    const updateProfile='/api/workspace/profile',findJobs='/api/workspace/operations/jobs.search';
    assert.deepEqual(writes.map(write=>write.path),[updateProfile,findJobs,findJobs,findJobs]);
  } finally {await browser.close();await server.close();}
});

// Browser contract tests. These inject API responses to check retry and
// failure behavior independently of the real signed-plan integration test.
async function outreachEditor(t,handle,hash='outreach'){
  const server=await serve(),browser=await chromium.launch();
  t.after(async()=>{await browser.close();await server.close();});
  const page=await browser.newPage();
  page.setDefaultTimeout(6500);
  await page.addInitScript(()=>sessionStorage.setItem('orbit.web.session.v1','fixture.'+btoa(JSON.stringify({sub:'scope'}))+'.test'));
  await page.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    if(url.origin!==server.base)return route.abort();
    if(!path.startsWith('/api/'))return route.continue();
    const reply=(json,status=200)=>route.fulfill({json,status});
    const result=handle(path,req,reply);
    if(result)return result;
    if(path==='/api/workspace/config')return reply({enabled:true,plannerEnabled:true,outreachPreparationEnabled:true});
    if(path==='/api/auth/config')return reply({accountsEnabled:true});
    if(path==='/api/workspace/profile')return reply({profile:{name:'QA',goal:'',savedGoals:[]}});
    if(path==='/api/me')return reply({account:{email:'qa@example.test',credits:{remaining:100}}});
    if(path.endsWith('/tasks'))return reply({tasks:[]});
    if(path.endsWith('/pending'))return reply({id:null});
    return reply({},404);
  });
  await page.goto(server.base+'/app/#'+hash);
  return page;
}

test('signed scope survives a reload, a plan conflict and a lost create response without downgrading to keywords',async t=>{
  const posts=[],goal='Find alumni in software engineering';
  const signed={requestedAction:'people_research',targetCount:1,query:'NYU engineer',
    qualificationCriteria:[{field:'education',value:'NYU'}]};
  let plans=0;
  const page=await outreachEditor(t,(path,req,reply)=>{
    if(path.endsWith('/plan'))return reply({...signed,planSignature:(++plans===1?'a':'b').repeat(64)});
    if(path.endsWith('/tasks') && req.method()==='POST'){
      posts.push(req.postDataJSON());
      if(posts.length===1)return reply({error:'The plan changed. Prepare a new search plan for this goal.'},409);
      return reply({},503);
    }
  });
  const reviewSearch=async()=>{
    assert.equal(await page.locator('#outreach-goal').inputValue(),goal);
    await reviewOutreach(page);
    await page.getByRole('radio',{name:'Research',exact:true}).check();
  };
  await page.locator('#outreach-goal').fill(goal);
  await reviewSearch();
  const suggest=page.getByRole('button',{name:'Suggest terms from goal',exact:true});
  const submit=page.getByRole('button',{name:'Start research',exact:true});
  const details=page.locator('.search-terms summary');
  assert.equal(await details.evaluate(node=>node.firstChild.textContent),'View task details');
  if(!await suggest.isVisible())await details.click();
  const criteria=page.getByRole('list',{name:'Requested profile criteria',exact:true}).getByRole('listitem');
  await criteria.getByText('School / alumni',{exact:true}).waitFor();
  assert.equal(await criteria.textContent(),'School / alumniNYU');
  assert.equal(plans,1);
  assert.deepEqual(posts,[]);
  await page.reload();
  await reviewSearch();
  assert.equal(plans,1);
  await submit.click();
  await page.getByText(/The plan changed/).waitFor();
  await page.reload();
  await reviewSearch();
  assert.equal(plans,1);
  assert.ok(await submit.isDisabled(),'A rejected plan must be corrected before Start research');
  await page.getByText(/Review your search terms/).waitFor();
  assert.equal(posts.length,1);
  await suggest.click();
  await criteria.getByText('School / alumni',{exact:true}).waitFor();
  assert.equal(await criteria.textContent(),'School / alumniNYU');
  await submit.click();
  await page.getByText(/temporarily unavailable/).waitFor();
  await page.reload();
  await reviewSearch();
  assert.equal(posts.length,2);
  await submit.click();
  await page.getByText(/temporarily unavailable/).waitFor();
  assert.equal(posts.length,3);
  assert.equal(plans,2);
  for(const [i,body] of posts.entries()){
    assert.deepEqual(body,{goal,...signed,requestId:body.requestId,planSignature:(i?'b':'a').repeat(64)});
  }
  assert.notEqual(posts[0].requestId,posts[1].requestId);
  assert.deepEqual(posts[1],posts[2]);
});

test('manual searches explain missing criteria and this composer never authorizes an invitation',async t=>{
  const writes=[];
  const page=await outreachEditor(t,(path,req,reply)=>{
    if(path.endsWith('/plan'))return reply({query:'example',qualificationCriteria:[],planSignature:'c'.repeat(64),
      requestedAction:'linkedin_connection_invite',targetCount:1});
    if(path.endsWith('/tasks') && req.method()==='POST'){writes.push(req.postDataJSON());return reply({},503);}
  });
  await page.locator('#outreach-goal').fill('Find alumni');
  await reviewOutreach(page);
  await page.getByRole('radio',{name:'Research',exact:true}).check();
  const submit=page.getByRole('button',{name:'Start research',exact:true});
  await page.getByText(/This search supports people research/).waitFor();
  if(await submit.isEnabled()){
    await submit.click();
    await page.getByText(/This search supports people research/).waitFor();
  }
  assert.deepEqual(writes,[]);
  await page.getByLabel('Search terms',{exact:true}).fill('NYU engineers');
  await page.locator('.search-terms summary').click();
  await page.getByText(/Custom keywords return unverified profiles/).waitFor();
  await submit.click();
  await page.getByText(/temporarily unavailable/).waitFor();
  assert.deepEqual(writes,[{goal:'Find alumni',query:'NYU engineers',requestId:writes[0].requestId}]);
});

test('Chrome settings retries an unavailable balance and reconciles again on focus',async t=>{
  let reads=0;
  const page=await outreachEditor(t,(path,req,reply)=>{
    if(path!=='/api/me')return;
    if(++reads===2)return reply({},503);
    return reply({account:{email:'qa@example.test',credits:{remaining:reads===1?100:reads===3?95:92}}});
  },'settings/outreach/chrome');
  const balance=label=>page.locator('[data-credits]').filter({hasText:label}).waitFor({state:'attached'});
  await balance('100 credits');
  await page.evaluate(()=>window.dispatchEvent(new Event('orbit:balance-changed')));
  await balance('Check credits');
  await balance('95 credits');
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await balance('92 credits');
  assert.equal(reads,4);
});
