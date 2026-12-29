// "A shorter Doing" (docs/readme/a-shorter-doing.md): the Board's Doing lane opens on what moved since he
// last looked there on this device, then what asks him, then what has a date in the next two weeks. The
// rest stands folded under one line. Plain functions, no React and no DOM; checked by
// web/test/orbit-short-doing.test.js. Drawn by orbit/ShortDoing.js, tied to the page by orbit/useShortDoing.js.
//
// What holds:
// - Folded is not removed: one tap shows the rest, for the day on this device. A filter, or Show them of
//   what moved, draws every card it lets through, as before.
// - What asks him never folds, nor a P0, nor a card he has open, edits or is answering, nor one a link, a
//   notification or Find opened.
// - What folds is settled as he comes to the Board (settle). After that a card only comes out (comeOut);
//   none goes away, or into another group, while he is there.
import { dayNumber } from '../due.js';
import { waits } from './waiting.js';

// false: the lane as it was, every card in it.
export const SHORT_ON = true;
// With fewer cards in Doing than this, all of them are drawn.
export const SHORT_FROM = 12;
export const SOON_DAYS = 14;
export const SHOWN_KEY = 'ccr.orbit.doing-shown';

// The groups, in the lane's order. A card stands in the first that it fits.
export const GROUPS = Object.freeze(['moved', 'asks', 'dated', 'p0', 'opened']);
const HEADS = { moved: 'Moved since you last looked here', asks: 'Asks you', dated: 'Due within two weeks', p0: 'P0', opened: 'Opened here' };
// `news`: whether anything is still new to him. After Seen the cards stay where they are.
export const headOf = (key, news = true) => (key === 'moved' && !news ? 'Had moved' : HEADS[key]);

const within = (due, today) => {
  const d = dayNumber(due), t = dayNumber(today);
  return d !== null && t !== null && d - t <= SOON_DAYS; // (one that is overdue as well)
};

// The group of one card, or null for one that may fold.
//   moved  has(id): what moved since his last look (board-moved.js); none on a device with no mark
//   kept   has(id): what he has open, or something typed in
//   today  the device's day
export function groupOf(t, { moved, kept, today }) {
  const id = String(t.id);
  if (moved.has(id)) return 'moved';
  if (waits(t)) return 'asks';
  if (within(t.due, today)) return 'dated';
  if (t.priority === 'P0') return 'p0';
  return kept.has(id) ? 'opened' : null;
}

// `doing`: every card in the lane, whatever filter is on. It gives id -> group for the ones that stay in
// sight, or null for a lane that is drawn whole.
export function settle(doing, see, on = SHORT_ON) {
  if (!on || doing.length < SHORT_FROM) return null;
  const plan = comeOut(new Map(), doing, see);
  return doing.some(t => !plan.has(String(t.id))) ? plan : null;
}
// The plan with those that have a group by now: the same one when there is none.
export function comeOut(plan, doing, see) {
  if (plan === null) return null;
  const more = doing.filter(t => !plan.has(String(t.id))).map(t => [String(t.id), groupOf(t, see)]).filter(([, key]) => key !== null);
  return more.length === 0 ? plan : new Map([...plan, ...more]);
}

// ---- the lane over a visit: { plan, base, open } ----
// `base` is when the look was that what moved is counted from (null: none yet), `open` whether the rest is shown.

// He comes to the Board.
export const arrive = (doing, see, { base, shown }) => ({ plan: settle(doing, see), base, open: shown() });
// The lane from here on, the same object when nothing about it changes.
//   whole  a filter is on, so nothing is folded at present
//   back   null, or he has just come back to the page: { away }, whether that was a long time
//   shown  () whether the rest is shown on this device today
export function step(drawn, { doing, see, whole, base, back, shown }) {
  // (A device's first look sets its mark just after the lane is drawn: it is the same look.)
  const was = drawn.base ?? base;
  if (back !== null && (back.away || base !== was)) return arrive(doing, see, { base, shown });
  // While the rest is shown, all of it is in sight: a card that asks him by now stays where he sees it.
  const plan = drawn.open && !whole ? drawn.plan : comeOut(drawn.plan, doing, see);
  return plan === drawn.plan && was === drawn.base ? drawn : { ...drawn, plan, base: was };
}
// His tap on the line. What he has open in the rest comes out as it is folded.
export const toggled = (drawn, { doing, see }) => ({ ...drawn, open: !drawn.open, plan: comeOut(drawn.plan, doing, see) });

// The page is put away, and looked at again: gone() gives { away } then, or null when it was not away.
export function createAway(longMs, now = () => Date.now()) {
  let hidAt = null;
  return {
    hide() { hidAt = now(); },
    gone() {
      const was = hidAt;
      hidAt = null;
      return was === null ? null : { away: Math.abs(now() - was) >= longMs };
    }
  };
}

// The ids of the cards he has something open in: `openId` the open card, `focus` the one the address names (null
// for the archive's), `edits` his Edit text forms' ids, `answers` what he has typed, by id.
export const keptOf = ({ openId, focus, edits, answers }) => new Set([openId, focus, ...edits, ...Object.keys(answers).filter(id => String(answers[id] ?? '').trim() !== '')].filter(id => id !== null));

// ---- what is drawn ----

// What the lane draws of `doing`, in its order: the groups that have a card, and the rest.
export function shortView(plan, doing) {
  const at = key => doing.filter(t => (plan.get(String(t.id)) ?? null) === key);
  return { groups: GROUPS.map(key => ({ key, items: at(key) })).filter(g => g.items.length > 0), rest: at(null) };
}

// The line between them. `out`: how many cards stand above it.
export function lineWords({ rest, out }, open) {
  const them = rest === 1 ? 'it' : 'them';
  if (open) return `Below: ${out === 0 ? (rest === 1 ? 'the one' : `all ${rest}`) : rest === 1 ? 'the other one' : `the other ${rest}`} in Doing. Fold ${them}.`;
  return `${rest}${out === 0 ? '' : ' more'} in Doing. Show ${them}.`;
}

// Whether he had the rest shown on this device today. `storage()` may be missing or throw.
export function readShown(storage, today) {
  try { return storage()?.getItem(SHOWN_KEY) === today; } catch { return false; }
}
export function writeShown(storage, today, open) {
  try { if (open) storage()?.setItem(SHOWN_KEY, today); else storage()?.removeItem(SHOWN_KEY); } catch { /* it lasts as long as the page */ }
}
