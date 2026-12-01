import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {chromium} from 'playwright';
import {readFile} from 'node:fs/promises';

process.env.SITE_TEST_ROOT='dist-web';
const {serve}=await import('./static-server.mjs');
const sdk=new URL('../dist-web/app/vendor/auth0-spa.js',import.meta.url);
const provider={enabled:true,domain:'orbit-auth.fixture.invalid',clientId:'orbit-spa-fixture',audience:'https://api.orbit.fixture.invalid'};
const providerOrigin='https://'+provider.domain;
const orbitSession='fixture.'+Buffer.from(JSON.stringify({sub:'orbit-account'})).toString('base64url')+'.fixture';
const key=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey;
const loginButton=page=>page.getByRole('button',{name:/continue with auth0|sign in with auth0|^sign in$|^sign in or sign up$|^continue securely$/i}).first();

function signedClaims(claims) {
  const enc=data=>Buffer.from(JSON.stringify(data)).toString('base64url');
  const payload=enc({alg:'RS256',typ:'JWT',kid:'test-only'})+'.'+enc(claims);
  return payload+'.'+sign('RSA-SHA256',Buffer.from(payload),key).toString('base64url');
}

test('release contains the exact pinned official SDK served by the workspace origin',async()=>{
  const installed=new URL('../node_modules/@auth0/auth0-spa-js/',import.meta.url);
  const [built,source,pkg]=await Promise.all([readFile(sdk),readFile(new URL('dist/auth0-spa-js.production.esm.js',installed)),
    readFile(new URL('../package.json',import.meta.url),'utf8')]);
  assert.deepEqual(built,source);
  assert.match(JSON.parse(pkg).dependencies['@auth0/auth0-spa-js'],/^\d+\.\d+\.\d+$/);
});

test('Universal Login PKCE, callback, account-bound fallback and provider logout through the workspace',async()=>{
  const server=await serve(),browser=await chromium.launch({headless:true}),ctx=await browser.newContext(),page=await ctx.newPage();
  page.setDefaultTimeout(7000);
  const callback=server.base+'/app/';
  let decision='allow',offer,minted,tokenCalls=0,exchanges=0,logoutCount=0,trackerLogout=0;
  const documents=[],errors=[],apiCalls=[];
  page.on('pageerror',e=>errors.push(e.message));
  try {
    await ctx.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin===providerOrigin){
        if(url.pathname==='/authorize'){
          const p=url.searchParams;
          assert.equal(p.get('response_type'),'code');assert.equal(p.get('code_challenge_method'),'S256');
          assert.equal(p.get('redirect_uri'),callback);assert.equal(p.get('audience'),provider.audience);assert.equal(p.get('client_id'),provider.clientId);
          assert.deepEqual(new Set(p.get('scope').split(' ')),new Set(['openid','profile','email','orbit:session']));
          const code=randomBytes(16).toString('hex');offer={code,challenge:p.get('code_challenge'),nonce:p.get('nonce')};
          const target=new URL(callback);target.searchParams.set('state',p.get('state'));
          if(decision==='allow')target.searchParams.set('code',code);else target.searchParams.set('error','access_denied');
          return route.fulfill({contentType:'text/html',body:'<a href="'+target.href.replaceAll('&','&amp;')+'">Complete fixture sign-in</a>'});
        }
        if(url.pathname==='/oauth/token'){
          assert.equal(req.method(),'POST');assert.ok(offer);
          const p=new URLSearchParams(req.postData());
          assert.equal(p.get('grant_type'),'authorization_code');assert.equal(p.get('code'),offer.code);assert.equal(p.get('redirect_uri'),callback);
          assert.equal(createHash('sha256').update(p.get('code_verifier')).digest('base64url'),offer.challenge);
          const now=Math.floor(Date.now()/1000),sub='auth0|fixture-user',iss=providerOrigin+'/';
          minted=signedClaims({iss,sub,aud:provider.audience,scope:'orbit:session',exp:now+3600,iat:now,azp:provider.clientId});
          const idToken=signedClaims({iss,sub,aud:provider.clientId,iat:now,exp:now+3600,nonce:offer.nonce});
          tokenCalls++;offer=null;
          return route.fulfill({headers:{'access-control-allow-origin':server.base},json:{access_token:minted,id_token:idToken,expires_in:3600,token_type:'Bearer',scope:'openid profile email orbit:session'}});
        }
        if(url.pathname==='/v2/logout' || url.pathname==='/oidc/logout'){
          const returnTo=url.searchParams.get('returnTo')??url.searchParams.get('post_logout_redirect_uri');
          assert.equal(returnTo,callback);logoutCount++;
          return route.fulfill({status:302,headers:{location:callback}});
        }
        if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':server.base,'access-control-allow-methods':'POST','access-control-allow-headers':'content-type,auth0-client'}});
        throw Error('Unexpected fixture provider path '+url.pathname);
      }
      if(url.origin!==server.base)return route.abort();
      if(!url.pathname.startsWith('/api/')){documents.push(url.pathname);return route.continue();}
      const path=url.pathname,auth=req.headers().authorization;
      apiCalls.push(path);
      const json=(body,status=200)=>route.fulfill({status,json:body});
      if(path==='/api/workspace/config')return json({enabled:true});
      if(path==='/api/auth/config')return json({accountsEnabled:true,auth0:provider,linkedinEnabled:true,linkedinAuthOrigin:server.base});
      if(path==='/api/auth/auth0/session'){
        assert.equal(req.method(),'POST');assert.equal(auth,'Bearer '+minted);assert.equal(req.postData(),null);
        exchanges++;return json({token:orbitSession});
      }
      if(path==='/api/tracker/me')return json({csrf:'local-tracker-csrf'});
      if(path==='/api/tracker/logout'){assert.equal(req.headers()['x-tracker-csrf'],'local-tracker-csrf');trackerLogout++;return json({ok:true});}
      if(auth!=='Bearer '+orbitSession)return json({error:'Sign in'},401);
      if(path==='/api/me')return json({account:{email:'test@example.test',plan:'free'}});
      if(path==='/api/workspace/profile')return json({profile:{name:'Test',goal:'Meet peers',preferences:'',savedGoals:[]}});
      if(path==='/api/workspace/migration')return json({enabled:false,imports:[]});
      if(path==='/api/extension-beta/state')return json({status:'Stopped'});
      if(path==='/api/tracker/gmail/status')return json({status:'not_connected'});
      return json({error:'fixture path'},404);
    });
    await page.goto(callback+'#settings');
    await page.getByRole('button',{name:'Continue with LinkedIn'}).waitFor();
    await loginButton(page).click();
    await page.getByRole('link',{name:'Complete fixture sign-in'}).click();
    await page.getByRole('button',{name:'Sign out',exact:true}).waitFor();
    assert.equal(page.url(),callback+'#settings');
    assert.equal(tokenCalls,1);assert.equal(exchanges,1);
    assert.ok(documents.includes('/app/vendor/auth0-spa.js'));
    const secrets=await page.evaluate(()=>JSON.stringify([Object.entries(localStorage),Object.entries(sessionStorage)]));
    assert.ok(!secrets.includes(minted));
    await page.reload();await page.getByRole('button',{name:'Sign out',exact:true}).click();
    await loginButton(page).waitFor();
    assert.equal(trackerLogout,1);assert.equal(logoutCount,1);
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('orbit.web.session.v1')),null);
    decision='cancel';await loginButton(page).click();await page.getByRole('link',{name:'Complete fixture sign-in'}).click();
    await page.getByText(/sign-in was cancelled/i).waitFor();await loginButton(page).waitFor();
    assert.equal(new URL(page.url()).search,'');
    assert.equal(tokenCalls,1);assert.equal(exchanges,1);
    await page.goto(callback+'?code=unmatched&state=unmatched');
    await page.getByText(/could not finish Auth0 sign-in/i).waitFor();await loginButton(page).waitFor();
    assert.equal(tokenCalls,1);assert.equal(exchanges,1);
    assert.ok(!apiCalls.includes('/api/tracker/gmail/start'));assert.deepEqual(errors,[]);
  } finally {await ctx.close();await browser.close();await server.close();}
});
