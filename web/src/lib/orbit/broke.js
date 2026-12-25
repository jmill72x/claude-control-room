// The page says when it broke (docs/readme/the-page-says-when-it-broke.md), the page's half: what a
// report holds, when one goes, and the line under Heads up. Plain functions, no React and no DOM;
// checked by web/test/orbit-broke.test.js, tied to the page by orbit/broke.js.
//
// What holds:
// - A report is a part's name from KINDS (net.js), how it failed, this build's id, the error's class
//   from a fixed list and, for a message, its number. Never a word: not the error's message, not a
//   stack, not a text, a title or an address. The server refuses anything else whole
//   (server/lib/page-broke-text.mjs).
// - Of an approval card and a Face ID request it says that one could not be drawn, and nothing more.
// - The same fault goes once from one opening of the page, and PAGE_HOURLY reports go an hour. One that
//   could not be sent is dropped: never kept, never tried again.
// - Nothing in here may fail a second time: tell() never throws, and no promise of it goes uncaught, for
//   that would be a fault to report.
// - "Jarvis has been told" is said of a part only after the server answered that he has been. Of a
//   message he was then told by its number. Of a part there can be several of, and which has no number, the
//   words say only that he knows of its kind (toldWords).
import { classOf, KINDS } from './net.js';
import { clock } from './page.js';
import { builtAt } from './whats-live.js';

export const HOWS = Object.freeze(['drawing', 'error', 'promise']);
export const PAGE_HOURLY = 6;
export const NUMBERED = Object.freeze(['message', 'brief', 'choices']);
export const NUMBER_MAX = 9_999_999;
const HOUR = 3600e3;
// A server without it, or with it switched off.
const ENDS = [404, 405];

// The part a kind is reported as, or null: every way an approval card can fail is one.
export const partOf = kind => (typeof kind !== 'string' || !Object.hasOwn(KINDS, kind) ? null : kind.startsWith('approval') ? 'approvalcard' : kind);
const UNSAID = ['approvalcard', 'ask'];
const numberOf = (part, n) => (NUMBERED.includes(part) && Number.isInteger(n) && n >= 1 && n <= NUMBER_MAX ? n : null);
// What "Jarvis has been told" is kept under, or null where it is never said.
export function toldKey(kind, n) {
  const part = partOf(kind);
  return part === null || UNSAID.includes(part) ? null : `${part} ${numberOf(part, n) ?? ''}`;
}

// The parts there is one of. Of any other without a number, a second one may stand beside the one he was told of.
const ONE = ['page', 'chat', 'feed', 'board', 'overview', 'stand'];
export function toldWords(kind, n) {
  const part = partOf(kind);
  return ONE.includes(part) || numberOf(part, n) !== null ? 'Jarvis has been told.' : 'Jarvis has been told that this happens.';
}

export function reportOf({ kind, how, build, error, n = null }) {
  const part = partOf(kind);
  if (part === null || !HOWS.includes(how) || builtAt(build) === null) return null;
  const number = numberOf(part, n);
  return { part, how, build, error: UNSAID.includes(part) ? 'Error' : classOf(error), ...(number === null ? {} : { n: number }) };
}

// `send(report)` posts one and answers what the server said, and throws with `status` on a refusal.
// `build` is this page's, null in the dev server, where nothing is reported. `quiet()`: not now.
export function createReporter({ send, build, quiet = () => false, now = Date.now }) {
  const gone = new Set();      // what went from this opening of the page
  const told = new Set();      // toldKey of what the lead has
  const hears = new Set();
  let times = [], over = false;

  async function go(report, key) {
    try {
      const answer = await send(report);
      if (answer?.told !== true || key === null) return;
      told.add(key);
      for (const hear of [...hears]) hear();
    } catch (err) {
      if (ENDS.includes(err?.status)) over = true;
    }
  }

  function tell(kind, how, error, n = null) {
    try {
      if (over || quiet()) return;
      const report = reportOf({ kind, how, build, error, n });
      if (report === null) return;
      const same = JSON.stringify(report), at = now();
      times = times.filter(t => Math.abs(at - t) < HOUR);
      if (gone.has(same) || times.length >= PAGE_HOURLY) return;
      gone.add(same);
      times.push(at);
      go(report, toldKey(kind, n)).catch(() => {});
    } catch { /* what could not be told is not told */ }
  }

  return { tell, isTold: key => told.has(key), hear: fn => { hears.add(fn); return () => { hears.delete(fn); }; } };
}

// ---- the line under Heads up ----

const ON = { iphone: 'iPhone', ipad: 'iPad', mac: 'Mac', other: 'another device' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = parts => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);
// "7:10 AM" today, else "Dec 21, 7:10 AM".
const when = (t, now) => { const d = new Date(t); return d.toDateString() === new Date(now).toDateString() ? clock(t) : `${MONTHS[d.getMonth()]} ${d.getDate()}, ${clock(t)}`; };
const whole = p => isObject(p) && partOf(p.part) === p.part && Number.isInteger(p.n) && p.n > 0 && [p.first, p.last, p.built].every(Number.isFinite)
  && Array.isArray(p.on) && p.on.length > 0 && p.on.every(k => typeof k === 'string' && Object.hasOwn(ON, k));

// `parts` is `broke` in the answer to GET /api/proactive, the last to break first: one row, for the
// first of them and how many others there are, or null with nothing to say.
export function brokeRow(parts, now) {
  const fine = Array.isArray(parts) ? parts.filter(whole) : [];
  if (fine.length === 0) return null;
  const [p, ...others] = fine;
  const name = KINDS[p.part];
  const known = p.on.filter(k => k !== 'other');
  const on = [...(known.length > 0 ? [`the ${list(known.map(k => ON[k]))}`] : []), ...(p.on.includes('other') ? [ON.other] : [])];
  const since = p.n === 1 ? `at ${when(p.last, now)}` : `${p.n} times since ${when(p.first, now)}`;
  return {
    key: 'broke', rule: 'broke', itemId: null, stale: false, mark: '!', tone: 'bad',
    name: `${name[0].toUpperCase()}${name.slice(1)}`,
    line: `${p.part === 'script' ? 'failed' : "couldn't be drawn"} on ${list(on)}, ${since}, in the page built ${when(p.built, now)}${others.length === 0 ? '' : ` · and ${others.length} other${others.length === 1 ? '' : 's'}`}`,
    state: !Number.isFinite(p.told) ? 'Jarvis is not told yet' : p.owed === false ? `Jarvis was told at ${when(p.told, now)}` : 'Jarvis was told of some'
  };
}
