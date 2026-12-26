import { api } from './api.js';
import { el, input, link, muted } from './ui.js';
import { dayText, isoDay, sheet } from './sheet.js';

const PATH='/api/workspace/job-lists',SHOWN=500;
const STATES=[['open','Open now'],['closing','Closing within 2 weeks'],['later','Not open yet'],['closed','Closed'],['all','All roles']];
const TONE={open:'good',closing:'warn',later:'muted',closed:'muted'};
const LABEL={open:'Open',closing:'Closing soon',later:'Not open yet',closed:'Closed'};
let last={list:'',state:'open',group:''};

function stateOf(job,today,soon){
  if(job.closes && job.closes<today)return 'closed';
  if(!job.opens || job.opens>today)return 'later';
  return job.closes && job.closes<=soon?'closing':'open';
}

// Published programmes, as a sheet the person adds from. added(job) and add(job) belong to their own list.
export function jobBoard(ctx,{added,add}){
  let jobs=[],source,updatedAt,asked=0;
  const lists=el('select',{'aria-label':'Role list'}),state=el('select',{'aria-label':'Role status'},...STATES.map(([id,label])=>el('option',{value:id},label)));
  const group=el('select',{'aria-label':'Firm type'}),query=input('',{type:'search',class:'network-search-input',maxlength:100,placeholder:'Search firms, roles or cities','aria-label':'Search roles'});
  const feedback=el('div',{role:'status',class:'network-feedback'}),credit=el('span',{});
  const table=sheet({label:'Open roles',columns:[['firm','Firm',156],['role','Role',262],['add','Tracker',92],['state','Status',112],['closes','Closes',96],['location','Location',150],
    ['opens','Opens',150],['group','Firm type',150],['needs','Asks for',190],['visa','Visa sponsor',100]].map(([id,label,width])=>({id,label,width})),note:[credit]});
  const needs=job=>[job.cv?'CV':'',job.coverLetter==='Yes'?'Cover letter':job.coverLetter?'Cover letter (optional)':'',job.written?'Written answers':''].filter(Boolean).join(', ');
  function cells(job,status){
    const has=added(job),button=el('button',{type:'button',class:'sheet-link'+(has?'':' is-quiet'),'aria-label':(has?'Added ':'Add ')+job.title+' at '+job.company,disabled:has},has?'Added':'+ Add');
    button.addEventListener('click',async()=>{button.disabled=true;if(await add(job))table.replace(job.id,cells(job,status));else button.disabled=false;});
    return {firm:job.company,role:job.url?{content:el('a',{href:job.url,target:'_blank',rel:'noopener noreferrer',title:job.title},job.title),title:job.title}:job.title,add:{content:button,tone:has?'muted':null},
      state:{content:job.stage && status!=='later'?LABEL[status]+' · '+job.stage:LABEL[status],tone:TONE[status]},closes:dayText(job.closes),location:job.locations.join(', '),
      opens:job.opens?dayText(job.opens):job.lastOpened?{content:'Last year '+dayText(job.lastOpened),tone:'muted'}:'',group:job.group,needs:{content:needs(job),title:job.note || null},visa:job.visa};
  }
  function render(){
    const today=isoDay(),soon=isoDay(Date.now()+14*86400000),words=query.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const rank={closing:0,open:1,later:2,closed:3};
    const found=jobs.map(job=>({job,status:stateOf(job,today,soon)})).filter(({job,status})=>(state.value==='all' || status===state.value || state.value==='open' && status==='closing') && (!group.value || job.group===group.value)
      && words.every(word=>(job.company+' '+job.title+' '+job.locations.join(' ')).toLowerCase().includes(word)))
      .sort((a,b)=>rank[a.status]-rank[b.status] || (a.job.closes || '9').localeCompare(b.job.closes || '9') || a.job.company.localeCompare(b.job.company));
    table.fill(found.slice(0,SHOWN).map(({job,status})=>({key:job.id,cells:cells(job,status)})),{firm:found.length.toLocaleString()+(found.length===1?' role':' roles')});
    table.node.hidden=!found.length;
    feedback.textContent=!jobs.length?'':!found.length?'No roles match. Try another status or search.':found.length>SHOWN?'Showing the first '+SHOWN+'. Search to narrow the list.':'';
  }
  async function load(id){
    const turn=++asked;feedback.textContent='Loading roles…';table.node.hidden=true;
    try{
      const reply=await api(PATH+(id?'?id='+encodeURIComponent(id):''),{signal:ctx.signal});
      if(turn!==asked)return;
      ({jobs,source,updatedAt}=reply);last.list=reply.id;
      lists.replaceChildren(...reply.lists.map(list=>el('option',{value:list.id},list.label)));lists.value=reply.id;
      const groups=[...new Set(jobs.map(job=>job.group))].sort();
      group.replaceChildren(el('option',{value:''},'All firm types'),...groups.map(name=>el('option',{value:name},name)));group.value=groups.includes(last.group)?last.group:'';
      credit.replaceChildren('Roles from ',el('a',{href:source.url,target:'_blank',rel:'noopener noreferrer'},source.name),updatedAt?' · Updated '+dayText(updatedAt):'');
      render();
      // A season that has not started shows what is coming instead of nothing.
      if(table.node.hidden && state.value==='open' && !query.value && !group.value){state.value='all';render();}
    }catch(error){
      if(turn!==asked || ctx.signal.aborted)return;
      feedback.replaceChildren(muted(error.message),el('button',{type:'button',class:'secondary',onclick:()=>void load(id)},'Try again'));
    }
  }
  state.value=last.state;
  lists.addEventListener('change',()=>void load(lists.value));
  state.addEventListener('change',()=>{last.state=state.value;render();});
  group.addEventListener('change',()=>{last.group=group.value;render();});
  query.addEventListener('input',render);
  return {node:el('div',{class:'job-board'},el('div',{class:'network-contact-controls'},lists,state,group,query),feedback,table.node),open:()=>jobs.length?render():load(last.list)};
}
