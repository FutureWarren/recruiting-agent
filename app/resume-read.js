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
// The GPA only where the résumé states exactly one, with its scale if written.
export function resumeGpa(text){
  const found=[...String(text || '').slice(0,100000).matchAll(/\bGPA\b[^\d]{0,12}([0-5]\.\d{1,3})(?:\s*(?:\/|out of)\s*([45](?:\.0{1,2})?))?/gi)];
  return found.length===1?{gpa:found[0][1],...(found[0][2]?{gpaScale:found[0][2]}:{})}:{};
}
// SAT and ACT scores, where the résumé gives one of each.
export function resumeTests(text){
  const one=(name,low,high)=>{
    const found=[...new Set([...String(text || '').slice(0,100000).matchAll(new RegExp('\\b'+name+'\\b(?!\\s*(?:prep|tutor|math|reading|english|subject))[^\\d\\n]{0,20}(\\d{2,4})\\b','g'))].map(m=>m[1]))].filter(score=>score>=low && score<=high);
    return found.length===1?found[0]:'';
  };
  const satTotal=one('SAT',400,1600),actTotal=one('ACT',10,36);
  return {...(satTotal?{satTotal}:{}),...(actTotal?{actTotal}:{})};
}
const MONTHS=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
const MONTH='(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?\\s+(20\\d{2})';
const STUDIED=new RegExp('\\b'+MONTH+'\\s*(?:[-–—]|to)\\s*(?:(?:expected|anticipated)\\s*:?\\s*)?(?:'+MONTH+'|present|current)','gi');
// When college started, as 'YYYY-MM': the dated range in Education that ends latest.
export function resumeEducationStart(text){
  const lines=String(text || '').slice(0,100000).split(/\r?\n/).map(line=>line.trim());
  const from=lines.findIndex(line=>/^(?:education|academic background)\s*:?$/i.test(line));
  if(from<0)return '';
  const rest=lines.slice(from+1),to=rest.findIndex(line=>/^(?:(?:professional|relevant|work)\s+)?(?:experience|leadership|projects|activities|skills|employment)\b.{0,30}$/i.test(line));
  const month=name=>MONTHS.indexOf(name.slice(0,3).toLowerCase())+1;
  const found=[...rest.slice(0,to<0?40:to).join('\n').matchAll(STUDIED)]
    .map(m=>({start:m[2]+'-'+String(month(m[1])).padStart(2,'0'),end:m[4]?Number(m[4])*12+month(m[3]):Infinity}))
    .sort((a,b)=>b.end-a.end);
  return found.length && (found.length===1 || found[0].end>found[1].end || found[0].start===found[1].start)?found[0].start:'';
}
/** Everything Apply setup can propose from one read of the file. */
export async function readForApplications(file, signal){
  const text=await fileText(file,signal);
  return {fields:resumeFields(text),experience:extractResumeExperience(text),graduationMonth:resumeGraduationMonth(text),grades:resumeGpa(text),educationStart:resumeEducationStart(text),tests:resumeTests(text)};
}
