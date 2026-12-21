import assert from 'node:assert/strict';
import test from 'node:test';

// Minimal browser globals: the helper only talks to the extension and the API.
const window={};
Object.assign(globalThis,{window,self:window,top:window,location:new URL('https://app.orbit-reaches.com/app/'),
  sessionStorage:{getItem:()=>'',setItem(){},removeItem(){}}});
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{userAgent:'Chrome',maxTouchPoints:0}});
const extensionId='a'.repeat(32), owner='acct_1';
const { connectChromeForOutreach } = await import('../app/browser-connection.js');

function harness({identity='unpaired',window:outreach={authorized:true},capable=true}={}){
  const sent=[],posted=[];
  window.chrome={runtime:{sendMessage(id,message,done){
    sent.push(message.type);
    const reply={
      'orbit-installed-ping':{installed:true,extensionId,releaseId:'0.10.2',capabilities:{nativeProfileSync:1,unifiedWorkspace:1},hasPanel:true,
        orbitApplyPanel:true,outreachTabVersion:1,...(capable?{outreachWindow:1}:{})},
      'orbit-apply-readiness':identity==='verified'?{checked:true,ready:true}:{error:identity==='mismatch'?'This Chrome profile is connected to a different Orbit account.':'Connect this Chrome profile to Orbit before continuing.'},
      'orbit-connect':{connected:true},
      'orbit-outreach-window':outreach
    }[message.type];
    queueMicrotask(()=>done(reply));
  }}};
  globalThis.fetch=async(path,{method='GET'}={})=>{
    posted.push(method+' '+path);
    const body=path==='/api/extension-beta/offers'?{code:'pair-code'}:{accountId:owner};
    return new Response(JSON.stringify(body),{status:200,headers:{'content-type':'application/json'}});
  };
  const ctx={config:{extensionId,releaseId:'0.10.2',minimumReleaseId:'0.10.0'},owner,signal:new AbortController().signal};
  return {ctx,sent,posted};
}

test('one click pairs an unpaired profile, then authorizes a LinkedIn tab opened by the extension', async()=>{
  const {ctx,sent,posted}=harness();
  assert.equal(await connectChromeForOutreach(ctx),'ready');
  assert.ok(sent.includes('orbit-connect'),'pairs this profile');
  assert.ok(posted.includes('POST /api/extension-beta/offers'));
  assert.equal(sent.at(-1),'orbit-outreach-window');
});

test('an already connected profile is not paired again, and LinkedIn sign-in is reported', async()=>{
  const {ctx,sent}=harness({identity:'verified',window:{opened:true,needsSignIn:true}});
  assert.equal(await connectChromeForOutreach(ctx),'sign_in');
  assert.ok(!sent.includes('orbit-connect'));
});

test('an older extension is paired but left to the manual tab authorization', async()=>{
  const {ctx,sent}=harness({capable:false});
  assert.equal(await connectChromeForOutreach(ctx),'manual');
  assert.ok(sent.includes('orbit-connect'));
  assert.ok(!sent.includes('orbit-outreach-window'));
});
