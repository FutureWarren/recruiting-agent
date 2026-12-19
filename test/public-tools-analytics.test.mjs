import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
function measure(origin, navigator={}){
  const storage=new Map(), sent=[], window={}
  const sessionId='2ae43425-74c1-49c3-b657-84c19a171234'
  runInNewContext(read('start/networking-intent.js'),{
    window,navigator,location:{origin},crypto:{randomUUID:()=>sessionId},
    sessionStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)},
    fetch:async(url,options)=>sent.push({path:new URL(url).pathname,credentials:options.credentials,data:JSON.parse(options.body)})
  })
  const bridge=window.OrbitNetworkingBridge
  for(const tool of ['face-match','resume-evaluation']){
    bridge.pageview(tool)
    bridge.track(tool,'result_viewed','b')
    bridge.track(tool,'invalid','b')
  }
  bridge.pageview('invalid')
  return {sent,storage,sessionId}
}
test('both free tools send anonymous pageview events but never raw uploaded data',()=>{
  assert.ok(read('face-match/face-match.js').includes("pageview?.('face-match')"))
  assert.ok(read('resume-score/resume-score.js').includes("pageview?.('resume-evaluation')"))
  for(const origin of ['https://orbit-reaches.com','https://www.orbit-reaches.com']){
    const {sent,sessionId}=measure(origin)
    assert.deepEqual(sent,['face-match','resume-evaluation'].flatMap(tool=>[
      {path:'/api/public-tools/view',credentials:'omit',data:{tool,sessionId}},
      {path:'/api/public-tools/event',credentials:'omit',data:{tool,sessionId,event:'result_viewed',variant:'b'}}
    ]))
  }
})
test('workspace, previews and privacy opt-outs create no marketing session or requests',()=>{
  for(const args of [
    ['https://app.orbit-reaches.com'],['https://acceptance.orbit-reaches.com'],['http://127.0.0.1:8181'],
    ['https://www.orbit-reaches.com.example.org'],['http://orbit-reaches.com'],['https://orbit-reaches.com:8443'],
    ['https://orbit-reaches.com',{doNotTrack:'1'}],['https://www.orbit-reaches.com',{globalPrivacyControl:true}]
  ]){
    const {sent,storage}=measure(...args)
    assert.deepEqual(sent,[],args[0])
    assert.equal(storage.size,0,args[0])
  }
})
test('privacy notice discloses anonymous session-day measurement',()=>{
  const notice=read('privacy/index.html')
  assert.match(notice,/Free-tool analytics/)
  assert.match(notice,/stored only as a one-way hash/)
  assert.match(notice,/not a verified count of unique people/)
})
