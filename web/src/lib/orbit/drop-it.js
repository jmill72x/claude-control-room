// "Drop it" on a question (docs/next/2026-12-25-drop-it.md): a third way to be done with one, beside an
// answer and Not now. It tells Jarvis that no answer is coming and to stop asking. It is a token of the
// answers' own (answers.js, server/lib/answers.mjs), sent with no words, and it says yes to nothing. The
// page holds it for UNDO_MS first. Plain, no imports; checked by web/test/orbit-drop-it.test.js.

export const DROP = 'drop';
// The switch: false, and no card draws the button. The server has its own of the same name, which refuses it.
export const DROP_ON = true;
export const UNDO_MS = 10_000;

export const DROP_ASKS = "Tell Jarvis you won't answer this, and to stop asking?";
export const DROP_DOES = 'Nothing it asks about is done, and the item stays on the board. You can undo it for ten seconds.';
export const DROPPED_IS = 'Jarvis takes the question off your list and keeps the item. Nothing it asked about is done.';
// What stands on the card until it is sent; without its full stop, as every such line.
export const DROPPING = 'Dropped. Jarvis is told in a few seconds';

// Words of a sign-in, or of something with an end. Only a hint: a line more to read, never a refusal.
const DAY = '(?:mon|tues|wednes|thurs|fri|satur|sun)day|tomorrow|tonight|(?:january|february|march|april|may|june|july|august|september|october|november|december)\\b|[0-9]';
const ENDS = new RegExp(`\\b(?:expir|run(?:s|ning)? out|ran out|laps(?:e|ing)|renew|deadline|overdue|sign(?:s|ed|ing)?[ -]?in\\b|log(?:ged)?[ -]?in\\b|password|passcode|token|certificate|security|(?:by|before|until|closes|ends)(?: on)? (?:${DAY}))`, 'i');
export const ENDS_ANYWAY = 'It names a date or a sign-in. Dropping it changes neither: what runs out still runs out.';
export const dropWarning = card => (Boolean(card?.later?.due) || ENDS.test([card?.title, card?.what, card?.why].filter(Boolean).join('\n')) ? ENDS_ANYWAY : null);
