import { api } from './api.js';
import { extensionMessage } from './browser-connection.js';

// The day somebody can start, worked out from the role instead of asked: before
// the summer for a summer internship, right away for an off-cycle one, after
// graduation for a full-time one. The form stays with the person to check.
const iso=date=>date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
const NAMES=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
const FULL_TIME=/\bfull[\s-]?time\b|\bnew grad\w*|\bgraduate (?:program\w*|scheme|analyst|associate|role)|\bentry[\s-]level\b/i;
const INTERN=/\bintern(?:ship)?s?\b|\bplacement\b|\binsight\b|\bstagiaire\b|\bpraktik\w*/i;

/** The first weekday from a day on. */
function weekday(date){while([0,6].includes(date.getDay()))date.setDate(date.getDate()+1);return date;}
/**
 * `kind` is the list the role comes from, such as "us-finance-2028/summer-internships".
 * Returns an ISO day, or '' when a full-time role needs a graduation date nobody has given.
 */
export function startDate({title='',kind=''}={},{graduationYear='',graduationMonth=''}={},today=new Date()){
  const text=title+' ',now=weekday(new Date(today.getFullYear(),today.getMonth(),today.getDate(),12));
  const later=date=>iso(date>now?weekday(date):now),year=Number(/\b(20[2-4]\d)\b/.exec(text)?.[1] || /\b(20[2-4]\d)\b/.exec(kind)?.[1])||0;
  const summer=/\bsummer\b/i.test(text),offCycle=/\boff[\s-]?cycle\b|\bimmediate\w*|\bpart[\s-]?time\b|\bco[\s-]?op\b|\bwinter\b|\bspring\b|\bfall\b|\bautumn\b/i.test(text);
  // A month the employer names is the start: "Off-cycle analyst, January 2027".
  const named=!summer && year?new RegExp('\\b('+NAMES.join('|')+')[a-z]*\\.?,? '+year,'i').exec(text)?.[1]:'';
  if(named)return later(new Date(year,NAMES.indexOf(named.toLowerCase()),1,12));
  if(offCycle && !summer){
    const month=/\bspring\b/i.test(text)?0:/\b(?:fall|autumn)\b/i.test(text)?8:-1;
    return year && month>=0?later(new Date(year,month,month?1:15,12)):iso(now);
  }
  if(!summer && (FULL_TIME.test(text) || /full-time|graduate-programmes/.test(kind) || !INTERN.test(text) && !/summer-internships/.test(kind))){
    const grad=Number(graduationYear),month=Number(graduationMonth) || 5;
    // The first of the month after next: the degree is finished and the move is made.
    return grad?later(new Date(grad,month+1,1,12)):'';
  }
  // Summer programmes begin in late May or June. Without a year it is the next summer.
  const next=today.getMonth()>5?today.getFullYear()+1:today.getFullYear();
  return later(new Date(summer || /summer/.test(kind)?year || next:next,4,15,12));
}

/** Without a role: the next summer for a student, after the degree for whoever finishes before it. */
export function usualStart(who,today=new Date()){
  const summer=startDate({title:'Summer internship'},who,today),degree=who.graduationYear?startDate({title:'Full-time'},who,today):'';
  return degree && degree<summer.slice(0,4)+'-08'?degree:summer;
}

// Orbit for Chrome holds one start date and types it into every form. This keeps
// it right for the form being filled. A date the person once gave stays theirs.
const KEY=owner=>'orbit.web.start-date.'+owner;
export function rememberStart(owner,value){try{localStorage.setItem(KEY(owner),JSON.stringify(value));}catch{/* worked out again next time */}}
const remembered=owner=>{try{return JSON.parse(localStorage.getItem(KEY(owner)) || 'null');}catch{return null;}};
export function startDates(ctx){
  let account=null,own=null,busy=false;
  const send=(type,extra={})=>extensionMessage(ctx.config.extensionId,type,{expectedAccountId:ctx.owner,...extra});
  return {async use(role){
    if(busy || own)return;
    busy=true;
    try{
      const known=remembered(ctx.owner);
      own??=!known && (await send('orbit-application-setup-status')).answered.includes('availableFrom');
      if(own)return;
      account??=await api('/api/workspace/application-profile',{signal:ctx.signal});
      const who={graduationYear:account.profile?.graduationYear,graduationMonth:known?.month},day=role?startDate(role,who):usualStart(who);
      if(day===(known?.day ?? ''))return;
      await send('orbit-application-setup',{expectedVersion:account.version,answers:{availableFrom:day}});
      rememberStart(ctx.owner,{day,month:known?.month || ''});
    }catch{account=null;/* the form then asks, or the next look sets it */}
    finally{busy=false;}
  }};
}
