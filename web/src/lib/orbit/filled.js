// "Used it all?" (NEXT §208): the session as a ring, and the line on how full the
// day's sessions ended and why the agents stood idle. Plain functions, checked by
// web/test/orbit-filled.test.js; orbit/Filled.jsx draws them. View only: nothing here starts,
// holds or tells anything. The counts are the server's (GET /api/filled, server/lib/filled.mjs).
import { localToday } from '../due.js';
import { envelopeOf } from '../format.js';
import { clock } from './page.js';
import { ANSWER_OLD_MS } from './up-next.js';

const finite = Number.isFinite;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = words => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

// ---- the ring ----

export const RING_R = 42;
const CIRC = 2 * Math.PI * RING_R;
const arc = pct => Math.round((Math.min(100, Math.max(0, pct)) / 100) * CIRC * 10) / 10;

// Where it heads, in as few words as a glance takes; '' with nothing fair to say. up-next.js's
// headingWords has the whole sentence, and the rule is the same: to the nearest 5, never under
// what is used already (it stays there, then), and 100 only when the server says it would be full.
function headingShort(h, pct, now) {
  if (!isObject(h) || ![h.endsAt, h.low, h.high].every(finite) || h.endsAt <= now) return '';
  if ([h.fullFrom, h.fullBy].some(t => finite(t) && t <= now)) return '';
  if (finite(h.fullBy)) return 'heading for 100%';
  const least = p => Math.max(pct, p);
  if (h.low === h.high) {
    const to = Math.min(95, Math.round(h.low / 5) * 5);
    return h.low - pct < 1 || to <= pct ? `staying at about ${pct}%` : `heading for ${to}%`;
  }
  return `heading for ${least(Math.floor(h.low / 5) * 5)}% to ${Math.min(100, Math.ceil(h.high / 5) * 5)}%`;
}

// The ring from the dashboard's usage panel and the proactive check's `answer`, or null while the
// dashboard has not come: { state, center, words, label, fill, reach }.
//   state   'on'; 'none' with no session open; 'unread' when the percent can't be read now
//   center  what stands in the ring: "62%", or a dash
//   words   "Ends 4:50 PM, heading for 80%"
//   label   the whole of it for a screen reader
//   fill, reach   the arcs as [drawn, whole]; `reach` is the least it is heading for, or null
// `builds` is how many run, or null when that isn't known.
export function ringOf({ payload, answer = null, builds = null, now }) {
  if (!payload?.usage) return null;
  const whole = Math.round(CIRC * 10) / 10;
  const none = (state, words) => ({ state, center: '–', words, label: words, fill: [0, whole], reach: null });
  const usage = envelopeOf(payload.usage);
  const l = usage.status === 'ok' && Array.isArray(usage.data?.limits) ? usage.data.limits.find(x => x?.label === 'Current session') : null;
  if (!finite(l?.pct)) return none('unread', "The session can't be read now");
  const ends = Date.parse(l.resetsAt ?? '');
  if (!finite(ends)) return none('none', 'No session is open');
  if (ends <= now) return none('unread', `The session ended ${clock(ends)}; the next reading will say`);
  const pct = Math.floor(l.pct);
  const fresh = isObject(answer?.builds) && Math.abs(now - answer.generatedAt) < ANSWER_OLD_MS;
  const h = fresh ? answer.builds.heading : null;
  // A heading of another window than the reading's says nothing of this one.
  const mine = isObject(h) && Math.abs(h.endsAt - ends) <= 30 * 60e3 ? h : null;
  const goes = pct >= 100 ? '' : headingShort(mine, pct, now);
  // The pace was of builds that are over: up-next.js's "it may end lower", in two words.
  const less = goes.startsWith('heading') && builds === 0 && mine.high - pct >= 1;
  const words = pct >= 100 ? `Full, ends ${clock(ends)}` : `Ends ${clock(ends)}${goes && `, ${goes}`}${less ? ' or lower' : ''}`;
  return { state: 'on', center: `${pct}%`, words, label: `Session ${pct}% used. ${words}.`, fill: [arc(pct), whole], reach: goes && mine.low > pct ? [arc(mine.low), whole] : null };
}

// ---- the days ----

export const FILLED_POLL_MS = 5 * 60e3;
export const REASONS_SAID = 3;

// The server's reasons (REASONS in server/lib/filled.mjs) in words, after "2 h ". One the page does
// not know yet counts among "other reasons", so what is said still adds up.
export const REASON_WORDS = Object.freeze({
  card: 'on a card',
  session: 'on a full session',
  night: "on the session's lower stop at night",
  week: 'on the weekly stop',
  nothing: 'with nothing ready',
  room: 'with room, and no build started',
  quiet: 'in quiet hours',
  off: 'with the wake-up off',
  unread: 'with the limits or the board not read',
  other: 'for other reasons'
});
const OTHER = REASON_WORDS.other;

// "40 min", "2 h", "1 h 5 min": whole minutes, so the parts add up to the total.
export const minutesWords = n => (n < 60 ? `${n} min` : n % 60 === 0 ? `${n / 60} h` : `${Math.floor(n / 60)} h ${n % 60} min`);

const isMinutes = n => Number.isInteger(n) && n >= 0 && n <= 1500;
// One day of the answer, checked; null for anything else.
function dayOf(d) {
  if (!isObject(d) || !/^\d{4}-\d{2}-\d{2}$/.test(d.day ?? '') || !Array.isArray(d.sessions) || !isMinutes(d.unread)) return null;
  if (!d.sessions.every(p => p === null || (finite(p) && p >= 0))) return null;
  const i = d.idle;
  if (i !== null && (!isObject(i) || !isObject(i.reasons) || ![i.busy, i.missing, ...Object.values(i.reasons)].every(isMinutes))) return null;
  return d;
}
// GET /api/filled's body: { builds, history, days }, or null.
export function cleanFilled(body) {
  if (!isObject(body) || !Array.isArray(body.days) || !Number.isInteger(body.builds)) return null;
  return { builds: body.builds, history: body.history === true, days: body.days.map(dayOf).filter(Boolean) };
}

// "30%, 60% and one not read at its end"
function endsWords(sessions) {
  const known = sessions.filter(p => p !== null).map(p => `${p}%`), lost = sessions.length - known.length;
  if (known.length === 0) return null;
  return list([...known, ...(lost > 0 ? [`${lost === 1 ? 'one' : lost} not read at ${lost === 1 ? 'its' : 'their'} end`] : [])]);
}
// Up to a pass of the server's checks is the clock's own unevenness.
const MISSING_FROM = 5;
const missingWords = (n, before, after) => (n >= MISSING_FROM ? `${before}${minutesWords(n)}${after}.` : null);

function sessionsSentence(d, name) {
  const { sessions, unread } = d;
  const s = sessions.length, ends = endsWords(sessions);
  const said = ends !== null ? `${name === 'Today' ? "Today's" : name === 'Yesterday' ? "Yesterday's" : 'The'} session${s === 1 ? '' : 's'} ended at ${ends}.`
    : s > 0 ? `${s === 1 ? 'One session' : `${s} sessions`} ended${name === null ? '' : ` ${name.toLowerCase()}`}, not read at ${s === 1 ? 'its' : 'their'} end.`
      // With hours unread one may have ended unseen, so "no session" is not said.
      : unread >= MISSING_FROM ? null : `No session ${name === 'Today' ? 'has ended today' : `ended${name === null ? '' : ` ${name.toLowerCase()}`}`}.`;
  return [said, missingWords(unread, "The session wasn't read for ", '')].filter(Boolean).join(' ');
}

// "Fewer than two builds ran for 3 h: 2 h on a card and 1 h with nothing ready." It says what was
// counted and not "idle": one build may have been running. The most minutes first, `most`
// of them by name (one more when it is the last), and the rest together. Null for a day with no count.
function idleSentence(idle, most, builds) {
  if (idle === null) return null;
  const by = new Map();
  for (const [key, n] of Object.entries(idle.reasons)) {
    const words = Object.hasOwn(REASON_WORDS, key) ? REASON_WORDS[key] : OTHER;
    if (n > 0) by.set(words, (by.get(words) ?? 0) + n);
  }
  const total = [...by.values()].reduce((a, b) => a + b, 0);
  const named = [...by].filter(([w]) => w !== OTHER).sort((a, b) => b[1] - a[1]);
  const shown = named.slice(0, named.length === most + 1 ? most + 1 : most);
  const rest = total - shown.reduce((sum, [, n]) => sum + n, 0);
  const parts = [...shown, ...(rest > 0 ? [[OTHER, rest]] : [])].map(([w, n]) => `${minutesWords(n)} ${w}`);
  const said = total > 0 ? `Fewer than ${countWord(builds)} builds ran for ${minutesWords(total)}${parts.length === 1 ? `, ${shown[0]?.[0] ?? OTHER}` : `: ${list(parts)}`}.`
    // With hours not counted nobody knows that.
    : idle.busy > 0 && idle.missing < MISSING_FROM ? `At least ${countWord(builds)} builds ran the whole time.` : null;
  return [said, missingWords(idle.missing, '', " weren't counted")].filter(Boolean).join(' ') || null;
}

const countWord = n => ['no', 'one', 'two', 'three', 'four'][n] ?? String(n);

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const nameOf = (day, now) => {
  const d = new Date(now), of = n => localToday(new Date(d.getFullYear(), d.getMonth(), d.getDate() - n, 12));
  return day === of(0) ? 'Today' : day === of(1) ? 'Yesterday' : null;
};
const dateWords = day => { const [y, m, d] = day.split('-').map(Number); return `${DAYS[new Date(y, m - 1, d).getDay()]} ${m}/${d}`; };

export const yesterdayOf = now => { const d = new Date(now); return localToday(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, 12)); };

// The line for one day, and the seven days a tap shows: { line, rows: [{ key, name, sessions, idle, cards }],
// foot }, or null with no answer, or nothing kept of that day. `filled` is cleanFilled's; `cards(day)`
// says how long runs stood on approval cards that day (stoodLine, card-asks.js), or null.
export function filledView(filled, day, now, cards = () => null) {
  const d = filled?.days.find(x => x.day === day);
  if (!d) return null;
  const line = [sessionsSentence(d, nameOf(day, now)), idleSentence(d.idle, REASONS_SAID, filled.builds)].filter(Boolean).join(' ');
  if (!line) return null;
  const rows = filled.days.slice(0, 7).map(x => ({ key: x.day, name: nameOf(x.day, now) ?? dateWords(x.day), sessions: sessionsSentence(x, null), idle: idleSentence(x.idle, Infinity, filled.builds), cards: cards(x.day) }));
  const foot = [
    'Reviews and helpers are not counted as builds.',
    filled.history ? null : 'The usage history could not be read or written whole, so a session may be missing.'
  ].filter(Boolean).join(' ');
  return { line, rows, foot };
}
