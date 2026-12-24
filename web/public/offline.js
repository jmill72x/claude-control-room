// The one screen for when JarvisOS can't be reached (offline.html, shown by sw.js at the
// address that was being opened). It asks the server for one small file, at a gentle
// pace and only while the screen is in view; once the server itself answers, it loads
// that same address again, once, and if that brings this screen back it starts JarvisOS
// right here. It writes nothing and holds no data. It reads one thing the page kept on the
// device: the two times of a fire drill, to say what to do while one is under way (at the end).
(() => {
  const EVERY_MS = 5_000; // in the first minute: a restart takes seconds
  const LATER_MS = 15_000; // after it
  const HELP_MS = 60_000;
  const LIMIT_MS = 10_000; // one try; the Mac asleep never answers at all
  // A real reload again, once the help has stood a minute: for a style or a script that never comes,
  // and for a page that can't be started here. Long, so that a slow line gets all of the app in.
  const AFRESH_MS = 120_000;
  const opened = Date.now();
  // Loaded by a reload, and still this screen: the server went away again, or the worker
  // can't reach it though this page can. A second reload could go round for good. (Asked in
  // two ways, the older one too: all of this rests on it.)
  const again = performance.getEntriesByType('navigation')[0]?.type === 'reload' || performance.navigation?.type === 1;
  let timer = null;
  let trying = null;
  let starting = false; // and stays so once JarvisOS runs here
  let starts = 0;
  let running = false;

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

  let drilling = false; // a fire drill's words are up: the help would say to check Tailscale

  function showHelp() {
    if (drilling) return;
    const help = document.getElementById('help');
    if (help.childElementCount === 0) help.append(document.getElementById('help-words').content.cloneNode(true));
  }

  const loaded = el => new Promise((ok, no) => { el.addEventListener('load', ok); el.addEventListener('error', no); });

  // JarvisOS in this same page, at this same address: its page as the server sends it now,
  // asked for by this page (the worker leaves these requests alone), then its style and its
  // script. The screen stays until both are in, so a server that drops out half-way leaves
  // it here, trying on. False when it didn't start, null for a page of another shape than this
  // knows how to start (a later build's, met by an older kept screen).
  async function startHere() {
    let page;
    try {
      const res = await fetch(window.location.href, { cache: 'no-store', signal: AbortSignal.timeout(LIMIT_MS) });
      if (res.status !== 200 || !res.headers.has('Content-Security-Policy')) return false;
      page = new DOMParser().parseFromString(await res.text(), 'text/html');
    } catch {
      return false;
    }
    const src = page.querySelector('script[type="module"][src]')?.getAttribute('src');
    if (!src || !page.getElementById('root')) return null;
    const root = document.importNode(page.getElementById('root'), true);
    const links = [...page.querySelectorAll('link')].map(l => document.importNode(l, true));
    const app = document.createElement('script');
    app.type = 'module';
    // A browser remembers for the page's whole life that a module's address failed. (The
    // app is one file, so no other file asks for it by its plain name.)
    app.src = starts === 0 ? src : `${src}?try=${starts}`;
    starts++;
    // One that hangs is not taken out and asked for again: it could come late, and start a second
    // JarvisOS. The page is loaded afresh, and only while the server answers.
    let over = false;
    let hung = setTimeout(async function afresh() {
      const up = await reached(AbortSignal.timeout(LIMIT_MS));
      if (over) return;
      if (up) window.location.reload();
      else hung = setTimeout(afresh, LATER_MS);
    }, AFRESH_MS);
    try {
      const styled = Promise.all(links.filter(l => l.rel === 'stylesheet').map(loaded));
      document.head.append(...links);
      document.body.append(root);
      await styled;
      const ran = loaded(app);
      document.head.append(app);
      await ran;
    } catch {
      for (const el of [...links, root, app]) el.remove();
      return false;
    } finally {
      over = true;
      clearTimeout(hung);
    }
    running = true;
    for (const el of document.querySelectorAll('body > main, body > template, link[href="/offline.css"]')) el.remove();
    return true;
  }

  function rest() {
    clearTimeout(timer);
    trying?.abort();
    timer = trying = null;
  }

  async function look() {
    if (starting) return;
    rest();
    if (document.visibilityState === 'hidden') return;
    const mine = trying = new AbortController();
    const limit = setTimeout(() => mine.abort(), LIMIT_MS);
    const up = await reached(mine.signal);
    clearTimeout(limit);
    if (trying !== mine) return; // a newer try, or out of view
    trying = null;
    if (up && window.location.pathname === '/offline.html') return window.location.replace('/');
    if (up && !again) {
      // The address is still the one that was being opened, its #tab too.
      // No next try is set: one landing on a slow load would start it over, for good.
      return window.location.reload();
    }
    if (up) {
      starting = true;
      const slow = setTimeout(showHelp, HELP_MS - (Date.now() - opened));
      const started = await startHere();
      starting = started === true;
      clearTimeout(slow);
      if (starting) return;
      if (started === null && Date.now() - opened >= AFRESH_MS) return window.location.reload();
    }
    const long = Date.now() - opened >= HELP_MS;
    if (long) showHelp();
    timer = setTimeout(look, long ? LATER_MS : EVERY_MS);
  }

  // Each of these ends the try under way; out of view, `look` then stops there.
  document.addEventListener('visibilitychange', look);
  window.addEventListener('pageshow', e => { if (e.persisted) look(); });
  window.addEventListener('online', look);
  // A notification tapped while this screen is open: go to its place once the page is back. The
  // same words as the page's own (src/orbit/pushApi.js); a reminder's mark is 16 letters and digits.
  const markOf = ref => (/^[0-9a-f]{16}$/.test(ref) ? `#reminder/${ref}` : null);
  navigator.serviceWorker?.addEventListener('message', e => {
    const hash = { 'open-chat': '#chat', 'open-feed': '#feed' }[e.data?.type] ?? (e.data?.type === 'open-question' ? '#question' : e.data?.type === 'open-reminder' ? markOf(e.data.ref) : null);
    if (hash && !running) window.location.replace(hash);
  });
  timer = setTimeout(look, EVERY_MS);

  // A fire drill (src/lib/orbit/fire-drill.js): before JarvisOS goes dark the page keeps the
  // drill's two times on the device, and this screen says from them what to do meanwhile. Read
  // once, never written. Anything that is not a drill still under way shows nothing, and so does
  // a browser with no storage: the plain screen. No time kept there is believed for longer than
  // ten minutes, and a minute after the drill's end the words go, with JarvisOS back or not.
  const DRILL_MAX_MS = 10 * 60_000;
  function drillOver() {
    drilling = false;
    // Neither is there any more once JarvisOS runs in this page.
    document.getElementById('drill')?.replaceChildren();
    document.querySelector('main')?.classList.remove('drill');
  }
  try {
    const d = JSON.parse(window.localStorage.getItem('jos-drill'));
    const now = Date.now();
    if (d && Number.isFinite(d.darkAt) && Number.isFinite(d.until) && d.until > d.darkAt && d.until - d.darkAt <= DRILL_MAX_MS && now >= d.darkAt - 60_000 && now < d.until) {
      const words = document.getElementById('drill-words').content.cloneNode(true);
      words.querySelector('.until').textContent = new Date(d.until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      document.getElementById('drill').append(words);
      document.querySelector('main').classList.add('drill');
      drilling = true;
      setTimeout(drillOver, d.until - now + 60_000);
    }
  } catch { /* no storage, or nothing kept: the plain screen */ }
})();
