// The isolated preview adds the workspace to the public marketing site.
// Keep its API traffic on the website origin so staging never falls back to a
// production API embedded in a legacy marketing script.
import { cp, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'esbuild';

export async function installWebWorkspace(staging) {
  await cp('app',join(staging,'app'),{recursive:true});
  // The private Apply package is supplied only to an account-enabled staging release.
  if(process.env.ORBIT_APPLY_PREVIEW_ZIP)await cp(process.env.ORBIT_APPLY_PREVIEW_ZIP,join(staging,'app/assets/orbit-apply-preview.zip'));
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
}
