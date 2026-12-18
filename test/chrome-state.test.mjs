import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptsExtension, accountIssue, connectionSnapshot, supportsAccountCheck } from '../app/chrome-state.js';

const extensionId='a'.repeat(32),releaseId='0.10.1';
const config={extensionId,releaseId};
const ping={installed:true,extensionId,releaseId,orbitApplyPanel:true,capabilities:{unifiedWorkspace:1,nativeProfileSync:1}};
const connected={status:'Connected',releaseId,browserReady:true,agentReady:true,authorizedTabs:{linkedin:1}};
const verified={state:'verified',ready:true};

test('account-level connectivity never stands in for a missing or mismatched profile',()=>{
  for(const local of [null,{...ping,extensionId:'b'.repeat(32)}]){
    const state=connectionSnapshot(config,connected,local);
    assert.equal(state.accountOnline,true);
    assert.equal(state.installed,false);
    assert.equal(state.online,false);
    assert.equal(state.ready,false);
  }
  for(const state of ['unknown','unpaired','expired','mismatch']){
    const result=connectionSnapshot(config,connected,ping,{state});
    assert.equal(result.online,false);
    assert.equal(result.setupComplete,false);
    assert.equal(result.ready,false);
  }
});

test('native receipt, application setup, and LinkedIn authorization have distinct meanings',()=>{
  assert.equal(supportsAccountCheck(ping),true);
  assert.equal(supportsAccountCheck({...ping,releaseId:'0.10.0-rc.1'}),false);
  assert.equal(supportsAccountCheck({...ping,releaseId:'?'}),false);
  const blank=connectionSnapshot(config,connected,ping,{...verified,ready:false});
  assert.equal(blank.accountVerified,true);
  assert.equal(blank.setupComplete,false);
  assert.equal(blank.ready,true);
  const apply=connectionSnapshot(config,connected,ping,verified,true);
  assert.equal(apply.setupComplete,true);
  assert.equal(apply.ready,false);
  for(const patch of [{browserReady:false},{agentReady:false},{authorizedTabs:{linkedin:0}}]){
    assert.equal(connectionSnapshot(config,{...connected,...patch},ping,verified).ready,false);
  }
});

test('incompatible or reconnecting devices cannot signal ready',()=>{
  assert.equal(acceptsExtension({minimumReleaseId:releaseId},{...ping,releaseId:'0.10.0'}),false);
  for(const patch of [{capabilities:{}},{capabilities:{unifiedWorkspace:1}},{orbitApplyPanel:false}]){
    assert.equal(acceptsExtension(config,{...ping,...patch}),false);
    assert.equal(connectionSnapshot(config,connected,{...ping,...patch},verified).online,false);
  }
  for(const patch of [{status:'Reconnecting'},{releaseId:'0.9.9'},{updateRequired:true},{status:'Stopped'}]){
    const state=connectionSnapshot(config,{...connected,...patch},ping,verified);
    assert.equal(state.online,false);
    assert.equal(state.ready,false);
    assert.equal(state.waiting,patch.status==='Reconnecting');
  }
});

test('only an explicit unpaired receipt enables another claim',()=>{
  assert.equal(accountIssue('Connect this Chrome profile to Orbit before continuing.'),'unpaired');
  assert.equal(accountIssue('Reconnect your Orbit account before sharing this profile.'),'expired');
  assert.equal(accountIssue('The website and Chrome are connected to different Orbit accounts.'),'mismatch');
  assert.equal(accountIssue('Failed to fetch'),'unknown');
});
