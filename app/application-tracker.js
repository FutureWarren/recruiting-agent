import { api } from './api.js';
import { startFromApplication } from './application-handoff.js';
import { jobBoard } from './job-board.js';
import { choice, dateCell, dayText, sheet } from './sheet.js';
import { action, announce, area, el, field, input, link, muted } from './ui.js';

const PATH='/api/workspace/application-tracker';
const STAGES=[['saved','Saved'],['applying','Applying'],['applied','Applied'],['interview','Interview'],['offer','Offer'],['rejected','Rejected']];
const open=job=>['saved','applying'].includes(job.stage);
const today=()=>new Date().toLocaleDateString('en-CA');
// How far the person got with somebody at the company.
const REACHED={referral:'Referral',call:'Call',replied:'Replied',emailed:'Emailed',draft:'Draft',saved:'Not contacted'};
const reached=person=>REACHED[person.state]+(person.at && person.state!=='draft'?' '+dayText(person.at):'');
const jobName=job=>[job.title,job.company].filter(Boolean).join(' at ');

// The two halves of Tracker share one heading and one switch.
export function trackerHeading(current,...actions){
  return el('header',{class:'network-page-top tracker-top'},
    el('div',{class:'page-title'},el('h1',{},'Tracker'),el('p',{},'Your people, conversations and applications in one place.')),
    el('div',{class:'network-top-actions'},...actions),
    el('nav',{class:'tracker-tabs','aria-label':'Tracker'},...[['network','Networking'],['applications','Applications']].map(([id,label])=>
      el('a',{href:'#'+id,'aria-current':id===current?'page':null},label))));
}

// Deadlines still ahead of an unfinished application come first, the nearest on top.
function ordered(jobs){
  const now=today(),due=job=>open(job) && job.deadline>=now?job.deadline:'9999';
  return [...jobs].sort((a,b)=>due(a).localeCompare(due(b)) || b.updatedAt.localeCompare(a.updatedAt));
}

const stageSelect=(value,attrs={})=>{
  const select=el('select',attrs,...STAGES.map(([id,label])=>el('option',{value:id},label)));
  select.value=value;
  return select;
};
const recordOf=({company,title,url,location,stage,deadline,appliedOn,notes})=>({company,title,url,location,stage,deadline,appliedOn,notes});
// The day a stage first says applied is the day it was applied.
const moved=(job,stage)=>({stage,appliedOn:job.appliedOn || (stage==='applied'?today():'')});
let view='mine';

export async function applicationTracker(ctx){
  let jobs=[],sharing=true,filter='all';
  const pills=el('div',{class:'network-filters',role:'group','aria-label':'Filter applications'});
  const table=sheet({label:'Applications sheet',columns:[['company','Company',150],['role','Role',196],['stage','Stage',112],['applied','Applied',100],['deadline','Deadline',100],['network','Network',176],
    ['location','Location',126],['notes','Notes',260]].map(([id,label,width])=>({id,label,width})),note:[el('span',{class:'is-yours'},'Blue'),' is yours to fill in. Network is everyone you know at that company.']});
  const empty=el('div',{}),add=action('Add application',()=>edit());
  const put=job=>api(PATH+'/'+job.id,{method:'PUT',body:recordOf(job),signal:ctx.signal});

  async function load(){
    const result=await api(PATH,{signal:ctx.signal});
    jobs=result.applications;sharing=result.sharing;show();
  }

  function render(){
    const count=id=>jobs.filter(job=>job.stage===id).length;
    if(filter!=='all' && !count(filter))filter='all';
    const focused=pills.contains(document.activeElement)?document.activeElement.dataset.view:null;
    pills.replaceChildren(...[['all','All'],...STAGES.filter(([id])=>count(id))].map(([id,label])=>
      el('button',{type:'button','data-view':id,'aria-pressed':String(filter===id),onclick:()=>{filter=id;render();}},label+' ',el('span',{},id==='all'?jobs.length:count(id)))));
    if(focused)(pills.querySelector('[data-view="'+focused+'"]') || pills.firstChild)?.focus();
    const shown=ordered(jobs.filter(job=>filter==='all' || job.stage===filter));
    const at=stages=>shown.filter(job=>stages.includes(job.stage)).length,known=shown.filter(job=>job.peopleCount).length;
    table.fill(shown.map(job=>({key:job.id,cells:cells(job)})),{company:shown.length+(shown.length===1?' application':' applications'),applied:at(['applied','interview','offer','rejected'])+' sent',
      stage:at(['interview'])?at(['interview'])+' interviewing':'',network:known+' of '+shown.length+' with a contact'});
    pills.hidden=table.node.hidden=add.hidden=!jobs.length;
    empty.replaceChildren(...(jobs.length?[]:[el('section',{class:'network-empty'},el('orbit-native-orb',{size:56,'aria-hidden':'true'}),
      el('h2',{},'Track your first application'),
      muted('Pick one from the open roles, or add your own.'),
      el('div',{class:'actions'},action('See open roles',()=>{view='roles';show();}),action('Add an application',()=>edit(),true)))]),
      ...(sharing?[]:[el('p',{class:'muted tracker-note'},'Jobs you save with Orbit for Chrome can appear here too. Open the Tracker in the extension and turn on history sharing.')]));
  }

  async function change(job,values){
    try{
      const saved=await put({...job,...values});
      Object.assign(job,values,saved.application,{updatedAt:new Date().toISOString()});
      table.replace(job.id,cells(job));
      if('stage' in values)render();
    }catch(error){if(!ctx.signal.aborted)announce('This change was not saved. '+error.message,true);}
  }
  function cells(job){
    const late=open(job) && job.deadline && job.deadline<today(),name=jobName(job),[best]=job.people || [];
    const pick=(key,label)=>dateCell(job[key],label+' '+name,value=>change(job,{[key]:value || ''}),'—');
    return {company:{content:el('button',{type:'button',class:'sheet-link','aria-label':'Open '+name,title:name,onclick:()=>edit(job)},job.company || job.title)},
      role:job.company?job.title:'',stage:{content:choice(job.stage,STAGES,'Stage of '+name,stage=>change(job,moved(job,stage))),tone:{offer:'good',interview:'accent',rejected:'muted'}[job.stage]},
      applied:pick('appliedOn','Applied on for'),deadline:{content:pick('deadline','Deadline of'),tone:late?'warn':null,title:late?'This deadline has passed':null},
      network:!job.company?'':best?{content:el('button',{type:'button',class:'sheet-link',onclick:()=>edit(job)},job.peopleCount+' · '+reached(best)),tone:['referral','call','replied'].includes(best.state)?'good':null,title:job.people.map(person=>person.name+' – '+reached(person)).join('\n')}
        :{content:el('button',{type:'button',class:'sheet-link is-quiet','aria-label':'Find people at '+job.company,onclick:()=>startFromApplication(ctx,job)},'Find people')},
      location:job.location,notes:job.notes};
  }

  // A role from the published lists becomes one of theirs with one click.
  const same=(job,role)=>job.company.toLowerCase()===role.company.toLowerCase() && job.title.toLowerCase()===role.title.toLowerCase();
  const board=jobBoard(ctx,{reveal:()=>{if(view!=='roles'){view='roles';show();}},added:role=>jobs.some(job=>same(job,role)),add:async role=>{
    const record={id:crypto.randomUUID(),company:role.company,title:role.title,url:role.url,location:role.locations.join(', ').slice(0,200),stage:'saved',deadline:role.closes,appliedOn:'',notes:'',source:'web'};
    try{await put(record);await load();return true;}
    catch(error){if(!ctx.signal.aborted)announce('This role was not added. '+error.message,true);return false;}
  }});
  const views=el('div',{class:'sheet-views',role:'group','aria-label':'Applications view'},...[['mine','My applications'],['roles','Open roles']].map(([id,label])=>
    el('button',{type:'button','data-view':id,onclick:()=>{view=id;show();}},label)));
  const mine=el('div',{});
  function show(){
    render();
    for(const button of views.children)button.setAttribute('aria-pressed',String(button.dataset.view===view));
    mine.hidden=view!=='mine';board.node.hidden=view!=='roles';
    // What is in the tracker by now is no longer offered.
    if(view==='roles')board.refresh();
  }

  function edit(job){
    const draft=job || {id:crypto.randomUUID(),company:'',title:'',url:'',location:'',stage:'saved',deadline:'',appliedOn:'',notes:'',source:'web'};
    const company=input(draft.company,{maxlength:200,autocomplete:'off',placeholder:'Citi'}),title=input(draft.title,{maxlength:300,autocomplete:'off',placeholder:'Summer Analyst'});
    const url=input(draft.url,{type:'text',inputmode:'url',maxlength:4000,autocomplete:'off',placeholder:'https://…'}),stage=stageSelect(draft.stage);
    const place=input(draft.location,{maxlength:200,autocomplete:'off',placeholder:'New York'}),applied=input(draft.appliedOn,{type:'date'});
    const deadline=input(draft.deadline,{type:'date'}),notes=area(draft.notes,{maxlength:2000,rows:3});
    const problem=el('p',{role:'alert',class:'tracker-problem'}),save=el('button',{type:'submit',class:'primary'},job?'Save':'Add');
    const close=el('button',{type:'button',class:'followup-close','aria-label':'Close',onclick:()=>dialog.close()},'×');
    stage.addEventListener('change',()=>{if(!applied.value)applied.value=moved({},stage.value).appliedOn;});
    const people=job?.people?.length?el('section',{class:'tracker-people'},el('h3',{},'People you know at '+job.company),
      ...job.people.map(person=>el('a',{href:'#contact/'+encodeURIComponent(person.id),onclick:()=>dialog.close()},el('span',{},el('strong',{},person.name),person.title?el('small',{},person.title):null),
        el('span',{class:'tracker-reached'},reached(person)+(person.at && person.state!=='draft' && job.appliedOn?person.at.slice(0,10)>=job.appliedOn?' · after applying':' · before applying':'')))),
      job.peopleCount>job.people.length?muted('And '+(job.peopleCount-job.people.length)+' more in Networking.'):null):null;
    const next=job?.company?el('div',{class:'tracker-next'},
      el('button',{type:'button',class:'followup-quiet',onclick:()=>{dialog.close();startFromApplication(ctx,job);}},people?'Find more people at '+job.company:'Find people at '+job.company),
      job.stage==='interview'?el('a',{class:'followup-quiet',href:'#prompter',onclick:()=>dialog.close()},'Practice the interview'):null):null;
    const remove=job?.source==='web'?action('Remove',async()=>{
      if(!confirm('Remove '+jobName(job)+' from Tracker?'))return;
      try{
        await api(PATH+'/'+job.id,{method:'DELETE',body:{},signal:ctx.signal});
        jobs=jobs.filter(item=>item!==job);dialog.close();render();
      }catch(error){problem.textContent='Not removed. '+error.message;}
    },true):null;
    const form=el('form',{class:'followup-panel-body tracker-form',novalidate:true},
      el('div',{class:'tracker-pair'},field('Company',company),field('Role',title)),
      el('div',{class:'tracker-pair'},field('Job link',url),field('Location',place)),
      el('div',{class:'tracker-pair is-three'},field('Stage',stage),field('Deadline',deadline),field('Applied on',applied)),field('Notes',notes),problem,
      el('div',{class:'tracker-actions'},save,remove),people,next);
    const dialog=el('dialog',{class:'followup-panel','aria-label':job?'Application details':'Add application'},
      el('header',{},el('h2',{},job?'Application':'Add application'),
        job?.url?el('a',{class:'followup-quiet',href:job.url,target:'_blank',rel:'noopener noreferrer'},'Open posting ↗'):null,close),form);
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      if(save.disabled)return;
      const link=url.value.trim(),record={...draft,company:company.value.trim(),title:title.value.trim(),stage:stage.value,location:place.value.trim(),deadline:deadline.value,appliedOn:applied.value,notes:notes.value.trim(),
        url:link && !/^[a-z]+:/i.test(link)?'https://'+link:link};
      if(!record.company && !record.title){problem.textContent='Add a company or a role.';company.focus();return;}
      if(record.url && !/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(record.url)){problem.textContent='This job link does not look right. Paste the whole address, or leave it empty.';url.focus();return;}
      save.disabled=true;problem.textContent='';
      const before=job?.company;
      try{
        const saved=await put(record);
        Object.assign(draft,record,saved.application,{updatedAt:new Date().toISOString()});
        dialog.close();
        // Whom the person knows there is worked out again for a new or renamed company.
        if(!job || record.company!==before)await load();else render();
      }catch(error){if(!ctx.signal.aborted)problem.textContent='Not saved. '+error.message;}
      finally{save.disabled=false;}
    });
    dialog.addEventListener('close',()=>dialog.remove());
    ctx.signal.addEventListener('abort',()=>dialog.remove(),{once:true});
    page.append(dialog);dialog.showModal();
    if(!job)company.focus();
  }

  const page=el('div',{class:'network-page contacts-list application-tracker'},link('‹ Home','#home','settings-back'),trackerHeading('applications',add),board.map,
    el('section',{'aria-label':'Applications'},views,mine,board.node));
  mine.append(pills,empty,table.node);
  await load();
  return page;
}
