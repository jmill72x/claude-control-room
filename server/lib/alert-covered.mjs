// Whether an alert's device copy would only say again what the paired devices already have
// (board 30c7d80c). It matters only while the device leg runs (notify.mjs, sendAlert: the
// Discord switch on, or a post the poster kept in the feed); with Discord on, nothing here
// is asked.
//
// "N sessions are waiting on you" is covered when every session in it waits on a prompt the
// chat holds a card for, and the push for that card reached every device that takes pushes.
// All of it must hold, and anything not known, or a part that throws, is not covered: a ping
// too many costs a glance, one too few can leave a session standing all night.
// - Every key in the alert is a wait's, and the wait is on a permission prompt
//   (lib/needs-you.mjs, permissionThread): a question or an idle session has no card.
// - Each open ask of that session has a card of its own, open, that offers Allow, for the
//   ask's own tool and thread (lib/approval-wait.mjs, cardTakesWait). Two asks never share
//   one card.
// - A wait whose hooks name no tool has only the label of the chat's newest card when it
//   opened (server.mjs, cardToolHint). It is covered by a card with that label relayed in
//   the same two minutes, so another prompt's card in that session is not taken for it.
// - The card's own push reached every push-taking device (lib/chat-push.mjs,
//   approvalReached): an open card proves nothing by itself, since its push may have failed,
//   and a device paired since then was never told. One with the night's shorter limit (`short`,
//   lib/chat-push.mjs, isShort) needs none: it ends by itself, so it leaves no session standing.
import { cardTakesWait } from './approval-wait.mjs';
import { WAIT_KEY_PREFIX } from './needs-you.mjs';

// How long before a wait its card may have been relayed for the wait to take its label, and
// how far after (the two clocks): cardToolHint's own numbers.
export const HINT_BEFORE_MS = 2 * 60e3;
export const HINT_AFTER_MS = 5e3;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// `waitThread(key)`, `openCards()`, `canAllow(card)` and `threadsOf(requestId)` are
// hasCardFor's (lib/approval-wait.mjs); `reachedSince(ms)` is the push service's
// approvalReached. The answer takes a notifier entry (lib/push-alerts.mjs, `{ keys }`).
export const waitsCovered = ({ waitThread, openCards, canAllow, threadsOf, reachedSince, short = () => false }) => entry => {
  try {
    const keys = entry?.keys;
    if (!Array.isArray(keys) || keys.length === 0 || !keys.every(k => typeof k === 'string' && k.startsWith(WAIT_KEY_PREFIX))) return false;
    const cards = (openCards() ?? []).filter(p => isObject(p) && Number.isFinite(p.relayedAt) && canAllow(p) === true && (short(p) === true || reachedSince(p.relayedAt) === true));
    const used = new Set();
    // A card not taken yet that answers `wait`, or none.
    const take = (wait, fits = () => true) => {
      const card = cards.find(p => !used.has(p) && fits(p) && cardTakesWait(wait, { tool: p.tool, canAllow: true }, threadsOf(p.requestId) ?? null));
      if (card) used.add(card);
      return card !== undefined;
    };
    return keys.every(key => {
      const wait = waitThread(key);
      if (!isObject(wait) || wait.noCard === true || !Array.isArray(wait.asks)) return false;
      if (wait.asks.length > 0) return wait.asks.every(ask => take({ sessionId: wait.sessionId, asks: [ask], hint: null }));
      return take(wait, p => wait.since - p.relayedAt <= HINT_BEFORE_MS && p.relayedAt - wait.since <= HINT_AFTER_MS);
    });
  } catch {
    return false;
  }
};
