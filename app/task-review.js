import { creditPrices } from './credit-prices.js';
import { outreachEditor } from './outreach-settings.js';
import { el, field, input, link } from './ui.js';

// The web planner supplies the approved search criteria. Keep the review
// name separate from the signed text, even when the user renames a task.
const labels={current_role:'Role',current_employer:'Company',education:'School / alumni',location:'Location',unsupported:'Other'};
export function taskCriteria(criteria){
  return criteria.map(({field,value})=>el('li',{},el('span',{},labels[field] || 'Other'),value));
}

export function shortName(goal,plan){
  if(plan?.campaignName?.trim())return plan.campaignName.trim();
  const school=plan?.qualificationCriteria?.find(item=>item.field==='education')?.value;
  if(school && /\balumn(i|us|ae|a)\b/i.test(goal)){
    const words=school.split(/\s+/);
    const name=words.length>1 && /university|institute|college/i.test(school)
      ?words.filter(word=>!/^(of|the|and)$/i.test(word)).map(word=>word[0]).join('').toUpperCase():school;
    return name+' Alumni '+(/\bcoffee\s+chats?\b/i.test(goal)?'Coffee Chat':'Outreach');
  }
  // The colon of a pasted address would cut the name off. A profile stands for
  // its person, unless the address only follows the name in brackets.
  const summary=(plan?.query || goal).replace(/(\s*[([（])?(?:https?:\/\/|www\.|linkedin\.com\/)[^\s)\]）,，。；]+[)\]）]?/gi,(address,bracket)=>{
    const person=!bracket && /linkedin\.com\/in\/([\w-]+)/i.exec(address)?.[1] || '';
    return person.split('-').filter(word=>/^[a-z]+$/i.test(word)).map(word=>word[0].toUpperCase()+word.slice(1)).join(' ') || person;
  }).replace(/ {2,}/g,' ').split(/[.?!\n:]/)[0].trim().replace(/^(find|identify|research|look for|search for)\s+/i,'');
  if(!summary)return 'Outreach';
  const words=summary.split(/\s+/).slice(0,7).join(' ').slice(0,60);
  return words[0].toUpperCase()+words.slice(1)+(words.length<summary.length?'…':'');
}

export function reviewHeading(desktop,saved,onChange){
  let name=desktop && typeof saved==='string'?saved:'';
  const title=el('h1',{tabindex:'-1','aria-label':'Review task'});
  const edit=input('',{'aria-label':'Campaign name',maxlength:120,hidden:true,autocomplete:'off'});
  const rename=el('button',{type:'button',class:'review-pencil','aria-label':'Rename campaign',hidden:!desktop,onclick:()=>{
    edit.value=title.textContent;
    title.hidden=rename.hidden=true;edit.hidden=false;edit.focus();edit.select();
  }});
  function finish(save){
    if(edit.hidden)return;
    if(save && edit.value.trim()){name=edit.value.trim();title.textContent=name;onChange();}
    edit.hidden=true;title.hidden=rename.hidden=false;
  }
  edit.addEventListener('blur',()=>finish(true));
  edit.addEventListener('keydown',event=>{
    if(!event.isComposing && (event.key==='Escape' || event.key==='Enter')){
      event.preventDefault();finish(event.key==='Enter');rename.focus();
    }
  });
  return {
    element:el('header',{class:'review-head'},el('div',{class:'review-title'},title,rename,edit),
      el('p',{},'Confirm your goal, mode, and count.')),
    focus(){title.focus({preventScroll:true});},
    render(goal,plan,locked){
      title.textContent=(name || shortName(goal,plan)).slice(0,120);
      rename.disabled=edit.disabled=locked;
    },
    reset(){name='';},
    get edited(){return name;},
    get value(){return title.textContent;}
  };
}

export function taskPreferences({ctx,saved,onChange,canPrepare,canDeliver,onDestination,onProfile}){
  const desktop=ctx.config.desktopOutreachEnabled===true;
  const destination=el('select',{'aria-label':'Draft destination',onchange:()=>onDestination(destination.value)},
    el('option',{value:'gmail'},'Save in Gmail'),el('option',{value:'draft'},'Review one match in Orbit'));
  const where=field('Draft destination',destination);
  const editor=desktop && (canPrepare || canDeliver)?outreachEditor({signal:ctx.signal,saved,onChange}):null;
  const controls=el('fieldset',{class:'review-options-panel'},where,editor?.element,
    el('nav',{},link('Email preferences →',editor?'#profile/outreach':'#profile'),link('Profile résumé →','#profile/resume')));
  controls.addEventListener('click',event=>{if(event.target.closest('a[href^="#profile"]'))onProfile();});
  const note=el('span',{class:'review-template-note'});
  const element=el('details',{class:'review-options'},el('summary',{},el('span',{},'Email preferences for this task'),note),controls);
  const issue=el('div',{class:'task-inline-error',role:'status'});
  return {element,controls,issue,
    get snapshot(){return editor?.snapshot;},
    reviewed(){return editor?.reviewed() || {};},
    ensureLoaded(){editor?.ensureLoaded();},
    refresh(){element.open=true;return editor?.load();},
    reset(){editor?.reset();},
    render(outcome,locked){
      where.hidden=!(canDeliver && canPrepare && (outcome==='draft' || outcome==='gmail'));
      destination.value=outcome==='draft'?'draft':'gmail';
      controls.disabled=locked;
      const email=['send','gmail','draft'].includes(outcome);
      if(editor){
        editor.element.hidden=outcome==='action';
        editor.setDisabled(locked);
        note.textContent=email?editor.summary:'';
        const message=email?editor.issue:'';
        issue.textContent=message;
        if(message && !message.startsWith('Loading'))element.open=true;
      }
      return Boolean(issue.textContent);
    }
  };
}

// Estimate only. The user's chosen target and the worker's stopping rules stay intact.
export function emailBudget(ctx){
  const element=el('p',{class:'goal-budget',role:'status',hidden:true});
  let mode,count;
  function refresh(){
    element.hidden=!['draft','send'].includes(mode) || !Number.isSafeInteger(count) || count<1;
    if(element.hidden){element.textContent='';return;}
    const remaining=ctx.account?.credits?.remaining;
    const known=navigator.onLine && !ctx.balanceUnavailable?.() && Number.isFinite(remaining);
    const each=creditPrices(ctx)?.person;
    if(each){
      const total=each*count,short=known && remaining<total;
      element.classList.toggle('goal-cost-warning',short);
      element.textContent='Up to '+total.toLocaleString()+' credits for '+count+(count===1?' person':' people')+'.'+(short?' You have '+remaining.toLocaleString()+
        (remaining<each?', not enough for one person.':', enough for '+Math.floor(remaining/each)+'.'):'');
      return;
    }
    const minimum=5*count,withLookups=8*count;
    const unit=mode==='send'?'send':'draft';
    const cost=count+' confirmed '+unit+(count===1?' costs':'s cost')+' at least '+minimum.toLocaleString()+
      ' credits, or '+withLookups.toLocaleString()+' if every address is new. Extra lookups cost more.';
    element.classList.toggle('goal-cost-warning',known && remaining<withLookups);
    element.textContent=cost;
    if(known && remaining<withLookups){
      const cached=Math.max(0,Math.floor(remaining/5)),fresh=Math.max(0,Math.floor(remaining/8));
      const balance=remaining.toLocaleString()+' credits available. ';
      element.append(' '+balance+(!fresh?'That isn’t enough to write to one new person.':remaining<minimum?
        'That covers at most '+cached+' with saved addresses or '+fresh+' with new addresses.':
        'You may need more for new addresses.'));
    }
  }
  for(const event of ['orbit:balance-updated','offline','online'])window.addEventListener(event,refresh,{signal:ctx.signal});
  return {element,render(nextMode,nextCount){mode=nextMode;count=nextCount;refresh();}};
}

// Research and Gmail share the same reviewed target. In Action mode the goal
// names its own, and the one-match Orbit preview remains a separate product.
export function reviewCount(ctx,draft,onChange,stated=()=>null){
  const {config,signal}=ctx,desktop=config.desktopOutreachEnabled===true;
  const initial=desktop?'10':config.outreachDraftsEnabled?'':'1';
  const target=input(String(draft?.targetCount ?? draft?.pending?.emailDelivery?.targetCount ?? initial),
    {type:'number',min:1,step:1,required:true,autocomplete:'off','aria-label':desktop?'Custom number of people':'Maximum recipients'});
  const preset=el('select',{class:'review-count-select','aria-label':'How many people',autocomplete:'off'});
  const range=el('small',{});
  const custom=el('span',{class:'review-count-custom'},target,range);
  const row=el('div',{class:'review-count-row'},el('span',{class:'review-count-label'},'How many people'),preset,custom);
  const result=el('p',{class:'review-result'});
  const quantity=el('span',{'aria-live':'polite'});
  const balance=el('span',{'aria-live':'polite'});
  const notice=el('span',{class:'goal-cost'});
  const budget=emailBudget(ctx);
  const limits=el('div',{class:'task-limits',role:'group','aria-label':'Task limits'},quantity,balance,notice);
  const element=el('div',{class:'research-summary'},result,row,limits,budget.element);
  let offered='',customCount=draft?.customCount===true,editing=false,fixed=false;
  let explicit=draft?.explicitCount ?? Boolean(draft?.pending || draft?.targetCount);
  function showBalance(){
    const {remaining,reserved}=ctx.account?.credits ?? {};
    if(!navigator.onLine || ctx.balanceUnavailable?.() || !Number.isFinite(remaining)){
      balance.replaceChildren(link('Check credit balance','#billing'));
      return;
    }
    balance.replaceChildren(el('strong',{},remaining.toLocaleString()),' credits available',
      Number.isFinite(reserved) && reserved>0?' · '+reserved.toLocaleString()+' reserved':'');
  }
  for(const event of ['orbit:balance-updated','offline','online'])window.addEventListener(event,showBalance,{signal});
  showBalance();
  preset.addEventListener('change',()=>{
    explicit=true;
    customCount=preset.value==='custom';
    if(!customCount)target.value=preset.value;
    editing=false;
    onChange(true);
    if(customCount){target.focus();target.select();}
  });
  target.addEventListener('input',()=>{explicit=true;editing=desktop;onChange(!editing);});
  target.addEventListener('blur',()=>{
    if(!editing)return;
    editing=false;
    onChange(true);
  });
  target.addEventListener('keydown',event=>{
    if(event.key==='Enter' && !event.isComposing){event.preventDefault();target.blur();}
  });
  const count=()=>fixed?1:target.valueAsNumber;
  const valid=()=>fixed || (Number.isInteger(count()) && count()>=1 && count()<=Number(target.max));
  return {
    element,
    get value(){return count();},
    get ready(){return valid() && !editing;},
    get explicit(){return explicit;},
    get stated(){return stated()!==null;},
    suggest(n){if(!explicit && stated()===null){target.value=String(n);customCount=![10,25,50].includes(n);}},
    snapshot(){return {targetCount:target.value,customCount,explicitCount:explicit};},
    // A number in the goal is the number. Ten is only for a goal that names none.
    reset(){target.value=String(stated() ?? initial);customCount=false;editing=false;explicit=false;},
    render(outcome,locked){
      const other=outcome==='action',send=outcome==='send',gmail=outcome==='gmail',prepare=outcome==='draft';
      element.hidden=other;
      fixed=prepare || (outcome==='people' && !(desktop && config.plannerEnabled));
      const maximum=fixed?1:desktop?200:send?20:25;
      const values=fixed?['1']:desktop?['10','25','50']:['10',String(maximum)];
      const own=stated();
      if(!fixed && own!==null && own<=maximum && !values.includes(String(own)))values.push(String(own));
      values.sort((a,b)=>a-b);
      if(target.max!==String(maximum) || offered!==values.join()){
        target.max=maximum;offered=values.join();
        range.textContent='1–'+maximum+' people';
        preset.replaceChildren(...values.map(value=>el('option',{value},value+(value==='1'?' person':' people'))));
        if(!fixed)preset.append(el('option',{value:'custom'},'Custom number'));
      }
      // Never silently shrink a previous limit when switching modes.
      if(!fixed && !other && !values.includes(target.value))customCount=true;
      preset.disabled=other || locked || fixed;
      preset.value=fixed?'1':customCount?'custom':target.value;
      custom.hidden=fixed || !customCount;
      target.disabled=other || locked || custom.hidden;
      target.setAttribute('aria-invalid',String(!valid() && target.value!==''));
      const n=count();
      result.replaceChildren(el('span',{},'Result:'),' ',send?'Emails sent':gmail?'Gmail drafts':prepare?'Draft for review':'Research results');
      const unit=send?'email':gmail?'draft':'verified match';
      if(valid())quantity.replaceChildren('Up to ',el('strong',{},n),' '+unit+(n===1?'':send || gmail?'s':'es'));
      else quantity.textContent='Choose 1 to '+maximum+' recipients.';
      const each=creditPrices(ctx)?.person;
      notice.textContent=each && (send || gmail || prepare)?each+' credits per finished person: 3 when Orbit finds the address, '+(each-3)+' when the email is '+(send?'sent':'in Gmail')+'.':send || gmail?'Each new email address costs 3 credits, even if skipped. '+(send?'5 per confirmed send. Intermediate drafts are free.':'5 per confirmed Gmail draft.'):
        prepare?'3 credits per new email address · 5 per confirmed Gmail draft':
        fixed?'Web checks up to 10 profiles for one match.':'Research only. Actual results depend on available profiles and verifiable matches.';
      budget.render(gmail?'draft':send?'send':null,valid()?n:null);
    }
  };
}
