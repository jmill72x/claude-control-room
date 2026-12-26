// "Drop it" on a question (docs/next/2026-12-25-drop-it.md): a third way to be done with one, beside an
// answer and Not now. It tells Jarvis that no answer is coming and to stop asking. It is a token of the
// answers' own (answers.js, server/lib/answers.mjs), sent with no words, and it says yes to nothing. The
// page holds it for UNDO_MS first. Plain, no imports; checked by web/test/orbit-drop-it.test.js.

export const DROP = 'drop';
// The switch: false, and no card draws the button. The server has its own of the same name, which refuses it.
export const DROP_ON = true;
export const UNDO_MS = 10_000;

export const DROP_ASKS = "Tell Jarvis you won't answer this, and to stop asking?";
export const DROP_DOES = 'Nothing it asks about is done, and the item stays on the board. You can undo it for ten seconds, or until you leave the page.';
export const DROPPED_IS = 'Jarvis takes the question off your list and keeps the item. Nothing it asked about is done.';
// What it is called where he did not tap it just now: under a title, "Drop it" could read as a yes to it.
export const DROPPED_SAID = 'Question dropped, no answer';
// What stands on the card until it is sent; without its full stop, as every such line.
export const DROPPING = 'Dropped. Jarvis is told in a few seconds';

// Words of a sign-in, or of something with an end. Only a hint: a line more to read, never a refusal.
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b';
const WEEKDAY = '(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:mon|tues?|wed|thu(?:rs?)?|fri|sat|sun)\\b)';
const NTH = 'the [0-9]{1,2}(?:st|nd|rd|th)\\b';
// A month and a day, 12/30: no fraction of a rule or a drill, and none with its unit behind it.
const SLASH = '(?<![0-9/])(?:1[0-2]/(?:[1-9]|1[0-57-9]|2[0-9]|3[01])|[1-9]/(?:1[1-57-9]|2[0-9]|3[01]))(?![0-9/]|[ -]?(?:in\\b|inch|["\u2033]))';
const DAY = `${WEEKDAY}|${NTH}|today|tomorrow|tonight|${MONTH}|[0-9]`;
const DATE = `[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{1,2}/[0-9]{1,2}/[0-9]{2,4}|${MONTH}\\.? (?:[0-9]{1,2}|20[0-9]{2})(?![0-9])|[0-9]{1,2}(?:st|nd|rd|th)?(?: of)? ${MONTH}`;
const ENDS = new RegExp(`\\b(?:expir|run(?:s|ning)? out|ran out|laps(?:e|ing)|renew|deadline|overdue|sign(?:s|ed|ing)?[ -]?in\\b|log(?:ged)?[ -]?in\\b|password|passcode|token|certificate|security|(?:by|before|until|closes|ends)(?: on)? (?:${DAY})|on (?:${WEEKDAY}|${MONTH})|in ${MONTH}|${NTH}|${SLASH}|${DATE})`, 'i');
export const ENDS_ANYWAY = 'It may name a date, a sign-in or a security matter. Dropping it takes care of none of them: what runs out still runs out.';
// A P0, or one due today or overdue, has its own, whatever its words: Not now refuses those (put-off.js).
export const URGENT_ANYWAY = 'It is urgent: a P0, or due by today. Dropping it takes care of nothing, and nobody asks you again.';
const two = n => String(n).padStart(2, '0');
const dayOf = at => { const d = new Date(at); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
export function dropWarning(card, now) {
  const { priority, due } = card?.later ?? {};
  if (priority === 'P0' || (due && due <= dayOf(now))) return URGENT_ANYWAY;
  return due || ENDS.test([card?.title, card?.what, card?.why].filter(Boolean).join('\n')) ? ENDS_ANYWAY : null;
}
