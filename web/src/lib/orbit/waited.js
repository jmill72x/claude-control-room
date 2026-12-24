// "Waited a day" on a Needs you card (single-pane build 42; server/lib/waited.mjs keeps the
// clocks and sends the one notification a day). GET /api/waited answers with ids only: the post
// drafts and the board items whose question has waited a full day. Plain functions, checked by
// web/test/orbit-waited.test.js; useWaited.js reads the route and Waiting.jsx draws the line.
export const WAITED_LINE = 'Waited a day';
export const WAITED_TIMEOUT_MS = 8000;
export const NO_WAITED = Object.freeze({ posts: Object.freeze([]), asks: Object.freeze([]) });

const ids = v => (Array.isArray(v) ? v.filter(x => typeof x === 'string' && x !== '').slice(0, 200) : []);
// The route's answer as two short lists; anything else is none (an older server, a device that
// may not read it): then no card says it.
export function readWaited(body) {
  if (body === null || typeof body !== 'object') return NO_WAITED;
  return { posts: ids(body.posts), asks: ids(body.asks) };
}
// Whether this card is one of them. A card for a board item that asks nothing of him (a reminder
// alone) is none, whatever the list says.
export function hasWaited(waited, card) {
  const key = typeof card?.key === 'string' ? card.key : '';
  if (key.startsWith('post:')) return (waited?.posts ?? []).includes(key.slice('post:'.length));
  return key.startsWith('item:') && card.noAsk !== true && (waited?.asks ?? []).includes(card.itemId);
}
