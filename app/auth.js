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
  let pending;
  try { pending=JSON.parse(sessionStorage.getItem(FLOW)); }
  catch { /* Clear the incomplete callback below and allow another sign-in. */ }
  sessionStorage.removeItem(FLOW);
  history.replaceState(null,'','/app/' + (pending?.route || ''));
  if (!pending || pending.flowId !== params.get('flowId') || pending.state !== params.get('state') ||
      Date.now() - pending.created > 10 * 60_000 || !params.get('code')) throw Error('LinkedIn sign-in expired or was cancelled. Please try again.');
  const reply = await api('/api/auth/linkedin/exchange', { method:'POST', authenticated:false, body:{
    flowId:pending.flowId, verifier:pending.verifier, code:params.get('code')
  }});
  setSession(reply.token);
  return true;
}

export async function googleButton(element, clientId, onLogin, onError) {
  if (!window.google?.accounts?.id) {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      const fail=()=>{
        clearTimeout(timeout);
        script.remove();
        reject(Error('Google sign-in could not load. Check your connection or allow accounts.google.com, then retry.'));
      };
      const timeout=setTimeout(fail,12000);
      script.onload = () => {clearTimeout(timeout);if(window.google?.accounts?.id)resolve();else fail();};
      script.onerror = fail;
      document.head.append(script);
    });
  }
  if (!element.isConnected) return;
  google.accounts.id.initialize({ client_id:clientId, auto_select:false, callback:async response => {
    try {
      if (!element.isConnected) return;
      const reply = await api('/api/auth/google', { method:'POST', authenticated:false, body:{idToken:response.credential} });
      setSession(reply.token);
      await onLogin();
    } catch (error) { onError(error); }
  }});
  google.accounts.id.renderButton(element, { locale:document.documentElement.lang || 'en', theme:'filled_black', size:'large', shape:'rectangular', text:'continue_with', width:Math.max(200,Math.min(400,Math.floor(element.getBoundingClientRect().width))) });
}
