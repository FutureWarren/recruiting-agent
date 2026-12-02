import {career} from '../career.js';
import {findJobs,interpretBrief} from '../apply-jobs.mjs';
import {el,h,card,muted,action,link} from '../ui.js';

const employers=[['mtspartners','MTS Partners','Investment Banking · Finance Intern'],['duetti','Duetti','Finance Intern'],['seaportglobal','Seaport Global','Finance Analyst Intern']];
const examples=employers.map(([board,company,title],i)=>({company,title,location:'New York',url:'https://jobs.lever.co/'+board+'/10000000-0000-4000-8000-00000000000'+i+'/apply'}));
const savedKey='orbit.career.demo.jobs.v1';
let jobs=JSON.parse(sessionStorage.getItem(savedKey)||'[]'),controller;
const main=document.querySelector('main');
function save(){sessionStorage.setItem(savedKey,JSON.stringify(jobs));}
const ops={
  list:async()=>structuredClone(jobs),
  search:async(brief,seen)=>{
    const parsed=await interpretBrief(brief);
    const res=await findJobs(parsed,async url=>({ok:true,json:async()=>examples.filter(j=>!seen.some(s=>s.url===j.url) && url.includes('/'+j.url.split('/')[3]+'?')).map(j=>({applyUrl:j.url,text:j.title,categories:{location:j.location,commitment:'Internship',team:'Finance'}}))}));
    return {...res,jobs:res.jobs.map(j=>({...j,company:examples.find(e=>e.url===j.url).company}))};
  },
  posting:async job=>{const sample=examples.find(j=>j.url===job.url);if(!sample)throw Error('Use the example search in this demo. The signed-in desk verifies real Lever links.');return {...job,...sample};},
  save:async(brief,picks)=>{const rows=picks.map(p=>jobs.find(j=>j.url===p.url)||{...p,id:crypto.randomUUID(),brief,state:'saved'});jobs=[...rows,...jobs.filter(j=>!rows.some(r=>r.id===j.id))];save();return rows;},
  claim:async(_device,ids)=>{for(const j of jobs)if(ids.includes(j.id))j.state='assigned';save();},
  browser:async(action,payload)=>{
    if(action==='device')return {device:'demo'};
    if(action==='open'){
      for(const {id} of payload.jobs){const j=jobs.find(j=>j.id===id);if(j){j.state='preparing';j.finishAt=Date.now()+1100;}}
      save();setTimeout(()=>window.dispatchEvent(new Event('focus')),1300);return {opened:true};
    }
    if(action==='focus'){
      const job=jobs.find(j=>j.id===payload.id && j.state==='review');
      if(!job)return {};
      const dialog=el('dialog',{},el('h2',{},'One answer is missing'),muted('Simulated employer form · '+job.company));
      const month=el('select',{},el('option',{value:''},'Choose a month'),el('option',{},'May'),el('option',{},'June'),el('option',{},'July'));
      dialog.append(el('label',{},'When could you start? ',month),action('Complete demo application',()=>{
        if(!month.value){month.focus();return;}
        job.state='confirmed';save();dialog.close();
      }),action('Back',()=>dialog.close(),true));
      document.body.append(dialog);dialog.showModal();await new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}));dialog.remove();return {opened:true};
    }
    if(action==='read')return {reports:jobs.filter(j=>j.finishAt && j.finishAt<=Date.now()).map(j=>({id:j.id,state:j.url.includes('/duetti/')?'review':'confirmed'}))};
  },
  report:async(_device,reports)=>{for(const r of reports){const j=jobs.find(j=>j.id===r.id);if(j){j.state=r.state;delete j.finishAt;}}save();},
  referral:async job=>{location.hash='referral/'+job.id;}
};
function draft(job){
  const person='Taylor Morgan', school='NYU';
  main.replaceChildren(h('Referral request',job.company+' · '+job.title),card(el('h2',{},person),muted('Illustrative contact · '+school+' alum · Analyst at '+job.company),
    el('h3',{},'Draft for review'),el('p',{},'Hi Taylor,'),el('p',{},'I’m an NYU student who just applied for the '+job.title+' role at '+job.company+'. I saw you also went to NYU. Would you be open to sharing what the team looks for in an intern? I’d be happy to send my résumé.'),el('p',{},'Thank you, Jordan'),link('Back to applications','#career')));
}
async function route(){
  controller?.abort();controller=new AbortController();const signal=controller.signal;
  const [route,id]=location.hash.slice(1).split('/');
  if(route==='profile'){main.replaceChildren(h('Jordan’s demo profile'),card(el('h2',{},'NYU · Economics'),muted('Looking for finance internships in New York.'),link('Open recruiting desk','#career')));return;}
  if(route==='referral' && jobs.some(j=>j.id===id&&j.state==='confirmed')){draft(jobs.find(j=>j.id===id));return;}
  const view=await career({owner:'demo',account:{email:'jordan@example.test'},signal},ops);
  if(signal.aborted)return;
  main.replaceChildren(view);
  const field=view.querySelector('form input');
  if(!field.value){field.value='Apply to 3 finance internships in New York';}
}
main.addEventListener('click',e=>{const a=e.target.closest('a');if(!a||!a.href.startsWith('https://jobs.lever.co/'))return;e.preventDefault();const j=examples.find(x=>x.url===a.href || x.url.replace('/apply','')===a.href);document.getElementById('notice').textContent=j?j.company+' · '+j.title+' · '+j.location+' (demo posting)':'This is a demo posting.';});
document.getElementById('reset').onclick=()=>{jobs=[];save();document.getElementById('notice').textContent='';if(location.hash==='#career')void route();else location.hash='career';};
window.addEventListener('hashchange',route);void route();
