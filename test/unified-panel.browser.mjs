import assert from 'node:assert/strict';
import test from 'node:test';
import { resolve } from 'node:path';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:https';
import { createHash, X509Certificate } from 'node:crypto';
import { chromium } from 'playwright';

process.env.SITE_TEST_ROOT='dist-web';
const {serve}=await import('./static-server.mjs');
const extension='iklepcigjgjccemdfajanmnkpogbnmma';
const root=process.env.ORBIT_APPLY_STORE_ROOT;
if(!root)throw Error('Set ORBIT_APPLY_STORE_ROOT to the unpacked combined staging extension.');

test('isolated providers: the real unified extension executes research, returns evidence and restores the completed task',async t=>{
  const server=await serve();t.after(server.close);
  const dir=resolve(root);
  const release=JSON.parse(await readFile(resolve(dir,'orbit-release.json'),'utf8'));
  const {workspaceOrigin:origin,releaseId}=release;
  const relayHost={
    'https://app.orbit-reaches.com':'web-first-relay-staging.up.railway.app',
    'https://web-acceptance-api-staging.up.railway.app':'web-acceptance-relay-staging.up.railway.app',
  }[origin];
  assert.ok(relayHost && ['0.10.0-rc.1','0.10.1'].includes(releaseId),'Unknown staging package');
  assert.equal(release.apiOrigin,origin);
  assert.equal(release.relayOrigin,'wss://'+relayHost);
  const accountCheck=releaseId==='0.10.1';
  const accountToken='fixture.'+Buffer.from(JSON.stringify({sub:'panel-member'})).toString('base64url')+'.fixture';
  const id='c498deab-361a-4c7b-aba2-35003cc3de52';
  const task={id,kind:'web_people_search',goal:'Research Example University alumni',status:'paused_browser',people:[],updatedAt:'2026-12-03T12:00:00.000Z'};
  const hostname=new URL(origin).hostname;
  const tls=await mkdtemp(resolve(tmpdir(),'orbit-panel-tls-'));
  t.after(()=>rm(tls,{recursive:true,force:true}));
  const keyFile=resolve(tls,'key.pem'),certFile=resolve(tls,'cert.pem');
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN='+hostname,
    '-addext','subjectAltName=DNS:'+hostname,'-keyout',keyFile,'-out',certFile],{stdio:'ignore'});
  const cert=await readFile(certFile),key=await readFile(keyFile);
  const pin=createHash('sha256').update(new X509Certificate(cert).publicKey.export({type:'spki',format:'der'})).digest('base64');
  let authenticatedWorkspace=false,hadPanelSession=false,claimed=false,relayConnected=false,linkedinReady=false,searchResult,resumeCount=0;
  let connection;
  const capabilities={nativeProfileSync:1,unifiedWorkspace:1};
  const profileUrl='https://www.linkedin.com/in/jordan-fixture/';
  const sendMessage=value=>{
    const payload=Buffer.from(JSON.stringify(value));
    const header=payload.length<126?Buffer.from([0x81,payload.length]):Buffer.from([0x81,126,payload.length>>>8,payload.length&255]);
    connection.write(Buffer.concat([header,payload]));
  };
  const received=value=>{
    if(value.type==='readiness')linkedinReady=value.state==='ready';
    // Current connectors wait for the relay to request one result and restore the search tab.
    if(value.type==='search-result' && value.profileReads===1 && value.people?.length){
      searchResult=value;
      return sendMessage({type:'linkedin-profile',id:value.id,seq:1,index:0,waitMs:3000});
    }
    if(value.type==='linkedin-step-result'){
      assert.equal(value.id,searchResult.id);
      if(value.seq===1){
        searchResult.people[0].observation=value.fields;
        return sendMessage({type:'linkedin-return',id:value.id,seq:2});
      }
      assert.equal(value.seq,2);
      assert.equal(value.restored,true);
      value=searchResult;
    }
    if(value.type==='search-result'){
      searchResult=value;
      // The fixture backend accepts only evidence that the actual extension read
      // from the isolated profile DOM. It does not invent a completed API response.
      const person=value.people?.[0];
      if(!person || person.observation?.schools?.[0]!=='Example University'){
        task.status='failed';task.errorCode='fixture_missing_observation';
      }else{
        task.status='completed';
        task.people=value.people.map(p=>({...p,company:(p.observation.rowsLegacy ?? p.observation.experiences)[0]?.employer,
          evidence:[{field:'education',quote:p.observation.schools[0],sourceUrl:p.profileUrl}],
          qualification:{status:'matched',criteria:[{field:'education',value:'Example University',status:'met',evidenceIndex:0}]}}));
      }
      task.updatedAt='2026-12-03T12:00:02.000Z';
    }
  };
  const hosts=[hostname,relayHost,'www.linkedin.com','jobs.lever.co'];
  const offer='a'.repeat(43),deviceToken='b'.repeat(43),extensionToken='c'.repeat(43);
  const posting='https://jobs.lever.co/example/'+id;
  const fixture=createServer({key,cert},async(req,res)=>{
    const path=new URL(req.url,origin).pathname;
    function reply(json,status=200){res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(json));}
    if(req.headers.host==='www.linkedin.com'){
      let page='<main><h1>Isolated LinkedIn fixture</h1></main>';
      if(path==='/search/results/people/')page='<main><ul><li class="reusable-search__result-container"><div class="entity-result__title-text"><a href="'+profileUrl+'">Jordan Fixture</a></div><div class="entity-result__primary-subtitle">Analyst at Example Capital</div></li></ul></main>';
      if(path==='/in/jordan-fixture/')page='<main><h1>Jordan Fixture</h1><section><div id="education"></div><ul><li><div class="t-bold">Example University</div></li></ul></section><section><div id="experience"></div><ul><li><div class="t-bold">Analyst</div><span class="t-14 t-normal">Example Capital</span><span class="pvs-entity__caption-wrapper">2025 – Present</span></li></ul></section></main>';
      res.writeHead(200,{'content-type':'text/html'}).end(page);return;
    }
    if(req.headers.host==='jobs.lever.co'){
      res.writeHead(200,{'content-type':'text/html'}).end('<main>Isolated employer tab; no submission endpoint</main>');return;
    }
    if(path==='/api/extension-beta/claim'){
      let body='';for await(const part of req)body+=part;
      const incoming=JSON.parse(body);
      if(incoming.code!==offer || incoming.extensionId!==extension || claimed)return reply({},403);
      assert.equal(incoming.releaseId,releaseId);assert.deepEqual(incoming.capabilities,capabilities);
      claimed=true;
      return reply({deviceToken,extensionToken,expiresAt:Date.now()+300000,relayUrl:'wss://'+hosts[1]+'/extension'});
    }
    if(path==='/api/extension-beta/pulse' && req.headers.authorization==='Bearer '+deviceToken)return reply({});
    if(path==='/api/workspace/application-profile' && accountCheck &&
        req.method==='GET' && req.headers.authorization==='Bearer '+deviceToken){
      return reply({accountId:'panel-member',version:1,profile:{}});
    }
    if(path==='/fixture-sign-in'){
      res.setHeader('set-cookie','member_session=isolated-qa; Path=/; HttpOnly; Secure; SameSite=Strict');
      return reply({ok:true});
    }
    if(!path.startsWith('/api/')){
      const upstream=await fetch(server.base+path);
      res.writeHead(upstream.status,{'content-type':upstream.headers.get('content-type') || 'application/octet-stream'});
      return res.end(Buffer.from(await upstream.arrayBuffer()));
    }
    if(path==='/api/workspace/config')return reply({enabled:true,browserSessionEnabled:true,agentEnabled:true,extensionId:extension,releaseId});
    if(path==='/api/auth/config')return reply({accountsEnabled:true});
    if(path==='/api/workspace/browser-session'){
      const signedIn=req.headers.cookie?.split('; ').includes('member_session=isolated-qa');
      if(signedIn && req.headers.referer?.includes('panel=1'))hadPanelSession=true;
      else if(signedIn)authenticatedWorkspace=true;
      return reply({token:signedIn?accountToken:null});
    }
    if(req.headers.authorization!=='Bearer '+accountToken)return reply({},401);
    if(path==='/api/me')return reply({account:{}});
    if(path==='/api/workspace/profile')return reply({profile:{name:'Alex',goal:'',preferences:'',savedGoals:[]},firstRunEligible:false});
    if(path==='/api/workspace/tasks/'+id)return reply({task});
    if(path==='/api/workspace/tasks/'+id+'/outreach')return reply({drafts:[]});
    if(path==='/api/workspace/tasks/'+id+'/resume'){
      assert.equal(req.method,'POST');assert.equal(linkedinReady,true);resumeCount++;
      task.status='running';task.updatedAt='2026-12-03T12:00:01.000Z';
      sendMessage({type:'linkedin-search',id:'fixture-research-command',query:'Example University Finance',limit:1,researchProfiles:true,profileReads:1});
      return reply({task});
    }
    if(path==='/api/workspace/tasks')return reply({tasks:[task]});
    if(path==='/api/extension-beta/state')return reply({status:relayConnected?'Connected':'Stopped',releaseId,capabilities,browserReady:linkedinReady,agentReady:true,authorizedTabs:{linkedin:linkedinReady?1:0}});
    if(path==='/api/extension-beta/offers')return reply({code:offer});
    return reply({},404);
  });
  const sockets=new Set();
  fixture.on('upgrade',(req,socket)=>{
    if(req.url!=='/extension' || !claimed || !req.headers['sec-websocket-protocol']?.includes('orbit-token.'+extensionToken)){
      socket.destroy();return;
    }
    const accept=createHash('sha1').update(req.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write(['HTTP/1.1 101 Switching Protocols','Upgrade: websocket','Connection: Upgrade','Sec-WebSocket-Protocol: orbit','Sec-WebSocket-Accept: '+accept,'',''].join('\r\n'));
    relayConnected=true;sockets.add(socket);connection=socket;
    let buffer=Buffer.alloc(0);
    socket.on('data',chunk=>{
      buffer=Buffer.concat([buffer,chunk]);
      while(buffer.length>=2){
        const opcode=buffer[0]&15,masked=Boolean(buffer[1]&128);let length=buffer[1]&127,offset=2;
        if(length===126){if(buffer.length<4)return;length=buffer.readUInt16BE(2);offset=4;}
        if(length===127){socket.destroy();return;}
        const maskOffset=offset;if(masked)offset+=4;
        if(buffer.length<offset+length)return;
        const payload=Buffer.from(buffer.subarray(offset,offset+length));
        if(masked)for(let i=0;i<payload.length;i++)payload[i]^=buffer[maskOffset+i%4];
        buffer=buffer.subarray(offset+length);
        if(opcode===1)received(JSON.parse(payload.toString()));
        if(opcode===8){socket.end();return;}
      }
    });
    socket.on('error',()=>{});socket.on('close',()=>sockets.delete(socket));
  });
  await new Promise(r=>fixture.listen(0,'127.0.0.1',r));
  t.after(()=>{for(const socket of sockets)socket.destroy();fixture.closeAllConnections();fixture.close();});
  const context=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,
    args:['--disable-extensions-except='+dir,'--load-extension='+dir,'--no-proxy-server',
      '--host-resolver-rules='+hosts.map(host=>'MAP '+host+' 127.0.0.1:'+fixture.address().port).concat('MAP * ~NOTFOUND').join(','),
      '--ignore-certificate-errors-spki-list='+pin]});
  t.after(()=>context.close());
  const worker=context.serviceWorkers()[0] || await context.waitForEvent('serviceworker',{timeout:15000});
  assert.equal(new URL(worker.url()).host,extension);
  for(const page of context.pages())if(page.url().includes('orbitInstall'))await page.close();
  const site=await context.newPage();
  await site.goto(origin+'/fixture-sign-in');
  await site.goto(origin+'/app/#task/'+id);
  await site.getByRole('heading',{name:'Waiting for Chrome'}).waitFor();
  const detected=await site.evaluate(id=>chrome.runtime.sendMessage(id,{type:'orbit-installed-ping'}),extension);
  assert.equal(detected.orbitApplyPanel,true);
  assert.equal(detected.releaseId,releaseId);assert.deepEqual(detected.capabilities,capabilities);
  await site.getByRole('link',{name:'Review your browser connection'}).click();
  await site.getByRole('button',{name:'Connect extension',exact:true}).click();
  await site.getByRole('button',{name:'Refresh connection'}).click();
  await site.getByText(accountCheck?'Chrome connected':'A Chrome extension is connected to this Orbit account.',{exact:true}).waitFor();
  assert.equal(claimed,true);
  await site.getByRole('link',{name:'Return to this task'}).click();
  const panel=await context.newPage();
  await panel.setViewportSize({width:430,height:880});
  await panel.goto('chrome-extension://'+extension+'/popup.html#apply');
  const returnToTask=async()=>{
    // The current panel retains the return-to-workspace command but removed the button.
    if(origin==='https://app.orbit-reaches.com')assert.equal((await panel.evaluate(()=>chrome.runtime.sendMessage({type:'orbit-panel-return-to-workspace'})))?.opened,true);
    else await panel.getByRole('button',{name:'Return to Orbit',exact:true}).click();
  };
  await returnToTask();
  // Outreach now stays in the authenticated Web tab. The native panel
  // returns to the original task without copying its session into an iframe.
  await site.waitForFunction(()=>!document.hidden);
  await site.getByRole('heading',{name:'Waiting for Chrome'}).waitFor();
  assert.equal(authenticatedWorkspace,true);
  assert.equal(hadPanelSession,false);
  assert.equal(site.url(),origin+'/app/#task/'+id);
  const panelStatus=await panel.evaluate(()=>chrome.runtime.sendMessage({type:'orbit-panel-status'}));
  assert.equal(panelStatus?.paired,true,'The side-panel document must be allowed to ask about its own account connection.');
  assert.equal(panelStatus.connected,true);
  await site.getByRole('button',{name:'Resume',exact:true}).click();
  await site.locator('.task-browser-status').filter({hasText:'Use this LinkedIn tab'}).waitFor();
  await site.waitForFunction(()=>!document.querySelector('[data-resume]').closest('.actions').inert);
  assert.equal(resumeCount,0,'No new run while only the device is paired.');
  const target=await context.newPage();
  await target.goto('https://www.linkedin.com/feed/');
  await target.bringToFront();
  const select=cmd=>panel.evaluate(type=>chrome.runtime.sendMessage({type:'orbit-panel-'+type}),cmd);
  assert.equal((await select('authorize'))?.authorized,true);
  assert.equal((await select('status')).state,'ready');
  await target.goto(profileUrl);
  await target.goto('https://www.linkedin.com/feed/');
  assert.equal((await select('status')).selectedHere,true,'Same-origin navigation must preserve the selected LinkedIn tab.');
  const other=await context.newPage();
  await other.goto('https://www.linkedin.com/feed/');
  await other.bringToFront();
  const existing=await select('status');
  assert.equal(existing.state,'ready');
  assert.equal(existing.selectedHere,false,'Another LinkedIn tab must not inherit this grant.');
  await other.close();
  await site.bringToFront();
  await site.getByRole('heading',{name:'Ready to resume'}).waitFor();
  assert.equal(resumeCount,0,'Grant verification must never auto-resume.');
  await site.getByRole('button',{name:'Resume',exact:true}).click();
  await site.getByRole('heading',{name:'Search finished',exact:true}).waitFor({timeout:30000});
  await site.getByRole('heading',{name:'Jordan Fixture',exact:true}).waitFor();
  await site.getByText('Matches requested criteria',{exact:true}).waitFor();
  assert.equal(resumeCount,1);assert.equal(searchResult.id,'fixture-research-command');
  assert.equal(searchResult.people[0].profileUrl,profileUrl);
  assert.deepEqual(searchResult.people[0].observation.schools,['Example University']);
  const restored=await context.newPage();
  await restored.goto(origin+'/app/#task/'+id);
  await restored.getByRole('heading',{name:'Search finished',exact:true}).waitFor();
  await restored.getByRole('heading',{name:'Jordan Fixture',exact:true}).waitFor();
  assert.equal(resumeCount,1,'Reopening a completed task must not start a second search.');
  await restored.close();
  await target.goto(posting+'/apply');
  await target.bringToFront();
  assert.equal((await select('application'))?.authorized,true);
  assert.equal((await select('status')).applicationSelectedHere,true);
  await target.close();
  if(process.env.ORBIT_PANEL_SHOTS){
    await mkdir(process.env.ORBIT_PANEL_SHOTS,{recursive:true});
    await panel.screenshot({path:resolve(process.env.ORBIT_PANEL_SHOTS,'Outreach-panel.png'),animations:'disabled'});
  }
  assert.equal(context.pages().filter(page=>page.url()===origin+'/app/#task/'+id).length,1);
  await panel.bringToFront();
  await panel.getByRole('button',{name:'Apply',exact:true}).click();
  const newPage=context.waitForEvent('page');
  await panel.locator('#open-profile').click();
  const editor=await newPage;
  await editor.waitForURL('chrome-extension://'+extension+'/autofill-profile.html?setup=1');
  await editor.getByRole('button',{name:'Edit all details'}).click();
  await editor.locator('#profile-firstName').fill('Alex');
  await editor.locator('#save-profile').click();
  await editor.getByText('Saved in this Chrome profile.').waitFor({state:'attached'});
  await editor.close();
  assert.equal(await worker.evaluate(async()=>(await chrome.storage.local.get('orbitAutofillProfileV1')).orbitAutofillProfileV1.firstName),'Alex');
  await returnToTask();
  await site.waitForFunction(()=>!document.hidden);
  await site.getByRole('heading',{name:'Search finished',exact:true}).waitFor();
  assert.equal(resumeCount,1);
});
