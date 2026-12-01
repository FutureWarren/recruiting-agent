import { api, setSession } from './api.js';

const FLOW = 'orbit.web.linkedin-flow.v1';
const encode = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
const nonce = () => encode(crypto.getRandomValues(new Uint8Array(32)));

export async function startLinkedIn(config) {
  const state = nonce(), verifier = nonce();
  const challenge = encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const { flowId, openUrl } = await api('/api/auth/linkedin/start', {
    method:'POST', authenticated:false, body:{ challenge, state, intent:'sign_in', redirectUri:location.origin + '/app/' }
  });
  const target = new URL(openUrl);
  if (target.origin !== config.linkedinAuthOrigin || target.pathname !== '/api/auth/linkedin/open') throw Error('Unexpected sign-in destination.');
  sessionStorage.setItem(FLOW, JSON.stringify({ flowId, state, verifier, created:Date.now(), route:location.hash }));
  location.assign(target.href);
}

export async function finishLinkedIn() {
  const params = new URLSearchParams(location.search);
  if (!params.has('flowId')) return;
  const pending = JSON.parse(sessionStorage.getItem(FLOW) || 'null');
  sessionStorage.removeItem(FLOW);
  history.replaceState(null,'','/app/' + (pending?.route || ''));
  if (!pending || pending.flowId !== params.get('flowId') || pending.state !== params.get('state') ||
      Date.now() - pending.created > 10 * 60_000 || !params.get('code')) throw Error('LinkedIn sign-in expired or was cancelled. Please try again.');
  const reply = await api('/api/auth/linkedin/exchange', { method:'POST', authenticated:false, body:{
    flowId:pending.flowId, verifier:pending.verifier, code:params.get('code')
  }});
  sessionStorage.removeItem(AUTH0_LOGIN);
  setSession(reply.token);
}

export async function googleButton(element, clientId, onLogin, onError) {
  if (!window.google?.accounts?.id) {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.onload = resolve;
      script.onerror = () => reject(Error('Google sign-in could not load. Refresh to try again.'));
      document.head.append(script);
    });
  }
  if (!element.isConnected) return;
  google.accounts.id.initialize({ client_id:clientId, auto_select:false, callback:async response => {
    try {
      if (!element.isConnected) return;
      const reply = await api('/api/auth/google', { method:'POST', authenticated:false, body:{idToken:response.credential} });
      sessionStorage.removeItem(AUTH0_LOGIN);
      setSession(reply.token);
      await onLogin();
    } catch (error) { onError(error); }
  }});
  google.accounts.id.renderButton(element, { theme:'outline', size:'large', shape:'pill', text:'continue_with' });
}


const AUTH0_LOGIN='orbit.web.auth0.login.v1';
const callbackUrl=()=>location.origin+'/app/';
const safeRoute=route=>typeof route==='string' && /^#[a-z][a-z0-9-]*(?:\/[a-zA-Z0-9-]+)?$/.test(route) && route.length<=100 ? route : '';

async function auth0Client(config) {
  const provider=config?.auth0;
  if(!provider?.enabled || typeof provider.domain!=='string' || !/^[a-z0-9.-]+$/i.test(provider.domain) ||
     typeof provider.clientId!=='string' || !provider.clientId || typeof provider.audience!=='string' || !provider.audience) {
    throw Error('Auth0 sign-in is unavailable in this workspace.');
  }
  const {Auth0Client}=await import('./vendor/auth0-spa.js');
  return new Auth0Client({
    domain:provider.domain,clientId:provider.clientId,cacheLocation:'memory',useRefreshTokens:false,
    authorizationParams:{audience:provider.audience,scope:'openid profile email orbit:session',redirect_uri:callbackUrl()}
  });
}

export async function startAuth0(config) {
  const client=await auth0Client(config);
  await client.loginWithRedirect({appState:{route:safeRoute(location.hash)}});
}

let callbackInProgress;
export async function finishAuth0(config) {
  if(callbackInProgress)return callbackInProgress;
  const url=new URL(location.href), params=url.searchParams;
  if(url.pathname!=='/app/' || params.has('gmail') || params.has('flowId') ||
    (!params.has('code') && !params.has('error')))return false;
  // Keep the authorization code out of refresh, history and later navigation.
  const received=url.href;
  history.replaceState(null,'','/app/'+safeRoute(url.hash));
  const pending=(async()=>{
    try {
      if(!params.get('state'))throw Error('missing_state');
      const client=await auth0Client(config);
      const {appState}=await client.handleRedirectCallback(received);
      const access=await client.getTokenSilently({cacheMode:'cache-only'});
      if(!access)throw Error('missing_access_token');
      const response=await fetch('/api/auth/auth0/session',{method:'POST',credentials:'omit',cache:'no-store',
        redirect:'error',headers:{Authorization:'Bearer '+access,Accept:'application/json'}});
      if(!response.ok)throw Error('session_exchange_failed');
      const result=await response.json();
      if(typeof result.token!=='string' || !result.token)throw Error('missing_session');
      setSession(result.token);
      sessionStorage.setItem(AUTH0_LOGIN,JSON.stringify([config.auth0.domain,config.auth0.clientId]));
      history.replaceState(null,'','/app/'+safeRoute(appState?.route));
      return true;
    } catch {
      throw Error(params.get('error')==='access_denied'?'Sign-in was cancelled. You can try again.':
        'Orbit could not finish Auth0 sign-in. Start a new sign-in or choose another available method.');
    }
  })();
  callbackInProgress=pending;
  try {return await pending;} finally {callbackInProgress=undefined;}
}

export async function logoutAuth0(config) {
  const login=sessionStorage.getItem(AUTH0_LOGIN);
  sessionStorage.removeItem(AUTH0_LOGIN);
  if(!login || !config?.auth0?.enabled || login!==JSON.stringify([config.auth0.domain,config.auth0.clientId]))return false;
  try {
    const client=await auth0Client(config);
    await client.logout({logoutParams:{returnTo:callbackUrl()}});
    return true;
  } catch {
    // The caller already cleared the Orbit and Tracker sessions. Keep its login
    // fallback available even if this build's provider bundle fails to load.
    return false;
  }
}
