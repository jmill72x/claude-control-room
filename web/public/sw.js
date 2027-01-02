// The Control Room's service worker: Web Push for the chat (jarvis-os-chat-spec.md, §3),
// and one fixed screen for when a page opening reaches no server (at the end of this file).
// It keeps no page, no asset and no /api answer, on purpose: a cached page is how an
// old board tab once saved over a newer board, so every request keeps going to the server.
//
// The server sends Declarative Web Push JSON ({web_push: 8030, notification:
// {title, body, navigate, app_badge}}), with generic text only. iOS 18.4 and later
// can show that without this file; before 18.4, and in other browsers, this push
// handler shows it, and it must always show something (userVisibleOnly), so a
// payload it can't read still becomes a plain "Jarvis" notification.
const FALLBACK = { title: 'Jarvis', body: 'New message', navigate: '/#chat', app_badge: 1 };

function readPayload(data) {
  try {
    const n = data?.json()?.notification;
    if (n && typeof n === 'object') return { ...FALLBACK, ...n };
  } catch { /* not JSON: the fallback */ }
  return FALLBACK;
}

// The notification's tag: a local script's alert (its title starts "Local alert",
// server/lib/chat-push.mjs) has its own, so it never takes the approval's place or
// the chat's; a project's alert brings one of its own, in a fixed shape, so no alert takes
// another's place (server/lib/project-alerts.mjs); an approval is the server's own line under the title "Jarvis", and so is
// an approval reminder (server/lib/approval-wait.mjs: its body ends with REMINDER_TAIL).
const REMINDER_TAIL = ' on an approval card.';
// Its re-send's line (server/lib/repush.mjs, REPUSH_BODIES).
const RESENT = 'An approval card is still waiting';
// An approval that says what its card is (server/lib/card-line.mjs, pushWords; NEXT §187):
// one of its fixed openings, still under the title "Jarvis".
// (With NEXT §205 also what a card is called: the start of an agent, a landing.)
const CARD_PUSH = /^(?:Only reads\. |Changes something: |Can't tell from here what it does\. |Starts an agent\. |Starts one agent: |Lands and pushes a commit\. |\d{1,2} approvals wait\.)/;
// Its tag, when it says which cards it tells of (server/lib/card-notices.mjs): a hash each, so one
// card's notification never takes another's place, and the page can clear it once they are over.
const CARD_TAG = /^jos-approval(?:-[0-9a-f]{16}){1,8}$/;
const PROJECT_TAG = /^jos-project-[0-9a-f]{16}$/;
// A reminder's (chat-push.mjs, remind): one each, and its last part is where a tap goes.
const REMIND_TAG = /^jos-remind-([0-9a-f]{16})$/;
// The question of the day's: one tag, so today's takes the place of one still there.
const QUESTION_TAG = 'jos-question';
// A test notification of the device check's (chat-push.mjs, checkPush): one each, and its last
// part is how the check knows that this one was tapped.
const CHECK_TAG = /^jos-check-([0-9a-f]{16})$/;
// The end of something he set a bell on (chat-push.mjs, bell): one each. A tap opens the Overview or
// the board item, the one address here that comes with the push: these two shapes of it alone.
const BELL_TAG = /^jos-bell-([0-9a-f]{16})$/;
const BELL_AT = /^#(?:overview|board\/[0-9a-z-]{8,40})$/;
function bellAt(address) {
  try {
    const { hash } = new URL(String(address), self.location.origin);
    if (BELL_AT.test(hash)) return hash;
  } catch { /* no address: the Overview */ }
  return '#overview';
}
// Something that has waited a day (chat-push.mjs, waited): one tag, so a later one takes its place.
// A tap opens the Overview, as a bell's does.
const WAITED_TAG = 'jos-waited';
// Something is wrong with the Mac or JarvisOS itself, told by a machine beside it
// (docs/readme/when-jarvisos-is-down.md). A tap opens an address that says which: one short word after
// #down/, and offline.js has the words for the ones it knows.
const DOWN_TAG = 'jos-down';
const DOWN_AT = /^#down\/[a-z]{1,12}$/;
function downAt(address) {
  try {
    const { hash } = new URL(String(address), self.location.origin);
    if (DOWN_AT.test(hash)) return hash;
  } catch { /* no address: the Overview */ }
  return '#overview'; // it is back
}
// An alert that comes without a sound at night (server/lib/quiet-night.mjs) and brings no tag has one of its own:
// a push that takes another's place makes no sound, so a later alert that must be heard never takes this one's.
const ownTag = n => (n.silent === true ? { 'jos-local': 'jos-local-quiet', 'jos-chat': 'jos-chat-quiet' }[tagFor(n)] ?? tagFor(n) : tagFor(n));
const toOverview = tag => BELL_TAG.test(String(tag)) || tag === WAITED_TAG;
// The list of builds that are ready to land (server/lib/landing-push.mjs): one each, so that the page can
// clear it once the list is over.
const LANDING_TAG = /^jos-landings-[0-9a-f]{16}$/;
// An alert about a message of Jarvis's opens the Chat at the newest one, for others may have come since. An
// approval's opens the Chat where he stands: its card is over the message box.
const CHAT_NEW = '#chat/new';
// The post of the Feed that an alert is about (server/lib/feed-post.mjs). Nothing but that very shape of
// address, on this site, goes through: null for anything else.
const POST_AT = /^#feed\/post\/[0-9a-f]{16}(?:-[1-9]\d{0,3})?$/;
function postAt(address) {
  try {
    const { href, hash } = new URL(String(address), self.location.origin);
    if (POST_AT.test(hash) && href === `${self.location.origin}/${hash}`) return hash;
  } catch { /* no address: no post */ }
  return null;
}
function tagFor(n) {
  if (typeof n.tag === 'string' && (LANDING_TAG.test(n.tag) || BELL_TAG.test(n.tag) || PROJECT_TAG.test(n.tag) || REMIND_TAG.test(n.tag) || CHECK_TAG.test(n.tag) || n.tag === QUESTION_TAG || n.tag === WAITED_TAG || n.tag === DOWN_TAG)) return n.tag;
  const title = String(n.title || '');
  if (title === 'Local alert' || title.startsWith('Local alert: ')) return 'jos-local';
  const body = String(n.body || '');
  return title === 'Jarvis' && (body === 'Jarvis needs an approval' || body === RESENT || body.includes(REMINDER_TAIL) || CARD_PUSH.test(body)) ? (typeof n.tag === 'string' && CARD_TAG.test(n.tag) ? n.tag : 'jos-approval') : 'jos-chat';
}

// Only this site's own #chat, or its #feed for a project's alert, whatever a payload says. An alert that the
// Feed has (a project's, or the server's own, which has no tag) opens there at its post.
function urlFor(tag, address) {
  if (tag === WAITED_TAG) return new URL('/#overview', self.location.origin).href;
  if (tag === DOWN_TAG) return new URL(`/${downAt(address)}`, self.location.origin).href;
  if (BELL_TAG.test(String(tag))) return new URL(`/${bellAt(address)}`, self.location.origin).href;
  if (LANDING_TAG.test(String(tag))) return new URL(`/${CHAT_NEW}`, self.location.origin).href;
  const ref = REMIND_TAG.exec(String(tag))?.[1];
  if (ref) return new URL(`/#reminder/${ref}`, self.location.origin).href;
  const check = CHECK_TAG.exec(String(tag))?.[1];
  if (check) return new URL(`/#check/${check}`, self.location.origin).href;
  if (tag === QUESTION_TAG) return new URL('/#question', self.location.origin).href;
  const post = PROJECT_TAG.test(String(tag)) || tag === 'jos-chat' || tag === 'jos-chat-quiet' ? postAt(address) : null;
  if (post) return new URL(`/${post}`, self.location.origin).href;
  const message = (tag === 'jos-chat' || tag === 'jos-chat-quiet') && String(address).endsWith(`/${CHAT_NEW}`);
  return new URL(PROJECT_TAG.test(String(tag)) ? '/#feed' : message ? `/${CHAT_NEW}` : '/#chat', self.location.origin).href;
}

self.addEventListener('install', event => {
  self.skipWaiting();
  if (SCREEN_ON) event.waitUntil(newScreen());
});
self.addEventListener('activate', event => {
  event.waitUntil(Promise.all([self.clients.claim(), within(3_000, dropOldScreens()).catch(() => {})]));
});

self.addEventListener('push', event => {
  const n = readPayload(event.data);
  const tag = ownTag(n);
  const shown = self.registration.showNotification(String(n.title || 'Jarvis'), {
    body: String(n.body || ''),
    tag,
    ...(n.silent === true ? { silent: true } : {}),
    // An approval or its reminder that takes an older one's place still sounds (board
    // e7427be1): a second card 18 s after the first must not land silently. So does a
    // project's alert that comes round again after its ten minutes.
    ...(tag === 'jos-approval' || CARD_TAG.test(tag) || tag === QUESTION_TAG || tag === DOWN_TAG || PROJECT_TAG.test(tag) ? { renotify: true } : {}),
    data: { url: urlFor(tag, n.navigate) }
  });
  // The check's test is no news, and a bell's end or a Mac that is off no message, so they leave the badge as it is.
  const badge = tag !== DOWN_TAG && !CHECK_TAG.test(tag) && !toOverview(tag) && typeof self.navigator?.setAppBadge === 'function' ? self.navigator.setAppBadge(Number(n.app_badge) || 1).catch(() => {}) : Promise.resolve();
  event.waitUntil(Promise.all([shown, badge]));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = urlFor(event.notification.tag, event.notification.data?.url);
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of all) {
      if (new URL(client.url).origin !== self.location.origin) continue;
      // An open page: bring it forward and let it switch to the Chat or Feed tab.
      const ref = REMIND_TAG.exec(String(event.notification.tag))?.[1];
      const check = CHECK_TAG.exec(String(event.notification.tag))?.[1];
      const { hash } = new URL(url);
      client.postMessage(DOWN_AT.test(hash) ? { type: 'open-down', at: hash } : hash === CHAT_NEW ? { type: 'open-chat', at: hash } : event.notification.tag === DOWN_TAG ? { type: 'open-bell', at: hash } : toOverview(event.notification.tag) ? { type: 'open-bell', at: new URL(url).hash } : ref ? { type: 'open-reminder', ref } : check ? { type: 'open-check', ref: check } : POST_AT.test(hash) ? { type: 'open-feed', at: hash } : { type: url.endsWith('#feed') ? 'open-feed' : url.endsWith('#question') ? 'open-question' : 'open-chat' });
      if ('focus' in client) return client.focus();
      return undefined;
    }
    return self.clients.openWindow(url);
  })());
});

// ---- the one screen for when JarvisOS can't be reached (NEXT.md §172) ----
//
// A page opening that reaches no server gets offline.html in place of the browser's error.
// Nothing else is ever answered here: the app, its assets and /api always go to the server,
// and an answer of the server's own, an error too, is passed on as it came.
//
// THE WAY BACK: set SCREEN_ON to false and build the page. The next worker then has no
// fetch handler at all, takes over at once and deletes the kept screen (README, "When
// JarvisOS can't be reached").
const SCREEN_ON = true;

// The screen's three files by their SHA-256 (web/test/orbit-unreachable.test.js prints the
// new ones when a file changes). Only these exact bytes are ever kept or shown: the server
// answers a missing file with the app's own page, which must never end up here.
const SCREEN_FILES = {
  '/offline.html': '05a5fd6a485c36d1edc80bfe1fe4f3939f065286a3b6b4dcbd867a68c16aac37',
  '/offline.js': '43c1182bbcf574739108ae5aa7415e11c89e576161c5febfa33267957105fb6c',
  '/offline.css': 'af45abd40387314df36e0287605997a49a9c5ef9254f6700c2bb424812a36d85'
};
const SCREEN_CACHES = 'jos-unreachable-';
const SCREEN_CACHE = SCREEN_CACHES + Object.values(SCREEN_FILES).map(h => h.slice(0, 8)).join('-');

// The headers they are shown with, written here so that a kept copy can't carry old ones: the
// page's own policy and types (server/lib/static.mjs; a test holds them equal).
const SCREEN_POLICY = "default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
const SCREEN_TYPES = { '/offline.html': 'text/html', '/offline.js': 'text/javascript', '/offline.css': 'text/css' };

// Cache Storage that never answers must hold up nothing: not a page opening, not a new worker.
class TooLong extends Error {}
const within = (ms, work) => {
  let timer;
  const late = new Promise((_, no) => { timer = setTimeout(() => no(new TooLong('took too long')), ms); });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
};

// One of the three as a new answer, or null unless it is whole and came from this server
// (every answer of its own carries a policy).
async function screenFile(path, res) {
  if (res?.status !== 200 || !res.headers.has('Content-Security-Policy')) return null;
  const body = await res.arrayBuffer();
  const hash = Array.from(new Uint8Array(await self.crypto.subtle.digest('SHA-256', body)), b => b.toString(16).padStart(2, '0')).join('');
  if (hash !== SCREEN_FILES[path]) return null;
  return new Response(body, {
    headers: { 'Content-Type': SCREEN_TYPES[path], 'Content-Security-Policy': SCREEN_POLICY, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' }
  });
}

// Fetch whichever of the three isn't kept, or isn't whole: at install, and after each page
// opening, so a missing or broken copy mends itself.
async function keepScreen() {
  const cache = await caches.open(SCREEN_CACHE);
  await Promise.all(Object.keys(SCREEN_FILES).map(async path => {
    if (await screenFile(path, await cache.match(path))) return;
    const fresh = await screenFile(path, await fetch(path, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(10_000) }));
    if (fresh) await cache.put(path, fresh);
  }));
}

// At install. A worker without its screen still takes over, and still shows pushes, but not over
// one that has an older screen: taking over deletes that one, and a device whose worker reaches no
// server would then get the browser's error at every opening, with the server up too. So this
// install fails, the older worker stays with its screen, and the browser tries again at the next
// opening. A store that can't be read counts as none, so it holds up no new worker.
async function newScreen() {
  const older = await within(3_000, olderScreen()).catch(() => false);
  await within(15_000, keepScreen()).catch(() => {});
  if (older && !(await within(3_000, kept('/offline.html')).catch(() => null))) throw new Error('no new screen yet: the older one stays');
}

// Whether another version's screen is kept, all three files of it.
async function olderScreen() {
  for (const name of await caches.keys()) {
    if (!name.startsWith(SCREEN_CACHES) || name === SCREEN_CACHE) continue;
    const cache = await caches.open(name);
    const files = await Promise.all(Object.keys(SCREEN_FILES).map(path => cache.match(path)));
    if (files.every(Boolean)) return true;
  }
  return false;
}

// One of the three from the kept copy, or null: all three must be whole, since the screen
// without its script would never open JarvisOS again.
async function kept(path) {
  const cache = await caches.open(SCREEN_CACHE);
  const files = Object.keys(SCREEN_FILES);
  const whole = await Promise.all(files.map(async p => screenFile(p, await cache.match(p))));
  return whole.every(Boolean) ? whole[files.indexOf(path)] : null;
}

async function dropOldScreens() {
  for (const name of await caches.keys()) {
    if (name.startsWith(SCREEN_CACHES) && !(SCREEN_ON && name === SCREEN_CACHE)) await caches.delete(name);
  }
}

// While the server is down or restarting, Tailscale Serve still answers for it: an empty
// 502. Every answer of the server's own carries a policy header (setBaseHeaders in
// server/lib/static.mjs), so a 502 without one never came from it.
const fromProxy = res => res.status === 502 && !res.headers.has('Content-Security-Policy');

// A Mac that is off or asleep takes no call and refuses none, so such an opening would stay blank until the
// browser gives up. The screen comes after eight seconds instead. A slow page is no reason for it: only one of
// which not even the first line came (the headers; what comes after them has no limit), and then only when a
// small file, asked for beside it, brought no answer of the server's own either. With such an answer the page
// is waited for. Eight, because a phone that is waking may lose the first word to the Mac, and Tailscale's WireGuard
// says it again only after 5 to 5.33 s. A line slower than that sees the screen for a moment and loses nothing by
// it: the screen asks at once and keeps its questions open (offline.js, TRY_MS).
const SOON = { ask: 3_000, answer: 5_000 }; // the second is begun only after the first, so a phone that slept on the way counts nobody out by its clock
// An opening right after the server answered: its page is waited for far longer, or a slow line would go
// from the screen to the screen. WebKit gives up on this worker 70 s after an opening began, and ends in its own
// error, so 60 s leave the rest for the worker's own start and the kept copy (3 s).
const PATIENT = { ask: 45_000, answer: 15_000 };

// The page that is about to load an address again says so just before (offline.js; src/orbit/buildWatch.js),
// because WebKit doesn't tell a worker which opening is a reload. It counts for one opening, and not for
// long. A worker that was stopped in between has forgotten it: then the screen comes once more, and
// starts JarvisOS where it is.
const ANSWERED_MS = 10_000;
let answeredAt = null;
function waitFor() {
  const fresh = answeredAt !== null && Math.abs(Date.now() - answeredAt) < ANSWERED_MS;
  answeredAt = null;
  return fresh ? PATIENT : SOON;
}

const serverAnswers = ms => fetch('/build.json', { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(ms) })
  .then(res => res.headers.has('Content-Security-Policy'));

// Whether nobody is there to answer `page`, an opening already asked for. It answers no as soon as the page
// comes, and fails when the page's own request does.
async function nobodyThere(page, { ask, answer }) {
  const waited = ms => within(ms, page).then(() => false, err => { if (err instanceof TooLong) return true; throw err; });
  if (!await waited(ask)) return false;
  // The page may still come in this time too, and then it is what opens.
  const answers = serverAnswers(answer).catch(() => false);
  return await waited(answer) && !await within(1_000, answers).catch(() => false);
}

const keptScreen = () => within(3_000, kept('/offline.html')).catch(() => null);

// An alert's address (DOWN_TAG, above) gets the screen at once, whatever the server does: it says what is
// wrong, and opens JarvisOS as soon as that answers. Without a whole screen it is an opening like any other.
const forDown = url => url.pathname === '/' && url.hash.startsWith('#down/');

async function openPage(request, url) {
  if (forDown(url)) {
    const screen = await keptScreen();
    if (screen) return screen;
  }
  const wait = waitFor();
  const page = fetch(request);
  let res = null;
  let failed = null;
  let nobody = false;
  try {
    nobody = await nobodyThere(page, wait);
    if (!nobody) res = await page;
  } catch (err) { failed = err; }
  if (res && !fromProxy(res)) return res;
  const screen = await keptScreen();
  if (nobody) {
    if (!screen) return page; // no screen: waited for as long as the browser will, as without this
    page.then(late => late.body?.cancel()).catch(() => {}); // nobody reads one that comes after the screen
  }
  if (!screen && failed) throw failed; // no screen: the browser's own error, as without this
  return screen ?? res;
}

function onFetch(event) {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return;
    const opening = openPage(request, url);
    event.respondWith(opening);
    event.waitUntil(opening.then(() => within(15_000, keepScreen())).catch(() => {}));
  } else if (url.pathname === '/offline.js' || url.pathname === '/offline.css') {
    // The screen's own script and style, which it asks for when no server is there. No page
    // opening waits on them, and without its script the screen would never try again: a longer limit.
    event.respondWith(within(15_000, kept(url.pathname)).catch(() => null).then(res => res ?? fetch(request)));
  }
}
if (SCREEN_ON) {
  self.addEventListener('fetch', onFetch);
  // The page loads only after this receipt: its word and its load come by different ways, and the load could be first.
  self.addEventListener('message', event => {
    if (event.data?.type !== 'server-answered') return;
    answeredAt = Date.now();
    event.ports?.[0]?.postMessage('noted');
  });
}
