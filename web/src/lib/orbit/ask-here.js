// A question answered where he meets it (docs/next/2026-12-25-answer-there.md): on the Board's open
// card, and in the sheet an item's name opens in Chat and the Feed. The rules are the ones of Needs
// you: its card (waiting.js), its answer box and its desk (answers.js). Nothing here sends, holds or
// judges anything; this file says which items have a question here and what shows of it. Plain
// functions, checked by web/test/orbit-ask-here.test.js. Drawn by orbit/AskHere.jsx.
//
// What holds:
// - Only an item on the board now that asks for an answer: not one that is done or archived, not one
//   that waits on his own words in the chat (your-word.js), and none on a device that may not answer.
// - The question's own words stand right above its buttons, because the Board and the sheet show the
//   item's text, and what a button answers is the ask.
// - One he put off says so and offers Bring back, and its name does not say that it asks him.
import { itemCard, waits } from './waiting.js';
import { answerView, KEPT_AWAY, KEPT_GONE, NO_ANSWERS } from './answers.js';
import { isAway } from './put-off.js';

// The switches: false, and the Board's card, or the sheet and the names, are as they were before.
export const BOARD_ASKS = true;
export const SHEET_ASKS = true;

const NOBODY = { agents: [], tagOwners: {} };

// An item's question as its card in Needs you has it, or null when it has none he can answer here.
export function askCard(item) {
  if (!waits(item)) return null;
  const card = itemCard(item, 0, NOBODY, null);
  return card.answer === null ? null : card;
}

// What shows for the item `id`, whose copy on the board is `item` (null: it is not there). `mode`:
// `ask` and `answered`, the answer box; `away`, put off, with the day it is `until`, and `kept`, words
// he had typed when another device put it off; `gone`, no
// question here any more, with the words he had typed for it; null, nothing.
export function askHere(state, id, item, now) {
  if (state?.can !== true) return { mode: null };
  const card = askCard(item);
  if (card === null) {
    const text = state.drafts[id] ?? '';
    return text.trim() === '' ? { mode: null } : { mode: 'gone', text, note: KEPT_GONE };
  }
  const view = answerView(state, card.answer, now);
  if (view.mode === 'ask' && state.away && isAway(state.away, item, state.prints[card.answer.question], now)) return { mode: 'away', card, until: state.away.items[item.id].until, busy: state.busy[id] === true, note: state.awayNote, kept: view.draft.trim() === '' ? null : { text: view.draft, note: KEPT_AWAY } };
  return { mode: view.mode, card, view };
}

// What of it decides where the buttons stand. When it changes, everything near takes no tap for a
// moment (AskHere.jsx). What he types, and the time in a line, are no part of it.
export function askShape(here) {
  const { mode, card, view: v, note } = here;
  if (!v) return JSON.stringify([mode, note ?? null, Boolean(here.kept)]);
  return JSON.stringify([mode, card.title, card.what, card.why, v.hidden, v.reworded ?? null, v.note?.text ?? null, v.note?.action ?? null, v.replacing !== undefined && v.replacing !== null,
    typeof v.asked === 'string', v.done ?? null, v.steps ?? null, v.tap ?? null, v.words ?? null, v.lost ?? null, v.kept !== undefined && v.kept !== null, v.reply ? v.reply.text ?? true : null, v.drop ?? null, v.dropped ?? null, v.undo ?? null]);
}

// Whether that moment runs in `el`: the sheet does not close on a tap beside it then.
export const isMoved = el => el.querySelector('.o-here-moved') !== null;

// What a name says in the place of the lane, by item id: "asks you" while it does and he may answer
// on this device, "answered" once he has, "dropped" when he said to stop asking, and "Jarvis replied" when a reply to that came, which may be a
// question. "your word": it waits on his own words in the chat, so there is no box behind it. Answer
// again, open on a card, leaves it "answered".
export const ASKS_YOU = 'asks you';
export const ANSWERED = 'answered';
export const DROPPED = 'dropped';
export const REPLIED = 'Jarvis replied';
export const YOUR_WORD = 'your word';
// Of the desk's state it takes the four parts a name's word depends on, and none that he types into.
export function askMarks(todos, { can, answers, prints, away }, now) {
  const out = new Map();
  if (!SHEET_ASKS || can !== true) return out;
  const plain = { ...NO_ANSWERS, can, answers, prints, away };
  for (const t of todos) {
    if (waits(t) && t.ask.kind === 'word') { out.set(t.id, YOUR_WORD); continue; }
    const { mode, view } = askHere(plain, t?.id, t, now);
    if (mode === 'ask') out.set(t.id, ASKS_YOU);
    else if (mode === 'answered') out.set(t.id, view.reply ? REPLIED : view.dropped ? DROPPED : ANSWERED);
  }
  return out;
}
