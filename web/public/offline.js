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
  // One question; the Mac asleep never answers at all. Longer than the pause between two, so a line on which an
  // answer takes longer than that still gets one through, and a question lost on the way holds up no later one.
  const TRY_MS = 30_000;
  // A real reload again, once the help has stood a minute: for a style or a script that never comes,
  // and for a page that can't be started here. Long, so that a slow line gets all of the app in.
  const AFRESH_MS = 120_000;
  const opened = Date.now();
  // Loaded by a reload, and still this screen: the server went away again, or the worker
  // can't reach it though this page can. A second reload could go round for good. (Asked in
  // two ways, the older one too: all of this rests on it.)
  const again = performance.getEntriesByType('navigation')[0]?.type === 'reload' || performance.navigation?.type === 1;
  let timer = null;
  const open = new Set(); // the questions still under way
  let starting = false; // and stays so once JarvisOS runs here
  let leaving = false; // the moment before the page loads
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
      const res = await fetch(window.location.href, { cache: 'no-store', signal: AbortSignal.timeout(TRY_MS) });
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
      const up = await reached(AbortSignal.timeout(TRY_MS));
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
    timer = null;
    for (const one of open) one.abort();
    open.clear();
  }

  // The next question goes out on time whether or not this one is answered: the first answer counts.
  function next() {
    const long = Date.now() - opened >= HELP_MS;
    if (long) showHelp();
    timer = setTimeout(look, long ? LATER_MS : EVERY_MS);
  }

  // The worker is told that the server answered, so that it gives the load its time (sw.js, PATIENT), and the
  // page loads once it has that: the word and the load come to it by different ways. One that says nothing is not waited for.
  const TOLD_MS = 1_000;
  async function load(go) {
    leaving = true;
    await new Promise(ok => {
      const worker = navigator.serviceWorker?.controller;
      if (!worker) return ok();
      const limit = setTimeout(ok, TOLD_MS);
      const done = () => { clearTimeout(limit); ok(); };
      try {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = done;
        worker.postMessage({ type: 'server-answered' }, [port2]);
      } catch { done(); } // the word is a help, and never stands in the load's way
    });
    leaving = false;
    go();
  }

  async function look() {
    next();
    if (document.visibilityState === 'hidden') return;
    const mine = new AbortController();
    open.add(mine);
    const limit = setTimeout(() => mine.abort(), TRY_MS);
    const up = await reached(mine.signal);
    clearTimeout(limit);
    if (!open.delete(mine)) return; // another was answered first, or out of view
    if (!up) return;
    rest();
    // No next question is set where the page loads: one landing on a slow load would start it over, for good.
    if (window.location.pathname === '/offline.html' || isDown()) return load(() => window.location.replace('/'));
    // The address is still the one that was being opened, its #tab too.
    if (!again) return load(() => window.location.reload());
    starting = true;
    const slow = setTimeout(showHelp, HELP_MS - (Date.now() - opened));
    const started = await startHere();
    starting = started === true;
    clearTimeout(slow);
    if (starting) return;
    if (started === null && Date.now() - opened >= AFRESH_MS) return load(() => window.location.reload());
    next();
  }

  // Each of these ends the questions under way, which went out over a line that may be gone, and asks anew. Out of
  // view nothing is asked, but the time still runs: should the browser not say that the screen is back, the next one asks.
  function anew() {
    if (starting || leaving) return;
    rest();
    look();
  }
  document.addEventListener('visibilitychange', anew);
  window.addEventListener('pageshow', e => { if (e.persisted) anew(); });
  window.addEventListener('online', anew);

  // An alert that the Mac or JarvisOS is down opens the address #down/ and one of these words
  // (docs/readme/when-jarvisos-is-down.md), and the screen then says what is wrong: fixed words, each
  // in a <template> of offline.html. For any other word it says that something is, and nothing of the address is
  // ever shown. Another address of the page's own leaves what is said as it is.
  const KINDS = ['off', 'unlock', 'login', 'page'];
  const isDown = () => window.location.hash.startsWith('#down/');
  function say() {
    const words = document.getElementById('words');
    if (!words || !isDown()) return; // JarvisOS runs here by now, or an opening like any other
    const kind = KINDS.find(k => window.location.hash === `#down/${k}`) ?? 'other';
    words.replaceChildren(document.getElementById(`down-${kind}`).content.cloneNode(true));
  }
  window.addEventListener('hashchange', say);
  say();
  // A notification tapped while this screen is open: go to its place once the page is back. The
  // same words as the page's own (src/orbit/pushApi.js), and the same shapes of address (src/lib/orbit/page.js):
  // a mark is 16 letters and digits.
  const markOf = (place, ref) => (/^[0-9a-f]{16}$/.test(ref) ? `#${place}/${ref}` : null);
  const downOf = at => (/^#down\/[a-z]{1,12}$/.test(at) ? at : null);
  const bellOf = at => (/^#(?:overview|board\/[0-9a-z-]{8,40})$/.test(at) ? at : null);
  const messageOf = at => (/^#chat\/\d{1,15}\/m_[a-z0-9]{6,24}$/.test(at) ? at : null);
  const postOf = at => (/^#feed\/post\/[0-9a-f]{16}(?:-[1-9]\d{0,3})?$/.test(at) ? at : null);
  navigator.serviceWorker?.addEventListener('message', e => {
    const hash = (e.data?.type === 'open-feed' ? postOf(e.data.at) : null) ?? { 'open-chat': '#chat', 'open-feed': '#feed' }[e.data?.type] ?? (e.data?.type === 'open-question' ? '#question' : e.data?.type === 'open-reminder' ? markOf('reminder', e.data.ref) : e.data?.type === 'open-check' ? markOf('check', e.data.ref) : e.data?.type === 'open-bell' ? bellOf(e.data.at) : e.data?.type === 'open-down' ? downOf(e.data.at) : e.data?.type === 'open-message' ? messageOf(e.data.at) : null);
    if (hash && !running) window.location.replace(hash);
  });
  anew();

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
