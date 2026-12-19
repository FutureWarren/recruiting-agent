import { resumeFields } from './resume-fields.js';

async function readPdf(bytes, signal){
  const pdf=await import('/app/vendor/pdf.js');
  pdf.GlobalWorkerOptions.workerSrc='/app/vendor/pdf.worker.js';
  const task=pdf.getDocument({data:bytes,isEvalSupported:false,stopAtErrors:true,useSystemFonts:false});
  task.onPassword=()=>{void task.destroy();};
  const stop=()=>{void task.destroy();};
  signal.addEventListener('abort',stop,{once:true});
  try{
    const doc=await task.promise;
    const lines=[];
    for(let index=1;index<=Math.min(doc.numPages,4);index++){
      signal.throwIfAborted();
      const page=await doc.getPage(index);
      const {items}=await page.getTextContent();
      let line='', baseline;
      for(const item of items){
        if(!item.str){if(item.hasEOL && line){lines.push(line);line='';}continue;}
        const y=item.transform[5];
        if(line && Math.abs(baseline-y)>3){lines.push(line);line='';}
        line+=item.str;
        if(item.hasEOL){lines.push(line);line='';}
        baseline=y;
      }
      if(line)lines.push(line);
      page.cleanup();
    }
    return lines.join('\n');
  }finally{
    signal.removeEventListener('abort',stop);
    await task.destroy();
  }
}

async function readDocx(bytes){
  const {unzipSync}=await import('/app/vendor/docx.js');
  const path='word/document.xml';
  const result=unzipSync(bytes,{filter:entry=>entry.name===path && entry.originalSize<4*1024*1024});
  if(!result[path])return '';
  const xml=new TextDecoder().decode(result[path]);
  if(/<!DOCTYPE|<!ENTITY/i.test(xml))return '';
  const document=new DOMParser().parseFromString(xml,'application/xml');
  if(document.querySelector('parsererror'))return '';
  return Array.from(document.getElementsByTagNameNS('*','p'),p=>
    Array.from(p.getElementsByTagNameNS('*','*'),item=>{
      // Preserve Word's visual boundaries between contact details and lines.
      // Field instructions, tracked deletions and embedded objects are not text.
      if(item.localName==='t')return item.textContent;
      if(item.localName==='tab')return ' | ';
      return ['br','cr'].includes(item.localName)?'\n':'';
    }).join('')).join('\n');
}

export async function suggestFromFile(file, signal){
  const bytes=new Uint8Array(await file.arrayBuffer());
  signal.throwIfAborted();
  const text=/\.docx$/i.test(file.name)?await readDocx(bytes):
    /\.pdf$/i.test(file.name)?await readPdf(bytes,signal):'';
  signal.throwIfAborted();
  return resumeFields(text);
}
