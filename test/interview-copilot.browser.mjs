import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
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
      sessionStorage.setItem('orbit.web.session.v1',token);localStorage.setItem('orbit.web.script-copilot.tutorial.v2.alice','1');
      // Headless fallback uses the same DOM as the native floating window.
      Object.defineProperty(window,'documentPictureInPicture',{configurable:true,value:undefined});
      window.testCaptureCount=0;window.testTracks=[];
      Object.defineProperty(navigator.mediaDevices,'getDisplayMedia',{configurable:true,value:async options=>{
        window.testCaptureCount++;
        if(options.audio!==false || options.video?.displaySurface!=='monitor')throw Error('Unexpected request');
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
    await page.getByRole('link',{name:'HireVue',exact:true}).click();
    const panel=page.getByRole('complementary',{name:'HireVue'});
    await panel.waitFor();
    assert.equal(new URL(page.url()).hash,'#script');
    await panel.getByText('Ready',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>window.testCaptureCount),0);
    assert.equal(requests,0);
    assert.equal(await panel.getByText('Context & options',{exact:true}).count(),0);
    assert.equal(await panel.getByText('Practice questions',{exact:true}).count(),0);
    assert.equal(await panel.getByRole('button',{name:'Share screen',exact:true}).isVisible(),true);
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
    await panel.getByText('Loaded. Click Save to use it.').waitFor();
    await panel.getByRole('button',{name:'Save',exact:true}).click();
    await panel.getByRole('button',{name:'Detect question',exact:true}).click();
    await panel.locator('.script-outline li').first().waitFor();
    assert.equal(await panel.locator('.script-outline li').count(),3);
    await page.waitForFunction(()=>document.querySelector('.script-status')?.textContent?.includes('Built on your résumé.'));
    await panel.getByRole('button',{name:'Close HireVue',exact:true}).click();
    assert.equal(await panel.count(),0);
    await page.keyboard.press('d');
    assert.equal(requests,3,'D outside Copilot must not call the coach');
    assert.equal(await page.evaluate(()=>window.testTracks.every(t=>t.readyState==='ended')),true);
    assert.equal(await page.getByLabel('Interview script',{exact:true}).inputValue(),'Saved practice notes');
  } finally {await browser.close();await server.close();}
});

test('Website Text and consented microphone Voice reuse the same coach and release the microphone',async()=>{
  const server=await serve(),browser=await chromium.launch({args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
  const token='fixture.'+Buffer.from(JSON.stringify({sub:'alice'})).toString('base64url')+'.test';
  let starts=0,chunks=0,stops=0;const coached=[];
  const sessionId='11111111-1111-4111-8111-111111111111';
  try{
    const context=await browser.newContext({permissions:['microphone']});
    const page=await context.newPage();page.setDefaultTimeout(15000);
    await page.addInitScript(token=>{
      sessionStorage.setItem('orbit.web.session.v1',token);localStorage.setItem('orbit.web.script-copilot.tutorial.v2.alice','1');
      Object.defineProperty(window,'documentPictureInPicture',{configurable:true,value:undefined});
      const getUserMedia=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      window.voiceTracks=[];window.voiceCaptures=0;
      Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async constraints=>{
        const stream=await getUserMedia(constraints);
        window.voiceCaptures++;window.voiceTracks=stream.getTracks();return stream;
      }});
      Object.defineProperty(navigator.mediaDevices,'getDisplayMedia',{configurable:true,value:async()=>{throw Error('Voice and Text must not capture screens');}});
    },token);
    await page.route('**/api/**',async route=>{
      const req=route.request(),path=new URL(req.url()).pathname;
      const respond=(json,status=200)=>route.fulfill({status,json});
      if(path.endsWith('/workspace/config'))return respond({enabled:true});
      if(path.endsWith('/auth/config'))return respond({accountsEnabled:true});
      if(path.endsWith('/api/me'))return respond({account:{email:'alice@example.test'}});
      if(path.endsWith('/workspace/profile'))return respond({profile:{name:'Alice'}});
      if(path.endsWith('/workspace/interview/config'))return respond({enabled:true,creditsPerAnswer:0});
      if(path.endsWith('/workspace/interview/voice/config'))return respond({enabled:true});
      if(path.endsWith('/workspace/prompter'))return respond({script:{text:'Saved practice notes',version:1}});
      if(path.endsWith('/workspace/interview/voice/start')){
        starts++;assert.deepEqual(req.postDataJSON(),{mode:'practice',permission:true});return respond({sessionId});
      }
      if(path.endsWith('/workspace/interview/voice/chunk')){
        chunks++;const body=req.postDataJSON();assert.equal(body.sessionId,sessionId);
        const bytes=Buffer.from(body.audio,'base64');assert.ok(bytes.length>=6400&&bytes.length<=25600&&bytes.length%2===0);
        if(chunks===1)return respond({complete:false,partial:'What is',transcript:''});
        return respond({complete:true,partial:'',transcript:'What is WACC?'});
      }
      if(path.endsWith('/workspace/interview/voice/stop')){
        stops++;assert.equal(req.postDataJSON().sessionId,sessionId);return respond({stopped:true});
      }
      if(path.endsWith('/workspace/interview/coach')){
        const body=req.postDataJSON();coached.push(body);assert.equal(body.permission,true);
        assert.equal(body.image,undefined);
        const question=body.voiceTranscript||body.question;
        return respond({question,answer:body.voiceTranscript?'WACC is the weighted average cost of capital.':'A DCF discounts future cash flows.',bullets:[],missingFacts:[],resumeStatus:'used'});
      }
      return respond({},404);
    });
    await page.goto(server.base+'/app/#script');
    await page.getByRole('link',{name:'HireVue',exact:true}).click();
    const panel=page.getByRole('complementary',{name:'HireVue'});
    await panel.getByText('Ready',{exact:true}).waitFor();
    await panel.getByRole('button',{name:'Text',exact:true}).click();
    const typed=panel.getByRole('textbox',{name:'Interview question'});
    await typed.fill('What is DCF?');
    await typed.press('Shift+Enter');
    assert.equal(await typed.inputValue(),'What is DCF?\n');
    assert.equal(coached.length,0);
    await typed.press('Enter');
    await panel.getByText('A DCF discounts future cash flows.',{exact:true}).waitFor();
    assert.equal(coached[0].question,'What is DCF?');
    assert.equal(await page.evaluate(()=>window.voiceCaptures),0);
    await panel.getByRole('button',{name:'Voice',exact:true}).click();
    const start=panel.getByRole('button',{name:'Start listening',exact:true});
    assert.equal(starts,0);
    assert.equal(await panel.getByRole('checkbox').count(),0,'Voice needs no consent checkbox');
    await start.click();
    await panel.getByText('WACC is the weighted average cost of capital.',{exact:true}).waitFor();
    assert.equal(coached[1].voiceTranscript,'What is WACC?');
    assert.equal(coached[1].question,undefined);
    assert.equal(starts,1);assert.ok(chunks>=2);assert.equal(stops,1);
    assert.equal(await page.evaluate(()=>window.voiceTracks.every(t=>t.readyState==='ended')),true);
    await panel.getByRole('button',{name:'Close HireVue',exact:true}).click();
    assert.equal(await panel.count(),0);
  }finally{await browser.close();await server.close();}
});

test('Copilot can retry setup, reach saved notes and render the native floating controls before capture',async()=>{
  const server=await serve(),browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:1200,height:800}});
    page.setDefaultTimeout(6000);
    const token='fixture.'+Buffer.from(JSON.stringify({sub:'practice-member'})).toString('base64url')+'.test';
    await page.addInitScript(token=>{sessionStorage.setItem('orbit.web.session.v1',token);localStorage.setItem('orbit.web.script-copilot.tutorial.v2.practice-member','1');},token);
    let requests=0,coachCalls=0;
    await page.route('**/api/**',route=>{
      const path=new URL(route.request().url()).pathname;
      const reply=json=>route.fulfill({json});
      if(path.endsWith('/workspace/config'))return reply({enabled:true});
      if(path.endsWith('/auth/config'))return reply({accountsEnabled:true});
      if(path.endsWith('/api/me'))return reply({account:{email:'practice@example.test'}});
      if(path.endsWith('/workspace/profile'))return reply({profile:{name:'Alex'}});
      if(path.endsWith('/workspace/interview/config'))return reply({enabled:++requests>1,creditsPerAnswer:0});
      if(path.endsWith('/workspace/interview/voice/config'))return reply({enabled:false});
      if(path.endsWith('/workspace/prompter'))return reply({script:{text:'My own notes',version:1}});
      if(path.endsWith('/workspace/interview/coach'))coachCalls++;
      return route.fulfill({json:{},status:404});
    });
    // Where Chrome has no floating windows, the same view stands on the page.
    await page.addInitScript(()=>{window.floating=window.documentPictureInPicture;Object.defineProperty(window,'documentPictureInPicture',{value:undefined,configurable:true});});
    await page.goto(server.base+'/app/#prompter');
    const practice=page.getByRole('region',{name:'HireVue',exact:true});
    const retry=practice.getByRole('button',{name:'Retry',exact:true});
    await retry.waitFor();
    assert.ok(await practice.getByRole('button',{name:'Share screen'}).isDisabled());
    await retry.click();
    await practice.getByText('Ready',{exact:true}).waitFor();
    assert.ok(!await retry.isVisible());
    await practice.getByRole('button',{name:'Answer style'}).click();
    await page.keyboard.press('Escape');
    assert.ok(!await practice.getByLabel('Answer format').isVisible());
    await practice.getByRole('link',{name:'Script Prompter'}).click();
    assert.equal(await page.getByLabel('Interview script',{exact:true}).inputValue(),'My own notes');
    await page.evaluate(()=>Object.defineProperty(window,'documentPictureInPicture',{value:window.floating,configurable:true}));
    if(await page.evaluate(()=>Boolean(window.documentPictureInPicture))){
      const opened=page.context().waitForEvent('page',{timeout:6000});
      await page.getByRole('link',{name:'HireVue',exact:true}).click();
      const pip=await opened;
      await pip.setViewportSize({width:390,height:490});
      await pip.getByRole('button',{name:'Share screen'}).waitFor({timeout:6000});
      await page.waitForFunction(()=>localStorage.getItem('orbit.web.hirevue-size.v1')==='[390,490]',null,{timeout:4000});
      for(const [width,height] of [[240,520],[240,240],[240,90]]){
        await pip.setViewportSize({width,height});
        assert.ok(await pip.getByRole('button',{name:'Share screen'}).isVisible());
        assert.ok(await pip.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      }
      await pip.setViewportSize({width:390,height:490});
      await pip.getByRole('button',{name:'Share screen'}).waitFor({timeout:6000});
      assert.equal(await pip.locator('.script-head').isVisible(),false);
      assert.equal(await pip.locator('.script-modes').evaluate(node=>getComputedStyle(node).display),'grid');
      await pip.getByRole('button',{name:'Text',exact:true}).click();
      assert.ok(await pip.getByLabel('Interview question').isVisible());
      assert.ok(await pip.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await pip.close();
    }
    assert.equal(coachCalls,0);
  }finally{await browser.close();await server.close();}
});

test('The first HireVue click opens a sample interview and each step waits for the real click in the floating window',async()=>{
  // Chrome's own picker answers with the tab of this name, so the frames are really those of the sample page.
  const server=await serve(),browser=await chromium.launch({channel:'chromium',args:['--auto-select-tab-capture-source-by-title=Try HireVue']});
  const token='fixture.'+Buffer.from(JSON.stringify({sub:'new-member'})).toString('base64url')+'.test',shot=process.env.LESSON_SHOT;
  try{
    const context=await browser.newContext({viewport:{width:1304,height:900}}),page=await context.newPage(),coached=[],errors=[];let unseen=true;
    page.setDefaultTimeout(8000);page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(token=>{
      sessionStorage.setItem('orbit.web.session.v1',token);
      // Orbit asks for the entire screen. A test machine shares this one tab instead.
      const media=navigator.mediaDevices,share=media.getDisplayMedia.bind(media);
      media.getDisplayMedia=options=>{window.asked=options;return share({video:{displaySurface:'browser'},audio:false,selfBrowserSurface:'include'});};
    },token);
    await page.route('**/api/**',route=>{
      const path=new URL(route.request().url()).pathname,reply=json=>route.fulfill({json});
      if(path.endsWith('/workspace/config'))return reply({enabled:true});
      if(path.endsWith('/auth/config'))return reply({accountsEnabled:true});
      if(path.endsWith('/api/me'))return reply({account:{email:'new@example.test'}});
      if(path.endsWith('/workspace/profile'))return reply({profile:{name:'Alex'}});
      if(path.endsWith('/workspace/interview/config'))return reply({enabled:true,creditsPerAnswer:0});
      if(path.endsWith('/workspace/interview/voice/config'))return reply({enabled:true});
      if(path.endsWith('/workspace/prompter'))return reply({script:{text:'My own notes',version:1}});
      if(path.endsWith('/workspace/interview/coach')){
        const body=route.request().postDataJSON();coached.push(body);
        if(unseen){unseen=false;return reply({question:'',answer:''});}
        return reply({question:'Tell me about a time you worked with a team under a tight deadline.',answer:body.revise?'Short: we split the work and shipped on time.':'Last spring my team had two days to finish a valuation. I split the model into three parts and we met every evening.',bullets:[],missingFacts:[],targetSeconds:60,resumeStatus:'used'});
      }
      return route.fulfill({json:{},status:404});
    });
    await page.goto(server.base+'/app/#script');await page.getByLabel('Interview script',{exact:true}).waitFor();
    const opened=context.waitForEvent('page');
    await page.getByRole('link',{name:'HireVue',exact:true}).click();
    const pip=await opened;pip.setDefaultTimeout(8000);await pip.setViewportSize({width:400,height:600});
    await page.getByRole('heading',{name:'Try HireVue'}).waitFor();
    const steps=page.getByRole('region',{name:'Tutorial'}).getByRole('listitem'),states=()=>steps.evaluateAll(nodes=>nodes.map(node=>node.dataset.state));
    const until=async wanted=>{for(let i=0;i<60 && JSON.stringify(await states())!==JSON.stringify(wanted);i++)await page.waitForTimeout(100);assert.deepEqual(await states(),wanted);};
    const both=async name=>{if(!shot)return;await page.screenshot({path:shot+'-'+name+'-page.png'});await pip.screenshot({path:shot+'-'+name+'-window.png'});};
    await until(['now','next','next']);await pip.getByText('1 of 3',{exact:false}).waitFor();await pip.getByText('Ready',{exact:true}).waitFor();await both('1');
    assert.equal(await pip.locator('.script-lesson-target').innerText(),'Share screen');
    assert.equal(coached.length,0);
    await pip.getByRole('button',{name:'Share screen'}).click();
    await until(['done','now','next']);assert.equal(coached.length,0);await both('2');
    const asked=await page.evaluate(()=>window.asked);assert.equal(asked.video.displaySurface,'monitor');assert.equal(asked.selfBrowserSurface,'exclude');
    // Only one tab was shared: the window says what Orbit misses.
    await pip.getByRole('heading',{name:'Share your entire screen'}).waitFor();
    // The words on the main button are never cut, at any size of the small window.
    for(const [width,height] of [[240,520],[300,560],[318,640],[340,420],[400,600],[600,700],[240,240],[240,150]]){
      await pip.setViewportSize({width,height});
      const cut=await pip.locator('.script-detect').evaluate(node=>{const box=node.getBoundingClientRect(),words=[...node.children].filter(child=>child.offsetWidth).map(child=>child.getBoundingClientRect());
        return !words.length || node.scrollWidth>node.clientWidth+1 || words.some(word=>word.left<box.left || word.right>box.right+.5 || word.height>24) || box.right>innerWidth || box.bottom>innerHeight;});
      assert.equal(cut,false,'Detect question is cut at '+width+' by '+height);
    }
    await pip.setViewportSize({width:318,height:640});await both('2-narrow');await pip.setViewportSize({width:400,height:600});
    // A picture without the question says what to do and stays on the step.
    const detect=pip.getByRole('button',{name:'Detect question'});
    await detect.click();await pip.getByText('Orbit did not see the sample question.',{exact:false}).waitFor();assert.deepEqual(await states(),['done','now','next']);
    await detect.click();await pip.getByText('Last spring my team',{exact:false}).waitFor();
    await until(['done','done','now']);await both('3');
    if(shot)await writeFile(shot+'-frame.txt',coached[1].image);
    const colours=await page.evaluate(async source=>{const image=new Image();image.src=source;await image.decode();const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;const c=canvas.getContext('2d');c.drawImage(image,0,0);
      const at=(x,y)=>[...c.getImageData(x*image.width,y*image.height,1,1).data].slice(0,3);return {size:[image.width,image.height],stage:at(.32,.3)};},coached[1].image);
    assert.ok(colours.stage.every(value=>value<60),'the frame shows the dark question card '+JSON.stringify(colours));
    await pip.getByRole('button',{name:'30s',exact:true}).click();await pip.getByText('Short: we split the work',{exact:false}).waitFor();
    assert.equal(coached.at(-1).revise.change,'fit');
    await until(['done','done','done']);await page.getByText('You’re ready.',{exact:true}).waitFor();await both('4');
    await page.getByRole('button',{name:'Finish'}).click();
    // Back where the person was, with the HireVue window still open and sharing ended.
    await page.getByLabel('Interview script',{exact:true}).waitFor();assert.equal(pip.isClosed(),false);
    assert.equal(await pip.locator('.script-lesson').isVisible(),false);
    assert.equal(await pip.getByRole('button',{name:'Share screen'}).isVisible(),true,'sharing ended with the tutorial');
    assert.equal(await pip.getByRole('button',{name:'Auto',exact:true}).getAttribute('aria-pressed'),'true');assert.equal(await pip.getByText('Short: we split',{exact:false}).count(),0);
    await pip.getByRole('button',{name:'How it works'}).click();await until(['now','next','next']);
    // Closing the window mid-way leaves a way back in.
    await pip.close();await page.getByRole('button',{name:'Open HireVue'}).waitFor();await until(['next','next','next']);
    const again=context.waitForEvent('page');await page.getByRole('button',{name:'Open HireVue'}).click();const second=await again;
    await until(['now','next','next']);await second.getByRole('button',{name:'Skip',exact:true}).click();
    await page.getByLabel('Interview script',{exact:true}).waitFor();await second.close();
    const third=context.waitForEvent('page');await page.getByRole('link',{name:'HireVue',exact:true}).click();await third;await page.waitForTimeout(400);
    assert.equal(new URL(page.url()).hash,'#script','the tutorial is offered once');
    assert.deepEqual(errors,[]);
  }finally{await browser.close();await server.close();}
});
