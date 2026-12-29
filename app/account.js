import { api } from './api.js';
import { creditPrices } from './credit-prices.js';
import { firstMonth, orbitField, paidPlans, planName, stripeDoor, upgrades } from './plans.js';
import { subscriptionDialog, welcomeDialog, welcomePrice } from './offers.js';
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
    tool('Outreach',prices.person+' credits per person','3 when Orbit finds the address, '+(prices.person-3)+' when the email is ready. No address, no charge.'+(prices.opened?' From the side panel, for someone you found yourself: '+prices.opened+'.':''),'networking'),
    tool('Apply',prices.application+' credits per role','Once Orbit has filled in the form. Going back to the same role is free.','applications'),
    tool('HireVue','No credits',prices.hirevueMembers?'Included in every paid plan. '+prices.hirevueTrial+' free answers to try it.':'Use it as much as you like.'))):null;
  // What the balance still reaches, in the same orbit as on the plans page.
  let stage=null,reach=()=>{};
  if(prices){
    const tools=[['Outreach','people','person',prices.person],['Apply','applications','application',prices.application]],figure=el('strong',{}),key=el('p',{class:'plans-key'}),full=el('p',{class:'plans-roles'});
    const count=(price,credits=acct.credits?.remaining)=>Math.max(0,Math.floor((Number.isFinite(credits)?credits:0)/price)),most=()=>Math.max(count(prices.application),count(prices.application,acct.credits?.included),24);
    // A very large balance draws one dot for several.
    const each=Math.max(1,Math.ceil(most()/2500));
    let at=0,orbit;
    const say=dots=>{const [,many,one]=tools[at],n=Math.min(count(tools[at][3]),Math.round(dots*each));figure.textContent=amount(n)+' '+(n===1?one:many);};
    orbit=orbitField(ctx,[most()/each],say);
    const left=tools.map(()=>el('b',{}));
    const choices=el('fieldset',{class:'plans-choices billing-reach'},el('legend',{},'What your balance reaches'),el('i',{class:'plans-thumb','aria-hidden':'true'}),
      ...tools.map(([name,,one,price],n)=>{
        const radio=el('input',{type:'radio',name:'reach',value:name,checked:n===at});
        radio.addEventListener('change',()=>{at=n;reach();});
        return el('label',{},radio,el('span',{class:'plans-name'},el('b',{},name),el('small',{},price+' credits '+(one==='person'?'a person':'a role'))),el('span',{class:'plans-price'},left[n]));
      }));
    choices.style.setProperty('--of',tools.length);
    reach=()=>{
      choices.style.setProperty('--at',at);
      tools.forEach(([,many,one,price],n)=>{const all=count(price);left[n].textContent=amount(all)+' '+(all===1?one:many);});
      const [,,one,price]=tools[at],whole=count(price,acct.credits?.included);
      orbit.show(count(price)/each,whole>count(price)?[whole/each]:[]);
      full.textContent=whole>count(price)?'still within reach. The thin ring is your full '+(acct.plan==='free'?'free balance.':'plan.'):'within reach right now.';
      key.textContent=each>1?'Each dot is '+each+' '+tools[at][1]+'.':'Each dot is one '+(one==='person'?'person you can still write to.':'application Orbit can still fill in.');
    };
    stage={figure:el('figure',{class:'plans-stage'},orbit.field,el('figcaption',{},figure,full,key)),choices};
  }
  async function usage(){
    if(!prices)return;
    try{
      const spent=await api('/api/workspace/application-credits',{signal:ctx.signal});
      for(const [key,node] of Object.entries(used))node.textContent=Number.isFinite(spent[key])?amount(spent[key])+' used':'';
    }catch{/* the total above still stands */}
  }
  const checkout=stripeDoor(ctx,options,handoff);
  let managing,upgradable;
  function subscription(){
    // A balance refresh may also change subscription eligibility. Keep an
    // existing plan selection intact when only the balance has changed.
    const now=Boolean(acct.hasBilling),kind=acct.plan+(welcomePrice(ctx) || '');
    if(managing===now && (!prices || upgradable===kind))return;
    managing=now;upgradable=kind;
    options.replaceChildren();
    if(!ctx.auth.billingEnabled)options.append(muted('Online checkout is currently unavailable. Your existing plan stays in place.'));
    else if(managing && prices && acct.billingProvider==='stripe'){
      const next=upgrades(ctx)[0];
      if(next)options.append(el('p',{class:'plan-next'},el('strong',{},planName(next.id)),' gives you '+amount(next.credits)+' credits a month instead of '+amount(ctx.auth.plans.find(p=>p.id===acct.plan)?.credits)+'.'),
        link('Upgrade plan','#plans','primary'));
      else options.append(muted('You have '+planName(acct.plan)+'.'));
      const manage=el('button',{type:'button',class:'plan-manage'},'Manage subscription');
      manage.addEventListener('click',()=>subscriptionDialog(ctx,ending));
      options.append(manage);void ending();
      return;
    }
    else if(managing){
      if(acct.billingProvider==='stripe')options.append(muted('Open Stripe to review invoices and manage your subscription.'));
      options.append(action('Manage subscription',()=>checkout('portal',{}),true));
    }else if(prices && welcomePrice(ctx)){
      const starter=paidPlans(ctx).find(p=>p.id==='basic');
      options.append(action('Get '+amount(starter?.credits)+' credits for $'+welcomePrice(ctx),()=>{welcomeDialog(ctx);}),link('Compare plans','#plans'));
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
  // A cancelled plan runs to the end of what was paid. Stripe knows the day.
  const ends=el('p',{class:'plan-ends',role:'status'});box.append(ends);
  async function ending(){
    try{
      const {endsAt}=await api('/api/billing/stay',{signal:ctx.signal});
      ends.textContent=endsAt?planName(acct.plan)+' ends on '+new Date(endsAt).toLocaleDateString(undefined,{dateStyle:'long'})+'.':'';
    }catch{/* the plan above still stands */}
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
        prices && acct.plan==='free' && credits.remaining>0?'Your free credits are yours to use at any time. They are given once for each LinkedIn and do not refill.':
        acct.freeCreditsElsewhere===true && !(credits.remaining>0)?'This LinkedIn already got its free credits with another Orbit account. Sign in there to use what is left, or choose a plan here.':
        credits.remaining===0?(prices?'Your credits are used up.':'No credits available. Check your subscription before starting another paid task.'):
        'Reserved credits are held for work in progress and already excluded from your available balance.'));
    status.dataset.stale=String(stale);
    status.textContent=stale?(navigator.onLine?'Balance unavailable':'Offline · Balance unavailable'):
      'Checked at '+new Date().toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit',second:'2-digit'});
    subscription();reach();
  }
  window.addEventListener('orbit:balance-updated',()=>{render();void usage();},{signal:ctx.signal});
  window.addEventListener('offline',render,{signal:ctx.signal});
  render();void usage();
  return el('div',{class:'billing-page'+(stage?' has-orbit':'')},stage?el('div',{class:'billing-orbit'},stage.figure):null,el('div',{class:'billing-now'},h('Billing and credits',acct.email),balances,stage?.choices,box),costs,
    ctx.config?.invitations?el('section',{class:'plan-details billing-invite'},el('h2',{},'Invite friends'),el('p',{},'150 credits for you, 100 extra for them.'),link('Get your link','#invite')):null,link('Questions about a charge? Contact support','/support/'));
}
