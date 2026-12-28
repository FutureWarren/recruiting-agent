import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const file = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8')
test('sitemap publishes only canonical discoverable pages', () => {
  const xml = file('sitemap.xml')
  for(const path of ['/', '/pricing/', '/recruiting-guide/']) {
    assert.ok(xml.includes('https://orbit-reaches.com' + path + '</loc>'))
  }
  assert.ok(xml.includes('https://orbit-reaches.com/recruiting-news/</loc>'))
  assert.ok(!xml.includes('/unsubscribe/'))

  assert.ok(!xml.includes('/continue/'))
})
test('robots points crawlers at sitemap', () => {
  assert.match(file('robots.txt'), /Sitemap: https:\/\/orbit-reaches\.com\/sitemap\.xml/)
})
test('guide includes visible value and canonical page', () => {
  const html=file('recruiting-guide/index.html')
  assert.match(html,/cold email/i)
  assert.match(html,/coffee chats/i)
  assert.match(html, /rel="canonical" href="https:\/\/orbit-reaches\.com\/recruiting-guide\/"/)
  assert.doesNotMatch(html, /utm_source=organic/)
})

test('content pages have crawlable homepage links and self canonicals', () => {
  for (const path of ['recruiting-guide', 'recruiting-news']) {
    assert.ok(file('index.html').includes('href="/' + path + '/"'))
    const html = file(path + '/index.html')
    assert.ok(html.includes('rel="canonical" href="https://orbit-reaches.com/' + path + '/"'))
    assert.doesNotMatch(html, /<meta[^>]+(?:noindex|http-equiv="refresh")/i)
  }
})
test('every sitemap destination exists and is not noindex', () => {
  for (const [, url] of file('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const parsed = new URL(url)
    assert.equal(parsed.origin, 'https://orbit-reaches.com')
    assert.equal(parsed.search, '')
    const html = file(parsed.pathname.slice(1) + 'index.html')
    assert.doesNotMatch(html, /<meta[^>]+noindex/i)
  }
  assert.match(file('continue/index.html'), /name="robots" content="noindex,nofollow"/)
})

test('finance and business acquisition pages have distinct metadata, canonical URLs, visible content, and working route references', () => {
  const routes = ["finance-recruiting","investment-banking-networking","finance-internships","business","business/lead-generation","business/personalized-outreach"];
  const titles = new Set();
  const xml = file('sitemap.xml');
  for (const route of routes) {
    const url = 'https://orbit-reaches.com/' + route + '/';
    const html = file(route + '/index.html');
    assert.ok(xml.includes('<loc>' + url + '</loc>'));
    assert.ok(html.includes('rel="canonical" href="' + url + '"'));
    assert.equal((html.match(/<h1>/g) || []).length, 1);
    const title = html.match(/<title>([^<]+)<\/title>/)[1];
    assert.ok(!titles.has(title)); titles.add(title);
    assert.match(html, /name="description" content="[^"]+"/);
    const data = JSON.parse(html.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)[1]);
    assert.equal(data['@graph'][0].url, url);
    assert.ok(html.includes(route.startsWith('business') ? 'mailto:future@orbit-reaches.com' : 'https://app.orbit-reaches.com/app/'));
    for (const [,href] of html.matchAll(/href="(\/[^"#?]*\/)"/g)) if(href !== '/') assert.ok(file(href.slice(1)+'index.html'));
  }
  assert.match(file('preview/signature/index.html'), /Finance Recruiting/);
  assert.match(file('preview/signature/index.html'), /href="\/business\/"/);
  assert.match(file('start/index.html'), /noindex,follow,noarchive/);
  assert.doesNotMatch(file('start/index.html'), /rel="canonical"/);
  assert.ok(!xml.includes('/start/'));
  assert.match(file('scripts/build-production.mjs'), /acquisitionPages/);
});

test('student Web entry and Business desktop demo stay distinct', () => {
  const home = file('preview/signature/index.html');
  const nav = home.match(/<nav .*?<\/nav>/)[0];
  assert.ok(nav.includes('href="https://app.orbit-reaches.com/app/"'));
  assert.ok(!nav.includes('data-orbit-download'));
  assert.ok(home.includes('class="btn btn-secondary" href="#demo"'));
  for (const path of ['business','business/lead-generation','business/personalized-outreach']) {
    const html = file(path + '/index.html');
    assert.match(html, /desktop app/i);
    assert.ok(!html.includes('app.orbit-reaches.com'));
    assert.match(html, /class="example"/);
  }
  const data = JSON.parse(file('business/index.html').match(/application\/ld\+json">([^<]+)/)[1]);
  assert.equal(data['@graph'][0].mainEntity.name, 'Orbit for Business');
  const tracker = 'finance-internships/finance-internship-tracker.csv';
  assert.ok(file('finance-internships/index.html').includes('download href="/' + tracker + '"'));
  assert.equal(file(tracker).trim().split(',').length,12);
  assert.match(file('investment-banking-networking/index.html'),/coffee chat email template/);
});
