// Contacts > "Your results", carried over from Desktop's ContactInsights.
import { api } from './api.js';
import { extensionMessage } from './browser-connection.js';
import { action, el } from './ui.js';

const RANGES=[['7d','7 days'],['30d','30 days'],['90d','90 days'],['all','All time']];
const SERIES=[{key:'researched',label:'Researched',color:'#8581bc'},{key:'peopleReached',label:'People reached',color:'#6054d8'},
  {key:'replied',label:'Replied',color:'#298a70'}];
const SOCIAL=[['messages','Messages sent'],['comments','Comments posted'],['invitations','Invitations sent'],['follows','People followed'],['reactions','Reactions added']];
const number=value=>typeof value==='number' && Number.isFinite(value)?value.toLocaleString():'—';

function svg(tag,attrs={},...children){
  const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [key,value] of Object.entries(attrs))node.setAttribute(key,String(value));
  node.append(...children);
  return node;
}

function chart(points,period,monthly){
  const ceiling=Math.max(1,Math.ceil(Math.max(0,...points.flatMap(row=>SERIES.map(item=>row[item.key]||0)))/4)*4);
  const x=i=>42+i*(570/Math.max(1,points.length-1)), y=value=>166-(value||0)/ceiling*130;
  const image=svg('svg',{viewBox:'0 0 640 200',role:'img','aria-label':period+' people researched, people reached, and recorded replies'});
  for(let index=0;index<=4;index++){
    const value=ceiling*index/4;
    image.append(svg('line',{x1:42,x2:612,y1:y(value),y2:y(value),class:'insight-grid'}),
      svg('text',{x:30,y:y(value)+4,'text-anchor':'end',class:'insight-axis'},Number.isInteger(value)?String(value):value.toFixed(1)));
  }
  for(const item of SERIES){
    image.append(svg('path',{d:points.map((point,i)=>(i?'L':'M')+x(i).toFixed(1)+','+y(point[item.key]).toFixed(1)).join(' '),
      stroke:item.color,'stroke-width':2.4,fill:'none','stroke-linecap':'round','stroke-linejoin':'round'}));
    points.forEach((point,i)=>image.append(svg('circle',{cx:x(i),cy:y(point[item.key]),r:points.length>45?2:3,fill:item.color},
      svg('title',{},point.date+' · '+item.label+': '+number(point[item.key])))));
  }
  const last=points.length-1;
  for(const index of new Set([0,Math.floor(last/2),last]))image.append(svg('text',{x:x(index),y:191,
    'text-anchor':index===0?'start':index===last?'end':'middle',class:'insight-axis'},monthly?points[index].date:points[index].date.slice(5).replace('-','/')));
  return el('figure',{class:'insight-chart'},
    el('figcaption',{},el('h3',{},'Activity over time'),el('span',{},period)),image,
    el('div',{class:'insight-legend'},...SERIES.map(item=>{const dot=el('i');dot.style.background=item.color;return el('span',{},dot,item.label);})),
    el('details',{class:'insight-data'},el('summary',{},'View data table'),el('table',{class:'insight-data-table'},
      el('caption',{},period+' recorded activity'),
      el('thead',{},el('tr',{},el('th',{scope:'col'},'Date'),...SERIES.map(item=>el('th',{scope:'col'},item.label)))),
      el('tbody',{},...points.map(point=>el('tr',{},el('th',{scope:'row'},point.date),...SERIES.map(item=>el('td',{},number(point[item.key])))))))));
}

// Answers come from the person's own Gmail page, which Orbit for Chrome reads.
function results(data,gmail){
  const {totals,coverage}=data, monthly=coverage.activityBucket==='month', period=monthly?'Monthly':'Daily';
  const points=data.activity.map(row=>({...row,peopleReached:row.peopleReached??row.contacted}));
  const metrics=[
    ['researched','People researched',totals.researched,'New people saved by Orbit'],
    ['drafts','Email drafts',coverage.drafts==='unavailable'?null:totals.drafts,'Written and not sent yet'],
    ['peopleReached','People reached',totals.peopleReached??totals.contacted,'By email or on LinkedIn'],
    ['replied','People who replied',totals.replied,gmail?.on?'Found in your Gmail':gmail?'Gmail checks are off':'Found so far']
  ];
  const channels=(data.channels||[]).filter(channel=>channel.contacted>0||(channel.sentMessages??0)>0||(channel.replied??0)>0||channel.invitationsSent>0);
  const maximum=Math.max(1,...channels.map(channel=>channel.contacted));
  const any=points.some(row=>SERIES.some(item=>row[item.key]>0));
  const social=SOCIAL.filter(([key])=>data.browserObserved?.[key]>0);
  return el('div',{class:'insight-content'},
    el('div',{class:'insight-metrics'},...metrics.map(([key,label,value,hint],index)=>el('article',{class:'insight-metric','data-tone':index,title:data.definitions?.[key]},
      el('span',{class:'insight-metric-label'},label),el('strong',{},number(value)),el('small',{},hint)))),
    any?chart(points,period,monthly):el('div',{class:'insight-empty'},el('span',{class:'insight-empty-mark','aria-hidden':'true'},'↗'),
      el('h3',{},'Your work will show up here'),el('p',{},totals.contacts?'No recorded activity in this period. Try a longer date range to see earlier work.'
        :'Start a task to build your contacts. Research, outreach and replies will appear as Orbit records them.')),
    el('div',{class:'insight-bottom'},
      el('div',{class:'insight-response'},el('span',{},'Email reply rate'),el('strong',{},totals.replyRate===null?'—':Math.round(totals.replyRate*100)+'%'),
        el('p',{},totals.replyRate===null?gmail && !gmail.on?'Turn on Gmail checks below to see it.':totals.emailContacted?'Shows up after the next look into your Gmail.':'Shows up once your first emails are out.'
          :number(totals.replyRateReplies)+' of '+number(totals.replyRateContacts)+' newly emailed people have replied.')),
      channels.length?el('div',{class:'insight-channels'},el('h3',{},'Outreach by channel'),...channels.map(channel=>{
        const bar=el('i');bar.style.width=Math.round(channel.contacted/maximum*100)+'%';
        return el('div',{class:'insight-channel'},el('span',{},channel.label),el('div',{class:'insight-track'},bar),el('strong',{},number(channel.contacted)),el('small',{},'people'));
      })):null,
      totals.completedGoals>0?el('div',{class:'insight-goals'},el('strong',{},number(totals.completedGoals)),el('span',{},'Action goals completed')):null),
    social.length?el('section',{class:'insight-social','aria-label':'Observed LinkedIn results'},el('header',{},el('h3',{},'LinkedIn activity'),el('span',{},'Done by Orbit in Chrome')),
      el('div',{},...social.map(([key,label])=>el('p',{},el('strong',{},number(data.browserObserved[key])),el('span',{},label))))):null);
}

export function contactInsights(ctx){
  let range='30d',pending;
  const body=el('div',{class:'insight-body',role:'region','aria-label':'Contact results'});
  const buttons=RANGES.map(([value,label])=>el('button',{type:'button','data-range':value,'aria-pressed':String(value===range),onclick:()=>{
    if(range===value)return;
    range=value;
    for(const button of buttons)button.setAttribute('aria-pressed',String(button.dataset.range===range));
    void load();
  }},label));
  async function load(){
    pending?.abort();
    const request=pending=new AbortController(), signal=AbortSignal.any([ctx.signal,request.signal]);
    body.setAttribute('aria-busy','true');
    // Keep the previous period in place so the page does not jump.
    if(!body.querySelector('.insight-content'))body.replaceChildren(el('div',{class:'insight-loading',role:'status'},'Loading your results…'));
    let data;
    try{
      const timezone=Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      // Without Orbit in this Chrome the question itself throws.
      const gmail=await (async()=>extensionMessage(ctx.config.extensionId || '','orbit-gmail',{action:'status',accountId:ctx.owner}))().catch(()=>null);
      data=results(await api('/api/tracker/analytics?'+new URLSearchParams({range,timezone,...(gmail?{gmailPage:gmail.on?'on':'off'}:{}),
        ...(gmail?.checkedAt?{gmailPageChecked:new Date(gmail.checkedAt).toISOString()}:{})}),{signal}),gmail);
    }catch{
      if(signal.aborted)return;
      data=el('div',{class:'insight-error',role:'alert'},el('h3',{},'Results are temporarily unavailable'),
        el('p',{},'Your saved contacts are still available below.'),action('Try again',load,true));
    }
    if(signal.aborted)return;
    body.replaceChildren(data);body.removeAttribute('aria-busy');
  }
  void load();
  // Turned on or off, or a look into Gmail has just ended.
  window.addEventListener('orbit:gmail-watch',()=>void load(),{signal:ctx.signal});
  return el('section',{class:'contact-insights','aria-label':'Your results'},
    el('header',{class:'insight-header'},el('h2',{},'What we’ve done so far'),
      el('div',{class:'insight-ranges',role:'group','aria-label':'Activity period'},...buttons)),body);
}
