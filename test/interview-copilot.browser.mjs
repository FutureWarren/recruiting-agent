import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
process.env.SITE_TEST_ROOT='dist-web';
const {serve}=await import('./static-server.mjs');

test('Interview Copilot requires consent, generates a grounded mock response, and preserves Script Prompter',async()=>{
  const server=await serve(),browser=await chromium.launch();
  let requests=0;
  const token='fixture.'+Buffer.from(JSON.stringify({sub:'alice'})).toString('base64url')+'.test';
  try {
    const page=await browser.newPage();page.setDefaultTimeout(10000);
    await page.addInitScript(token=>sessionStorage.setItem('orbit.web.session.v1',token),token);
    await page.route('**/api/**',async route=>{
      const req=route.request(),path=new URL(req.url()).pathname;
      const respond=(json,status=200)=>route.fulfill({status,json});
      if(path.endsWith('/workspace/config'))return respond({enabled:true});
      if(path.endsWith('/auth/config'))return respond({accountsEnabled:true});
      if(path.endsWith('/api/me'))return respond({account:{email:'alice@example.test'}});
      if(path.endsWith('/workspace/profile'))return respond({profile:{name:'Alice'}});
      if(path.endsWith('/profile/resume'))return respond({resume:{filename:'Alice.pdf'}});
      if(path.endsWith('/workspace/interview/config'))return respond({enabled:true,creditsPerAnswer:0});
      if(path.endsWith('/workspace/prompter'))return respond({script:{text:'Saved practice notes',version:1}});
      if(path.endsWith('/workspace/interview/coach')){
        requests++;const body=req.postDataJSON();
        assert.equal(body.permission,true);assert.equal(body.mode,'practice');
        assert.equal(body.company,'Example Capital');assert.equal(body.role,'Analyst');
        assert.ok(body.question);assert.equal(body.image,undefined);
        return respond({question:body.question,bullets:['Connect your real analytical experience.'],answer:'Discuss a real project.',missingFacts:['Give a genuine result.'],resumeStatus:'used'});
      }
      return respond({},404);
    });
    await page.goto(server.base+'/app/#script');
    await page.getByLabel('Interview script',{exact:true}).waitFor();
    await page.getByRole('link',{name:'Interview script',exact:true}).click();
    await page.getByRole('complementary',{name:'Orbit Script'}).waitFor();
    assert.equal(new URL(page.url()).hash,'#script');
    await page.getByText('Ready to detect.',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Start detection',exact:true}).isDisabled(),false);
    await page.getByText('Context & options',{exact:true}).click();
    await page.getByText('Practice questions',{exact:true}).click();
    assert.equal(await page.getByRole('button',{name:'Next mock question'}).isDisabled(),true);
    assert.equal(requests,0);
    await page.getByLabel('Company (optional)',{exact:true}).fill('Example Capital');
    await page.getByLabel('Role (optional)',{exact:true}).fill('Analyst');
    await page.getByLabel(/I am practicing or AI assistance/).check();
    await page.getByRole('button',{name:'Next mock question'}).click();
    await page.getByText('Discuss a real project.',{exact:true}).waitFor();
    assert.equal(requests,1);
    await page.getByText('Grounded in your saved resume and profile.',{exact:true}).waitFor();
    await page.getByLabel(/I am practicing or AI assistance/).uncheck();
    assert.equal(await page.getByRole('button',{name:'Generate practice response'}).isDisabled(),true);
    await page.getByText('Your answer will appear here.',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Close Orbit Script',exact:true}).click();
    assert.equal(await page.getByRole('complementary',{name:'Orbit Script'}).count(),0);
    await page.getByLabel('Interview script',{exact:true}).waitFor();
    assert.equal(await page.getByLabel('Interview script',{exact:true}).inputValue(),'Saved practice notes');
  } finally {await browser.close();await server.close();}
});
