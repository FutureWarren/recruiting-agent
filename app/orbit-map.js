import { el } from './ui.js';

// The closer to the middle, the further along: 3 talking, 2 reached, 1 found.
const RADIUS={3:19.5,2:32,1:44.5},START={3:130,2:-38,1:-98};
const LEGEND=[['talking','In conversation'],['reached','Reached out'],['found','On my list']];
const initials=name=>name.trim().split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase() || '·';

/** Everybody and everything under way, around the agent. The step it suggests is drawn in as well. */
export function orbitMap(){
  const orb=el('orbit-native-orb',{size:88,state:'thinking','aria-hidden':'true'}),sky=el('div',{class:'sky-turn'}),legend=el('dl',{class:'sky-legend'}),note=el('p',{class:'sky-note'});
  const node=el('figure',{class:'sky','aria-label':'Your orbit'},el('div',{class:'sky-field'},
    ...[3,2,1].map(level=>el('i',{class:'sky-ring','aria-hidden':'true',style:'--r:'+RADIUS[level]+'%'})),sky,el('div',{class:'sky-middle'},orb)),el('figcaption',{},el('details',{class:'sky-key'},el('summary',{'aria-label':'How to read your orbit',title:'How to read your orbit'},'i'),legend,note)));
  let before='';
  const point=(degrees,level)=>{const turn=degrees*Math.PI/180;return [50+Math.cos(turn)*RADIUS[level],50+Math.sin(turn)*RADIUS[level]];};
  const at=(degrees,level)=>{const [x,y]=point(degrees,level);return 'left:'+x.toFixed(2)+'%;top:'+y.toFixed(2)+'%';};
  // Beside the person, not under their name, and where nobody else is.
  const beside=(angle,taken)=>[38,-38,62,-62].map(step=>angle+step).sort((a,b)=>Number(near(a,taken))-Number(near(b,taken)))[0];
  const near=(angle,taken)=>taken.some(other=>Math.abs(((angle-other)%360+540)%360-180)<30);
  function show({bodies,counts,people,roles},move,label=''){
    const next=JSON.stringify([bodies,counts,people,roles,move?.about,move?.to,label]);
    if(next===before)return;
    before=next;
    const angles=new Map(),target=move?.to && !bodies.some(body=>body.id===move.about && body.level>=move.to)?move.to:0,from=bodies.find(body=>body.id===move?.about);
    const drawn=[3,2,1].flatMap(level=>{
      const here=bodies.filter(body=>body.level===level),places=here.length+(target===level && !from?1:0);
      return here.map((body,n)=>{
        const angle=START[level]+n*360/Math.max(3,places);angles.set(body.id,angle);
        return el('a',{href:body.href,class:'sky-body','data-level':level,'data-kind':body.kind,'data-next':body.id===move?.about?'':null,style:at(angle,level),'aria-label':[body.name,body.detail].filter(Boolean).join(', ')},
          el('span',{class:'sky-face','aria-hidden':'true'},initials(body.name)),el('span',{class:'sky-name','aria-hidden':'true'},el('b',{},body.name),body.detail?el('small',{},body.detail):null));
      });
    });
    if(target){
      const count=bodies.filter(body=>body.level===target).length,angle=from?beside(angles.get(from.id),bodies.filter(body=>body.level===target).map(body=>angles.get(body.id))):START[target]+count*360/Math.max(3,count+1);
      if(from){
        // The way somebody takes with the suggested step.
        const [x,y]=point(angles.get(from.id),from.level),[toX,toY]=point(angle,target);
        drawn.unshift(el('i',{class:'sky-way','aria-hidden':'true',style:'left:'+x.toFixed(2)+'%;top:'+y.toFixed(2)+'%;width:'+Math.hypot(toX-x,toY-y).toFixed(2)+'%;transform:rotate('+(Math.atan2(toY-y,toX-x)*180/Math.PI).toFixed(2)+'deg)'}));
      }
      drawn.push(el('span',{class:'sky-body is-open','data-level':target,style:at(angle,target),'aria-hidden':'true'},el('span',{class:'sky-face'},from?'':'+'),label && !from?el('span',{class:'sky-name'},el('b',{},label)):null));
    }
    sky.replaceChildren(...drawn);
    // Every name turns back as far as the map has turned, also when it is drawn later.
    const turned=sky.getAnimations?.()[0]?.currentTime;
    if(turned!=null)for(const body of sky.querySelectorAll('.sky-body'))for(const turn of body.getAnimations())turn.currentTime=turned;
    legend.replaceChildren(...LEGEND.map(([key,name])=>el('div',{'data-level':key},el('dt',{},name),el('dd',{},String(counts[key])))));
    const parts=[people?people+(people===1?' person':' people'):'',roles?roles+(roles===1?' application':' applications'):''].filter(Boolean);
    note.textContent=parts.length?parts.join(' and ')+'. The closer to the middle, the closer you are.':'Nobody here yet. The first one goes where the plus is.';
  }
  return {node,orb,show};
}
