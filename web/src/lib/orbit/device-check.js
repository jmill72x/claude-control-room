// "Check this iPhone" ("single pane" build 30; NEXT §186): the list of what a device measures
// about JarvisOS itself, each check's plain words, and what the result says. Plain data and
// functions, checked by web/test/orbit-device-check.test.js. The run is check-run.js, the
// measuring orbit/checkPage.js, the screen orbit/DeviceCheck.jsx.
//
// A check ends in one of four ways, and only one of them is a pass:
//   ok    measured on this device just now, and right
//   bad   measured, and not right: `n` is a number of it, `w` where (WHERE)
//   not   not finished: too slow, left, stopped, passed over. Never counted as fine.
//   skip  this device can't be asked that, and `w` says why. Named, and in no total.
//
// What leaves the page is ids from this list, whole numbers and keys from these lists (`report`),
// and the server takes no other (server/lib/device-check-text.mjs, which holds the same lists and
// words; a server test keeps the two equal).

export const SCREENS = Object.freeze([
  ['settings', 'Chat settings'], ['overview', 'Overview'], ['board', 'Board'], ['feed', 'Feed'], ['files', 'Files'], ['chat', 'Chat']
]);
// On every screen.
export const EACH = Object.freeze(['opens', 'width', 'covered', 'small', 'words', 'errors', 'reads']);
// Once.
export const ALONE = Object.freeze(['early', 'build', 'worker', 'offline', 'say', 'quiet', 'motion', 'end', 'type', 'keyboard', 'zoom', 'back', 'notify', 'push']);
export const CHECKS = Object.freeze([...SCREENS.flatMap(([s]) => EACH.map(c => `${s}.${c}`)), ...ALONE]);

// A finger's least: WCAG 2.2's 24 px (2.5.8). Most buttons here are made 44.
export const SMALL_PX = 24;

// Where something is, or what lies over it: the first of these the element is inside.
export const PLACES = Object.freeze([
  ['.o-tabs', 'tabs'], ['.o-chat-bottom', 'box'], ['.o-chat-banner', 'banner'], ['.o-chat-row', 'message'], ['.o-chat-notice', 'notice'],
  ['.o-backup', 'backup'], ['.o-check-row', 'check'], ['.o-chat-keys', 'keys'], ['.o-chat-sheet', 'settings'], ['.o-band', 'top'],
  ['.o-wait', 'needs'], ['.o-morning', 'morning'], ['.o-since', 'since'], ['.o-limits', 'usage'], ['.o-agents', 'agents'], ['.o-schedule', 'schedule'],
  ['.o-loops', 'loops'], ['.o-heads', 'heads'], ['.o-controls', 'controls'], ['.o-lanes', 'lanes'], ['.o-feed-filters', 'filters'],
  ['.o-feed-card', 'post'], ['.o-paper-row', 'file']
]);
export const WHERE = Object.freeze({
  tabs: 'the tabs', box: 'the message box', banner: "the chat's status line", message: 'a message', notice: 'a notice in the chat',
  backup: 'If JarvisOS is down', check: 'the check itself', keys: 'the Shortcut keys', settings: 'the settings', top: 'the top of the page',
  needs: 'Needs you', morning: 'This morning', since: 'Since you were last here', usage: 'Usage', agents: 'the agents', schedule: "Today's schedule",
  loops: 'Loops', heads: 'Heads up', controls: "the board's filters", lanes: "the board's lanes", filters: "the Feed's filters",
  post: 'a post', file: 'a file',
  // For the notification alone: how it went wrong.
  none: 'it did not come', refused: 'it could not be sent', elsewhere: 'its tap opened something else'
});
// Why a check is not finished, and why one was not asked of this device.
export const NOT = Object.freeze({
  slow: 'it took too long', net: 'the network dropped', hidden: 'JarvisOS left the screen', stopped: 'the check was stopped', closed: 'the page closed or loaded again', skipped: 'it was passed over', drawn: 'its screen did not come up', unseen: 'the page could not measure the keyboard'
});
export const SKIP = Object.freeze({
  tab: 'it works only in the app on the Home Screen', cannot: "this browser can't", off: 'notifications are off here', calm: 'Reduce Motion is off here',
  keys: 'no keyboard came up on the screen', empty: 'there was nothing there to measure'
});

const s = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
// What is wrong, for him and for Jarvis alike. `n` a whole number, `w` a key of WHERE or null.
export const BAD = Object.freeze({
  opens: () => 'it could not be drawn',
  width: (n, w) => `something is ${n} px wider than the screen${w ? `, in ${WHERE[w]}` : ''}`,
  covered: (n, w) => `${s(n, 'button')} can't be tapped, with ${w ? WHERE[w] : 'something'} over ${n === 1 ? 'it' : 'them'}`,
  small: (n, w) => `${s(n, 'button')} smaller than ${SMALL_PX} px${w ? `, in ${WHERE[w]}` : ''}`,
  words: n => `${s(n, 'line')} in the browser's own error words`,
  errors: n => s(n, 'script error'),
  reads: n => `${s(n, 'request')} refused or failed on the Mac mini`,
  early: n => `${s(n, 'script error')} before the check began`,
  build: () => 'this page is older than the one JarvisOS serves now',
  worker: () => 'the part that shows notifications is missing or out of date',
  offline: () => "the screen for when JarvisOS can't be reached is not kept here",
  say: () => "a message that fails would show the browser's own error words",
  quiet: n => `the page tried ${s(n, 'time')} to send something, and was held back`,
  motion: n => `${s(n, 'thing')} still moving with Reduce Motion on`,
  end: n => `the newest message is ${n} px under the message box`,
  type: () => 'a typed letter did not reach the box',
  keyboard: n => `the message box is ${n} px under the keyboard`,
  zoom: n => `the page grew to ${n}% when the keyboard came up`,
  back: n => `the page stayed ${n} px out of place after the keyboard closed`,
  notify: () => 'notifications are off for this device',
  push: (n, w) => WHERE[w] ?? WHERE.none
});
// Each check by name, for a list of what was not measured.
export const NAMES = Object.freeze({
  opens: 'comes up', width: 'fits the screen', covered: 'every button can be tapped', small: 'button sizes', words: 'error words', errors: 'script errors', reads: 'its requests',
  early: 'script errors before the check', build: 'the newest page', worker: 'the part that shows notifications', offline: "the screen for when JarvisOS can't be reached",
  say: 'the words of a failed message', quiet: 'nothing sent', motion: 'Reduce Motion', end: 'the newest message over the message box', type: 'a typed letter',
  keyboard: 'the message box over the keyboard', zoom: 'no zoom while typing', back: 'the page after the keyboard closes', notify: 'notifications on', push: 'the test notification'
});

const split = id => { const [a, b] = String(id).split('.'); return b === undefined ? { screen: null, check: a } : { screen: SCREENS.find(([k]) => k === a)?.[1] ?? null, check: b }; };
const upper = t => t.charAt(0).toUpperCase() + t.slice(1);
export const nameOf = id => { const { screen, check } = split(id); return screen ? `${screen}: ${NAMES[check]}` : upper(NAMES[check]); };
export function badLine(id, { n = 0, w = null } = {}) {
  const { screen, check } = split(id);
  if (check === 'push') return `The test notification: ${BAD.push(n, w)}`;
  const words = BAD[check](n, w);
  return screen ? `${screen}: ${words}` : upper(words);
}

// ---- results ----

export const N_MAX = 9999;
const whole = n => Math.min(N_MAX, Math.max(0, Math.round(Number.isFinite(n) ? n : 0)));
export const ok = () => ({ s: 'ok' });
export const bad = (n = 1, w = null) => ({ s: 'bad', n: Math.max(1, whole(n)), w: w !== null && Object.hasOwn(WHERE, w) ? w : null });
export const not = w => ({ s: 'not', w: Object.hasOwn(NOT, w) ? w : 'stopped' });
export const skip = w => ({ s: 'skip', w: Object.hasOwn(SKIP, w) ? w : 'cannot' });
// n wrong things: none is a pass.
export const none = (n, w = null) => (n > 0 ? bad(n, w) : ok());

export function cleanResult(r) {
  if (r === null || typeof r !== 'object') return null;
  if (r.s === 'ok') return ok();
  if (r.s === 'bad') return bad(r.n, typeof r.w === 'string' ? r.w : null);
  if (r.s === 'not' && Object.hasOwn(NOT, r.w)) return not(r.w);
  if (r.s === 'skip' && Object.hasOwn(SKIP, r.w)) return skip(r.w);
  return null;
}
// Every check of the list has a result: one that was never measured is not finished, and why.
export function completed(results, why) {
  return Object.fromEntries(CHECKS.map(id => [id, cleanResult(results?.[id]) ?? not(why)]));
}

export function totals(results) {
  const by = kind => CHECKS.filter(id => results?.[id]?.s === kind);
  const fine = by('ok'), wrong = by('bad'), left = by('not'), skipped = by('skip');
  return { fine: fine.length, wrong, left, skipped, asked: fine.length + wrong.length + left.length, measured: fine.length + wrong.length, finished: left.length === 0 };
}

// The result's first line. Anything not finished is said first, and nothing is called fine then.
export function headline(results) {
  const t = totals(results);
  if (!t.finished) return { tone: 'open', title: 'Not finished', line: `${t.measured} of ${t.asked} measured${t.wrong.length > 0 ? `, and ${t.wrong.length} of them not right` : ''}. The rest says nothing either way.` };
  return { tone: t.wrong.length === 0 ? 'ok' : 'bad', title: `${t.fine} of ${t.asked} fine`, line: t.wrong.length === 0 ? 'Measured on this device just now.' : t.wrong.length === 1 ? 'This one is not right:' : 'These are not right:' };
}

// Checks of one reason in one line: "It took too long: Board: fits the screen; …". A whole screen
// is said once, by its name.
export function reasonLines(results, kind) {
  const words = kind === 'not' ? NOT : SKIP;
  const by = new Map();
  for (const id of CHECKS) if (results?.[id]?.s === kind) by.set(results[id].w, [...(by.get(results[id].w) ?? []), id]);
  return [...by].map(([w, ids]) => {
    const said = [];
    for (const id of ids) {
      const { screen } = split(id);
      const key = screen && EACH.every(c => ids.includes(`${id.split('.')[0]}.${c}`)) ? screen : nameOf(id);
      if (!said.includes(key)) said.push(key);
    }
    return { why: upper(words[w]), names: said };
  });
}

// What no page can measure about itself, said under every result.
export const CANT_SEE = 'It can’t see how a page looks, reads or sounds, a card or a sheet that wasn’t open, Face ID, the lock screen, the microphone or photos. Those still need your eyes.';

// ---- what Jarvis gets ----

// The device by its own word. An iPad's Safari calls itself a Mac, but a Mac has no touch screen.
export function deviceKind({ userAgent = '', maxTouchPoints = 0 } = {}) {
  if (/\biPhone\b/.test(userAgent)) return 'iphone';
  if (/\biPad\b/.test(userAgent) || (/\bMacintosh\b/.test(userAgent) && maxTouchPoints > 1)) return 'ipad';
  return /\bMacintosh\b/.test(userAgent) ? 'mac' : 'other';
}
export const DEVICE_WORDS = Object.freeze({ iphone: 'iPhone', ipad: 'iPad', mac: 'Mac', other: 'device' });

const RUN = /^[0-9a-f]{16}$/;
export const isRef = v => typeof v === 'string' && RUN.test(v);
const size = n => (Number.isFinite(n) && n > 0 ? Math.min(N_MAX, Math.round(n)) : 0);
// The whole report. Ids and keys from the lists above, and whole numbers: nothing else.
export function report({ run, kind, app, width, height, results }) {
  return {
    v: 1, run, device: Object.hasOwn(DEVICE_WORDS, kind) ? kind : 'other', app: app === true, width: size(width), height: size(height),
    checks: CHECKS.map(id => { const r = results[id]; return r.s === 'ok' ? [id, 'ok'] : r.s === 'bad' ? [id, 'bad', r.n, r.w] : [id, r.s, 0, r.w]; })
  };
}

// ---- kept on this device: a run under way, and the last one's result ----

export const RUN_KEY = 'jos-check-run';
export const LAST_KEY = 'jos-check-last';
const STAGES = new Set(['walk', 'sent']);
const parse = raw => { try { return JSON.parse(raw); } catch { return null; } };
const cleanResults = raw => Object.fromEntries(CHECKS.map(id => [id, cleanResult(raw?.[id])]).filter(([, r]) => r !== null));
export function parseRun(raw) {
  const r = parse(raw);
  if (r === null || typeof r !== 'object' || !isRef(r.run) || !STAGES.has(r.stage) || !Number.isFinite(r.at)) return null;
  if (r.stage === 'sent' && (!isRef(r.ref) || !Number.isFinite(r.until))) return null;
  return { run: r.run, stage: r.stage, at: r.at, ref: r.stage === 'sent' ? r.ref : null, until: r.stage === 'sent' ? r.until : null, results: cleanResults(r.results) };
}
export function parseLast(raw) {
  const r = parse(raw);
  if (r === null || typeof r !== 'object' || !Number.isFinite(r.at)) return null;
  return { at: r.at, results: completed(cleanResults(r.results), 'closed'), told: r.told === true };
}
export function lastLine(last, when) {
  if (last === null) return null;
  const { title } = headline(last.results);
  const { wrong } = totals(last.results);
  return `Last check, ${when(last.at)}: ${title}${title === 'Not finished' && wrong.length > 0 ? `, ${wrong.length} not right` : ''}.${last.told ? '' : ' Jarvis did not get that result.'}`;
}

// ---- measuring, the parts with no page in them ----

// The browser's own words for something gone wrong, or a value that was never filled in. Looked
// for only where the page says its own words, never in a message, a board item or a post.
const RAW = [
  /\b(?:Load failed|Failed to fetch|NetworkError when|The network connection was lost|The Internet connection appears to be offline|The operation (?:was aborted|timed out|couldn.t be completed)|signal timed out|signal is aborted|The string did not match the expected pattern|JSON Parse error|Unexpected (?:token|end of|identifier)|is not a function|(?:undefined|null) is not an object|Cannot read propert|TypeError|SyntaxError|Invalid Date|NaN|undefined)\b/,
  /\[object [A-Z]\w*\]/
];
export const isRaw = text => RAW.some(re => re.test(String(text ?? '')));

// How far a box pokes out of the screen, to either side; a pixel is rounding.
export const overBy = ({ left, right }, width) => { const over = Math.max(right - width, -left); return over > 1 ? Math.ceil(over) : 0; };

// The points of a button a finger must be able to reach: its middle, and above and below it.
// One bigger than half the screen: its middle alone.
export function points({ left, top, width, height }, screen) {
  const x = left + width / 2, y = top + height / 2;
  return height > screen / 2 ? [[x, y]] : [[x, y], [x, top + height * 0.25], [x, top + height * 0.75]];
}

// The message box against what can be seen with the keyboard up. `seen` is window.visualViewport's
// { height, offsetTop, scale }; `before` the same before the tap. A keyboard takes at least KEYS_PX.
// `must`: an iPhone, where a letter means a keyboard on the screen. One this page can't see there
// was not measured, whatever he saw, and is never left out of the total. An iPad or a Mac may well
// have keys of its own.
export const KEYS_PX = 40;
export function typing({ box, seen, before, must = false }) {
  const keys = before.height - seen.height >= KEYS_PX;
  const under = Math.max(box.bottom - (seen.offsetTop + seen.height), seen.offsetTop - box.top);
  const grown = seen.scale / (before.scale || 1);
  return { type: ok(), keyboard: keys ? none(under > 1 ? Math.ceil(under) : 0) : must ? not('unseen') : skip('keys'), zoom: none(grown > 1.01 ? Math.round(grown * 100) : 0) };
}
// And with it gone again. `keyboard`: what came of the box over it; one that was not measured
// can't be seen to go either.
export function settled({ seen, before, keyboard }) {
  if (keyboard.s === 'not' || keyboard.s === 'skip') return keyboard;
  const off = Math.max(Math.abs(seen.height - before.height), Math.abs(seen.offsetTop - before.offsetTop));
  return none(off > 2 ? Math.ceil(off) : 0);
}

// How a request ended, for `reads`: refused or broken on the Mac mini is wrong, 404 is a part
// that is switched off, no answer at all (or the proxy's, while it restarts) is not finished.
export const readEnd = (status, path = '') => (status === 503 && path === '/api/push/key' ? 'ok' : [502, 503, 504].includes(status) ? 'net' : status >= 400 && status !== 404 ? 'bad' : 'ok');

// ---- the only things a check may send ----

// Everything else that would write is refused while a check runs (orbit/checkPage.js, guard).
export const MAY_SEND = Object.freeze([['POST', '/api/device-check/push'], ['POST', '/api/device-check/report']]);
const READS = new Set(['GET', 'HEAD']);
export function mayAsk(method, url, origin) {
  let u;
  try { u = new URL(url, origin); } catch { return false; }
  if (u.origin !== origin) return false;
  const m = String(method ?? 'GET').toUpperCase();
  return READS.has(m) || (u.search === '' && MAY_SEND.some(([how, path]) => how === m && path === u.pathname));
}
