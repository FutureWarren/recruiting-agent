import { api } from './api.js';
import { el } from './ui.js';

export const insightRanges=[['7d','7 days'],['30d','30 days'],['90d','90 days'],['all','All time']];
const number=value=>typeof value==='number'&&Number.isFinite(value)?value.toLocaleString():'—';
const metricLabels=[['researched','People researched','New people saved by Orbit'],['drafts','Email drafts','Current saved drafts · all time'],['peopleReached','People reached','Email & observed LinkedIn activity'],['replied','People who replied','Recorded replies in this period']];
const series=[['researched','Researched','#8581bc'],['peopleReached','People reached','#6054d8'],['replied','Replied','#298a70']];
export function activityGeometry(activity=[]){
  const points=activity.filter(row=>/^\d{4}-\d{2}(?:-\d{2})?$/.test(row.date)).map(row=>({...row,peopleReached:row.peopleReached??row.contacted??0}));
  const max=Math.max(1,...points.flatMap(row=>series.map(([key])=>Number(row[key])||0)));
  const ceiling=Math.max(1,Math.ceil(max/4)*4),x=i=>42+i*(570/Math.max(1,points.length-1)),y=value=>166-(Number(value)||0)/ceiling*130;
  return{points,ceiling,paths:series.map(([key,label,color])=>({key,label,color,path:points.map((point,i)=>(i?'L':'M')+x(i).toFixed(1)+','+y(point[key]).toFixed(1)).join(' ')})),x,y};
}
function svgElement(tag,attributes={},...children){const node=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [key,value]of Object.entries(attributes))node.setAttribute(key,String(value));node.append(...children);return node;}
function activityChart(data){
  const geometry=activityGeometry(data.activity),{points,ceiling,paths,x,y}=geometry,period=data.coverage?.activityBucket==='month'?'Monthly':'Daily';
  const figure=el('figure',{class:'insight-chart'},el('figcaption',{},el('h3',{},'Activity over time'),el('span',{},period+' · '+data.timezone)));
  const svg=svgElement('svg',{viewBox:'0 0 640 200',role:'img','aria-label':period+' people researched, people reached, and recorded replies'});
  svg.append(svgElement('title',{},document.createTextNode(period+' contact activity. Exact values are available in the data table below.')));
  for(let i=0;i<=4;i++){const value=ceiling*i/4,position=y(value);svg.append(svgElement('line',{x1:42,x2:612,y1:position,y2:position,class:'insight-grid'}),svgElement('text',{x:30,y:position+4,'text-anchor':'end',class:'insight-axis'},document.createTextNode(Number.isInteger(value)?String(value):value.toFixed(1))));}
  for(const item of paths){svg.append(svgElement('path',{d:item.path,stroke:item.color,'stroke-width':2.4,fill:'none','stroke-linecap':'round','stroke-linejoin':'round'}));
    for(let i=0;i<points.length;i++){const point=points[i];svg.append(svgElement('circle',{cx:x(i),cy:y(point[item.key]),r:points.length>45?2:3,fill:item.color},svgElement('title',{},document.createTextNode(point.date+' · '+item.label+': '+number(point[item.key])))));}}
  for(const i of [...new Set([0,Math.floor((points.length-1)/2),points.length-1])].filter(i=>i>=0)){svg.append(svgElement('text',{x:x(i),y:191,'text-anchor':i===0?'start':i===points.length-1?'end':'middle',class:'insight-axis'},document.createTextNode(data.coverage?.activityBucket==='month'?points[i].date:points[i].date.slice(5).replace('-','/'))));}
  figure.append(svg,el('div',{class:'insight-legend'},...series.map(([,label,color])=>el('span',{},el('i',{style:'background:'+color}),label))));
  const table=el('table',{class:'insight-data-table'},el('caption',{},period+' recorded activity'),el('thead',{},el('tr',{},...['Date','Researched','People reached','Replied'].map(label=>el('th',{scope:'col'},label)))),
    el('tbody',{},...points.map(row=>el('tr',{},el('th',{scope:'row'},row.date),...series.map(([key])=>el('td',{},number(row[key])))))));
  figure.append(el('details',{class:'insight-data'},el('summary',{},'View data table'),table));return figure;
}
export function renderInsights(data){
  const totals=data.totals||{},content=el('div',{class:'insight-content'}),partial=data.coverage?.replyTracking!=='active';
  content.append(el('div',{class:'insight-metrics'},...metricLabels.map(([key,label,hint],index)=>el('article',{class:'insight-metric','data-tone':index},
    el('span',{class:'insight-metric-label'},label),el('strong',{},number(key==='drafts'&&data.coverage?.drafts==='unavailable'?null:key==='peopleReached'?(totals.peopleReached??totals.contacted):totals[key])),el('small',{},key==='replied'&&partial?'Recorded so far · tracking incomplete':key==='drafts'&&data.coverage?.drafts==='partial'?'Recorded drafts · sync incomplete':hint)))));
  const any=activityGeometry(data.activity).points.some(row=>series.some(([key])=>row[key]>0));
  if(any)content.append(activityChart(data));
  else content.append(el('div',{class:'insight-empty'},el('span',{class:'insight-empty-mark','aria-hidden':'true'},'↗'),el('h3',{},'Your work will show up here'),
    el('p',{},totals.contacts?'No recorded activity in this period. Try a longer date range to see earlier work.':'Start a task to build your contacts. Research, outreach and replies will appear as Orbit records them.')));
  const channels=(data.channels||[]).filter(channel=>channel.contacted>0||channel.sentMessages>0||channel.replied>0);
  const response=typeof totals.replyRate==='number'?Math.round(totals.replyRate*100)+'%':'—';
  const foot=el('div',{class:'insight-bottom'},el('div',{class:'insight-response'},el('span',{},'Email reply rate'),el('strong',{},response),
    el('p',{},typeof totals.replyRate==='number'?number(totals.replyRateReplies)+' of '+number(totals.replyRateContacts)+' newly emailed people have replied.':'A reply rate appears once outreach and reply tracking can be matched.')));
  if(channels.length){const maximum=Math.max(1,...channels.map(channel=>channel.contacted||0));foot.append(el('div',{class:'insight-channels'},el('h3',{},'Outreach by channel'),...channels.map(channel=>el('div',{class:'insight-channel'},el('span',{},channel.label),el('div',{class:'insight-track'},el('i',{style:'width:'+Math.round((channel.contacted||0)/maximum*100)+'%'})),el('strong',{},number(channel.contacted)),el('small',{},'people')))));}
  if(totals.completedGoals>0)foot.append(el('div',{class:'insight-goals'},el('strong',{},number(totals.completedGoals)),el('span',{},'Action goals completed')));
  content.append(foot);
  const observed=data.browserObserved;
  if(observed&&Object.entries(observed).some(([key,value])=>key!=='contacted'&&value>0)){
    const metrics=Object.entries({messages:'Messages sent',comments:'Comments posted',invitations:'Invitations sent',follows:'People followed',reactions:'Reactions added'})
      .filter(([key])=>observed[key]>0).map(([key,label])=>el('p',{},el('strong',{},number(observed[key])),el('span',{},label)));
    content.append(el('section',{class:'insight-social','aria-label':'Observed LinkedIn results'},
      el('header',{},el('h3',{},'LinkedIn activity'),el('span',{},'Observed in the browser')),el('div',{},...metrics)));
  }

  const notes=[...(data.coverage?.notes||[])];
  if(partial&&!notes.length)notes.push('Reply tracking is incomplete. Recorded replies stay visible; unobserved replies are not counted.');
  if(notes.length)content.append(el('details',{class:'insight-coverage'},el('summary',{},'About these numbers'),...notes.map(note=>el('p',{},note))));
  return content;
}
export function contactInsights(ctx){
  let sequence=0,range='30d';
  const timezone=Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';
  const body=el('div',{class:'insight-body',role:'region','aria-label':'Contact results'}),controls=el('div',{class:'insight-ranges',role:'group','aria-label':'Activity period'});
  const root=el('section',{class:'contact-insights','aria-label':'Your results'},el('header',{class:'insight-header'},el('div',{},el('span',{class:'insight-eyebrow'},'YOUR RESULTS'),el('h2',{},'See the work adding up.')),controls),body);
  for(const [value,label]of insightRanges){const button=el('button',{type:'button','aria-pressed':value===range,onclick:()=>{if(range===value)return;range=value;void load();}},label);button.dataset.range=value;controls.append(button);}
  async function load(){const request=++sequence;for(const button of controls.querySelectorAll('button'))button.setAttribute('aria-pressed',String(button.dataset.range===range));
    body.setAttribute('aria-busy','true');body.replaceChildren(el('div',{class:'insight-loading',role:'status'},'Loading your results…'));
    try{const data=await api('/api/tracker/analytics?'+new URLSearchParams({range,timezone}),{signal:ctx.signal});if(ctx.signal.aborted||request!==sequence)return;body.replaceChildren(renderInsights(data));}
    catch(error){if(ctx.signal.aborted||request!==sequence)return;const retry=el('button',{type:'button',class:'secondary',onclick:()=>void load()},'Try again');body.replaceChildren(el('div',{class:'insight-error',role:'alert'},el('h3',{},'Results are temporarily unavailable'),el('p',{},'Your saved contacts are still available below.'),retry));}
    finally{if(request===sequence)body.removeAttribute('aria-busy');}
  }
  const refresh=()=>{if(!ctx.signal.aborted&&document.visibilityState!=='hidden')void load();};
  window.addEventListener('focus',refresh,{signal:ctx.signal});void load();return root;
}
