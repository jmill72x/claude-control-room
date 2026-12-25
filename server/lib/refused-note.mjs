// Ask me again, on the line about a card that refused itself (single-pane build 26, NEXT §180): the
// message a tap sends, checked again on every read, and the line the lead reads. Apart from the
// records (lib/refused-cards.mjs), as story-note.mjs is from its service.
//
// The tap says one thing: the owner is here now. It is no answer to the card, which is over, and no
// OK for its step or for anything; the answer to a new card is that. Nothing he typed is in it, so
// no words of his can be read as one either.
//
// It is a chat message of his with `meta.ref` of the type `refused`. The type is kept under `ref`
// on purpose: a server from before this hands it to the lead under a line that says it approves
// nothing (ref-note.mjs, unreadRef), and its own text says the same, so going back leaves no OK.
import { NOT_AN_OK } from './answers.mjs';

// The text of a tap: the server's own. Never change it: a stored one is known by it.
export const ASK_AGAIN_SAY = 'I\'m here now. If that step is still needed, ask me again with a new card. This is not an OK for it.';
export const ASK_AGAIN_MAX = 10;
// `first`: when the first of them refused itself, where there are more than it names and a night's
// shorter limit made some of them, or the line only counted some (`counted`).
const firstOf = (cards, counted) => (cards.length > ASK_AGAIN_MAX && (counted || cards.some(r => r.away === true)) ? { first: cards.reduce((t, r) => Math.min(t, r.refusedAt), Infinity) } : {});
export const askAgainRef = (cards, { counted = false } = {}) => ({ type: 'refused', count: cards.length, ...firstOf(cards, counted), cards: cards.slice(-ASK_AGAIN_MAX).map(r => ({ id: r.id, relayedAt: r.relayedAt, refusedAt: r.refusedAt })) });

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const time = v => Number.isSafeInteger(v) && v > 0 && !Number.isNaN(new Date(v).getTime());

// A stored one, or null for any other message and for a record that is not whole.
export function askAgainOf(m) {
  const r = m?.meta?.ref;
  if (m?.from !== 'jeff' || m?.kind !== 'chat' || m.text !== ASK_AGAIN_SAY || !isObject(r) || r.type !== 'refused') return null;
  if (!Array.isArray(r.cards) || r.cards.length === 0 || r.cards.length > ASK_AGAIN_MAX || !Number.isSafeInteger(r.count) || r.count < r.cards.length) return null;
  if (!r.cards.every(c => isObject(c) && typeof c.id === 'string' && ID.test(c.id) && time(c.relayedAt) && time(c.refusedAt))) return null;
  return { count: r.count, cards: r.cards, ...(r.count > r.cards.length && time(r.first) ? { first: r.first } : {}) };
}

// The line in front of one on the lead's side (lib/chat-late.mjs leadText), or null. `when` words a
// time as the late note does. His text is not after it: the line says it all.
export function askAgainNote(m, { when = at => new Date(at).toISOString() } = {}) {
  const a = askAgainOf(m);
  if (a === null) return null;
  const one = a.count === 1;
  const which = a.cards.map(c => `${c.id} (asked ${when(c.relayedAt)}, refused ${when(c.refusedAt)})`).join(', ');
  const more = a.count > a.cards.length ? `, and ${a.count - a.cards.length} older${a.first ? `, the first of them refused ${when(a.first)}: this message has no ids for those, so it can't say which they were` : ''}` : '';
  return `[Ask me again. Jeff tapped it beside the line about ${one ? 'an approval card' : `${a.count} approval cards`} that refused ${one ? 'itself' : 'themselves'} because nobody answered, and typed nothing: ${which}${more}. It says one thing, that he was here when he tapped. It approves nothing: ${one ? 'that card is' : 'those cards are'} over, the refusal stands, and nothing in ${one ? 'it' : 'them'} may run on this message, in the same form or any other. If your own call for ${one ? 'it' : 'one of them'} came back with a result and not a refusal, it ran: do not make it again, and say so. If ${one ? 'the step is' : 'a step is'} still needed, make the call again now so that a new card comes up, one at a time, and wait: only his answer on that new card is the OK. If ${one ? 'it is not' : 'none is'} needed any more, say so in one short reply. When this reached you long after he tapped, he may be away again, so write to him first instead. ${NOT_AN_OK}]`;
}
