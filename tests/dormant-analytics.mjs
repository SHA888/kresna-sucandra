// Checks the dormant analytics in ../dormant/analytics by mounting it into the built pages in memory.
// The site itself does not contain this code; see site.mjs.
// Usage: node dormant-analytics.mjs [chromium,firefox,webkit]
import fs from 'node:fs';
import { AxeBuilder } from '@axe-core/playwright';
import { DAY, KEY, PROD, ok, open, pref, runEngines } from './harness.mjs';

const HASH = 'c1572c3c6fb09b7d4c940ab507448e5';
const part = (name) => fs.readFileSync(new URL(`../dormant/analytics/${name}`, import.meta.url), 'utf8');
const insert = (html, pattern, text) => {
  if (html.match(pattern)?.length !== 1) throw new Error(`Expected one match for ${pattern}`);
  return html.replace(pattern, (m) => m.startsWith('<header') ? text + m : m.startsWith('</body') ? text + m : m + text);
};
const mount = (html) => {
  html = insert(html, /<header\b/g, part('notice.html'));
  html = insert(html, /Back to top<\/a>/g, part('footer.html'));
  return insert(html, /<\/body>/g, `<script>${part('analytics.js')}</script>`);
};

async function suite(browser) {
  const run = async (options, fn) => { const s = await open(browser, { transform: mount, ...options }); await fn(s); await s.context.close(); };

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
    ok('storage full: no notice, since no choice could be kept', !await s.notice());
    await s.reopen(); await s.choose('allow'); ok('storage full: allow stays off', !s.external.length && !s.errors.length, s.external);
  });
  await run({}, async (s) => {
    await s.choose('allow');
    await s.page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('full'); }; });
    await s.reopen(); await s.choose('decline');
    ok('storage full on withdrawal: old allow removed', await s.saved() === undefined);
  });

  // P4D-REV-003: neither removal nor overwrite works, so the old allow survives in storage.
  const freeze = (s) => s.page.evaluate(() => { Storage.prototype.setItem = Storage.prototype.removeItem = () => { throw new Error('denied'); }; });
  await run({ vendor: 'delay', stored: pref('allow') }, async (s) => {
    await freeze(s); await s.reopen(); await s.choose('decline');
    ok('REV-003: old allow is still stored', await s.saved() === 'allow');
    s.release(); await s.page.waitForTimeout(400);
    ok('REV-003: decline during load with frozen storage sends no beacon', s.external.length === 1 && !s.beacons().length && !s.errors.length, s.external);
    const text = await s.page.textContent('#analytics-status');
    ok('REV-003: message limits the claim and gives recovery', /on this page/.test(text) && /did not save/.test(text) && /clear the data/.test(text), text);
    await s.reopen(); await s.choose('allow');
    ok('REV-003: allow with frozen storage also stays off', !s.beacons().length && /stays off/.test(await s.page.textContent('#analytics-status')), s.external);
  });
  for (const storage of ['readonly', 'frozen']) {
    const s = await open(browser, { transform: mount, stored: pref('allow') }); // Stores a working allow first.
    await s.context.addInitScript((mode) => {
      Storage.prototype.setItem = () => { throw new Error('denied'); };
      if (mode === 'frozen') Storage.prototype.removeItem = () => { throw new Error('denied'); };
    }, storage);
    const before = s.external.length;
    await s.page.reload(); await s.page.waitForTimeout(200);
    ok(`REV-003: ${storage} storage with an old allow does not activate`, before === 2 && s.external.length === before && await s.saved() === 'allow' && !await s.notice(), s.external);
    await s.context.close();
  }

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

  // Layout.
  await run({ viewport: { width: 320, height: 568 } }, async (s) => {
    await s.page.click('.menu-btn');
    const [menu, notice] = await s.page.evaluate(() => ['#site-nav', '#analytics-notice'].map((q) => document.querySelector(q).getBoundingClientRect()).map((b) => [b.top, b.bottom]));
    ok('small phone: open menu stays clear of the notice', menu[1] <= notice[0] + 1, [menu, notice]);
    await s.page.click('#site-nav a[href="#contact"]');
    ok('small phone: last menu link is reachable', s.page.url().endsWith('#contact') && !s.errors.length);
  });
  // 320x256 is a 1280x1024 window at 400% zoom.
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

await runEngines(suite);
