import { el } from './ui.js';
import { glyph } from './navigation.js';

// Spread the bubbles around the tracks with room for a larger selection.
const angles=Array.from({length:7},(_,i)=>-108+i*360/7);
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
  const node=el('figure',{class:'focus-orbit','aria-label':'Suggested tasks'},
    ...[18,27,35].map(r=>el('i',{class:'focus-ring','aria-hidden':'true',style:'--r:'+r+'%'})),
    el('div',{class:'sky-middle'},orb),field);
  const slots=new Map(),rotateTo=orbitMotion(node,slots,signal);

  function show(choices,current){
    const visible=choices.slice(0,angles.length);
    // Selecting an option farther down the list always brings it onto the ring.
    if(current && !visible.some(choice=>choice.key===current)){
      const selected=choices.find(choice=>choice.key===current);
      if(selected)visible.splice(angles.length-1,1,selected);
    }
    const free=[],orderChanged=slots.size>0 && slots.size<visible.length;
    for(const [key,slot] of slots)if(!visible.some(choice=>choice.key===key)){
      free.push(slot.angle);
      slot.wrap.remove();slots.delete(key);
    }
    for(const item of visible){
      let slot=slots.get(item.key);
      if(!slot){
        let angle=free.shift() ?? angles[slots.size];
        if(orderChanged && !free.length && slots.size){
          const occupied=[...slots.values()].map(s=>wrapAngle(s.angle)).sort((a,b)=>a-b);
          const gaps=occupied.map((a,i)=>(occupied[i+1] ?? occupied[0]+360)-a);
          const largest=Math.max(...gaps);
          angle=occupied[gaps.indexOf(largest)]+largest/2;
        }
        const wrap=el('div',{class:'orbit-slot',style:'--angle:'+angle+'deg;--distance:35'});
        const ray=el('i',{class:'orbit-ray','aria-hidden':'true'});
        const face=el('button',{class:'orbit-bubble',type:'button'});
        const seat=el('div',{class:'orbit-seat'},face);
        slot={angle,wrap,face,radius:35,track:35};
        face.onclick=()=>pick(slot.item);
        slots.set(item.key,slot);wrap.append(ray,seat);field.append(wrap);
      }
      slot.item=item;
      const {wrap,face}=slot,selected=item.key===current;
      face.setAttribute('aria-label','Preview: '+item.title);
      face.setAttribute('aria-pressed',String(selected));
      face.title=item.title;
      wrap.dataset.focus=selected?'main':'';
      const signature=JSON.stringify([item.name,item.icon,item.caption]);
      if(slot.signature===signature)continue;
      slot.signature=signature;
      face.replaceChildren(glyph(item.icon),el('b',{},item.name),
        ...(item.caption?[el('small',{},item.caption)]:[]));
      wrap.style.setProperty('--size',item.name.length>14?21:20);
      wrap.dataset.long=String(item.name.split(/\s+/).some(word=>word.length>10));
    }
    rotateTo(slots.get(current));
  }
  return {node,orb,show};
}
