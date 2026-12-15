import test from 'node:test';
import assert from 'node:assert/strict';
import { compareRelease, releaseAccepted } from '../app/release-compat.js';

test('exact release only, until a minimum is configured',()=>{
  const exact={releaseId:'0.10.1'};
  assert.equal(releaseAccepted(exact,'0.10.1'),true);
  assert.equal(releaseAccepted(exact,'0.10.2'),false);
  assert.equal(releaseAccepted({},'anything'),true);
});
test('every release from the minimum up, so a store update in review keeps people connected',()=>{
  const windowed={releaseId:'0.10.2',minimumReleaseId:'0.10.1'};
  for(const ok of ['0.10.1','0.10.2','0.10.3','0.11.0'])assert.equal(releaseAccepted(windowed,ok),true,ok);
  for(const old of ['0.10.0','0.10.1-rc.1','0.10.0-rc.1','old',undefined])assert.equal(releaseAccepted(windowed,old),false,String(old));
  assert.ok(compareRelease('0.10.0-rc.1','0.10.0')<0);
  assert.equal(compareRelease('x','0.10.0'),null);
});
