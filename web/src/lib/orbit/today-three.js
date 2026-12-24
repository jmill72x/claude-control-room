// The things for today (NEXT §182): at most three of the asks that wait on him, to answer from the
// brief in Chat and from This morning. They are chosen from the board as it is when he looks,
// never from the brief's text, so one that was answered, cleared or added since is right here too.
//
// - The order is the brief's: P0 first, then what waits on his own words whatever its priority
//   (something stands still for them), then what is overdue or due within a week, then P1. Among
//   the P0s too, one that waits on his words comes first. Nothing else is a thing for today, so
//   there can be fewer than three.
// - Left out: what he put off with Not now, what has its answer from any device, what he set a
//   reminder for that has not come, and what he asked the steps for until Jarvis replies.
// - None is picked before the board, his answers and his reminders are read: one he answered on
//   another device, or set aside until later, would be offered again. When the reminders can't be
//   read the things are shown all the same, and a line says so.
// - Nothing here answers. The button opens "Answer one at a time" (question-run.js) with these
//   alone. One that waits on his own words is named and has no button.
// Plain functions, checked by web/test/orbit-today-three.test.js; TodayThree.jsx draws them.
import { waitingCards, dueSoon, waits } from './waiting.js';
import { splitAway } from './put-off.js';
import { answerView, questionText } from './answers.js';
import { dueReminders, reminderOf } from './reminders.js';
import { listAge, ageState, unsureEmpty } from './list-age.js';
import { isWord, readWords } from './your-word.js';
import { dateOf } from './morning.js';

export const THREE = 3;

// 0 for a P0, 1 for one that waits on his own words, 2 for one overdue or due within a week, 3 for a
// P1; null for what is not for today.
const tierOf = (t, soon) => (t.priority === 'P0' ? 0 : isWord(t) ? 1 : soon !== null ? 2 : t.priority === 'P1' ? 3 : null);

// The cards for today, the first ones first, three at most. `items` is the board's list, `answers`
// the answer desk's state, `reminders` theirs.
export function pickThree({ items, answers, reminders = null, roster, now }) {
  const today = dateOf(now);
  const reminded = dueReminders(reminders, now);
  const { here } = splitAway(items, answers, questionText, now, reminded);
  const cards = waitingCards({ items: here, reminded, today, roster, now });
  const byId = new Map([...cards.word, ...cards.due, ...cards.decide].map(c => [c.itemId, c]));
  const found = [];
  here.forEach((t, order) => {
    if (!waits(t)) return;
    const soon = dueSoon(t, today), tier = tierOf(t, soon), card = byId.get(String(t.id));
    if (tier === null || !card) return;
    const entry = reminderOf(reminders, t.id, now);
    if (entry !== null && !entry.due) return;
    const view = card.answer ? answerView(answers, card.answer, now) : null;
    if (view !== null && (view.mode !== 'ask' || view.replacing || (view.asked && !view.reply))) return;
    found.push({ card, soon, tier, order, p1: t.priority === 'P1' });
  });
  const by = f => (a, b) => f(a) - f(b);
  const days = by(p => (p.soon === null ? 1e6 : p.soon.diff));
  const word = by(p => (p.card.word ? 0 : 1));
  const rank = by(p => p.card.sort.rank), lane = by(p => p.card.sort.lane), order = by(p => p.order);
  found.sort((a, b) => by(p => p.tier)(a, b) || word(a, b) || days(a, b) || a.card.sort.time.localeCompare(b.card.sort.time) || rank(a, b) || lane(a, b) || order(a, b));
  return found.slice(0, THREE);
}

const HOW = { word: 'needs your own words, in Chat', board: 'only on the board' };
const rowOf = ({ card, soon, tier, p1 }) => {
  const how = card.word ? 'word' : card.answer ? 'answer' : 'board';
  const when = [tier === 0 ? 'P0' : null, soon?.chip ?? null].filter(Boolean).join(' · ') || (p1 ? 'P1' : null);
  return { id: card.itemId, title: card.title, how, sub: [when, card.placeLine, HOW[how]].filter(Boolean).join(' · '), hot: tier === 0 || (soon !== null && soon.diff <= 0) };
};

const wordsFor = (n, all) => (n === 0 ? null : n < all ? `Answer ${n} of these` : n === 1 ? 'Answer it' : `Answer these ${n}`);
const UNREAD = "The board couldn't be read, so what is for today isn't known.";
const UNCHECKED = "What you have answered couldn't be read, so nothing is picked here.";
const UNREMINDED = "Your reminders couldn't be read, so one you set aside until later may be here.";
const NONE = 'Nothing is left for today. Anything else that waits is in Needs you.';

// What is drawn, or null on a device that can't answer. `busy` while it is being read. `rows` are the
// things, `go` the button's words (null for no button), and `open` and `ids` what it opens the run
// with: the ones as drawn, so a tap never goes to others. `note` is the line in place of the rows,
// or beside them when the board is old.
export function threeView({ board, answers, reminders = null, roster, since, now }) {
  if (!answers || answers.can === false) return null;
  const said = note => ({ busy: note === null, head: 'Things for today', rows: [], go: null, open: [], ids: [], note });
  if (!board.loaded) return said(board.error ? UNREAD : null);
  if (answers.can !== true) return said(answers.failed ? UNCHECKED : null);
  if (reminders !== null && reminders.can === null && !reminders.failed) return said(null);
  const picks = pickThree({ items: board.todos, answers, reminders, roster, now });
  const age = listAge({ boardAt: board.readAt, dashAt: null, since, now });
  if (picks.length === 0) return said(unsureEmpty(age, 'due') ?? NONE);
  const rows = picks.map(rowOf);
  const open = picks.map(p => p.card).filter(c => c.answer);
  const old = ageState(age, 'due') === 'old' ? readWords([{ name: 'the board', at: age.board.at }], now).words : null;
  const notes = [old && `${old[0].toUpperCase()}${old.slice(1)}, so this may have changed.`, reminders?.failed && UNREMINDED].filter(Boolean);
  return {
    busy: false, head: rows.length === 1 ? '1 thing for today' : `${rows.length} things for today`, rows,
    go: wordsFor(open.length, rows.length), open, ids: open.map(c => c.itemId),
    note: notes.join(' ') || null
  };
}
