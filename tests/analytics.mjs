// Browser checks for the analytics choice, the privacy page and navigation, run against ../dist.
// Every request is intercepted: site files come from disk, Metricool is mocked, everything else is aborted.
// Usage: node analytics.mjs [chromium,firefox,webkit]
import fs from 'node:fs';
import path from 'node:path';
import * as playwright from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';

const DIST = path.resolve(import.meta.dirname, '../dist');
const PROD = 'https://kresnasucandra.com';
const HASH = 'c1572c3c6fb09b7d4c940ab507448e5';
const KEY = 'krs-analytics';
const DAY = 864e5;
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' };
// Same observable behaviour as the vendor script fetched on 2026-12-30.
const VENDOR = `window.beTracker={t(a){a.u=document.location.href;a.bw=innerWidth;a.bh=innerHeight;
  if(document.referrer)a.ref=document.referrer;new Image().src='https://tracker.metricool.com/c3po.jpg?'+new URLSearchParams(a)}}`;
const PIXEL = Buffer.from('R0lGODlhAQABAAAAACwAAAAAAQABAAA=', 'base64');

let passed = 0, failed = 0, engine = '';
const ok = (name, condition, detail = '') => {
  condition ? passed++ : failed++;
  console.log(`${condition ? 'PASS' : 'FAIL'} ${engine} ${name}${condition ? '' : ` ${JSON.stringify(detail)}`}`);
};
const pref = (choice, age = 0, v = 1) => JSON.stringify({ v, choice, at: Date.now() - age });

async function open(browser, { host = PROD, url = '/', stored, storage = 'ok', vendor = VENDOR, referer, ...ctx } = {}) {
  const context = await browser.newContext({ reducedMotion: 'reduce', locale: 'en-US', viewport: { width: 1280, height: 900 }, ...ctx });
  const external = [], errors = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  await context.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.origin === host) {
      const file = path.join(DIST, u.pathname.endsWith('/') ? `${u.pathname}index.html` : u.pathname);
      return fs.existsSync(file)
        ? route.fulfill({ body: fs.readFileSync(file), contentType: TYPES[path.extname(file)] })
        : route.fulfill({ status: 404, body: '' });
    }
    external.push(u.href);
    if (u.hostname !== 'tracker.metricool.com' || vendor === 'block') return route.abort();
    if (!u.pathname.endsWith('be.js')) return route.fulfill({ contentType: 'image/gif', body: PIXEL });
    if (vendor === 'hang') return;
    if (vendor === 'delay') await gate;
    return route.fulfill({ contentType: 'text/javascript', body: vendor === 'delay' ? VENDOR : vendor }).catch(() => {});
  });
  await context.addInitScript(({ KEY, stored, storage }) => {
    if (stored !== undefined && !sessionStorage.getItem('seeded')) { localStorage.setItem(KEY, stored); sessionStorage.setItem('seeded', '1'); }
    if (storage === 'denied') Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('denied', 'SecurityError'); } });
    if (storage === 'readonly') Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
  }, { KEY, stored, storage });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.goto(host + url, { waitUntil: vendor === 'hang' || vendor === 'delay' ? 'domcontentloaded' : 'load', referer });
  await page.waitForTimeout(150);
  return {
    page, context, external, errors, release,
    beacons: () => external.filter((u) => u.includes('c3po.jpg')),
    notice: () => page.isVisible('#analytics-notice'),
    choose: async (c) => { await page.click(`#analytics-notice [data-choice="${c}"]:visible`); await page.waitForTimeout(150); },
    reopen: () => page.click('#analytics-prefs'),
    saved: () => page.evaluate((k) => JSON.parse(localStorage.getItem(k))?.choice, KEY),
  };
}

async function suite(browser) {
  const run = async (options, fn) => { const s = await open(browser, options); await fn(s); await s.context.close(); };

  // No choice, or no valid choice: nothing leaves the site.
  for (const [name, stored] of Object.entries({
    unset: undefined, malformed: '{oops', 'null': 'null', 'wrong version': pref('allow', 0, 0), 'unknown value': pref('yes'),
    'expired allow': pref('allow', 181 * DAY), 'future-dated allow': pref('allow', -DAY), 'missing date': '{"v":1,"choice":"allow"}',
  })) await run({ stored }, async (s) => ok(`${name}: notice shown, no external request, no error`,
    await s.notice() && !s.external.length && !s.errors.length, [s.external, s.errors]));
  await run({}, async (s) => {
    await s.page.mouse.wheel(0, 4000); await s.page.click('h1'); await s.page.waitForTimeout(200);
    ok('scrolling and clicking elsewhere is not consent', !s.external.length && await s.notice() && await s.page.evaluate((k) => localStorage.getItem(k), KEY) === null);
  });
  await run({ stored: pref('allow', 179 * DAY) }, async (s) => ok('179-day-old allow still valid', s.beacons().length === 1 && !await s.notice()));

  // Allow.
  await run({}, async (s) => {
    await s.choose('allow');
    const q = new URL(s.beacons()[0] ?? 'x:').searchParams;
    ok('allow: one script and one beacon', s.external.length === 2 && s.external[0] === 'https://tracker.metricool.com/resources/be.js' && s.beacons().length === 1, s.external);
    ok('allow: exact hash and expected fields only', q.get('hash') === HASH && [...q.keys()].sort().join() === 'bh,bw,hash,u', [...q]);
    ok('allow: notice closes, status announced', !await s.notice() && await s.page.textContent('#analytics-status') === 'Analytics allowed.');
    for (const c of ['allow', 'decline', 'allow']) { await s.reopen(); await s.choose(c); }
    ok('allow repeated or toggled: still one page view this load', s.external.length === 2, s.external);
    ok('allow: no cookies', (await s.context.cookies()).length === 0);
    await s.page.reload(); await s.page.waitForTimeout(200);
    ok('allow remembered: no notice, one page view on next load', !await s.notice() && s.beacons().length === 2);
    await s.page.click('footer a[href="/privacy/"]'); await s.page.waitForTimeout(300);
    ok('allow applies on the privacy page', s.beacons().length === 3 && new URL(s.beacons()[2]).searchParams.get('u') === `${PROD}/privacy/`, s.beacons());
    await s.reopen(); await s.choose('decline');
    ok('withdrawal saved, sent page views explained', await s.saved() === 'decline' && /cannot be recalled/.test(await s.page.textContent('#analytics-status')));
    const before = s.external.length;
    await s.page.reload(); await s.page.waitForTimeout(200);
    ok('withdrawal: nothing sent on next load, no prompt', s.external.length === before && !await s.notice());
    ok('allow flow: no errors', !s.errors.length, s.errors);
  });

  // Decline.
  await run({}, async (s) => {
    await s.choose('decline'); await s.page.reload(); await s.page.waitForTimeout(150);
    ok('decline: remembered, no prompt, no external request', !await s.notice() && !s.external.length && await s.saved() === 'decline', s.external);
  });

  // Withdrawal while the vendor script is still loading.
  await run({ vendor: 'delay' }, async (s) => {
    await s.choose('allow'); await s.reopen(); await s.choose('decline'); s.release(); await s.page.waitForTimeout(400);
    ok('withdrawn during load: script request already made, no beacon', s.external.length === 1 && !s.beacons().length && !s.errors.length, s.external);
    await s.reopen(); await s.choose('allow');
    ok('allowed again after that: one beacon, no second script', s.external.length === 2 && s.beacons().length === 1, s.external);
  });
  await run({ vendor: 'delay', stored: pref('allow') }, async (s) => {
    const other = await s.context.newPage(); await other.goto(`${PROD}/privacy/`, { waitUntil: 'domcontentloaded' });
    await other.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, pref('decline')]);
    s.release(); await s.page.waitForTimeout(400);
    ok('withdrawn in another tab during load: no beacon', !s.beacons().length, s.external);
  });

  // Vendor failures. Consent is given, so the script is requested, but the page must keep working.
  for (const [name, vendor] of Object.entries({
    blocked: 'block', hanging: 'hang', empty: '', 'without t': 'window.beTracker={}', 'non-callable t': 'window.beTracker={t:1}',
    'null global': 'window.beTracker=null', 'throwing t': 'window.beTracker={t(){throw new Error("vendor")}}',
    'throwing getter': 'Object.defineProperty(window,"beTracker",{get(){throw new Error("vendor")}})',
  })) await run({ vendor, stored: pref('allow'), viewport: { width: 390, height: 844 } }, async (s) => {
    await s.page.click('.menu-btn'); await s.page.click('#site-nav a[href="#science"]'); await s.page.waitForTimeout(200);
    const focused = await s.page.evaluate(() => document.activeElement.closest('#science') !== null);
    ok(`vendor ${name}: no error, no beacon, menu works`, !s.errors.length && !s.beacons().length && focused, [s.errors, s.external]);
  });

  // Storage failures.
  await run({ storage: 'denied' }, async (s) => {
    ok('storage denied: no notice, no request, no error', !await s.notice() && !s.external.length && !s.errors.length, s.errors);
    await s.reopen(); await s.choose('allow');
    ok('storage denied: allow explains and stays off', !s.external.length && /stays off/.test(await s.page.textContent('#analytics-status')) && !s.errors.length);
  });
  await run({ storage: 'readonly', stored: undefined }, async (s) => {
    await s.choose('allow'); ok('storage full: allow stays off', !s.external.length && !s.errors.length, s.external);
  });
  await run({}, async (s) => {
    await s.choose('allow');
    await s.page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('full'); }; });
    await s.reopen(); await s.choose('decline');
    ok('storage full on withdrawal: old allow removed', await s.saved() === undefined);
  });

  // Hostname gate and address minimisation, all with a stored allow.
  for (const host of ['http://localhost:4321', 'http://127.0.0.1:4321', 'https://sha888.github.io', 'https://www.kresnasucandra.com', 'https://pr-6.preview.example.com', 'https://kresnasucandra.com.example.com'])
    await run({ host, stored: pref('allow') }, async (s) => ok(`silent on ${host}`, !s.external.length && !s.errors.length, s.external));
  for (const url of ['/?email=a@example.com', '/?fbclid=x', '/#token=secret'])
    await run({ url, stored: pref('allow') }, async (s) => ok(`not sent for ${url}`, !s.external.length && !s.errors.length && s.page.url() === PROD + url, s.external));
  await run({ url: '/#science', stored: pref('allow') }, async (s) => ok('sent for a real section link', s.beacons().length === 1, s.external));
  for (const [ref, n] of [['https://kresnasucandra.com/?q=private', 0], ['https://kresnasucandra.com/privacy/', 1]])
    await run({ referer: ref, stored: pref('allow') }, async (s) => ok(`referrer ${ref}: ${n} sent`,
      s.beacons().length === n && await s.page.evaluate(() => document.referrer) === ref, [s.external, await s.page.evaluate(() => document.referrer)]));

  // JavaScript off.
  for (const url of ['/', '/privacy/']) await run({ url, javaScriptEnabled: false }, async (s) => ok(`JS off ${url}: readable, no notice, no tracking`,
    await s.page.locator('h1').isVisible() && !await s.notice() && !await s.page.locator('#analytics-prefs').isVisible() && !s.external.length));

  // Languages.
  await run({ locale: 'id-ID' }, async (s) => {
    ok('Indonesian browser: Indonesian notice', await s.page.getByRole('button', { name: 'Tolak' }).isVisible() && !await s.page.getByRole('button', { name: 'Decline' }).isVisible());
    await s.page.click('[data-switch="en"]:visible');
    ok('language switch keeps focus and makes no choice', await s.page.getByRole('button', { name: 'Decline' }).isVisible()
      && await s.page.evaluate(() => document.activeElement.dataset.switch) === 'id' && await s.page.evaluate((k) => localStorage.getItem(k), KEY) === null);
  });

  // Keyboard. WebKit skips links on Tab by default, so only button order is checked with focus().
  await run({}, async (s) => {
    ok('notice does not take focus on load', await s.page.evaluate(() => document.activeElement === document.body));
    await s.page.focus('#analytics-notice [data-choice="decline"]:visible'); await s.page.keyboard.press('Enter');
    ok('Enter declines, focus moves to main', !await s.notice() && await s.page.evaluate(() => document.activeElement.id) === 'main');
    await s.page.focus('#analytics-prefs'); await s.page.keyboard.press('Enter');
    ok('preferences opens by keyboard with focus on Decline', await s.notice() && await s.page.evaluate(() => document.activeElement.dataset.choice) === 'decline'
      && await s.page.getAttribute('#analytics-prefs', 'aria-expanded') === 'true');
    await s.page.keyboard.press('Escape');
    ok('Escape closes, keeps choice, returns focus', !await s.notice() && await s.saved() === 'decline' && await s.page.evaluate(() => document.activeElement.id) === 'analytics-prefs');
  });

  // Privacy page and cross-page navigation.
  await run({ url: '/privacy/', stored: pref('decline') }, async (s) => {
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
  await run({ url: '/privacy/', stored: pref('decline'), viewport: { width: 390, height: 844 } }, async (s) => {
    await s.page.click('.menu-btn'); await s.page.click('#site-nav a[href="/#science"]'); await s.page.waitForURL(`${PROD}/#science`); await s.page.waitForTimeout(300);
    ok('privacy: mobile menu reaches homepage section without errors', !s.errors.length && await s.page.evaluate(() => Math.abs(document.querySelector('#science').getBoundingClientRect().top) < 120), s.errors);
  });
  await run({ viewport: { width: 320, height: 568 } }, async (s) => {
    await s.page.click('.menu-btn');
    const [menu, notice] = await s.page.evaluate(() => ['#site-nav', '#analytics-notice'].map((q) => document.querySelector(q).getBoundingClientRect()).map((b) => [b.top, b.bottom]));
    ok('small phone: open menu stays clear of the notice', menu[1] <= notice[0] + 1, [menu, notice]);
    await s.page.click('#site-nav a[href="#contact"]');
    ok('small phone: last menu link is reachable', s.page.url().endsWith('#contact') && !s.errors.length);
  });
  for (const url of ['/', '/privacy/']) await run({ url, stored: pref('decline') }, async (s) => ok(`${url}: every in-page link has a target`,
    await s.page.$$eval('a[href^="#"]', (a) => a.length > 0 && a.every((x) => document.querySelector(x.hash)))));

  // Layout. 320x256 is a 1280x1024 window at 400% zoom.
  for (const url of ['/', '/privacy/']) for (const [width, height] of [[320, 256], [320, 568], [390, 844], [844, 390], [768, 1024], [1440, 900]])
    for (const locale of ['en-US', 'id-ID']) await run({ url, locale, viewport: { width, height } }, async (s) => {
      const r = await s.page.evaluate(async () => {
        const n = document.getElementById('analytics-notice'), fixed = getComputedStyle(n).position === 'fixed', share = n.offsetHeight / innerHeight;
        const [a, b] = [...n.querySelectorAll('[data-choice]')].filter((x) => x.offsetParent).map((x) => x.getBoundingClientRect());
        const style = (x) => { const c = getComputedStyle(x); return [c.backgroundColor, c.color, c.fontSize, c.fontWeight, c.borderColor].join(); };
        const [x, y] = [...n.querySelectorAll('[data-choice]')].filter((e) => e.offsetParent);
        const noX = document.documentElement.scrollWidth <= innerWidth;
        const clipped = n.scrollHeight > n.clientHeight + 1;
        document.documentElement.style.scrollBehavior = 'auto'; scrollTo(0, 1e6); await new Promise((d) => setTimeout(d, 80));
        const top = fixed ? n.getBoundingClientRect().top : innerHeight;
        const last = Math.max(...[...document.querySelectorAll('.footer-in > *')].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect().bottom));
        return { noX, clipped, equal: Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1 && style(x) === style(y), footerClear: last <= top + 1, share: Math.round(share * 100), fixed };
      });
      ok(`layout ${url} ${width}x${height} ${locale}`, r.noX && r.equal && r.footerClear && !r.clipped && (!r.fixed || r.share <= 50), r);
    });

  // Accessibility.
  for (const url of ['/', '/privacy/']) for (const width of [390, 1440]) for (const state of ['first visit', 'reopened', 'closed'])
    await run({ url, viewport: { width, height: 900 }, stored: state === 'first visit' ? undefined : pref('decline') }, async (s) => {
      if (state === 'reopened') await s.reopen();
      const { violations } = await new AxeBuilder({ page: s.page }).analyze();
      ok(`axe ${url} ${width} ${state}`, !violations.length, violations.map((v) => [v.id, v.nodes[0].target]));
    });
}

for (engine of (process.argv[2] ?? 'chromium,firefox,webkit').split(',')) {
  const browser = await playwright[engine].launch();
  console.log(`== ${engine} ${browser.version()}`);
  await suite(browser);
  await browser.close();
}
console.log(`TOTAL ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
