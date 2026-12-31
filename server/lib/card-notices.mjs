// An approval card's notification, and whether it may leave the lock screen
// (docs/readme/a-cards-notification-goes-when-it-is-over.md).
//
// - The tag: `jos-approval` and one short hash for each card the notification tells of, so the
//   notice of one card is told from another's and none hides another. The hash is of the card's id
//   (lib/approval-wait.mjs, cardId), which nobody but this server has: the tag says nothing of the
//   card. One that tells of a prompt with no card here, or of more than CARDS_MAX, has the plain tag.
// - GET /api/card-notices?of=<hash>,…: which of those cards are over. A page asks it about the
//   notifications it finds on its own device, and closes them (web/src/orbit/cardNotices.js). Read
//   only, by the Feed's rule (lib/feed-routes.mjs, deviceReadGuard).
//
// A card is over when its answer was taken, its refusal reached the prompt, or its thread moved on
// (the store's requestStates). One that is open, timed out on the page, or whose answer is on its way
// or may not have reached the prompt, still waits. For a card of a session that ended, and for the
// plain tag, there is no proof: they count as over only once the channel has been connected for
// QUIET_MS (it sends what still waits anew when it comes back) and no approval waits anywhere. A named
// card this server knows nothing of, since a restart say, is never over: it may still wait. A part
// that can't be read makes nothing over.
//
// The notification of a landing list (lib/landing-push.mjs) is asked about the same way, by the hash in its
// own tag, and that file says when such a list is over.
import { createHash } from 'node:crypto';
import { json, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';
import { cardId } from './approval-wait.mjs';
import { landingsOver } from './landing-push.mjs';

export const PLAIN_TAG = 'jos-approval';
// How many cards one tag names. web/public/sw.js and the page have the same shape (CARD_TAG).
export const CARDS_MAX = 8;
export const CARD_TAG = /^jos-approval(?:-[0-9a-f]{16}){1,8}$/;
export const NOTICES_PATH = '/api/card-notices';
// How many a page may ask about at once, and what it calls a notification with the plain tag.
export const ASK_MAX = 64;
export const PLAIN = 'plain';
// How long the channel is connected before "nothing waits" counts.
export const QUIET_MS = 60e3;

export const cardHash = id => createHash('sha256').update(String(id)).digest('hex').slice(0, 16);

// `cards`: the cards' ids (cardId), null among them for a prompt with no card in the chat.
export function cardTag(cards) {
  const list = Array.isArray(cards) ? cards : [];
  if (list.length === 0 || list.some(id => typeof id !== 'string' || id === '')) return PLAIN_TAG;
  const hashes = [...new Set(list.map(cardHash))].sort();
  return hashes.length > CARDS_MAX ? PLAIN_TAG : [PLAIN_TAG, ...hashes].join('-');
}

// `store`: () => the chat store, or null while the chat is off. `waits(at)`: every approval that waits,
// the hooks' and the chat's (server.mjs, approvalWaitsNow). `line()`: { connected, since } of the
// channel (chat-socket.mjs, channelLine), or null.
export function createCardNotices({ store, waits, line, now = () => Date.now() }) {
  // Which of `asked` (hashes, PLAIN) are over. A throw is the caller's: then nothing is.
  function over(asked) {
    const chat = store();
    if (!chat) return [];
    const session = chat.permissionSessionAt;
    const done = new Set(), waiting = new Set(), ended = new Set([PLAIN]);
    for (const c of chat.requestStates()) {
      const hash = cardHash(cardId(c));
      if (c.state === 'taken' || c.state === 'over') { done.add(hash); continue; }
      // Of a session that ended: its prompt went with it, as far as is known.
      if (Number.isFinite(session) && c.relayedAt < session && c.here !== true) { ended.add(hash); continue; }
      waiting.add(hash);
    }
    const at = now(), channel = line();
    const quiet = channel?.connected === true && at - channel.since >= QUIET_MS;
    const none = waiting.size === 0 && Number.isFinite(session) && quiet && waits(at).length === 0;
    // Only what is no card here can be a list: with none asked about, the thread isn't read.
    const lists = landingsOver(chat, asked.filter(h => !waiting.has(h) && !done.has(h) && !ended.has(h)), at);
    return asked.filter(h => !waiting.has(h) && (done.has(h) || lists.has(h) || (none && ended.has(h))));
  }
  return { over };
}

const NO_STORE = { 'Cache-Control': 'no-store' };
const HASH = /^[0-9a-f]{16}$/;

export function createCardNoticeRoutes({ notices, devices = null, login = null, log = console.error }) {
  const requireReader = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      if (req.method !== 'GET') throw new HttpError(405, 'this is read-only');
      requireReader(req);
      const asked = [...new Set((new URL(req.url, 'http://localhost').searchParams.get('of') ?? '').split(','))];
      if (asked.length > ASK_MAX || !asked.every(h => h === PLAIN || HASH.test(h))) throw new HttpError(400, 'which notifications?');
      return json(res, 200, { over: notices.over(asked) }, NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log('card notices: could not be judged', err?.code ?? err?.name ?? 'error');
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'internal error' : String(err.message) }, NO_STORE);
    }
  }

  return { handler, owns: path => path === NOTICES_PATH };
}
