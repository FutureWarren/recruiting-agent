import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve,extname,sep } from 'node:path';
const root=resolve('dist-web'),types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
createServer(async(req,res)=>{try{
 const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
 if(!['GET','HEAD'].includes(req.method))throw Error();
 let file;if(path==='/')file=resolve('review-onboarding.html');else if(path==='/review-onboarding.mjs')file=resolve('review-onboarding.mjs');else if(/^\/(app|apply|src)\//.test(path)){file=resolve(root,'.'+path);if(!file.startsWith(root+sep))throw Error();}else throw Error();
 const buf=await readFile(file);res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff'});res.end(req.method==='HEAD'?undefined:buf);
 }catch{res.writeHead(404);res.end('Not found');}}).listen(Number(process.env.PORT||8080),'0.0.0.0');
