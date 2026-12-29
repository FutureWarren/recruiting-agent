import { api } from './api.js';
import { h, el, field, input, action, muted, link } from './ui.js';

const KEY='orbit.web.invite',CODE=/^[A-Za-z0-9_-]{24}$/,DAY=86400000;
const read=()=>{try{const saved=JSON.parse(localStorage.getItem(KEY) || 'null');return CODE.test(saved?.code) && Date.now()-saved.at<30*DAY?saved.code:null;}catch{return null;}};

// Someone opened a friend's link: remember it until they have signed in.
export function keepInvitation(){
  const url=new URL(location.href),code=url.searchParams.get('invite');
  if(code===null)return;
  url.searchParams.delete('invite');history.replaceState(history.state,'',url);
  if(CODE.test(code))try{localStorage.setItem(KEY,JSON.stringify({code,at:Date.now()}));}catch{/* signing up works without it */}
}
export async function invitationNotice(free){
  const code=read();if(!code)return null;
  const {invite}=await api('/api/referrals/invite/'+code,{authenticated:false}).catch(()=>({}));
  if(!invite)return null;
  return el('p',{class:'entry-invite'},el('strong',{},invite.inviter+' invited you.'),' Create your account and start with '+(free?free+invite.credits+' credits.':invite.credits+' extra credits.'));
}
// Once for each new account. An older account keeps what it has.
export async function claimInvitation(){
  const code=read();if(!code)return '';
  try{
    const {referral,credits}=await api('/api/referrals/claim',{method:'POST',body:{code}});
    localStorage.removeItem(KEY);
    return referral?.status==='awarded'?referral.inviter+' invited you: '+credits+' extra credits are in your balance.':'';
  }catch(error){
    if(error.status>=400 && error.status<500 && error.status!==429)localStorage.removeItem(KEY);
    return '';
  }
}

export async function invitePage(ctx){
  const page=el('div',{class:'invite-page'});
  let state;
  try{state=await api('/api/referrals',{signal:ctx.signal});}catch(error){if(ctx.signal.aborted)return page;}
  if(!state?.enabled){page.append(h('Invite friends'),muted('Invitations are unavailable right now.'),link('Billing and credits','#billing'));return page;}
  const free=ctx.auth?.creditSystem?.unified?.freeOnce || 0;
  // One place on the ring for each friend who counts.
  const ring=el('div',{class:'invite-ring','aria-hidden':'true'}),figure=el('strong',{}),words=el('span',{}),share=el('section',{class:'invite-share','aria-label':'Your link'});
  const count=()=>{
    ring.replaceChildren(...Array.from({length:state.maxInvites},(_,i)=>{const dot=el('i',{'data-joined':i<state.rewarded});dot.style.setProperty('--turn',(i/state.maxInvites*360-90)+'deg');return dot;}));
    figure.textContent=state.earnedCredits.toLocaleString();
    words.textContent='credits earned, '+state.rewarded+' of '+state.maxInvites+' friends joined';
  };
  function draw(){
    count();
    const status=el('p',{class:'invite-status',role:'status'});
    if(state.rewarded>=state.maxInvites){share.replaceChildren(muted('All '+state.maxInvites+' friends have joined. Thank you.'));return;}
    if(state.inviteUrl){
      const address=input(state.inviteUrl.replace(/^https:\/\//,''),{readonly:true,'aria-label':'Your invitation link'});
      address.addEventListener('focus',()=>address.select());
      share.replaceChildren(el('div',{class:'invite-link'},address,action('Copy link',async button=>{
        await navigator.clipboard.writeText(state.inviteUrl);button.textContent='Copied';setTimeout(()=>{button.textContent='Copy link';},1800);
      })),status);
      return;
    }
    const name=input(ctx.profile?.name || '',{maxlength:80,autocomplete:'name'});
    share.replaceChildren(field('Your name, as friends see it',name),action('Get my link',async()=>{
      if(!name.value.trim()){status.textContent='Enter your name first.';name.focus();return;}
      try{
        const made=await api('/api/referrals/link',{method:'POST',body:{displayName:name.value.trim(),consentPublicName:true},signal:ctx.signal});
        state={...state,...made};draw();share.querySelector('button').focus();
      }catch(error){if(!ctx.signal.aborted)status.textContent=error.message;}
    }),status);
  }
  draw();
  page.append(el('figure',{class:'invite-stage'},ring,el('figcaption',{},figure,words)),
    el('div',{class:'invite-words'},el('h1',{},'Bring a friend into orbit.'),
      el('p',{},'They start with '+(free+state.friendCredits)+' credits instead of '+free+'. You get '+state.inviterCredits+' as soon as they join.'),share,
      el('p',{class:'invite-note'},'For friends who are new to Orbit, up to '+state.maxInvites+'. Your credits stay until you use them.')));
  return page;
}
