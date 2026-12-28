import test from 'node:test';
import assert from 'node:assert/strict';
import { featureGuidePage, featureGuideKey, featureGuides, hasSeenFeatureGuide, rememberFeatureGuide } from '../app/feature-guide.js';
test('contextual guides cover actual web routes without intercepting activation',()=>{
  for(const [name,expected] of [['network','contacts'],['contact','contacts'],['history','history'],['task','task'],['profile','profile'],['settings','settings'],['outreach','outreach'],['auto-apply','apply']])assert.equal(featureGuidePage(name),expected);
  assert.equal(featureGuidePage('settings',null,'chrome'),'connections');
  assert.equal(featureGuidePage('settings',null,undefined,'connections'),'connections');
  for(const id of ['appearance','account'])assert.equal(featureGuidePage('settings',null,undefined,id),null);
  for(const id of ['goals','resume','writing','template'])assert.equal(featureGuidePage('profile',null,undefined,id),null);
  assert.equal(featureGuidePage('home','auto-apply'),'apply');
  for(const name of ['start','setup','setup-profile','prompter','demo-application','preview'])assert.equal(featureGuidePage(name),null);
  for(const guide of Object.values(featureGuides)){assert.ok(guide.steps.length>=2);for(const step of guide.steps){assert.ok(step.target);assert.ok(step.body.split(/\s+/).length<=15);}}
});
test('dismissals are independent per account and feature and fail open when storage is unavailable',()=>{
  const map=new Map(),storage={getItem:key=>map.get(key),setItem:(key,value)=>map.set(key,value)};
  rememberFeatureGuide(storage,'alice','contacts');
  assert.equal(map.get(featureGuideKey('alice','contacts')),'1');
  assert.equal(hasSeenFeatureGuide(storage,'alice','contacts'),true);
  assert.equal(hasSeenFeatureGuide(storage,'alice','history'),false);
  assert.equal(hasSeenFeatureGuide(storage,'bob','contacts'),false);
  assert.doesNotThrow(()=>rememberFeatureGuide(undefined,'alice','history'));
  assert.equal(hasSeenFeatureGuide(undefined,'alice','history'),false);
});
