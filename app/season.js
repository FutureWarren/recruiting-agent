import { api } from './api.js';
import { el, link } from './ui.js';
import { isoDay } from './sheet.js';

const DAY=86400000,at=day=>Date.parse(day+'T12:00:00Z');
const short=day=>new Date(at(day)).toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
const STATE={o:'opened',c:'opened, closed by now',e:'expected'};
const cap=text=>text.replace(/^./,letter=>letter.toUpperCase());
/** Which months to show: where nearly all of the openings are, and always today. */
function frame(lanes,today){
  const days=[...lanes.flatMap(lane=>lane.dots.map(([day])=>at(day))).sort((a,b)=>a-b)];
  const from=Math.max(Math.min(days[Math.floor(days.length*.04)],at(today)),at(today)-150*DAY),to=Math.max(days[Math.min(days.length-1,Math.floor(days.length*.94))],at(today)+30*DAY);
  const start=new Date(from),end=new Date(to);
  const first=Date.UTC(start.getUTCFullYear(),start.getUTCMonth(),1),last=Date.UTC(end.getUTCFullYear(),end.getUTCMonth()+1,1),months=[];
  for(let month=new Date(first);+month<last;month.setUTCMonth(month.getUTCMonth()+1))months.push(new Date(month));
  return {first,last,months,x:time=>(time-first)/(last-first)*100};
}
/** One line of work: every firm a dot on the day it opened, or on the day it is expected. */
function track(lane,{first,last,x}){
  const step=(last-first)/44,columns=new Map(),dots=[];
  for(const [day,state,company] of lane.dots){
    const time=at(day);
    if(time<first || time>=last)continue;
    const column=Math.floor((time-first)/step),level=columns.get(column) || 0;
    columns.set(column,level+1);
    // A full column says "many". It does not need every single firm.
    if(level<6)dots.push(el('i',{'data-state':state,style:`left:${x(first+(column+.5)*step).toFixed(2)}%;bottom:${level*8+3}px`,title:company+': '+STATE[state]+' '+short(day)}));
  }
  return el('span',{class:'season-track','aria-hidden':'true'},...dots);
}
const summary=(lane,season)=>season.ahead?'Expected '+span(lane):[lane.open?lane.open+' open now':'',lane.expected?lane.expected+' still to come':'',!lane.open && !lane.expected?'Closed for this season':''].filter(Boolean).join(', ');
function span(lane){
  const days=lane.dots.map(([day])=>day).sort(),name=day=>new Date(at(day)).toLocaleDateString('en-US',{month:'short',timeZone:'UTC'}),from=days[Math.floor(days.length/4)],to=days[Math.floor(days.length*.75)],year=from.slice(0,4)===to.slice(0,4)?'':' '+from.slice(0,4);
  return (from.slice(0,7)===to.slice(0,7)?'around '+name(to):name(from)+year+' to '+name(to))+' '+to.slice(0,4);
}
export const seasonTitle=season=>season.stage?season.stage.label==='graduate'?'You graduated in '+season.stage.graduates:'You’re '+season.stage.a:cap(season.name);

/** The names of the months, as many as have room, and none under "Today". */
function labels(view,today){
  const every=view.months.length>14?2:1,narrow=innerWidth<720?2:1;
  let free=-9;
  return view.months.map((month,n)=>{
    const x=view.x(+month),year=month.getUTCMonth()===0 || !n,wide=(year?10:3.6)*narrow;
    if(n%every || x<free || x+wide>today-2.6*narrow && x<today+2.8*narrow)return null;
    free=x+wide;
    return el('small',{style:`left:${x.toFixed(2)}%`},month.toLocaleDateString('en-US',{month:'short',timeZone:'UTC'})+(year?' '+month.getUTCFullYear():''));
  });
}

/** The season as a picture. watch(roles) puts firms that are not open yet on the person's own list. */
export function seasonChart(season,{most=9,watch=null,watched=()=>false}={}){
  const lanes=season.lanes.slice(0,most),view=frame(lanes,season.day),today=view.x(at(season.day));
  let open=null;
  const mine=new Set(),detail=lane=>{
    const next=lane.next.map(one=>{
      const button=watch?el('button',{type:'button',class:'season-watch'}):null;
      const tell=have=>{button.disabled=have;button.textContent=have?'On your list':'Tell me';button.setAttribute('aria-label',(have?'On your list: ':'Tell me when it opens: ')+one.company+', '+one.title);if(have)mine.add(one.company+one.title);};
      button?.addEventListener('click',async()=>{button.disabled=true;button.textContent='One moment…';tell(await watch([one]));});
      if(button)tell(mine.has(one.company+one.title) || watched(one));
      return el('li',{},el('span',{},el('b',{},one.company),el('small',{},(at(one.at)<at(season.day)?'Any day now':'Around '+short(one.at))+(one.before?'. Opened '+short(one.before)+' last time':''))),button);
    });
    return el('div',{class:'season-more'},
      lane.now.length?el('section',{},el('h4',{},'Open now'),el('ul',{},...lane.now.map(one=>el('li',{},el('span',{},one.url?el('a',{href:one.url,target:'_blank',rel:'noopener noreferrer'},one.company):el('b',{},one.company),el('small',{},[one.place,one.closes?'closes '+short(one.closes):''].filter(Boolean).join(', ') || one.title)))))):null,
      next.length?el('section',{},el('h4',{},season.ahead?'First to open':'Expected next'),el('ul',{},...next)):null);
  };
  const rows=lanes.map(lane=>{
    const more=el('div',{class:'season-detail',hidden:true}),button=el('button',{type:'button',class:'season-lane','aria-expanded':'false',disabled:!lane.now.length && !lane.next.length},
      el('span',{class:'season-name'},el('b',{},lane.name),el('small',{},summary(lane,season))),track(lane,view));
    button.addEventListener('click',()=>{
      const show=more.hidden;
      if(open && open!==more){open.hidden=true;open.previousSibling.setAttribute('aria-expanded','false');}
      if(show)more.replaceChildren(detail(lane));
      more.hidden=!show;button.setAttribute('aria-expanded',String(show));open=show?more:null;
    });
    return el('li',{},button,more);
  });
  return el('div',{class:'season-chart',style:`--today:${today.toFixed(2)}%`},
    el('div',{class:'season-months','aria-hidden':'true'},el('span',{}),el('span',{},...labels(view,today),el('em',{},'Today'))),
    el('ol',{role:'list'},...rows),
    el('p',{class:'season-key'},el('i',{'data-state':'o'}),'Open',el('i',{'data-state':'c'}),'Closed',el('i',{'data-state':'e'}),season.ahead?'Expected, by the dates of the class before you':'Expected, by last year’s date'));
}

/** Where this person stands in the season, on the Apply page. */
export function seasonCard(ctx,{watch,watched}){
  const body=el('div',{class:'season-body'}),regions=el('div',{class:'season-regions',role:'group','aria-label':'Region'}),kinds=el('div',{class:'season-regions',role:'group','aria-label':'Season'}),node=el('section',{class:'season-card','aria-label':'Your recruiting season'},body);
  let turn=0;
  async function load(region='',kind=''){
    const mine=++turn,query=new URLSearchParams({day:isoDay(),...(region?{region}:{}),...(kind?{kind}:{})});
    try{
      const next=await api('/api/workspace/next/season?'+query,{signal:ctx.signal});
      if(mine!==turn)return;
      draw(next);
    }catch(error){if(mine===turn && !ctx.signal.aborted && !body.childElementCount)node.hidden=true;}
  }
  function draw({season,region,regions:all,kinds:both=[],ask}){
    regions.replaceChildren(...all.map(one=>el('button',{type:'button','aria-pressed':String(one.id===region),onclick:()=>void load(one.id)},one.label)));
    kinds.replaceChildren(...both.map(one=>el('button',{type:'button','aria-pressed':String(one.id===season?.kind),onclick:()=>void load(region,one.id)},one.label)));
    const pick=ask?el('div',{class:'know-ask'},el('p',{},ask.text),el('div',{class:'know-options',role:'group','aria-label':ask.text},...ask.options.map(({label,value})=>el('button',{type:'button',onclick:async event=>{
      event.currentTarget.disabled=true;
      try{await api('/api/workspace/next/know',{method:'POST',body:{graduationYear:value},signal:ctx.signal});await load(region);}catch{event.target.disabled=false;}
    }},label)))):null;
    body.replaceChildren(...[el('header',{},el('div',{},el('h2',{},season?seasonTitle(season)+(season.stage && season.stage.label!=='graduate'?'. This is your season.':'.'):'Your season'),
      el('p',{},season?lead(season):'I have no dates for this region yet.')),el('div',{class:'season-choices'},both.length?kinds:null,regions)),pick,season?seasonChart(season,{watch,watched}):null].filter(Boolean));
  }
  void load();
  return {node};
}
// Counted over the lines of work they want. The others are listed, not added up.
function standing(season){
  const own=season.lanes.filter(lane=>lane.yours!==false),lanes=own.length?own:season.lanes,sum=key=>lanes.reduce((total,lane)=>total+lane[key],0);
  return {open:sum('open'),to:sum('expected')};
}
function lead(season){
  if(season.before)return cap(season.before.name)+' is almost over: '+season.before.open+' programs are still open. '+cap(season.name)+' comes next'+(season.ahead?', and these are the dates of the class before you, one year on.':'.');
  const {open,to}=standing(season),field=season.field?' in your field':'';
  if(season.ahead)return cap(season.name)+' is the one for you. Nothing is open yet, so these are the dates of the class before you, one year on.';
  return cap(season.name)+(season.stage?' is the one for you: ':': ')+open+' programs'+field+' are open now'+(to?' and '+to+' are still to come.':'.');
}

/** Where the season stands, in one line, for Home. The same number as on Apply. */
export function seasonLine(season){
  const {open,to}=standing(season),name=cap(season.name),field=season.field?' in your field':'';
  if(season.ahead)return 'Nothing is open yet for '+season.name+'.';
  return open?open+' '+season.name+(open===1?' program':' programs')+field+(open===1?' is':' are')+' open now.':to?name+': '+to+(to===1?' program':' programs')+field+(to===1?' is':' are')+' still to come.':name+' is closed'+field+'.';
}
