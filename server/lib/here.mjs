// Whether somebody is at JarvisOS, for the lead (docs/readme/the-lead-knows-when-somebody-is-here.md):
// one event when an iPhone or iPad is used again after two hours or more without any, and one short
// sentence on the two events that may lead him to start something that raises an approval card.
//
// What holds:
// - Only a touch is a use. The page posts one mark with a touch (POST /api/front, lib/front-routes.mjs),
//   and none when it only lies open, asks for news, or keeps its Chat's stream. A device's `lastSeenAt`
//   moves with every request, so it is no use of anything and is not read here.
// - The list of paired devices does not say what a device is: a name was typed, and nothing else is
//   kept. The page says it with each request, in its `jos-on` cookie (lib/proven.mjs, kindOf). `mac`
//   never counts, for the Mac mini's own browser is open all day. No cookie, or a word that is not
//   one of the three, is a doubt.
// - Any doubt (an unknown kind, a device that may not approve, a mark whose time is more than FRESH_MS
//   off) starts the knowledge over, as a restart does: no event, and nothing said, until a new touch,
//   or until two hours have gone by without one.
// - Times are measured on the process's own running clock, so a clock that is set changes no stretch.
// - It is kept in memory only: when each device was last touched, and since when this is known.
//   Nothing here is logged, written to disk or sent to a page.
// - It answers nothing. An event of it is no message of the owner's and approves nothing, and its words say so.
import { FRESH_MS, TOUCH_MS } from './front.mjs';

const MIN = 60e3, HOUR = 60 * MIN;
// So long without a touch is away: the page's own two hours (web/src/lib/orbit/since.js).
export const BACK_AFTER_MS = 2 * HOUR;
export const LATELY_MS = 30 * MIN;
export const HOURS_MAX = 24;
const COUNT_MAX = 999;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// Config's `here`: { "off": true } and a restart, and nothing of this is said.
export const hereOn = config => config?.here?.off !== true;

const hoursOf = ms => Math.floor(ms / HOUR);
// "about 6 hours"; with `least`, since this server only knows it from its own start, "at least 6 hours".
const lengthWords = (h, least) => (h > HOURS_MAX ? `more than ${HOURS_MAX} hours` : `${least ? 'at least' : 'about'} ${h} hour${h === 1 ? '' : 's'}`);

// ---- the event's words ----

// A count as lib/since.mjs and lib/refused-cards.mjs give it: { state: 'ok', n, part }, or not known.
const countOf = c => (isObject(c) && c.state === 'ok' && Number.isSafeInteger(c.n) && c.n >= 0 ? { n: Math.min(c.n, COUNT_MAX), part: c.part === true } : null);
// { kind, ms, least, cards, asks }, checked: typed fields alone, or null when it is no such event.
export function checkBack(f) {
  if (!isObject(f) || !['iphone', 'ipad'].includes(f.kind) || !Number.isFinite(f.ms) || f.ms < BACK_AFTER_MS) return null;
  return { kind: f.kind, hours: hoursOf(f.ms), least: f.least === true, cards: countOf(f.cards), asks: countOf(f.asks) };
}
const some = (c, one, many) => (c === null || c.n === 0 ? null : `${c.part ? 'at least ' : ''}${c.n} ${c.n === 1 ? one : many}`);
export function backText(f) {
  const c = checkBack(f);
  if (c === null) return null;
  const counts = [some(c.cards, 'approval card refused itself', 'approval cards refused themselves'), some(c.asks, 'new question came for him', 'new questions came for him')].filter(Boolean).join(' and ');
  // A count that could not be made is named, so that it never reads as none.
  const unread = [c.cards === null ? 'the cards that refused themselves' : null, c.asks === null ? 'the new questions' : null].filter(Boolean).join(' and ');
  return `The owner's ${c.kind === 'ipad' ? 'iPad' : 'iPhone'} is in use at JarvisOS again, after ${lengthWords(c.hours, c.least)} with no iPhone or iPad in use there.`
    + (counts ? ` In that time ${counts}.` : '')
    + (unread ? ` Not counted, because they could not be read: ${unread}.` : '')
    + ' This is the server\'s reading of a touch on the page. It is not a message from him and no OK for anything: a step that was refused still waits for his next message.';
}

// ---- the sentence on another event ----

// `said()`'s answer as a sentence with a space before it, or '' when nothing is known. It says "as this
// was written", for an event may reach the lead a while after it was made.
export function hereWords(s) {
  if (!isObject(s)) return '';
  if (s.step === 'now') return ' An iPhone or iPad was in use at JarvisOS as this was written.';
  if (s.step === 'lately') return ' An iPhone or iPad was in use at JarvisOS in the 30 minutes before this was written.';
  if (s.step !== 'away' || !Number.isFinite(s.ms) || s.ms < LATELY_MS) return '';
  const h = hoursOf(s.ms);
  return ` No iPhone or iPad had been in use at JarvisOS for ${h === 0 ? 'more than 30 minutes' : lengthWords(h, s.least === true)} as this was written.`;
}

// ---- who is here ----

// `tell(fields)` makes the event. `cards(from)` and `asks(from)` count since a time of the wall clock
// (`now`), each as above; one that fails or takes longer than COUNT_WAIT_MS is not known.
export const COUNT_WAIT_MS = 10e3;
export function createHere({ on = true, tell = async () => {}, cards = () => null, asks = () => null, now = () => Date.now(), mono = () => performance.now(), log = line => console.error(line) } = {}) {
  let from = mono();            // since when every touch is known of
  let last = null;              // the newest touch
  const touched = new Map();    // device id -> its newest touch, until it is put away

  const startOver = () => { from = mono(); last = null; touched.clear(); };
  async function count(fn, since) {
    let timer = null;
    try { return await Promise.race([Promise.resolve().then(() => fn(since)), new Promise(ok => { timer = setTimeout(() => ok(null), COUNT_WAIT_MS); timer.unref?.(); })]); } catch { return null; } finally { clearTimeout(timer); }
  }
  async function back(fields, since) {
    const [c, a] = await Promise.all([count(cards, since), count(asks, since)]);
    await tell({ ...fields, cards: c, asks: a });
  }

  // A mark of a page (lib/front-routes.mjs): `sent` is the device's clock as it went, `ago` how long
  // before that the touch was. Resolves once an event it led to is made; the caller need not wait.
  async function touch({ id, kind, approver }, { sent, ago }) {
    try {
      if (!on || kind === 'mac') return;
      if (!['iphone', 'ipad'].includes(kind) || approver !== true || !(Math.abs(now() - sent) < FRESH_MS) || !(ago >= 0 && ago < TOUCH_MS)) return startOver();
      const at = mono() - ago;
      const least = last === null, start = last ?? from;
      last = Math.max(at, start);
      touched.set(id, last);
      const ms = at - start;
      if (ms >= BACK_AFTER_MS) await back({ kind, ms, least }, now() - (mono() - start));
    } catch (err) { log(`here: an event could not be made (${err?.code ?? err?.name ?? 'error'})`); }
  }
  // The page was hidden or closed: that device is in use no longer. When it was touched stays.
  const down = id => { touched.delete(id); };

  // What is known now: { step: 'now' }, { step: 'lately' }, { step: 'away', ms, least }, or null for
  // "can't tell". With no touch since the start (or a doubt) it says nothing until two hours are known.
  function said() {
    if (!on) return null;
    const at = mono();
    if ([...touched.values()].some(t => at - t < TOUCH_MS)) return { step: 'now' };
    if (last === null) return at - from >= BACK_AFTER_MS ? { step: 'away', ms: at - from, least: true } : null;
    return at - last < LATELY_MS ? { step: 'lately' } : { step: 'away', ms: at - last, least: false };
  }

  return { touch, down, said };
}
