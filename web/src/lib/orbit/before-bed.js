// Before bed (single-pane build 18): from the evening on, one folded line over the Overview that
// says what could stop the night's work, while it can still be put right. It decides, alerts and
// pushes nothing, and it never says that all is well: no line means only that nothing was found, and
// a check that could not be made is named. Checked by web/test/orbit-before-bed.test.js.
//
// First, the lead being offline (`down`, the alert strip's own word, lib/orbit/recover.js): then
// none of the rest is worked on. It is said only when he is, never that it could not be checked:
// the approval cards come with the same read, and say so.
//
// The five checks: an approval card that waits on him; the session reaching its stop, at the last
// hour's pace; everything marked next waiting on him; no notifications on this device; something of
// his due the day after. That nothing at all is marked next is not one of them: the lead starts work
// that carries no mark, so it stops nothing.
import { localToday } from '../due.js';
import { clock } from './page.js';
import { BACK_MS, OLD_MS } from './awake.js';
import { cardTitle } from './board.js';
import { okWaits, okWords, isSent, unsureWords, noCardWords, refusesWords, AT_THE_MINI } from './live.js';
import { homeCard, besideCard } from './home-card.js';
import { waits, askTime } from './waiting.js';
import { isWord } from './your-word.js';
import { answerFor, answerView, questionText } from './answers.js';
import { splitAway } from './put-off.js';
import { hourWords } from './refused.js';
import { ANSWER_OLD_MS, nearFive } from './up-next.js';
import { asksLine } from './card-asks.js';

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

// The mark, one per browser, in its storage: { night, cards, prompts }, the night he closed it on
// and what waited then. A card is known by its own time (`cards`). Its prompt's time alone is not
// enough: the server can list a later card under it. So a prompt is kept with the latest time a
// card under it can have and still be the one he closed on (`prompts`, [[prompt, until]]): its
// card's own, or a few seconds past the tap when it had none yet. Another card brings the line
// back, and only while it waits. A mark from before the two were apart ({ night, seen }) is read
// as cards.
export const CARD_LAG_MS = 10e3;
export function parseBed(text) {
  let v;
  try { v = JSON.parse(text); } catch { return null; }
  const cards = isObject(v) ? v.cards ?? v.seen : null;
  if (typeof v?.night !== 'string' || !Array.isArray(cards)) return null;
  const prompts = Array.isArray(v.prompts) ? v.prompts.filter(p => Array.isArray(p) && p.length === 2 && p.every(finite)) : [];
  return { night: v.night, cards: cards.filter(finite), prompts };
}
const isKnown = (mark, { prompt, card }) => (card === null
  ? mark.cards.includes(prompt) || mark.prompts.some(([p]) => p === prompt)
  : mark.cards.includes(card) || mark.prompts.some(([p, until]) => p === prompt && card <= until));
export const isClosed = (mark, night, cards) => mark?.night === night && cards.every(c => isKnown(mark, c));
export function closeBed(mark, night, cards, now) {
  const was = mark?.night === night ? mark : { cards: [], prompts: [] };
  const until = new Map(was.prompts);
  for (const c of cards) until.set(c.prompt, Math.max(until.get(c.prompt) ?? 0, c.card ?? now + CARD_LAG_MS));
  return { night, cards: [...new Set([...was.cards, ...cards.map(c => c.card).filter(finite)])], prompts: [...until] };
}

// ---- the checks: each a row, null for nothing found, or one of these ----
// Stepping out (stepping-out.js) makes the same ones, at any hour.
export const UNREAD = 'unread', CHECKING = 'checking';

// The approval cards that wait, the lead's own first (it stops all he does), then the oldest:
// okWaits', each with the times it is known again by: `prompt`, and `card`, its card's own or null.
// One answered here is none, also before the dashboard has heard of it; one the chat has and the
// dashboard not yet is one. A prompt listed with no card yet, while the chat has a card that is on
// no prompt, is taken for that card's, so closing in a card's first minute knows it afterwards:
// only when it is the one such prompt and no run's. Else the card stands as one more, since a
// wrong pair would hide the other one's card.
export function cardsUp({ payload, home = null, now }) {
  const card = homeCard(home, now);
  const { waits: others, own } = besideCard(payload.approvalWaits, card, now);
  let raw = [...(card?.live && own ? [own] : []), ...others];
  if (card?.live && finite(card.since) && !raw.some(w => w?.cardSince === card.since)) {
    const open = raw.filter(w => finite(w?.since) && !finite(w.cardSince));
    const bare = open.length === 1 && (open[0].run ?? null) === null ? open[0] : null;
    raw = bare ? raw.map(w => (w === bare ? { ...w, cardSince: card.since } : w)) : [...raw, { since: card.since, cardSince: card.since, chat: true, refusesAt: card.p.refusesAt }];
  }
  return raw.flatMap(w => okWaits({ approvalWaits: [w] }).map(o => ({ ...o, prompt: w.since, card: finite(w.cardSince) ? w.cardSince : null })))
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
  // One that refuses itself waits for no morning, so its reminders are not the point.
  const over = refusesWords(w, now);
  const cost = over ? `${over}. Nothing in it runs then, and ${name} goes on without it.` : null;
  return { key: 'card', line: `${name} is waiting on your OK`, text: `${okWords(w, now)}.`, sub: [where, cost, more, over ? null : reminderWords(night, now)].filter(Boolean).join(' ') || null, to: { place: 'card' } };
}

// The session against the stop the wake-up keeps (`sessionBar`): reached, or when it would be at the
// last hour's pace, by the server's `heading`; with none of that, nothing is said.
export function sessionRow(b, name, now) {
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
export function boardRows(todos, state, { morning, late }, name, now) {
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
export function pushRow(push, device) {
  const to = { place: 'push' };
  if (push === 'server-off') return { key: 'push', line: 'no device gets notifications now', text: 'No device gets notifications now.', sub: 'They are not set up on the server.', to };
  if (!Object.hasOwn(NO_PUSH, push)) return null;
  const [what, sub] = NO_PUSH[push];
  return { key: 'push', line: `this ${device} ${what}`, text: `This ${device} ${what}.`, sub, to };
}

// ---- the day's cards ----

// How many approval cards ended on the night's own day, by what each was (NEXT §205): the
// server's count (`cardCount` in /api/dashboard, server/lib/card-count.mjs), numbers under
// fixed keys, worded here. It stops nothing, so it is no row and never brings the line up: it
// stands under the rows when there are some. By who asked and for what when the server has that
// for the whole day (asksLine, card-asks.js); this is what is said otherwise. Null with no count for that day. The keys and
// their order are the server's COUNT_KEYS.
export const COUNT_WORDS = Object.freeze({
  land: ['landing', 'landings'],
  agent: ['agent start', 'agent starts'],
  changes: ['that changed something', 'that changed something'],
  reads: ['that only read', 'that only read'],
  unknown: ['that couldn\'t be told', 'that couldn\'t be told']
});
export const COUNT_MAX = 9999;
export function countLine(cardCount, bed) {
  const day = isObject(cardCount) && Array.isArray(cardCount.days) ? cardCount.days.find(d => isObject(d) && d.day === bed.night) : null;
  if (!isObject(day?.counts)) return null;
  const n = key => (Number.isSafeInteger(day.counts[key]) && day.counts[key] <= COUNT_MAX ? day.counts[key] : 0);
  const parts = Object.keys(COUNT_WORDS).map(key => [key, n(key)]).filter(([, c]) => c > 0);
  const total = parts.reduce((sum, [, c]) => sum + c, 0);
  if (total === 0) return null;
  return `${total} card${total === 1 ? '' : 's'} ${bed.late ? 'yesterday' : 'today'}: ${parts.map(([key, c]) => `${c} ${COUNT_WORDS[key][c === 1 ? 0 : 1]}`).join(', ')}.`;
}

// What a card costs that comes in the night with nobody here, where the channel has the shorter limit
// for it (`nightCard`, refused.js); nothing without one. No row either: it is no fault.
const nightWords = home => (home?.nightCard ? { night: `From ${hourWords(home.nightCard.from)} to ${hourWords(home.nightCard.until)}, while nobody uses JarvisOS, an approval card refuses itself after ${home.nightCard.minutes} minutes, and the work goes on without it.` } : {});

// ---- the line ----

// { line, rows, cards }, or null for nothing to show. `bed` is bedNight's, `back` when this page last
// came back or was opened (a read that isn't there yet is then still on its way), `payload` and
// `payloadAt` the dashboard and when it was read, `answer` GET /api/proactive's, `mine` what this
// device knows of itself ({ pair, push, device }) and `mark` what he closed. `down` is the alert that says the lead is offline, or null. A device that isn't paired is shown nothing.
//   rows   [{ key, text, sub, to }], the ones that stop most first; `to` is the place each opens
//   cards  cardsUp's, for closeBed
//   count  asksLine's, else countLine's, or null: the day's approval cards, shown under the rows
//   night  nightWords', shown after it; only while the channel has the shorter limit
export function beforeBedView({ bed, now, back, payload, payloadAt, down = null, home = null, board, answers = null, answer = null, roster, mine, mark = null }) {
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
    ['the lead', dash && down !== null ? { key: 'down', line: `${name} is offline`, text: `${name} is offline.`, sub: 'The night\'s work waits until he is back. Restart him from the top of this page.', to: { place: 'down' } } : null],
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
  return { line: `Before bed: ${said}${said && not ? ` C${not.slice(1)}` : not}`, rows, cards, count: dash ? asksLine(payload.cardCount, bed, name) ?? countLine(payload.cardCount, bed) : null, ...nightWords(home) };
}
