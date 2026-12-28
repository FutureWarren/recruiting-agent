import { readFile, writeFile, mkdir } from 'node:fs/promises';

// Local design routes only. Source content, form endpoints and service scripts
// remain authoritative; this renderer neither publishes nor changes billing.
// 'chrome/privacy' is the Chrome Web Store privacy policy URL for Orbit for Chrome.
export const pages = ['pricing', 'support', 'recruiting-guide', 'recruiting-news', 'privacy', 'terms', 'refunds', 'unsubscribe', 'start', 'continue', 'resume-score', 'face-match', 'chrome/privacy'];
export const prefix = '/preview/continuum';
export function previewLinks(html) {
  return html.replace(/(<a\b[^>]*\bhref=")([^"\s]+)(")/g, (match, before, href, after) => {
    if (href === '/' || href.startsWith('/#') || pages.some(page => href === `/${page}/` || href.startsWith(`/${page}/#`))) {
      return before + prefix + href + after;
    }
    return match;
  });
}
const orbitMasterMark = '<img class="rs-brand-icon" src="/resume-score/orbit-mark.svg" alt="" width="32" height="32">'
const resumeNav = '<a class="site-skip" href="#page-content">Skip to content</a>' +
  '<header class="shell topbar"><a class="brand" href="/" aria-label="Orbit home">' +
  orbitMasterMark + 'Orbit</a><nav class="nav" aria-label="Primary navigation">' +
  '<a href="/">Home</a><a href="/recruiting-guide/">Guide</a>' +
  '<a class="primary" href="/#download">Get Orbit</a></nav></header>'
const nav = page => page === 'resume-score' ? resumeNav : `<a class="site-skip" href="#page-content">Skip to content</a><header class="shell topbar"><a class="brand" href="/" aria-label="Orbit home"><span class="orbit-mark" aria-hidden="true"></span>Orbit</a><nav class="nav" aria-label="Primary navigation"><a href="/#demo">Demo</a><a href="/pricing/"${page === 'pricing' ? ' aria-current="page"' : ''}>Pricing</a><a href="/support/"${page === 'support' ? ' aria-current="page"' : ''}>Support</a><a class="primary" href="/#download">Get Orbit <span aria-hidden="true">↗</span></a></nav></header>`;
const footer = page => `<footer class="site-footer"><div class="shell footer-inner"><a class="brand" href="/">${page === "resume-score" ? orbitMasterMark : '<span class="orbit-mark" aria-hidden="true"></span>'}Orbit</a><div class="footer-links"><a href="/pricing/">Pricing</a><a href="/support/">Support</a><a href="/apply/profile/">Application profile</a><a href="/resume-score/">Resume Evaluation</a><a href="/face-match/">Face Match</a><a href="/recruiting-guide/">Recruiting guide</a><a href="/recruiting-news/">News</a><a href="/start/">Desktop link</a><a href="/terms/">Terms</a><a href="/privacy/">Privacy</a><a href="/refunds/">Refunds</a><a href="/unsubscribe/">Email preferences</a></div></div><div class="shell copyright">© 2026 Orbit · Operated by Angelic</div></footer>`;

export async function buildCompanionPages() {
  for (const page of pages) {
    let html = await readFile(`${page}/index.html`, 'utf8');
    // Relative assets in the two handoff pages must still use their originals.
    html = html.replace(/(src|href)="((?:start|continue)\.(?:js|css)[^"]*)"/g, `$1="/${page}/$2"`);
    html = html.replace('<head>', '<head>\n<script src="/preview/guard.js"></script>\n<link rel="stylesheet" href="/site.css">')
      .replace(/<meta name="robots"[^>]*>/g, '')
      .replace('</head>', `<meta name="robots" content="noindex,nofollow"><link rel="stylesheet" href="${prefix}/pages.css"></head>`)
      .replace(/(<meta name="theme-color" content=")[^"]+/, '$1#090a0e')
      .replace('<body>', `<body class="orbit-pages page-${page.replaceAll('/', '-')}">`);
    if (page.startsWith('recruiting-')) {
      html = html.replace(/<nav>[\s\S]*?<\/nav>/, nav(page));
    } else {
      html = html.replace(/<header\b[\s\S]*?<\/header>/, nav(page));
    }
    html = html.replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/, '');
    html = html.replace('</body>', footer(page) + '\n</body>');
    html = html.replace(/<main\b([^>]*)>/, (match, attrs) => /\bid=/.test(attrs) ? `<main${attrs} tabindex="-1">` : `<main${attrs} id="page-content" tabindex="-1">`);
    // The preferences form's established main ID is retained.
    if (page === 'unsubscribe') html = html.replace('href="#page-content"', 'href="#main"');
    // Only visual labels change case. Legal prose and executable scripts stay intact.
    html = html.replace('ORBIT / STUDENT RECRUITING GUIDE', 'Student recruiting guide')
      .replace('ORBIT RECRUITING RADAR', 'Recruiting resources')
      .replace('ORBIT / HANDOFF', 'Desktop link')
      .replace('>READY<', '>Ready<')
      .replace('>DESKTOP HANDOFF<', '>Desktop handoff<');
    html = previewLinks(html);
    await mkdir(`preview/continuum/${page}`, { recursive: true });
    await writeFile(`preview/continuum/${page}/index.html`, html);
  }
}

// Share the production companion-page shell without changing indexing or content.
export function renderAcquisition(html, route) {
  const business = route === 'business' || route.startsWith('business/');
  const action = html.match(/<a class="button small" href="([^"]+)">([^<]+)<\/a>/);
  if (!action) throw new Error('Missing product CTA on ' + route);
  const header = nav(route)
    .replace('href="/#download">Get Orbit', 'href="' + action[1] + '">' + action[2])
    .replace('<a href="/#demo">Demo</a><a href="/pricing/">Pricing</a>',
      business ? '<a href="/business/">Business</a><a href="/business/lead-generation/">Research</a>' : '<a href="/finance-recruiting/">Finance</a><a href="/pricing/">Pricing</a>');
  return html
    .replace('<link rel="stylesheet" href="/acquisition.css">', '<meta name="theme-color" content="#090a0e"><link rel="stylesheet" href="/site.css"><link rel="stylesheet" href="/assets/orbit/pages.css"><link rel="stylesheet" href="/assets/orbit/acquisition.css">')
    .replace(/<body[^>]*>[\s\S]*?<\/header>/, '<body class="orbit-pages acquisition">' + header)
    .replace('<main class="wrap" id="main">', '<main class="shell" id="page-content" tabindex="-1">')
    .replace('class="hero"', 'class="page-hero featured"')
    .replace('class="intro"', 'class="eyebrow"')
    .replaceAll('class="button"', 'class="cta"')
    .replace(/<footer[\s\S]*?<\/footer>/, footer(route));
}
