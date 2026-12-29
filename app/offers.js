import { api } from './api.js';
import { creditPrices } from './credit-prices.js';
import { orbitField, paidPlans, planName, stripeDoor } from './plans.js';
import { el, action, link } from './ui.js';

const money=usd=>'$'+(Number.isInteger(usd)?usd:usd.toFixed(2));
const amount=value=>value.toLocaleString();
export const welcomePrice=ctx=>ctx.account?.welcomeOffer?.priceUsd || null;

function sheet(ctx,name,label){
  const dialog=el('dialog',{class:'orbit-offer '+name,'aria-labelledby':label});
  const local=new AbortController(),close=el('button',{type:'button',class:'setup-modal-close','aria-label':'Close'},'×');
  const end=()=>{local.abort();dialog.close();dialog.remove();};
  close.addEventListener('click',end);
  dialog.addEventListener('cancel',event=>{event.preventDefault();end();});
  dialog.addEventListener('click',event=>{if(event.target===dialog)end();});
  ctx.signal.addEventListener('abort',end,{once:true});
  // Going to another page also ends it.
  window.addEventListener('hashchange',end,{signal:local.signal});
  dialog.append(close);
  return {dialog,end,ctx:{...ctx,signal:local.signal},show(...content){dialog.append(...content);document.getElementById('workspace').append(dialog);dialog.showModal();dialog.querySelector('h2').focus({preventScroll:true});}};
}

// The free credits are used up. The orbit someone just filled grows to what the
// first month reaches, and the price comes down to what it costs.
export function welcomeDialog(ctx){
  const price=welcomePrice(ctx),starter=paidPlans(ctx).find(p=>p.id==='basic'),prices=creditPrices(ctx);
  if(!price || !starter || !prices || document.querySelector('.orbit-offer'))return false;
  const modal=sheet(ctx,'welcome-offer','offer-title'),{dialog}=modal;
  const before=Math.max(1,Math.round(prices.freeOnce/prices.person)),after=Math.round(starter.credits/prices.person);
  const figure=el('strong',{}),roles=el('span',{}),orbit=orbitField(modal.ctx,[before,after],n=>{
    const people=Math.min(after,n);figure.textContent=amount(people)+' people';roles.textContent='or '+amount(Math.floor(people*prices.person/prices.application))+' applications';
  });
  const burst=el('i',{class:'offer-burst','aria-hidden':'true'},...Array.from({length:18},(_,i)=>{const dot=el('b',{});dot.style.setProperty('--i',i);return dot;}));
  orbit.field.append(burst);
  const status=el('p',{class:'offer-status',role:'status'}),go=el('div',{class:'offer-go'}),door=stripeDoor(modal.ctx,go,status);
  go.append(action('Get '+amount(starter.credits)+' credits for '+money(price),()=>door('checkout',{plan:'basic'})));
  const cost=el('p',{class:'offer-price'},el('span',{class:'sr-only'},money(price)+' for the first month instead of '+money(starter.priceUsd)),
    el('span',{'aria-hidden':'true'},el('s',{},money(starter.priceUsd)),el('s',{},'$9.99'),el('b',{},money(price))));
  modal.show(
    el('figure',{class:'offer-stage'},orbit.field,el('figcaption',{},figure,roles)),
    el('div',{class:'offer-words'},el('h2',{id:'offer-title',tabindex:'-1'},'You unlocked a great deal.'),
      el('p',{},'Your free credits are used up. Keep going with '+Math.round(starter.credits/prices.freeOnce)+' times as many, at half the usual first month.'),
      cost,go,
      el('p',{class:'offer-note'},(prices.hirevueMembers?'HireVue is included. ':'')+'Then '+money(starter.priceUsd)+' a month until you cancel. You pay on Stripe.'),status,
      el('p',{class:'offer-other'},link('Compare plans','#plans'),ctx.config?.invitations?link('Invite a friend instead','#invite'):null)));
  const still=matchMedia('(prefers-reduced-motion:reduce)').matches;
  orbit.show(before,[after]);
  const grow=()=>{orbit.show(after,[before]);dialog.classList.add('is-unlocked');};
  if(still)grow();
  else{const timer=setTimeout(grow,1150);modal.ctx.signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});}
  return true;
}

const shownKey=owner=>'orbit.web.welcome-offer.'+owner;
// By itself once, when the credits run out. After that it waits in the sidebar.
export function offerWelcome(ctx){
  // Credits from a friend are used first.
  if(!welcomePrice(ctx) || ctx.account.credits?.remaining>=(creditPrices(ctx)?.person || 0) || document.querySelector('dialog[open]'))return false;
  try{if(localStorage.getItem(shownKey(ctx.owner)))return false;}catch{return false;}
  if(!welcomeDialog(ctx))return false;
  localStorage.setItem(shownKey(ctx.owner),new Date().toISOString());
  return true;
}

// The free credits come once for one LinkedIn. Said once, then Billing says it.
export function offerElsewhere(ctx){
  if(ctx.account?.freeCreditsElsewhere!==true || ctx.account.credits?.remaining>=(creditPrices(ctx)?.person || 0) || document.querySelector('dialog[open]'))return false;
  const key='orbit.web.free-credits-elsewhere.'+ctx.owner;
  try{if(localStorage.getItem(key))return false;localStorage.setItem(key,new Date().toISOString());}catch{return false;}
  const modal=sheet(ctx,'subscription-sheet','elsewhere-title');
  modal.show(el('div',{class:'offer-words'},el('h2',{id:'elsewhere-title',tabindex:'-1'},'This LinkedIn already got its free credits.'),
    el('p',{},'They are in another Orbit account. Sign in there to use what is left, or choose a plan here.'),
    el('div',{class:'offer-go'},action('See plans',()=>{modal.end();location.hash='plans';}))));
  return true;
}

// Card and invoices on Stripe, or the way out, with one offer before it.
export function subscriptionDialog(ctx,onChange=()=>{}){
  if(document.querySelector('.orbit-offer'))return;
  const modal=sheet(ctx,'subscription-sheet','subscription-title'),plan=planName(ctx.account.plan);
  const title=el('h2',{id:'subscription-title',tabindex:'-1'},plan),text=el('p',{}),go=el('div',{class:'offer-go'}),status=el('p',{class:'offer-status',role:'status'});
  const door=stripeDoor(modal.ctx,go,status),leave=()=>door('portal',{intent:'cancel'});
  const quiet=(label,run)=>{const button=action(label,run,true);button.className='offer-quiet';return button;};
  async function cancel(){
    let standing=null;
    try{standing=await api('/api/billing/stay',{signal:modal.ctx.signal});}catch{/* cancelling works without an offer */}
    if(modal.ctx.signal.aborted)return;
    const offer=standing?.offer;
    if(!offer)return leave();
    const season=offer.months===3;
    title.textContent='Keep '+plan+' for '+money(offer.priceUsd)+(season?'.':' a month.');
    text.textContent=season?'Your next renewal costs half: '+money(offer.priceUsd)+' instead of '+money(offer.listUsd)+' for three months. Your credits stay the same.':
      'Your next '+offer.renewals+' months cost '+money(offer.priceUsd)+' each instead of '+money(offer.listUsd)+'. Your credits stay the same.';
    go.replaceChildren(action('Keep '+plan+' for '+money(offer.priceUsd),async()=>{
      status.textContent='';
      try{await api('/api/billing/stay',{method:'POST',body:{},signal:modal.ctx.signal});}
      catch(error){if(!modal.ctx.signal.aborted)status.textContent=error.message;return;}
      title.textContent='You’re all set.';
      text.textContent=season?'Your next renewal costs '+money(offer.priceUsd)+'.':'Your next '+offer.renewals+' payments are '+money(offer.priceUsd)+' each.';
      go.replaceChildren(action('Done',modal.end));onChange();
    }),quiet('Cancel anyway',leave));
    go.querySelector('button').focus();
  }
  text.textContent='Change your card or see invoices on Stripe.';
  go.append(action('Card and invoices',()=>door('portal',{}),true),quiet('Cancel plan',cancel));
  modal.show(el('div',{class:'offer-words'},title,text,go,status));
}
