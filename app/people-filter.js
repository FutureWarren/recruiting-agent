import { el } from './ui.js';

// Action results replace their panel on every poll. Keep only the controls for
// this route alive, never putting a person's name or email in persistent storage.
const activeFilters=new WeakMap();
const normalize=value=>value.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase();

export function peopleFilter({signal,key,onChange}={}){
  const cached=signal && activeFilters.get(signal);
  if(cached && cached.key===key)return cached;

  const query=el('input',{type:'search',autocomplete:'off','aria-label':'Search people',
    placeholder:'Search people or companies'});
  const filters=el('div',{class:'people-filter-options',role:'group','aria-label':'Filter people'});
  const feedback=el('span',{role:'status'});
  const reset=el('button',{type:'button'},'Clear filters');
  const summary=el('div',{class:'people-filter-summary'},feedback,reset);
  const element=el('div',{class:'people-filter',role:'search','aria-label':'People in this task',hidden:true},
    query,filters,summary);
  let selected='All',items=[];
  const buttons=new Map();

  function apply(){
    const terms=normalize(query.value).trim().split(/\s+/).filter(Boolean);
    let shown=0;
    for(const {node,tags,text} of items){
      node.hidden=!element.hidden && ((selected!=='All'&&!tags.includes(selected)) || !terms.every(term=>text.includes(term)));
      if(!node.hidden)shown++;
    }
    for(const [name,button] of buttons)button.setAttribute('aria-pressed',String(name===selected));
    summary.hidden=selected==='All'&&!terms.length;
    const message=shown?shown+' of '+items.length+' people':'No people match these filters.';
    if(feedback.textContent!==message)feedback.textContent=message;
    onChange?.();
  }

  // Keep existing row elements, unsaved edits and disclosure states intact.
  function update(rows){
    items=rows.map(({person,node,tags=[],recipient})=>({node,tags,
      text:normalize([person.name,person.company,person.title,person.location,person.email,recipient].filter(Boolean).join(' '))}));
    query.placeholder=rows.some(({person,recipient})=>person.email || recipient)
      ? 'Search name, company, or email' : 'Search people or companies';
    element.hidden=items.length<2;
    if(element.hidden){query.value='';selected='All';}
    syncButtons();
    apply();
  }

  function syncButtons(){
    const names=new Set(items.flatMap(item=>item.tags));
    for(const tag of names){
      if(items.every(item=>item.tags.includes(tag)))names.delete(tag);
    }
    // A status can disappear between polls. Keep the active filter until the
    // user clears it, so unrelated rows never replace their selected results.
    if(selected!=='All')names.add(selected);
    const choices=names.size?['All',...names]:[];
    for(const [name,button] of buttons){
      if(!choices.includes(name)){button.remove();buttons.delete(name);}
    }
    for(const name of choices){
      if(buttons.has(name))continue;
      const button=el('button',{type:'button',onclick:()=>{
        selected=name;
        syncButtons();
        apply();
        if(filters.hidden)query.focus();
      }},name);
      filters.append(button);buttons.set(name,button);
    }
    filters.hidden=!choices.length;
  }

  function mount(panel){
    const focus=element.contains(document.activeElement)?document.activeElement:null;
    const selection=focus===query?[query.selectionStart,query.selectionEnd,query.selectionDirection]:null;
    panel.append(element);
    if(focus)queueMicrotask(()=>{
      if(!focus.isConnected || element.hidden || signal?.aborted || document.activeElement!==document.body)return;
      focus.focus({preventScroll:true});
      if(selection)query.setSelectionRange(...selection);
    });
  }

  query.addEventListener('input',apply);
  reset.addEventListener('click',()=>{query.value='';selected='All';syncButtons();apply();query.focus();});
  const filter={key,element,mount,update};
  if(signal)activeFilters.set(signal,filter);
  return filter;
}
