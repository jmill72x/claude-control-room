// Jarvis's picks (board a72807fe; NEXT §177): every decision whose ask marks one of its choices
// "(my pick)", in one list, with one button each. Only another way to the buttons the cards
// already have: each answer goes out through the cards' own desk (answers.js) as the letter of that
// one choice, under the same checks, and shows everywhere an answer from a card does. Plain
// functions over the panel's cards and a small state kept with the panel's own (OrbitApp's
// `waiting`, in the page's memory only), checked by web/test/orbit-picks.test.js; Picks.jsx draws it.
//
// What holds:
// - One tap answers one question, the one whose words stand in its row. The rows are taken when
//   the list opens and keep their words and their place until he closes it: one that is answered,
//   cleared or reworded meanwhile says so where it stands, and a new one goes to the end.
// - A row whose question changed has no button until he has been shown the new words.
// - Nothing answers more than one, nothing is chosen before he taps, and a pick he leaves alone
//   stays an open question.
// - A pick is taken whole from the ask's words. The card's own button cuts a label at 60
//   characters; the text here is never cut.
// - No button where a tap would do more than he can see there: words typed on the card, or an
//   answer from it that did not go, would go along. Nor where the pick names one of the steps he
//   is always asked about on their own (`step`). The words can't really tell that, and nothing
//   rests on it: the line the lead reads with every answer says it is an OK for none of those
//   (server/lib/answers.mjs, NOT_AN_OK). It only sends the likely ones to their card, and it errs
//   that way: a pick "erase nothing" goes there too.
// - The question's own words stand over every pick, and a tap before both were on the screen sends
//   nothing (`wasRead`): "Both" or "tonight" says little without them.
import { answerView, askChoices, hiddenWords, joinless, lostTap, tapWord, QUESTION_CHANGED, SENT_BEFORE_CHANGE } from './answers.js';
import { goneWords } from './question-run.js';
import { reminderOf, dayTime } from './reminders.js';

// After anything in the list changed its shape every button waits this long: rows may have moved
// under a finger, and the second tap of a double tap must land on none of them.
export const PICK_HOLD_MS = 700;

// ---- which choice is the pick ----

const MARK = /\(\s*my\s+pick\s*\)/gi;
const NAMED = /\bmy\s+pick\b/gi;
// All that stands between a mark and the next choice's marker, when the mark may be meant for that one.
const POINTS_ON = /^(?:[^\S\r\n]|[:>–—-])*$/;
// Another "(d)" or "(2)" inside a choice's words: a list that was not read as one.
const INNER = /\([a-z0-9]\)/i;
const count = (s, re) => (s.match(re) ?? []).length;

// The words of each choice, whole: from its marker to the next one's, as askChoices finds them.
export function pieces(what) {
  const starts = [];
  let from = 0;
  for (const { letter } of askChoices(what)) {
    const at = new RegExp(`\\(${letter}\\)`, 'gi');
    at.lastIndex = from;
    const found = at.exec(what);
    starts.push({ letter, at: found.index });
    from = found.index + 3;
  }
  return starts.map(({ letter, at }, i) => ({ letter, at, text: what.slice(at + 3, i + 1 < starts.length ? starts[i + 1].at : what.length) }));
}

// The one choice marked "(my pick)": { letter, text, of } (its whole words, and how many choices
// there are), or null. Null too when the words name a pick twice, before the choices, inside one
// whose words hold another marker, or right before the next marker with nothing between ("(a) oak, (my
// pick) (b) pine"): which choice is meant is then a guess. Every step here reads the words once, so
// a long run of spaces costs no more than its length.
export function pickOf(what) {
  const s = typeof what === 'string' ? what : '';
  if (count(s, MARK) !== 1 || count(s, NAMED) !== 1) return null;
  const all = pieces(s);
  const n = all.findIndex(p => count(p.text, MARK) === 1);
  if (n === -1 || INNER.test(all[n].text)) return null;
  const one = all[n];
  const [before, after] = one.text.split(MARK);
  if (n + 1 < all.length && POINTS_ON.test(after)) return null;
  // The mark goes when it ends the choice's words; words after it are the choice's too.
  const text = ['', '.'].includes(joinless(after)) ? joinless(before) : joinless(one.text);
  return text === '' ? null : { letter: one.letter, text, of: all.length };
}

// The question's own words, what stands before "(a)": all of it when nothing does, or when it lists
// no choices.
export function leadOf(what) {
  const s = typeof what === 'string' ? what : '';
  const all = pieces(s);
  return (all.length === 0 ? '' : s.slice(0, all[0].at).trim()) || s;
}

// ---- a pick that is itself one of the steps ----

// The one list of them, for this and for Go with it (go-through.js). These name one wherever they stand,
// also with un-, re-, auto- and the like before them, and mostly with any ending.
const STEPS = [
  // a commit or a push
  'commit', 'c ?(?:&|\\+|and|n) ?p(?![a-z])', 'push(?!chair)', 'merg(?:e|ing)', 'land(?:s|ed|ing)?(?![a-z])',
  // a release
  'releas', 'deploy', 'publish', 'ship(?:s|ped|ping)?(?![a-z])', 'go(?:es|ing)? live', 'roll(?:s|ed|ing)?[ -]?(?:out|back)',
  // words that go out
  'post(?:s|ed|ing)?(?![a-z])', 'e-?mail', 'sen(?:d|t|ding)s?(?![a-z])', 'cbs(?![a-z])',
  // a restart
  '(?:re|kick)-?(?:start|boot|launch|load)', 'reset', 'shut(?:s|ting)?(?: [\\w-]+){0,4}[ -]?down', 'power(?:s|ed|ing)?[ -](?:off|down|cycl)',
  // an install, a setting, an account, or who may do what
  'install', 'updat(?:e|ing)', 'upgrad(?:e|ing)', 'settings?(?![a-z])', 'account(?:s)?(?![a-z])', '(?:en|dis)abl(?:e|ing)', '(?:turn|switch)(?:es|s|ed|ing)?(?: [\\w-]+){0,4} o(?:n|ff)(?![a-z])',
  'sign(?:s|ed|ing)?[ -]?up', 'access(?!or)', 'permission', 'permit', 'allow', 'grant', 'authori[sz]', 'approv', 'invit', 'revo(?:k|cation)', 'credential', 'passwords?(?![a-z])', 'passcode', 'token', 'rotat(?:e|ing)',
  // a deletion
  'delet', 'remov', 'eras', 'wip(?:e|ing)', 'trash', 'destroy', 'overwrit', 'purg', 'prun', 'discard', 'drop(?!-?down)', 'clear(?:s|ed|ing)? (?:out|the|it|all)(?![a-z])', 'get(?:s|ting)? rid', 'thr[oe]w(?:s|n|ing)?(?: [\\w-]+){0,3} (?:away|out)',
  // money
  'spen[dt]', 'pay(?!load|phone)', 'paid', 'buy', 'bought', 'purchas', '(?<!in )order', 'subscri', 'renew', 'cost', 'pric(?:e|ing)', 'fees?(?![a-z])', 'charg', 'invoic', 'dollar', 'money', 'budget'
];
const STEP = new RegExp(`(?<![a-z])(?:(?:un|re|de|auto|pre|dis)-?)?(?:${STEPS.join('|')})`);
// These are everyday words too ("close to the door"), so they name one only where they
// begin the words, or what follows a comma, "and", "then", "or" or "to".
const STEP_FIRST = /(?:^|[,;.:] |\b(?:and|then|or|to) )(?:share|clear|stop|kill|cancel|close)\b/;
// Small letters without accents and without Markdown's marks, one space between words.
export const folded = s => String(s ?? '').normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/[*_`~]/g, '').replace(/\s+/g, ' ');
export const names = s => { const f = folded(s).trim(); return STEP.test(f) || STEP_FIRST.test(f); };
// "Yes" and its like say nothing by themselves: what they agree to is in the words before (a).
const AGREES = /^(?:yes|ok(?:ay)?|sure|approve[ds]?|agree[ds]?|allow|go(?: ahead)?|do (?:it|this|that|so))\b/i;
export function isStep(what, pick) {
  if (names(pick.text)) return true;
  return AGREES.test(pick.text) && names(what.slice(0, pieces(what)[0].at));
}

// ---- which decisions are in the list ----

const cardsOf = cards => [...cards.due, ...cards.decide].filter(c => c.itemId !== null && c.answer && c.noAsk !== true);

// The decisions that wait and mark one pick, in the panel's order (due first, then by priority),
// whatever tile or place is picked. The panel's cards hold no question he put off. Left out too:
// one that has its answer, from whatever device, one whose answer he is giving again, and one he
// set a reminder for, until that has come.
export function picksList(cards, { answers, reminders = null, now }) {
  return cardsOf(cards).filter(c => {
    if (c.answer.task || pickOf(c.what) === null) return false;
    const view = answerView(answers, c.answer, now);
    if (view?.mode !== 'ask' || view.replacing) return false;
    const entry = reminderOf(reminders, c.itemId, now);
    return entry === null || entry.due;
  });
}

// The line in Needs you. `on`: the list is still open behind (he went to a card from it).
export function pickLine(n, on = false) {
  if (on) return n > 0 ? `Back to Jarvis's picks · ${n} open` : "Back to Jarvis's picks";
  if (n === 0) return 'No decision has a pick from Jarvis now';
  return n === 1 ? '1 decision has a pick from Jarvis' : `${n} decisions have a pick from Jarvis`;
}

// ---- the state ----

// `rows` as he was first shown them, `unfolded` the ids whose whole question is open, `sent` the
// letter that went out from here by id, `place` where he was ({ id, top }: a row, and how far
// down the screen it stood), and `open` whether the list is on the screen: false while he is at a
// card he opened from it.
const rowOf = c => {
  const pick = c.answer.task ? null : pickOf(c.what);
  return { id: c.itemId, question: c.answer.question, title: c.title, what: c.what, lead: pick === null ? c.what : leadOf(c.what), why: c.why, links: c.links, meta: c.meta, due: c.group === 'due' ? c.chip : null, pick, step: pick !== null && isStep(c.what, pick) };
};
export function openPicks(was, list) {
  return growPicks(was ? { ...was, open: true } : { open: true, rows: [], unfolded: {}, sent: {}, place: null }, list);
}
// The list with what came in since at its end; the same object when there is none.
export function growPicks(picks, list) {
  if (!picks?.open) return picks;
  const more = list.filter(c => !picks.rows.some(r => r.id === c.itemId));
  return more.length === 0 ? picks : { ...picks, rows: [...picks.rows, ...more.map(rowOf)] };
}
// Off the screen, his place kept. Closed for good is null: the next look is a new list.
export const pausePicks = picks => (picks?.open ? { ...picks, open: false } : picks ?? null);
export const placeAt = (picks, place) => (picks ? { ...picks, place } : picks);
export const foldRow = (picks, id) => ({ ...picks, unfolded: { ...picks.unfolded, [id]: picks.unfolded[id] !== true } });
export const sentPick = (picks, id, choice) => (picks ? { ...picks, sent: { ...picks.sent, [id]: choice } } : picks);
// "Show the new words": the row takes the question as its card has it now, unfolded.
export function showNewWords(picks, card) {
  return { ...picks, rows: picks.rows.map(r => (r.id === card.itemId ? rowOf(card) : r)), unfolded: { ...picks.unfolded, [card.itemId]: true } };
}

// ---- what shows ----

export const STEP_LINE = 'This pick names a step Jarvis always asks you about on its own. Read the whole question, and answer it on its card.';
export const NO_PICK_NOW = 'It has no single pick from Jarvis any more.';
export const TYPED_THERE = "You typed an answer on its card and haven't sent it, so nothing goes from here.";
export const LEFT_THERE = "An answer you sent from its card didn't go, so nothing goes from here.";
export const AGAIN_THERE = 'You are answering this again, on its card.';
export const CANT_SEND = "This device can't send answers right now.";
export const GO = 'Go with it';
export const READ_FIRST = 'Nothing was sent. Read it from its title down to here, then tap again.';

// Whether a tap may answer: the question and its pick were both on the screen, start and end (`seen` of
// the `edges` the page watches). A tap before that sends nothing and takes him to the row's top
// (`shown`), and the next one answers, whether the page can tell by then or not (a browser whose
// watch never reports must not make the button useless). It can't come unread: the button stands
// under the words, so from the row's top it is only reached by way of them.
export const wasRead = ({ edges, seen, shown }) => shown || (edges > 0 && seen >= edges);

// What a tap on a row's button does to what the row keeps: `shown` (above), and `said`, whether
// READ_FIRST stands there. Only until the next tap: that one sends, and the words are then not so.
export const goTap = ({ edges, seen, shown }) => (wasRead({ edges, seen, shown }) ? { sends: true, shown, said: false } : { sends: false, shown: true, said: true });

// What one row says and offers. `say` are its lines, under the pick; `act` its one button: the
// answer (`go`, with `confirmed` for a second try of a send that did not go) or the new words
// (`show`), or null; `card` whether its card can be opened; `ask` whether Ask Jarvis is there;
// `done` once it has an answer, `dropped` when he dropped it instead. `off`: the button takes no tap now (its answer is on its way, or
// its card's buttons are held).
function rowView(row, cards, { answers, reminders, now }) {
  const { id } = row;
  const card = cardsOf(cards).find(c => c.itemId === id) ?? null;
  const base = { ...row, say: [], act: null, card: card !== null, ask: false, done: false, dropped: false, off: false };
  if (card === null) {
    return { ...base, done: row.id in answers.gone, say: [goneWords(id, id in answers.gone, answers.state, now, (cards.word ?? []).some(c => c.itemId === id))] };
  }
  const view = answerView(answers.state, card.answer, now);
  if (view === null) return { ...base, say: [CANT_SEND] };
  const note = answers.state.notes[id] ?? null;
  if (card.answer.question !== row.question || view.reworded) {
    const say = note?.kind === 'changed' ? note.text : view.reworded ?? (id in answers.gone ? SENT_BEFORE_CHANGE : QUESTION_CHANGED);
    return { ...base, say: [say], act: { kind: 'show', label: 'Show the new words' } };
  }
  const here = { ...base, ask: true };
  if (view.mode === 'answered') {
    if (view.dropped) return { ...here, done: true, dropped: true, say: [`${view.line}.`] };
    const what = row.pick !== null && view.tap === tapWord(row.pick.letter) ? 'You went with this pick.' : view.tap ? `Your answer was ${view.tap}.` : 'You answered in your own words.';
    return { ...here, done: true, say: [`${what} ${view.line}.`, view.lost].filter(Boolean) };
  }
  if (row.pick === null) return { ...here, say: [NO_PICK_NOW] };
  if (view.replacing) return { ...here, say: [AGAIN_THERE] };
  if (view.draft.trim() !== '') return { ...here, say: [TYPED_THERE] };
  const mine = note?.unsent === true && note.tap === lostTap(row.pick.letter);
  // A tap lost to a change of the words is over and only named: nothing of it waits to be sent.
  if (note?.unsent === true && !mine && note.kind !== 'changed') return { ...here, say: [LEFT_THERE] };
  const entry = reminderOf(reminders, id, now);
  if (entry !== null && !entry.due) return { ...here, say: [`You set a reminder for it: ${dayTime(entry.at)}.`] };
  if (view.hidden > 0 || row.links === false) return { ...here, say: [hiddenWords(view.hidden) ?? 'This question has hidden characters: its words may not be all there is to read.'] };
  if (row.step) return { ...here, say: [STEP_LINE] };
  const again = mine ? note.action ?? null : null;
  return { ...here, say: note !== null && (mine || note.kind === 'changed') ? [note.text] : [], off: view.busy || view.hold, act: { kind: 'go', label: view.busy ? 'Sending…' : again ?? GO, confirmed: again !== null } };
}

// The whole screen, or null while it is closed. `count` says where he stands. `shape` changes when
// anything did that can move a row: the buttons then wait PICK_HOLD_MS.
export function picksView(picks, cards, { answers, reminders = null, now }) {
  if (!picks?.open) return null;
  const rows = picks.rows.map(r => ({ ...rowView(r, cards, { answers: { state: answers, gone: picks.sent }, reminders, now }), unfolded: picks.unfolded[r.id] === true }));
  const dropped = rows.filter(r => r.dropped).length;
  const done = rows.filter(r => r.done).length - dropped;
  const some = rows.length === 1 ? '1 decision' : `${rows.length} decisions`;
  return {
    rows, count: `${some}${done === 0 ? '' : done === rows.length ? ', all answered' : `, ${done} answered`}${dropped === 0 ? '' : `, ${dropped} dropped`}`,
    shape: JSON.stringify(rows.map(({ off: _off, ...r }) => r))
  };
}

// What a tap on a row's button sends: the card's own answer and the letter of its pick, or null
// when the question on the card is not the one in the row, so that nothing goes for words he has
// not read. Everything else is the desk's to refuse.
export function pickTap(row, cards) {
  const card = cardsOf(cards).find(c => c.itemId === row.id) ?? null;
  if (card === null || row.act?.kind !== 'go' || row.pick === null || card.answer.question !== row.question) return null;
  return { card: card.answer, how: row.act.confirmed ? { confirmed: true } : { choice: row.pick.letter } };
}
export const cardNow = (cards, id) => cardsOf(cards).find(c => c.itemId === id) ?? null;
