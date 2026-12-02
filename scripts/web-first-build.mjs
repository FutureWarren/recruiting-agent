// The staging build keeps the approved Continuum design and the public tools.
// Keep its API traffic on the website origin so staging never falls back to a
// production API embedded in a legacy marketing script.
import { cp, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'esbuild';

export async function installWebWorkspace(staging) {
  await cp('app',join(staging,'app'),{recursive:true});
  async function adapt(dir) {
    for(const file of await readdir(dir,{withFileTypes:true})) {
      const path=join(dir,file.name);
      if(file.isDirectory()){await adapt(path);continue;}
      if(!/\.(html|js)$/.test(file.name))continue;
      const original=await readFile(path,'utf8');
      let next=original.replaceAll('https://backend-production-2b40.up.railway.app','');
      if(path===join(staging,'index.html')) next=webHome(next);
      if(file.name==='index.html') {
        next=next.replaceAll('class="cta" href="/#download">Choose','class="cta" href="/app/#billing">Choose')
          .replaceAll('href="/#download"','href="/app/"')
          .replaceAll('href="/start/" data-networking-cta','href="/app/" target="_top" data-networking-cta')
          .replace(/(id="fm-networking-cta"[^>]*href=")\/start\//,'$1/app/');
      }
      if(path===join(staging,'start/networking-intent.js')) next=next.replaceAll("return '/start/","return '/app/");
      if(path===join(staging,'resume-score/resume-score.js') || path===join(staging,'face-match/face-match.js'))
        next=next.replaceAll("|| '/start/'","|| '/app/'");
      // The public Face Match email nudge solicits an installer after a result.
      // The result's existing networking CTA opens the same-tab workspace.
      if(path===join(staging,'face-match/index.html')) next=next.replace(/<script[^>]*src="[^"]*email-nudge\.js[^"]*"[^>]*><\/script>/,'');
      if(next!==original)await writeFile(path,next);
    }
  }
  await adapt(staging);
  await build({
    entryPoints: ['src/workspace-native/native-appearance.ts', 'src/workspace-native/native-ui.tsx'],
    outdir: join(staging, 'app'),
    bundle: true,
    platform: 'browser',
    format: 'iife',
    jsx: 'automatic',
    target: 'es2022',
    define: { 'process.env.NODE_ENV': '"production"' },
    minify: true,
    legalComments: 'linked'
  });
}

function webHome(source) {
  const html=source.replace(/<a class="(nav-download|btn)" id="(?:nav-download|dl-btn|dl-btn-final)" data-orbit-download[^>]*>[\s\S]*?<\/a>/g,
    (_,cls)=>'<a class="'+cls+'" href="/app/">Open workspace <span aria-hidden="true">↗</span></a>')
    .replace(/<div class="download-info">[\s\S]*?<\/div><\/div>/,'')
    .replace(/<div class="mobile-desktop-reminder"[^>]*>[\s\S]*?<\/div>\s*<\/div>/,'')
    .replace(/<p class="desktop-requirement">[\s\S]*?<\/p>/,'')
    .replace(/<div class="mobile-handoff-modal"[\s\S]*?<div class="cursor-aura"/,'<div class="cursor-aura"')
    .replace(/<script id="orbit-mobile-bootstrap">[\s\S]*?<\/script>/,'')
    .replace(/<script src="(?:\/mobile\.js|\/assets\/orbit\/home-services\.js)[^"]*"[^>]*><\/script>/g,'')
    .replaceAll('Orbit — Your Personal AI for Cold Emailing','Orbit — Personal AI Recruiting Agent')
    .replace('PERSONAL AI COLD EMAILING · BUILT FOR STUDENTS','BUILT FOR STUDENTS')
    .replace('<h1>Your Personal AI<br><span>for Cold Emailing.</span></h1>','<h1>Your personal AI<br><span>recruiting agent.</span></h1>')
    .replace('Mac + Windows. 100 free Orbit Credits to start.','Create your first networking task in your workspace.')
    .replace('macOS (Apple Silicon), Windows x64 beta','Web')
    .replace('Your personal AI cold email agent for students.','Your personal AI recruiting agent for students.');
  if(!html.includes('class="btn" href="/app/"') || html.includes('id="dl-btn"'))
    throw Error('The approved homepage changed. Check the web workspace entry.');
  return html;
}
