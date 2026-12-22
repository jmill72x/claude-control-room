// Answer one at a time (NEXT §155): the open questions in Needs you, one filling the screen,
// the next one after an answer or a skip. Only an order and a place in it: every answer goes
// out through the card's own box and desk (AnswerBox.jsx, answers.js), under the same rules,
// and nothing here sends, holds or judges one. Plain functions over the panel's cards and a
// small state kept with the panel's own (OrbitApp's `waiting`, in the page's memory only),
// checked by web/test/orbit-question-run.test.js; QuestionRun.jsx draws it.
//
// What holds:
// - The questions are the `decide` asks the panel lists now, in the panel's order, that this
//   device can answer and nobody has. A `do` ask is left out: it is a step to take somewhere,
//   so here it could only be skipped. The end says how many there are.
// - No list is kept. The question on the screen is held by its id until he moves on, and the
//   next one is picked from the board as it is then, so whatever Jarvis answers, clears, adds
//   or rewords in between never moves the one he is reading.
// - A question passed by is passed under the words he saw: reworded, it comes up again.
import { waitingView } from './waiting.js';
import { answerView, tapWord, SENT_BEFORE_CHANGE } from './answers.js';

// How many open questions it takes for the button to show.
export const RUN_MIN = 2;

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const isQuestion = c => Boolean(c.answer) && (c.answer.yesNo || c.answer.choices.length > 0);
const unsent = (c, answers, now) => answerView(answers, c.answer, now)?.mode === 'ask';

// The run's questions among what the panel lists with this tile or place picked (never cut
// to the first nine), and how many of the asks beside them are steps to do. `answers` is the
// desk's state.
export function runList(cards, { filter = null, answers, now }) {
  const asks = waitingView(cards, { filter, all: true }).shown.filter(c => c.itemId !== null && c.answer);
  return { open: asks.filter(c => isQuestion(c) && unsent(c, answers, now)), steps: asks.filter(c => !isQuestion(c)).length };
}

// ---- moving ----

// The state: `open` whether it is on the screen; `current` the question there ({ id,
// question, title }, as he was first shown it), null at the end; `seen` the ones passed by
// in this run, with the words they had; `passed`, `sent` and `skips` its counts; `last` the
// newest answer sent ({ id, title, choice }) and `back` whether he is looking at that one;
// `skipped` the ids skipped since the page was loaded, the oldest first: they come last,
// also when he closes this and starts again.
const unseen = (run, open) => {
  const left = open.filter(c => run.seen[c.itemId] !== c.answer.question);
  const at = c => run.skipped.indexOf(c.itemId);
  return left.sort((a, b) => at(a) - at(b));
};
const pick = (run, open) => {
  const c = unseen(run, open)[0];
  return { ...run, back: false, current: c ? { id: c.itemId, question: c.answer.question, title: c.title } : null };
};

export function startRun(was, open) {
  return pick({ open: true, current: null, seen: {}, passed: 0, sent: 0, skips: 0, last: null, back: false, skipped: was?.skipped ?? [] }, open);
}
export const closeRun = run => (run?.open ? { ...run, open: false, back: false } : run);

const passed = (run, question) => ({
  ...run, passed: run.passed + 1, seen: { ...run.seen, [run.current.id]: question },
  skipped: run.skipped.filter(id => id !== run.current.id)
});

// The button at the bottom: Skip on a question that is open (`question`, its words now), and
// Next on one that takes no answer any more (null). Neither sends anything.
export function moveOn(run, open, question) {
  if (!run?.open) return run;
  if (run.back) return { ...run, back: false };
  if (run.current === null) return run;
  const next = passed(run, question);
  return pick(question === null ? next : { ...next, skips: run.skips + 1, skipped: [...next.skipped, run.current.id] }, open);
}

// An answer to `item` went through, under the words `question`. Only the question on the
// screen moves on; one sent from elsewhere, or after he moved, changes nothing here.
export function sentFrom(run, open, item, question, choice) {
  if (!run?.open) return run;
  if (run.back && run.last?.id === item) return { ...run, last: { ...run.last, choice } };
  if (run.back || run.current?.id !== item) return run;
  return pick({ ...passed(run, question), sent: run.sent + 1, last: { id: item, title: run.current.title, choice } }, open);
}
// Back to the last answer sent; the way on from there is moveOn, which returns to where he was.
export const lookBack = run => (run?.open && run.last ? { ...run, back: true } : run);

// ---- what shows ----

const sentWords = ({ choice }) => (tapWord(choice) ? `Sent ${tapWord(choice)}` : 'Sent');

// What became of a question whose card is gone: finished, removed, or it asks nothing now.
function goneWords(id, back, answers) {
  if (back) return 'Your answer was sent, and the question is off your list.';
  const note = answers.notes[id] ?? null;
  const typed = (answers.drafts[id] ?? '').trim() !== '';
  return ['This question is no longer waiting on you.',
    note?.text === SENT_BEFORE_CHANGE ? 'Your answer went to its earlier words.' : note !== null || typed ? 'Your answer to it was not sent.' : null,
    typed ? 'What you typed is kept in Needs you.' : null].filter(Boolean).join(' ');
}

// What the screen draws, or null while the run is closed.
// `phase`: 'ask' (the card's box), 'answered' (its answered card: another device was first, or
// he looks back), 'gone' (its words in `gone`), 'off' (this device can't answer now) or 'end'.
// `at` and `total` say where he is: what he has passed, this one, and what is left now.
// `changed`: its words are others than when it came up, or than the ones he answered: said
// under its title, where the page takes him then. `go` is the bottom button's word, and
// `question` what moveOn takes from it.
export function runView(run, cards, { open, steps, answers, now }) {
  if (!run?.open) return null;
  const rest = unseen(run, open).filter(c => c.itemId !== run.current?.id).length;
  const sent = run.last && !run.back ? { line: `${sentWords(run.last)}${answers.online ? '' : ', queued until Jarvis is back'}`, title: run.last.title } : null;
  const base = { back: run.back, at: run.passed + 1, total: run.passed + 1 + rest, sent, card: null, gone: null, changed: false, question: null };
  if (run.current === null && !run.back) {
    const did = [run.sent > 0 ? `answered ${run.sent}` : null, run.skips > 0 ? `skipped ${run.skips}` : null].filter(Boolean).join(' and ');
    return {
      ...base, phase: 'end', id: null, title: 'That was the last one', go: null, left: open.length,
      did: did ? `You ${did}.` : null,
      steps: steps > 0 ? `${plural(steps, 'step', 'steps')} to do ${steps === 1 ? 'is' : 'are'} not part of this. ${steps === 1 ? 'It is' : 'They are'} in Needs you.` : null
    };
  }
  const at = run.back ? run.last : run.current;
  // Among all the asks, not only the picked place's: a new label does not take it away.
  const card = [...cards.due, ...cards.decide].find(c => c.itemId === at.id && c.answer) ?? null;
  const view = card ? answerView(answers, card.answer, now) : null;
  const phase = !card ? 'gone' : view === null ? 'off' : view.mode;
  const stays = phase === 'ask' || phase === 'off';
  return {
    ...base, phase, id: at.id, card, title: card?.title ?? at.title,
    gone: phase === 'gone' ? goneWords(at.id, run.back, answers) : null,
    changed: phase === 'ask' && card.answer.question !== (run.back ? run.seen[at.id] : run.current.question),
    // Off while its answer is on its way, and for the moment its buttons are held.
    wait: answers.busy[at.id] === true || answers.held[at.id] === true,
    question: stays && !run.back ? card.answer.question : null,
    go: run.back ? (run.current ? 'Carry on' : 'Back to the end') : stays ? 'Skip' : 'Next'
  };
}

// The approval cards that wait, for the line at the bottom of the screen; null for none.
export function approvalLine(cards) {
  const n = Math.max((cards.openCard ?? 0) + (cards.alerts ?? []).filter(c => c.approval === true).length, cards.stillOpen === true ? 1 : 0);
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
