import { el, link } from './ui.js';

// Everything Orbit knows about somebody, as bubbles that drift and make room for
// each other. They come from the person's own details and their own résumé.
const SIZE={big:[46,13.5],mid:[36,12.5],small:[28,12]};
/** What to show, the things that say the most about them first. */
export function bubblesOf(you,goal){
  const about=you.about || {},seen=new Set(),out=[];
  const put=(kind,size,text,small,href)=>{const key=(text || '').trim().toLowerCase();if(!key || seen.has(key))return;seen.add(key);out.push({kind,size,text:text.trim(),small:small || '',href});};
  put('goal','big',goal?.text && goal.text.replace(/^./,letter=>letter.toUpperCase()),'what you’re after','#profile/goals');
  for(const {where,what} of (about.experience || []).slice(0,4))put('work','big',where,what,'#profile');
  put('school','big',you.school?.replace(/^New York University$/i,'NYU'),you.year || (you.graduationYear?'Class of '+you.graduationYear:''),'#profile');
  put('school','mid',you.major,'','#profile');
  if(you.graduationYear && you.year)put('school','small','Class of '+you.graduationYear,'','#profile');
  for(const text of (about.activities || []).slice(0,2))put('life','mid',text,'','#profile');
  for(const text of (about.interests || []).slice(0,4))put('life','small',text.replace(/^./,letter=>letter.toUpperCase()),'','#profile');
  for(const text of (about.skills || []).slice(0,5))put('skill','small',text,'','#profile');
  for(const text of (about.languages || []).slice(0,3))put('skill','small',text,'','#profile');
  put('place','small',you.city,'','#profile');
  return out.slice(0,18);
}
// Long words need a larger bubble, and two lines share the width.
function radius({size,text,small}){
  const [least,type]=SIZE[size],longest=Math.max(...text.split(/[\s-]+/).map(word=>word.length),(small || '').split(/\s+/).reduce((most,word)=>Math.max(most,word.length*.8),0));
  return Math.round(Math.max(least,longest*type*.29+11,Math.sqrt(text.length+(small || '').length*.8)*type*.62+(small?13:10)));
}

export function bubbleField(ctx,facts){
  const list=el('ul',{role:'list',class:'bubbles'}),quiet=matchMedia('(prefers-reduced-motion: reduce)');
  const all=facts.map((fact,n)=>{
    const r=radius(fact),node=el('li',{'data-kind':fact.kind,style:`--d:${r*2}px;--type:${SIZE[fact.size][1]}px`},link('',fact.href));
    node.firstChild.append(el('b',{},fact.text),...(fact.small?[el('small',{},fact.small)]:[]));
    return {node,r,mass:r*r,x:0,y:0,vx:0,vy:0,phase:n*2.399,held:false};
  });
  list.append(...all.map(one=>one.node));
  let width=0,height=0,frame=0,last=0,mouse=null,seen=true;
  const shrink=()=>width<330?.9:1;
  function place(){
    // Spread like seeds in a sunflower, then pushed apart until nobody overlaps.
    const area=all.reduce((sum,one)=>sum+Math.PI*(one.r*shrink())**2,0);
    height=Math.max(all.length<4?Math.max(...all.map(one=>one.r))*2+36:210,Math.min(620,Math.round(area*1.46/width)));
    list.style.height=height+'px';
    all.forEach((one,n)=>{const far=all.length<2?0:Math.sqrt((n+.5)/all.length);one.x=width/2+Math.cos(one.phase)*far*width*.42;one.y=height/2+Math.sin(one.phase)*far*height*.42;one.vx=one.vy=0;});
    for(let n=0;n<420;n++)apart(.5);
    draw();
  }
  function apart(push){
    const k=shrink();
    for(let i=0;i<all.length;i++)for(let j=i+1;j<all.length;j++){
      const a=all[i],b=all[j],dx=b.x-a.x || .01,dy=b.y-a.y || .01,gap=Math.hypot(dx,dy),need=(a.r+b.r)*k+5;
      if(gap>=need)continue;
      const move=(need-gap)/gap*push,share=b.mass/(a.mass+b.mass);
      if(!a.held){a.x-=dx*move*share;a.y-=dy*move*share;}
      if(!b.held){b.x+=dx*move*(1-share);b.y+=dy*move*(1-share);}
    }
    for(const one of all){const r=one.r*k;one.x=Math.min(width-r,Math.max(r,one.x));one.y=Math.min(height-r,Math.max(r,one.y));}
  }
  const draw=()=>{for(const {node,x,y} of all)node.style.transform=`translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;};
  function drift(now){
    frame=0;
    if(!list.isConnected || !seen || document.hidden)return;
    const t=Math.min(2,(now-last)/16.7 || 1);last=now;
    for(const one of all){
      if(one.held){one.vx=one.vy=0;continue;}
      // Slow air: every bubble rises and sinks in its own time, and moves out of the way of the hand.
      one.vx+=Math.cos(now/3900+one.phase*1.7)*.0042*t;one.vy+=Math.sin(now/3100+one.phase)*.0058*t;
      if(mouse){const dx=one.x-mouse.x,dy=one.y-mouse.y,gap=Math.hypot(dx,dy) || 1;if(gap<one.r+46){const push=(1-gap/(one.r+46))*.09*t;one.vx+=dx/gap*push;one.vy+=dy/gap*push;}}
      one.vx*=.985;one.vy*=.985;one.x+=one.vx*t;one.y+=one.vy*t;
    }
    apart(.12);draw();go();
  }
  function go(){if(!frame && !quiet.matches && !ctx.signal.aborted)frame=requestAnimationFrame(drift);}
  // A bubble under the hand or in focus stands still, so that it can be read and clicked.
  for(const one of all){
    const hold=held=>()=>{one.held=held;one.node.classList.toggle('is-held',held);};
    one.node.addEventListener('pointerenter',hold(true));one.node.addEventListener('pointerleave',hold(false));
    one.node.addEventListener('focusin',hold(true));one.node.addEventListener('focusout',hold(false));
  }
  list.addEventListener('pointermove',event=>{const box=list.getBoundingClientRect();mouse={x:event.clientX-box.left,y:event.clientY-box.top};});
  list.addEventListener('pointerleave',()=>{mouse=null;});
  const size=new ResizeObserver(([entry])=>{const next=Math.round(entry.contentRect.width);if(next && next!==width){width=next;list.style.setProperty('--k',shrink());place();go();}});
  const sight=new IntersectionObserver(([entry])=>{seen=entry.isIntersecting;go();});
  size.observe(list);sight.observe(list);
  document.addEventListener('visibilitychange',go,{signal:ctx.signal});
  ctx.signal.addEventListener('abort',()=>{cancelAnimationFrame(frame);size.disconnect();sight.disconnect();},{once:true});
  return list;
}
