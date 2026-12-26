// "The week in a minute" on the page: from Sunday at 6 PM until Monday is over, how the week went
// (docs/readme/the-week-in-a-minute.md). The server makes the words and says until when they stand
// (server/lib/week.mjs); this file only checks them. Plain functions, checked by
// web/test/orbit-week.test.js; Week.jsx draws them and useWeek.js reads them.
import { isWeekId } from './speech.js';

export const WEEK_POLL_MS = 5 * 60e3;
export const WEEK_TIMEOUT_MS = 15e3;
export const REST_MS = 10 * 60e3;
export const HEADING = 'The week in a minute';

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isWords = v => typeof v === 'string' && v.trim() !== '';

// GET /api/week, checked field by field: { week, speech }, `week` null while there is none or when it is
// not whole; null when it is no such answer at all.
export function readWeek(body) {
  if (!isObject(body) || !('week' in body)) return null;
  const w = body.week, speech = isObject(body.speech) ? body.speech : null;
  if (!isObject(w) || !isWeekId(w.id) || !isWords(w.text) || ![w.from, w.to, w.until].every(Number.isFinite)) return { week: null, speech };
  if (!Array.isArray(w.lines) || w.lines.length === 0 || !w.lines.every(isWords)) return { week: null, speech };
  return { week: { id: w.id, text: w.text, lines: w.lines, from: w.from, to: w.to, until: w.until, answers: w.answers === true }, speech };
}

const DAY = { month: 'short', day: 'numeric' };
const dayOf = t => new Date(t).toLocaleDateString('en-US', DAY);
const hourOf = t => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric' }).replace(/\s/g, ' ');

// The card now, or null: { sub, lines }.
export function weekView({ week }, now) {
  if (week === null || now >= week.until) return null;
  return { sub: `${dayOf(week.from)} to ${dayOf(week.to)}, ${hourOf(week.from)} to ${hourOf(week.to)}`, lines: week.lines };
}
// Whether the card says how many questions he answered, so that Outcomes.jsx doesn't say it again.
export const weekHasAnswers = (state, now) => weekView(state, now) !== null && state.week.answers;

// The button: Listen, or Stop while the week is read, also when its words changed meanwhile.
export function listenView({ canSpeak, speaking, loading }) {
  const on = isWeekId(speaking);
  return { shown: on || canSpeak === true, on, busy: on && loading === speaking };
}

// What was read, for the two places that use it. A refusal (not paired, chat off, a server without it)
// takes the card away and is not asked again for REST_MS; a stumble keeps what was read; an answer
// overtaken by a later one is dropped.
export function createWeekDesk({ read, onState, now = () => Date.now(), quiet = () => false }) {
  let state = { week: null, speech: null };
  let restUntil = -Infinity, turn = 0;
  const put = next => { state = next; onState(state); };
  async function load() {
    const t = now();
    if (quiet() || (t < restUntil && restUntil - t <= REST_MS)) return;
    const mine = ++turn;
    try {
      const got = readWeek(await read());
      if (mine === turn && got !== null) put(got);
    } catch (err) {
      if (mine !== turn) return;
      if (err?.status >= 400 && err.status < 500) { restUntil = now() + REST_MS; put({ week: null, speech: null }); }
    }
  }
  // The card could not be drawn: nothing is held, and an answer on its way is dropped too.
  const clear = () => { turn++; put({ week: null, speech: null }); };
  return { load, clear, get: () => state };
}
