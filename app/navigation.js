import { el, link } from './ui.js';
import { statusText, productName } from './task-status.js';
import { actionEnabled } from './action-mode.js';
import { brand } from './welcome.js';

const paths = {
  outreach:'M3 5h18v14H3z M3 6l9 7 9-7',
  apply:'M4 7h16v13H4z M9 7V4h6v3 M4 12q8 4 16 0 M12 13v3',
  history:'M3 11a9 9 0 1 1 2 7 M3 5v6h6 M12 7v5l3 2',
  network:'M15 20v-2a6 5 0 0 0-12 0v2 M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M17 4a3 3 0 0 1 0 6 M17 13q4 1 4 5v2',
  copilot:'M4 10v4 M8 6v12 M12 3v18 M16 7v10 M20 10v4',
  tools:'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M17 14v6 M14 17h6',
  chrome:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M12 8h8 M9 15L4 6 M16 13l-5 8',
  credits:'M3 5h18v14H3z M3 10h18 M7 15h3',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
  profile:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21v-2a8 6 0 0 1 16 0v2',
  settings:'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0'
};

function glyph(name) {
  const ns='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(ns,'svg'), path=document.createElementNS(ns,'path');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  path.setAttribute('d',paths[name]);
  svg.append(path);
  return svg;
}

const item=(label,href,icon,extra={})=>el('a',{href,...extra},glyph(icon),label);
const destinations=[
  ['Outreach','#outreach','outreach','cold email people search'],
  ['Auto Apply','#auto-apply','apply','application job'],
  ['Task history','#history','history','activity running paused results'],
  ['Contacts','#network','network','my network tracker follow-ups'],
  ['Script Copilot','#prompter','copilot','interview'],
  ['Recruiting tools','#tools','tools','resume evaluation face match prompter'],
  ['Application profile','#profile/application','profile','education'],
  ['Upload résumé','#profile/resume','profile','resume'],
  ['Connect Chrome','#settings/outreach/chrome','chrome','extension'],
  ['Settings','#settings','settings','preferences gmail sign out'],
  ['Billing and credits','#billing','credits','plan subscription'],
  ['Choose a goal','#onboarding','outreach','getting started onboarding']
];

function commandMenu(config) {
  let recent=[];
  const pages=destinations.slice();
  if(actionEnabled(config))pages.splice(2,0,['Action Mode','#outreach/action','outreach','agent gmail draft goal']);
  const input=el('input',{type:'search',placeholder:'Find a page, action or recent task…','aria-label':'Find a page or action',autocomplete:'off'});
  const list=el('nav',{'aria-label':'Matching destinations'});
  const dialog=el('dialog',{class:'quick-switch','aria-label':'Go to'},el('div',{},glyph('search'),input,
    el('button',{type:'button',onclick:()=>dialog.close(),'aria-label':'Esc · Close navigation'},'Esc')),list);
  const render=()=>{
    const q=input.value.toLowerCase().trim();
    const rows=pages.filter(([label,,,keywords])=>(label+' '+keywords).toLowerCase().includes(q));
    list.replaceChildren(...rows.map(([label,href,icon])=>item(label,href,icon)));
    const matches=recent.filter(task=>[task.goal,task.job?.company,productName(task),statusText(task)]
      .some(value=>value?.toLowerCase().includes(q))).slice(0,5);
    if(matches.length)list.append(el('span',{class:'quick-group'},'Recent tasks'),...matches.map(task=>
      el('a',{href:'#task/'+encodeURIComponent(task.id)},glyph('history'),el('span',{},task.goal || productName(task)),el('small',{},statusText(task)))));
    if(!list.childElementCount)list.append(el('p',{role:'status'},'No matches. Try “contacts” or “settings”.'));
    list.scrollTop=0;
  };
  input.addEventListener('input',render);
  list.addEventListener('click',event=>{if(event.target.closest('a'))dialog.close();});
  dialog.addEventListener('keydown',event=>{
    const links=[...list.querySelectorAll('a')], i=links.indexOf(document.activeElement);
    if(event.key==='Enter' && i<0 && event.target===input)links[0]?.click();
    if(!['ArrowUp','ArrowDown'].includes(event.key))return;
    event.preventDefault();
    const next=event.key==='ArrowUp'?(i===-1?links.length-1:i-1):i+1;
    (links[next] || input).focus();
  });
  // Use the shell's existing task snapshot. Freeze visible results during keyboard selection.
  dialog.setTasks=tasks=>{recent=tasks;};
  dialog.addEventListener('close',()=>{list.replaceChildren();input.value='';});
  dialog.openSearch=()=>{input.value='';render();dialog.showModal();input.focus();};
  return dialog;
}

export const initialsFor=name=>name.trim().split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase();
export const accountLabel=identity=>'Account '+initialsFor(identity)+' '+identity;
export function navigation(state,toggleInterviewDrawer) {
  const products=el('nav',{'aria-label':'Workspace tools',class:'product-nav'},
    item('Outreach','#outreach','outreach',{'data-product':'outreach'}),
    item('Auto Apply','#auto-apply','apply',{'data-product':'auto-apply'}));
  const search=commandMenu(state.config);
  const shortcut=/Mac/.test(navigator.platform)?'⌘ K':'Ctrl K';
  const finder=el('button',{type:'button',class:'quick-trigger',onclick:()=>search.openSearch(),
    'aria-label':'Go to '+shortcut,'aria-keyshortcuts':'Control+k Meta+k'},glyph('search'),el('span',{},'Go to'),
    el('kbd',{'aria-hidden':'true'},shortcut));
  const script=item('Script Copilot','#prompter','copilot',{'aria-expanded':'false','aria-controls':'orbit-script-drawer'});
  script.addEventListener('click',e=>{
    if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||e.button!==0)return;
    e.preventDefault();void toggleInterviewDrawer(script);
  });
  const nav=el('nav',{'aria-label':'Workspace',class:'workspace-nav'},
    item('Activity','#history','history'),item('Contacts','#network','network'),
    el('span',{class:'rail-label'},'Interview & more'),script,item('Recruiting tools','#tools','tools'));
  const credits=item('','#billing','credits',{class:'rail-credits'});
  credits.append(el('span',{'data-credits':''},state.balanceStale?'Check credits':String(state.account.credits?.remaining ?? '—')+' credits'));
  const identity=state.profile.name || state.account.email || 'Orbit member';
  const trigger=el('summary',{'aria-label':accountLabel(identity),title:identity},
    el('span',{class:'rail-avatar','aria-hidden':'true'},initialsFor(identity)),' ',el('span',{class:'rail-name','aria-hidden':'true'},identity));
  const links=el('nav',{'aria-label':'Your account'},el('strong',{class:'account-name'},identity),
    link('Profile','#profile'),link('Settings','#settings'),link('Task history','#history'),
    link('Recruiting tools','#tools'),link('Billing and credits','#billing'),link('Getting started','#onboarding'),
    link('Help & support','/support/'));
  const menu=el('details',{class:'account-menu'},trigger,links);
  menu.addEventListener('keydown',event=>{if(event.key==='Escape'){menu.open=false;trigger.focus();}});
  menu.addEventListener('focusout',event=>{if(!menu.contains(event.relatedTarget))menu.open=false;});
  const status=el('a',{id:'route-state',class:'topbar-state active-task-nav',hidden:true});
  const bar=el('header',{class:'product-topbar orbit-rail'},brand('#home'),finder,
    el('span',{class:'rail-label'},'Workspace'),products,nav,status,
    el('div',{class:'rail-bottom'},item('Chrome extension','#settings/outreach/chrome','chrome'),credits),menu);
  const body=el('div',{class:'body'},el('div',{class:'service-alert',role:'status',hidden:true}),
    el('p',{id:'notice',role:'status','aria-live':'polite'}),el('main',{id:'content',tabindex:'-1'}));
  return el('div',{class:'shell orbit-shell'},bar,body,search);
}
