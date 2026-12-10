import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
process.env.SITE_TEST_ROOT='dist-web';
const {serve}=await import('./static-server.mjs');

test('Orbit Script starts only on Detect, sends a frame, puts answer first, reuses sharing and preserves saved script',async()=>{
  const server=await serve(),browser=await chromium.launch();
  let requests=0;const frames=[];
  const token='fixture.'+Buffer.from(JSON.stringify({sub:'alice'})).toString('base64url')+'.test';
  try {
    const page=await browser.newPage();page.setDefaultTimeout(10000);
    await page.addInitScript(token=>{
      sessionStorage.setItem('orbit.web.session.v1',token);
      // Headless fallback uses the same DOM as the native floating window.
      Object.defineProperty(window,'documentPictureInPicture',{configurable:true,value:undefined});
      window.testCaptureCount=0;window.testTracks=[];
      Object.defineProperty(navigator.mediaDevices,'getDisplayMedia',{configurable:true,value:async options=>{
        window.testCaptureCount++;
        if(options.audio!==false)throw Error('Unexpected audio request');
        const canvas=document.createElement('canvas');canvas.width=800;canvas.height=500;
        const ctx=canvas.getContext('2d');let current='What is a DCF?';
        function paint(){ctx.fillStyle='white';ctx.fillRect(0,0,800,500);ctx.fillStyle='black';ctx.font='28px sans-serif';ctx.fillText(current,30,80);}
        paint();window.setPracticeQuestion=value=>{current=value;paint();};
        const stream=canvas.captureStream(10);window.testTracks=stream.getTracks();
        const timer=setInterval(()=>{if(stream.getTracks().every(t=>t.readyState==='ended')){clearInterval(timer);return;}paint();stream.getVideoTracks()[0]?.requestFrame?.();},100);
        return stream;
      }});
    },token);
    await page.route('**/api/**',async route=>{
      const req=route.request(),path=new URL(req.url()).pathname;
      const respond=(json,status=200)=>route.fulfill({status,json});
      if(path.endsWith('/workspace/config'))return respond({enabled:true});
      if(path.endsWith('/auth/config'))return respond({accountsEnabled:true});
      if(path.endsWith('/api/me'))return respond({account:{email:'alice@example.test'}});
      if(path.endsWith('/workspace/profile'))return respond({profile:{name:'Alice'}});
      if(path.endsWith('/workspace/interview/config'))return respond({enabled:true,creditsPerAnswer:0});
      if(path.endsWith('/workspace/prompter'))return respond({script:{text:'Saved practice notes',version:1}});
      if(path.endsWith('/workspace/interview/coach')){
        requests++;const body=req.postDataJSON();
        await new Promise(resolve=>setTimeout(resolve,400));
        assert.equal(body.permission,true);assert.equal(body.mode,'practice');
        assert.match(body.image,/^data:image\/jpeg;base64,/);assert.equal(body.question,undefined);
        frames.push(body.image);
        if(requests===3){assert.equal(body.answerStyle,'outline');assert.equal(body.styleExample,'First, state the main concept.');return respond({question:'Walk me through your resume.',bullets:['Education','Relevant experience','Role fit'],answer:'Education\nRelevant experience\nRole fit',answerStyle:'outline',missingFacts:[],resumeStatus:'used'});}
        if(requests===2)return respond({question:'Walk me through your resume.',bullets:[],answer:'Start with your actual education and experience.',missingFacts:[],resumeStatus:'used'});
        return respond({question:'What is a DCF?',bullets:[],answer:'Discount projected cash flows and terminal value at WACC.\n\n'+('A longer practice response explains the operating assumptions, reinvestment, discount rate and terminal value. '.repeat(12))+'\n\nFinal sentence of the answer.',missingFacts:[],resumeStatus:'used'});
      }
      return respond({},404);
    });
    await page.goto(server.base+'/app/#script');
    await page.getByLabel('Interview script',{exact:true}).waitFor();
    await page.getByRole('link',{name:'Script Copilot',exact:true}).click();
    const panel=page.getByRole('complementary',{name:'Script Copilot'});
    await panel.waitFor();
    assert.equal(new URL(page.url()).hash,'#script');
    await panel.getByText('Ready',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>window.testCaptureCount),0);
    assert.equal(requests,0);
    assert.equal(await panel.getByText('Context & options',{exact:true}).count(),0);
    assert.equal(await panel.getByText('Practice questions',{exact:true}).count(),0);
    await panel.getByText('GET STARTED · 1/3',{exact:true}).waitFor();
    await panel.getByRole('button',{name:'Next →',exact:true}).click();
    await panel.getByText('Get a practice answer',{exact:true}).waitFor();
    await panel.getByRole('button',{name:'Back',exact:true}).click();
    assert.equal(await panel.getByRole('button',{name:'Share screen',exact:true}).isVisible(),true);
    assert.equal(requests,0,'Tutorial must not trigger capture or AI');
    await panel.getByRole('button',{name:'Share screen',exact:true}).click();
    await panel.getByText('Screen shared. Show a question, then Detect.',{exact:true}).waitFor();
    assert.equal(requests,0,'Sharing alone must not generate an answer');
    const detect=panel.getByRole('button',{name:'Detect question',exact:true});
    assert.equal(await detect.getAttribute('aria-keyshortcuts'),'D');
    assert.equal(await detect.locator('kbd').innerText(),'D');
    await detect.click();
    const loading=panel.getByRole('button',{name:'Detecting…',exact:true});
    await loading.waitFor();
    assert.ok(await loading.isDisabled());
    assert.ok(await loading.locator('.script-orbit-spinner').isVisible());
    await panel.getByRole('region',{name:'Generated answer'}).focus();
    await page.keyboard.press('d');
    await panel.getByText('Discount projected cash flows and terminal value at WACC.',{exact:true}).waitFor();
    const answerRegion=panel.getByRole('region',{name:'Generated answer'});
    // The native window uses the same view, with only the browser's title bar.
    const topLayout=await answerRegion.evaluate(node=>{
      const view=node.closest('.orbit-script-mini');
      const parent=view.parentNode,next=view.nextSibling;
      const shell=document.createElement('div');shell.className='orbit-script-pip';shell.style.cssText='position:fixed;top:0;left:0;width:350px;height:340px';
      document.body.append(shell);shell.append(view);
      try{
        const top=node.getBoundingClientRect().top-shell.getBoundingClientRect().top;
        return {top,header:getComputedStyle(view.querySelector('.script-head')).display,helpInControls:!!view.querySelector('.script-controls .script-help')};
      }finally{parent.insertBefore(view,next);shell.remove();}
    });
    assert.equal(topLayout.header,'none');
    assert.ok(topLayout.top<=6,'Answer must start near the top of the native window');
    assert.equal(topLayout.helpInControls,true);

    const scrollState=await answerRegion.evaluate(node=>({
      height:node.clientHeight,scrollHeight:node.scrollHeight,top:node.scrollTop
    }));
    assert.ok(scrollState.height>0&&scrollState.scrollHeight>scrollState.height,'Long answers must overflow the answer region');
    const controlsBefore=await detect.boundingBox();
    await answerRegion.evaluate(node=>{node.scrollTop=node.scrollHeight;});
    assert.ok(await answerRegion.evaluate(node=>node.scrollTop>0&&Math.abs(node.scrollHeight-node.clientHeight-node.scrollTop)<2),'Full answer must be reachable');
    assert.deepEqual(await detect.boundingBox(),controlsBefore,'Detect button must stay fixed when scrolling');
    assert.ok(await answerRegion.getByText('Final sentence of the answer.',{exact:true}).isVisible());

    assert.equal(requests,1);
    assert.equal(await detect.locator('.script-orbit-spinner').isVisible(),false);
    assert.equal(await page.evaluate(()=>window.testCaptureCount),1);
    assert.ok(await panel.locator('.script-answer').evaluate(node=>node.getBoundingClientRect().top<node.parentElement.querySelector('.script-controls').getBoundingClientRect().top));
    await page.evaluate(()=>window.setPracticeQuestion('Walk me through your resume.'));
    await answerRegion.focus();
    await page.keyboard.press('d');
    await panel.getByText('Start with your actual education and experience.',{exact:true}).waitFor();
    assert.equal(await answerRegion.evaluate(node=>node.scrollTop),0,'New answers reset to the top');
    assert.equal(requests,2);
    assert.notEqual(frames[0],frames[1],'The second request must carry a different screen frame.');
    assert.equal(await panel.getByText('What is a DCF?',{exact:true}).count(),0);
    assert.equal(await page.evaluate(()=>window.testCaptureCount),1);
    await panel.getByRole('button',{name:'Stop sharing',exact:true}).click();
    assert.equal(await page.evaluate(()=>window.testTracks.every(t=>t.readyState==='ended')),true);
    await panel.getByRole('button',{name:'Share screen',exact:true}).click();
    await panel.getByText('Screen shared. Show a question, then Detect.',{exact:true}).waitFor();
    assert.equal(requests,2);
    await panel.getByRole('button',{name:'Answer style',exact:true}).click();
    await panel.getByRole('combobox',{name:'Answer format'}).selectOption('outline');
    await panel.getByLabel('Upload example',{exact:true}).setInputFiles({name:'sample.txt',mimeType:'text/plain',buffer:Buffer.from('First, state the main concept.')});
    await panel.getByText('Example loaded. Click Save to apply.').waitFor();
    await panel.getByRole('button',{name:'Save',exact:true}).click();
    await panel.getByRole('button',{name:'Detect question',exact:true}).click();
    await panel.locator('.script-outline li').first().waitFor();
    assert.equal(await panel.locator('.script-outline li').count(),3);
    await page.waitForFunction(()=>document.querySelector('.script-status')?.textContent?.includes('Based on your saved resume.'));
    await panel.getByRole('button',{name:'Close Script Copilot',exact:true}).click();
    assert.equal(await panel.count(),0);
    await page.keyboard.press('d');
    assert.equal(requests,3,'D outside Copilot must not call the coach');
    assert.equal(await page.evaluate(()=>window.testTracks.every(t=>t.readyState==='ended')),true);
    assert.equal(await page.getByLabel('Interview script',{exact:true}).inputValue(),'Saved practice notes');
  } finally {await browser.close();await server.close();}
});
