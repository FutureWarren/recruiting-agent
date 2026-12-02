import { api } from './api.js';
import { el, field, input, action, muted, link } from './ui.js';

export function postingIntent(value){
  const numbers={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10};
  value=value.trim().replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/gi,w=>String(numbers[w.toLowerCase()]))
    .replace(/([一二两三四五六七八九十])(?=[个份])/g,w=>String(numbers[w]))
    .replace(/\s+(?:and|then)\s+(?:find|draft|prepare|ask|reach out).*(?:referral|email|contact|employee|alumn).*/i,'')
    .replace(/[，,。]?\s*(?:再|然后)(?:帮我)?(?:找|写|联系|准备).*(?:内推|邮件|联系人|校友).*/,'');
  const url=value.match(/https?:\/\/[^\s)）]+/i)?.[0]?.replace(/[.,，。]$/,'');
  if(url){
    let posting=false;
    try {
      const u=new URL(url);
      posting=/^(jobs(?:\.eu)?\.lever\.co|(?:job-boards|boards)(?:\.eu)?\.greenhouse\.io|[\w.-]+\.myworkdayjobs\.com|jobs\.ashbyhq\.com)$/.test(u.hostname)
        || (['linkedin.com','www.linkedin.com'].includes(u.hostname) && u.pathname.startsWith('/jobs/'));
    }catch{}
    if(posting || /^(?:please\s+)?apply\b|^(?:请帮我|帮我|请)?(?:投递|申请)/i.test(value))
      return {url,apply:!/\b(show|find|recommend)\b|推荐/i.test(value)};
  }
  const apply=/^(?:please\s+)?apply\b|^(?:请帮我|帮我|请)?(?:在[\u3400-\u9fff]{2,5})?(?:申请|投递|投)/i.test(value);
  if(!apply && !/^(?:please\s+)?(?:find|recommend|show|search)(?:\s+me)?\b.*\b(?:jobs?|roles?|positions?|internships?|openings?)\b|^(?:帮我|请)?(?:推荐|找).*(?:岗位|实习|工作)/i.test(value))return null;
  let role='',location='';
  const count=value.match(/\b(\d+)\b|(\d+)\s*[个份]/);
  if(/[\u3400-\u9fff]/.test(value)){
    const parts=value.match(/(?:在)?(纽约|旧金山|波士顿|远程|西雅图|洛杉矶|芝加哥|伦敦)/);
    const cities={纽约:'New York',旧金山:'San Francisco',波士顿:'Boston',远程:'Remote',西雅图:'Seattle',洛杉矶:'Los Angeles',芝加哥:'Chicago',伦敦:'London'};
    location=cities[parts?.[1]]||'';
    role=value.replace(parts?.[0]||'\0','').replace(/^(?:请帮我|帮我|请)?(?:推荐|找|申请|投递|投)(?:给我)?/,'').replace(/\d+\s*[份个]?|岗位|工作|的/g,'').trim();
    for(const [cn,en] of [['软件工程','Software Engineering'],['数据分析','Data Analyst'],['金融','Finance'],['产品经理','Product Manager'],['实习',' Intern']])role=role.replaceAll(cn,en);
  }else{
    const parts=value.replace(/^(?:please\s+)?(?:apply(?:\s+(?:for|to))?|find|show|recommend|search(?:\s+for)?)(?:\s+me)?\s*/i,'')
      .replace(/^(?:up to\s+)?(?:\d+|a|an|some)\s+/i,'').replace(/[.!?]+$/,'').split(/\s+(?:in|near)\s+/i);
    role=parts.shift().replace(/\b(?:job openings?|jobs?|roles?|positions?|openings?)\b/gi,'').replace(/\binternships?\b/gi,'intern').trim();
    location=parts.join(' in ').trim();
  }
  return {apply,role:role.trim(),location,limit:count?Number(count[1]||count[2]):3};
}

export function jobComposer() {
  const role=input('',{maxlength:120}),place=input('',{maxlength:100}),limit=input('3',{type:'number',min:1,max:10});
  const fields=el('div',{class:'job-filters'},field('Role or title keywords',role),field('Location',place),field('Number of roles',limit));
  const hint=muted('');
  const panel=el('div',{hidden:true},fields,hint);
  let last,requestId,signature;
  return {panel,update(intent,value){
    panel.hidden=!intent;
    if(!intent)return;
    fields.hidden=Boolean(intent.url);
    if(value!==last && !intent.url){role.value=intent.role;place.value=intent.location;limit.value=String(intent.limit);}
    last=value;
    hint.textContent=intent.url?'Orbit checks this posting on the employer’s Lever board.':
      'Orbit checks published employer boards for these title and location terms.';
    if(intent.apply)hint.textContent+=' Orbit fills your contact details and adds your saved résumé when supported. You review each form and complete any employer verification.';
  },async start(goal,intent,ctx){
    let selection;
    if(intent.url){
      let u;
      try{u=new URL(intent.url);}catch{}
      if(!u || !['https://jobs.lever.co','https://jobs.eu.lever.co'].includes(u.origin))throw Error('Paste a specific Lever posting. Other employers can be found with a title and location.');
      selection={url:intent.url};
    }else{
      if(!role.value.trim()){role.focus();throw Error('Enter a job title or role to search for.');}
      if(!limit.value || !limit.reportValidity())throw Error('Choose between 1 and 10 roles.');
      selection={filters:{role:role.value.trim(),location:place.value.trim(),limit:Number(limit.value)}};
    }
    const body={goal,...selection,prepareApplications:intent.apply && ctx.config.capabilities?.auto_fill?.status==='Integrated'};
    const next=JSON.stringify(body),key='orbit.web.job-request.'+ctx.owner;
    if(signature!==next){
      let saved;try{saved=JSON.parse(sessionStorage.getItem(key));}catch{}
      requestId=saved?.signature===next?saved.requestId:crypto.randomUUID();
      signature=next;sessionStorage.setItem(key,JSON.stringify({signature,requestId}));
    }
    const {task,applicationId}=await api('/api/workspace/operations/jobs.search',{method:'POST',body:{...body,requestId},signal:ctx.signal});
    sessionStorage.removeItem(key);signature=null;
    location.hash='task/'+(applicationId||task.id);
  }};
}

const recentSuggestions=new WeakMap();
export function suggestedPostings(ctx) {
  const section=el('section',{class:'native-recent',hidden:true,'aria-label':'Matching openings'});
  const raw=ctx.profile?.goal?.trim()||'', pref=ctx.profile?.preferences?.trim()||'';
  // Recommend only from an explicit, simple target. Richer preferences belong in
  // the editable composer so silently dropping a condition never widens a search.
  const target=raw.match(/^(?:(?:find|apply (?:to|for)|looking for|seeking|i am looking for)\s+)?(?:an?\s+)?(finance|investment banking|equity research|software engineering|software engineer|data analyst|data science|product management|private equity|marketing|design)(?:\s+(internships?|interns?|jobs?|roles?|positions?))?(?:\s+in\s+([a-z .-]{2,44}))?[.!]?$/i);
  const place=/^(?:in\s+)?(new york(?: city)?|nyc|boston|san francisco|seattle|los angeles|chicago|london|remote)[.!]?$/i;
  const location=target?.[3]?.trim().replace(/\.$/,'')||pref.match(place)?.[1]||'';
  if(!target || (pref && !place.test(pref)) || (location && !place.test(location)) ||
    (pref && target[3] && pref.match(place)[1].toLowerCase()!==location.toLowerCase()))return section;
  const role=target[1]+(/^intern/i.test(target[2]||'')?' intern':'');
  const signature=JSON.stringify([role,location]);
  const filters={role,location,limit:2},goal='Find '+role+' roles'+(location?' in '+location:'');
  const render=jobs=>{
    if(ctx.signal.aborted || !jobs.length)return;
    section.hidden=false;
    section.replaceChildren(el('header',{},el('h2',{},'Openings for your goal')),
      muted([role,location].filter(Boolean).join(' · ')));
    for(const job of jobs){
      const row=el('article',{class:'card job-card'},el('h3',{},job.title),muted([job.company,job.location].filter(Boolean).join(' · ')),
        el('a',{href:job.url,target:'_blank',rel:'noopener noreferrer'},'View employer posting ↗'));
      if(ctx.config.capabilities?.auto_fill?.status==='Integrated'){
        const requestId=crypto.randomUUID();
        row.append(action('Prepare this application',async()=>{
          const result=await op('jobs.search',{goal:'Apply to '+job.title+' at '+job.company,url:job.url,requestId,prepareApplications:true});
          if(!ctx.signal.aborted)window.location.hash='task/'+(result.applicationId||result.task.id);
        }));
      }
      section.append(row);
    }
  };
  const cached=recentSuggestions.get(ctx.profile);
  if(cached?.signature===signature && Date.now()-cached.time<600_000){render(cached.jobs);return section;}
  api('/api/workspace/operations/jobs.search',{method:'POST',body:{requestId:crypto.randomUUID(),goal,filters,previewOnly:true},signal:ctx.signal})
    .then(({jobs})=>{
      if(ctx.signal.aborted || !Array.isArray(jobs))return;
      recentSuggestions.set(ctx.profile,{signature,time:Date.now(),jobs});render(jobs);
    }).catch(()=>{});
  return section;
}

const op=(operation,body)=>api('/api/workspace/operations/'+operation,{method:'POST',body});
function employerLink(job){
  return el('a',{href:job.url+'/apply',target:'_blank',rel:'noopener noreferrer',class:'btn btn-secondary'},'Open employer form ↗');
}
function referralProgress(task){
  if(task.approvedDraftCount>task.confirmedDraftCount)return 'Email approved · Gmail confirmation pending';
  if(task.confirmedDraftCount>0)return 'Gmail draft saved';
  const descriptions={awaiting_approval:'Ready for your email review',requested:'Waiting for a verified contact',
    preparing:'Finding an address and writing your email',uncertain:'Email discovery needs confirmation',
    failed:'Email preparation stopped',no_match:'No eligible contact found'};
  return descriptions[task.referralPreparationStatus] || ({queued:'Contact search queued',running:'Searching LinkedIn',
    paused_browser:'Connect your LinkedIn tab',paused_attention:'Contact search needs attention',
    paused_user:'Contact search paused',failed:'Contact search failed',stopped:'Contact search stopped',
    completed:'Contact search complete'})[task.referralStatus] || 'Referral task started';
}

export function jobTask(ctx,task,refresh){
  const next=async result=>{
    if(ctx.signal.aborted)return;
    if(location.hash==='#task/'+result.task.id)await refresh();
    else location.hash='task/'+result.task.id;
  };
  const header=(title)=>el('div',{class:'native-run-main'},link('← Task history','#history','task-history-link'),
    el('section',{class:'task-progress'},el('orbit-native-orb',{size:94,state:task.stage==='submitted'?'success':'idle','aria-hidden':'true'}),
      el('h1',{},title),el('p',{},task.goal)));
  if(task.kind==='web_job_search'){
    const jobs=task.jobs||[];
    const section=el('section',{class:'native-people','aria-label':'Matching postings'},el('h2',{},jobs.length+' matching '+(jobs.length===1?'posting':'postings')));
    if(task.boards?.length)section.append(muted('Employer boards · '+task.boards.join(', ')));
    if(task.unavailable?.length)section.append(muted('Could not check · '+task.unavailable.join(', ')));
    if(task.limited)section.append(muted('Large boards are limited to their first 100 published postings.'));
    if(!jobs.length)section.append(muted('No posting matched these terms on the boards checked.'),link('Change your search →','#home'));
    for(const job of jobs){
      const app=task.applications?.find(a=>a.url===job.url);
      const row=el('article',{class:'card job-card'},el('h3',{},job.title),muted([job.company,job.location].filter(Boolean).join(' · ')),
        el('a',{href:job.url,target:'_blank',rel:'noopener noreferrer'},'View original posting ↗'));
      if(app)row.append(link(app.stage==='submitted'?'View application receipt →':'Continue application →','#task/'+app.id,'btn btn-primary'));
      else if(ctx.config.capabilities?.auto_fill?.status==='Integrated')row.append(action('Prepare application',async()=>next(await op('application.fill',{searchId:task.id,url:job.url}))));
      section.append(row);
    }
    return el('div',{class:'job-work'},header('Job search results'),section);
  }
  const job=task.job,busy=['queued','running'].includes(task.status),stage=task.stage;
  const panel=el('section',{class:'card job-card'},el('h2',{},job.title),muted([job.company,job.location].filter(Boolean).join(' · ')));
  const submitted=stage==='submitted' && task.receipt?.source==='Lever confirmation page' && task.receipt?.url===job.url;
  const check=()=>op('application.fill',{searchId:task.searchId,url:job.url}).then(next);
  if(submitted){
    panel.append(muted(task.receipt.source+' · '+new Date(task.receipt.confirmedAt).toLocaleString()),el('h3',{},'Ask for a referral'));
    panel.append(
      task.referralId ? el('p',{class:'referral-state',role:'status'},referralProgress(task)) : muted(ctx.config.outreachPreparationEnabled?'Orbit can find a current employee and prepare a referral email for review. A newly discovered address costs 3 credits. Saving the Gmail draft costs 5.':'Orbit can look for a current employee at '+job.company+' using your authorized LinkedIn tab.'),
      task.referralId?link('Open referral task →','#task/'+task.referralId):action('Find a referral contact',async()=>next(await api('/api/workspace/tasks',{method:'POST',body:{sourceApplicationId:task.id}}))));
  }else if(stage==='submitted')panel.append(muted('A matching employer receipt is unavailable.'));
  else if(busy)panel.append(muted(['manual_submit','approved','attempted'].includes(stage)?'Checking the employer confirmation…':'Preparing the employer form…'));
  else if(stage==='manual_submit'){
    if(task.summary)panel.append(muted(task.summary));
    panel.append(el('p',{},'Return to the same employer tab you selected in Orbit. Check your details, finish the required questions and verification, then submit on the employer’s site.'),
      muted('Keep the confirmation page open. Orbit will read it to connect the receipt to this role.'),
      action('I submitted on the employer site · check receipt',check,true));
    if(task.reason)panel.append(muted(task.reason));
  }
  else if(stage==='attempted')panel.append(muted(task.reason||'Orbit is waiting for the employer’s confirmation.'),action('Check employer receipt',check,true));
  else if(stage==='ready')panel.append(muted(task.summary),muted('Review the answers in your authorized employer tab. Approval applies once to this exact form.'),
    action('Approve and submit this application',async()=>next(await op('application.submit',{taskId:task.id,review:task.review}))),action('Recheck edited form',check,true));
  else panel.append(muted(task.reason||'Open this form in desktop Chrome. Choose “Use this application tab” in the Orbit extension, then check the form here.'),
    employerLink(job),link('Chrome connection','#settings/'+task.id+'/chrome'),action('Check authorized form',check));
  if(stage==='needs_input' && !ctx.profile?.name)panel.append(link('Add your profile','#profile/'+task.id));
  panel.append(link('Back to matching postings','#task/'+task.searchId));
  const title=submitted?'Application submitted':stage==='manual_submit'?'Finish your application on the employer’s site':['submitted','attempted'].includes(stage)?'Awaiting employer confirmation':stage==='ready'?'Review your application':'Prepare your application';
  return el('div',{class:'job-work'},header(title),panel);
}
