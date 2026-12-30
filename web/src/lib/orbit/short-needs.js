// "Needs you opens on three" (docs/readme/needs-you-opens-on-three.md): on an iPhone or iPad the start of
// Needs you draws three cards, and one line under them says how many more there are and where. Plain
// functions, no React and no DOM; checked by web/test/orbit-short-needs.test.js. Drawn by orbit/Waiting.jsx
// and orbit/ShortNeeds.js, tied to the page by orbit/useShortNeeds.js.
//
// What holds:
// - Folded is not removed: one tap draws the list as it was before this, for the day on this device.
// - What may never be out of sight (waiting.js, inSight) is not, nor an answer that did not go, nor a card
//   he has open or has typed in. With more than three of those there are more than three cards.
// - Only the start a phone or a tablet opens on is short. A Mac's, a place or a tile he picked, a desk and
//   a device the page can't tell are as they were, and so is a start with nothing to fold.
// - Which cards stand there is settled as he comes. After that none goes while its question is there and
//   none changes places: a new one comes in after them. Only an approval that waits goes first, as in the
//   list it stands in for, unless his finger is on a card at that moment.
import { inSight } from './waiting.js';
import { restLine, WHOLE } from './places.js';

// false: the start as it was, nine cards.
export const SHORT_ON = true;
export const NEEDS_SHOWN = 3;
export const NEEDS_KEY = 'ccr.orbit.needs-shown';
// For this long after he comes, and until he touches the page, what arrives settles the cards anew: the
// alerts and his answers are read by themselves, a moment after the board.
export const ARRIVE_MS = 1500;

// The cards of the list in the order in which they are taken: what may not be out of sight, what has a date
// in the next seven days or a past one (`due`), the oldest item, one he has answered already, and last a
// draft and a repo, which ask no question. `made` is the item's createdAt; one with none is from before the
// board kept it, so it is older than all that have one.
const rankOf = (c, { must, answered }) => (must(c) ? 0 : c.itemId === null ? 4 : answered.has(c.itemId) ? 3 : c.group === 'due' ? 1 : 2);
export function inOrder(list, see) {
  const rows = list.map((c, i) => ({ c, i, rank: rankOf(c, see), made: c.sort?.made ?? 0 }));
  return rows.sort((a, b) => a.rank - b.rank || (a.rank === 2 ? a.made - b.made : 0) || a.i - b.i).map(r => r.c);
}

// The keys of the cards that stand in the list, in their order.
//   had    the ones that stood there so far; they stay, in their places, while they are on the list
//   list   every card of the list, in its own order
//   above  how many cards stand over it ("Urgent elsewhere")
//   must   (card) whether it may not be out of sight; `answered` the ids of the items he has answered
//   pressed  whether his finger is on one of the cards: then nothing comes in above it
const isOk = c => c.approval === true;
export function choose(had, { list, above, must, answered, pressed = false }) {
  const there = had.filter(key => list.some(c => c.key === key));
  const others = inOrder(list, { must, answered }).filter(c => !there.includes(c.key));
  const forced = others.filter(must);
  const room = Math.max(0, NEEDS_SHOWN - above - there.length - forced.length);
  // (One he dropped is on no count and goes by itself, so it takes no place.)
  const more = others.filter(c => !must(c) && c.dropped !== true).slice(0, room);
  const first = pressed ? [] : forced.filter(isOk);
  const oks = list.filter(isOk).map(c => c.key);
  const at = there.findIndex(key => !oks.includes(key)); // after the approvals that stand first already
  const lead = at < 0 ? there.length : at;
  const last = [...forced.filter(c => !first.includes(c)), ...more];
  return [...there.slice(0, lead), ...first.map(c => c.key), ...there.slice(lead), ...last.map(c => c.key)];
}

// Which card of the list may not be out of sight here, over what holds everywhere.
export const mustOf = ({ open, unsent, typed }) => c => inSight(c) || c.key === open || (c.itemId !== null && (unsent.includes(c.itemId) || typed.includes(c.itemId)));

// Whether these cards leave out one that the start as it was (`full`, waitingView's) would draw. One he
// dropped is on no count, so by itself it leaves the line nothing to say.
const folds = (plan, full) => full.shown.some(c => c.dropped !== true && !plan.includes(c.key));

// ---- the start over a visit: { mode, plan, open } ----
// `mode` is the list it is (modeOf), `plan` the keys in it or null for a start as it was, `open` whether he
// has tapped Show more today. `see` is what choose() takes, and `full`.

// The list a phone or a tablet starts on: its place's ("here"), or all of them when nothing waits there;
// null for any other, and once he picked anything (settleStart, places.js).
export const modeOf = ({ start, filter }) => (start === 'here' && filter === 'place:here' ? 'here' : start === WHOLE && filter === null ? WHOLE : null);

export function arrive(mode, see, shown) {
  const plan = choose([], see);
  return { mode, plan: folds(plan, see.full) ? plan : null, open: shown() };
}
// From here on, the same object when nothing about it changes.
export function step(drawn, see) {
  if (drawn.plan === null || drawn.open) return drawn;
  const plan = choose(drawn.plan, see);
  return same(plan, drawn.plan) ? drawn : { ...drawn, plan };
}
const same = (a, b) => a === b || (a !== null && b !== null && a.length === b.length && a.every((k, i) => k === b[i]));
export const alike = (a, b) => a.mode === b.mode && a.open === b.open && (a.open || same(a.plan, b.plan));

// What the panel draws: `full` itself, or the same with the few cards and `rest`, the words of the line
// under them. `every`: all the cards there are, whatever list this is.
export function shortView(drawn, full, list, every) {
  if (drawn === null || drawn.plan === null || drawn.open || !folds(drawn.plan, full)) return full;
  const shown = drawn.plan.map(key => list.find(c => c.key === key)).filter(Boolean);
  const drawnKeys = new Set([...full.elsewhere, ...shown].map(c => c.key));
  return { ...full, shown, start: null, more: 0, fewer: false, rest: restLine(every.filter(c => !drawnKeys.has(c.key) && c.dropped !== true)) };
}

// Whether he had them all shown on this device today. `storage()` may be missing or throw.
export function readShown(storage, today) {
  try { return storage()?.getItem(NEEDS_KEY) === today; } catch { return false; }
}
export function writeShown(storage, today) {
  try { storage()?.setItem(NEEDS_KEY, today); } catch { /* it lasts as long as the page */ }
}
