// Checks the homepage analytics choice. Metricool is mocked; see harness.mjs.
// Usage: node analytics.mjs [chromium,firefox,webkit]
import { AxeBuilder } from '@axe-core/playwright';
import { DAY, PROD, RECEIPT, ok, open, receipt, runEngines } from './harness.mjs';

const HASH = 'c1572c3c6fb09b7d4c940ab507448e5';
const SCRIPT = 'https://tracker.metricool.com/resources/be.js';

async function suite(browser) {
  const run = async (options, fn) => { const s = await open(browser, options); await fn(s); await s.context.close(); };
  const silent = (s) => !s.external.length && !s.errors.length;

  // No consent, including anything stored that looks like consent.
  for (const [name, options] of Object.entries({
    'first visit': {}, 'saved allow': { store: receipt('allow') }, 'nearly expired allow': { store: receipt('allow', 179 * DAY) }, 'expired allow': { store: receipt('allow', 181 * DAY) },
    'expired decline': { store: receipt('decline', 181 * DAY) }, 'future-dated decline': { store: receipt('decline', -DAY) },
    'malformed receipt': { store: { [RECEIPT]: '{oops' } }, 'empty receipt': { store: { [RECEIPT]: '' } }, 'null receipt': { store: { [RECEIPT]: 'null' } },
    'saved allow, storage frozen': { store: receipt('allow'), storage: 'frozen' },
    'storage denied': { storage: 'denied' }, 'storage frozen': { storage: 'frozen' },
  })) await run(options, async (s) => {
    await s.page.mouse.wheel(0, 4000); await s.page.click('h1'); await s.page.waitForTimeout(150);
    ok(`${name}: asked, nothing external, no error`, await s.notice() && silent(s), [s.external, s.errors]);
  });
  await run({ store: receipt('decline', 179 * DAY) }, async (s) => ok('179-day-old decline: not asked, nothing external', !await s.notice() && silent(s), s.external));
  for (const [label, age, kept] of [['just inside', 180 * DAY - 60000, true], ['just past', 180 * DAY + 60000, false]]) for (const decision of ['allow', 'decline'])
    await run({ store: receipt(decision, age) }, async (s) => ok(`${decision} receipt ${label}: ${kept ? 'kept' : 'deleted'}, nothing external`,
      (RECEIPT in await s.stored()) === kept && await s.notice() === !(kept && decision === 'decline') && silent(s)));

  await run({ store: receipt('decline', -60000) }, async (s) => ok('clock set back a minute after declining: still remembered', !await s.notice() && silent(s), await s.stored()));

  // An older valid receipt is not evidence that a new choice was saved, and without a new receipt analytics stays off.
  for (const locale of ['en-US', 'id-ID']) for (const storage of ['ok', 'frozen']) for (const choice of ['decline', 'allow']) {
    const store = receipt(choice, 100 * DAY);
    await run({ locale, storage, store }, async (s) => {
      if (!await s.notice()) await s.reopen();
      await s.choose(choice);
      const saved = (await s.stored())[RECEIPT] !== store[RECEIPT];
      const failure = locale === 'id-ID' ? /tidak menyimpan/ : /did not save/;
      ok(`new ${choice} over an old one, ${locale} ${storage}: honest status, sent only if saved`, saved === (storage === 'ok') && failure.test(await s.status()) === !saved
        && s.external.length === (choice === 'allow' && saved ? 2 : 0) && !s.errors.length, [await s.stored(), await s.status(), s.external]);
    });
  }
  for (const storage of ['denied', 'readonly', 'frozen', 'ignored']) await run({ storage }, async (s) => {
    await s.choose('allow');
    ok(`allow with storage ${storage}: stays off and says so`, silent(s) && /stays off/.test(await s.status()), [s.external, await s.status()]);
  });

  // P4D-REV-005: saving and removing silently do nothing, and the old receipt is identical to the new one.
  {
    const at = Date.now(), old = JSON.stringify({ decision: 'allow', at, notice: 1 });
    const s = await open(browser, { storage: 'inert', store: { [RECEIPT]: old } });
    await s.context.addInitScript((now) => { Date.now = () => now; }, at);
    await s.page.reload(); await s.choose('allow');
    ok('identical old receipt with inert storage: analytics stays off and says so', (await s.stored())[RECEIPT] === old && silent(s) && /stays off/.test(await s.status()), [s.external, await s.status()]);
    await s.context.close();
  }

  // Allow covers one document only.
  await run({}, async (s) => {
    await s.choose('allow');
    const q = new URL(s.beacons()[0] ?? 'x:').searchParams;
    ok('allow: one script, one page view', s.external.length === 2 && s.external[0] === SCRIPT && s.beacons().length === 1, s.external);
    ok('allow: exact hash and expected fields only', q.get('hash') === HASH && q.get('u') === `${PROD}/` && [...q.keys()].sort().join() === 'bh,bw,hash,u', [...q]);
    const stored = await s.stored(), saved = JSON.parse(stored[RECEIPT] ?? '{}');
    ok('allow: receipt has only decision, time and notice version; no cookies', Object.keys(stored).join() === RECEIPT && Object.keys(saved).join() === 'decision,at,notice'
      && saved.decision === 'allow' && Math.abs(Date.now() - saved.at) < 60000 && saved.notice === 1 && !(await s.context.cookies()).length, stored);
    ok('allow: receipt is not sent', s.external.every((u) => !/decision|notice|receipt|choice/.test(u)), s.external);
    ok('allow: notice closes and status is announced', !await s.notice() && await s.status() === 'Analytics allowed for this page view.');
    await s.page.evaluate((src) => { const el = document.querySelector(`script[src="${src}"]`); for (let i = 0; i < 3; i++) el.dispatchEvent(new Event('load')); }, SCRIPT);
    for (const c of ['allow', 'decline', 'allow']) { await s.reopen(); await s.choose(c); }
    ok('duplicate load events and repeated choices: still one page view', s.external.length === 2, s.external);
    await s.page.reload(); await s.page.waitForTimeout(200);
    ok('reload with a saved allow: asked again, nothing sent', JSON.parse((await s.stored())[RECEIPT]).decision === 'allow' && await s.notice() && s.external.length === 2, s.external);
    await s.page.goto(`${PROD}/privacy/`); await s.page.click('.wordmark'); await s.page.waitForURL(/#hero/); await s.page.waitForTimeout(150);
    ok('navigating away and back: nothing sent', s.external.length === 2 && await s.notice(), s.external);
    ok('allow flow: no errors', !s.errors.length, s.errors);
  });

  // Decline and withdrawal. breakStorage makes storage fail after consent was given.
  const breakStorage = (mode) => {
    const fail = () => { throw new Error('denied'); };
    if (mode === 'denied') Object.defineProperty(window, 'localStorage', { get: fail });
    if (mode === 'readonly' || mode === 'frozen') Storage.prototype.setItem = fail;
    if (mode === 'frozen') Storage.prototype.removeItem = fail;
  };
  await run({}, async (s) => {
    await s.choose('decline');
    ok('decline: recorded', JSON.parse((await s.stored())[RECEIPT]).decision === 'decline' && await s.status() === 'Analytics off.', await s.stored());
    await s.page.reload(); await s.page.waitForTimeout(150);
    ok('decline: remembered, nothing external', !await s.notice() && silent(s), s.external);
    await s.reopen(); await s.choose('allow');
    ok('allow after decline: one page view, receipt replaced', s.beacons().length === 1 && JSON.parse((await s.stored())[RECEIPT]).decision === 'allow');
    await s.reopen(); await s.choose('decline');
    ok('withdrawal after sending: says it cannot be recalled, receipt replaced', JSON.parse((await s.stored())[RECEIPT]).decision === 'decline' && /cannot be recalled/.test(await s.status()) && s.external.length === 2);
    await s.page.reload(); await s.page.waitForTimeout(150);
    ok('withdrawal: nothing on next load', s.external.length === 2 && !await s.notice(), [s.external, await s.stored(), await s.page.evaluate(() => Date.now())]);
  });
  for (const storage of ['ok', 'denied', 'readonly', 'frozen']) await run({ vendor: 'delay' }, async (s) => {
    await s.choose('allow'); await s.page.evaluate(breakStorage, storage); await s.reopen(); await s.choose('decline'); s.release(); await s.page.waitForTimeout(300);
    ok(`withdrawn while loading, storage ${storage}: no page view`, s.external.join() === SCRIPT && !s.errors.length, [s.external, s.errors]);
    ok(`withdrawn while loading, storage ${storage}: honest status`, /did not save/.test(await s.status()) === (storage !== 'ok'), await s.status());
    await s.reopen(); await s.choose('allow');
    ok(`allowed again, storage ${storage}: ${storage === 'ok' ? 'one page view, no second script' : 'stays off'}`, s.beacons().length === (storage === 'ok' ? 1 : 0) && s.external.length === s.beacons().length + 1, s.external);
    const n = s.external.length;
    await s.page.reload({ waitUntil: 'domcontentloaded' }); await s.page.waitForTimeout(200);
    ok(`reload, storage ${storage}: nothing sent without new consent`, s.external.length === n, s.external);
  });
  await run({ vendor: 'delay' }, async (s) => {
    await s.choose('allow'); await s.page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
    s.release(); await s.page.waitForTimeout(300);
    ok('leaving the page ends permission', !s.beacons().length && await s.status() === '', s.external);
  });

  // Cross-tab withdrawal.
  for (const storage of ['ok', 'frozen']) await run({ vendor: 'delay' }, async (s) => {
    const other = await s.context.newPage(); await other.goto(`${PROD}/`, { waitUntil: 'domcontentloaded' });
    await s.choose('allow'); await other.evaluate(breakStorage, storage);
    await other.click('#analytics-notice [data-choice="decline"]:visible'); await other.waitForTimeout(200);
    s.release(); await s.page.waitForTimeout(300);
    ok(`declined in another tab, storage ${storage}: no page view, status updated`, s.external.join() === SCRIPT && /Analytics off/.test(await s.status()), [s.external, await s.status()]);
  });
  await run({}, async (s) => {
    const other = await s.context.newPage(); await other.goto(`${PROD}/`);
    await s.choose('allow'); await other.waitForTimeout(200);
    ok('allow does not spread to another tab', s.beacons().length === 1 && await other.isVisible('#analytics-notice') && await other.textContent('#analytics-status') === '');
  });
  {
    const s = await open(browser, { vendor: 'delay' });
    await s.context.addInitScript(() => { window.BroadcastChannel = class { constructor() { throw new Error('unsupported'); } }; });
    await s.page.reload({ waitUntil: 'domcontentloaded' });
    await s.choose('allow'); await s.reopen(); await s.choose('decline'); s.release(); await s.page.waitForTimeout(300);
    ok('no BroadcastChannel: withdrawal still works in this tab', !s.beacons().length && !s.errors.length, [s.external, s.errors]);
    await s.context.close();
  }

  // Vendor failures after consent.
  for (const [name, vendor] of Object.entries({
    blocked: 'block', hanging: 'hang', empty: '', 'without t': 'window.beTracker={}', 'non-callable t': 'window.beTracker={t:1}', 'null global': 'window.beTracker=null',
    'throwing t': 'window.beTracker={t(){throw new Error("vendor")}}', 'throwing getter': 'Object.defineProperty(window,"beTracker",{get(){throw new Error("vendor")}})',
  })) await run({ vendor, viewport: { width: 390, height: 844 } }, async (s) => {
    await s.choose('allow');
    await s.page.click('.menu-btn'); await s.page.click('#site-nav a[href="#science"]'); await s.page.waitForTimeout(150);
    ok(`vendor ${name}: no error, no page view, menu works`, s.external.join() === SCRIPT && !s.errors.length && await s.page.evaluate(() => document.activeElement.closest('#science') !== null), [s.errors, s.external]);
  });

  // Consent given, but the page does not qualify.
  const allowAnyway = async (s) => { if (!await s.notice()) await s.reopen(); await s.choose('allow'); };
  for (const host of ['http://localhost:4321', 'http://kresnasucandra.com', 'https://kresnasucandra.com:8443', 'https://sha888.github.io', 'https://www.kresnasucandra.com', 'https://pr-7.preview.example.com', 'https://kresnasucandra.com.example.com'])
    await run({ host }, async (s) => { await allowAnyway(s); ok(`not production: ${host}`, silent(s), [s.external, s.errors]); });
  await run({ url: '/index.html' }, async (s) => { await allowAnyway(s); ok('homepage under another path: nothing sent', silent(s), s.external); });
  for (const url of ['/?email=a@example.com', '/?fbclid=x', '/?utm_source=x#science', '/#token=secret', '/#access_token'])
    await run({ url }, async (s) => {
      ok(`${url}: not asked`, !await s.notice());
      await allowAnyway(s);
      ok(`${url}: nothing sent, explained, address unchanged`, silent(s) && /nothing is sent/.test(await s.status()) && s.page.url() === PROD + url, [s.external, await s.status()]);
    });
  await run({ url: '/#science' }, async (s) => { await s.choose('allow'); ok('known section link: sent', s.beacons().length === 1, s.external); });
  await run({ vendor: 'delay' }, async (s) => {
    await s.choose('allow'); await s.page.evaluate(() => { location.hash = 'secret'; }); s.release(); await s.page.waitForTimeout(300);
    ok('address changes while loading: nothing sent', !s.beacons().length, s.external);
  });
  // Browsers trim cross-site referrers themselves, so document.referrer is set directly to test the rule.
  for (const [ref, expected] of [['', 1], ['https://www.linkedin.com/', 1], ['https://example.com', 1], ['https://example.com/patients/jane', 0], ['https://example.com/?q=jane', 0],
    ['https://example.com?q=jane', 0], ['https://example.com/#jane', 0], ['https://jane@example.com/', 0], [`${PROD}/privacy/`, 1], [`${PROD}/privacy/?q=jane`, 0], ['https://example.com/privacy/', 0], ['android-app://com.example.mail/', 0]]) {
    const s = await open(browser);
    await s.context.addInitScript((value) => Object.defineProperty(Document.prototype, 'referrer', { get: () => value }), ref);
    await s.page.reload(); await s.page.waitForTimeout(100);
    const asked = await s.notice();
    await allowAnyway(s);
    ok(`referrer "${ref}": ${expected ? 'asked and sent' : 'not asked, nothing sent'}`, asked === Boolean(expected) && s.external.length === expected * 2 && !s.errors.length, [asked, s.external]);
    await s.context.close();
  }

  // Age condition and languages.
  for (const [locale, allow, text] of [['en-US', "I'm 18+, allow", /18 or older.*Under 18 or unsure\? Please decline/], ['id-ID', 'Saya 18+, izinkan', /18 tahun atau lebih.*Di bawah 18 tahun atau ragu\? Silakan tolak/]])
    await run({ locale }, async (s) => ok(`18+ condition in notice and allow button, no form fields, ${locale}`, await s.page.getByRole('button', { name: allow }).isVisible()
      && text.test(await s.page.innerText('#analytics-notice')) && await s.page.locator('input, select, textarea, form').count() === 0));
  await run({ locale: 'id-ID' }, async (s) => {
    ok('Indonesian browser: Indonesian notice', await s.page.getByRole('button', { name: 'Tolak' }).isVisible() && !await s.page.getByRole('button', { name: 'Decline' }).isVisible());
    await s.page.click('[data-switch="en"]:visible');
    ok('language switch keeps focus and makes no choice', await s.page.getByRole('button', { name: 'Decline' }).isVisible()
      && await s.page.evaluate(() => document.activeElement.dataset.switch) === 'id' && !Object.keys(await s.stored()).length && silent(s));
    await s.page.click('[data-switch="id"]:visible'); await s.choose('decline');
    ok('Indonesian status', await s.status() === 'Analitik nonaktif.' && await s.page.getAttribute('#analytics-status', 'lang') === 'id');
  });

  // Keyboard.
  await run({}, async (s) => {
    const focused = () => s.page.evaluate(() => document.activeElement.id || document.activeElement.dataset.choice || document.activeElement.tagName);
    ok('notice does not take focus on load', await focused() === 'BODY');
    await s.page.focus('#analytics-notice [data-choice="decline"]:visible'); await s.page.keyboard.press('Enter');
    ok('Enter declines, focus moves to main', !await s.notice() && await focused() === 'main');
    await s.page.focus('#analytics-prefs'); await s.page.keyboard.press('Enter');
    ok('preferences opens with focus on Decline', await s.notice() && await focused() === 'decline' && await s.page.getAttribute('#analytics-prefs', 'aria-expanded') === 'true');
    await s.page.keyboard.press('Escape');
    ok('Escape closes without a choice and returns focus', !await s.notice() && await focused() === 'analytics-prefs' && silent(s));
  });

  // Layout with the notice open. 320x256 is a 1280x1024 window at 400% zoom.
  for (const [width, height] of [[320, 256], [320, 568], [360, 640], [390, 844], [844, 390], [768, 1024], [1440, 900]])
    for (const locale of ['en-US', 'id-ID']) await run({ locale, viewport: { width, height } }, async (s) => {
      const r = await s.page.evaluate(async () => {
        const n = document.getElementById('analytics-notice'), fixed = getComputedStyle(n).position === 'fixed';
        const [a, b] = [...n.querySelectorAll('[data-choice]')].filter((e) => e.offsetParent);
        const look = (e) => { const c = getComputedStyle(e), q = e.getBoundingClientRect(); return [c.backgroundColor, c.color, c.fontSize, c.fontWeight, c.borderColor, Math.round(q.width), Math.round(q.height)].join(); };
        const share = Math.round(100 * n.offsetHeight / innerHeight), noX = document.documentElement.scrollWidth <= innerWidth, clipped = n.scrollHeight > n.clientHeight + 1;
        scrollTo(0, 1e6); await new Promise((d) => setTimeout(d, 80));
        const top = fixed ? n.getBoundingClientRect().top : innerHeight;
        const last = Math.max(...[...document.querySelectorAll('.footer-in > *')].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect().bottom));
        return { noX, clipped, equal: look(a) === look(b), footerClear: last <= top + 1, share, fixed };
      });
      ok(`notice layout ${width}x${height} ${locale}`, r.noX && r.equal && r.footerClear && !r.clipped && (!r.fixed || r.share <= 50), r);
    });
  for (const [width, height] of [[320, 568], [360, 640], [390, 844]]) await run({ viewport: { width, height } }, async (s) => {
    await s.page.click('.menu-btn'); await s.page.locator('#site-nav a[href="#contact"]').click({ timeout: 3000 }).catch(() => {});
    ok(`last menu link reachable with notice open ${width}x${height}`, s.page.url().endsWith('#contact') && !s.errors.length);
  });

  // Accessibility.
  for (const width of [390, 1440]) for (const locale of ['en-US', 'id-ID']) for (const reopened of [false, true]) await run({ locale, viewport: { width, height: 900 } }, async (s) => {
    if (reopened) { await s.choose('allow'); await s.reopen(); }
    const { violations } = await new AxeBuilder({ page: s.page }).analyze();
    ok(`axe notice ${width} ${locale}${reopened ? ' reopened' : ''}`, !violations.length, violations.map((v) => [v.id, v.nodes[0].target]));
  });
}

await runEngines(suite);
