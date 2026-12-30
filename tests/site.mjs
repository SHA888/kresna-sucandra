// Checks the site as built: no analytics in any state, plus the privacy page, navigation, layout and accessibility.
// Usage: node site.mjs [chromium,firefox,webkit]
import fs from 'node:fs';
import path from 'node:path';
import { AxeBuilder } from '@axe-core/playwright';
import { DAY, DIST, PROD, ok, open, pref, runEngines } from './harness.mjs';

const files = fs.readdirSync(DIST, { recursive: true }).map((f) => path.join(DIST, f)).filter((f) => fs.statSync(f).isFile());
const vendorCode = /metricool|beTracker|be\.js|c3po|c1572c3c6fb09b7d4c940ab507448e5|krs-analytics|analytics-(notice|prefs|status)|Allow analytics|Izinkan analitik/i;

async function suite(browser) {
  const run = async (options, fn) => { const s = await open(browser, options); await fn(s); await s.context.close(); };

  // Built output.
  const hits = files.filter((f) => vendorCode.test(fs.readFileSync(f, 'latin1')));
  ok('build: no analytics, vendor or consent code in any file', files.length > 5 && !hits.length, hits);
  const pages = files.filter((f) => f.endsWith('.html')).map((f) => fs.readFileSync(f, 'utf8'));
  ok('build: no external scripts, and no storage, cookie or network calls', pages.length === 2 && pages.every((h) => !/<script[^>]+src=/i.test(h)
    && !/localStorage|sessionStorage|document\.cookie|createElement|sendBeacon|fetch\(|XMLHttpRequest|new Image/.test(h)));

  // Nothing external on the production hostname, whatever is stored or in the address.
  const states = {
    fresh: {}, 'old allow': { stored: pref('allow') }, 'nearly expired allow': { stored: pref('allow', 179 * DAY) }, decline: { stored: pref('decline') },
    'expired allow': { stored: pref('allow', 181 * DAY) }, malformed: { stored: '{oops' }, 'future version': { stored: pref('allow', 0, 99) },
    'storage denied': { storage: 'denied' }, 'storage unwritable': { storage: 'frozen' },
    'other locale': { locale: 'id-ID', stored: pref('allow') }, 'referrer with query': { stored: pref('allow'), referer: 'https://kresnasucandra.com/?q=private' },
    'query string': { stored: pref('allow'), query: '?analytics=allow&utm_source=x&email=a@example.com' }, fragment: { stored: pref('allow'), query: '#krs-analytics=allow' },
  };
  for (const [name, { query = '', ...options }] of Object.entries(states)) for (const url of ['/', '/privacy/'])
    await run({ ...options, url: url + query }, async (s) => {
      const stored = options.stored && await s.page.evaluate(() => localStorage.getItem('krs-analytics'));
      await s.page.mouse.wheel(0, 4000);
      await s.page.click(url === '/' ? 'footer a[href="/privacy/"]' : '.wordmark'); await s.page.waitForTimeout(150);
      ok(`${name} ${url}: no external request, prompt or error`, !s.external.length && !s.errors.length
        && await s.page.locator('#analytics-notice, #analytics-prefs, [data-choice]').count() === 0
        && stored === options.stored && !(await s.context.cookies()).length, [s.external, s.errors]);
    });

  // JavaScript off.
  for (const url of ['/', '/privacy/']) await run({ url, javaScriptEnabled: false }, async (s) => ok(`JS off ${url}: readable, no external request`,
    await s.page.locator('h1').isVisible() && await s.page.locator('footer a[href="/privacy/"]').isVisible() && !s.external.length));

  // Policy content.
  await run({ url: '/privacy/' }, async (s) => {
    const [en, id] = await s.page.$$eval('article', (a) => a.map((x) => x.innerText));
    ok('policy: both languages say analytics is not enabled', /analytics is not enabled/.test(en) && /tidak diaktifkan/.test(id));
    const shape = await s.page.$$eval('article', (a) => a.map((x) => [x.querySelectorAll('p').length, [...x.querySelectorAll('p a:not([href^="#"])')].map((l) => l.href).join()].join()));
    ok('policy: both languages have the same paragraphs and links', shape[0] === shape[1], shape);
    ok('policy: Indonesian part is marked as Indonesian', await s.page.getAttribute('#kebijakan-privasi', 'lang') === 'id');
  });

  // Privacy page and cross-page navigation.
  await run({ url: '/privacy/' }, async (s) => {
    const { page } = s;
    ok('privacy: title, canonical, one h1', await page.title() === 'Privacy Policy | Kresna Sucandra'
      && await page.getAttribute('link[rel=canonical]', 'href') === `${PROD}/privacy/` && await page.locator('h1').count() === 1);
    const hrefs = await page.$$eval('#site-nav a, .wordmark', (a) => a.map((x) => x.getAttribute('href')));
    ok('privacy: section links lead to the homepage', hrefs.length === 8 && hrefs.every((h) => h.startsWith('/#')), hrefs);
    await page.getByText('Back to top').click(); await page.waitForTimeout(700);
    ok('privacy: Back to top works', await page.evaluate(() => scrollY) < 10, await page.evaluate(() => scrollY));
    await page.click('.wordmark'); await page.waitForURL(`${PROD}/#hero`);
    ok('privacy: wordmark returns home, no errors', !s.errors.length, s.errors);
  });
  await run({ url: '/privacy/', viewport: { width: 390, height: 844 } }, async (s) => {
    await s.page.click('.menu-btn'); await s.page.click('#site-nav a[href="/#science"]'); await s.page.waitForURL(`${PROD}/#science`); await s.page.waitForTimeout(300);
    ok('privacy: mobile menu reaches homepage section without errors', !s.errors.length && await s.page.evaluate(() => Math.abs(document.querySelector('#science').getBoundingClientRect().top) < 120), s.errors);
  });
  for (const url of ['/', '/privacy/']) await run({ url }, async (s) => ok(`${url}: every in-page link has a target`,
    await s.page.$$eval('a[href^="#"]', (a) => a.length > 0 && a.every((x) => document.querySelector(x.hash)))));

  // Keyboard. WebKit skips links on Tab by default, so links are focused directly.
  await run({}, async (s) => {
    await s.page.focus('footer a[href="/privacy/"]'); await s.page.keyboard.press('Enter'); await s.page.waitForURL(`${PROD}/privacy/`);
    await s.page.focus('.skip'); ok('keyboard: skip link becomes visible', await s.page.evaluate(() => document.querySelector('.skip').getBoundingClientRect().top >= 0));
    await s.page.keyboard.press('Enter'); ok('keyboard: skip link reaches main', s.page.url().endsWith('#main') && !s.errors.length);
  });

  // Layout. 320x256 is a 1280x1024 window at 400% zoom.
  for (const url of ['/', '/privacy/']) for (const [width, height] of [[320, 256], [320, 568], [390, 844], [844, 390], [768, 1024], [1440, 900]])
    await run({ url, viewport: { width, height } }, async (s) => ok(`layout ${url} ${width}x${height}: no sideways scrolling, footer links do not overlap`, await s.page.evaluate(() => {
      const r = [...document.querySelectorAll('.footer-in > *')].map((e) => e.getBoundingClientRect());
      return document.documentElement.scrollWidth <= innerWidth
        && r.every((a, i) => r.every((b, j) => i === j || a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top));
    })));

  // Accessibility.
  for (const url of ['/', '/privacy/']) for (const width of [390, 1440]) await run({ url, viewport: { width, height: 900 } }, async (s) => {
    const { violations } = await new AxeBuilder({ page: s.page }).analyze();
    ok(`axe ${url} ${width}`, !violations.length, violations.map((v) => [v.id, v.nodes[0].target]));
  });
}

await runEngines(suite);
