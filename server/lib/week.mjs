// "The week in a minute" (GET /api/week; docs/readme/the-week-in-a-minute.md): from Sunday at 6 PM until
// Monday is over, one card on the Overview says how the week went, and Listen reads the same words.
//
// The words are made here, from what this server keeps anyway, and no model writes them. In them are
// numbers and the names Try it once has on the Overview already: no title of the board, no message and
// no commit's words.
//
// - The week is the seven days up to Sunday, 6 PM, by the clock on the wall. Everything counted has a
//   time of its own, and only what lies in the week counts, so the card says the same on Monday night
//   as at its first minute, over a restart too, and nothing is stored for it.
// - A number that can't be read whole is left out, never guessed and never 0. With fewer than
//   NUMBERS_MIN of the four there is no card.
// - It tells nobody: no notification, no event, no timer.
import { createHash } from 'node:crypto';
import { aboutOf, DROP, STEPS } from './answers.mjs';
import { choiceOf } from './choice-note.mjs';
import { sessionEnds } from './filled.mjs';
import { monthDay } from './morning-words.mjs';
import { localDay } from './put-off.mjs';
import { storyOf } from './story-note.mjs';
import { TRY_ROWS } from './tried-text.mjs';

// `false`, and a restart, takes the card off every page.
export const WEEK_ON = true;
export const WEEK_HOUR = 18;
export const NUMBERS_MIN = 3;
export const NAMES_SAID = 3;
export const LOOKS_AT_ONCE = 4; // each is a program started
const DAY_MS = 24 * 3600e3;

// The week the card speaks of now, or null while there is none: { before, from, to, until }. `before`
// is when the week before began.
export function weekAt(now) {
  const d = new Date(now), back = d.getDay();
  const sunday = (days, hour) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - back + days, hour).getTime();
  const to = sunday(0, WEEK_HOUR), until = sunday(2, 0);
  return now >= to && now < until ? { before: sunday(-14, WEEK_HOUR), from: sunday(-7, WEEK_HOUR), to, until } : null;
}

// ---- the numbers ----

// His taps of (from, to] in the chat's messages, in the order they are kept: { questions, cards }, or
// null when the thread began later or a line of those days is lost (the numbers they carry have a gap).
//   questions  answered on their cards, by a button under a message of the lead's in Chat, or as the
//              question of the day (its record says so, lib/story-note.mjs; a swap is no answer): each
//              once, however often he answered it again and in however many messages. Any other answer
//              he typed in Chat can't be told from any other message, so none is counted, and the words
//              say so.
//   cards      approval cards he tapped Allow or Deny on
export function tapsIn(messages, from, to) {
  if (!Array.isArray(messages) || !(messages[0]?.at <= from)) return null;
  const questions = new Set();
  let cards = 0;
  for (const [i, m] of messages.entries()) {
    if (i > 0 && m.at > from && messages[i - 1].at <= to && m.seq !== messages[i - 1].seq + 1) return null;
    if (!(m.at > from && m.at <= to)) continue;
    if (m.from === 'jeff' && m.kind === 'verdict' && ['allow', 'deny'].includes(m.meta?.behavior)) cards++;
    const about = aboutOf(m), choice = choiceOf(m), story = storyOf(m);
    if (about !== null && about.choice !== STEPS && about.choice !== DROP) questions.add(`${about.item} ${about.shown}`);
    if (choice !== null) questions.add(choice.message);
    if (story !== null && !story.swap) questions.add(`story ${story.id}`);
  }
  return { questions: questions.size, cards };
}

// The average of the sessions that ended in (from, to], or null when it would not stand for them: the
// readings began later, miss more than a day in all, or miss the end of more than one in five.
function average(readings, { ends, gaps }, from, to) {
  if (!(readings[0]?.t <= from)) return null;
  if (gaps.reduce((sum, [a, b]) => sum + Math.max(0, Math.min(b, to) - Math.max(a, from)), 0) > DAY_MS) return null;
  const mine = ends.filter(e => e.at > from && e.at <= to), known = mine.filter(e => e.pct !== null);
  if (known.length === 0 || (mine.length - known.length) * 5 > mine.length) return null;
  return Math.round(known.reduce((sum, e) => sum + Math.min(100, e.pct), 0) / known.length);
}
// How full the week's sessions ended (lib/filled.mjs, sessionEnds) and the week before's: { pct, was }, `was`
// null when that one can't be said; or null. `readings` are the usage history's, the oldest first.
export function fullness(readings, { before, from, to }) {
  const seen = sessionEnds(readings, to); // it reads none that came after `to`
  const pct = average(readings, seen, from, to);
  return pct === null ? null : { pct, was: average(readings, seen, before, from) };
}

// The names of the new things that came in the week, the newest first: of the rows the page is told of
// (`seen`, lib/tried.mjs), without the ones he hid. A row's `since` is a day, so a Sunday's is the week's
// that ends on it.
export function namesIn(seen, from, to, rows = TRY_ROWS) {
  const first = localDay(from), last = localDay(to);
  return rows.filter(r => r.since > first && r.since <= last && Object.hasOwn(seen ?? {}, r.id) && seen[r.id].hidden !== true)
    .sort((a, b) => (a.since === b.since ? 0 : a.since > b.since ? -1 : 1)).map(r => r.name.replaceAll('{device}', 'device'));
}

// ---- the words ----

const list = words => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

// Each says what is counted and no more: a page put in place without a restart, and a card he answered
// somewhere else, are in no count here, so neither line may read as if there was none.
const updatesLine = n => (n === 0 ? 'JarvisOS did not restart with anything new.' : `JarvisOS restarted with something new ${n === 1 ? 'once' : `${n} times`}.`);
function tapsLine({ questions: q, cards: c }) {
  const asked = `You answered ${q === 0 ? 'no question on its card' : q === 1 ? '1 question on its card' : `${q} questions on their cards`}, with a button in Chat or as the question of the day, and `;
  return `${asked}${c === 0 ? 'no approval card' : `tapped Allow or Deny on ${c} approval card${c === 1 ? '' : 's'}`} in JarvisOS.`;
}
function fullLine({ pct, was }) {
  const than = was === null ? '' : pct === was ? ', the same as the week before' : `, ${pct > was ? 'up' : 'down'} from ${was}% the week before`;
  return `The sessions ended ${pct}% full on average${than}.`;
}

// The card's sentences, or null under NUMBERS_MIN numbers. Each part is null when it could not be read.
export function weekLines({ updates, taps, full, names }) {
  if ((updates === null ? 0 : 1) + (taps === null ? 0 : 2) + (full === null ? 0 : 1) < NUMBERS_MIN) return null;
  return [
    updates === null ? null : updatesLine(updates),
    taps === null ? null : tapsLine(taps),
    full === null ? null : fullLine(full),
    names.length === 0 ? null : `New${names.length > NAMES_SAID ? ', among others' : ''}: ${list(names.slice(0, NAMES_SAID))}.`
  ].filter(Boolean);
}
// The same, to be read aloud.
function spoken(lines, to) {
  const d = new Date(to);
  return `The week up to Sunday, ${monthDay(d.getMonth() + 1, d.getDate())}. ${lines.join(' ').replace(/(\d)%/g, '$1 percent')} That’s it.`;
}

// Not This morning's shape of an id (w_): the page has a button for each, and only its own turns to Stop.
export const WEEK_ID = /^k_[0-9a-f]{16}$/;
export const weekIdOf = text => `k_${createHash('sha256').update(text).digest('hex').slice(0, 16)}`;

// `starts` is lib/starts.mjs's; `news(from, to)` whether a version brought anything he could notice
// (lib/heal-programs.mjs), null where git can't be read; `messages()` the chat's, null with the chat off;
// `history(from)` the usage readings since a time, { ok, readings }; `tried()` the new things by id.
// One that fails costs its own part alone.
export function createWeek({ starts, news = null, messages, history, tried, now = Date.now, log = line => console.error(line) }) {
  const known = new Map(); // two versions -> whether that was news: it can't change
  const said = new Set();  // the parts whose failure was logged
  let last = null;         // the words handed out last, { id, text, until }
  let making = null;

  const part = async (name, read, instead = null) => {
    try {
      const got = await read();
      said.delete(name);
      return got;
    } catch (err) {
      if (!said.has(name)) log(`week: ${name} could not be read (${err?.code ?? err?.name ?? 'error'})`);
      said.add(name);
      return instead;
    }
  };

  // How many restarts brought something new: the starts onto a version that never ran before, without those that
  // changed only tests or notes.
  async function updatesOf({ from, to }) {
    const { state, runs } = starts.firstRuns(from, to);
    if (state !== 'ok' || (runs.length > 0 && news === null)) return null;
    const left = runs.filter(r => !known.has(r.join(' ')));
    const look = async () => { for (let r = left.shift(); r; r = left.shift()) known.set(r.join(' '), await news(...r)); };
    const looks = await Promise.allSettled(Array.from({ length: LOOKS_AT_ONCE }, look));
    const failed = looks.find(l => l.status === 'rejected');
    if (failed) throw failed.reason;
    return runs.filter(r => known.get(r.join(' '))).length;
  }

  async function makeNow() {
    const w = WEEK_ON ? weekAt(now()) : null;
    if (w === null) { known.clear(); return null; }
    const [updates, taps, full, names] = await Promise.all([
      part('what went live', () => updatesOf(w)),
      part('the chat', () => tapsIn(messages(), w.from, w.to)),
      part('the usage history', () => { const { ok, readings } = history(w.before - DAY_MS); return ok ? fullness(readings, w) : null; }),
      part('the new things', async () => namesIn(await tried(), w.from, w.to), [])
    ]);
    const lines = weekLines({ updates, taps, full, names });
    if (lines === null) return null;
    const text = spoken(lines, w.to), id = weekIdOf(text);
    last = { id, text, until: w.until };
    // `answers`: the week's answers are in it, so the page doesn't count them a second time.
    return { id, from: w.from, to: w.to, until: w.until, answers: taps !== null, lines, text };
  }
  // The card now, or null.
  const make = () => (making ??= makeNow().finally(() => { making = null; }));

  // The words of an id this server handed out, or null.
  async function text(id) {
    if (typeof id !== 'string' || !WEEK_ID.test(id)) return null;
    if (last?.id !== id) await make();
    return last?.id === id && now() < last.until ? last.text : null;
  }
  return { make, text };
}
