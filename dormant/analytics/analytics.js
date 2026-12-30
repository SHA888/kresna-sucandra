// DORMANT: not part of the website build. See README.md in this folder before using it.
// Optional Metricool page-view analytics. Off until the visitor allows it, and only on the production hostname.
(() => {
  const KEY = 'krs-analytics';
  const VERSION = 1; // Raise when the policy changes materially, so visitors are asked again.
  const MAX_AGE = 180 * 24 * 60 * 60 * 1000;
  const HASH = 'c1572c3c6fb09b7d4c940ab507448e5'; // Public site identifier, not a secret.
  const messages = {
    en: {
      allow: 'Analytics allowed.',
      decline: 'Analytics off.',
      sent: 'Analytics off. Page views already sent cannot be recalled.',
      allowUnsaved: 'Your browser did not save this choice, so analytics stays off.',
      declineUnsaved: 'Analytics is off on this page, but your browser did not save this choice. To remove any earlier choice, clear the data for this site in your browser.',
    },
    id: {
      allow: 'Analitik diizinkan.',
      decline: 'Analitik nonaktif.',
      sent: 'Analitik nonaktif. Kunjungan halaman yang sudah terkirim tidak dapat ditarik kembali.',
      allowUnsaved: 'Peramban Anda tidak menyimpan pilihan ini, jadi analitik tetap nonaktif.',
      declineUnsaved: 'Analitik nonaktif di halaman ini, tetapi peramban Anda tidak menyimpan pilihan ini. Untuk menghapus pilihan sebelumnya, bersihkan data situs ini di peramban Anda.',
    },
  };
  const notice = document.getElementById('analytics-notice');
  const prefs = document.getElementById('analytics-prefs');
  const status = document.getElementById('analytics-status');
  let loader = null;
  let sent = false;

  // Missing, malformed, outdated, expired or unreadable preferences all count as no choice.
  const read = () => {
    try {
      const { v, choice, at } = JSON.parse(localStorage.getItem(KEY));
      const age = Date.now() - at;
      return v === VERSION && ['allow', 'decline'].includes(choice) && age >= 0 && age < MAX_AGE ? choice : null;
    } catch { return null; }
  };
  // Separate attempts: a failed removal must not prevent the overwrite, or the reverse.
  // Saved only if this exact value is stored, so an older leftover choice never counts as success.
  const save = (choice) => {
    const value = JSON.stringify({ v: VERSION, choice, at: Date.now() });
    try { localStorage.removeItem(KEY); } catch {}
    try { localStorage.setItem(KEY, value); } catch {}
    try { return localStorage.getItem(KEY) === value; } catch { return false; }
  };
  const canStore = () => {
    try {
      localStorage.setItem(`${KEY}-test`, '1');
      localStorage.removeItem(`${KEY}-test`);
      return true;
    } catch { return false; }
  };

  // Permission for this page. A stored "allow" counts only if a later withdrawal could also be stored.
  const storable = canStore();
  let allowed = storable && read() === 'allow';

  // Metricool always sends the full page URL and referrer, so skip visits where either could carry personal data.
  const urlIsPlain = () => !location.search && !document.referrer.includes('?')
    && (!location.hash || document.getElementById(location.hash.slice(1)) !== null);
  const permitted = () => location.hostname === 'kresnasucandra.com' && allowed && read() === 'allow' && urlIsPlain();

  // Checked again here because the choice can change while the script is loading.
  const send = () => {
    if (sent || !permitted()) return;
    try {
      if (typeof window.beTracker?.t !== 'function') return;
      sent = true;
      window.beTracker.t({ hash: HASH });
    } catch {}
  };
  const load = () => {
    if (loader || !permitted()) return;
    loader = document.createElement('script');
    loader.src = 'https://tracker.metricool.com/resources/be.js';
    loader.async = true;
    loader.onload = send;
    document.head.appendChild(loader);
  };

  const show = (open) => {
    notice.hidden = !open;
    prefs.setAttribute('aria-expanded', String(open));
  };
  const close = () => {
    const reopened = 'reopened' in notice.dataset;
    show(false);
    (reopened ? prefs : document.getElementById('main')).focus({ preventScroll: true });
  };

  notice.dataset.lang = navigator.language.toLowerCase().startsWith('id') ? 'id' : 'en';
  notice.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.switch) {
      notice.dataset.lang = btn.dataset.switch;
      notice.querySelector(`[lang="${btn.dataset.switch}"] .switch`).focus();
      return;
    }
    const { choice } = btn.dataset;
    allowed = false; // Revoke before touching storage, so a storage failure cannot keep permission alive.
    const saved = save(choice);
    if (choice === 'allow' && saved) { allowed = true; load(); send(); }
    status.lang = notice.dataset.lang;
    status.textContent = messages[notice.dataset.lang][!saved ? `${choice}Unsaved` : choice === 'decline' && sent ? 'sent' : choice];
    close();
  });
  notice.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  prefs.addEventListener('click', () => {
    if (!notice.hidden) return close();
    notice.dataset.reopened = '';
    show(true);
    notice.querySelector(`[lang="${notice.dataset.lang}"] [data-choice]`).focus();
  });
  // Reserves space for the notice, so it never hides the footer or a focused link.
  new ResizeObserver(() => {
    document.documentElement.style.setProperty('--notice-h', `${notice.offsetHeight}px`);
  }).observe(notice);

  prefs.hidden = false;
  if (storable && read() === null) show(true);
  load();
})();
