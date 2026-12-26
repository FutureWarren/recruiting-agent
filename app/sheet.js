import { el } from './ui.js';

// The spreadsheet both halves of Tracker share. As in a bank's model, what the
// person types is blue and what Orbit filled in is black.
export const DASH='—';
// The year is left out while it can only be one.
export const dayText=value=>{
  if(!value)return '';
  const plain=/^\d{4}-\d{2}-\d{2}$/.test(value),at=new Date(plain?value+'T00:00:00':value);
  return Number.isFinite(at.valueOf())?at.toLocaleDateString(undefined,{month:'short',day:'numeric',...(Math.abs(at-Date.now())<300*86400000?{}:{year:'numeric'})}):'';
};
export const isoDay=value=>{const at=value?new Date(value):new Date();return Number.isFinite(at.valueOf())?at.toLocaleDateString('en-CA'):'';};

/** columns: [{id,label,width,sort?}], row(item): {id:cell}; a cell is text, a node or {content,tone,title}. */
export function sheet({label,columns,note}){
  const heads=columns.map((column,index)=>el('th',{scope:'col','data-column':column.id,class:index===0?'sheet-frozen':null},column.sort?el('button',{type:'button',onclick:column.sort},column.label):column.label));
  const body=el('tbody'),foot=el('tr'),corner=()=>el('td',{class:'sheet-number'});
  const table=el('table',{class:'sheet','aria-label':label},
    el('colgroup',{},el('col',{style:'width:42px'}),...columns.map(column=>el('col',{style:'width:'+column.width+'px'}))),
    el('thead',{},el('tr',{},el('th',{class:'sheet-number','aria-label':'Row'}),...heads)),body,el('tfoot',{},foot));
  table.style.width=42+columns.reduce((sum,column)=>sum+column.width,0)+'px';
  const node=el('div',{class:'sheet-frame'},el('div',{class:'sheet-scroll',role:'region','aria-label':label,tabindex:'0'},table),note?el('p',{class:'sheet-note'},...note):null);
  const cell=(column,value,index)=>{
    const {content,tone,title}=value && typeof value==='object' && !(value instanceof Node)?value:{content:value};
    const plain=!(content instanceof Node),shown=plain?content || DASH:content;
    return el(index?'td':'th',{scope:index?null:'row','data-column':column.id,class:index===0?'sheet-frozen':null,'data-tone':tone || (plain && !content?'none':null),title:title || (plain?content:null)},shown);
  };
  // Saving a cell redraws its row; the keyboard stays where it was.
  const controls=row=>[...row.querySelectorAll('select,input,button,a')];
  const place=row=>({key:row.dataset.key,at:controls(row).indexOf(document.activeElement)});
  const refocus=(row,at)=>{if(row && at>=0)controls(row)[at]?.focus();};
  const line=(cells,number,key)=>el('tr',{'data-key':key},el('td',{class:'sheet-number','aria-hidden':'true'},number),...columns.map((column,index)=>cell(column,cells[column.id],index)));
  return {node,table,
    sorted(id,direction){heads.forEach((head,index)=>{if(columns[index].sort)head.setAttribute('aria-sort',columns[index].id===id?direction:'none');});},
    fill(rows,totals){
      const held=body.contains(document.activeElement)?place(document.activeElement.closest('tr')):null;
      body.replaceChildren(...rows.map(({key,cells},index)=>line(cells,String(index+1),key)));this.total(totals);
      if(held)refocus([...body.children].find(row=>row.dataset.key===held.key),held.at);
    },
    total(totals){
      foot.replaceChildren(corner(),...columns.map((column,index)=>el(index?'td':'th',{scope:index?null:'row',class:index===0?'sheet-frozen':null},totals?.[column.id] ?? '')));
    },
    replace(key,cells){
      const old=[...body.children].find(row=>row.dataset.key===key);
      if(!old)return;
      const {at}=place(old),next=line(cells,old.firstChild.textContent,key);
      old.replaceWith(next);refocus(next,at);
    }};
}

/** A cell the person fills in from a short list. change(value) resolves once saved. */
export function choice(value,options,label,change){
  const select=el('select',{class:'sheet-input','aria-label':label},...options.map(([id,text])=>el('option',{value:id},text)));
  select.value=value;select.dataset.value=value;
  select.addEventListener('change',async()=>{
    if(select.getAttribute('aria-busy'))return;
    select.setAttribute('aria-busy','true');
    try{await change(select.value);}
    finally{select.removeAttribute('aria-busy');select.value=select.dataset.value;}
  });
  return select;
}

/** A date shown as short as in a printed sheet; a click opens the browser's calendar. */
export function dateCell(value,label,change,empty='Add date'){
  const input=el('input',{type:'date','aria-label':label});
  input.value=value?isoDay(value):'';
  input.addEventListener('click',()=>{try{input.showPicker();}catch{/* typing still works */}});
  input.addEventListener('change',()=>{if(input.value!==(value?isoDay(value):''))void change(input.value || null);});
  return el('span',{class:'sheet-date'},value?dayText(value):empty,input);
}
export const share=(part,all)=>all?part+' · '+Math.round(part/all*100)+'%':String(part);
