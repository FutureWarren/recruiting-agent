import { api } from './api.js';
import { el } from './ui.js';

// The desktop shows each email while Orbit writes it. On the web Orbit writes
// it on Gmail's own page, in Orbit's Chrome window. This card shows the stages
// the service reports and the email it wrote, never text not written yet.
const stages={lookup:'Finding the email address',writing:'Writing the email',
  gmail:'Writing it in Gmail, in Orbit’s own window',saved:'Draft saved in Gmail. Nothing sent.'};
const sendStages={...stages,gmail:'Sending the email',saved:'Gmail confirmed this email was sent.'};
const staleAfter=4*60*1000;
const cards=new Map();

export function writingNow(task){
  const now=task.emailWriting,mode=task.goalContract?.emailDelivery?.mode;
  if(task.status!=='running' || !['draft','send'].includes(mode) || !Object.hasOwn(stages,now?.stage))return null;
  const person=(Array.isArray(task.people)?task.people:[]).find(p=>p.profileUrl && p.profileUrl===now.profileUrl);
  if(!person)return null;
  // A worker that stopped mid-email leaves its last stage behind. Both times
  // come from the service, so this device's clock does not matter.
  if(now.stage!=='saved' && Date.parse(task.updatedAt)-Date.parse(now.at)>staleAfter)return null;
  return {person,stage:now.stage,mode};
}

function createCard(path,signal){
  const name=el('h3',{}),badge=el('span',{class:'writing-badge'}),status=el('p',{class:'writing-stage',role:'status'});
  const to=el('span',{}),subject=el('span',{}),body=el('div',{class:'writing-body',tabindex:'0',role:'region','aria-label':'Email body'});
  const icon=el('span',{class:'writing-icon','aria-hidden':'true'});
  const node=el('section',{class:'draft-writing','aria-label':'Email in progress'},
    el('header',{},icon,el('div',{},el('small',{},'Gmail draft'),name),badge),status,
    el('div',{class:'writing-field'},el('b',{},'To'),to),el('div',{class:'writing-field writing-subject'},el('b',{},'Subject'),subject),body);
  let shown='',text='',loading=false;
  const pending=(target,words)=>{target.textContent=words;target.className='writing-pending';};
  function blank(stage){
    text='';
    pending(to,stage==='lookup'?'Looking for a work address…':'Address found');
    pending(subject,'Appears when the email is written');
    body.replaceChildren(...[92,100,84,96,58].map(width=>el('i',{class:'writing-line',style:'width:'+width+'%'})));
  }
  async function load(person,mode){
    if(loading || text)return;
    loading=true;
    const wanted=person.profileUrl;
    try{
      const {drafts}=await api(path+'/outreach',{signal});
      const draft=drafts.find(row=>row.profileUrl===wanted);
      if(!draft || shown!==wanted)return;
      text=draft.body;
      to.className='writing-to';to.textContent=draft.recipient;
      subject.className='';subject.textContent=draft.subject;
      body.replaceChildren(...text.split(/\n{2,}/).map((part,index)=>el('p',{style:'--n:'+Math.min(index,8)},part)));
      node.classList.add('is-arriving');
      setTimeout(()=>node.classList.remove('is-arriving'),1600);
    }catch{/* The next status read tries again. The email itself is unaffected. */}
    finally{loading=false;}
  }
  return {node,update({person,stage,mode}){
    if(shown!==person.profileUrl){shown=person.profileUrl;node.classList.remove('is-arriving');blank(stage);}
    else if(!text)blank(stage);
    name.textContent=person.name || 'Recipient';
    node.querySelector('small').textContent=mode==='send'?'Gmail email':'Gmail draft';
    node.dataset.stage=stage;
    const words=(mode==='send'?sendStages:stages)[stage];
    if(status.textContent!==words)status.textContent=words;
    badge.textContent=stage==='saved'?(mode==='send'?'Sent':'Saved'):'Live';
    if(stage==='gmail' || stage==='saved')void load(person,mode);
  }};
}

/** The card for the email Orbit is on now, or null. One node per task survives
 * the panel's redraws, so the text and its scroll place do not start over. */
export function draftWriting(task,path,signal){
  const now=writingNow(task);
  if(!now){cards.delete(path);return null;}
  let card=cards.get(path);
  if(!card || card.signal!==signal){card={...createCard(path,signal),signal};cards.set(path,card);}
  card.update(now);
  return card.node;
}
