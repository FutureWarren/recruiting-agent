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
const origin='https://web-first-preview-staging.up.railway.app';
const extension='iklepcigjgjccemdfajanmnkpogbnmma';
const root=process.env.ORBIT_APPLY_STORE_ROOT;
if(!root)throw Error('Set ORBIT_APPLY_STORE_ROOT to the unpacked combined staging extension.');

test('one installed Orbit Apply extension keeps its local profile and restores Outreach without a website tab',async t=>{
  const server=await serve();t.after(server.close);
  const dir=resolve(root);
  const accountToken='fixture.'+Buffer.from(JSON.stringify({sub:'panel-member'})).toString('base64url')+'.fixture';
  const id='c498deab-361a-4c7b-aba2-35003cc3de52';
  const task={id,kind:'web_people_search',goal:'Research Example University alumni',status:'paused_browser',people:[]};
  const hostname=new URL(origin).hostname;
  const tls=await mkdtemp(resolve(tmpdir(),'orbit-panel-tls-'));
  t.after(()=>rm(tls,{recursive:true,force:true}));
  const keyFile=resolve(tls,'key.pem'),certFile=resolve(tls,'cert.pem');
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN='+hostname,
    '-addext','subjectAltName=DNS:'+hostname,'-keyout',keyFile,'-out',certFile],{stdio:'ignore'});
  const cert=await readFile(certFile),key=await readFile(keyFile);
  const pin=createHash('sha256').update(new X509Certificate(cert).publicKey.export({type:'spki',format:'der'})).digest('base64');
  let hadPanelSession=false,claimed=false,relayConnected=false;
  const hosts=[hostname,'web-first-relay-staging.up.railway.app','www.linkedin.com','jobs.lever.co'];
  const offer='a'.repeat(43),deviceToken='b'.repeat(43),extensionToken='c'.repeat(43);
  const posting='https://jobs.lever.co/example/'+id;
  const fixture=createServer({key,cert},async(req,res)=>{
    const path=new URL(req.url,origin).pathname;
    function reply(json,status=200){res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(json));}
    if(['jobs.lever.co','www.linkedin.com'].includes(req.headers.host)){
      res.writeHead(200,{'content-type':'text/html'}).end('<main>Isolated browser tab</main>');return;
    }
    if(path==='/api/extension-beta/claim'){
      let body='';for await(const part of req)body+=part;
      const incoming=JSON.parse(body);
      if(incoming.code!==offer || incoming.extensionId!==extension || claimed)return reply({},403);
      claimed=true;
      return reply({deviceToken,extensionToken,expiresAt:Date.now()+300000,relayUrl:'wss://'+hosts[1]+'/extension'});
    }
    if(path==='/api/extension-beta/pulse' && req.headers.authorization==='Bearer '+deviceToken)return reply({});
    if(path==='/fixture-sign-in'){
      res.setHeader('set-cookie','member_session=isolated-qa; Path=/; HttpOnly; Secure; SameSite=Strict');
      return reply({ok:true});
    }
    if(!path.startsWith('/api/')){
      const upstream=await fetch(server.base+path);
      res.writeHead(upstream.status,{'content-type':upstream.headers.get('content-type') || 'application/octet-stream'});
      return res.end(Buffer.from(await upstream.arrayBuffer()));
    }
    if(path==='/api/workspace/config')return reply({enabled:true,browserSessionEnabled:true,agentEnabled:true,extensionId:extension});
    if(path==='/api/auth/config')return reply({accountsEnabled:true});
    if(path==='/api/workspace/browser-session'){
      const signedIn=req.headers.cookie?.split('; ').includes('member_session=isolated-qa');
      if(signedIn && req.headers.referer?.includes('panel=1'))hadPanelSession=true;
      return reply({token:signedIn?accountToken:null});
    }
    if(req.headers.authorization!=='Bearer '+accountToken)return reply({},401);
    if(path==='/api/me')return reply({account:{}});
    if(path==='/api/workspace/profile')return reply({profile:{name:'Alex',goal:'',preferences:'',savedGoals:[]},firstRunEligible:false});
    if(path==='/api/workspace/tasks/'+id)return reply({task});
    if(path==='/api/workspace/tasks')return reply({tasks:[task]});
    if(path==='/api/extension-beta/state')return reply({status:relayConnected?'Connected':'Stopped'});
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
    relayConnected=true;sockets.add(socket);
    socket.on('error',()=>{});socket.on('close',()=>sockets.delete(socket));
  });
  await new Promise(r=>fixture.listen(0,'127.0.0.1',r));
  t.after(()=>{for(const socket of sockets)socket.destroy();fixture.closeAllConnections();fixture.close();});
  const context=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,
    args:['--disable-extensions-except='+dir,'--load-extension='+dir,'--no-proxy-server',
      '--host-resolver-rules='+hosts.map(host=>'MAP '+host+' 127.0.0.1:'+fixture.address().port).join(','),
      '--ignore-certificate-errors-spki-list='+pin]});
  t.after(()=>context.close());
  const worker=context.serviceWorkers()[0] || await context.waitForEvent('serviceworker',{timeout:15000});
  assert.equal(new URL(worker.url()).host,extension);
  const site=await context.newPage();
  await site.goto(origin+'/fixture-sign-in');
  await site.goto(origin+'/app/#task/'+id);
  await site.getByRole('heading',{name:'Waiting for Chrome'}).waitFor();
  const detected=await site.evaluate(id=>chrome.runtime.sendMessage(id,{type:'orbit-installed-ping'}),extension);
  assert.equal(detected.orbitApplyPanel,true);
  await site.getByRole('link',{name:'Review your browser connection'}).click();
  await site.getByRole('button',{name:'Connect extension',exact:true}).click();
  await site.getByText('A Chrome extension is connected to this Orbit account.',{exact:true}).waitFor();
  assert.equal(claimed,true);
  await site.close();
  const panel=await context.newPage();
  await panel.setViewportSize({width:430,height:880});
  await panel.goto('chrome-extension://'+extension+'/popup.html#apply');
  await panel.getByRole('button',{name:'Outreach',exact:true}).click();
  const workspace=panel.frameLocator('iframe[title="Orbit research workspace"]');
  await workspace.getByRole('heading',{name:'Waiting for Chrome'}).waitFor();
  assert.equal(hadPanelSession,true);
  const panelStatus=await panel.evaluate(()=>chrome.runtime.sendMessage({type:'orbit-panel-status'}));
  assert.equal(panelStatus?.paired,true,'The side-panel document must be allowed to ask about its own account connection.');
  assert.equal(panelStatus.connected,true);
  const target=await context.newPage();
  await target.goto('https://www.linkedin.com/feed/');
  await target.bringToFront();
  const select=cmd=>panel.evaluate(type=>chrome.runtime.sendMessage({type:'orbit-panel-'+type}),cmd);
  assert.equal((await select('authorize'))?.authorized,true);
  assert.equal((await select('status')).state,'ready');
  await target.goto(posting+'/apply');
  assert.equal((await select('application'))?.authorized,true);
  assert.equal((await select('status')).applicationSelectedHere,true);
  await target.close();
  if(process.env.ORBIT_PANEL_SHOTS){
    await mkdir(process.env.ORBIT_PANEL_SHOTS,{recursive:true});
    await panel.screenshot({path:resolve(process.env.ORBIT_PANEL_SHOTS,'Outreach-panel.png'),animations:'disabled'});
  }
  assert.equal(context.pages().filter(page=>page.url().startsWith(origin)).length,0);
  await panel.getByRole('button',{name:'Apply',exact:true}).click();
  await panel.locator('#profile-firstName').fill('Alex');
  await panel.getByRole('button',{name:'Save profile',exact:true}).click();
  await panel.getByText('Saved locally on this Chrome profile.').waitFor({state:'attached'});
  assert.equal(await worker.evaluate(async()=>(await chrome.storage.local.get('orbitAutofillProfileV1')).orbitAutofillProfileV1.firstName),'Alex');
  await panel.getByRole('button',{name:'Outreach',exact:true}).click();
  await workspace.getByRole('heading',{name:'Waiting for Chrome'}).waitFor();
});
