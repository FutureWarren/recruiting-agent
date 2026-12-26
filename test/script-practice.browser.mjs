import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
process.env.SITE_TEST_ROOT='dist-web';
const {serve}=await import('./static-server.mjs');
const shots=process.env.COPILOT_SHOTS;

const sample='As treasurer of the trading society I led nine people [[through a budget dispute]]. One group wanted a better venue, the other wanted more marketing.\n\nI set out what each side needed against our budget and moved some of the ad money to a slightly smaller venue. Both groups signed off the same day.\n\nWe filled the room and stayed on budget. I now ask what each side needs before I talk about money.';
async function open(plan={},{scheme='light',width=400,height=600}={}){
  const server=await serve(),browser=await chromium.launch({args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
  const context=await browser.newContext({permissions:['microphone'],viewport:{width:1280,height:860},colorScheme:scheme});
  const page=await context.newPage();page.setDefaultTimeout(8000);
  const token='fixture.'+Buffer.from(JSON.stringify({sub:'alice'})).toString('base64url')+'.test';
  await page.addInitScript(token=>{sessionStorage.setItem('orbit.web.session.v1',token);localStorage.setItem('orbit.web.script-copilot.tutorial.v2.alice','1');},token);
  const calls=[],saved=[];let left=plan.freeRemaining,finished=false;
  await context.route('**/api/**',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname,body=req.postDataJSON?.();
    const respond=(json,status=200)=>route.fulfill({status,json});
    if(path.endsWith('/workspace/config'))return respond({enabled:true});
    if(path.endsWith('/auth/config'))return respond({accountsEnabled:true});
    if(path.endsWith('/api/me'))return respond({account:{email:'alice@example.test',plan:'free',credits:{remaining:100}}});
    if(path.endsWith('/workspace/profile'))return respond({profile:{name:'Alice'}});
    if(path.endsWith('/interview/config'))return respond({enabled:true,creditsPerAnswer:0,premium:true,freePerDay:null,freeRemaining:null,...plan});
    if(path.endsWith('/voice/config'))return respond({enabled:true});
    if(path.endsWith('/interview/answers')&&req.method()==='GET')return respond({answers:saved});
    if(path.endsWith('/interview/answers')){calls.push(['save',body]);const old=saved.find(x=>x.id===body.id);if(old)Object.assign(old,body);else saved.unshift({...body,id:'00000000-0000-4000-8000-00000000000'+saved.length});return respond({answer:old||saved[0]});}
    if(path.includes('/interview/answers/')){calls.push(['delete',path.split('/').pop()]);saved.splice(saved.findIndex(x=>path.endsWith(x.id)),1);return respond({deleted:true});}
    if(path.endsWith('/voice/start')){calls.push(['voice',body]);finished=false;return respond({sessionId:'11111111-1111-4111-8111-111111111111'});}
    if(path.endsWith('/voice/chunk'))return respond({complete:false,transcript:'So as treasurer I had two groups',partial:'who wanted different things'});
    if(path.endsWith('/voice/stop')){calls.push(['stop',body]);finished=Boolean(body.finish);return respond({stopped:true,...(finished?{transcript:'So as treasurer I had two groups who wanted different things and we met.'}:{})});}
    if(path.endsWith('/interview/feedback')){calls.push(['feedback',body]);return respond({summary:'You set up the conflict well but stopped before the result.',good:['You named both sides of the disagreement.'],missing:['What you changed in the budget','How the event turned out'],next:'End with the full room and the budget.',seconds:Math.round(body.seconds),count:14,unit:'words',perMinute:128});}
    if(path.endsWith('/interview/coach')){
      calls.push(['coach',body]);
      if(plan.freePerDay&&!body.revise){if(left===0)return respond({error:'You have used your 5 free answers for today.',code:'free_limit',freeRemaining:0},402);left--;}
      const answer=!body.revise?sample:body.revise.change==='fit'?'As treasurer I settled a budget dispute between two groups.':body.revise.change==='natural'?'So I was treasurer, and two groups wanted the same money.':'At Marlow I disagreed with another intern about a list.';
      return respond({question:body.question,answer,bullets:[],missingFacts:[],resumeStatus:'used',answerStyle:'full',targetSeconds:body.answerSeconds,...(plan.freePerDay?{freeRemaining:left}:{})});
    }
    return respond({},404);
  });
  await page.goto(server.base+'/app/#home');
  const opened=context.waitForEvent('page');
  await page.getByRole('link',{name:'Script Copilot',exact:true}).click();
  const pip=await opened;pip.setDefaultTimeout(8000);await pip.setViewportSize({width,height});
  const shot=name=>shots?pip.screenshot({path:shots+'/'+name+'.png'}):null;
  const last=kind=>calls.filter(([k])=>k===kind).at(-1)?.[1];
  const ask=async(question='Tell me about a conflict on a team.')=>{
    await pip.getByRole('button',{name:'Text',exact:true}).click();
    await pip.getByRole('textbox',{name:'Practice question'}).fill(question);
    await pip.getByRole('button',{name:'Generate answer'}).click();
  };
  return {page,pip,calls,saved,last,shot,ask,close:async()=>{await browser.close();await server.close();}};
}
const count=(calls,kind)=>calls.filter(([k])=>k===kind).length;

test('The floating Copilot sets a length, reshapes the answer, saves it and reopens it',async()=>{
  const f=await open();
  try{
    const {pip}=f;
    await pip.getByText('Ready',{exact:true}).waitFor();await f.shot('1-start');
    await pip.getByRole('button',{name:'90s'}).click();
    assert.equal(count(f.calls,'coach'),0,'A length alone must not call the AI');
    await pip.getByRole('button',{name:'Answer style'}).click();
    await pip.getByRole('textbox',{name:'Company'}).fill('Evercore');
    await pip.getByRole('textbox',{name:'Role'}).fill('Summer analyst');await f.shot('2-style');
    await pip.getByRole('button',{name:'Save',exact:true}).click();
    await pip.getByText('Ready · Evercore').waitFor();
    await f.ask();
    const answer=pip.getByRole('region',{name:'Generated answer'});
    await answer.getByText('through a budget dispute').waitFor();await f.shot('3-answer');
    assert.ok(!(await answer.innerText()).includes('['),'No editing marks in the answer');
    assert.equal(f.last('coach').answerSeconds,90);assert.equal(f.last('coach').company,'Evercore');
    assert.ok(await answer.evaluate(node=>node.clientHeight)>=220,'The answer keeps room to read in the floating window');
    assert.ok(await pip.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await pip.getByRole('button',{name:'30s'}).click();
    await answer.getByText('As treasurer I settled').waitFor();
    assert.deepEqual({change:f.last('coach').revise.change,seconds:f.last('coach').answerSeconds},{change:'fit',seconds:30});
    assert.ok(!f.last('coach').revise.answer.includes('[['));
    await pip.getByRole('button',{name:'Save',exact:true}).click();
    await pip.getByRole('button',{name:'Saved ✓'}).waitFor();
    await pip.getByRole('button',{name:'More natural'}).click();
    await answer.getByText('So I was treasurer').waitFor();
    await pip.getByRole('button',{name:'Save',exact:true}).click();
    await pip.getByRole('button',{name:'Saved ✓'}).waitFor();
    assert.equal(f.saved.length,1,'Saving a changed answer updates the same one');
    await pip.getByRole('button',{name:'Try another'}).click();
    await answer.getByText('At Marlow').waitFor();
    await pip.getByRole('button',{name:'Saved',exact:true}).click();
    const list=pip.getByRole('region',{name:'Saved answers'});
    await list.getByText('Evercore · Summer analyst').waitFor();await f.shot('4-saved');
    await list.getByRole('button',{name:/^Tell me about a conflict/}).click();
    await answer.getByText('So I was treasurer').waitFor();
    await pip.getByRole('button',{name:'Saved',exact:true}).click();
    await list.getByRole('button',{name:/^Delete/}).click();
    assert.equal(count(f.calls,'delete'),0,'The first press only asks');
    await list.getByRole('button',{name:/^Delete/}).click();
    await list.getByText('Nothing saved yet.').waitFor();
    await pip.keyboard.press('Escape');
    assert.equal(await list.isVisible(),false);
  }finally{await f.close();}
});

test('Practice aloud hides the answer, listens through pauses, and reviews what was said',async()=>{
  const f=await open({}, {scheme:'dark'});
  try{
    const {pip}=f;
    await pip.getByText('Ready',{exact:true}).waitFor();await f.ask();
    const answer=pip.getByRole('region',{name:'Generated answer'});
    await answer.getByText('through a budget dispute').waitFor();await f.shot('5-dark-answer');
    await pip.getByRole('button',{name:'Practice aloud'}).click();
    const rehearsal=pip.getByRole('region',{name:'Practice aloud'});
    await rehearsal.getByText('Your sample answer is hidden.').waitFor();
    assert.ok(!/null|undefined/.test(await rehearsal.innerText()));await f.shot('6-practice');
    assert.equal(await answer.isVisible(),false);
    await rehearsal.getByRole('button',{name:'Start speaking'}).click();
    await rehearsal.getByText('who wanted different things').waitFor();
    await pip.waitForFunction(()=>document.querySelector('.script-rehearsal-time')?.textContent!=='0:00');await f.shot('7-speaking');
    assert.equal(f.last('voice').purpose,'answer');
    await rehearsal.getByRole('button',{name:'Finish'}).click();
    await rehearsal.getByText('How the event turned out').waitFor();await f.shot('8-feedback');
    assert.equal(count(f.calls,'stop'),1);assert.equal(f.last('stop').finish,true);
    assert.match(f.last('feedback').spokenAnswer,/and we met\.$/);assert.ok(f.last('feedback').seconds>=1);
    await rehearsal.getByRole('button',{name:'Try again'}).click();
    await rehearsal.getByRole('button',{name:'Finish'}).waitFor();
    await rehearsal.getByRole('button',{name:'Cancel'}).click();
    await rehearsal.getByRole('button',{name:'Start speaking'}).waitFor();
    assert.equal(count(f.calls,'feedback'),1,'Cancel reviews nothing');
    await rehearsal.getByRole('button',{name:'Back'}).click();
    assert.ok(await answer.isVisible());
  }finally{await f.close();}
});

test('Everything stays reachable in a small floating window and on the page',async()=>{
  const f=await open({}, {width:316,height:490});
  try{
    const {pip,page}=f;
    await pip.getByText('Ready',{exact:true}).waitFor();await f.shot('a-small-start');await f.ask();
    const answer=pip.getByRole('region',{name:'Generated answer'});
    await answer.getByText('through a budget dispute').waitFor();await pip.waitForTimeout(250);await f.shot('b-small-answer');
    assert.ok(await answer.evaluate(node=>node.clientHeight)>=175);
    const fits=()=>pip.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll('.script-practice button')].filter(b=>b.offsetParent).every(b=>b.getBoundingClientRect().right<=innerWidth+1&&b.scrollWidth<=b.clientWidth+1));
    assert.ok(await fits());
    await pip.getByRole('button',{name:'Practice aloud'}).click();await f.shot('c-small-practice');assert.ok(await fits());
    await pip.close();
    await page.evaluate(()=>{location.hash='#prompter';});
    const inline=page.getByRole('region',{name:'Script Copilot',exact:true});
    await inline.getByRole('button',{name:'Text',exact:true}).click();
    await inline.getByRole('textbox',{name:'Practice question'}).fill('Tell me about a conflict on a team.');
    await inline.getByRole('button',{name:'Generate answer'}).click();
    await inline.getByText('through a budget dispute').waitFor();await page.waitForTimeout(250);
    if(shots)await page.screenshot({path:shots+'/d-page.png'});
    assert.ok(await inline.getByRole('region',{name:'Generated answer'}).evaluate(node=>node.scrollHeight<=node.clientHeight+1),'A one-minute answer fits the page without scrolling');
  }finally{await f.close();}
});

test('A free account sees what is left, keeps its answer at a lock and can open the plans',async()=>{
  const f=await open({premium:false,freePerDay:5,freeRemaining:1});
  try{
    const {pip,page}=f;
    await pip.getByText('1 of 5 free left today').waitFor();
    await f.ask();
    const answer=pip.getByRole('region',{name:'Generated answer'});
    await answer.getByText('through a budget dispute').waitFor();
    await pip.getByText('0 of 5 free left today').waitFor();
    const plans=pip.getByRole('region',{name:'Paid plans'});
    for(const name of ['Save','Practice aloud']){
      await pip.getByRole('button',{name,exact:true}).click();await plans.waitFor();
      await plans.getByRole('button',{name:'Not now'}).click();
      assert.ok(await answer.isVisible());
    }
    assert.equal(count(f.calls,'save')+count(f.calls,'voice'),0);
    await pip.getByRole('button',{name:'Answer style'}).click();
    assert.ok(await pip.getByRole('textbox',{name:'Company'}).isDisabled());
    await pip.keyboard.press('Escape');
    await f.ask('Why our firm?');
    await plans.getByText('You have used your 5 free answers for today.').waitFor();await f.shot('9-plans');
    assert.equal(f.last('coach').company,'');
    await plans.getByRole('button',{name:'View plans'}).click();
    await page.waitForFunction(()=>location.hash==='#billing');
  }finally{await f.close();}
});
