import { el } from './ui.js';

// The lower 48 as a field of dots with one bubble per metro area. The outline is
// longitude and latitude, drawn for this map; nothing is loaded from elsewhere.
const OUTLINE=[-124.7,48.4,-123.1,48.2,-122.8,49,-95.15,49,-95.15,49.38,-94.6,48.7,-93,48.6,-91.5,48.1,-90.8,48.2,-89.6,48,-91,47.2,-92.1,46.75,-90.9,46.95,-90.4,46.55,-89,46.95,-88.4,47.35,-87.8,47.45,-88.4,46.9,-87.4,46.5,-86.5,46.5,-85,46.75,-84.4,46.5,-83.9,46,-84.7,45.95,-85.6,46.05,-86.5,45.85,-87,45.75,-87.6,45.1,-88,44.55,-87.3,44.85,-87.05,45.25,-87.5,44.5,-87.7,43.7,-87.9,43,-87.8,42.3,-87.6,41.85,-87.3,41.62,-86.8,41.76,-86.5,42.1,-86.2,42.8,-86.5,43.65,-86.25,44.7,-85.6,45.15,-85,45.4,-84.75,45.78,-83.5,45.35,-83.3,44.8,-83.3,44.3,-83.9,43.9,-83.9,43.65,-82.95,44.07,-82.45,43,-82.5,42.6,-83.1,42.25,-83.45,41.73,-82.7,41.5,-81.7,41.5,-80.1,42.15,-78.9,42.85,-79.05,43.26,-77.5,43.25,-76.2,43.55,-76.3,44.1,-75.3,44.85,-74.7,45,-71.5,45,-71.3,45.3,-70.8,45.4,-70.3,45.9,-70,46.7,-69.2,47.45,-68.3,47.35,-67.8,47.07,-67.8,45.7,-67.45,45.3,-67,44.85,-68.2,44.3,-69,44,-70.2,43.6,-70.7,43.05,-70.8,42.7,-70.6,42.65,-71,42.3,-70.6,41.95,-70.5,41.78,-70.05,41.78,-70.2,42.07,-69.95,41.9,-69.95,41.67,-70.65,41.53,-71.5,41.37,-72.9,41.25,-73.6,40.98,-73.75,40.85,-72.3,41.15,-71.87,41.07,-72.5,40.82,-73.9,40.57,-74,40.45,-74.1,39.75,-74.9,38.93,-75.5,39.5,-75.1,38.8,-75.05,38.4,-75.6,37.5,-75.95,37.15,-75.7,37.95,-76.2,38.7,-76.1,39.4,-76.5,39.1,-76.4,38.3,-76.3,37.6,-76.3,36.95,-75.95,36.85,-75.5,35.25,-76.5,34.65,-77.9,33.9,-79,33.55,-79.3,33,-80,32.6,-80.9,32,-81.4,31.1,-81.4,30.3,-80.9,29,-80.55,28.4,-80.05,26.9,-80.15,25.75,-80.45,25.2,-81.1,25.15,-81.8,26.1,-82.2,26.8,-82.75,27.8,-82.7,28.8,-83.4,29.5,-84,30.1,-85,29.6,-85.4,29.7,-86.3,30.38,-88,30.25,-89.4,30.3,-89.6,30.15,-89.4,29.8,-89.2,29.1,-90.1,29.15,-91.3,29.35,-92.2,29.55,-93.8,29.7,-94.7,29.35,-95.9,28.6,-97,27.9,-97.4,27.2,-97.15,25.96,-98.2,26.05,-99.1,26.4,-99.5,27.5,-100.3,28.3,-100.7,29.1,-101.4,29.77,-102.3,29.88,-102.8,29.3,-103.2,28.98,-104.5,29.65,-104.9,30.6,-106.5,31.75,-108.2,31.78,-108.2,31.33,-111.07,31.33,-114.8,32.5,-117.12,32.53,-117.3,33,-118.4,33.75,-118.5,34.03,-119.2,34.15,-120.6,34.55,-120.65,35.15,-121.9,36.6,-122.4,37.2,-122.5,37.8,-123,38,-123.7,38.9,-123.8,39.8,-124.35,40.4,-124.1,41,-124.2,42,-124.5,42.85,-124.05,44.7,-123.95,46.2,-124.1,46.9];
const WIDTH=960,HEIGHT=570,GAP=11.5,rad=Math.PI/180;

// Albers' equal-area projection, the usual one for the United States.
const N=(Math.sin(29.5*rad)+Math.sin(45.5*rad))/2,C=Math.cos(29.5*rad)**2+2*N*Math.sin(29.5*rad);
const from=lat=>Math.sqrt(C-2*N*Math.sin(lat*rad))/N,middle=from(38.2);
export function project(lon,lat){
  const angle=N*(lon+96)*rad,far=from(lat);
  return [WIDTH/2-8+far*Math.sin(angle)*1215,298+(far*Math.cos(angle)-middle)*1215];
}
function inside(x,y,shape){
  let is=false;
  for(let i=0,j=shape.length-1;i<shape.length;j=i++){
    const [ax,ay]=shape[i],[bx,by]=shape[j];
    if((ay>y)!==(by>y) && x<(bx-ax)*(y-ay)/(by-ay)+ax)is=!is;
  }
  return is;
}
let field;
function dots(){
  if(field)return field;
  const shape=[];
  for(let i=0;i<OUTLINE.length;i+=2){
    // The long straight border in the north is a curve on this map.
    const [lon,lat]=[OUTLINE[i],OUTLINE[i+1]],next=OUTLINE[i+2]??OUTLINE[0],steps=Math.ceil(Math.abs(next-lon)/3) || 1;
    for(let step=0;step<steps;step++)shape.push(project(lon+(next-lon)*step/steps,lat+((OUTLINE[i+3]??OUTLINE[1])-lat)*step/steps));
  }
  let path='';
  for(let row=0,y=GAP/2;y<HEIGHT;row++,y+=GAP*.866)for(let x=row%2?GAP/2:0;x<WIDTH;x+=GAP)if(inside(x,y,shape))path+='M'+x.toFixed(1)+' '+y.toFixed(1)+'h0';
  return field=path;
}
function svg(tag,attrs={},...children){
  const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [key,value] of Object.entries(attrs))if(value!==null)node.setAttribute(key,String(value));
  node.append(...children);
  return node;
}

/** pick(name) is called when a city is chosen. show() takes [{name,at,count,fresh}], the chosen name and a caption. */
export function usMap(pick){
  const bubbles=svg('g'),labels=svg('g',{'aria-hidden':'true'}),nodes=new Map();
  const image=svg('svg',{viewBox:`0 0 ${WIDTH} ${HEIGHT}`,role:'group','aria-label':'Map of the United States with open roles by city'},
    svg('path',{d:dots(),class:'map-land','aria-hidden':'true'}),bubbles,labels);
  let last=null;
  function show(cities,chosen){
    last=[cities,chosen];
    // On a phone the map is small, so writing and targets take more of it.
    const scale=Math.min(2.6,Math.max(1,WIDTH/(image.clientWidth || WIDTH))),most=Math.max(1,...cities.map(city=>city.count));
    const placed=[],size=12.5*scale,radius=count=>count?(4+Math.sqrt(count/Math.max(most,8))*20)*scale**.35:0;
    const list=cities.map(city=>{const [x,y]=project(...city.at);return {...city,x,y,r:radius(city.count)};}).sort((a,b)=>b.r-a.r);
    const seen=new Set();
    for(const city of list){
      seen.add(city.name);
      let node=nodes.get(city.name);
      if(!node){
        node=svg('g',{class:'map-city',tabindex:0,role:'button'},svg('circle',{class:'map-hit'}),svg('circle',{class:'map-pulse'}),svg('circle',{class:'map-dot'}),svg('text',{class:'map-count','text-anchor':'middle'}));
        const name=city.name;
        node.addEventListener('click',()=>pick(name));
        node.addEventListener('keydown',event=>{if(event.key==='Enter' || event.key===' '){event.preventDefault();pick(name);}});
        nodes.set(name,node);
      }
      const [hit,pulse,dot,count]=node.children;
      node.setAttribute('transform',`translate(${city.x.toFixed(1)} ${city.y.toFixed(1)})`);
      node.setAttribute('aria-label',`${city.name}, ${city.count} open ${city.count===1?'role':'roles'}`);
      node.setAttribute('aria-pressed',String(city.name===chosen));
      node.toggleAttribute('hidden',!city.count);
      node.classList.toggle('is-fresh',city.fresh>0);
      hit.setAttribute('r',Math.max(city.r+2,11*scale));dot.style.r=pulse.style.r=city.r.toFixed(1)+'px';
      const inner=city.r>=9.5*scale;
      count.textContent=inner?city.count:'';count.style.fontSize=11*scale+'px';count.setAttribute('dy',3.9*scale);
    }
    for(const [name,node] of nodes)if(!seen.has(name)){node.remove();nodes.delete(name);}
    // Large bubbles lie below small ones, so none is out of reach. Keyboard order is by size.
    const order=list.map(city=>nodes.get(city.name));
    if(order.some((node,index)=>bubbles.children[index]!==node)){const held=document.activeElement;bubbles.append(...order);if(order.includes(held))held.focus();}
    for(const city of list)if(city.count)placed.push([city.x-city.r,city.y-city.r,city.x+city.r,city.y+city.r,city.r<9.5*scale?'small':'']);
    const names=[],wanted=list.filter(city=>city.count).sort((a,b)=>(b.name===chosen)-(a.name===chosen));
    for(const [rank,city] of wanted.slice(0,Math.round(34/scale)).entries()){
      const wide=city.name.length*size*.54,near=city.r+4*scale;
      const up=near+size*.5,side=near*.72,hits=([x,y])=>placed.filter(([l,t,r,b])=>!(x>r || x+wide<l || y-size*.55>b || y+size*.55<t));
      const spots=[[city.x+near,city.y],[city.x-near-wide,city.y],[city.x-wide/2,city.y-up],[city.x-wide/2,city.y+up],[city.x+side,city.y-side],[city.x+side,city.y+side],[city.x-side-wide,city.y-side],[city.x-side-wide,city.y+side]];
      // The largest cities are always named, over as few small bubbles as need be.
      const spot=spots.filter(([x,y])=>x>0 && x+wide<WIDTH && y>size*.6 && y<HEIGHT-size*.6).map(place=>({place,over:hits(place)}))
        .filter(({over})=>!over.length || rank<9 && over.every(box=>box[4]==='small')).sort((a,b)=>a.over.length-b.over.length)[0]?.place;
      if(!spot)continue;
      placed.push([spot[0],spot[1]-size*.55,spot[0]+wide,spot[1]+size*.55]);
      const text=svg('text',{x:spot[0].toFixed(1),y:(spot[1]+size*.34).toFixed(1),class:'map-name'+(city.name===chosen?' is-chosen':'')},city.name);
      text.style.fontSize=size+'px';names.push(text);
    }
    labels.replaceChildren(...names);
  }
  let wide=0;
  const watch=new ResizeObserver(()=>{if(last && Math.abs(image.clientWidth-wide)>8){wide=image.clientWidth;show(...last);}});
  watch.observe(image);
  return {node:el('div',{class:'us-map'},image),show};
}
