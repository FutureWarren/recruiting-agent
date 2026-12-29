import { api } from './api.js';
import { creditPrices } from './credit-prices.js';
import { h, el, link, action, muted, navigateProvider } from './ui.js';

export const planName=id=>({basic:'Starter',jobpass:'Recruiting Season Pass'})[id] ||
  (id || 'Plan unavailable').replace(/^./,s=>s.toUpperCase());
export const paidPlans=ctx=>(ctx.auth?.plans || []).filter(p=>p.id!=='free' && p.priceUsd>0).sort((a,b)=>a.priceUsd-b.priceUsd);
// Stripe takes the first-month discount off by itself, for a first plan only.
// Once the free credits are used up the server lowers it further.
export const firstMonth=(ctx,p)=>p.id==='basic' && p.priceUsd===19 && ctx.account.starterIntroEligible?'$'+(ctx.account.welcomeOffer?.priceUsd || 9.99):'';
// The larger monthly plans a member can move to without a second subscription.
const MONTHLY=['basic','pro','power'];
export const upgrades=ctx=>ctx.auth?.paidUpgradesEnabled && ctx.account.hasBilling && ctx.account.billingProvider==='stripe' && MONTHLY.includes(ctx.account.plan)?
  paidPlans(ctx).filter(p=>MONTHLY.indexOf(p.id)>MONTHLY.indexOf(ctx.account.plan)):[];

// The way to Stripe, for the plans page and for managing a subscription.
export function stripeDoor(ctx,controls,status){
  let opening=false;
  return async(path,body)=>{
    if(opening || ctx.signal.aborted)return;
    opening=true;controls.inert=true;status.textContent='Opening Stripe…';
    try{
      const receipt=await api('/api/billing/'+path,{method:'POST',body,signal:ctx.signal});
      if(!ctx.signal.aborted)navigateProvider(receipt.url,['checkout.stripe.com','billing.stripe.com',location.hostname]);
    }catch(error){
      if(!ctx.signal.aborted)status.textContent=error.message+' Check your subscription before retrying.';
    }finally{controls.inert=false;opening=false;}
  };
}

const TURN=Math.PI*(3-Math.sqrt(5)),DOTS=4000;

// One dot for each person the plan reaches, inside the Orbit ring. All plans
// share one scale, so a larger plan is a larger orbit by exactly that much.
export function orbitField(ctx,sizes,onCount){
  const canvas=el('canvas',{'aria-hidden':'true'}),moon=el('i',{class:'orbit-moon','aria-hidden':'true'});
  const field=el('div',{class:'orbit-field'},canvas,moon);
  const still=matchMedia('(prefers-reduced-motion:reduce)'),paint=canvas.getContext('2d');
  const largest=Math.sqrt(Math.max(1,...sizes));
  let size=0,unit=1,gap=0,front=0,speed=0,goal=0,count=0,frame=0,last=0,rings=sizes,pointer=null,reach=0,shades=[],line='';
  const rgb=name=>{paint.fillStyle='#000';paint.fillStyle=getComputedStyle(field).getPropertyValue(name).trim();return paint.fillStyle.match(/[\da-f]{2}/gi).map(x=>parseInt(x,16));};
  function colours(){
    const ink=rgb('--ink'),accent=rgb('--accent');
    shades=Array.from({length:24},(_,i)=>'rgb('+ink.map((c,k)=>Math.round(c+(accent[k]-c)*(i/23))).join(' ')+')');
    line=shades[0];
  }
  function draw(){
    if(!size)return;
    const middle=size/2,ratio=canvas.width/size,ring=front*unit+gap;
    paint.setTransform(ratio,0,0,ratio,0,0);paint.clearRect(0,0,size,size);
    paint.strokeStyle=line;paint.lineWidth=1;paint.globalAlpha=.1;
    for(const n of rings.filter(n=>Math.sqrt(n)>front+.5)){paint.beginPath();paint.arc(middle,middle,Math.sqrt(n)*unit+gap,0,7);paint.stroke();}
    const total=Math.min(DOTS,Math.ceil(front*front));
    for(let i=0;i<total;i++){
      const far=Math.sqrt(i+.5),grown=Math.min(1,(front*front-i)/Math.min(3.2*front,front*front*.35));if(grown<=0)continue;
      let x=middle+Math.cos(i*TURN)*far*unit,y=middle+Math.sin(i*TURN)*far*unit,scale=grown;
      if(reach>.01){
        const dx=x-pointer.x,dy=y-pointer.y,near=Math.max(0,1-Math.hypot(dx,dy)/64);
        if(near){const push=near*near*reach;scale*=1+push*1.1;x+=dx*push*.16;y+=dy*push*.16;}
      }
      const edge=Math.max(0,1-(front-far)*unit/(size*.17));
      paint.globalAlpha=.34+.66*edge;paint.fillStyle=shades[Math.round(edge*23)];
      paint.beginPath();paint.arc(x,y,unit*.43*scale,0,7);paint.fill();
    }
    paint.globalAlpha=1;paint.lineWidth=Math.max(3,size*.0105);
    paint.beginPath();paint.arc(middle,middle,Math.max(0,ring),0,7);paint.stroke();
    field.style.setProperty('--ring',ring.toFixed(2)+'px');
  }
  function tick(now){
    const step=Math.min(.032,(now-last)/1000 || .016);last=now;
    speed+=((goal-front)*58-speed*12.4)*step;front=Math.max(0,front+speed*step);
    const over=pointer?.inside?1:0;reach+=(over-reach)*Math.min(1,step*9);
    const settled=Math.abs(goal-front)<.02 && Math.abs(speed)<.05;
    if(settled){front=goal;speed=0;}
    draw();onCount(settled?count:Math.min(Math.max(count,sizes.at(-1)),Math.round(front*front/10)*10));
    frame=!settled || Math.abs(over-reach)>.01?requestAnimationFrame(tick):0;
  }
  function run(){
    if(!size || ctx.signal.aborted)return;
    if(still.matches){front=goal;reach=0;draw();onCount(count);return;}
    if(!frame){last=performance.now();frame=requestAnimationFrame(tick);}
  }
  const watch=new ResizeObserver(([entry])=>{
    const next=Math.round(entry.contentRect.width);if(!next || next===size)return;
    size=next;gap=size*.032;unit=(size*.47-gap)/largest;
    canvas.width=canvas.height=Math.round(size*Math.min(3,devicePixelRatio || 1));
    colours();draw();run();
  });
  watch.observe(field);
  const theme=new MutationObserver(()=>{colours();draw();});
  theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
  matchMedia('(prefers-color-scheme:dark)').addEventListener('change',()=>{colours();draw();},{signal:ctx.signal});
  field.addEventListener('pointermove',event=>{
    if(event.pointerType==='touch' || still.matches)return;
    const box=field.getBoundingClientRect();pointer={x:event.clientX-box.left,y:event.clientY-box.top,inside:true};run();
  });
  field.addEventListener('pointerleave',()=>{if(pointer){pointer.inside=false;run();}});
  ctx.signal.addEventListener('abort',()=>{cancelAnimationFrame(frame);watch.disconnect();theme.disconnect();},{once:true});
  return {field,show(n,outlines=sizes){count=n;rings=outlines;goal=Math.sqrt(Math.min(DOTS,n));run();}};
}

export async function plansPage(ctx){
  const acct=ctx.account,prices=creditPrices(ctx),plans=paidPlans(ctx);
  const amount=value=>value.toLocaleString();
  if(!prices || !plans.length)return el('div',{class:'plans-page plans-empty'},h('Plans'),
    muted('Plans are unavailable right now. Your existing plan stays in place.'),link('Billing and credits','#billing'));
  const people=p=>Math.floor(p.credits/prices.person),season=p=>p.id==='jobpass';
  const figure=el('strong',{}),roles=el('p',{class:'plans-roles'});
  const orbit=orbitField(ctx,plans.map(people),n=>{figure.textContent=amount(n)+' people';});
  const note=el('p',{class:'plans-note'}),status=el('p',{class:'plans-status',role:'status'}),go=el('div',{class:'plans-go'});
  const door=stripeDoor(ctx,go,status);
  let chosen=upgrades(ctx)[0] || plans.find(p=>p.id===acct.plan) || plans[0];

  const choices=el('fieldset',{class:'plans-choices'},el('legend',{},'Plan'),el('i',{class:'plans-thumb','aria-hidden':'true'}),
    ...plans.map(p=>{
      const radio=el('input',{type:'radio',name:'plan',value:p.id,checked:p===chosen});
      radio.addEventListener('change',()=>{chosen=p;status.textContent='';render();});
      const intro=firstMonth(ctx,p);
      return el('label',{},radio,
        el('span',{class:'plans-name'},el('b',{},planName(p.id)),el('small',{},amount(p.credits)+' credits '+(season(p)?'for the season':'a month'),
          p.id===acct.plan?el('em',{},'Your plan'):null)),
        el('span',{class:'plans-price'},el('b',{},intro || '$'+p.priceUsd),el('small',{},intro?'first month, then $'+p.priceUsd:season(p)?'for 3 months':'a month')));
    }));

  function render(){
    choices.style.setProperty('--at',plans.indexOf(chosen));choices.style.setProperty('--of',plans.length);
    orbit.show(people(chosen));
    roles.textContent='or '+amount(Math.floor(chosen.credits/prices.application))+' applications, '+(season(chosen)?'over three months.':'every month.');
    const intro=firstMonth(ctx,chosen),mine=chosen.id===acct.plan;
    note.textContent='';
    if(!ctx.auth.billingEnabled || !acct.hasBilling && !ctx.auth.stripeCheckoutEnabled)
      go.replaceChildren(muted('Online checkout is unavailable right now. Your existing plan stays in place.'));
    else if(acct.hasBilling){
      const higher=upgrades(ctx),plan=chosen.id;
      if(!ctx.auth.paidUpgradesEnabled){
        go.replaceChildren(action('Manage subscription',()=>door('portal',{})));
        note.textContent='Change or cancel your plan and see invoices'+(acct.billingProvider==='stripe'?' on Stripe.':'.');
      }else{
        const up=higher.some(p=>p.id===plan),button=action(mine?'You have '+planName(plan):'Upgrade to '+planName(plan),()=>door('checkout',{plan}));
        button.disabled=!up;
        if(!up && !mine)button.textContent=planName(plan);
        go.replaceChildren(button);
        note.textContent=up?'You pay only the difference for the rest of this month. The exact amount is shown before you confirm.':
          mine?(higher.length?'':'This is your plan.'):'You can choose '+planName(plan)+' once '+planName(acct.plan)+' has ended.';
      }
    }else if(mine)go.replaceChildren(el('button',{type:'button',class:'primary',disabled:true},'You have '+planName(chosen.id)));
    else{
      const plan=chosen.id;
      go.replaceChildren(action('Continue with '+planName(plan),()=>door('checkout',{plan})));
      note.textContent=(intro?intro+' today, then $'+chosen.priceUsd+' a month':'$'+chosen.priceUsd+(season(chosen)?' every three months':' a month'))+
        ' until you cancel. You pay on Stripe, any tax is shown there first.';
    }
  }
  // Only a changed plan matters here, not every new balance.
  const standing=()=>acct.plan+Boolean(acct.hasBilling);let shown=standing();
  window.addEventListener('orbit:balance-updated',()=>{if(shown!==standing()){shown=standing();render();}},{signal:ctx.signal});
  render();
  const cost=(name,price)=>el('div',{},el('dt',{},name),el('dd',{},price));
  return el('div',{class:'plans-page'},
    el('header',{class:'plans-head'},el('h1',{},'Choose your orbit.'),el('p',{},'One balance for the people you reach and the roles you apply to.')),
    el('figure',{class:'plans-stage'},orbit.field,el('figcaption',{},figure,roles,el('p',{class:'plans-key'},'Each dot is one person you can reach.'))),
    el('div',{class:'plans-buy'},choices,go,note,status),
    el('dl',{class:'plans-costs'},cost('Outreach',prices.person+' credits a person'),cost('Apply',prices.application+' credits a role'),
      cost('HireVue',prices.hirevueMembers?'Included, no credits':'No credits')),
    link('See your balance and usage','#billing','plans-back'));
}
