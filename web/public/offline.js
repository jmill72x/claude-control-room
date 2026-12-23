// The one screen for when JarvisOS can't be reached (offline.html, shown by sw.js at the
// address that was being opened). It asks the server for one small file, at a gentle
// pace and only while the screen is in view; once the server itself answers, it loads
// that same address again. It holds no data and knows nothing of the page behind it.
(() => {
  const EVERY_MS = 5_000; // in the first minute: a restart takes seconds
  const LATER_MS = 15_000; // after it
  const HELP_MS = 60_000;
  const LIMIT_MS = 10_000; // one try; the Mac asleep never answers at all
  const opened = Date.now();
  let timer = null;
  let trying = null;

  // Whether the server answered. Every answer of its own carries the page's policy
  // header; the proxy in front of it (Tailscale Serve) sends a bare 502 while the server is
  // down. A 404 here means a page build is being written: a moment longer.
  async function reached(signal) {
    try {
      const res = await fetch('/build.json', { cache: 'no-store', credentials: 'omit', signal });
      return res.headers.has('Content-Security-Policy') && res.status !== 404;
    } catch {
      return false;
    }
  }

  function showHelp() {
    const help = document.getElementById('help');
    if (help.childElementCount === 0) help.append(document.getElementById('help-words').content.cloneNode(true));
  }

  function rest() {
    clearTimeout(timer);
    trying?.abort();
    timer = trying = null;
  }

  async function look() {
    rest();
    if (document.visibilityState === 'hidden') return;
    const mine = trying = new AbortController();
    const limit = setTimeout(() => mine.abort(), LIMIT_MS);
    const up = await reached(mine.signal);
    clearTimeout(limit);
    if (trying !== mine) return; // a newer try, or out of view
    trying = null;
    const waited = Date.now() - opened;
    if (up) {
      // The address is still the one that was being opened, its #tab too.
      // No next try is set: one landing on a slow load would start it over, for good.
      if (window.location.pathname === '/offline.html') window.location.replace('/');
      else window.location.reload();
      return;
    }
    if (waited >= HELP_MS) showHelp();
    timer = setTimeout(look, waited >= HELP_MS ? LATER_MS : EVERY_MS);
  }

  // Each of these ends the try under way; out of view, `look` then stops there.
  document.addEventListener('visibilitychange', look);
  window.addEventListener('pageshow', e => { if (e.persisted) look(); });
  window.addEventListener('online', look);
  // A notification tapped while this screen is open: go to its tab once the page is back.
  navigator.serviceWorker?.addEventListener('message', e => {
    const hash = { 'open-chat': '#chat', 'open-feed': '#feed' }[e.data?.type];
    if (hash) window.location.replace(hash);
  });
  timer = setTimeout(look, EVERY_MS);
})();
