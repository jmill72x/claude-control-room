// Stepping out (single-pane build 23): before the owner leaves, what waits on him now and could
// stop the work, and the first words of a message to the lead, which he changes and sends himself.
// Nothing here sends, decides or alerts. The message box's side is out-box.js.
// Checked by web/test/orbit-stepping-out.test.js.
//
// The drafted words are the three below, and only the time in them changes. They give no OK for
// anything: what needs one is to wait for him.
import { localToday } from '../due.js';
import { clock } from './page.js';
import { BACK_MS, OLD_MS } from './awake.js';
import { cardTitle } from './board.js';
import { unsureWords, noCardWords, AT_THE_MINI, isSent } from './live.js';
import { healCards } from './loops.js';
import { waits, plain } from './waiting.js';
import { isWord, askedAt } from './your-word.js';
import { shortDay } from './put-off.js';
import { ANSWER_OLD_MS } from './up-next.js';
import { cardsUp, sessionRow, boardRows, pushRow, closeBed, isClosed, UNREAD, CHECKING } from './before-bed.js';

const MIN = 60e3, HOUR = 60 * MIN;
const pad = n => String(n).padStart(2, '0');
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = words => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---- when he is back ----

// The hours are Remind me's: the morning is the next one he wakes to, and the evening is
// tomorrow's once today's is an hour away or less. The hour runs with the clock, to the next five
// minutes; the other two are fixed when the sheet opens, so no button turns into another one.
const MORNING = 8, EVENING = 19, FIVE = 5 * MIN;
const onDay = (now, days, h) => { const d = new Date(now); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, h).getTime(); };
export function outTimes(opened) {
  const evening = onDay(opened, 0, EVENING);
  const later = [
    { key: 'evening', at: evening - opened > HOUR ? evening : onDay(opened, 1, EVENING) },
    { key: 'morning', at: onDay(opened, new Date(opened).getHours() < 5 ? 0 : 1, MORNING) }
  ];
  return [{ key: 'hour', at: null }, ...later.sort((a, b) => a.at - b.at)];
}
export const timeOf = (t, now) => (t.key === 'hour' ? Math.ceil((now + HOUR) / FIVE) * FIVE : t.at);
export function timeLabel(t, now) {
  if (t.key === 'hour') return '1 hour';
  return `${localToday(new Date(t.at)) === localToday(new Date(now)) ? 'This' : 'Tomorrow'} ${t.key}`;
}

// The clock's time, with the zone beside it in the hour that comes twice when the clocks go back.
function clockWords(at) {
  if (clock(at) !== clock(at - HOUR) && clock(at) !== clock(at + HOUR)) return clock(at);
  const zone = new Intl.DateTimeFormat('en-US', { hour: 'numeric', timeZoneName: 'short' }).formatToParts(at).find(p => p.type === 'timeZoneName')?.value;
  return zone ? `${clock(at)} ${zone}` : clock(at);
}
const dayOf = at => shortDay(localToday(new Date(at)));
// "Tue, Dec 22, 6:00 PM", the same moment on the button and in the draft.
export const dayTime = at => `${dayOf(at)}, ${clockWords(at)}`;

// The date and time box: its text for a time, and back (null for a half-typed one). A time that a
// change of the clocks skips comes back as the one an hour on, which is what the button then says.
export const MAX_DAYS = 30;
export const boxValue = t => { const d = new Date(t); return `${localToday(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const lastDayAt = now => { const d = new Date(now); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + MAX_DAYS, 23, 59).getTime(); };
export function pickedAt(value) {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(String(value ?? ''));
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  return new Date(y, mo - 1, d, h, mi).getTime();
}
export function pickProblem(t, now) {
  if (t === null) return 'Pick a day and a time';
  if (t <= now) return 'That time has passed';
  return t > lastDayAt(now) ? `${MAX_DAYS} days ahead at most` : null;
}

// ---- the draft ----

export const KEEP = 'Keep building.';
export const SAVE = 'Save any step that needs my OK until I\'m back.';
export const outText = at => `I'm out until ${clockWords(at)} on ${dayOf(at)}. ${KEEP} ${SAVE}`;

// ---- what waits ----

// What Before bed's line said when the sheet opened (`view`, beforeBedView's), so the sheet does
// not say it again: { n, keys, mark, night }, or null. Its cards are one row there and are counted
// one by one here. They are known as its own mark knows them, so one that comes later is said here.
export const bedTold = (view, night, now) => (view === null || view.rows.length === 0 ? null
  : { n: view.rows.reduce((n, r) => n + (r.key === 'card' ? view.cards.length : 1), 0), keys: view.rows.map(r => r.key), mark: closeBed(null, night, view.cards, now), night });

const SOURCES = { cards: 'the approval cards', board: 'the board', session: 'the session limit', push: 'this device\'s notifications', needs: 'Needs you' };

function cardRow(w, lead, now) {
  const name = w.run ?? w.who ?? 'A session';
  const where = w.answer ? unsureWords(name, w.answer) : w.chat === true ? null : noCardWords(w.noCard) ?? `Answer it in ${AT_THE_MINI}.`;
  const held = w.run === null && w.who === lead ? `${lead} reads nothing you send until it is answered.` : null;
  return { kind: 'card', key: `card:${w.prompt}:${w.card}`, card: { prompt: w.prompt, card: w.card }, text: `${name} is waiting on your OK${w.tool ? ` (${w.tool})` : ''}`,
    sub: [`Since ${askedAt(new Date(w.since).toISOString(), now)}.`, where, held].filter(Boolean).join(' '), to: { place: 'card' } };
}
const more = r => ({ ...r, kind: 'more' });

// { line, rows, status, silent, told }: the line over the list, the rows ({ kind, key, of, text, sub, to }, `of`
// the source each came from), and what could not be read, or not yet. `since` is when this page last
// came back or was opened, `opened` when the sheet was, `told` bedTold's, `needs` the number Needs you
// itself shows, null while that is a dash (needsCount.js); the rest are beforeBedView's.
export function outView({ now, since, opened, payload, payloadAt, down = null, home = null, board, answers = null, answer = null, roster, mine, bed = null, told: held = null, needs = null }) {
  const missing = from => (now - from < BACK_MS ? CHECKING : UNREAD);
  const fresh = at => Math.abs(now - at) <= OLD_MS;
  const name = roster?.agents?.[0]?.name ?? 'the lead';
  const got = {};
  // Before bed says it only in its hours: past them all it held is said here.
  const told = held !== null && bed?.night === held.night ? held : null;

  if (!fresh(payloadAt) || !Array.isArray(payload?.approvalWaits)) got.cards = missing(since);
  else {
    const questions = (Array.isArray(payload.needsYou) ? payload.needsYou : []).filter(w => w?.kind === 'question' && Number.isFinite(w.since) && !isSent(w));
    got.cards = [
      down !== null && { kind: 'down', key: 'down', text: `${name} is offline`, sub: 'No work goes on until he is back. Restart him from the top of this page.', to: { place: 'down' } },
      ...cardsUp({ payload, home, now }).map(w => cardRow(w, name, now)),
      ...questions.map(w => more({ key: `ask:${w.key ?? w.since}`, text: `${plain(w.who) ?? 'A session'} is waiting on an answer`, sub: `Since ${askedAt(new Date(w.since).toISOString(), now)}. Answer it in ${AT_THE_MINI}.`, to: { place: 'heal' } })),
      ...healCards(payload.loops, now).filter(c => c.restart === true).map(c => more({ key: c.key, text: c.title, sub: 'Its card is in Needs you.', to: { place: 'heal' } }))
    ].filter(Boolean);
  }

  // As in Before bed: until the answers are read, what he answered is not known, and the board waits for them a while.
  const early = missing(since) === CHECKING && (answers?.can ?? null) === null;
  if (!board.loaded || !fresh(board.readAt) || early) got.board = missing(since);
  else {
    const day = bed ?? { morning: localToday(new Date(now)), late: true };
    const words = board.todos.filter(t => waits(t) && isWord(t)).map(t => ({ t, at: Date.parse(t.ask.asked ?? '') || Infinity })).sort((a, b) => (a.at === b.at ? 0 : a.at - b.at));
    // One of his word's is said once, as that, also when it is due.
    const [next] = boardRows(board.todos, answers, day, name, now), [, due] = boardRows(board.todos.filter(t => !isWord(t)), answers, day, name, now);
    got.board = [
      ...words.map(({ t, at }) => ({ kind: 'word', key: `word:${t.id}`, text: `Waiting on your word: ${cardTitle(t).text || '(no text)'}`, sub: at === Infinity ? null : `Asked ${askedAt(t.ask.asked, now)}.`, to: { place: 'item', id: t.id } })),
      ...[next, due].filter(isObject).map(more)
    ];
  }

  const b = isObject(answer?.builds) && Math.abs(now - answer.generatedAt) < ANSWER_OLD_MS && isObject(answer.builds.night) ? answer.builds : null;
  const session = b === null ? missing(since) : sessionRow(b, name, now);
  got.session = isObject(session) ? [more(session)] : session ?? [];
  const push = mine.pair === 'no' ? null : mine.pair !== 'yes' || mine.push === null || mine.push === UNREAD ? missing(opened) : pushRow(mine.push, mine.device);
  got.push = isObject(push) ? [more(push)] : push ?? [];

  // All that waits on him, by the count at the top of Needs you. Its number is a dash when one of the
  // two reads above is missing, and then that one is named.
  got.needs = needs === null ? (Array.isArray(got.cards) && Array.isArray(got.board) ? missing(since) : [])
    : needs === 0 ? [] : [{ kind: 'count', key: 'count', text: needs === 1 ? '1 thing waits in Needs you' : `${needs} things wait in Needs you`, to: { place: 'heal' } }];

  const isTold = r => told !== null && (r.card ? isClosed(told.mark, told.night, [r.card]) : told.keys.includes(r.key));
  const rows = Object.keys(SOURCES).filter(k => Array.isArray(got[k])).flatMap(of => got[of].map(r => ({ ...r, of }))).filter(r => !isTold(r))
    .map((r, _, all) => (r.kind === 'count' ? { ...r, sub: all.some(o => o.of === 'cards' || o.of === 'board') ? 'Some of them may be listed here too.' : 'Decisions, things to do and the rest of its list.' } : r));
  const named = what => Object.keys(SOURCES).filter(k => got[k] === what);
  const unread = named(UNREAD), checking = named(CHECKING);

  const n = kind => rows.filter(r => r.kind === kind).length;
  const found = [
    n('down') > 0 && `${name} is offline`,
    n('card') > 0 && plural(n('card'), 'approval card'),
    n('word') > 0 && `${plural(n('word'), 'thing')} waiting on your word`
  ].filter(Boolean);
  if (n('more') > 0) found.push(found.length === 0 ? plural(n('more'), 'thing') : plural(n('more'), 'more thing'));
  const beside = told === null ? null : found.length > 0 ? `Before bed lists ${told.n} more.` : `Before bed lists ${plural(told.n, 'thing')}.`;
  const tail = unread.length > 0 ? 'not everything could be checked.' : checking.length > 0 ? 'still checking.' : null;
  const first = [found.length > 0 && `${list(found)}.`, beside].filter(Boolean).join(' ');
  const line = `Before you go: ${first === '' ? tail ?? 'nothing found that would stop the work. An approval card can still come up.' : tail === null ? first : `${first} ${tail[0].toUpperCase()}${tail.slice(1)}`}`;
  const status = [unread.length > 0 && `Couldn't check ${list(unread.map(k => SOURCES[k]))}.`, checking.length > 0 && `Still checking ${list(checking.map(k => SOURCES[k]))}.`].filter(Boolean).join(' ') || null;
  return { line, rows, status, silent: [...unread, ...checking, ...(needs === null ? ['needs'] : [])],
    told: held === null ? null : told === null ? { text: 'Before bed', sub: 'Its hours are over. What still waits is listed here.', to: null } : { text: 'Open Before bed', sub: 'Its line on the Overview names them.', to: {} } };
}

// The rows as they stand on the open sheet: each keeps its place, a new one goes under the last,
// and one that no longer waits stays there and says so, so nothing moves under a finger. While its
// source can't be read a row stands as it was.
const same = (a, b) => (a.card && b.card ? (a.card.card !== null && b.card.card !== null ? a.card.card === b.card.card : a.card.prompt === b.card.prompt) : a.key === b.key);
export function keepRows(was, view) {
  const fresh = view.rows.filter(r => !was.some(w => same(w, r)));
  return [
    ...was.map(w => view.rows.find(r => same(w, r)) ?? (view.silent.includes(w.of) ? w : { ...w, to: null, sub: 'No longer waits.' })),
    ...fresh
  ];
}

export const NOT_PAIRED = 'This device isn\'t paired, so it can\'t send a message. The Chat tab says how to pair it.';
