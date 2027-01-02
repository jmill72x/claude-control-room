// What "Check this iPhone" measures, on the page itself (lib/orbit/device-check.js has the checks
// and their words). It looks and scrolls; it taps nothing, and while it runs nothing on the page
// can send anything but the check's own two requests (guard). What it reads of the page stays
// here: a result is a check's id, a whole number and a key from a fixed list.
import { EACH, PLACES, bad, isRaw, mayAsk, none, not, ok, overBy, points, readEnd, skip, settled, typing, SMALL_PX } from '../lib/orbit/device-check.js';
import { sendFailure } from '../lib/orbit/chat.js';
import { parseBuild } from '../lib/orbit/build.js';
import { sameKey } from '../lib/orbit/push.js';
import { pageBuild } from './buildWatch.js';
import * as push from './pushApi.js';

export const SCREEN_MS = 12_000;   // a screen that isn't there by then is not finished
const LOOK_MS = 60;
const STILL_MS = 400;              // quiet for this long: nothing asked for, nothing changed
const SHOW_MS = 700;               // each screen is up at least this long, so he sees what goes by
const LOOKED_MAX = 400;            // buttons tried on one screen
const CHAT_ROWS = 20;              // in Chat, those of the newest messages: further up it would load older ones
const OVERLAY = '.o-check';
const TAPS = 'button, a[href], input:not([type="hidden"]), select, textarea, summary, audio[controls], [role="button"], [role="menuitem"]';
// Where the page says something of its own. What someone wrote (a message, an item, a post) is
// never read, even inside one of these.
const OWN_WORDS = '[role="alert"], [role="status"], .o-note, .o-chat-sub, .o-chat-note, .o-chat-card-error, .o-chat-retry, .o-board-error, .o-feed-empty, .o-wait-asof';
const NOT_OWN = '.o-md, .o-feed-body, .o-card, .o-wcard, .o-chat-quote';
const BUSY = /^(?:Loading|Opening|Checking|Asking)\b[^.]*…$/;

const sleep = ms => new Promise(done => { setTimeout(done, ms); });
const frame = () => new Promise(done => { requestAnimationFrame(() => done()); });
const all = (root, sel) => [...root.querySelectorAll(sel)];

// ---- script errors, counted from the page's first moment (main.jsx) ----

let errors = 0;
const HARMLESS = /ResizeObserver loop/; // the browser put a measurement off; nothing failed
// One that a net caught (Net.jsx), which the window never hears of.
export const countError = () => { errors += 1; };
// `tell`: the page's report of one (lib/orbit/broke.js), which a harmless one has none of either. Counted but
// not reported, for no part of the page failed: a request or a sound that was cut off or not allowed, and
// an error in a script from elsewhere (a browser's extension), which the browser may name by "Script error." alone.
const CUT_OFF = ['AbortError', 'NotAllowedError'];
const isCutOff = reason => { try { return CUT_OFF.includes(reason?.name); } catch { return false; } };
function isElsewhere(e, own) {
  if (!e.filename) return !e.error && /^Script error\.?$/.test(String(e.message ?? ''));
  try { return new URL(e.filename, own).origin !== own; } catch { return false; }
}
export function watchErrors(tell, win = window) {
  win.addEventListener('error', e => { if (HARMLESS.test(String(e.message ?? ''))) return; errors += 1; if (!isElsewhere(e, win.location.origin)) tell('script', 'error', e.error); });
  win.addEventListener('unhandledrejection', e => { errors += 1; if (!isCutOff(e.reason)) tell('script', 'promise', e.reason); });
}

// ---- the guard ----

let guard = null; // while a check runs
export const checking = () => guard !== null;
function guardOn() {
  if (guard) return;
  const real = window.fetch;
  const g = { real, held: 0, pending: 0, last: performance.now(), bad: 0, net: 0, dropped: false };
  g.own = function fetch(input, init) {
    const url = typeof input === 'string' ? input : input?.url ?? String(input);
    const method = init?.method ?? (typeof input === 'object' ? input?.method : null) ?? 'GET';
    if (!mayAsk(method, url, window.location.origin)) {
      g.held += 1;
      return Promise.reject(new TypeError('held back while this device is checked'));
    }
    const asked = real.call(window, input, init);
    const { pathname } = new URL(url, window.location.origin);
    if (pathname.startsWith('/api/device-check/')) return asked;
    g.pending += 1;
    const done = () => { g.pending -= 1; g.last = performance.now(); };
    asked.then(res => { const end = readEnd(res.status, pathname); if (end !== 'ok') g[end] += 1; if (end === 'net') g.dropped = true; done(); }, err => {
      // One the page gave up itself, on its way to another screen, is no failure.
      if (err?.name !== 'AbortError') { g.net += 1; g.dropped = true; }
      done();
    });
    return asked;
  };
  window.fetch = g.own;
  guard = g;
}
function guardOff() {
  if (guard && window.fetch === guard.own) window.fetch = guard.real;
  guard = null;
}

// ---- looking ----

const overlay = () => document.querySelector(OVERLAY);
// The check's own cover takes no part in a measurement. In one go, so no tap can land between.
function seeThrough(work) {
  const el = overlay();
  el?.classList.add('o-check-through');
  try { return work(); } finally { el?.classList.remove('o-check-through'); }
}
const placeOf = el => (el ? PLACES.find(([sel]) => el.closest(sel))?.[1] ?? null : null);
// The place most of them are in.
function mostly(places) {
  const by = new Map();
  for (const p of places) if (p !== null) by.set(p, (by.get(p) ?? 0) + 1);
  return [...by].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
const shown = el => (typeof el.checkVisibility === 'function' ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : el.getClientRects().length > 0) && el.closest('[aria-hidden="true"], [inert]') === null;
const outside = el => el.closest(OVERLAY) === null;

// Whether something between the element and the page cuts off or scrolls what is too wide for it.
function cut(el) {
  for (let up = el.parentElement; up && up !== document.body && up !== document.documentElement; up = up.parentElement) if (getComputedStyle(up).overflowX !== 'visible') return true;
  return false;
}
function width(root) {
  const page = document.documentElement;
  const wide = page.clientWidth;
  let most = Math.max(0, page.scrollWidth - wide) > 1 ? page.scrollWidth - wide : 0;
  let where = null, found = 0;
  for (const el of all(root, '*')) {
    const box = el.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) continue;
    const over = overBy(box, wide);
    if (over <= found || !outside(el) || !shown(el) || cut(el)) continue;
    found = over;
    where = placeOf(el);
  }
  // A page scrolled or zoomed to the side by hand is not the page's doing.
  most = Math.max(most, found);
  return none(most, where);
}

// A finger's way to each button: the middle of the screen, as he would scroll it, then what is
// really there. One at the very end can't be brought to the middle, so what covers it stays.
function reach(el) {
  el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  const box = el.getClientRects()[0];
  if (!box) return { free: true };
  const label = el.labels?.[0] ?? null;
  for (const [i, [x, y]] of points(box, window.innerHeight).entries()) {
    const hit = document.elementFromPoint(x, y);
    if (hit === null) { if (i === 0) return { free: false, by: null }; continue; }
    if (el.contains(hit) || label?.contains(hit)) continue;
    return { free: false, by: placeOf(hit) };
  }
  return { free: true };
}
const tiny = el => {
  const box = (el.labels?.[0] ?? el).getBoundingClientRect();
  // A link in a line of words is as tall as the line, everywhere on the web.
  return !(el.tagName === 'A' && getComputedStyle(el).display === 'inline') && (box.height < SMALL_PX - 0.5 || box.width < SMALL_PX - 0.5);
};
function buttons(root, key) {
  let list = all(root, TAPS).filter(el => outside(el) && shown(el) && el.getBoundingClientRect().width > 1);
  if (key === 'chat') {
    const old = new Set(all(root, '.o-chat-list > li').slice(0, -CHAT_ROWS));
    list = list.filter(el => !old.has(el.closest('.o-chat-list > li')));
  }
  return list.slice(0, LOOKED_MAX);
}
async function covered(list, over) {
  const missed = [];
  for (let i = 0; i < list.length; i += 40) {
    if (over()) return null;
    seeThrough(() => { for (const el of list.slice(i, i + 40)) if (el.isConnected && !reach(el).free) missed.push(el); });
    await frame();
  }
  // Once more: a bar may have been on its way in or out.
  await frame(); await frame();
  const still = [];
  if (missed.length > 0) seeThrough(() => { for (const el of missed) { if (!el.isConnected) continue; const r = reach(el); if (!r.free) still.push(r.by); } });
  return none(still.length, mostly(still));
}
function rawWords(root) {
  const said = all(root, OWN_WORDS).filter(el => outside(el) && shown(el) && el.closest(NOT_OWN) === null);
  const own = el => { const copy = el.cloneNode(true); for (const x of all(copy, NOT_OWN)) x.remove(); return copy.textContent; };
  const wrong = said.filter(el => isRaw(own(el)));
  // One inside another is one line.
  return none(wrong.filter(el => !wrong.some(x => x !== el && el.contains(x))).length);
}

const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
const moving = () => (document.getAnimations?.() ?? []).filter(a => {
  const end = Number(a.effect?.getComputedTiming?.().endTime);
  return a.playState === 'running' && !(end < 300) && (!a.effect?.target || outside(a.effect.target));
}).length;

// ---- the screens ----

const HASH = { overview: '#overview', board: '#board', feed: '#feed', files: '#feed/files', chat: '#chat' };
const heading = (root, text) => all(root, '.o-feed-bar h2').some(h => h.textContent === text);
const UP = {
  settings: root => root.querySelector('.o-chat-sheet'),
  overview: root => root.querySelector('#o-wait'),
  board: root => root.querySelector('.o-board .o-lanes'),
  feed: root => heading(root, 'Feed'),
  files: root => heading(root, 'Files') || (all(root, '.o-chat-note p').some(p => p.textContent.startsWith('No folders are set up'))),
  // With its live line open: the thread alone could be an old one.
  chat: root => root.querySelector('.o-chat-composer') && !root.querySelector('.o-chat-banner-sub')
};
const page = () => document.getElementById('root');
const rootOf = key => (key === 'settings' ? document.querySelector('.o-chat-sheet') : page()) ?? page();
const busy = root => all(root, OWN_WORDS).some(el => outside(el) && BUSY.test(el.textContent.trim()));
const failedToDraw = root => root.querySelector('.o-crash') !== null || all(root, '.o-chat-note p').some(p => p.textContent.startsWith("Couldn't "));

let aside = {}; // what a screen's look finds for the checks made once
async function up(key, over) {
  const until = performance.now() + SCREEN_MS;
  const from = performance.now();
  while (!over()) {
    const root = page();
    const at = performance.now();
    // Not before it had its moment: the last screen's own failure is still up at first. A screen
    // may show a failure from earlier in the run, so a network that dropped at all is the reason.
    if (at - from >= SHOW_MS && guard.pending === 0 && failedToDraw(root)) return guard.dropped ? 'net' : 'broken';
    if (at - from >= SHOW_MS && UP[key](root) && !busy(root) && guard.pending === 0 && at - guard.last >= STILL_MS) return 'up';
    if (at > until) return guard?.net > 0 ? 'net' : 'slow';
    await sleep(LOOK_MS);
  }
  return 'over';
}

export async function screen(key, over) {
  const had = errors;
  guard.bad = 0;
  guard.net = 0;
  guard.last = performance.now();
  if (HASH[key] && window.location.hash !== HASH[key]) window.location.replace(HASH[key]);
  const how = await up(key, over);
  if (how === 'over') return null;
  const named = results => Object.fromEntries(EACH.map(c => [`${key}.${c}`, results[c]]));
  // The page's own requests and scripts, as they stand when the look is over.
  const behind = () => ({ errors: none(errors - had), reads: guard.bad > 0 ? bad(guard.bad) : guard.net > 0 ? not('net') : ok() });
  if (how !== 'up') {
    const left = not(how === 'broken' ? 'drawn' : how);
    const { errors: scripts, reads } = behind();
    return named({ opens: how === 'broken' ? bad() : left, width: left, covered: left, small: left, words: left, errors: scripts.s === 'bad' ? scripts : left, reads: reads.s === 'bad' ? reads : left });
  }
  const root = rootOf(key);
  if (calm()) aside.moving = Math.max(aside.moving ?? 0, moving());
  if (key === 'chat') aside.end = await newest(root, over);
  const wide = width(root);
  const words = rawWords(root);
  const list = buttons(root, key);
  const lost = await covered(list, over);
  if (lost === null || over()) return null;
  const small = list.filter(el => el.isConnected && tiny(el));
  window.scrollTo({ top: key === 'chat' ? document.documentElement.scrollHeight : 0, behavior: 'instant' });
  return named({ opens: ok(), width: wide, covered: lost, small: none(small.length, mostly(small.map(placeOf))), words, ...behind() });
}

// Chat opens at its newest message, and that message stands above the message box with all its
// buttons: one that failed has a line and two buttons more (12-22).
// The thread follows a line that grows (the one that says he is offline) up to a second later, so
// only one that stays under the box is wrong.
async function newest(root, over) {
  for (let i = 0; ; i++) {
    const last = all(root, '.o-chat-list > li').at(-1);
    const box = root.querySelector('.o-chat-bottom');
    if (!last || !box || last.classList.contains('o-chat-empty')) return skip('empty');
    const under = last.getBoundingClientRect().bottom - box.getBoundingClientRect().top;
    if (under <= 1) return ok();
    if (i >= 15 || over()) return bad(Math.ceil(under));
    await sleep(100);
  }
}

// ---- once ----

const within = (ms, work) => Promise.race([work, sleep(ms).then(() => { throw new Error('late'); })]);
// A part that throws or never answers is not finished; the others go on.
const measured = async work => { try { return await within(6000, work()); } catch { return not('net'); } };

async function newestBuild() {
  if (pageBuild === null) return skip('cannot');
  const res = await window.fetch('/build.json', { cache: 'no-store' });
  const served = parseBuild(res.headers.get('Content-Type'), await res.text());
  return served === null ? not('net') : none(served === pageBuild ? 0 : 1);
}
async function worker() {
  if (!('serviceWorker' in navigator)) return skip('cannot');
  const reg = await navigator.serviceWorker.getRegistration('/');
  for (let i = 0; i < 40 && reg && (reg.installing || reg.active?.state === 'activating'); i++) await sleep(100);
  if (reg?.installing) return not('slow');
  return none(reg?.active?.state === 'activated' && !reg.waiting ? 0 : 1);
}
// The three files the worker keeps for when no server is there (public/sw.js).
export const KEPT_CACHES = 'jos-unreachable-';
export const KEPT_FILES = Object.freeze(['/offline.html', '/offline.js', '/offline.css']);
export async function screenKept() {
  const name = (await caches.keys()).find(k => k.startsWith(KEPT_CACHES));
  if (name === undefined) return false;
  const kept = await caches.open(name);
  const files = await Promise.all(KEPT_FILES.map(f => kept.match(f)));
  return files.every(Boolean);
}
async function offline() {
  if (!('caches' in window) || !('serviceWorker' in navigator)) return skip('cannot');
  return none(await screenKept() ? 0 : 1);
}
// This browser's own error for a request that gets no answer, put through the words a failed
// message shows. The server answers with a redirect, and `redirect: 'error'` makes the browser
// throw what it throws for any broken request.
async function failedWords() {
  try { await window.fetch('/api/device-check/redirect', { cache: 'no-store', redirect: 'error' }); } catch (err) {
    const words = sendFailure(err, true);
    return none(isRaw(words) || words === String(err?.message ?? '') ? 1 : 0);
  }
  return not('net'); // it answered after all, so there was no error to put into words
}

// Whether a test one can be sent here, and if not, what its check is then.
let canPush = null;
const no = as => { canPush = { can: false, as }; };
async function notifications(phone) {
  no(not('net')); // until this device's subscription is known
  const support = push.support();
  if (support !== 'ok') { no(skip(support === 'home-screen' ? 'tab' : 'cannot')); return canPush.as; }
  let there = null;
  try { there = await push.pushKey(); } catch (err) { if (err?.status !== 503) throw err; }
  const sub = push.permission() === 'granted' ? await push.currentSubscription() : null;
  const on = there?.subscribed === true && sub !== null && sameKey(sub.options?.applicationServerKey, there.key);
  if (on) { canPush = { can: true }; return ok(); }
  no(skip('off'));
  // On a phone or a tablet they are how he hears of anything; on a Mac they may be off on purpose.
  return phone ? bad() : skip('off');
}
export async function alone(phone, over) {
  const out = { early: none(early) };
  for (const [id, work] of [['build', newestBuild], ['worker', worker], ['offline', offline], ['say', failedWords], ['notify', () => notifications(phone)]]) {
    out[id] = await measured(work);
    if (over()) return null;
  }
  return { ...out, motion: calm() ? none(aside.moving ?? 0) : skip('calm'), end: aside.end ?? not('drawn') };
}
export const notify = () => canPush;

// ---- typing ----

const seen = () => { const v = window.visualViewport; return { height: v?.height ?? window.innerHeight, offsetTop: v?.offsetTop ?? 0, scale: v?.scale ?? 1 }; };
const theBox = () => document.querySelector('.o-check-box');
let before = null;
// In the tap itself: a phone opens its keyboard for nothing later.
export function openBox() {
  before = seen();
  theBox()?.focus();
}
async function still(over, ms, fine = () => true) {
  const until = performance.now() + ms;
  let was = seen(), since = performance.now();
  while (!over() && performance.now() < until) {
    await sleep(LOOK_MS);
    const is = seen();
    if (Math.abs(is.height - was.height) > 1 || Math.abs(is.offsetTop - was.offsetTop) > 1) { was = is; since = performance.now(); }
    if (performance.now() - since >= STILL_MS && fine(is)) return;
  }
}
export async function typed(over, ms, must = false) {
  const box = theBox();
  if (!box) return null;
  const letter = await new Promise(done => {
    const end = got => { box.removeEventListener('input', hear); clearInterval(look); clearTimeout(late); done(got); };
    const hear = () => end(true);
    const look = setInterval(() => { if (over()) end(false); }, 100);
    const late = setTimeout(() => end(false), ms);
    box.addEventListener('input', hear);
  });
  if (!letter) return null;
  await still(over, 2000);
  if (over()) return null;
  const row = document.querySelector('.o-chat-composer-row').getBoundingClientRect();
  const got = typing({ box: row, seen: seen(), before, must });
  box.blur();
  await still(over, 2500, is => Math.abs(is.height - before.height) <= 2);
  return { ...got, back: settled({ seen: seen(), before, keyboard: got.keyboard }) };
}

// ---- a run's start and end ----

let early = 0;
export function begin() { early = errors; aside = {}; guardOn(); }
export const quiet = () => none(guard?.held ?? 0);
export function end() {
  guardOff();
  if (window.location.hash !== '#chat') window.location.replace('#chat');
}
