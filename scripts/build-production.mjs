import { readFile, writeFile, mkdir, copyFile, cp, mkdtemp, rename, rm, readdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';
import { pages } from './build-continuum-pages.mjs';
import './build-continuum.mjs';
import './build-signature.mjs';
import { installWebWorkspace } from './web-first-build.mjs';

// Publish only the owner-approved Continuum design. Keep the local review routes
// and their write guard separate from the public, working handoff pages.
const root = resolve('.');
const webFirst = process.argv.includes('--web-first');
const outputDir = webFirst ? 'dist-web' : 'dist';
// Where the account profile lives. The web workspace build serves /app itself;
// the static site redirects only once ORBIT_WORKSPACE_ORIGIN names the
// production workspace, so the live page never points at a missing route.
const workspaceOrigin = webFirst ? '' : process.env.ORBIT_WORKSPACE_ORIGIN ? new URL(process.env.ORBIT_WORKSPACE_ORIGIN).origin : null;
if (workspaceOrigin && !workspaceOrigin.startsWith('https://')) throw new Error('ORBIT_WORKSPACE_ORIGIN must be an https:// origin');
const profileUrl = workspaceOrigin === null ? null : workspaceOrigin + '/app/#profile';
const profileRedirect = url => `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>Profile · Orbit</title>
<meta http-equiv="refresh" content="0; url=${url}">
<link rel="canonical" href="${url}">
<script>location.replace(${JSON.stringify(url)})</script>
<style>body{font:17px/1.5 -apple-system,BlinkMacSystemFont,"SF Pro Text","Helvetica Neue",sans-serif;color:#1d1d1f;background:#fff;display:grid;place-items:center;min-height:100vh;margin:0}a{color:#0066cc}</style>
</head><body><p>Your profile has moved. <a href="${url}">Open your profile</a></p></body></html>
`;
const staging = await mkdtemp(join(root, '.orbit-publish-'));
const assets = join(staging, 'assets/orbit');
await mkdir(assets, { recursive: true });
const copy = async (from, to = from) => {
  await mkdir(resolve(staging, to, '..'), { recursive: true });
  await copyFile(from, join(staging, to));
};
const publicPath = html => html
  .replace('<script src="/preview/guard.js"></script>', '')
  .replaceAll('/preview/signature/signature.css', '/assets/orbit/signature.css')
  .replaceAll('/preview/continuum/assets/', '/assets/orbit/')
  .replaceAll('/preview/continuum/home-services.js', '/assets/orbit/home-services.js')
  .replaceAll('/preview/continuum/continuum.css', '/assets/orbit/continuum.css')
  .replaceAll('/preview/continuum/pages.css', '/assets/orbit/pages.css')
  .replaceAll('/preview/continuum/', '/');
try {
  // Existing business services are copied unchanged. Admin is not redesigned.
  for (const dir of [...pages, 'admin', 'docs', 'apply']) await cp(dir, join(staging, dir), { recursive: true });
  for (const file of ['CNAME', 'robots.txt', 'sitemap.xml', 'home.css', 'home.js', 'mobile.css', 'mobile.js', 'site.css']) await copy(file);
  for (const file of await readdir('media')) {
    if (/\.(mp4|jpg|png|svg|webp)$/.test(file)) await copy(`media/${file}`);
  }
  await copy('preview/signature/signature.css', 'assets/orbit/signature.css');
  await copy('preview/continuum/continuum.css', 'assets/orbit/continuum.css');
  await copy('preview/continuum/pages.css', 'assets/orbit/pages.css');
  await copy('preview/continuum/home-services.js', 'assets/orbit/home-services.js');
  await copy('node_modules/three/LICENSE', 'assets/orbit/THREE-LICENSE.txt');
  await build({ entryPoints: ['src/continuum.js'], bundle: true, splitting: true,
    minify: true, format: 'esm', outdir: assets, legalComments: 'linked', chunkNames: '[name]-[hash]' });
  const versionAssets = async html => {
    for (const match of [...html.matchAll(/(?:src|href)="(\/assets\/orbit\/[^"?]+)"/g)]) {
      const digest = createHash('sha256').update(await readFile(join(staging, match[1]))).digest('hex').slice(0,12);
      html = html.replaceAll(`"${match[1]}"`, `"${match[1]}?v=${digest}"`);
    }
    return html;
  };
  let homepage = publicPath(await readFile('preview/continuum/index.html', 'utf8'))
    .replace('<meta name="theme-color" content="#f5f5f0">', '<meta name="theme-color" content="#090a0e">');
  for (const page of pages) {
    const original = await readFile(`${page}/index.html`, 'utf8');
    let html = publicPath(await readFile(`preview/continuum/${page}/index.html`, 'utf8'));
    // Restore each route's actual indexing policy, including noindex on token /
    // preferences pages. Never publish the preview's blanket noindex,nofollow.
    html = html.replace(/<meta name="robots"[^>]*>/g, '');
    const robots = original.match(/<meta name="robots"[^>]*>/g) || [];
    html = html.replace('</head>', robots.join('\n') + '</head>');
    if (!html.includes('rel="canonical"')) html = html.replace('</head>', `<link rel="canonical" href="https://orbit-reaches.com/${page}/"></head>`);
    await writeFile(join(staging, page, 'index.html'), await versionAssets(html));
  }
  if (webFirst) {
    await installWebWorkspace(staging);
    homepage = homepage.replace(
      /(<a class="nav-download" id="nav-download") data-orbit-download[^>]*>Get Orbit /,
      '$1 data-orbit-workspace href="/app/">Try Orbit '
    ).replace('<a class="btn" id="dl-btn"', '<a class="btn" data-orbit-workspace href="/app/">Open workspace <span aria-hidden="true">↗</span></a><a class="btn btn-secondary" id="dl-btn"')
      .replace('PERSONAL AI COLD EMAILING · BUILT FOR STUDENTS','OUTREACH &amp; AUTO APPLY · ORBIT FOR CHROME')
      .replace('Find alumni and professionals, discover their work emails, and prepare personalized cold email drafts in Gmail. Orbit handles the research and writing. You review and approve before sending.', 'Find relevant people, prepare personal introductions, and fill job applications in Chrome. Review the work before you send or submit.');

  }
  // Version the homepage against the final assets, including staging's same-origin services.
  await writeFile(join(staging, 'index.html'), await versionAssets(homepage));
  if (profileUrl) {
    // The account profile page replaces the standalone profile editor. Keep
    // profile-state.mjs and the other modules: /app imports them.
    await writeFile(join(staging, 'apply/profile/index.html'), profileRedirect(profileUrl));
    // Footer and privacy links go straight to the account profile page.
    const pointToAccountProfile = async dir => {
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) await pointToAccountProfile(path);
        else if (entry.name.endsWith('.html') && path !== join(staging, 'apply/profile/index.html')) {
          const html = await readFile(path, 'utf8');
          if (html.includes('href="/apply/profile/"')) await writeFile(path, html
            .replaceAll('href="/apply/profile/">Application profile</a>', `href="${profileUrl}">Profile</a>`)
            .replaceAll('href="/apply/profile/"', `href="${profileUrl}"`));
        }
      }
    };
    await pointToAccountProfile(staging);
  }
  const files = [];
  async function collect(dir, prefix = '') {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = prefix + entry.name;
      if (entry.isDirectory()) await collect(join(dir, entry.name), path + '/');
      else files.push({ path, sha256: createHash('sha256').update(await readFile(join(dir, entry.name))).digest('hex') });
    }
  }
  await collect(staging);
  const commit = execFileSync('git', ['rev-parse','HEAD'], { encoding:'utf8' }).trim();
  const { version } = JSON.parse(await readFile('package.json', 'utf8'));
  await writeFile(join(staging, 'site-release.json'), JSON.stringify({ design: webFirst ? 'orbit-web-workspace' : 'orbit-continuum', version, commit, files:files.sort((a,b)=>a.path.localeCompare(b.path)) }, null, 2) + '\n');
  await writeFile(join(staging, '.nojekyll'), '');
  // dist is generated output only; never remove or overwrite source/preview data.
  await rm(join(root, outputDir), { recursive:true, force:true });
  await rename(staging, join(root, outputDir));
  console.log(`Built approved production site: ${files.length} public files → ${outputDir}/ (${commit.slice(0,8)})`);
} catch (error) {
  await rm(staging, { recursive:true, force:true });
  throw error;
}
