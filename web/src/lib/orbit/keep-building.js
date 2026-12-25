// "Keep building until the reset" (NEXT §202): the words of the offer in the Usage panel, of the
// line above the sections while it is on, and of the line that stays once it has ended. Plain
// functions over the server's answer (server/lib/keep-building.mjs, view; the routes add what
// this device may do); checked by web/test/orbit-keep-building.test.js. Nothing here turns
// anything on: the server does, after Face ID (server/lib/keep-building-routes.mjs).
import { clock } from './page.js';
import { dayTime } from './day-times.js';

export const KEEP_NAME = 'Keep building until the reset';
// What it can cost him, in one sentence: the one place it is written. The server names the cost
// by a key (KEEP_COST there, 'stops'); this is that key's sentence, and with a key this page
// does not know there is no button. The reset's day and time are added where it is shown.
export const KEEP_COST = 'If the week reaches 100%, Jarvis and every agent stop until the reset';
export const COSTS = Object.freeze({ stops: KEEP_COST });
export const KEEP_DOES = 'Jarvis can start agents without a usage card while the week is over 90%. Every other card still comes.';

// Why one ended, by the server's keys (server/lib/keep-building.mjs, END_WHY). A key this page
// does not know is said as that.
export const ENDED = Object.freeze({
  reset: 'The week reset',
  day: 'Its 24 hours were over',
  refill: 'The week was refilled',
  owner: 'It was turned off',
  switch: 'Its switch was turned off',
  device: 'The device that turned it on may no longer approve',
  clock: "The Mac's clock went back",
  file: "The Mac's note of it was gone or changed",
  foreign: 'JarvisOS did not write it, and nobody turned it on with Face ID'
});
// These are worth a second look, so their line is drawn as a warning.
const ODD_ENDS = ['clock', 'file', 'foreign'];

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const finite = Number.isFinite;
const list = v => (Array.isArray(v) ? v : []);
const agents = n => (n === 1 ? '1 agent' : `${n} agents`);
const joined = parts => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);
// A limit's name as the usage panel prints it: plain letters only, or "a weekly limit".
const nameOf = label => (typeof label === 'string' && /^[A-Za-z0-9 \u00b7()-]{1,40}$/.test(label) ? label : 'A weekly limit');
const pctOf = v => (finite(v) ? `${Math.floor(v)}%` : null);

// How often the page asks: often while one is on, seldom while the row is off.
export const paceOf = view => (view?.on || view?.stuck ? 30e3 : view?.row === 'on' ? 60e3 : 5 * 60e3);

// While the Mac can neither end nor remove the file and it still reads as on (the server's
// view().stuck): what that means, and the one thing that ends it.
export const KEEP_STUCK_TITLE = 'Keep building could not be ended on the Mac mini';
export const KEEP_STUCK_SUB = 'Its file can\'t be changed or removed there, so agent starts may still raise no usage card. JarvisOS tries again every half minute. To end it now, remove ~/.local/state/jarvis-os/keep-building.json at the Mac mini; if it won\'t go, unlock it first (README, "An end that can\'t be saved").';

// The offer in the Usage panel, or null: only from 90%, only while its switch is on, and only on
// a device that may approve and holds a passkey. `ask` is what goes back with the tap, so the
// server knows which picture he saw.
export function keepOffer(view, now) {
  if (!isObject(view) || view.row !== 'on' || view.approver !== true || view.passkey !== true) return null;
  const o = view.offer;
  if (!isObject(o) || !finite(o.until) || !(now < o.until) || !Object.hasOwn(COSTS, view.cost)) return null;
  const limits = list(o.limits).filter(l => isObject(l) && typeof l.label === 'string' && finite(l.from) && finite(l.reset));
  if (limits.length === 0 || limits.length !== list(o.limits).length) return null;
  const day = o.cap === 'day';
  const ceiling = finite(view.ceiling) ? view.ceiling : 98;
  // He is stopped until the last of them resets.
  const reset = Math.max(...limits.map(l => l.reset));
  return {
    label: day ? 'Keep building for 24 hours' : KEEP_NAME,
    covers: `${joined(limits.map(l => `${nameOf(l.label)} is at ${Math.floor(l.from)}%`))}.`,
    does: KEEP_DOES,
    ends: day
      ? `It ends by itself after 24 hours, or sooner at ${ceiling}%: from there the usage card is back. The week resets later, ${dayTime(reset)}.`
      : `It ends by itself when the week resets, ${dayTime(o.until)}, or sooner at ${ceiling}%: from there the usage card is back.`,
    cost: `${COSTS[view.cost]}, ${dayTime(reset)}.`,
    ask: { limits: limits.map(l => ({ label: l.label, from: l.from, reset: l.reset })), cap: day ? 'day' : 'reset', cost: view.cost }
  };
}
export const keepDone = until => `On until ${dayTime(until)}. Turn it off above the sections, on any device.`;

const startedWords = n => (Number.isInteger(n) && n >= 0 ? (n === 0 ? 'No agent has started since.' : `${agents(n)} started since you turned it on.`) : null);
const startedThen = n => (Number.isInteger(n) && n >= 0 ? (n === 0 ? 'No agent started while it was on.' : `${agents(n)} started while it was on.`) : null);
const runningWords = n => (Number.isInteger(n) && n >= 0 ? (n === 0 ? 'No agent is running now.' : n === 1 ? '1 agent is still running: stopping it is the only way to keep what is left.' : `${n} agents are still running: stopping them is the only way to keep what is left.`) : 'Stopping what still runs is the only way to keep what is left.');

// The line above the sections, or null: { title, sub, stop, seen, show, bad }. `stop` is the
// yes's id while it can be turned off, `seen` the id of one that ended and is shown until it
// was read, `show` whether to offer the way to what is running.
export function keepLine(view, now) {
  if (!isObject(view)) return null;
  // Before anything else: the Mac could not end or remove the file, and the gate still goes by it.
  if (isObject(view.stuck)) return { title: KEEP_STUCK_TITLE, sub: KEEP_STUCK_SUB, stop: null, seen: null, show: false, bad: true };
  const sub = (...parts) => parts.filter(Boolean).join(' ');
  const on = view.on;
  if (isObject(on) && typeof on.id === 'string' && finite(on.until)) {
    // By this page's own clock too: a page that lost the server never goes on saying it is on.
    if (!(now < on.until)) return { title: `Keep building ended at ${clock(on.until)}`, sub: 'Its time was over. The usage card is back.', stop: null, seen: null, show: false, bad: false };
    const ceiling = finite(view.ceiling) ? view.ceiling : 98;
    const read = list(on.limits).filter(l => isObject(l) && pctOf(l.pct) !== null);
    const nowAt = read.length > 0 ? `${joined(read.map(l => `${nameOf(l.label)} is at ${pctOf(l.pct)} now`))}.` : 'The usage reading has no percent for it now.';
    if (on.atCeiling === true) {
      return { title: `The usage card is back: the week is at ${ceiling}% or more`, sub: sub(nowAt, runningWords(on.running), `Keep building gives nothing from ${ceiling}%.`), stop: on.id, seen: null, show: Number.isInteger(on.running) ? on.running > 0 : true, bad: true };
    }
    return { title: `Keep building is on until ${dayTime(on.until)}`, sub: sub(nowAt, startedWords(on.started), `The usage card comes back at ${ceiling}%.`), stop: on.id, seen: null, show: false, bad: false };
  }
  const e = view.ended;
  if (isObject(e) && typeof e.id === 'string' && typeof e.why === 'string') {
    const why = Object.hasOwn(ENDED, e.why) ? ENDED[e.why] : 'The Mac gave no reason';
    const when = finite(e.at) ? ` at ${clock(e.at)}` : '';
    if (e.why === 'foreign') return { title: `A keep-building file was ended${when}`, sub: `${why}. What wrote it needs a look: ask Jarvis.`, stop: null, seen: e.id, show: false, bad: true };
    return { title: `Keep building ended${when}`, sub: sub(`${why}.`, 'The usage card is back.', startedThen(e.started)), stop: null, seen: e.id, show: false, bad: ODD_ENDS.includes(e.why) };
  }
  return null;
}
