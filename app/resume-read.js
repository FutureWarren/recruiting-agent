import { resumeFields } from './resume-fields.js';
import { extractResumeExperience, resumeGraduationMonth } from './resume-experience.js';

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

// Word text a reader would see: headers first (many templates keep the name
// and contact line there), then the body. Tracked deletions and moved-away
// text are skipped; a text box or fallback drawing is read once.
const SKIP=new Set(['del','moveFrom','instrText','delText','Fallback']);
function docxPart(xml){
  if(/<!DOCTYPE|<!ENTITY/i.test(xml))return '';
  const document=new DOMParser().parseFromString(xml,'application/xml');
  if(document.querySelector('parsererror'))return '';
  const lines=[];
  const walk=(node,line)=>{
    for(const item of node.children){
      if(SKIP.has(item.localName))continue;
      if(item.localName==='p'){const own=[];walk(item,own);lines.push(own.join(''));continue;}
      if(item.localName==='t' && line)line.push(item.textContent);
      else if(item.localName==='tab' && line)line.push(' | ');
      else if(['br','cr'].includes(item.localName) && line)line.push('\n');
      else walk(item,line);
    }
  };
  walk(document,null);
  return lines.join('\n');
}
async function readDocx(bytes){
  const {unzipSync}=await import('/app/vendor/docx.js');
  const wanted=/^word\/(document|header\d+)\.xml$/;
  const result=unzipSync(bytes,{filter:entry=>wanted.test(entry.name) && entry.originalSize<4*1024*1024});
  if(!result['word/document.xml'])return '';
  const decode=name=>docxPart(new TextDecoder().decode(result[name]));
  const headers=Object.keys(result).filter(name=>name!=='word/document.xml').sort().map(decode).filter(text=>text.trim());
  return [...new Set(headers),decode('word/document.xml')].join('\n');
}

async function fileText(file, signal){
  const bytes=new Uint8Array(await file.arrayBuffer());
  signal.throwIfAborted();
  const text=/\.docx$/i.test(file.name)?await readDocx(bytes):
    /\.pdf$/i.test(file.name)?await readPdf(bytes,signal):'';
  signal.throwIfAborted();
  return text;
}
export const suggestFromFile=async(file,signal)=>resumeFields(await fileText(file,signal));
/** Everything Auto Apply setup can propose from one read of the file. */
export async function readForApplications(file, signal){
  const text=await fileText(file,signal);
  return {fields:resumeFields(text),experience:extractResumeExperience(text),graduationMonth:resumeGraduationMonth(text)};
}
