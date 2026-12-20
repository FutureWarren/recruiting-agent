import { api, session } from './api.js';
import { el } from './ui.js';

const endpoint='/api/workspace/documents';
const maxFiles=5, maxBytes=10*1024*1024;
const uuid=value=>typeof value==='string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value);
const size=bytes=>bytes>=1048576?(bytes/1048576).toFixed(1)+' MB':Math.max(1,Math.round(bytes/1024))+' KB';
const textState={ready:'Ready',empty:'No readable text',unreadable:'Text unavailable'};

// Only keep the fields needed by the picker. The API can also return a text preview.
function metadata(item) {
  if(!uuid(item?.id) || typeof item.name!=='string' || !item.name.trim() ||
    !Number.isSafeInteger(item.sizeBytes) || item.sizeBytes<1 || item.sizeBytes>maxBytes ||
    typeof item.textStatus!=='string' || !Object.hasOwn(textState,item.textStatus))throw Error('Orbit could not verify the saved file. Check your saved files.');
  return {id:item.id.toLowerCase(),name:item.name,sizeBytes:item.sizeBytes,textStatus:item.textStatus};
}

async function uploadBody(file) {
  if(!/\.(pdf|docx|pptx|txt|md)$/i.test(file.name))throw Error('Choose a PDF, DOCX, PPTX, TXT or Markdown file.');
  if(!file.size || file.size>maxBytes)throw Error('Choose a nonempty file up to 10 MB.');
  const dataBase64=await new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=reader.onabort=()=>reject(Error('Orbit could not read this file. Choose it again.'));
    reader.onload=()=>resolve(reader.result.split(',')[1]);
    reader.readAsDataURL(file);
  });
  return {name:file.name,mimeType:file.type,dataBase64};
}

// Download the authenticated attachment, never a bearer URL or an inline document.
async function download(file,signal) {
  const token=session();
  if(!token)throw Error('Sign in to download your saved file.');
  const response=await fetch(endpoint+'/'+file.id+'/content',{
    headers:{Authorization:'Bearer '+token},credentials:'same-origin',cache:'no-store',redirect:'error',
    signal:AbortSignal.any([signal,AbortSignal.timeout(30000)])
  });
  if(!response.ok)throw Error('Could not download this file. Check your saved files and try again.');
  const blob=await response.blob();
  signal.throwIfAborted();
  if(token!==session() || blob.size!==file.sizeBytes)throw Error('The download could not be verified. Try again.');
  const url=URL.createObjectURL(blob);
  el('a',{href:url,download:file.name}).click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}

export function taskDocuments({signal, initialIds=[], onChange=()=>{}}) {
  const selected=new Set(Array.isArray(initialIds)?initialIds.filter(uuid).map(id=>id.toLowerCase()):[]);
  let invalid=!Array.isArray(initialIds) || selected.size!==initialIds.length;
  let documents=new Map(), busy='',disabled=false,loadError='',uploadError='';
  const locked=()=>disabled || !!busy || signal.aborted;
  const missing=()=>[...selected].some(id=>!documents.has(id));
  const ready=()=>!signal.aborted && !busy && !uploadError && !invalid && selected.size<=maxFiles &&
    (!selected.size || (!loadError && !missing()));
  const input=el('input',{type:'file',hidden:true,accept:'.pdf,.docx,.pptx,.txt,.md','aria-label':'Choose a task file'});
  const add=el('button',{type:'button',class:'document-add',onclick:()=>input.click()},'+ Add files');
  const library=el('div',{class:'document-library'});
  const saved=el('details',{class:'document-saved'},el('summary',{},'Saved files'),library);
  const chips=el('div',{class:'document-chips'});
  const options=el('div',{class:'document-options'});
  const notice=el('p',{class:'document-notice',role:'status'});
  const warning=el('div',{class:'document-notice error',role:'alert'});
  const element=el('section',{class:'task-documents','aria-label':'Files for this task'},
    el('div',{class:'document-toolbar'},input,add,saved,options),chips,
    el('p',{class:'document-help'},'Files are saved privately as context and never attached.'),notice,warning);

  function controls() {
    const block=locked();
    for(const container of [library,chips,warning]){
      for(const control of container.querySelectorAll('button,input')){
        control.disabled=block || (control.type==='checkbox' && !control.checked && selected.size>=maxFiles);
      }
    }
    input.disabled=add.disabled=block || selected.size>=maxFiles;
    saved.inert=disabled || (!!busy && !saved.open);
    add.textContent=busy==='upload'?'Saving file…':'+ Add files';
  }

  function render() {
    chips.replaceChildren(...[...selected].map(id=>{
      const file=documents.get(id);
      const name=file?.name || (busy==='list'?'Checking file…':'Unavailable file');
      return el('span',{class:'document-chip'},el('span',{title:name},name),
        el('button',{type:'button','aria-label':'Remove '+name+' from this task',onclick:()=>{
          selected.delete(id);notice.textContent='';update();
          (chips.querySelector('button') || add).focus();
        }},'×'));
    }));
    warning.replaceChildren();
    const issue=(message,label,action)=>warning.append(el('p',{},message,' ',
      action?el('button',{type:'button',class:'document-link',onclick:action},label):null));
    if(uploadError)issue(uploadError,'Continue without this upload',()=>{uploadError='';update();add.focus();});
    if(loadError)issue(loadError,'Retry',load);
    if(invalid)issue('Part of your saved selection is invalid.','Discard invalid entries',()=>{invalid=false;update();});
    if(selected.size>maxFiles)issue('Remove files until at most five remain.');
    else if(!loadError && !busy && missing())issue('A selected file is unavailable. Remove it or check your saved files.','Check again',load);
    if([...selected].some(id=>documents.has(id) && documents.get(id).textStatus!=='ready')){
      issue('Orbit cannot read text in one or more files. Add a text version to use the contents.');
    }
    if(!busy && selected.size===maxFiles)notice.textContent='Five files selected. Remove one to add another.';
    for(const box of library.querySelectorAll('input'))box.checked=selected.has(box.value);
    controls();
  }
  function update() {
    render();
    onChange();
  }
  async function run(operation,action) {
    if(signal.aborted || busy || (disabled && operation!=='list'))return;
    busy=operation;
    notice.textContent={upload:'Saving file…',list:'Loading your files…',remove:'Deleting file…',download:'Downloading file…'}[operation];
    if(operation==='list')loadError='';
    update();
    try{await action();}
    catch(error){
      if(signal.aborted)return;
      notice.textContent='';
      if(operation==='upload')uploadError=error.message;
      else if(operation==='list')loadError=error.message;
      else notice.textContent=error.message;
    }finally{
      busy='';
      if(!signal.aborted){renderLibrary();update();}
    }
  }
  function load(){
    return run('list',async()=>{
      const result=await api(endpoint,{signal});
      if(!Array.isArray(result.documents))throw Error('Saved files could not be verified.');
      documents=new Map(result.documents.map(metadata).map(file=>[file.id,file]));
      notice.textContent='';
    });
  }
  function remove(file){
    if(locked() || !confirm('Delete “'+file.name+'” from your saved files? This cannot be undone.'))return;
    return run('remove',async()=>{
      const result=await api(endpoint+'/'+file.id,{method:'DELETE',signal});
      if(typeof result.removed!=='boolean')throw Error('Deletion was not confirmed. Check your saved files.');
      documents.delete(file.id);selected.delete(file.id);
      notice.textContent=result.removed?'File deleted.':'This file was already removed.';
    });
  }
  function renderLibrary() {
    library.replaceChildren();
    if(loadError)return;
    if(!documents.size)library.append(el('p',{class:'document-help'},'Files you add stay here for your next task.'));
    for(const file of documents.values()){
      const box=el('input',{type:'checkbox',value:file.id,'aria-label':'Use '+file.name,onchange:()=>{
        if(box.checked)selected.add(file.id);else selected.delete(file.id);
        notice.textContent='';update();
      }});
      const getFile=()=>run('download',async()=>{await download(file,signal);notice.textContent='Download started.';});
      library.append(el('div',{class:'document-row'},box,
        el('div',{class:'document-file'},
          el('button',{type:'button',class:'document-link','aria-label':'Download '+file.name,onclick:getFile},file.name),
          el('small',{},size(file.sizeBytes)+' · '+textState[file.textStatus])),
        el('button',{type:'button',class:'document-remove','aria-label':'Delete saved file '+file.name,onclick:()=>remove(file)},'Delete')));
    }
  }
  saved.addEventListener('toggle',()=>{if(saved.open)void load();});
  input.addEventListener('change',()=>{
    const file=input.files?.[0];
    input.value='';
    if(!file || locked() || selected.size>=maxFiles)return;
    void run('upload',async()=>{
      const before=session();
      const body=await uploadBody(file);
      signal.throwIfAborted();
      if(before!==session())throw Error('Your account has changed. Choose your file again.');
      const result=await api(endpoint,{method:'POST',body,signal});
      const item=metadata(result.document);
      if(item.sizeBytes!==file.size)throw Error('The upload was not confirmed. Check your saved files.');
      documents.set(item.id,item);
      selected.add(item.id);
      uploadError='';
      notice.textContent='Saved and added to this task.';
    });
  });
  render();
  return {element,options,get ids(){return [...selected];},get ready(){return ready();},
    get busy(){return !!busy;},
    recheck(){if(selected.size || saved.open)void load();},
    clearSelection(){
      if(locked())return;
      const hadFiles=selected.size>0;
      selected.clear();
      invalid=false;uploadError='';
      saved.open=false;
      notice.textContent=hadFiles?'Previous files removed from this task. You can reuse them in Saved files.':'';
      update();
    },
    setDisabled(value){disabled=Boolean(value);controls();}};
}
