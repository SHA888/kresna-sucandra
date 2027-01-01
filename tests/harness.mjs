// Shared browser harness. Serves ../dist with every request intercepted: site files come from disk,
// Metricool is mocked and everything else is aborted.
import fs from 'node:fs';
import path from 'node:path';
import * as playwright from 'playwright';

export const DIST = path.resolve(import.meta.dirname, '../dist');
export const PROD = 'https://kresnasucandra.com';
export const RECEIPT = 'krs-analytics-choice';
export const DAY = 864e5;
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' };
// Same observable behaviour as the vendor script fetched on 2026-12-31.
const VENDOR = `window.beTracker={t(a){a.u=document.location.href;a.bw=innerWidth;a.bh=innerHeight;
  if(document.referrer)a.ref=document.referrer;new Image().src='https://tracker.metricool.com/c3po.jpg?'+new URLSearchParams(a)}}`;
const PIXEL = Buffer.from('R0lGODlhAQABAAAAACwAAAAAAQABAAA=', 'base64');

let passed = 0, failed = 0, engine = '';
export const ok = (name, condition, detail = '') => {
  condition ? passed++ : failed++;
  console.log(`${condition ? 'PASS' : 'FAIL'} ${engine} ${name}${condition ? '' : ` ${JSON.stringify(detail)}`}`);
};
export const receipt = (decision, age = 0) => ({ [RECEIPT]: JSON.stringify({ decision, at: Date.now() - age, notice: 1 }) });

export async function open(browser, { host = PROD, url = '/', store = {}, storage = 'ok', vendor = VENDOR, referer, ...ctx } = {}) {
  const context = await browser.newContext({ reducedMotion: 'reduce', locale: 'en-US', viewport: { width: 1280, height: 900 }, ...ctx });
  const external = [], errors = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  await context.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.origin === host) {
      const file = path.join(DIST, u.pathname.endsWith('/') ? `${u.pathname}index.html` : u.pathname);
      if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
      return route.fulfill({ body: fs.readFileSync(file), contentType: TYPES[path.extname(file)] });
    }
    external.push(u.href);
    if (u.hostname !== 'tracker.metricool.com' || vendor === 'block') return route.abort();
    if (!u.pathname.endsWith('be.js')) return route.fulfill({ contentType: 'image/gif', body: PIXEL });
    if (vendor === 'hang') return;
    if (vendor === 'delay') await gate;
    return route.fulfill({ contentType: 'text/javascript', body: vendor === 'delay' ? VENDOR : vendor }).catch(() => {});
  });
  await context.addInitScript(({ store, storage }) => {
    if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); Object.entries(store).forEach(([k, v]) => localStorage.setItem(k, v)); }
    if (storage === 'denied') Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('denied', 'SecurityError'); } });
    if (storage === 'readonly') Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
    if (storage === 'ignored') Storage.prototype.setItem = () => {};
    if (storage === 'inert') Storage.prototype.setItem = Storage.prototype.removeItem = () => {};
    if (storage === 'frozen') Storage.prototype.setItem = Storage.prototype.removeItem = () => { throw new DOMException('denied', 'SecurityError'); };
  }, { store, storage });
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
    status: () => page.textContent('#analytics-status'),
    stored: () => page.evaluate(() => ({ ...localStorage })),
  };
}

export async function runEngines(suite) {
  for (engine of (process.argv[2] ?? 'chromium,firefox,webkit').split(',')) {
    const browser = await playwright[engine].launch();
    console.log(`== ${engine} ${browser.version()}`);
    await suite(browser);
    await browser.close();
  }
  console.log(`TOTAL ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
