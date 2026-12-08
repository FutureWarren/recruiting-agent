import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { performance } from 'node:perf_hooks';

const env = process.env;
const port = Number(env.PORT || 8788);
const host = '127.0.0.1';
// Reuse Orbit's existing Qwen credentials without copying secret values.
// Only send the shared key to an official Model Studio HTTPS endpoint.
function qwenImageEndpoint() {
  try {
    const u = new URL(env.QWEN_IMAGE_URL || env.QWEN_BASE_URL || '');
    if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash || u.port) return undefined;
    if (!/^[a-z0-9-]+\.(?:us-east-1|ap-southeast-1|cn-beijing|cn-hongkong|eu-central-1|ap-northeast-1)\.maas\.aliyuncs\.com$/i.test(u.hostname)) return undefined;
    if (!/^\/compatible-mode\/v1(?:\/images\/generations)?\/?$/.test(u.pathname)) return undefined;
    u.pathname = '/compatible-mode/v1/images/generations';
    return u.href;
  } catch { return undefined; }
}
const qwenKey = env.QWEN_API_KEY || env.DASHSCOPE_API_KEY;
const qwenUrl = qwenImageEndpoint();
const models = {
  qwen: {label:'Qwen Image 3.0', model:'qwen-image-3.0', url:qwenUrl, key:qwenKey, size:'1024x1536'},
  turbo: {label:'Qwen Image 2.1 Turbo', model:'qwen-image-2.1-turbo', url:qwenUrl, key:qwenKey, size:'1024x1536'},
  seedream: {label:'Seedream', model:env.SEEDREAM_MODEL, url:env.SEEDREAM_IMAGE_URL, key:env.ARK_API_KEY, size:'2K'}
};
const papers = {ruled:'light blue ruled notebook paper',grid:'light gray square grid paper',plain:'plain white paper'};
const samples = {
  calculus:'Practice: differentiate f(x) = x³ + 2x² − 5x + 1.\nPower rule: d(xⁿ)/dx = nxⁿ⁻¹.\nf′(x) = 3x² + 4x − 5.\nCheck at x = 2: f′(2) = 15.',
  linear:'Practice: solve a 2 × 2 system.\n2x + y = 7\nx − y = 2\nAdd the equations: 3x = 9.\nx = 3, y = 1.\nCheck: 2(3) + 1 = 7.',
  economics:'Practice: market equilibrium.\nDemand: Qd = 100 − 2P\nSupply: Qs = 20 + 2P\n100 − 2P = 20 + 2P\n80 = 4P\nP* = 20, Q* = 60.',
  prose:'Study notes: opportunity cost.\nOpportunity cost is the value of the next-best alternative forgone when making a choice.\nExample: studying for one hour instead of working means giving up one hour of wages.'
};
const ready = m => Boolean(m.url && m.key && m.model);
function validate(input) {
  if (!input || typeof input !== 'object' || !Object.hasOwn(models,input.model) || !Object.hasOwn(papers,input.paper)) throw Error('Choose a supported model and paper.');
  if (typeof input.text !== 'string' || !input.text.trim() || input.text.length > 900) throw Error('Enter 1–900 characters of reviewed study notes.');
  return {model:input.model,paper:input.paper,text:input.text.trim()};
}
function payload(input) {
  const m=models[input.model];
  const prompt = 'Create one legible portrait study-notes illustration on '+papers[input.paper]+'. Use generic handwritten-style lettering, no personal signature or identity imitation. Preserve every character, mathematical symbol and line in the following reviewed notes exactly; do not solve, rewrite or invent additional content. The heading should read AI-generated study notes. Text to reproduce:\n'+input.text;
  const base={model:m.model,prompt,size:m.size,response_format:'b64_json',watermark:true};
  return input.model==='seedream' ? {...base,sequential_image_generation:'disabled'} : {...base,n:1,prompt_extend:false};
}
async function generate(input, request=fetch) {
  const m=models[input.model];
  if (!ready(m)) throw Error('Provider not configured.');
  const url=new URL(m.url);
  if (url.protocol!=='https:' || url.username || url.password || url.search || url.hash) throw Error('Invalid configured provider URL.');
  const start=performance.now();
  const response=await request(url,{method:'POST',headers:{Authorization:'Bearer '+m.key,'Content-Type':'application/json'},body:JSON.stringify(payload(input)),signal:AbortSignal.timeout(110000),redirect:'error'});
  if(!response.ok) throw Error('Provider request failed (HTTP '+response.status+').');
  const data=await response.json();
  const image=data.data?.[0]?.b64_json;
  if(typeof image!=='string'||image.length>24000000||!/^[A-Za-z0-9+/]+={0,2}$/.test(image)) throw Error('Provider did not return a usable base64 image.');
  const bytes=Buffer.from(image,'base64');
  const mime=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?'image/png':bytes[0]===255&&bytes[1]===216?'image/jpeg':null;
  if(!mime) throw Error('Unsupported provider image format.');
  return {model:m.label,elapsedMs:Math.round(performance.now()-start),image:'data:'+mime+';base64,'+image,usage:data.usage??null};
}
function send(res,status,data) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  res.end(JSON.stringify(data));
}
const page = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Orbit / Handwriting Lab</title><style>:root{color-scheme:dark;--bg:#090a0e;--panel:#14151d;--muted:#acadb9;--accent:#8d83ff;font-family:Inter,system-ui,sans-serif}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:#f5f5f7}main{max-width:1050px;margin:auto;padding:48px 20px}header{display:flex;align-items:center;gap:12px;font-weight:700;letter-spacing:.02em}header svg{width:32px;height:32px}small,p{color:var(--muted);line-height:1.6}h1{font-size:clamp(36px,6vw,60px);letter-spacing:-.05em;margin:30px 0 10px}h1 span{color:var(--accent)}.panel,article{border:1px solid #30313d;border-radius:18px;background:var(--panel);padding:22px}label{display:block;margin:14px 0 6px;font-weight:600}textarea,select,input,button{font:inherit;border:1px solid #3b3b4a;border-radius:10px;padding:11px;color:inherit;background:#0e0f15}textarea{width:100%;min-height:180px;resize:vertical;line-height:1.55}button{cursor:pointer;background:#6658e7;border:none;font-weight:700}button:disabled{opacity:.45;cursor:not-allowed}.row{display:flex;flex-wrap:wrap;gap:10px;align-items:center}fieldset{border:0;padding:0;margin:14px 0}fieldset label{display:inline-flex;gap:8px;margin:8px 16px 8px 0;align-items:center}.results{display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:16px;margin-top:22px}canvas{width:100%;height:auto;background:white;border-radius:8px}article h2{font-size:18px}a{color:var(--accent)}#status{min-height:25px}footer{margin-top:24px;font-size:12px;color:var(--muted)}@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important}}</style><main><header><svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="11" fill="none" stroke="white" stroke-width="3"/><circle cx="11" cy="5" r="4" fill="#5c5cf2"/></svg>ORBIT / EXPERIMENTAL LAB</header><h1>Notes, <span>in a new form.</span></h1><p>Compare image models on the same reviewed study material. Private local experiment, not a homework submission tool.</p><section class="panel"><form id="form"><label for="sample">Load verified practice sample</label><select id="sample"><option value="calculus">Calculus</option><option value="linear">Linear algebra</option><option value="economics">Economics</option><option value="prose">English notes</option></select><label for="text">Reviewed source text</label><textarea id="text" maxlength="900" required></textarea><label for="paper">Paper style</label><select id="paper"><option value="ruled">Ruled</option><option value="grid">Grid</option><option value="plain">Plain</option></select><fieldset id="models"><legend>Models (one request per selection)</legend></fieldset><button id="run" disabled>Generate comparison</button><p id="status" role="status" aria-live="polite"></p></form></section><section id="results" class="results" aria-live="polite"></section><footer>AI-generated illustrations may contain incorrect symbols or text. Compare against the source before use. For personal study and permitted educational uses only. No uploads or generated files are archived by this app.</footer></main><script src="/app.js"></script></html>';
const app = 'const $=id=>document.getElementById(id);let config;const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n};async function init(){const r=await fetch("/api/config");if(!r.ok)throw Error("Configuration unavailable");config=await r.json();for(const m of config.models){const l=el("label"),i=el("input");i.type="checkbox";i.value=m.id;i.disabled=!m.ready;i.checked=m.ready;l.append(i,document.createTextNode(m.label+(m.ready?"":" (not configured)")));$("models").append(l)}$("text").value=config.samples.calculus;$("run").disabled=!config.models.some(m=>m.ready);$("status").textContent=$("run").disabled?"Configure a provider on the server first.":("Requests remaining: "+config.remaining)}$("sample").onchange=()=>{$("text").value=config.samples[$("sample").value]};async function card(model,text,paper){const a=el("article");a.append(el("h2",model),el("p","Generating…"));$("results").append(a);try{const r=await fetch("/api/generate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({model,text,paper})});const d=await r.json();if(!r.ok)throw Error(d.error);const im=new Image();im.src=d.image;await im.decode();const c=el("canvas");c.width=im.naturalWidth;c.height=im.naturalHeight+80;const ctx=c.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(im,0,80);ctx.fillStyle="#242333";ctx.font="bold 28px sans-serif";ctx.fillText("AI-GENERATED STUDY NOTES",22,51);a.replaceChildren(el("h2",d.model),el("p",(d.elapsedMs/1000).toFixed(1)+" s · Check against source"),c);const b=el("button","Export labeled PNG");b.type="button";b.onclick=()=>{const link=el("a");link.download=model+"-study-notes.png";link.href=c.toDataURL("image/png");link.click()};a.append(b);const label=el("label","Manual fidelity check");const select=el("select");for(const v of ["Not reviewed","Exact","Minor error","Major error"]){const o=el("option",v);select.append(o)}label.append(select);a.append(label);if(d.usage){const details=el("details");details.append(el("summary","Provider usage"),el("pre",JSON.stringify(d.usage,null,2)));a.append(details)}}catch(e){a.replaceChildren(el("h2",model),el("p",e.message||"Generation failed"))}}$("form").onsubmit=async e=>{e.preventDefault();const chosen=[...$("models").querySelectorAll("input:checked")].map(i=>i.value);if(!chosen.length){$("status").textContent="Choose a model.";return}$("run").disabled=true;$("results").replaceChildren();$("status").textContent="Generating "+chosen.length+" comparison images…";const text=$("text").value,paper=$("paper").value;try{for(const model of chosen)await card(model,text,paper);const r=await fetch("/api/config");const d=await r.json();$("status").textContent="Comparison finished. Requests remaining: "+d.remaining;$("run").disabled=d.remaining<=0}catch{$("status").textContent="Unable to refresh budget.";$("run").disabled=false}};init().catch(e=>{$("status").textContent=e.message});';
let attempts=0, active=false;
const limit=20;
function authorized(req) {
  // Local-only server; reject browser cross-site writes and DNS rebinding.
  return req.headers.host === '127.0.0.1:'+port || req.headers.host === 'localhost:'+port;
}
async function handle(req,res) {
  if(!authorized(req))return send(res,403,{error:'Local access only.'});
  const path=req.url;
  if(req.method==='GET'&&(path==='/'||path==='/app.js')){
    res.writeHead(200,{'Content-Type':path==='/'?'text/html; charset=utf-8':'text/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"});
    return res.end(path==='/'?page:app);
  }
  if(req.method==='GET'&&path==='/api/config')return send(res,200,{samples,models:Object.entries(models).map(([id,m])=>({id,label:m.label,ready:ready(m)})),remaining:Math.max(0,limit-attempts)});
  if(req.method!=='POST'||path!=='/api/generate')return send(res,404,{error:'Not found.'});
  if(req.headers.origin!=='http://'+req.headers.host||!String(req.headers['content-type']).startsWith('application/json'))return send(res,403,{error:'Invalid request origin or format.'});
  let input;
  try {let body='';for await(const chunk of req){body+=chunk.toString();if(Buffer.byteLength(body)>12000){send(res,413,{error:'Request too large.'});return;}}input=validate(JSON.parse(body));}catch{return send(res,400,{error:'Invalid input: select model, paper and 1–900 characters of notes.'});}
  if(!ready(models[input.model]))return send(res,503,{error:'Provider is not configured.'});
  if(attempts>=limit||active)return send(res,429,{error:'Session request limit or busy. No automatic retries.'});
  active=true;attempts++;
  try{return send(res,200,await generate(input));}catch(e){return send(res,502,{error:e.name==='TimeoutError'?'Provider timed out.':'Generation failed. Check provider configuration and console.'});}finally{active=false;}
}
if(process.argv.includes('--self-test')){
  const {default:assert}=await import('node:assert/strict');
  const valid=validate({model:'qwen',paper:'grid',text:samples.linear});
  assert.equal(payload(valid).n,1);assert.equal(payload(valid).prompt_extend,false);assert.equal(payload(valid).watermark,true);
  assert.throws(()=>validate({model:'__proto__',paper:'grid',text:'x'}));
  assert.throws(()=>validate({model:'qwen',paper:'grid',text:'x'.repeat(901)}));
  models.qwen.url='https://example.invalid/images/generations';models.qwen.key='mock';
  const result=await generate(valid,async(url,options)=>{assert.equal(options.headers.Authorization,'Bearer mock');assert.equal(JSON.parse(options.body).model,'qwen-image-3.0');return new Response(JSON.stringify({data:[{b64_json:'iVBORw0KGgo='}],usage:{output_image_count:1}}),{status:200});});
  assert.match(result.image,/^data:image\/png;base64,/);
  await assert.rejects(generate(valid,async()=>new Response('{}',{status:429})));
  await assert.rejects(generate(valid,async()=>new Response('{"data":[{}]}')));
  console.log('PASS: input validation, provider request, base64 response, and failure paths (mocked).');
} else {
  if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid local port.');
  http.createServer((req,res)=>{handle(req,res).catch(()=>{if(!res.headersSent)send(res,500,{error:'Unexpected server error.'});else res.end();});}).listen(port,host,()=>console.log('Handwriting Lab: http://'+host+':'+port+' (local only; 20 attempts per process)'));
}
