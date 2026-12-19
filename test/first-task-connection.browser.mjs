import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
process.env.SITE_TEST_ROOT='dist-web';
const { serve }=await import('./static-server.mjs');

const origin='https://web-first-preview-staging.up.railway.app';
const extensionId='iklepcigjgjccemdfajanmnkpogbnmma';
const id='a1252400-ab44-4011-a8bf-c4bbad7ca612';
const posting='https://jobs.lever.co/fixture/'+id;
const searchId='b1252400-ab44-4011-a8bf-c4bbad7ca612';
for(const product of ['auto-apply','outreach']){
  test(product+' keeps the first task through login, installation, a failed pairing, reload and reopening',async t=>{
    const server=await serve(), browser=await chromium.launch();
    t.after(async()=>{await browser.close();await server.close();});
    const ctx=await browser.newContext({viewport:{width:1120,height:820}});
    ctx.setDefaultTimeout(6000);
    let page=await ctx.newPage();
    let accountSession=false, installed=false, paired=false, rejectPair=true, linkedin=false, task=null, starts=0, resumes=0;
    const eligible={'auto-apply':true,outreach:true};
    const profile={name:'',goal:'',preferences:'',savedGoals:[]};
    const token='fixture.'+Buffer.from(JSON.stringify({sub:'first-'+product})).toString('base64url')+'.fixture';
    await ctx.exposeFunction('fixtureExtension',type=>{
      if(type==='orbit-installed-ping')return installed?{installed:true,extensionId,orbitApplyPanel:true}:{};
      if(type==='orbit-connect' && installed && !rejectPair){paired=true;return {connected:true};}
      return {error:'Pairing failed'};
    });
    await ctx.addInitScript(()=>{
      window.google={accounts:{id:{initialize(opts){this.login=opts.callback;},renderButton(node){
        const b=document.createElement('button');b.textContent='Use test account';b.onclick=()=>this.login({credential:'fixture'});node.append(b);
      }}}};
      window.chrome??={};
      Object.defineProperty(window.chrome,'runtime',{configurable:true,value:{
        sendMessage(id,message,done){window.fixtureExtension(message.type).then(done);}
      }});
    });
    await ctx.route('**/*',async route=>{
      const url=new URL(route.request().url()), path=url.pathname, req=route.request();
      if(url.origin!==origin)return route.abort();
      if(!path.startsWith('/api/')){
        const response=await fetch(server.base+path);
        return route.fulfill({status:response.status,contentType:response.headers.get('content-type'),body:Buffer.from(await response.arrayBuffer())});
      }
      const json=(body,status=200)=>route.fulfill({json:body,status});
      if(path==='/api/workspace/config')return json({enabled:true,browserSessionEnabled:true,extensionId,
        capabilities:{job_search:{status:'Integrated'},auto_fill:{status:'Integrated'}}});
      if(path==='/api/auth/config')return json({accountsEnabled:true,googleClientId:'fixture'});
      if(path==='/api/auth/google')return json({token});
      if(path==='/api/workspace/browser-session'){
        if(req.method()==='POST')accountSession=true;
        return json({token:accountSession?token:''});
      }
      if(path==='/api/me')return json({account:{email:'alex@example.test'}});
      if(path==='/api/workspace/profile'){
        if(req.method()==='PUT'){const b=req.postDataJSON();Object.assign(profile,{name:b.name,goal:b.goal,preferences:b.preferences});eligible[product]=false;}
        return json({profile,applicationEmail:'',firstRunEligibleByProduct:eligible});
      }
      if(path==='/api/profile/resume')return json({resume:null});
      if(path==='/api/workspace/plan')return json({goal:'Meet a New York University alum in Technology',query:'New York University Technology',
        qualificationCriteria:[{field:'education',value:'New York University'}],planSignature:'f'.repeat(64)});
      if(path==='/api/workspace/tasks' && req.method()==='GET')return json({tasks:task?[task]:[]});
      if(path==='/api/workspace/operations/jobs.search'){
        const body=req.postDataJSON();
        assert.equal(body.prepareApplications,false);
        assert.deepEqual(body.filters,{role:'Product analyst',location:'',limit:1});
        starts++;
        task={id:searchId,kind:'web_job_search',status:'completed',goal:body.goal,jobs:[{url:posting,title:'Product analyst',company:'Example Co'}]};
        return json({task});
      }
      if(path==='/api/workspace/tasks/'+searchId)return json({task});
      if(path==='/api/workspace/operations/application.fill'){
        task={id,searchId,kind:'web_application',goal:'Prepare the Product analyst application',job:{url:posting,title:'Product analyst',company:'Example Co'},status:'paused_attention',stage:'needs_input'};
        return json({task});
      }
      if(path==='/api/workspace/tasks' && req.method()==='POST'){
        starts++;
        const body=req.postDataJSON();assert.ok(!body.prepareOutreach);assert.deepEqual(body.firstResearch,{school:'New York University',industry:'Technology'});
        task={id,goal:body.goal,kind:'web_people_search',stage:'authorization',status:'paused_browser',people:[]};
        return json({task});
      }
      if(path==='/api/workspace/tasks/'+id)return json({task});
      if(path==='/api/workspace/tasks/'+id+'/resume'){
        resumes++;task.status='running';task.stage='searching';return json({task});
      }
      if(path==='/api/extension-beta/state')return json({status:paired?'Connected':'Stopped',browserReady:linkedin,agentReady:true,authorizedTabs:{linkedin:linkedin?1:0}});
      if(path==='/api/extension-beta/offers')return json({code:'fixture-code'});
      return json({error:'Unknown fixture endpoint'},404);
    });
    const capture=async suffix=>{
      if(!process.env.ORBIT_FIRST_TASK_SHOTS)return;
      await mkdir(process.env.ORBIT_FIRST_TASK_SHOTS,{recursive:true});
      await page.screenshot({path:join(process.env.ORBIT_FIRST_TASK_SHOTS,product+'-'+suffix+'.png'),animations:'disabled'});
    };
    const button=name=>page.getByRole('button',{name,exact:true});
    await page.goto(origin+'/app/'+(product==='auto-apply'?'#choose':'#start/outreach'));
    await button('Use test account').click();
    if(product==='auto-apply'){
      await page.getByLabel('Field or job title').fill('Product analyst');
      await page.getByLabel('Your school (optional)').fill('New York University');
      await capture('first-task');
      await button('Find my first opportunity').click();
      await page.getByRole('heading',{name:'Job search results'}).waitFor();
      await button('Find New York University alumni here').waitFor();
      await capture('first-result');
      assert.equal(await page.locator('.platform-guide').count(),0);
      await button('Prepare application').click();
      await page.getByRole('link',{name:'Chrome connection'}).waitFor();
      assert.equal(await page.locator('.platform-guide').count(),0);
      await page.getByRole('link',{name:'Chrome connection'}).click();
    }else{
      await page.getByLabel('Field or job title').fill('Technology');
      await page.getByLabel('Your school',{exact:true}).fill('New York University');
      await capture('first-task');
      await button('Find alumni at New York University').click();
      await page.getByRole('link',{name:'Review your browser connection'}).click();
    }
    const originalGoal=task.goal;
    await page.getByRole('link',{name:'Download Orbit for Chrome'}).waitFor();
    assert.equal(await page.locator('.platform-guide').count(),0);
    await capture('install');
    await page.reload();
    await page.getByText(originalGoal,{exact:true}).waitFor();
    installed=true;
    await button('Refresh connection').click();await button('Connect extension').click();
    await page.getByRole('alert').filter({hasText:'Chrome could not complete'}).waitFor();
    rejectPair=false;
    await button('Connect extension').click();
    await page.getByText('A Chrome extension is connected to this Orbit account.',{exact:true}).waitFor();
    if(product==='outreach'){
      await page.getByRole('link',{name:'Open LinkedIn in a new tab'}).waitFor();
      linkedin=true;await button('Refresh connection').click();
      await page.getByText('Ready · LinkedIn tab authorized',{exact:true}).waitFor();
      await capture('connected');
      linkedin=false; // Grant was lost after the last successful check.
      await button('Continue this search').click();
      await page.getByText(/Use this LinkedIn tab/).waitFor();
      assert.equal(resumes,0);
      linkedin=true;await button('Refresh connection').click();
      await button('Continue this search').click();
      await page.getByRole('heading',{name:'Searching',exact:true}).waitFor();
    }else{
      await page.getByRole('link',{name:'Open employer form'}).waitFor();
      await capture('connected');
      await page.getByRole('link',{name:'Return to this task'}).click();
      await page.getByRole('button',{name:'Check authorized form'}).waitFor();
      await page.getByText(/Chrome connected\. Select this employer form/).waitFor();
    }
    await page.close();page=await ctx.newPage();await page.goto(origin+'/app/');
    await page.getByText(originalGoal,{exact:true}).waitFor();
    assert.equal(new URL(page.url()).hash,'#task/'+id);
    assert.equal(starts,1);assert.equal(resumes,product==='outreach'?1:0);
    await capture('resumed');
  });
}
