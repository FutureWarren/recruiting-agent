import { el } from './ui.js';
import { glyph } from './navigation.js';

// Spread the bubbles around the tracks with room for a larger selection.
const angles=Array.from({length:7},(_,i)=>-108+i*360/7);
const normalize=value=>String(value || '').toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu,' ').trim();
function matches(item,facts){
  if(!item)return [];
  const {action,title,why,prompt}=item,scope=action.scope || {};
  const text=' '+normalize([title,prompt,action.title,action.company,scope.field,scope.company,scope.place,
    scope.people==='alumni' && scope.school,...(why || []).map(one=>one.text)].filter(Boolean).join(' '))+' ';
  const headline=' '+normalize(title)+' ';
  const position=f=>{const i=headline.indexOf(' '+normalize(f.text)+' ');return i<0?Infinity:i;};
  return facts.filter(f=>{
    const term=normalize(f.text);
    return term && (text.includes(' '+term+' ') || term==='nyu' && text.includes(' new york university '));
  }).sort((a,b)=>position(a)-position(b));
}

function subject(item,bodies){
  if(!item)return null;
  const {action,about}=item,id=about || action.applicationId || action.contactId;
  const found=bodies.find(b=>b.id===id);
  if(found)return found;
  const company=action.company || action.roles?.[0]?.company;
  if(!company)return null;
  const same=bodies.filter(b=>b.kind==='role' && normalize(b.name)===normalize(company));
  if(!id && same.length===1 && (!action.title || normalize(same[0].detail)===normalize(action.title)))return same[0];
  return {id:id || item.id,name:company,kind:'role',detail:action.title,href:action.applicationId?'#applications/'+action.applicationId:'#applications'};
}

function arrange(bodies,facts,current,options,direction){
  const entries=new Map();
  function add(key,kind,name,href,detail){
    if(!entries.has(key))entries.set(key,{key,kind,name,href,detail});
    return entries.get(key);
  }
  const body=b=>add('body:'+b.id,b.kind,b.name,b.href,b.detail);
  const fact=f=>add('fact:'+f.text,f.kind,f.text,f.href,f.small);
  for(const item of [current,...options].filter(Boolean)){
    const main=subject(item,bodies),related=matches(item,facts);
    const nodes=[...(main?[body(main)]:[]),...related.map(fact)];
    if(item===current && (direction || !nodes.length)){
      const name=direction || item.action.scope?.field || item.action.title || item.title;
      if(name && !nodes.some(n=>normalize(n.name)===normalize(name))){
        nodes.unshift(add('step:'+item.id,'step',name,null,item.title));
      }
    }
    nodes.forEach((n,i)=>{
      if(item===current && i<3)n.focus=i===0?'main':'related';
      if(!n.action && !n.focus)n.action=item;
    });
  }
  facts.forEach(fact);
  bodies.forEach(body);
  const all=[...entries.values()];
  const choose=(kind,test=()=>true)=>all.find(n=>n.kind===kind && test(n));
  const roles=all.filter(n=>n.kind==='role');
  const preferred=[roles[0],choose('school'),choose('skill'),roles[1],choose('goal'),
    choose('life',n=>n.name.length<=11) || choose('place'),choose('person')];
  const unique=[...new Set([...all.filter(n=>n.focus),...preferred,...all])].filter(Boolean).slice(0,angles.length);
  return [...new Set([...preferred,...unique])].filter(n=>unique.includes(n));
}

// The recommendation has a fixed position facing its card. The other bubbles
// move inwards near that point so their labels clear both it and the logo.
const wrapAngle=a=>((a%360)+360)%360;
const shortest=a=>wrapAngle(a+180)-180;
const ease=t=>t*t*(3-2*t);
const mix=(a,b,t)=>a+(b-a)*t;
function orbitMotion(node,slots,signal){
  const reduced=matchMedia('(prefers-reduced-motion: reduce)'),stacked=matchMedia('(max-width: 1040px)');
  const hover=matchMedia('(hover: hover)'),lap=150000;
  let frame=0,previous=0,visible=false,turn=null,active=null,anchor=0,order=[],spread=0;
  const dock=()=>stacked.matches?270:180;
  function place(slot,angle,distance){
    slot.angle=angle;
    slot.radius=distance;
    slot.wrap.style.setProperty('--angle',angle+'deg');
    slot.wrap.style.setProperty('--distance',distance.toFixed(3));
  }
  function track(slot,angle){
    if(!active)return slot.track;
    const separation=Math.abs(shortest(angle-anchor));
    return mix(20,slot.track,ease(Math.min(1,separation/56)));
  }
  function stop(){
    cancelAnimationFrame(frame);frame=0;previous=0;
  }
  function play(){
    stop();
    if(!visible || reduced.matches || signal.aborted || document.hidden)return;
    const paused=node.matches(':focus-within') || (hover.matches && node.querySelector('.orbit-slot:not([data-focus=main]) .orbit-bubble:hover'));
    if(turn || !paused)frame=requestAnimationFrame(tick);
  }
  function tick(now){
    frame=0;
    const dt=previous?Math.min(64,now-previous):0;
    previous=now;
    if(turn){
      turn.elapsed+=dt;
      const {elapsed,prepare,duration,delta,paths}=turn;
      const ready=prepare?ease(Math.min(1,elapsed/prepare)):1;
      const t=ease(Math.max(0,Math.min(1,(elapsed-prepare)/duration)));
      for(const {slot,from,radius,start} of paths){
        const angle=mix(from,start,ready)+delta*t;
        const end=slot===active?46.5:track(slot,angle);
        // Open a gap for the returning bubble before rotating to the next one.
        const r=elapsed<prepare?mix(radius,slot===turn.outgoing?46.5:track(slot,start),ready):
          mix(slot===turn.outgoing?46.5:slot.track,end,t);
        place(slot,angle,r);
      }
      if(t===1){settle();play();return;}
    }else{
      // Redistribute the space left by the pinned bubble without a sudden jump.
      const before=spread;
      spread=Math.min(1,spread+dt/23000);
      for(const slot of order){
        if(slot===active)continue;
        const angle=wrapAngle(slot.angle+dt*360/lap+slot.offset*(spread-before));
        place(slot,angle,track(slot,angle));
      }
    }
    frame=requestAnimationFrame(tick);
  }
  function settle(){
    turn=null;spread=0;
    const step=360/order.length;
    order.forEach((slot,i)=>{
      const angle=anchor+i*step;
      slot.offset=active && i?360*(i-.5)/(order.length-1)-i*step:0;
      place(slot,angle,slot===active?46.5:track(slot,angle));
    });
    node.dataset.motion=active?'reading':'idle';
  }
  function align(next,force=false){
    const all=[...slots.values()];
    if(!force && active===next && all.length===order.length && order.every(s=>slots.has(s.item.key)))return;
    const outgoing=active && all.includes(active)?active:null;
    active=next;
    if(!all.length){turn=null;order=[];node.dataset.motion='idle';stop();return;}
    // Keep the circular order. The outgoing recommendation goes back into the
    // closest gap, even if the user switches again during a turn.
    const origin=outgoing || next || all[0],base=origin.angle,step=360/all.length;
    const rank=s=>s===origin?-1:wrapAngle(s.angle-base);
    const sorted=all.sort((a,b)=>rank(a)-rank(b));
    const index=next?sorted.indexOf(next):0;
    order=sorted.slice(index).concat(sorted.slice(0,index));
    anchor=next?dock():base;
    const delta=shortest(anchor-base-index*step);
    const paths=sorted.map((slot,i)=>({slot,from:base+wrapAngle(slot.angle-base),radius:slot.radius,start:base+i*step}));
    const prepare=paths.some(p=>Math.abs(p.start-p.from)>1)?380:0;
    if(reduced.matches || !prepare && Math.abs(delta)<1)settle();
    else{
      turn={paths,outgoing,delta,prepare,duration:560+Math.abs(delta)*4.6,elapsed:0};
      node.dataset.motion=outgoing && next===outgoing && !force?'reading':'turning';
    }
    play();
  }
  const sight=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;play();});
  sight.observe(node);
  signal.addEventListener('abort',()=>{stop();sight.disconnect();},{once:true});
  for(const event of ['pointerover','pointerout','focusin','focusout'])node.addEventListener(event,()=>queueMicrotask(play),{signal});
  document.addEventListener('visibilitychange',play,{signal});
  for(const query of [reduced,stacked])query.addEventListener('change',()=>align(active,true),{signal});
  return align;
}
export function bubbleOrbit(pick,signal){
  const orb=el('orbit-native-orb',{size:88,state:'idle','aria-hidden':'true'});
  const field=el('div',{class:'orbit-bubbles'});
  const node=el('figure',{class:'focus-orbit','aria-label':'Your orbit'},
    ...[18,27,35].map(r=>el('i',{class:'focus-ring','aria-hidden':'true',style:'--r:'+r+'%'})),
    el('div',{class:'sky-middle'},orb),field);
  const slots=new Map(),rotateTo=orbitMotion(node,slots,signal);
  function show(bodies,facts,current,options,direction){
    const items=arrange(bodies,facts,current,options,direction);
    // Keep both the DOM node and its slot, including during an automatic plan update.
    const free=[],orderChanged=slots.size>0 && slots.size<items.length;
    for(const [key,slot] of slots)if(!items.some(n=>n.key===key)){
      free.push(slot.angle);
      slot.wrap.remove();slots.delete(key);
    }
    for(const item of items){
      let slot=slots.get(item.key);
      if(!slot){
        // A newly discovered item can join after the other slots have moved.
        let angle=free.shift() ?? angles[slots.size];
        if(orderChanged && !free.length && slots.size){
          const occupied=[...slots.values()].map(s=>wrapAngle(s.angle)).sort((a,b)=>a-b);
          const gaps=occupied.map((a,i)=>(occupied[i+1] ?? occupied[0]+360)-a);
          const largest=Math.max(...gaps);
          angle=occupied[gaps.indexOf(largest)]+largest/2;
        }
        const wrap=el('div',{class:'orbit-slot',style:'--angle:'+angle+'deg;--distance:35'});
        const ray=el('i',{class:'orbit-ray','aria-hidden':'true'});
        const seat=el('div',{class:'orbit-seat'});
        slot={angle,wrap,seat,radius:35};slots.set(item.key,slot);wrap.append(ray,seat);field.append(wrap);
      }
      const {wrap}=slot;
      const tag=item.action?'button':item.href?'a':'span';
      if(slot.face?.localName!==tag){
        const face=el(tag,{class:'orbit-bubble'});
        if(tag==='button'){face.type='button';face.onclick=()=>pick(slot.item.action);}
        slot.seat.replaceChildren(face);slot.face=face;slot.signature=null;
      }
      slot.item=item;
      const face=slot.face;
      const label=[item.name,item.detail].filter(Boolean).join(', ');
      const action=item.action?'Show suggestion for '+item.name:label;
      face.setAttribute('aria-label',action);
      face.title=item.action?item.action.title:label;
      if(tag==='a')face.href=item.href;
      const signature=JSON.stringify([item.name,item.kind,item.focus]);
      if(slot.signature===signature)continue;
      slot.signature=signature;
      const icon=item.kind==='goal' && /banking/i.test(item.name)?'bank':
        {role:'tower',person:'profile',school:'campus',work:'apply',goal:'target'}[item.kind];
      face.replaceChildren(...[icon?glyph(icon):null,el('b',{},item.name)].filter(Boolean));
      wrap.dataset.kind=item.kind;wrap.dataset.focus=item.focus || '';
      const size=item.name.length>8?21:item.name.length>5?18:15;
      wrap.style.setProperty('--size',size);
      slot.track=item.focus==='related' || item.kind==='skill'?30:35;
      wrap.dataset.long=String(item.name.split(/\s+/).some(word=>word.length>10));
    }
    rotateTo(slots.get(items.find(item=>item.focus==='main')?.key));
  }
  return {node,orb,show};
}
