// Before bed (single-pane build 18): from the evening on, one folded line over the Overview that
// says what could stop the night's work, while it can still be put right. It decides, alerts and
// pushes nothing, and it never says that all is well: no line means only that nothing was found, and
// a check that could not be made is named. Checked by web/test/orbit-before-bed.test.js.
//
// The five checks: an approval card that waits on him; the session reaching its stop, at the last
// hour's pace; everything marked next waiting on him; no notifications on this device; something of
// his due the day after. That nothing at all is marked next is not one of them: the lead starts work
// that carries no mark, so it stops nothing.
import { localToday } from '../due.js';
import { clock } from './page.js';
import { BACK_MS, OLD_MS } from './awake.js';
import { cardTitle } from './board.js';
import { okWaits, okWords, isSent, unsureWords, noCardWords, AT_THE_MINI } from './live.js';
import { homeCard, besideCard } from './home-card.js';
import { waits, askTime } from './waiting.js';
import { isWord } from './your-word.js';
import { answerFor, answerView, questionText } from './answers.js';
import { splitAway } from './put-off.js';
import { ANSWER_OLD_MS, nearFive } from './up-next.js';

// The hours it may show in, by this device's clock: from two hours before the reminders' quiet
// hours start (22:00, server/lib/events.mjs) to four hours into them.
export const BED = Object.freeze({ from: 20, until: 2 });
export const BED_KEY = 'jos.bed.closed';
// A stop this close to the session's end costs the night nothing.
export const STOP_NEAR_END_MS = 10 * 60e3;

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const finite = Number.isFinite;
const list = words => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);
const hour = t => clock(t).replace(':00', '');

// The night `now` is in: { night, morning, late }, the days it starts and ends on (YYYY-MM-DD) and
// whether midnight has passed; null outside the hours. Days are counted on the calendar, so a
// change of the clocks moves none of them.
export function bedNight(now) {
  const d = new Date(now), h = d.getHours();
  const late = h < BED.until;
  if (!late && h < BED.from) return null;
  const day = n => localToday(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12));
  return late ? { night: day(-1), morning: day(0), late } : { night: day(0), morning: day(1), late };
}

// ---- closed for the night ----

// The mark, one per browser, in its storage: { night, seen }, the night he closed it on and the
// times of the cards that waited then. Another card brings the line back, and only while it waits.
export function parseBed(text) {
  let v;
  try { v = JSON.parse(text); } catch { return null; }
  return isObject(v) && typeof v.night === 'string' && Array.isArray(v.seen) ? { night: v.night, seen: v.seen.filter(finite) } : null;
}
export const isClosed = (mark, night, cards) => mark?.night === night && cards.every(c => c.times.some(t => mark.seen.includes(t)));
export const closeBed = (mark, night, cards) => ({ night, seen: [...new Set([...(mark?.night === night ? mark.seen : []), ...cards.flatMap(c => c.times)])] });

// ---- the checks: each a row, null for nothing found, or one of these ----
const UNREAD = 'unread', CHECKING = 'checking';

// The approval cards that wait, the lead's own first (it stops all he does), then the oldest:
// okWaits', each with `times`, by which the same card is known again (the prompt's and its card's).
// One answered here is none, also before the dashboard has heard of it; one the chat has and the
// dashboard not yet is one.
export function cardsUp({ payload, home = null, now }) {
  const card = homeCard(home, now);
  const { waits: others, own } = besideCard(payload.approvalWaits, card, now);
  const raw = [...(card?.live && own ? [own] : []), ...others];
  if (raw.length === 0 && card?.live && finite(card.since)) raw.push({ since: card.since, chat: true });
  return raw.flatMap(w => okWaits({ approvalWaits: [w] }).map(o => ({ ...o, times: [w.since, w.cardSince].filter(finite) })))
    .filter(w => !isSent(w)).sort((a, b) => (a.run !== null) - (b.run !== null) || a.since - b.since);
}

// What the night does to a card's reminder, by the server's `night` (server/lib/build-room.mjs).
function reminderWords(night, now) {
  if (!isObject(night) || !finite(night.from) || !finite(night.until) || now >= night.until) return null;
  const from = now < night.from ? `After ${hour(night.from)}` : null;
  if (night.reminders === 'hold') return `${from ? `${from}, no` : 'No'} reminder comes until ${hour(night.until)}.`;
  if (night.reminders === 'awake') return `${from ? `${from}, reminders` : 'Reminders'} come only while you use JarvisOS, until ${hour(night.until)}.`;
  return null;
}

function cardRow(cards, night, now) {
  if (cards.length === 0) return null;
  const [w] = cards;
  const name = w.run ?? w.who ?? 'A session';
  const where = w.answer ? unsureWords(w.run ?? w.who ?? 'the session', w.answer) : w.chat === true ? null : noCardWords(w.noCard) ?? `Answer it in ${AT_THE_MINI}.`;
  const more = cards.length === 1 ? null : `${cards.length - 1} more card${cards.length === 2 ? ' waits' : 's wait'} too.`;
  return { key: 'card', line: `${name} is waiting on your OK`, text: `${okWords(w, now)}.`, sub: [where, more, reminderWords(night, now)].filter(Boolean).join(' ') || null, to: { place: 'card' } };
}

// The session against the stop the wake-up keeps (`sessionBar`): reached, or when it would be at the
// last hour's pace, by the server's `heading`; with none of that, nothing is said.
function sessionRow(b, name, now) {
  const l = b.limits, h = isObject(b.heading) ? b.heading : null;
  if (!isObject(l) || !finite(l.session) || !finite(l.sessionBar)) return UNREAD;
  const row = (line, sub) => ({ key: 'session', line, text: `${line[0].toUpperCase()}${line.slice(1)}.`, sub, to: { place: 'usage' } });
  const ends = h?.endsAt ?? (b.hold?.why === 'session' ? b.hold.resetsAt : null);
  const resets = finite(ends) ? ` It resets at ${clock(ends)}.` : '';
  if (l.session >= l.sessionBar) return finite(ends) && ends - now < STOP_NEAR_END_MS ? null : row('the session is at its stop', `It is at ${l.session}%, and from ${l.sessionBar}% JarvisOS asks ${name} for no new build.${resets}`);
  if (!finite(h?.stopFrom) || !finite(ends) || h.stopFrom <= now || ends - h.stopFrom < STOP_NEAR_END_MS) return null;
  const at = t => nearFive(t, ends);
  const when = !finite(h.stopBy) ? `could reach its stop as early as ${at(h.stopFrom)}` : h.stopFrom < h.stopBy ? `reaches its stop between ${at(h.stopFrom)} and ${at(h.stopBy)}` : `reaches its stop at about ${at(h.stopFrom)}`;
  return row(`at the last hour's pace the session ${when}`, `From ${l.sessionBar}% JarvisOS asks ${name} for no new build.${resets}`);
}

// The board's two. What he answered waits on him no more; what he put off with Not now he has dealt
// with, so nothing is said for that alone.
function boardRows(todos, state, { morning, late }, name, now) {
  const { away } = splitAway(todos, state, questionText, now);
  const off = new Set(away.map(a => a.item));
  const onHim = t => waits(t) && answerView(state, answerFor(t), now)?.mode !== 'answered';
  const title = t => cardTitle(t).text || '(no text)';
  const first = items => `${title(items[0])}${items.length > 1 ? `, and ${items.length - 1} more` : ''}`;

  const marked = todos.filter(t => isObject(t) && t.lane !== 'done' && t.next !== undefined && t.next !== null).sort((a, b) => a.next - b.next);
  const his = marked.filter(t => !off.has(t.id));
  const next = marked.length === 0 || his.length === 0 || !marked.every(onHim) ? null
    : { key: 'next', line: 'everything marked next waits on you', text: 'Everything marked next waits on you.', sub: `${first(his)}. ${name} can still start other work.`, to: { place: 'item', id: his[0].id } };

  const time = t => askTime(t.ask.time);
  const due = todos.filter(t => onHim(t) && t.due === morning && !off.has(t.id)).sort((a, b) => (a.ask.time ?? '99').localeCompare(b.ask.time ?? '99'));
  const day = late ? 'today' : 'tomorrow', n = due.length;
  const mine = n === 0 ? null
    : { key: 'due', line: `${n === 1 ? 'one thing of yours is' : `${n} things of yours are`} due ${day}`, text: n === 1 ? `Yours ${day}: ${title(due[0])}` : `${n} things of yours are due ${day}.`,
      sub: n === 1 ? (time(due[0]) ? `At ${time(due[0])}.` : null) : `${first(due)}.`,
      // What waits on his own word has a tile of its own, so with one of those it is the first card.
      to: n === 1 || due.some(isWord) ? { place: 'item', id: due[0].id } : { place: 'due' } };
  return [next, mine];
}

// This device's notifications, by `push` (useBeforeBed.js). 'skip' is a computer: nobody takes one
// to bed, and it would be the same line every night.
const NO_PUSH = {
  off: ['gets no notifications', 'Turn them on in the chat\'s settings.'],
  blocked: ['gets no notifications', 'They are blocked for JarvisOS in this device\'s settings.'],
  unsupported: ['can\'t get notifications here', 'This browser has none.'],
  'home-screen': ['gets no notifications in this tab', 'Only the app on the home screen can have them.']
};
function pushRow(push, device) {
  const to = { place: 'push' };
  if (push === 'server-off') return { key: 'push', line: 'no device gets notifications now', text: 'No device gets notifications now.', sub: 'They are not set up on the server.', to };
  if (!Object.hasOwn(NO_PUSH, push)) return null;
  const [what, sub] = NO_PUSH[push];
  return { key: 'push', line: `this ${device} ${what}`, text: `This ${device} ${what}.`, sub, to };
}

// ---- the line ----

// { line, rows, cards }, or null for nothing to show. `bed` is bedNight's, `back` when this page last
// came back or was opened (a read that isn't there yet is then still on its way), `payload` and
// `payloadAt` the dashboard and when it was read, `answer` GET /api/proactive's, `mine` what this
// device knows of itself ({ pair, push, device }) and `mark` what he closed. A device that isn't paired is shown nothing.
//   rows   [{ key, text, sub, to }], the ones that stop most first; `to` is the place each opens
//   cards  cardsUp's, for closeBed
export function beforeBedView({ bed, now, back, payload, payloadAt, home = null, board, answers = null, answer = null, roster, mine, mark = null }) {
  if (bed === null || mine.pair === 'no') return null;
  const missing = now - back < BACK_MS ? CHECKING : UNREAD;
  const fresh = at => Math.abs(now - at) <= OLD_MS;
  const dash = fresh(payloadAt) && Array.isArray(payload?.approvalWaits);
  const b = isObject(answer?.builds) && Math.abs(now - answer.generatedAt) < ANSWER_OLD_MS && isObject(answer.builds.night) ? answer.builds : null;
  const cards = dash ? cardsUp({ payload, home, now }) : [];
  if (isClosed(mark, bed.night, cards)) return null;
  const name = roster?.agents?.[0]?.name ?? 'the lead';
  // Until the answers are read, what he answered or put off is not known: they are waited for a
  // while, and without them the board's word stands.
  const known = board.loaded && fresh(board.readAt) && !(missing === CHECKING && (answers?.can ?? null) === null);
  const onBoard = known ? boardRows(board.todos, answers, bed, name, now) : [missing];

  const checks = mine.pair !== 'yes' ? [['what could stop the night', missing]] : [
    ['the approval cards', dash ? cardRow(cards, b?.night, now) : missing],
    ['the session limit', b === null ? missing : sessionRow(b, name, now)],
    ['the board', onBoard[0]],
    ['this device\'s notifications', mine.push === null || mine.push === UNREAD ? missing : pushRow(mine.push, mine.device)],
    ['the board', onBoard[1] ?? null]
  ];
  if (checks.some(([, found]) => found === CHECKING)) return null;
  const rows = checks.map(([, found]) => found).filter(isObject);
  const missed = checks.filter(([, found]) => found === UNREAD).map(([what]) => what);
  if (rows.length === 0 && missed.length === 0) return null;
  const more = rows.length - 1;
  const said = rows.length === 0 ? '' : `${rows[0].line}${more > 0 ? `, and ${more} more thing${more === 1 ? '' : 's'}` : ''}.`;
  const not = missed.length === 0 ? '' : `couldn't check ${list(missed)}.`;
  return { line: `Before bed: ${said}${said && not ? ` C${not.slice(1)}` : not}`, rows, cards };
}
