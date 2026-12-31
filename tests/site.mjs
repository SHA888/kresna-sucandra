// Checks the build, the privacy page, navigation and page layout. Analytics behaviour is in analytics.mjs.
// Usage: node site.mjs [chromium,firefox,webkit]
import fs from 'node:fs';
import path from 'node:path';
import { AxeBuilder } from '@axe-core/playwright';
import { DECLINED, DIST, PROD, ago, ok, open, runEngines } from './harness.mjs';

const files = fs.readdirSync(DIST, { recursive: true }).map((f) => path.join(DIST, f)).filter((f) => fs.statSync(f).isFile());
const vendorCode = /tracker\.metricool|beTracker|c3po|c1572c3c6fb09b7d4c940ab507448e5|analytics-(notice|status)|data-choice/i;

async function suite(browser) {
  const run = async (options, fn) => { const s = await open(browser, options); await fn(s); await s.context.close(); };

  // Built output.
  const hits = files.filter((f) => vendorCode.test(fs.readFileSync(f, 'latin1'))).map((f) => path.relative(DIST, f));
  ok('build: tracker and consent code only in the homepage', hits.join() === 'index.html', hits);
  const pages = files.filter((f) => f.endsWith('.html')).map((f) => fs.readFileSync(f, 'utf8'));
  ok('build: no script or preconnect to Metricool in the markup', pages.length === 2 && pages.every((h) => !/<script[^>]+src=|<link[^>]+metricool|<img[^>]+metricool/i.test(h)));

  // The privacy page never tracks or prompts, whatever is stored or in the address.
  for (const [name, options] of Object.entries({
    fresh: {}, 'after decline': { store: { [DECLINED]: ago(0) } }, 'old stored allow': { store: { 'krs-analytics': JSON.stringify({ v: 1, choice: 'allow', at: Date.now() }) } },
    'storage denied': { storage: 'denied' }, 'query string': { url: '/privacy/?email=a@example.com' }, fragment: { url: '/privacy/#kebijakan-privasi' },
  })) await run({ url: '/privacy/', ...options }, async (s) => {
    await s.page.mouse.wheel(0, 4000); await s.page.waitForTimeout(100);
    ok(`privacy page, ${name}: no external request, prompt or error`, !s.external.length && !s.errors.length && await s.page.locator('#analytics-notice, #analytics-prefs').count() === 0, [s.external, s.errors]);
  });

  // JavaScript off.
  for (const url of ['/', '/privacy/']) await run({ url, javaScriptEnabled: false }, async (s) => ok(`JS off ${url}: readable, no prompt, no external request`,
    await s.page.locator('h1').isVisible() && await s.page.locator('footer a[href="/privacy/"]').isVisible() && !await s.notice() && !await s.page.isVisible('#analytics-prefs') && !s.external.length));

  // Policy content.
  await run({ url: '/privacy/' }, async (s) => {
    const [en, id] = await s.page.$$eval('article', (a) => a.map((x) => x.innerText));
    ok('policy: both languages name the processor, 36-hour limit and saved decline', [en, id].every((t) => /Metricool Software, S\.L\./.test(t) && /36 (hours|jam)/.test(t) && t.includes(DECLINED) && /180 (days|hari)/.test(t)));
    const shape = await s.page.$$eval('article', (a) => a.map((x) => [x.querySelectorAll('p').length, x.querySelectorAll('li').length, [...x.querySelectorAll('p a:not([href^="#"])')].map((l) => l.href).join()].join()));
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

  await run({ url: '/privacy/' }, async (s) => {
    await s.page.locator('main a[href="/#analytics-prefs"]').first().click(); await s.page.waitForURL(`${PROD}/#analytics-prefs`); await s.page.waitForTimeout(150);
    const [button, notice] = await s.page.evaluate(() => ['#analytics-prefs', '#analytics-notice'].map((q) => document.querySelector(q).getBoundingClientRect().toJSON()));
    ok('policy link shows the preferences button above the notice', button.height > 0 && button.top >= 0 && button.bottom <= notice.top + 1 && !s.errors.length, [button, notice]);
  });

  // Keyboard. WebKit skips links on Tab by default, so links are focused directly.
  await run({ store: { [DECLINED]: ago(0) } }, async (s) => {
    await s.page.focus('footer a[href="/privacy/"]'); await s.page.keyboard.press('Enter'); await s.page.waitForURL(`${PROD}/privacy/`);
    await s.page.focus('.skip'); ok('keyboard: skip link becomes visible', await s.page.evaluate(() => document.querySelector('.skip').getBoundingClientRect().top >= 0));
    await s.page.keyboard.press('Enter'); ok('keyboard: skip link reaches main', s.page.url().endsWith('#main') && !s.errors.length);
  });

  // Layout. 320x256 is a 1280x1024 window at 400% zoom.
  for (const url of ['/', '/privacy/']) for (const [width, height] of [[320, 256], [320, 568], [390, 844], [844, 390], [768, 1024], [1440, 900]])
    await run({ url, viewport: { width, height }, store: { [DECLINED]: ago(0) } }, async (s) => ok(`layout ${url} ${width}x${height}: no sideways scrolling, footer links do not overlap`, await s.page.evaluate(() => {
      const r = [...document.querySelectorAll('.footer-in > *')].map((e) => e.getBoundingClientRect());
      return document.documentElement.scrollWidth <= innerWidth
        && r.every((a, i) => r.every((b, j) => i === j || a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top));
    })));

  // Accessibility.
  for (const url of ['/', '/privacy/']) for (const width of [390, 1440]) await run({ url, viewport: { width, height: 900 }, store: { [DECLINED]: ago(0) } }, async (s) => {
    const { violations } = await new AxeBuilder({ page: s.page }).analyze();
    ok(`axe ${url} ${width}`, !violations.length, violations.map((v) => [v.id, v.nodes[0].target]));
  });
}

await runEngines(suite);
