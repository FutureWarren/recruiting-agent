import { api } from './api.js';
import { h, el, card, field, area, input, link, action, muted, announce, navigateProvider } from './ui.js';

export async function profileView(ctx) {
  const expectedProfile=structuredClone(ctx.profile);
  const name=input(ctx.profile.name,{required:true, maxlength:160});
  const goal=area(ctx.profile.goal,{required:true,maxlength:1000,rows:3,placeholder:'What roles or teams interest you?'});
  const preferences=area(ctx.profile.preferences,{maxlength:2000,rows:3,placeholder:'Location, industries or how you like to write'});
  const resumeBlock=card(el('h2',{},'Resume'));
  const resumeState=muted('Reading your resume status…');
  const file=input('',{type:'file',accept:'.pdf,.doc,.docx'});
  const types={pdf:'application/pdf',doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'};
  const upload=action('Upload resume',async()=>{
    const selected=file.files[0];
    if(!selected || !selected.size || selected.size>5*1024*1024) throw Error('Choose a PDF or Word document up to 5 MB.');
    const type=types[selected.name.split('.').pop().toLowerCase()];
    if(!type) throw Error('Choose a PDF or Word document.');
    const dataBase64=await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result.split(',')[1]); reader.onerror=()=>reject(Error('The file could not be read.'));
      reader.readAsDataURL(selected);
    });
    if(ctx.signal.aborted) return;
    const { resume }=await api('/api/profile/resume',{method:'PUT',body:{filename:selected.name,contentType:type,dataBase64,attachToOutreach:false,talentPoolConsent:false}});
    resumeState.textContent='On file · '+resume.filename; file.value=''; announce('Resume uploaded.');
  },true);
  resumeBlock.append(resumeState,field('PDF or Word document · up to 5 MB',file),upload);
  api('/api/profile/resume',{signal:ctx.signal}).then(data=>{resumeState.textContent=data.resume ? 'On file · '+data.resume.filename : 'You can add a resume to your account.';}).catch(error=>{resumeState.textContent=error.message;});
  return el('div',{},h('Your recruiting profile','Orbit uses your background and preferences to personalize outreach.'),
    card(field('Your name',name),field('Recruiting goal',goal),field('Preferences',preferences),action('Save profile',async()=>{
      if(!name.reportValidity() || !goal.reportValidity()) return;
      const { profile }=await api('/api/workspace/profile',{method:'PUT',body:{name:name.value.trim(),goal:goal.value.trim(),preferences:preferences.value.trim(),expectedProfile}});
      if(ctx.signal.aborted)return;
      Object.assign(ctx.profile,profile); announce('Profile saved.'); location.hash='home';
    })),resumeBlock);
}

export async function openTracker() {
  await api('/api/tracker/workspace-session',{method:'POST',body:{}});
  location.assign('/tracker');
}

export async function network() {
  const listing=el('div',{class:'list'}), count=muted(''), next=el('div',{}), query=input('',{type:'search',maxlength:160,placeholder:'Name, company or email'});
  let sequence=0;
  const fetchPage=async(cursor='')=>{
    const revision=++sequence;
    const params=new URLSearchParams({limit:'30',q:query.value.trim()});
    if(cursor)params.set('cursor',cursor);
    const reply=await api('/api/tracker/contacts?'+params);
    if(sequence!==revision)return;
    if(!cursor)listing.replaceChildren();
    for(const c of reply.contacts) listing.append(el('article',{class:'row'},el('div',{},el('strong',{},c.name),
      el('small',{},[c.title,c.company,c.email].filter(Boolean).join(' · ')))));
    count.textContent=listing.childElementCount ? listing.childElementCount+' contacts shown' : 'No matching contacts.';
    next.replaceChildren(...(reply.nextCursor ? [action('Load more',()=>fetchPage(reply.nextCursor),true)] : []));
  };
  await fetchPage();
  const form=el('form',{class:'actions'},field('Search your network',query),el('button',{class:'secondary'},'Search'));
  form.addEventListener('submit',event=>{event.preventDefault(); fetchPage().catch(e=>announce(e.message,true));});
  return el('div',{},h('My Network'),form,count,listing,next,
    card(el('h2',{},'Conversations and follow-ups'),muted('Review replies, manage scheduled follow-ups and record recruiting outcomes in your tracker.'),
      action('Open recruiting tracker',openTracker,true)));
}

function extensionMessage(extensionId,type,extra={}) {
  if(!/^[a-p]{32}$/.test(extensionId) || !window.chrome?.runtime?.sendMessage) throw Error('Open Orbit in Chrome and load the extension approved for this workspace.');
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Chrome did not respond. Check the extension and try again.')),5000);
    chrome.runtime.sendMessage(extensionId,{type,...extra},response=>{
      clearTimeout(timer);
      const ok = type === 'orbit-installed-ping' ? response?.installed && response.extensionId === extensionId : type === 'orbit-connect' ? response?.connected : response?.disconnected;
      if(chrome.runtime.lastError || !ok) reject(Error('Chrome could not complete this action. Open the Orbit extension and check its connection.'));
      else resolve(response);
    });
  });
}
export async function settings(ctx) {
  const browser=card(el('h2',{},'Chrome extension'));
  const state=muted('Checking browser connection…');
  const extId=ctx.config.extensionId || '';
  const disconnect=action('Disconnect Chrome',async()=>{
    await api('/api/extension-beta/stop',{method:'POST',body:{}});
    try { await extensionMessage(extId,'orbit-local-stop'); } catch { /* Server has revoked the grant even when Chrome is offline. */ }
    await refresh(); announce('Chrome access revoked.');
  },true);
  disconnect.hidden=true;
  const refresh=async()=>{
    const data=await api('/api/extension-beta/state',{signal:ctx.signal});
    disconnect.hidden=!data.status || data.status==='Stopped';
    state.textContent=data.browserReady ? 'Ready · LinkedIn tab authorized' : [data.status || 'Not connected','LinkedIn tabs authorized: '+(data.authorizedTabs?.linkedin || 0)].join(' · ');
  };
  browser.append(state,muted('Load the Orbit extension supplied by your workspace administrator in Chrome. On an open LinkedIn tab, choose Use this LinkedIn tab in Orbit.'),
    el('div',{class:'actions'},action('Connect extension',async()=>{
      if(!extId)throw Error('An extension ID has not been configured for this workspace.');
      await extensionMessage(extId,'orbit-installed-ping');
      const { code }=await api('/api/extension-beta/offers',{method:'POST',body:{extensionId:extId}});
      await extensionMessage(extId,'orbit-connect',{code});
      await refresh(); announce('Chrome connected. Choose the LinkedIn tab to authorize in the extension.');
    }),action('Refresh connection',refresh,true),disconnect));
  refresh().catch(error=>{state.textContent=error.message;});
  const gmailState=muted('Checking mailbox…');
  const mailbox=input(ctx.account.email,{type:'email',required:true,placeholder:'you@example.com'});
  const readPermission=input('',{type:'checkbox'}), composePermission=input('',{type:'checkbox',checked:true});
  const gmail=card(el('h2',{},'Gmail'),gmailState,field('Mailbox to connect',mailbox),
    el('label',{class:'check'},composePermission,'Create drafts I approve'),el('label',{class:'check'},readPermission,'Read conversation history for replies'),
    action('Connect Gmail',async()=>{
      if(!mailbox.reportValidity())return;
      if(!readPermission.checked && !composePermission.checked)throw Error('Choose a Gmail permission first.');
      await api('/api/tracker/workspace-session',{method:'POST',body:{}});
      const data=await api('/api/tracker/gmail/start',{method:'POST',body:{expectedEmail:mailbox.value.trim(),consent:true,allowRead:readPermission.checked,allowCompose:composePermission.checked,allowScheduledSend:false}});
      navigateProvider(data.url,['accounts.google.com']);
    },true));
  async function refreshGmail(){
    const data=await api('/api/tracker/gmail/status',{signal:ctx.signal});
    gmailState.textContent=[data.status,data.email].filter(Boolean).join(' · ').replaceAll('_',' ');
    if(data.status==='connected') {
      if (data.read_authorized) gmail.append(action('Check for replies',async()=>{
        await api('/api/tracker/gmail/sync',{method:'POST',body:{}});
        announce('Reply check queued. Open My Network to review conversations.');
      },true));
      gmail.append(action('Disconnect Gmail',async button=>{
        await api('/api/tracker/gmail',{method:'DELETE',body:{purgeEvents:false}});
        gmailState.textContent='Mailbox disconnected.'; button.hidden=true;
        if(button.previousElementSibling?.textContent==='Check for replies')button.previousElementSibling.hidden=true;
      },true));
    }
  }
  refreshGmail().catch(e=>{gmailState.textContent=e.message;});
  const migration=card();
  const { mountMigration }=await import('./desktop-migration.js');
  mountMigration(migration,api);
  return el('div',{},h('Settings'),card(el('h2',{},'Orbit account'),muted(ctx.account.email || 'LinkedIn account'),action('Sign out',ctx.signOut,true)),browser,gmail,migration);
}

export async function billing(ctx) {
  const acct=ctx.account;
  const box=card(el('h2',{},acct.plan==='basic'?'Starter':String(acct.plan).replace(/^./,s=>s.toUpperCase())),
    el('p',{class:'balance'},String(acct.credits?.remaining ?? '—'),el('small',{},' remaining credits')),
    muted('Included '+(acct.credits?.included??'—')+' · Used '+(acct.credits?.used??'—')+' · Reserved '+(acct.credits?.reserved??'—')));
  const checkout=async(path,body)=>{
    const receipt=await api('/api/billing/'+path,{method:'POST',body});
    navigateProvider(receipt.url,['checkout.stripe.com','billing.stripe.com']);
  };
  if(ctx.auth.billingEnabled) {
    if(acct.hasBilling) box.append(action('Manage subscription',()=>checkout('portal',{}),true));
    else if(ctx.auth.stripeCheckoutEnabled) {
      const select=el('select',{});
      for(const p of (ctx.auth.plans || []).filter(p=>p.id!=='free'))
        select.append(el('option',{value:p.id},({basic:'Starter',pro:'Pro',power:'Power',jobpass:'Recruiting Season Pass'}[p.id] || p.id)+' · $'+p.priceUsd+' / '+(p.id==='jobpass'?'3 months':'month')+' · '+p.credits+' credits'));
      if(select.options.length) box.append(field('Choose a plan',select),action('Continue to Stripe',()=>checkout('checkout',{plan:select.value})));
    }
  } else box.append(muted('Checkout is unavailable in this environment.'));
  box.append(link('Compare plans','/pricing/'));
  return el('div',{},h('Billing and credits'),box);
}
