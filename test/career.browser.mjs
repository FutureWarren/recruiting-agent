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
    assert.equal(await page.getByRole('button',{name:'Find a referral contact'}).count().then(async n=>{if(!n)await page.getByRole('button',{name:'Find a referral contact'}).waitFor();return page.getByRole('button',{name:'Find a referral contact'}).count()}),1);
    await page.getByRole('button',{name:'Find a referral contact'}).click();
    await page.getByRole('heading',{name:'Draft for review'}).waitFor();assert.deepEqual(errors,[]);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  }finally{await browser.close();await server.close();}
});
