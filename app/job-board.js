import { api } from './api.js';
import { action, announce, el, input } from './ui.js';
import { dayText, isoDay, sheet } from './sheet.js';
import { usMap } from './us-map.js';
import { stageMover } from './application-stages.js';
import { autoApply, applyUrl, autoApplyBar, fillable, MOST, STATE as FILLING } from './auto-apply.js';

const PATH='/api/workspace/job-lists',LIST='orbit.web.role-list',SHOWN=500,DAY=86400000;
const STATES=[['open','Open now'],['new','Opened this week'],['auto','Orbit can fill in'],['closing','Closing within 2 weeks'],['later','Not open yet'],['closed','Closed'],['all','All roles']];
const TONE={open:'good',closing:'warn',later:'muted',closed:'muted'};
const LABEL={open:'Open',closing:'Closing soon',later:'Not open yet',closed:'Closed'};
const last={state:'open',group:'',city:''};
const same=(job,role)=>job.company.toLowerCase()===role.company.toLowerCase() && job.title.toLowerCase()===role.title.toLowerCase();
const roles=n=>n.toLocaleString()+(n===1?' role':' roles');
const plus=(day,days)=>isoDay(Date.parse(day+'T12:00:00')+days*DAY);
const between=(a,b)=>Math.round((Date.parse(b+'T12:00:00')-Date.parse(a+'T12:00:00'))/DAY);
const openOn=(job,day)=>Boolean(job.opens) && job.opens<=day && (!job.closes || job.closes>=day);

function stateOf(job,today,soon){
  if(job.closes && job.closes<today)return 'closed';
  if(!job.opens || job.opens>today)return 'later';
  return job.closes && job.closes<=soon?'closing':'open';
}

// Published programmes: a map of where they open, and the sheet the person adds
// from. added(job) and add(job) belong to the person's own list in Tracker.
export function jobBoard(ctx,{added,add,queue,started,setup}){
  let jobs=[],cities={},asked=0,today=isoDay(),day=today,first=today,playing=0;
  const lists=el('select',{'aria-label':'Role list'}),state=el('select',{'aria-label':'Role status'},...STATES.map(([id,label])=>el('option',{value:id},label)));
  const group=el('select',{'aria-label':'Firm type'}),city=el('select',{'aria-label':'City'}),query=input('',{type:'search',class:'network-search-input',maxlength:100,placeholder:'Search firms, roles or cities','aria-label':'Search roles'});
  const feedback=el('div',{role:'status',class:'network-feedback'});
  // Ticked roles keep their tick while the list is filtered.
  const picked=new Set(),all=el('input',{type:'checkbox','aria-label':'Select every role shown'}),everyone=el('label',{class:'sheet-pick'},all,'Firm');
  const blocked=(job,status)=>queue.of(job)?'Already in Auto Apply.':status==='closed'?'This role is closed.':status==='later'?'This role is not open yet.':
    !fillable(applyUrl(job))?'Orbit can’t fill this one in from the list. Open the role, then choose Apply in Orbit for Chrome.':
      queue.takes(applyUrl(job))?'':ctx.config.extensionId===ctx.config.storeExtensionId?'Orbit can fill this one in after its next update, which Chrome installs by itself.':
        'Update Orbit for Chrome, and Orbit can fill this one in.';
  let offered=[];
  const chosen=()=>jobs.filter(job=>picked.has(job.id));
  const bar=autoApplyBar(ctx,queue,{selected:chosen,started,setup,kindOf:()=>lists.value,clear(){picked.clear();render();}});
  function marks(){
    const on=offered.filter(job=>picked.has(job.id)).length;
    all.disabled=!offered.length;all.checked=Boolean(on) && on===Math.min(offered.length,MOST);all.indeterminate=Boolean(on) && !all.checked;
  }
  all.addEventListener('change',()=>{
    for(const job of offered){if(!all.checked)picked.delete(job.id);else if(picked.size<MOST)picked.add(job.id);}
    render();bar.touched();
  });
  function pick(job,status){
    const why=blocked(job,status),inside=queue.of(job),box=el('input',{type:'checkbox','aria-label':'Select '+job.title+' at '+job.company,disabled:Boolean(why),title:why || null});
    box.checked=Boolean(inside) || picked.has(job.id);
    box.addEventListener('change',()=>{
      if(box.checked && picked.size>=MOST)box.checked=false;
      else if(box.checked)picked.add(job.id);else picked.delete(job.id);
      marks();bar.touched();
    });
    const cell=el('label',{class:'sheet-pick'},box,el('span',{},job.company));
    // A box that cannot be ticked says why when it is clicked.
    if(why)cell.addEventListener('click',()=>bar.tell(job.company+': '+why));
    return {content:cell,title:why || job.company};
  }
  const table=sheet({label:'Open roles',columns:[['firm',everyone,180],['role','Role',262],['add','Tracker',92],['state','Status',112],['closes','Closes',96],['location','Location',150],
    ['opens','Opens',150],['group','Firm type',150],['needs','Asks for',190],['visa','Visa sponsor',100]].map(([id,label,width])=>({id,label,width}))});
  const needs=job=>[job.cv?'CV':'',job.coverLetter==='Yes'?'Cover letter':job.coverLetter?'Cover letter (optional)':'',job.written?'Written answers':''].filter(Boolean).join(', ');
  function cells(job,status){
    const has=added(job),button=el('button',{type:'button',class:'sheet-link'+(has?'':' is-quiet'),'aria-label':(has?'Added ':'Add ')+job.title+' at '+job.company,disabled:has},has?'Added':'+ Add');
    button.addEventListener('click',async()=>{button.disabled=true;if(await add(job)){table.replace(job.id,cells(job,status));side();}else button.disabled=false;});
    const now=FILLING[queue.of(job)?.status];
    return {firm:pick(job,status),role:job.url?{content:el('a',{href:job.url,target:'_blank',rel:'noopener noreferrer',title:job.title},job.title),title:job.title}:job.title,add:now?{content:now[0],tone:now[1]}:{content:button,tone:has?'muted':null},
      state:{content:job.stage && status!=='later'?LABEL[status]+' · '+job.stage:LABEL[status],tone:TONE[status]},closes:dayText(job.closes),location:job.locations.join(', '),
      opens:job.opens?dayText(job.opens):job.lastOpened?{content:'Last year '+dayText(job.lastOpened),tone:'muted'}:'',group:job.group,needs:{content:needs(job),title:job.note || null},visa:job.visa};
  }
  function render(){
    const soon=plus(today,14),words=query.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const rank={closing:0,open:1,later:2,closed:3};
    const found=jobs.map(job=>({job,status:stateOf(job,today,soon)})).filter(({job,status})=>(state.value==='all' || status===state.value || ['open','closing'].includes(status) && (state.value==='open' || state.value==='new' && job.opens>plus(today,-7) || state.value==='auto' && fillable(applyUrl(job)))) && (!group.value || job.group===group.value)
      && (!city.value || job.places.includes(city.value)) && words.every(word=>(job.company+' '+job.title+' '+job.locations.join(' ')).toLowerCase().includes(word)))
      .sort((a,b)=>(state.value==='new'?b.job.opens.localeCompare(a.job.opens):0) || rank[a.status]-rank[b.status] || (a.job.closes || '9').localeCompare(b.job.closes || '9') || a.job.company.localeCompare(b.job.company));
    offered=found.slice(0,SHOWN).filter(({job,status})=>!blocked(job,status)).map(({job})=>job);
    for(const job of jobs)if(picked.has(job.id) && queue.of(job))picked.delete(job.id);
    table.fill(found.slice(0,SHOWN).map(({job,status})=>({key:job.id,cells:cells(job,status)})),{firm:roles(found.length),role:offered.length+' Orbit can fill in'});marks();bar.draw();
    table.node.hidden=!found.length;
    feedback.textContent=!jobs.length?'':!found.length?'No roles match. Try another status or search.':found.length>SHOWN?'Showing the first '+SHOWN+'. Search to narrow the list.':'';
  }

  // The map card, built like the results above the people sheet.
  const map=usMap(name=>choose(name===last.city?'':name)),panel=el('aside',{class:'map-side','aria-live':'polite'}),metrics=el('div',{class:'insight-metrics'}),elsewhere=el('div',{class:'map-elsewhere'});
  const when=el('span',{}),play=el('button',{type:'button',class:'map-play',onclick:()=>playing?stop():start()}),slide=el('input',{type:'range',min:'0',step:'1','aria-label':'Date shown on the map'});
  const time=el('div',{class:'map-time'},play,slide,when),credit=el('p',{class:'map-credit'}),figure=el('figure',{},el('figcaption',{},el('h3',{},'Where roles are open')),map.node,time,elsewhere),stage=el('div',{class:'map-stage'},figure,panel);
  const content=el('div',{class:'insight-content'},metrics,stage,credit);
  const body=el('div',{class:'insight-body'});
  const card=el('section',{class:'contact-insights job-map','aria-label':'Open roles map'},el('header',{class:'insight-header'},
    el('div',{},el('span',{class:'insight-eyebrow'},'OPEN ROLES'),el('h2',{},'Where firms are hiring.')),lists),body);
  const recent=job=>job.opens>plus(day,-7);
  function numbers(){
    const open=jobs.filter(job=>openOn(job,today)),places=new Set(open.flatMap(job=>job.places).filter(name=>cities[name]));
    metrics.replaceChildren(...[['Open now',open.length,'Taking applications today'],['Opened this week',open.filter(job=>job.opens>plus(today,-7)).length,'In the last 7 days'],
      ['Closing soon',open.filter(job=>job.closes && job.closes<=plus(today,14)).length,'Within the next 2 weeks'],figure.hidden?['Firms',new Set(open.map(job=>job.company)).size,'With at least one open role']:['Cities',places.size,'With at least one open role']]
      .map(([label,value,hint])=>el('article',{class:'insight-metric'},el('span',{class:'insight-metric-label'},label),el('strong',{},value.toLocaleString()),el('small',{},hint))));
  }
  function draw(){
    const count=new Map();
    for(const job of jobs)if(openOn(job,day))for(const name of job.places){const at=count.get(name) || {count:0,fresh:0};at.count++;if(recent(job))at.fresh++;count.set(name,at);}
    map.show(Object.entries(cities).filter(([,at])=>at).map(([name,at])=>({name,at,count:0,fresh:0,...count.get(name)})),last.city);
    const off=Object.keys(cities).filter(name=>!cities[name] && count.has(name)).sort((a,b)=>count.get(b).count-count.get(a).count);
    elsewhere.hidden=!off.length;
    elsewhere.replaceChildren('Also open',...off.map(name=>el('button',{type:'button','aria-pressed':String(name===last.city),onclick:()=>choose(name===last.city?'':name)},name+' '+count.get(name).count)));
    when.textContent=day===today?'Today':dayText(day);slide.value=String(between(first,day));
    slide.setAttribute('aria-valuetext',when.textContent);
    play.textContent=playing?'Pause':'Play the season';
    side();
  }
  const line=(job,small)=>el('li',{},job.url?el('a',{href:job.url,target:'_blank',rel:'noopener noreferrer'},job.company):el('span',{},job.company),el('small',{title:job.title},small));
  function side(){
    if(last.city){
      const here=jobs.filter(job=>openOn(job,day) && job.places.includes(last.city)).sort((a,b)=>(a.closes || '9').localeCompare(b.closes || '9')),fresh=here.filter(recent).length,mine=here.filter(added).length;
      panel.replaceChildren(el('header',{},el('h3',{},last.city),el('button',{type:'button',class:'followup-close','aria-label':'Clear city',onclick:()=>choose('')},'×')),
        el('p',{},[here.length+' open',fresh?fresh+' new':'',mine?mine+' in your tracker':''].filter(Boolean).join(' · ')),
        el('ul',{},...here.slice(0,6).map(job=>line(job,job.title+(job.closes?' · closes '+dayText(job.closes):'')))),
        here.length?el('button',{type:'button',class:'map-more',onclick:()=>table.node.scrollIntoView({block:'center',behavior:'smooth'})},'See '+(here.length===1?'it':'all '+here.length)+' in the list'):null);
      return;
    }
    const latest=jobs.filter(job=>openOn(job,day)).sort((a,b)=>b.opens.localeCompare(a.opens) || a.company.localeCompare(b.company)).slice(0,6);
    panel.replaceChildren(el('header',{},el('h3',{},'Just opened')),
      latest.length?el('ul',{},...latest.map(job=>line(job,[figure.hidden?job.title:'',dayText(job.opens),job.places.length>2?job.places.length+' cities':job.places.join(' and ')].filter(Boolean).join(' · ')))):el('p',{},'Nothing is open on this day.'));
  }
  function choose(name){
    last.city=name;
    // A city can be off the list for the chosen status; the sheet follows the map.
    if(name && !['open','new','auto'].includes(state.value)){state.value=last.state='open';}
    city.value=name;draw();render();
  }
  // The season from the first opening to today, a few seconds long.
  function start(){
    if(day>=today)day=first;
    const step=Math.max(1,Math.round(between(first,today)/70));
    playing=setInterval(()=>{day=plus(day,step);if(day>=today){day=today;stop();}else draw();},90);
    draw();
  }
  function stop(){clearInterval(playing);playing=0;draw();}
  ctx.signal.addEventListener('abort',()=>clearInterval(playing),{once:true});

  async function load(id){
    const turn=++asked;
    if(playing)stop();
    body.setAttribute('aria-busy','true');
    if(!jobs.length)body.replaceChildren(el('div',{class:'insight-loading',role:'status'},'Loading open roles…'));
    try{
      const reply=await api(PATH+(id?'?id='+encodeURIComponent(id):''),{signal:ctx.signal});
      if(turn!==asked)return;
      if(!Array.isArray(reply.jobs))throw new Error('Open roles could not be read.');
      ({jobs,cities}=reply);picked.clear();today=day=isoDay();
      try{localStorage.setItem(LIST,reply.id);}catch{/* the default list opens next time */}
      const opened=jobs.map(job=>job.opens).filter(value=>value && value<=today && value>=plus(today,-365)).sort();
      first=opened[0] || today;slide.max=String(between(first,today));time.hidden=between(first,today)<21;
      lists.replaceChildren(...reply.lists.map(list=>el('option',{value:list.id},list.label)));lists.value=reply.id;
      const groups=[...new Set(jobs.map(job=>job.group))].sort(),names=Object.keys(cities).sort();
      group.replaceChildren(el('option',{value:''},'All firm types'),...groups.map(name=>el('option',{value:name},name)));group.value=last.group=groups.includes(last.group)?last.group:'';
      city.replaceChildren(el('option',{value:''},'All cities'),...names.map(name=>el('option',{value:name},name)));city.value=last.city=names.includes(last.city)?last.city:'';
      // The map is of the United States; other lists show their newest roles alone.
      figure.hidden=!names.some(name=>cities[name]);stage.classList.toggle('is-plain',figure.hidden);city.hidden=!names.length;
      const unplaced=figure.hidden?0:jobs.filter(job=>openOn(job,today) && !job.places.length).length;
      credit.replaceChildren(reply.checkedAt?'Checked for new roles on '+dayText(reply.checkedAt):'',unplaced?' · '+unplaced+' open '+(unplaced===1?'role does':'roles do')+' not name a city':'');
      body.replaceChildren(content);numbers();draw();render();
      // A season that has not started shows what is coming instead of nothing.
      if(table.node.hidden && state.value==='open' && !query.value && !group.value && !last.city){state.value='all';render();}
    }catch(error){
      if(turn!==asked || ctx.signal.aborted)return;
      if(jobs.length)lists.value=reading;
      else body.replaceChildren(el('div',{class:'insight-error',role:'alert'},el('h3',{},'Open roles are temporarily unavailable'),el('p',{},'You can still apply on any employer’s site.'),action('Try again',()=>load(id),true)));
      if(jobs.length)feedback.textContent=error.message;
    }finally{if(turn===asked){reading=lists.value;body.removeAttribute('aria-busy');}}
  }
  let reading='';
  state.value=last.state;
  lists.addEventListener('change',()=>void load(lists.value));
  state.addEventListener('change',()=>{last.state=state.value;render();});
  group.addEventListener('change',()=>{last.group=group.value;render();});
  city.addEventListener('change',()=>{last.city=city.value;draw();render();});
  query.addEventListener('input',render);
  slide.addEventListener('input',()=>{if(playing)stop();day=plus(first,Number(slide.value));if(day>today)day=today;draw();});
  let saved='';try{saved=localStorage.getItem(LIST) || '';}catch{/* no storage */}
  void load(saved).then(()=>{if(!jobs.length && saved && !ctx.signal.aborted){try{localStorage.removeItem(LIST);}catch{/* no storage */}}});
  return {map:card,node:el('div',{class:'job-board'},el('div',{class:'network-contact-controls'},state,city,group,query),feedback,bar.node,table.node),keep:add,refresh:()=>{if(jobs.length){render();side();}}};
}

// The board with the person's own list behind it: a role becomes one of theirs
// with one click, and what is in Tracker by now is no longer offered.
export function openRoles(ctx,{setup}){
  const own='/api/workspace/application-tracker';
  let jobs=null;
  const move=stageMover(ctx);
  const queue=autoApply(ctx,{changed:()=>board?.refresh(),submitted:job=>{
    const known=jobs?.find(item=>item.title+' at '+item.company===job.title);
    if(known)void move(known,'applied',isoDay(job.finishedAt || undefined));
  }});
  const load=async()=>{jobs=(await api(own,{signal:ctx.signal})).applications || [];};
  const board=jobBoard(ctx,{queue,setup,started:async roles=>{
    for(const role of roles)if(await board.keep(role)){const known=jobs.find(job=>same(job,role));if(known)await move(known,'applying');}
    board.refresh();
  },added:role=>Boolean(jobs?.some(job=>same(job,role))),add:async role=>{
    try{
      if(!jobs)await load();
      if(jobs.some(job=>same(job,role)))return true;
      const id=crypto.randomUUID(),record={company:role.company,title:role.title,url:role.url,location:role.locations.join(', ').slice(0,200),stage:'saved',deadline:role.closes,appliedOn:'',notes:''};
      await api(own+'/'+id,{method:'PUT',body:record,signal:ctx.signal});
      jobs.push({id,...record});return true;
    }catch(error){if(!ctx.signal.aborted)announce('This role was not added. '+error.message,true);return false;}
  }});
  load().then(board.refresh,()=>{/* asked again when a role is added */});
  // A program that is not open yet waits on the same list, without an address.
  const listed=role=>Boolean(jobs?.some(job=>job.company===role.company && job.title===role.title));
  const season={watched:listed,watch:async roles=>{
    try{
      if(!jobs)await load();
      for(const role of roles){
        if(listed(role))continue;
        const id=crypto.randomUUID(),record={company:role.company,title:role.title,url:'',location:'',stage:'saved',deadline:'',appliedOn:'',notes:'Not open yet. Orbit is watching for it.'};
        await api(own+'/'+id,{method:'PUT',body:record,signal:ctx.signal});jobs.push({id,...record});
      }
      return true;
    }catch(error){if(!ctx.signal.aborted)announce('I could not note that. '+error.message,true);return false;}
  }};
  return {...board,queue,season};
}
