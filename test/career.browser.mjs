import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
process.env.SITE_TEST_ROOT='dist-web';
const {serve}=await import('./static-server.mjs');
test('the web desk runs a batch, shows distinct receipts, resumes after refresh, then opens the referral draft',async()=>{
  const server=await serve(),browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844}});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(server.base+'/app/demo/');
    await page.getByRole('button',{name:'Find jobs',exact:true}).click();
    await page.getByRole('checkbox').first().waitFor();
    assert.equal(await page.getByRole('checkbox').count(),3);
    await page.getByRole('checkbox').last().uncheck();
    await page.getByRole('button',{name:'Apply to selected'}).click();
    await page.getByText('Employer receipt confirmed',{exact:true}).waitFor();
    await page.getByText('Needs your attention',{exact:true}).waitFor();
    await page.reload();
    const referral=page.getByRole('button',{name:'Find a referral contact'});
    await referral.waitFor();
    assert.equal(await referral.count(),1);
    await page.getByRole('button',{name:'Find a referral contact'}).click();
    await page.getByRole('heading',{name:'Draft for review'}).waitFor();assert.deepEqual(errors,[]);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  }finally{await browser.close();await server.close();}
});

test('signed-in web uses authenticated APIs, receives a browser receipt and starts a role-specific networking task',async()=>{
  const server=await serve(),browser=await chromium.launch({headless:true});
  const owner='student-fixture',email='student@example.test',device='e1111111-1111-4111-8111-111111111111';
  const id='a1111111-1111-4111-8111-111111111111',task='b1111111-1111-4111-8111-111111111111';
  const url='https://jobs.lever.co/mtspartners/01111111-1111-4111-8111-111111111111/apply';
  const token='fixture.'+Buffer.from(JSON.stringify({sub:owner})).toString('base64url')+'.signature';
  let job,referral,writes=0;
  try{
    const page=await browser.newPage();page.setDefaultTimeout(10000);
    await page.addInitScript(({token,email,device})=>{
      sessionStorage.setItem('orbit.web.session.v1',token);
      window.addEventListener('message',e=>{
        const m=e.data;if(m?.channel!=='orbit.apply.request.v1')return;
        let result={device};
        if(m.action==='open'){if(m.payload.email!==email)throw Error('Wrong applicant');sessionStorage.setItem('desk.report',m.payload.jobs[0].id);result={opened:true};}
        if(m.action==='read'){const id=sessionStorage.getItem('desk.report');result={reports:id?[{id,at:42,state:'confirmed'}]:[]};}
        window.postMessage({channel:'orbit.apply.response.v1',key:m.key,result},location.origin);
      });
    },{token,email,device});
    await page.route('**/api/**',async route=>{
      const req=route.request(),path=new URL(req.url()).pathname,method=req.method(),body=req.postDataJSON();
      const respond=(json,status=200)=>route.fulfill({status,json});
      if(path==='/api/workspace/config')return respond({enabled:true,plannerEnabled:false,outreachPreparationEnabled:false});
      if(path==='/api/auth/config')return respond({accountsEnabled:true});
      if(req.headers()['authorization']!=='Bearer '+token)return respond({error:'Authentication required'},401);
      if(path==='/api/me')return respond({account:{email}});
      if(path==='/api/workspace/profile')return respond({profile:{name:'Jordan',goal:'Work in finance'}});
      if(path.includes('/lever-posting/'))return respond({title:'Investment Banking Intern',location:'New York'});
      if(path==='/api/workspace/applications'&&method==='GET')return respond({jobs:job?[job]:[]});
      if(path==='/api/workspace/applications'&&method==='POST'){
        assert.equal(body.jobs[0].title,'Investment Banking Intern');
        job={...body.jobs[0],id,state:'saved',brief:body.brief};writes++;return respond({jobs:[job]});
      }
      if(path.endsWith('/applications/claim')){assert.deepEqual(body,{device,ids:[id]});job.state='assigned';return respond({claimed:true});}
      if(path.endsWith('/applications/receipts')){assert.equal(body.device,device);assert.equal(body.reports[0].id,id);job.state=body.reports[0].state;return respond({ok:true});}
      if(path==='/api/workspace/tasks' && method==='POST'){referral=body;return respond({task:{id:task}});}
      return respond({error:'unused fixture'},404);
    });
    await page.goto(server.base+'/app/');await page.getByLabel('Job link or recruiting goal').fill(url);
    await page.getByRole('button',{name:'Find jobs',exact:true}).click();
    await page.getByRole('button',{name:'Apply to selected'}).click();
    await page.getByText('Employer receipt confirmed',{exact:true}).waitFor();
    await page.reload();await page.getByRole('button',{name:'Find a referral contact'}).click();
    await page.waitForURL('**/#task/'+task);
    assert.equal(writes,1);assert.match(referral.goal,/MTS Partners/);assert.match(referral.goal,/Investment Banking Intern/);
  }finally{await browser.close();await server.close();}
});
