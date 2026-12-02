import {api,resultKey} from './api.js';
import {el,h,card,input,field,action,link,muted,announce} from './ui.js';
import {leverJob,findJobs,interpretBrief} from './apply-jobs.mjs';

const base='/api/workspace/applications';
const statuses={saved:'Saved to your account',assigned:'Waiting for Chrome approval',preparing:'Filling application',review:'Needs your attention',unconfirmed:'Submission attempted · awaiting receipt',confirmed:'Employer receipt confirmed',already:'Previously marked submitted'};
function browser(action,payload,signal){
  return new Promise((resolve,reject)=>{
    const key=crypto.randomUUID();
    const done=(error,value)=>{clearTimeout(timer);window.removeEventListener('message',listen);signal?.removeEventListener('abort',abort);error?reject(error):resolve(value);};
    const listen=e=>{
      if(e.origin!==location.origin||e.source!==window||e.data?.channel!=='orbit.apply.response.v1'||e.data.key!==key)return;
      const r=e.data.result;
      done(r?.error?Error(r.error):null,r);
    };
    const abort=()=>done(Error('Workspace closed.'));
    const timer=setTimeout(()=>done(Error('Open in desktop Chrome with the Orbit workspace companion enabled. Your selections stay in this account.')),action==='device'?550:6000);
    if(signal?.aborted)return abort();
    signal?.addEventListener('abort',abort,{once:true});window.addEventListener('message',listen);
    window.postMessage({channel:'orbit.apply.request.v1',action,payload,key},location.origin);
  });
}
const companyNames={belvederetrading:'Belvedere Trading',wealthfront:'Wealthfront',palantir:'Palantir',ekimetrics:'Ekimetrics',spotify:'Spotify',mtspartners:'MTS Partners',lifescipartners:'LifeSci Partners',duetti:'Duetti',seaportglobal:'Seaport Global',epwealth:'EP Wealth Advisors',arootah:'Arootah','crosscountry-consulting':'CrossCountry Consulting'};
const named=j=>({...j,company:companyNames[j.company.toLowerCase()]||j.company});
const real={
  list:async signal=>(await api(base,{signal})).jobs,
  search:async(brief,seen,signal)=>{
    const parse=await interpretBrief(brief);
    const fetcher=url=>{
      const board=new URL(url).pathname.split('/').pop();
      return api('/api/workspace/job-boards/'+encodeURIComponent(board),{signal}).then(list=>({ok:true,json:async()=>list}));
    };
    const found=await findJobs(parse,fetcher,new Set(seen.map(j=>leverJob(j.url)?.scope)));
    return {...found,jobs:found.jobs.map(named)};
  },
  posting:async(j,signal)=>{
    const url=new URL(j.url),[,company,id]=url.pathname.split('/');
    const region=url.hostname==='jobs.eu.lever.co'?'eu':'us';
    const data=await api('/api/workspace/lever-posting/'+region+'/'+encodeURIComponent(company)+'/'+encodeURIComponent(id),{signal});
    return named({...j,...data});
  },
  save:async(brief,jobs,signal)=>(await api(base,{method:'POST',body:{brief,jobs},signal})).jobs,
  claim:(device,ids,signal)=>api(base+'/claim',{method:'POST',body:{device,ids},signal}),
  report:(device,reports,signal)=>api(base+'/receipts',{method:'POST',body:{device,reports},signal}),
  browser,
  referral:async(job,ctx)=>{
    const role=job.title || 'the advertised role';
    const goal='Find an employee at '+job.company+' who works on the team hiring for '+role+' so I can ask for a referral.';
    const body={goal,query:job.company+' '+role,requestId:await resultKey('application-referral',job.id,ctx.owner)};
    if(ctx.config.plannerEnabled){
      const plan=await api('/api/workspace/plan',{method:'POST',body:{goal},signal:ctx.signal});
      Object.assign(body,{query:plan.query,qualificationCriteria:plan.qualificationCriteria,planSignature:plan.planSignature});
      if(ctx.config.outreachPreparationEnabled && ctx.profile?.name && plan.qualificationCriteria?.length)body.prepareOutreach=true;
    }
    const {task}=await api('/api/workspace/tasks',{method:'POST',body,signal:ctx.signal});
    if(!ctx.signal.aborted)location.hash='task/'+task.id;
  }
};

export async function career(ctx, ops=real){
  const signal=ctx.signal;
  let lastLaunch=[], jobs=await ops.list(signal), revision=0, device=null, searching=false, syncing=false;
  const brief=input('',{maxlength:1000,required:true,placeholder:'Apply to 3 finance internships in New York'});
  const submit=el('button',{type:'submit',class:'primary'},'Find jobs');
  const results=el('div',{class:'career-results'}), activity=el('div',{class:'career-activity'});
  const summary=el('p',{class:'muted',role:'status','aria-live':'polite'});
  const form=el('form',{class:'career-search'},field('Job link or recruiting goal',brief),submit);
  const desktop=el('p',{class:'muted',role:'status'});
  const view=el('div',{class:'career'},h('Where should Orbit apply?'),
    card(form,summary,results),el('div',{class:'section-heading'},el('h2',{},'Your applications'),link('Profile','#profile')),desktop,activity);
  const eligible=j=>['saved','assigned'].includes(j.state);
  const plain=j=>({url:j.url,title:j.title||'',company:j.company,location:j.location||''});
  const display=j=>j.title || 'Job at '+j.company;
  const detect=async()=>{try {device=(await ops.browser('device',{},signal)).device;}catch{device=null;}};
  const launch=async rows=>{
    if(!device){await detect();if(!device)throw Error('Your jobs are saved. Open this workspace in desktop Chrome with the matching Orbit companion, then continue.');}
    await ops.claim(device,rows.map(j=>j.id),signal);
    await ops.browser('open',{email:ctx.account.email,jobs:rows.map(({id,url})=>({id,url}))},signal);
    lastLaunch=rows.map(j=>j.id);
    summary.textContent='Your selection is ready. Confirm in Chrome to start.';
    jobs=await ops.list(signal);render();
  };
  const launchButton=(label,run)=>{const b=action(label,run);b.dataset.orbitApplyLaunch='';return b;};
  function render(){
    if(signal.aborted)return;
    activity.replaceChildren();
    const batch=jobs.filter(j=>lastLaunch.includes(j.id));
    if(batch.length && batch.every(j=>!['saved','assigned','preparing'].includes(j.state))){
      const received=batch.filter(j=>j.state==='confirmed').length,review=batch.filter(j=>j.state==='review').length;
      const unsure=batch.filter(j=>j.state==='unconfirmed').length,prior=batch.filter(j=>j.state==='already').length;
      summary.textContent=[received&&received+' confirmed by employers',review&&review+' needing your attention',unsure&&unsure+' awaiting receipts',prior&&prior+' previously submitted'].filter(Boolean).join(' · ')+'.';
    }
    if(!jobs.length){activity.append(muted('Your saved jobs and employer receipts will appear here.'));return;}
    for(const job of jobs){
      const details=el('div',{},el('a',{href:job.url,target:'_blank',rel:'noopener'},display(job)),el('small',{},[job.company,job.location].filter(Boolean).join(' · ')));
      const actions=el('div',{class:'actions'});
      if(eligible(job))actions.append(launchButton('Continue in Chrome',()=>launch([job])));
      if(job.state==='confirmed'||job.state==='already'){
        actions.append(action('Find a referral contact',()=>ops.referral(job,ctx),true));
      } else if(job.state==='review')actions.append(launchButton('Finish missing fields',async()=>{
        await ops.browser('focus',{email:ctx.account.email,id:job.id},signal);
        jobs=await ops.list(signal);render();
      }));
      const row=el('article',{class:'row career-row'},details,el('div',{},el('span',{class:'status'},statuses[job.state]||job.state),actions));
      activity.append(row);
    }
  }
  async function search(value,automatic=false){
    const version=++revision;
    searching=true;submit.disabled=true;results.replaceChildren();summary.textContent='Checking employer postings…';
    try{
      const direct=/^https?:/i.test(value);
      let matches;
      if(direct){
        const urls=value.split(/\s+/), parsed=urls.map(leverJob);
        if(urls.length>10 || parsed.some(j=>!j))throw Error('Paste up to 10 Lever job links, or search by role and city.');
        const fresh=[...new Map(parsed.map(j=>[j.scope,j])).values()].filter(j=>!jobs.some(saved=>leverJob(saved.url)?.scope===j.scope));
        matches=await Promise.all(fresh.map(j=>ops.posting(j,signal)));
      }else{
        const response=await ops.search(value,jobs,signal);
        matches=response.jobs;
      }
      if(version!==revision||signal.aborted)return;
      summary.textContent=matches.length?(automatic?'New matches for your previous search':'Choose the jobs Orbit may apply to'):'No new matches. Try a broader role or another city, or paste a Lever link.';
      if(!matches.length)return;
      const options=matches.map(j=>({job:j,check:input('',{type:'checkbox',checked:true})}));
      for(const {job,check} of options){
        results.append(el('div',{class:'match-row'},el('label',{},check,el('span',{},el('strong',{},display(job)),el('small',{},[job.company,job.location].filter(Boolean).join(' · ')))),el('a',{href:job.url,target:'_blank',rel:'noopener'},'View posting')));
      }
      const button=launchButton('Apply to selected',async()=>{
        const picks=options.filter(o=>o.check.checked).map(o=>plain(o.job));
        if(!picks.length)throw Error('Select at least one job.');
        const saved=await ops.save(value,picks,signal);
        jobs=await ops.list(signal);render();
        if(signal.aborted)return;
        results.replaceChildren();summary.textContent='Selection saved to your account.';
        const ready=saved.filter(eligible);
        if(ready.length)await launch(ready);
      });
      results.append(button);
    }catch(error){if(!signal.aborted && version===revision)summary.textContent=error.message;}
    finally{if(version===revision){searching=false;submit.disabled=false;}}
  }
  form.onsubmit=e=>{e.preventDefault();if(!searching&&brief.value.trim())void search(brief.value.trim());};
  render();
  // Prefer the student's last approved search. A pasted vacancy is a one-off.
  const previous=jobs.find(j=>j.brief&&!/^https?:/i.test(j.brief));
  if(previous){brief.value=previous.brief;void search(previous.brief,true);}
  let timer;
  async function sync(){
    if(syncing||signal.aborted||document.hidden)return;
    syncing=true;
    try{
      if(!device)await detect();
      if(signal.aborted)return;
      const tracked=jobs.filter(j=>!['saved','confirmed','already'].includes(j.state));
      if(device && tracked.length){
        const {reports}=await ops.browser('read',{email:ctx.account.email,ids:tracked.map(j=>j.id)},signal);
        if(reports?.length)await ops.report(device,reports,signal);
      }
      const next=await ops.list(signal);
      if(JSON.stringify(next)!==JSON.stringify(jobs)){jobs=next;render();}
      desktop.textContent=device?'':'You can find and save jobs here on any device. Chrome handles employer forms.';
    }catch(error){if(!signal.aborted)desktop.textContent=error.message;}
    finally{syncing=false;if(!signal.aborted){clearTimeout(timer);timer=setTimeout(sync,6000);}}
  }
  document.addEventListener('visibilitychange',sync,{signal});
  window.addEventListener('focus',sync,{signal});signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
  void sync();return view;
}
