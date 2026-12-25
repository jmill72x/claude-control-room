// A tap is coming (single-pane build 44; NEXT §203; server/lib/coming.mjs has the rules): one line
// that an approval card is about to come, at the top of what comes next and On the desk, and its
// button "Not for an hour". Every word is this file's: the server hands over a kind of five, a time
// and a count. Plain functions, checked by web/test/orbit-coming.test.js; Coming.jsx draws it and
// useComing.js reads it. Nothing here opens, answers or holds a card.
import { clockWords, HOUR, MIN } from './day-times.js';
import { localToday } from '../due.js';
import { clock } from './page.js';

export const COMING_POLL_MS = 20e3;
export const COMING_TIMEOUT_MS = 10e3;
export const REST_MS = 10 * MIN;      // after a refusal: not paired, or a server from before this
export const STAYS_MS = 30 * MIN;     // the server's own; a page that lost it lets the line go by its clock
export const OLD_MS = 5 * MIN;        // what was read longer ago than this is not said

// The server has the same five (server/lib/coming-note.mjs; a server test holds the two equal).
export const KIND_WORDS = Object.freeze({
  land: 'to land a build', restart: 'to restart something on the Mac mini', agent: 'to start an agent', commit: 'to commit work', other: 'for another step'
});
export const HOUR_BUTTON = 'Not for an hour';
export const HOUR_NOTE = 'This asks Jarvis to wait an hour with new cards. It answers no card.';
export const UNDO_BUTTON = 'Undo';
export const UNDO_NOTE = 'Undo tells Jarvis that he needn’t wait. It answers no card.';
export const NOT_SENT ='That did not go, so Jarvis was not asked. Try again.';

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const time = v => Number.isSafeInteger(v) && v > 0 && !Number.isNaN(new Date(v).getTime());
export const NO_COMING = Object.freeze({ line: null, hour: null, online: true });

// The server's answer, each part checked: a part that isn't whole is not shown.
export function readComing(body) {
  const c = body?.coming;
  if (!isObject(c)) return null;
  const l = c.line, h = c.hour;
  const line = isObject(l) && /^[0-9a-f]{16}$/.test(l.id) && typeof l.kind === 'string' && Object.hasOwn(KIND_WORDS, l.kind) && time(l.at) && Number.isSafeInteger(l.count) && l.count >= 1 && l.count <= 9;
  return {
    line: line ? { id: l.id, kind: l.kind, at: l.at, count: l.count } : null,
    hour: isObject(h) && time(h.at) && time(h.until) ? { at: h.at, until: h.until } : null,
    online: c.online === true
  };
}

// The whole hour by which the rest have come: the first is about `at`, the rest within the hour
// after it, so that hour's end, rounded up.
export function byWords(at) {
  const end = at + HOUR;
  const d = new Date(end);
  const past = (d.getMinutes() * 60 + d.getSeconds()) * 1000 + d.getMilliseconds();
  const top = past === 0 ? end : end + HOUR - past;
  const h = new Date(top).getHours();
  return h === 0 ? 'midnight' : h === 12 ? 'noon' : `${h % 12} ${h < 12 ? 'AM' : 'PM'}`;
}

// What to draw, or null. `kept` is the desk's state, `now` this device's clock.
export function comingView(kept, now) {
  const { line, hour, readAt } = kept;
  if (line === null || !Number.isFinite(readAt) || now - readAt >= OLD_MS || now >= line.at + STAYS_MS) return null;
  // Only for one still ahead: just after midnight, one that was due before it was not tomorrow's.
  const day = line.at <= now || localToday(new Date(line.at)) === localToday(new Date(now)) ? '' : ' tomorrow';
  const about = `about ${clockWords(line.at)}${day}, ${KIND_WORDS[line.kind]}`;
  const more = line.count > 1 ? ` ${line.count - 1} more before ${byWords(line.at)}.` : '';
  if (hour !== null && now < hour.until && line.at < hour.until) {
    return { key: `${line.id} asked`, id: line.id, asked: true, lead: `You asked for an hour, until ${clock(hour.until)}.`, words: `A tap was coming ${about}.`, button: false, note: kept.online ? null : 'Jarvis isn’t connected now. He reads it when he is back.' };
  }
  const late = now >= line.at;
  return {
    key: line.id, id: line.id, asked: false,
    lead: 'A tap is coming:', words: `${late ? 'it was due ' : ''}${about}.${more}`,
    // Only for one that is under an hour away: there is nothing to put off before that.
    button: line.at - now < HOUR, note: null
  };
}

// What this page keeps of it, one for every place that draws it. `api` has `read()` and
// `hour(body)`, each resolving to the server's body or throwing with `status` and `body`.
export function createComingDesk({ api, onState, now = () => Date.now(), quiet = () => false }) {
  let state = { ...NO_COMING, readAt: null, busy: false, problem: null };
  let restUntil = -Infinity;
  let turn = 0; // the newest answer counts
  const put = next => { state = { ...state, ...next }; onState(state); };
  const taken = (body, more = {}) => {
    const read = readComing(body);
    if (read === null) return false;
    // What went wrong with a tap stands while its line does, else until the next look.
    put({ ...read, readAt: now(), problem: read.line !== null && read.line.id === state.line?.id ? state.problem : null, ...more });
    return true;
  };
  async function load() {
    const t = now();
    if (state.busy || quiet() || (t < restUntil && restUntil - t <= REST_MS)) return;
    const mine = ++turn;
    try {
      const body = await api.read();
      if (mine === turn) taken(body);
    } catch (err) {
      if (mine !== turn) return;
      // Refused: asking again soon changes nothing, and nothing of it is known.
      if (err?.status >= 400 && err.status < 500) { restUntil = now() + REST_MS; put({ ...NO_COMING, readAt: null }); }
    }
  }
  // Not for an hour, or its Undo, on the line he sees.
  async function tap(id, more) {
    if (state.busy || state.line?.id !== id) return;
    turn += 1;
    put({ busy: true, problem: null });
    try {
      const body = await api.hour({ id, ...more, composedAt: now() });
      if (!taken(body, { busy: false, problem: null })) put({ busy: false, problem: NOT_SENT });
    } catch (err) {
      const said = err?.status === 409 && typeof err.body?.error === 'string' ? err.body.error : NOT_SENT;
      if (!(err?.status === 409 && taken(err.body, { busy: false, problem: said }))) put({ busy: false, problem: said });
    }
  }
  return { load, hour: id => tap(id, {}), undo: id => tap(id, { undo: true }), get: () => state };
}
