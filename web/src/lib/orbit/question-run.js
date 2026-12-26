// Answer one at a time (NEXT §155): the open questions in Needs you, one filling the screen,
// the next one after an answer, a skip or a Not now. Only an order and a place in it: every answer goes
// out through the card's own box and desk (AnswerBox.jsx, answers.js), under the same rules,
// and nothing here sends, holds or judges one. Plain functions over the panel's cards and a
// small state kept with the panel's own (OrbitApp's `waiting`, in the page's memory only),
// checked by web/test/orbit-question-run.test.js; QuestionRun.jsx draws it.
//
// What holds:
// - The questions are the asks the panel lists now, in the panel's order, that this device can
//   answer and nobody has: the decisions, and since board f4d73848 the steps to take, with
//   their Done. Send me the steps answers nothing, so its card stays until he moves on.
// - No list is kept. The question on the screen is held by its id until he moves on, and the
//   next one is picked from the board as it is then, so whatever Jarvis answers, clears, adds
//   or rewords in between never moves the one he is reading.
// - A question passed by is passed under the words he saw: reworded, it comes up again.
// - With a place picked (places.js; NEXT §161) the run is that place's list and says so. At the
//   end it offers one other place, and only his tap there goes on to it.
// - It can be of a few questions alone (`only`, their ids in the order to ask them): the things
//   for today, from the brief (today-three.js; NEXT §182). Nothing else comes up in it, one that was
//   answered or cleared meanwhile is passed over, and the end says how many others wait.
// - What waits on his own words (your-word.js) has no answer to give here, so it is left out of
//   the run and of its counts, and the end says how many there are and where they are answered.
import { waitingView } from './waiting.js';
import { approvalsUp } from './your-word.js';
import { answerView, tapWord, SENT_BEFORE_CHANGE } from './answers.js';
import { shortDay } from './put-off.js';
import { PLACES, NO_PLACE, pickedPlace, placeFilter } from './places.js';

// How many open questions it takes for the button to show.
export const RUN_MIN = 2;

// The end's own id for the desk's hold: its buttons wait a moment too, for the second tap of
// a double tap on the last question's.
export const END = 'run:end';

const unsent = (c, answers, now) => answerView(answers, c.answer, now)?.mode === 'ask';
const asksOf = (cards, filter) => waitingView(cards, { filter, all: true }).shown.filter(c => c.itemId !== null && c.noAsk !== true);
const openOf = (asks, answers, now) => asks.filter(c => c.answer && unsent(c, answers, now));

// The place to go on to after `place`: the next one, in the row's order and round again, that
// has an open question. Never "Place not set": that is nowhere to go. A fixed order, so an item
// that comes in while he reads the end does not put another place on the button.
function nextPlace(cards, place, answers, now) {
  const at = PLACES.indexOf(place);
  for (const p of [...PLACES.slice(at + 1), ...PLACES.slice(0, at)]) {
    const open = p.id === NO_PLACE ? [] : openOf(asksOf(cards, placeFilter(p.id)), answers, now);
    if (open.length > 0) return { id: p.id, label: p.label, open };
  }
  return null;
}

// The run's questions among what the panel lists with this tile or place picked (never cut
// to the first nine). `answers` is the desk's state. `boxless` counts the asks there that take no
// answer on this page (an odd id), and `words` those that wait on his own words; `place` is the
// picked one, and `next` the one after it.
// With `only` they are those of its ids that are still open, whatever is picked, and `others`
// counts the open ones beside them.
export function runList(cards, { filter = null, answers, now, only = null }) {
  if (only !== null) {
    const every = openOf(asksOf(cards, null), answers, now);
    const open = every.filter(c => only.includes(c.itemId)).sort((a, b) => only.indexOf(a.itemId) - only.indexOf(b.itemId));
    return { open, boxless: 0, words: 0, place: null, next: null, others: every.length - open.length };
  }
  const all = asksOf(cards, filter);
  const asks = all.filter(c => c.word !== true);
  const place = pickedPlace(filter);
  return { open: openOf(asks, answers, now), boxless: asks.filter(c => !c.answer).length, words: all.length - asks.length, place, next: place && nextPlace(cards, place, answers, now) };
}

// What the run is called: on the button that starts it, and to a screen reader.
const TODAY = 'For today';
export const runName = (place, only = null) => (only !== null ? `${TODAY}, one at a time` : place ? `${place.label}, one at a time` : 'Answer one at a time');

// ---- moving ----

// The state: `open` whether it is on the screen; `current` the question there ({ id,
// question, title }, as he was first shown it), null at the end; `seen` the ones passed by
// in this run, with the words they had; `passed`, `sent` (`done` of them with Done), `asked` (left
// with its steps asked for), `skips` and `away` (put off) its counts;
// `drops` the ids he dropped here, which count while they are not open again (Undo, or one that did not go);
// `last` the newest answer sent ({ id, title, choice }) and `back` whether he is looking at that one;
// `skipped` the ids skipped since the page was loaded, the oldest first: they come last,
// also when he closes this and starts again;
// `only` the ids this run is of, null for all.
const unseen = (run, open) => {
  const left = open.filter(c => run.seen[c.itemId] !== c.answer.question);
  const at = c => run.skipped.indexOf(c.itemId);
  return left.sort((a, b) => at(a) - at(b));
};
const pick = (run, open) => {
  const c = unseen(run, open)[0];
  return { ...run, back: false, current: c ? { id: c.itemId, question: c.answer.question, title: c.title } : null };
};

export function startRun(was, open, only = null) {
  return pick({ open: true, only, current: null, seen: {}, passed: 0, sent: 0, done: 0, asked: 0, skips: 0, away: 0, drops: [], last: null, back: false, skipped: was?.skipped ?? [] }, open);
}
// The ids of a run that is on the screen. One that was closed is over: the panel's own button
// starts one of every question again. From the end's button, another round is of the same ones.
export const onlyOf = run => (run?.open ? run.only ?? null : null);
export const againRun = (run, open) => startRun(run, open, onlyOf(run));
export const closeRun = run => (run?.open ? { ...run, open: false, back: false } : run);

const passed = (run, question) => ({
  ...run, passed: run.passed + 1, seen: { ...run.seen, [run.current.id]: question },
  skipped: run.skipped.filter(id => id !== run.current.id)
});

// The button at the bottom: Skip on a question that is open (`question`, its words now), and
// Next on one that takes no answer any more (null) or whose steps he asked for (`asked`). None
// sends anything. One that waits for its steps is no skip, but comes last the same way.
export function moveOn(run, open, question, asked = false) {
  if (!run?.open) return run;
  if (run.back) return { ...run, back: false };
  if (run.current === null) return run;
  const next = passed(run, question);
  const count = asked ? { asked: run.asked + 1 } : { skips: run.skips + 1 };
  return pick(question === null ? next : { ...next, ...count, skipped: [...next.skipped, run.current.id] }, open);
}

// An answer to `item` went through, under the words `question`. Only the question on the
// screen moves on; one sent from elsewhere, or after he moved, changes nothing here.
export function sentFrom(run, open, item, question, choice) {
  if (!run?.open) return run;
  if (run.drops.includes(item)) run = { ...run, drops: run.drops.filter(id => id !== item) }; // answered after all
  const one = c => (c === 'done' ? 1 : 0);
  if (run.back && run.last?.id === item) return { ...run, done: run.done + one(choice) - one(run.last.choice), last: { ...run.last, choice } };
  if (run.back || run.current?.id !== item) return run;
  return pick({ ...passed(run, question), sent: run.sent + 1, done: run.done + one(choice), last: { id: item, title: run.current.title, choice } }, open);
}
// He dropped `item`. Its question stays on the screen with its Undo until he moves on.
export const dropIn = (run, item) => (run?.open ? { ...run, drops: [...run.drops.filter(id => id !== item), item] } : run);
// A Not now went through for `item`: the question on the screen, passed under its words.
export function putAway(run, open, item, question) {
  if (!run?.open || run.back || run.current?.id !== item) return run;
  return pick({ ...passed(run, question), away: run.away + 1 }, open);
}
// Back to the last answer sent; the way on from there is moveOn, which returns to where he was.
export const lookBack = run => (run?.open && run.last ? { ...run, back: true } : run);

// ---- what shows ----

const sentWords = ({ choice }) => (tapWord(choice) ? `Sent ${tapWord(choice)}` : 'Sent');

// "You marked 4 done, asked for the steps on 2 and skipped 1."; null for nothing done.
function didWords(run) {
  const did = [[run.done, `marked ${run.done} done`], [run.sent - run.done, `answered ${run.sent - run.done}`], [run.asked, `asked for the steps on ${run.asked}`],
    [run.skips, `skipped ${run.skips}`], [run.away, `put off ${run.away}`], [run.dropped, `dropped ${run.dropped}`]].filter(([n]) => n > 0).map(([, words]) => words);
  const last = did.pop();
  return last === undefined ? null : `You ${did.length > 0 ? `${did.join(', ')} and ` : ''}${last}.`;
}

// What still waits on him where he is: "4 are still open at the mini."
function stillWords(left, boxless, place, words, unsure) {
  const n = left + boxless;
  const own = words === 0 ? '' : `${words} ${n > 0 ? 'more ' : ''}${words === 1 ? 'waits' : 'wait'} on your own words, in Chat.`;
  if (n === 0) return own || (unsure ?? (place ? place.empty : 'Nothing is open now.'));
  const odd = boxless === 0 ? '' : ` ${n === 1 ? 'It' : `${boxless} of them`} can't be answered on this page, only opened on the board.`;
  return `${n} ${n === 1 ? 'is' : 'are'} still open${place ? ` ${place.showing}` : ''}.${odd}${own && ` ${own}`}`;
}

// The same at the end of a run of a few.
function onlyWords(left, others, unsure) {
  if (left > 0) return `${left} of these ${left === 1 ? 'is' : 'are'} still open.`;
  return others > 0 ? `None of these is open now. ${others} more ${others === 1 ? 'waits' : 'wait'} in Needs you.` : unsure ?? 'Nothing is open now.';
}

// What became of a question whose card is gone: put off on another device, finished, removed,
// it asks nothing now, or (`word`) it waits on his own words now.
export function goneWords(id, back, answers, now, word) {
  if (back) return word ? 'Your answer was sent. The item now waits on your own words, in Chat.' : 'Your answer was sent, and the question is off your list.';
  const away = answers.away?.items[id] ?? null;
  if (away !== null && now < away.back) return `This question was put off until ${shortDay(away.until)}.${(answers.drafts[id] ?? '').trim() !== '' ? ' What you typed was not sent. It is kept in Needs you.' : ''}`;
  const note = answers.notes[id] ?? null;
  const typed = (answers.drafts[id] ?? '').trim() !== '';
  return [word ? 'This item now waits on your own words, in Chat. Its card is in Needs you.' : 'This question is no longer waiting on you.',
    note?.text === SENT_BEFORE_CHANGE ? 'Your answer went to its earlier words.' : note !== null || typed ? 'Your answer to it was not sent.' : null,
    typed ? 'What you typed is kept in Needs you.' : null].filter(Boolean).join(' ');
}

// What the screen draws, or null while the run is closed.
// `phase`: 'ask' (the card's box), 'answered' (its answered card: another device was first, or
// he looks back), 'gone' (its words in `gone`), 'off' (this device can't answer now) or 'end'.
// `where` says where he is, the picked place first: "At the mini · 3 of 10", counting what he has
// passed, this one, and what is left now; `after` says how many come after this one.
// `changed`: its words are others than when it came up, or than the ones he answered: said
// under its title, where the page takes him then. `go` is the bottom button's word, and
// `question` and `asked` what moveOn takes from it. At the end `did` and `still` are its words,
// `left` what one more round has, and `next` the place he can go on to. `unsure` is said there in
// place of "nothing" while the board is old (list-age.js).
export function runView(run, cards, { open, boxless = 0, words = 0, place = null, next = null, others = 0, answers, now, unsure = null }) {
  if (!run?.open) return null;
  const rest = unseen(run, open).filter(c => c.itemId !== run.current?.id).length;
  const sent = run.last && !run.back ? { line: `${sentWords(run.last)}${answers.online ? '' : ', queued until Jarvis is back'}`, title: run.last.title } : null;
  const end = run.current === null && !run.back;
  const spot = end ? 'The end' : run.back ? 'Your last answer' : `${run.passed + 1} of ${run.passed + 1 + rest}`;
  const only = onlyOf(run), list = only !== null ? TODAY : place?.label;
  const base = { name: runName(place, only), place, where: list ? `${list} · ${spot}` : spot, back: run.back, after: end || run.back ? null : rest === 0 ? 'The last one' : `${rest} more after this`, sent, card: null, gone: null, changed: false, question: null, asked: false };
  if (end) {
    return { ...base, phase: 'end', id: null, title: 'That was the last one', go: null, wait: answers.held[END] === true,
      left: open.length, did: didWords({ ...run, dropped: run.drops.filter(id => !open.some(c => c.itemId === id)).length }), still: only !== null ? onlyWords(open.length, others, unsure) : stillWords(open.length, boxless, place, words, unsure), next };
  }
  const at = run.back ? run.last : run.current;
  // Among all the asks, not only the picked place's: a new label does not take it away.
  const card = [...cards.due, ...cards.decide].find(c => c.itemId === at.id && c.answer) ?? null;
  const view = card ? answerView(answers, card.answer, now) : null;
  const phase = !card ? 'gone' : view === null ? 'off' : view.mode;
  const stays = phase === 'ask' || phase === 'off';
  const asked = phase === 'ask' && view.asked !== null;
  return {
    ...base, phase, id: at.id, card, title: card?.title ?? at.title,
    gone: phase === 'gone' ? goneWords(at.id, run.back, answers, now, (cards.word ?? []).some(c => c.itemId === at.id)) : null,
    changed: phase === 'ask' && card.answer.question !== (run.back ? run.seen[at.id] : run.current.question),
    // Off while its answer is on its way, and for the moment its buttons are held.
    wait: answers.busy[at.id] === true || answers.held[at.id] === true,
    question: stays && !run.back ? card.answer.question : null, asked,
    go: run.back ? (run.current ? 'Carry on' : 'Back to the end') : stays && !asked ? 'Skip' : 'Next'
  };
}

// The approval cards that wait, for the line at the bottom of the screen; null for none.
export function approvalLine(cards) {
  const n = approvalsUp(cards);
  return n === 0 ? null : n === 1 ? 'An approval card is waiting.' : `${n} approval cards are waiting.`;
}

// That line's place. Once it has shown on a question (`key`), its room stays until another one
// comes up, also when the card behind it is gone: the buttons above would otherwise slide down
// under his finger. `was` is the last answer; `gone` when only the room is left.
export function lineRoom(was, key, text) {
  if (text !== null) return { key, text, gone: false };
  return was?.key === key ? { ...was, gone: true } : null;
}

// Where the screen fits while a keyboard is up, which on an iPhone covers the page and does not
// shrink it: the part still in sight, or null to fill the page as usual (no keyboard, or the
// page is zoomed in). `seen` is window.visualViewport, `full` the page's own height.
export const KEYBOARD_MIN = 120;
export function inSightBox(seen, full) {
  if (!seen || !(seen.height > 0) || Math.abs(seen.scale - 1) > 0.01 || full - seen.height < KEYBOARD_MIN) return null;
  return { top: Math.max(0, Math.round(seen.offsetTop)), height: Math.round(seen.height) };
}
