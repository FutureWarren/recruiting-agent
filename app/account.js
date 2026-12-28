import { api } from './api.js';
import { creditPrices } from './credit-prices.js';
import { firstMonth, paidPlans, planName, stripeDoor } from './plans.js';
import { h, el, field, link, action, muted } from './ui.js';

export async function billing(ctx) {
  const acct=ctx.account;
  const amount=value=>Number.isFinite(value)?value.toLocaleString():'—';
  const balances=el('section',{class:'plan-balance','aria-label':'Credit balance'});
  const details=el('div',{class:'billing-snapshot'});
  const status=el('p',{class:'balance-check',role:'status'});
  const refresh=action('Refresh balance',async()=>{
    status.textContent='Checking your balance…';
    await ctx.refreshAccount();
    if(!ctx.signal.aborted)render();
  },true);
  balances.append(details,el('div',{class:'balance-actions'},status,ctx.refreshAccount?refresh:null));
  const box=el('section',{class:'plan-details'},el('h2',{},'Subscription'));
  const options=el('div',{class:'plan-options'});
  const handoff=el('p',{class:'billing-handoff',role:'status'});
  box.append(options,handoff);
  // What each tool costs and what this period's credits went to.
  const prices=creditPrices(ctx),used={};
  const tool=(name,price,note,key)=>{
    const spent=el('dd',{class:'credit-used'});if(key)used[key]=spent;
    return el('div',{},el('dt',{},name),el('dd',{},el('strong',{},price),el('span',{},note)),spent);
  };
  const costs=prices?el('section',{class:'plan-details credit-prices'},el('h2',{},'What credits pay for'),el('dl',{},
    tool('Networking',prices.person+' credits per person','3 when Orbit finds the address, '+(prices.person-3)+' when the email is ready. No address, no charge.'+(prices.opened?' From the side panel, for someone you found yourself: '+prices.opened+'.':''),'networking'),
    tool('Apply',prices.application+' credits per role','Once Orbit has filled in the form. Going back to the same role is free.','applications'),
    tool('HireVue','No credits',prices.hirevueMembers?'Included in every paid plan. '+prices.hirevueTrial+' free answers to try it.':'Use it as much as you like.'))):null;
  async function usage(){
    if(!prices)return;
    try{
      const spent=await api('/api/workspace/application-credits',{signal:ctx.signal});
      for(const [key,node] of Object.entries(used))node.textContent=Number.isFinite(spent[key])?amount(spent[key])+' used':'';
    }catch{/* the total above still stands */}
  }
  const checkout=stripeDoor(ctx,options,handoff);
  let managing;
  function subscription(){
    // A balance refresh may also change subscription eligibility. Keep an
    // existing plan selection intact when only the balance has changed.
    if(managing===Boolean(acct.hasBilling))return;
    managing=Boolean(acct.hasBilling);
    options.replaceChildren();
    if(!ctx.auth.billingEnabled)options.append(muted('Online checkout is currently unavailable. Your existing plan stays in place.'));
    else if(managing){
      if(acct.billingProvider==='stripe')options.append(muted('Open Stripe to review invoices and manage your subscription.'));
      options.append(action('Manage subscription',()=>checkout('portal',{}),true));
    }else if(prices)options.append(link('Choose a plan','#plans','primary'));
    // A server with the earlier prices has no plans page of its own.
    else if(ctx.auth.stripeCheckoutEnabled){
      const select=el('select',{});
      for(const p of paidPlans(ctx))
        select.append(el('option',{value:p.id},planName(p.id)+' · '+(firstMonth(ctx,p)?firstMonth(ctx,p)+' first month, then ':'')+'$'+p.priceUsd+(p.id==='jobpass'?' / 3 months':' / month')+' · '+amount(p.credits)+' credits'));
      if(select.options.length)options.append(field('Choose a plan',select),action('Continue to Stripe',()=>checkout('checkout',{plan:select.value})));
    }
    if(!options.childElementCount)options.append(muted('Plan changes are currently unavailable.'));
    if(managing || !prices)options.append(link('Compare plans',prices?'#plans':'/pricing/'));
  }
  function render(){
    const credits=acct.credits || {};
    const stale=!navigator.onLine || ctx.balanceUnavailable?.() || !Number.isFinite(credits.remaining);
    const row=(label,value)=>el('div',{},el('dt',{},label),el('dd',{},amount(value)));
    const through=Date.parse(acct.paidThrough || '');
    const state=(acct.subscriptionStatus || '').replaceAll('_',' ');
    details.replaceChildren(
      el('div',{class:'plan-heading'},el('h2',{},planName(acct.plan)),state?el('span',{},state):null,
        Number.isFinite(through)?el('small',{},'Paid through '+new Date(through).toLocaleDateString(undefined,{dateStyle:'medium'})):null),
      el('div',{class:'balance-ledger'},
        el('p',{class:'balance'},amount(credits.remaining),el('small',{},stale?' last known credits':' available credits')),
        el('dl',{},row('Included',credits.included),row('Used',credits.used),row('Reserved',credits.reserved))),
      muted(stale?'Refresh to verify the latest credit and subscription details.':
        prices && acct.plan==='free' && credits.remaining>0?'Your free credits are yours to use at any time. They are given once and do not refill.':
        credits.remaining===0?'No credits available. Check your subscription before starting another paid task.':
        'Reserved credits are held for work in progress and already excluded from your available balance.'));
    status.dataset.stale=String(stale);
    status.textContent=stale?(navigator.onLine?'Balance unavailable':'Offline · Balance unavailable'):
      'Checked at '+new Date().toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit',second:'2-digit'});
    subscription();
  }
  window.addEventListener('orbit:balance-updated',()=>{render();void usage();},{signal:ctx.signal});
  window.addEventListener('offline',render,{signal:ctx.signal});
  render();void usage();
  return el('div',{class:'billing-page'},h('Billing and credits',acct.email),balances,box,costs,link('Questions about a charge? Contact support','/support/'));
}
