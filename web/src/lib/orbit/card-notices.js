// An approval card's notification leaves the lock screen once its card is over (docs/readme/
// a-cards-notification-goes-when-it-is-over.md). The server says which cards are; the page closes the
// notifications that tell of those cards alone. No answer, or one that can't be read, closes nothing.

// The tag of server/lib/card-notices.mjs: a hash for each card the notification tells of. The plain
// one names none (a prompt with no card in the chat, or a push from before the hashes).
const PLAIN_TAG = 'jos-approval';
const CARD_TAG = /^jos-approval(?:-[0-9a-f]{16}){1,8}$/;
const PLAIN = 'plain';
const ASK_MAX = 64;
// While the page is in view, and after a card ended on it: the server knows that an answer was taken a
// moment after the tap, and a phone may be put away seconds later.
export const LOOK_MS = 20_000;
export const SOON_MS = [1_000, 4_000, 12_000];

// A landing list's (server/lib/landing-push.mjs, landingTag): one hash, of the message. It goes the same way,
// once he has answered or the list is over.
const LANDING_TAG = /^jos-landings-([0-9a-f]{16})$/;

// What to ask the server about a notification, or null for any other than an approval's or a landing list's.
export function cardsOf(tag) {
  if (tag === PLAIN_TAG) return [PLAIN];
  const list = typeof tag === 'string' ? LANDING_TAG.exec(tag)?.[1] : undefined;
  if (list) return [list];
  return typeof tag === 'string' && CARD_TAG.test(tag) ? tag.slice(PLAIN_TAG.length + 1).split('-') : null;
}

// One look: `list()` this device's notifications, `ask(hashes)` the server's { over }. Answers how
// many it closed. The notifications are read first, so each is of a card the server knew by its answer.
export async function clearOver({ list, ask }) {
  const mine = (await list()).map(n => ({ n, cards: cardsOf(n?.tag) })).filter(x => x.cards !== null);
  if (mine.length === 0) return 0;
  const said = (await ask([...new Set(mine.flatMap(x => x.cards))].slice(0, ASK_MAX)))?.over;
  if (!Array.isArray(said)) return 0;
  const over = new Set(said);
  const done = mine.filter(x => x.cards.every(c => over.has(c)));
  for (const { n } of done) n.close();
  return done.length;
}

// One look at a time. One asked for meanwhile comes after it, once: what it wants to see may have
// happened since the first one asked.
export function oneAtATime(look) {
  let busy = false, again = false;
  return async function run() {
    if (busy) { again = true; return; }
    busy = true;
    try { await look(); } catch { /* the next look */ } finally { busy = false; }
    if (again) { again = false; await run(); }
  };
}
