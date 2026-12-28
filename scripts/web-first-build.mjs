// The isolated preview adds the workspace to the public marketing site.
// Keep its API traffic on the website origin so staging never falls back to a
// production API embedded in a legacy marketing script.
import { cp, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'esbuild';

export async function installWebWorkspace(staging) {
  await cp('app',join(staging,'app'),{recursive:true});
  // The private Apply package is supplied only to an account-enabled staging release.
  // Both install links must resolve to the same supplied release, including
  // builds outside the Web Dockerfile. Leave the source connector untouched.
  if(process.env.ORBIT_APPLY_PREVIEW_ZIP){
    for(const file of ['orbit-apply-preview.zip','orbit-browser.zip']){
      await cp(process.env.ORBIT_APPLY_PREVIEW_ZIP,join(staging,'app/assets',file));
    }
  }
  async function adapt(dir) {
    for(const file of await readdir(dir,{withFileTypes:true})) {
      const path=join(dir,file.name);
      if(file.isDirectory()){await adapt(path);continue;}
      if(!/\.(html|js)$/.test(file.name))continue;
      const original=await readFile(path,'utf8');
      let next=original.replaceAll('https://backend-production-2b40.up.railway.app','');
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
  // Only fetch document readers after an explicit file selection. No third-party requests.
  const vendor=join(staging,'app/vendor');
  await Promise.all([
    cp('node_modules/pdfjs-dist/build/pdf.min.mjs',join(vendor,'pdf.js')),
    cp('node_modules/pdfjs-dist/build/pdf.worker.min.mjs',join(vendor,'pdf.worker.js')),
    cp('node_modules/pdfjs-dist/LICENSE',join(vendor,'pdf-LICENSE.txt')),
    cp('node_modules/fflate/LICENSE',join(vendor,'fflate-LICENSE.txt')),
    build({stdin:{contents:"export {unzipSync} from 'fflate';",resolveDir:process.cwd()},
      outfile:join(vendor,'docx.js'),bundle:true,minify:true,platform:'browser',format:'esm'})
  ]);
  // Collapse the module waterfall. Leave original module URLs available to
  // existing integrations and test harnesses. Keep route code together so
  // open tabs cannot lose a deferred chunk when a new release replaces it.
  await build({
    entryPoints:['app/workspace.js'],bundle:true,minify:true,
    external:['/app/vendor/*'],platform:'browser',format:'esm',target:'es2022',
    outdir:join(staging,'app/bundle')
  });
  // The side panel of Orbit for Chrome, in one file: it opens at once.
  await build({
    entryPoints:{panel:'app/panel/start.js'},bundle:true,minify:true,platform:'browser',format:'esm',target:'es2022',
    outdir:join(staging,'app/bundle')
  });
  const panel=join(staging,'app/panel/index.html');
  await writeFile(panel,(await readFile(panel,'utf8')).replace('src="/app/panel/start.js"','src="/app/bundle/panel.js"'));
  const index=join(staging,'app/index.html');
  const html=await readFile(index,'utf8');
  const css=[...html.matchAll(/<link rel="stylesheet" href="(\/app\/[^"]+)">/g)];
  await build({stdin:{contents:css.map(([,path])=>'@import ".'+path+'";').join('\n'),loader:'css',resolveDir:staging},
    outfile:join(staging,'app/bundle/styles.css'),bundle:true,minify:true,external:['/app/*','/resume-score/*']});
  await writeFile(index,html.replace('/app/workspace.js','/app/bundle/workspace.js')
    .replace(/<link rel="stylesheet" href="\/app\/[^"]+">\s*/g,'')
    .replace('</head>','<link rel="stylesheet" href="/app/bundle/styles.css">\n</head>'));
}
