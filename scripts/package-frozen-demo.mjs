// Package the December 2 public demo from the verified staging build.
// node scripts/package-frozen-demo.mjs <verified-dist-web> <new-output-directory>
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';

const [input, output] = process.argv.slice(2);
if (!input || !output || process.argv.length !== 4) {
  throw Error('Expected a verified dist-web directory and a new output directory.');
}
const source = resolve(input), dest = resolve(output);
if (dest === source || dest.startsWith(source + sep)) throw Error('Use an output location outside the source release.');

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const manifestBytes = await readFile(join(source, 'site-release.json'));
const manifestSha256 = digest(manifestBytes);
if (manifestSha256 !== '2a5417984f24508bc97be3b38a6c753684bd5cc06e3e29eb8d9dafa2d7c117a6') {
  throw Error('The supplied release is not the verified December 2 shared-entry staging build.');
}
const manifest = JSON.parse(manifestBytes);
const stagingOrigin = 'https://web-first-preview-staging.up.railway.app';
const files = new Map();

function htmlPolicy(html, inlineScript) {
  const scriptHash = inlineScript ? " 'sha256-" + createHash('sha256').update(inlineScript).digest('base64') + "'" : '';
  const policy = [
    "default-src 'none'", "script-src 'self'" + scriptHash, "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:", "media-src 'self'", "font-src 'self'", "connect-src 'none'",
    "form-action 'none'", "base-uri 'none'"
  ].join('; ');
  return html.replace('<head>', '<head>\n<meta http-equiv="Content-Security-Policy" content="' + policy + '">');
}

function homeEntry(html) {
  const mobileBootstrap = html.match(/<script id="orbit-mobile-bootstrap">([^<]+)<\/script>/)[1];
  return htmlPolicy(html, mobileBootstrap)
    .replace('<title>', '<meta name="robots" content="noindex,nofollow">\n<title>')
    .replace('</head>', '<style>#mobile-desktop-reminder{display:none!important}</style>\n<script src="/assets/orbit/demo-home.js" defer></script>\n</head>')
    .replace(/<section id="resume-evaluation"[\s\S]+?<\/section>\s*/, '')
    .replace(/<div class="mobile-handoff-modal"[\s\S]+?(?=<div class="cursor-aura")/, '')
    .replace(/<script src="\/(mobile\.js|assets\/orbit\/home-services\.js)\?[^"]+" defer><\/script>\s*/g, '')
    // The informational and service links still open the corresponding staging pages.
    .replace(/href="(\/(?!app\/)[\w/-]+\/)"/g, 'href="' + stagingOrigin + '$1"');
}

function appEntry(html) {
  return htmlPolicy(html)
    .replace('  <script src="/start/networking-intent.js"></script>\n', '')
    .replace('src="/app/workspace.js"', 'src="/app/sample-entry.js"');
}

function workflowEntry(html) {
  return htmlPolicy(html).replace(/href="(\/(?:privacy|support)\/)"/g, 'href="' + stagingOrigin + '$1"');
}

const entries = new Map([
  ['index.html', homeEntry],
  ['app/index.html', appEntry],
  ['app/workflow/index.html', workflowEntry]
]);
const staticAssets = [
  /^(?:home|mobile)\.css$/,
  /^assets\/orbit\/(?:continuum\.(?:js|css)|signature\.css|THREE-LICENSE\.txt|(?:chunk|continuum-scene)-[\w-]+\.js(?:\.LEGAL\.txt)?)$/,
  /^media\/orbit-demo-light-(?:20261108\.mp4|poster\.jpg)$/,
  /^resume-score\/orbit-mark\.svg$/,
  /^app\/(?:[\w-]+\.css|(?:native-appearance|native-ui|welcome|ui)\.js|native-ui\.js\.LEGAL\.txt)$/,
  /^app\/workflow\/landing\.(?:js|css)$/
];

for (const { path, sha256 } of manifest.files) {
  const bytes = await readFile(join(source, path));
  if (digest(bytes) !== sha256) throw Error('Source checksum mismatch for ' + path);
  if (entries.has(path)) {
    files.set(path, { bytes: Buffer.from(entries.get(path)(bytes.toString('utf8'))), kind: 'adapted', sourceSha256: sha256 });
  } else if (staticAssets.some(pattern => pattern.test(path))) {
    files.set(path, { bytes, kind: 'original' });
  }
}
files.set('app/sample-entry.js', {
  bytes: await readFile(new URL('./frozen-demo/sample-entry.js', import.meta.url)), kind: 'demo'
});
files.set('assets/orbit/demo-home.js', {
  bytes: await readFile(new URL('./frozen-demo/home-entry.js', import.meta.url)), kind: 'demo'
});
files.set('robots.txt', { bytes: Buffer.from('User-agent: *\nDisallow: /\n'), kind: 'adapted',
  sourceSha256: manifest.files.find(file => file.path === 'robots.txt').sha256 });

// Refuse to overwrite an existing directory, including an existing release.
await mkdir(dirname(dest), { recursive: true });
await mkdir(dest);
try {
  const released = [];
  for (const [path, { bytes, kind, sourceSha256 }] of [...files].sort(([a], [b]) => a.localeCompare(b, 'en'))) {
    await mkdir(dirname(join(dest, path)), { recursive: true });
    await writeFile(join(dest, path), bytes);
    released.push({ path, sha256: digest(bytes), kind, sourceSha256 });
  }
  const release = { design: 'orbit-frozen-demo',
    source: { design: manifest.design, commit: manifest.commit, manifestSha256 }, files: released };
  await writeFile(join(dest, 'site-release.json'), JSON.stringify(release, null, 2) + '\n');
  console.log(`Packaged ${released.length} demo files from ${manifest.commit} in ${dest}`);
} catch (error) {
  await rm(dest, { recursive: true, force: true });
  throw error;
}
