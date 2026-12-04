import { api } from './api.js';
import { el } from './ui.js';

export const documentAccept='.pdf,.docx,.pptx,.txt,.md';
export function fileSize(bytes) {return bytes>=1048576?(bytes/1048576).toFixed(1)+' MB':Math.max(1,Math.round(bytes/1024))+' KB';}
export function documentPicker(ctx,{selectedIds=[],onChange=()=>{},onBusy=()=>{}}={}) {
  let documents=[],selected=[...new Set(selectedIds)].slice(0,5),busy=false,loaded=false,loading=true,locked=false,missingNotice=false;
  const root=el('section',{class:'task-documents','aria-label':'Files for this task'}),chips=el('div',{class:'document-chips'}),library=el('div',{class:'document-library'});
  const notice=el('p',{class:'document-notice',role:'status','aria-live':'polite'});
  const input=el('input',{type:'file',accept:documentAccept,hidden:true,'aria-label':'Upload a reference file'});
  const add=el('button',{type:'button',class:'document-add',onclick:()=>input.click()},el('span',{'aria-hidden':'true'},'+'),' Add files');
  const saved=el('details',{class:'document-saved'},el('summary',{},'Saved files'),library);
  const setBusy=value=>{busy=value;onBusy(value);render();};
  root.setDisabled=value=>{locked=Boolean(value);render();};
  Object.defineProperty(root,'ready',{get:()=>selected.length===0||(loaded&&selected.every(id=>documents.some(item=>item.id===id)))});
  const commit=()=>{onChange([...selected]);render();};
  const removeSelection=id=>{selected=selected.filter(value=>value!==id);if(missingNotice&&selected.every(value=>documents.some(item=>item.id===value))){notice.textContent='';notice.classList.remove('error');missingNotice=false;}commit();};
  const showError=error=>{notice.textContent=error.message||'Files could not be loaded. Try again.';notice.classList.add('error');};
  function render(){
    add.disabled=busy||locked||loading||selected.length>=5;
    add.textContent=busy?'Saving file…':'+ Add files';
    chips.replaceChildren(...selected.map(id=>{const doc=documents.find(item=>item.id===id);return el('span',{class:'document-chip'},
      el('span',{title:doc?.name||(loaded?'File no longer available':'Loading file…')},doc?.name||(loaded?'File no longer available':'Loading file…')),el('button',{type:'button',disabled:busy||locked,'aria-label':'Remove '+(doc?.name||'file')+' from this task',onclick:()=>removeSelection(id)},'×'));}));
    chips.hidden=!selected.length;
    library.replaceChildren();
    if(!loaded)library.append(el('p',{class:'muted'},'Loading your files…'));
    else if(!documents.length)library.append(el('p',{class:'muted'},'Files you add stay here for your next task.'));
    for(const doc of documents){
      const checked=selected.includes(doc.id),box=el('input',{type:'checkbox',checked,disabled:busy||locked||(!checked&&selected.length>=5),'aria-label':'Use '+doc.name});box.checked=checked;
      box.addEventListener('change',()=>{if(box.checked&&!selected.includes(doc.id))selected.push(doc.id);else selected=selected.filter(id=>id!==doc.id);commit();});
      const download=el('button',{type:'button',class:'document-link',disabled:busy||locked,onclick:async()=>{
        try{const response=await api('/api/workspace/documents/'+encodeURIComponent(doc.id)+'/content',{signal:ctx.signal,raw:true});
          // Content delivery uses the authenticated request boundary; do not put a session token in a link.
          const blob=await response.blob(),url=URL.createObjectURL(blob),a=el('a',{href:url,download:doc.name});a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
        }catch(error){if(!ctx.signal.aborted)showError(error);}
      }},doc.name);
      // Downloads are available through the document endpoint; task selection does not share the file with a recipient.
      const remove=el('button',{type:'button',class:'document-remove',disabled:busy||locked,'aria-label':'Delete saved file '+doc.name,onclick:async()=>{
        setBusy(true);try{await api('/api/workspace/documents/'+encodeURIComponent(doc.id),{method:'DELETE',signal:ctx.signal});if(ctx.signal.aborted)return;documents=documents.filter(item=>item.id!==doc.id);removeSelection(doc.id);notice.textContent='File removed from your saved files.';}catch(error){if(!ctx.signal.aborted)showError(error);}finally{if(!ctx.signal.aborted)setBusy(false);}
      }},'Remove');
      library.append(el('div',{class:'document-row'},box,el('div',{class:'document-file'},download,el('small',{},fileSize(doc.sizeBytes)+(doc.textStatus==='ready'?' · Ready':doc.textStatus==='empty'?' · No readable text':' · Text unavailable'))),remove));
    }
  }
  input.addEventListener('change',async()=>{
    const file=input.files?.[0];if(!file||locked||busy||loading)return;
    if(file.size>10*1048576){showError(Error('Choose a file smaller than 10 MB.'));input.value='';return;}
    if(!/\.(pdf|docx|pptx|txt|md)$/i.test(file.name)){showError(Error('Choose a PDF, Word document, PowerPoint, TXT or Markdown file.'));input.value='';return;}
    setBusy(true);notice.textContent='';notice.classList.remove('error');
    try{
      const dataBase64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('This file could not be read. Try selecting it again.'));reader.readAsDataURL(file);});
      const {document}=await api('/api/workspace/documents',{method:'POST',body:{name:file.name,mimeType:file.type,dataBase64},signal:ctx.signal});
      if(ctx.signal.aborted)return;
      documents=[document,...documents.filter(item=>item.id!==document.id)];loaded=true;
      if(selected.length<5&&!selected.includes(document.id))selected.push(document.id);commit();
      notice.textContent=document.textStatus==='ready'?'Saved and added to this task.':'File saved. Its text could not be read; add a text version if Orbit needs to use its contents.';
    }catch(error){if(!ctx.signal.aborted)showError(error);}finally{input.value='';if(!ctx.signal.aborted)setBusy(false);}
  });
  const retry=el('button',{type:'button',class:'document-link',hidden:true,onclick:()=>void load()},'Retry loading files');
  async function load(){
    retry.hidden=true;loading=true;render();
    try{const data=await api('/api/workspace/documents',{signal:ctx.signal});if(ctx.signal.aborted)return;documents=data.documents||[];loaded=true;render();onChange([...selected]);
      if(selected.some(id=>!documents.some(item=>item.id===id))){missingNotice=true;showError(Error('A selected file is no longer available. Remove it from this task or upload it again.'));}}
    catch(error){if(!ctx.signal.aborted){loaded=true;render();onChange([...selected]);showError(error);retry.hidden=false;}}
    finally{if(!ctx.signal.aborted){loading=false;render();}}
  }
  root.append(el('div',{class:'document-toolbar'},add,saved),input,chips,
    el('p',{class:'document-help'},'Pitch deck, résumé, product brief or other context. Orbit uses readable text and excerpts long files. Saved privately for reuse; adding a file does not send it to anyone.'),notice,retry);
  render();void load();return root;
}
