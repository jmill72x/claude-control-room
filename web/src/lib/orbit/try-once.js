// "Try it once" on the Overview (single-pane build 35, NEXT §188): each new thing shows once on his
// own device, with Worked, Something's off and Hide. Plain functions, no React and no DOM; checked
// by web/test/orbit-try-once.test.js. Drawn by orbit/TryOnce.jsx, read by orbit/useTried.js; the
// answers are kept by server/lib/tried.mjs.
//
// What holds:
// - It never nags: one folded line under Needs you, GROUP things at a time, no notification, no
//   badge. One tap ends a row on this device, Hide on all of them. With nothing to try, nothing shows.
// - The rows come in fixed groups, in this list's order, and the next group shows only on a later
//   visit: "3 things" becomes 2 and 1, and never fills up again under his finger.
// - A row shows only where the thing is (`on`, `app`, and `here`), only when the server knows it
//   too, and for SHOWN_DAYS at most.
//
// The same rows feed the one line at the top of Chat (new-here.js), the newest first.
//
// Adding a row (docs/readme/try-it-once.md): here and in server/lib/tried-text.mjs, which a test holds
// equal to this in id, name and devices. The repo is public: write a sentence of its own, never
// a board item's words. Take the row out of both after a month.
import { deviceKind } from './device-check.js';
import { dayWord, lastOn } from './proven.js';

export const GROUP = 3;
export const SHOWN_DAYS = 31;
// After the rows changed by themselves no button takes a tap this long: another one stands there.
export const TRY_HOLD_MS = 700;

// `to` is the place Show me opens (OrbitApp, goTry), null where there is none to open. `app`: only
// in the app on the Home Screen. `since` is the day the row was added. `{device}` is this device.
export const TRY_ROWS = Object.freeze([
  { id: 'check', name: 'Check this {device}', on: ['iphone', 'ipad'], to: 'settings', since: '2026-12-23', say: 'The page looks itself over in about a minute; you type one letter and tap one notification.' },
  { id: 'find', name: 'Find', on: ['iphone', 'ipad'], to: 'find', since: '2026-12-23', say: 'Type a few letters, then open one result under Board, one under Files and one under Chat.' },
  { id: 'remind', name: 'Remind me', on: ['iphone', 'ipad'], app: true, to: 'board', since: '2026-12-23', say: 'Open any card, pick a time five minutes from now, leave JarvisOS and tap the notification when it comes.' },
  { id: 'speak', name: 'Speak an answer', on: ['iphone', 'ipad'], to: 'needs', since: '2026-12-23', say: 'The next time a card in Needs you asks you something, dictate the answer with the microphone on the keyboard.' },
  { id: 'listen', name: 'Listen', on: ['iphone', 'ipad'], to: 'morning', since: '2026-12-23', say: 'Start it on This morning and lock the {device}: the voice should go on, and Stop should end it.' },
  { id: 'away', name: "When JarvisOS can't be reached", on: ['iphone'], to: null, since: '2026-12-23', say: 'With Tailscale off, JarvisOS should open on one plain screen, and come back by itself once Tailscale is on.' },
  { id: 'share', name: 'Send to Jarvis', on: ['iphone'], to: null, since: '2026-12-23', say: 'From other apps, share a photo, then a PDF, then a web page to Jarvis with the Shortcut.' },
  { id: 'out', name: 'Stepping out', on: ['iphone', 'ipad'], to: 'out', since: '2026-12-23', say: 'The next time you leave, tap it, pick when you are back, and send Jarvis the message it writes.' },
  { id: 'bell', name: "Tell me when it's done", on: ['iphone', 'ipad'], app: true, to: 'now', since: '2026-12-25', say: 'Tap the bell on a running agent, and one notification comes when it ends, or at 7 AM if it ends at night.' },
  { id: 'stand', name: 'On the desk', on: ['iphone', 'ipad'], to: 'stand', since: '2026-12-25', say: 'What needs you, what runs and what comes next fill the screen in large type; tap it to come back.' },
  { id: 'desks', name: 'Desks', on: ['iphone', 'ipad'], to: 'desks', since: '2026-12-25', say: 'Tap a chip in the row under Needs you, and you see one project alone: for you, coming up, done this week.' },
  { id: 'names', name: 'Names, not numbers', on: ['iphone', 'ipad'], to: 'board', since: '2026-12-25', say: 'Where a card or a message points to another item, you read its title now; tap the title to look at it.' },
  { id: 'ring', name: "The session's ring", on: ['iphone', 'ipad'], to: 'now', since: '2026-12-25', say: 'The full part is what the session has used so far, and the dashes run on to where it is heading.' },
  { id: 'ready', name: 'Ready to start', on: ['iphone', 'ipad'], to: 'now', since: '2026-12-25', say: 'Once a build could start, it stands under what comes next, with whether it waits on your word.' }
].map(r => Object.freeze({ ...r, on: Object.freeze(r.on) })));

const DEVICES = { iphone: 'iPhone', ipad: 'iPad', mac: 'Mac' };
export const tryDevice = nav => { const kind = deviceKind(nav); return Object.hasOwn(DEVICES, kind) ? kind : null; };
const fill = (text, on) => text.replaceAll('{device}', DEVICES[on]);
// A row's name as said of a device, or null for one that is not on the list any more.
export const tryName = (id, on) => { const row = TRY_ROWS.find(r => r.id === id); return row && Object.hasOwn(DEVICES, on) ? fill(row.name, on) : null; };

// ---- what the server says ----

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
// GET /api/tried's `rows`, checked: { <row id>: { iphone: 'worked' | 'off', …, hidden } } for the
// rows the server knows, or null for anything else.
export function cleanTried(body) {
  if (!isObject(body?.rows)) return null;
  const rows = {};
  for (const [id, r] of Object.entries(body.rows)) {
    if (!isObject(r)) continue;
    rows[id] = { hidden: r.hidden === true };
    for (const on of Object.keys(DEVICES)) if (r[on] === 'worked' || r[on] === 'off') rows[id][on] = r[on];
  }
  return rows;
}

// ---- which rows show ----

const DAY = 24 * 3600e3;
const fresh = (row, now) => { const [y, m, d] = row.since.split('-').map(Number); const from = new Date(y, m - 1, d).getTime(); return now - from < SHOWN_DAYS * DAY; };
const answered = (tried, id, on) => tried[id].hidden || tried[id][on] !== undefined;
// The rows for this device that the server knows and that are not a month old, answered or not.
export const rowsFor = ({ tried, on, app = false, now, rows = TRY_ROWS }) => rows.filter(r => r.on.includes(on) && (r.app !== true || app) && Object.hasOwn(tried, r.id) && fresh(r, now));
// Whether he has said anything of a row, on any device.
export const saidOf = (tried, id) => tried[id].hidden || Object.keys(DEVICES).some(k => tried[id][k] !== undefined);
export const deviceWord = on => DEVICES[on];
export const rowText = (row, on) => ({ name: fill(row.name, on), say: fill(row.say, on) });

// Whether he has used a thing on a kind of device (cleanUsed's `used`, proven.js; null: not known).
export const usedOn = (used, id, on) => lastOn(used, id, on) !== null;

// What is said of a row: what he said elsewhere, or, once he answered here, that; where he has used it
// without saying anything of it there; and where neither. Null when there is none of it anywhere.
export function saidLine(row, tried, used = null) {
  const said = tried[row.id];
  if (said.hidden) return 'Hidden on all your devices.';
  const by = did => row.on.filter(k => said[k] === did).map(k => `the ${DEVICES[k]}`);
  const worked = by('worked'), off = by('off'), quiet = row.on.filter(k => said[k] === undefined);
  const there = quiet.filter(k => usedOn(used, row.id, k)), left = quiet.filter(k => !there.includes(k));
  if (left.length === row.on.length) return null;
  const and = names => names.join(' and ');
  return [
    worked.length > 0 && `Worked on ${and(worked)}.`,
    off.length > 0 && `Something was off on ${and(off)}; Jarvis has your words.`,
    there.length > 0 && `Used on ${and(there.map(k => `the ${DEVICES[k]} ${dayWord(lastOn(used, row.id, k), used.today)}`))}.`,
    left.length > 0 && (there.length > 0 ? `Not yet on ${and(left.map(k => `the ${DEVICES[k]}`))}.` : `Not tried on ${and(left.map(k => `the ${DEVICES[k]}`))} yet.`)
  ].filter(Boolean).join(' ');
}

const things = n => `${n} thing${n === 1 ? '' : 's'}`;
// The section, or null when there is nothing to show.
//   tried  cleanTried's rows, null while the server has not said
//   on     tryDevice's kind of this device; `app` whether it is the app on the Home Screen
//   here   { morning }: whether This morning is on the page now
//   used   cleanUsed's (proven.js), null when the server says nothing of it
//   held   the ids answered on this visit, which stay in sight, with Undo, until he leaves
export function tryView({ tried, used = null, on, app = false, here = {}, held = [], now, rows = TRY_ROWS }) {
  if (tried === null || on === null) return null;
  const mine = rowsFor({ tried, on, app, now, rows });
  const groups = [];
  for (let i = 0; i < mine.length; i += GROUP) groups.push(mine.slice(i, i + GROUP));
  // One he answered on this visit keeps its group in place.
  const shows = r => held.includes(r.id) || (!answered(tried, r.id, on) && (r.to !== 'morning' || here.morning === true));
  const group = groups.find(g => g.some(r => held.includes(r.id))) ?? groups.find(g => g.some(shows));
  if (!group) return null;
  const list = group.filter(shows).map(r => {
    const done = answered(tried, r.id, on);
    return { id: r.id, name: fill(r.name, on), say: fill(r.say, on), to: r.to, done, undo: done && (tried[r.id].hidden || tried[r.id][on] === 'worked'), said: saidLine(r, tried, used) };
  });
  const n = list.filter(r => !r.done).length;
  return { title: n > 0 ? `New: ${things(n)} to try` : 'That was all to try for now', n, rows: list, shape: list.map(r => `${r.id}${r.done ? '+' : ''}`).join(' ') };
}

// Something's off: what the message box takes along (ask-about.js; orbit/chatDraft.js, askAbout).
export const askTry = (id, on) => ({ type: 'try', id, on, saw: null, title: tryName(id, on), asks: null });

// ---- what a tap that failed says ----

// A tap that got no answer may have been saved: a second one changes nothing then.
const AWAY = "JarvisOS can't be reached, so that may not be saved. Try again.";
export function triedWords(err, online = true) {
  if (err instanceof TypeError || err?.name === 'TimeoutError' || err?.name === 'AbortError') return online === false ? "You're offline. Try again once you're back." : AWAY;
  if (err?.status === 502 || err?.status === 503 || err?.status === 504) return AWAY;
  if (err?.status === 401) return 'This device is not paired any more, so nothing was saved.';
  return typeof err?.message === 'string' && err.message ? err.message : 'That could not be saved. Try again.';
}
