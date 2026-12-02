// Layer this feature onto an already-built native Web workspace. The old
// release may include sessions that have not yet been published to GitHub.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname,join,resolve,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';

const [source,target,mode]=process.argv.slice(2);
const workspaceOnly=mode==='--workspace-only';
if(mode && !workspaceOnly)throw Error('Unknown projection mode.');
if(!source || !target || resolve(source)===resolve(target))throw Error('Supply the existing site release directory and a new output directory.');
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const manifest=JSON.parse(await readFile(join(source,'site-release.json'),'utf8'));
if(manifest.design!=='orbit-web-workspace'||!manifest.files?.some(f=>f.path==='app/native-ui.js'))throw Error('Expected a native Web workspace release.');
await mkdir(target);
const digest=buffer=>createHash('sha256').update(buffer).digest('hex');
const files=new Map();
async function write(path,bytes){
  const file=join(target,path);await mkdir(dirname(file),{recursive:true});await writeFile(file,bytes);
  files.set(path,{path,sha256:digest(bytes),bytes:Buffer.byteLength(bytes)});
}
for(const f of manifest.files){
  if(workspaceOnly && !(f.path.startsWith('app/') && !f.path.startsWith('app/assets/') || ['start/networking-intent.js','resume-score/orbit-mark.svg'].includes(f.path)))continue;
  if(!f.path||f.path.split('/').some(p=>!p||p.startsWith('.')||p.includes('\\'))||relative(resolve(source),resolve(source,f.path)).startsWith('..'))throw Error('Invalid manifest path');
  const bytes=await readFile(join(source,f.path));
  if(digest(bytes)!==f.sha256)throw Error('Unexpected asset revision: '+f.path);
  await write(f.path,bytes);
}
async function edit(path,changes){
  let code=await readFile(join(target,path),'utf8');
  for(const [old,next] of changes){
    if(code.split(old).length!==2)throw Error('Check the native integration point in '+path+': '+old);
    code=code.replace(old,next);
  }
  await write(path,code);
}
await edit('app/workspace.js',[
  ["import { network, contactView }", "import { career } from './career.js';\nimport { network, contactView }"],
  ["const pages={home:", "const pages={career:['Recruiting desk',career],home:"],
  ["nav.append(link('Task history'", "nav.append(link('Recruiting desk','#career'),link('Task history'"],
  ["brand('#home')","brand('#career')"],
  ["const name=key || 'home';","const name=key || 'career';"],
  ["if(!location.hash && !profile.name)history.replaceState(null,'','/app/#profile');","if(!location.hash)history.replaceState(null,'',!profile.name?'/app/#profile':window.OrbitNetworkingBridge?.read()?'/app/#home':'/app/#career');"]
]);
await edit('app/account.js',[["announce('Profile saved.'); location.hash='home'","announce('Profile saved.'); location.hash=window.OrbitNetworkingBridge?.read()?'home':'career'"]]);
await edit('app/welcome.js',[["link('Explore a sample task →'","link('Try the application demo','/app/demo/','sample-entry'),link('Explore a sample task →'"]]);
for(const name of ['career.js','apply-jobs.mjs','application-scope.mjs','career.css','demo/index.html','demo/demo.js'])
  await write('app/'+name,await readFile(join(root,'app',name)));
await edit('app/index.html',[['href="/app/workspace.css">','href="/app/workspace.css"><link rel="stylesheet" href="/app/career.css">']]);
await edit('app/demo/index.html',[['<a href="#profile">Demo profile</a>', '<a href="/app/#preview/goal">Networking example</a><a href="#profile">Demo profile</a>'],['href="../workspace.css">','href="../native-ui.css"><link rel="stylesheet" href="../workspace.css">']]);
const commit=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
await writeFile(join(target,'site-release.json'),JSON.stringify({...manifest,commit,baseSiteCommit:manifest.commit,...(workspaceOnly?{design:'orbit-web-workspace-demo'}:{}),files:[...files.values()].sort((a,b)=>a.path.localeCompare(b.path))},null,2)+'\n');
