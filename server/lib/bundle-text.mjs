// Run B's fixed lists and words (board 2f194102; lib/bundle-due.mjs has the rules).
//
// Everything a bundle event, a claim's answer or a bundle heads-up may say is built here
// from typed fields: a board id of an opaque shape, an owner key on a frozen list, whole
// numbers, a date, and words from fixed lists. No title, no item text, no ask's words.
//
// Nothing here imports lib/events.mjs, lib/proactive-text.mjs or lib/bundle-due.mjs: all
// three import this.
import { OPAQUE_ID, saidId } from './opaque-id.mjs';

// The mode: 'off' (no pass does anything), 'soak' (a pass logs and writes `would-offer`
// lines, sends no event, and every claim, hold and redo answers `stopped`) or 'on'.
// A constant in tracked code on purpose (Ultron's 12-16 ruling 3): it is reviewed, pinned
// by a test (test/bundle-source.test.mjs) and sits under server/. No environment
// variable and no config key changes it. Switch-on is a commit that changes this line
// and its pinned test and nothing else.
export const BUNDLE_MODE = 'soak';
export const BUNDLE_MODES = Object.freeze(['off', 'soak', 'on']);

// Who a bundle may be for: a frozen list in code, not the roster (the roster is config).
export const BUNDLE_OWNERS = Object.freeze(['vision', 'pepper', 'john-madden', 'don-draper', 'jerry-maguire']);

// The event's source and name (lib/events.mjs makes it; no socket source may be named
// `bundle` or `bundle-` anything).
export const BUNDLE_SOURCE = 'bundle';
export const BUNDLE_EVENT = 'bundle-due';

// What the channel tool may ask (lib/chat-socket.mjs, POST /v1/bundle), and why a start
// may be held.
export const BUNDLE_ACTIONS = Object.freeze(['claim', 'hold', 'redo']);
export const HOLD_WHYS = Object.freeze(['gate', 'staged-branch', 'model', 'owner-mismatch']);
// Why an ask is answered no. Fixed words; nothing else is ever answered.
export const BUNDLE_NOS = Object.freeze(['unknown', 'expired', 'claimed', 'stopped', 'tripped', 'gates', 'changed']);
// What trips the breaker (lib/bundle-due.mjs).
export const TRIP_WHYS = Object.freeze(['ledger', 'event-without-offer', 'unknown-claims', 'token', 'redo']);
// What a bundle heads-up may be about (the proactive check's `bundle` rule).
export const BUNDLE_HEADS = Object.freeze(['tripped', 'owner-mismatch', 'stuck', 'claimed-not-run', 'cap-two-days']);

// An offer's id: 32 hex characters, minted by the ledger's writer before the event is
// stored (Ultron's M3).
export const OFFER_ID = /^[0-9a-f]{32}$/;
const DAY_TEXT = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

export const bundleOwner = v => (typeof v === 'string' && BUNDLE_OWNERS.includes(v) ? v : null);
export const bundleItem = v => (typeof v === 'string' && OPAQUE_ID.test(v) ? v : null);
export const dayText = v => (typeof v === 'string' && DAY_TEXT.test(v) ? v : null);

// A bundle event's fields, each checked, or null: the offer's id, the item's id (an
// opaque shape, Ultron's L5), the owner's key (on the list) and how many are due.
export function checkBundle(f) {
  if (!isObject(f) || typeof f.offer !== 'string' || !OFFER_ID.test(f.offer)) return null;
  const item = bundleItem(f.item);
  const owner = bundleOwner(f.owner);
  if (item === null || owner === null || !whole(f.n, 1, 100000)) return null;
  return { offer: f.offer, item, owner, n: f.n };
}

// The event's words. An id of the mod's shape is said by its 13-digit time only (its
// random part could spell a word; lib/opaque-id.mjs, saidId); the claim's answer
// names the whole id. Null for fields that fail.
export function bundleText(fields) {
  const f = checkBundle(fields);
  if (!f) return null;
  const said = saidId(f.item);
  return `Bundle due: item ${said === f.item ? said : `whose id starts ${said}`}, owner ${f.owner}, ${f.n} due.`;
}
