// "Not for an hour", on the line that says a tap is coming (single-pane build 44, NEXT §203): the
// message a tap sends, checked again on every read, and the line the lead reads. Apart from the
// service (lib/coming.mjs), as refused-note.mjs is from its own.
//
// The tap says one thing: no approval card for an hour. It answers no card, open or to come, and is
// no OK for anything. He typed nothing, so no words of his can be read as one either.
//
// It is a chat message of his with `meta.ref` of the type `hour`. The type is kept under `ref` on
// purpose: a server from before this hands it to the lead under a line that says it approves nothing
// (ref-note.mjs, unreadRef), and its own text says the same.
//
// Undo, beside the same line, is a second one of type `hour-undo`: the hour is over, and nothing more.
// It is no yes to the card that was put off.
import { NOT_AN_OK } from './answers.mjs';

export const HOUR_MS = 60 * 60e3;
export const COUNT_MAX = 9;
// What a card that is coming is for: the whole list, and its words (the page's copy is
// web/src/lib/orbit/coming.js; a test holds the two equal).
export const KIND_WORDS = Object.freeze({
  land: 'to land a build', restart: 'to restart something on the Mac mini', agent: 'to start an agent', commit: 'to commit work', other: 'for another step'
});
export const isKind = v => typeof v === 'string' && Object.hasOwn(KIND_WORDS, v);

// The text of each tap: the server's own. Never change one: a stored one is known by it.
export const HOUR_SAY = 'Not for an hour, please. Do what needs no tap of mine first. This is no OK for anything, and no answer to a card.';
export const UNDO_SAY = 'Undo: no need to wait the hour, so a card may come again. This is no OK for anything, and no answer to a card.';
export const hourRef = ({ kind, at, count }, until) => ({ type: 'hour', kind, at, count, until });
export const undoRef = (line, until) => ({ ...hourRef(line, until), type: 'hour-undo' });

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const time = v => Number.isSafeInteger(v) && v > 0 && !Number.isNaN(new Date(v).getTime());
export const isCount = v => Number.isSafeInteger(v) && v >= 1 && v <= COUNT_MAX;

// A stored one, or null for any other message and for a record that is not whole.
function tapOf(m, type, text) {
  const r = m?.meta?.ref;
  if (m?.from !== 'jeff' || m?.kind !== 'chat' || m.text !== text || !isObject(r) || r.type !== type) return null;
  if (!isKind(r.kind) || !isCount(r.count) || !time(r.at) || !time(r.until)) return null;
  return { kind: r.kind, at: r.at, count: r.count, until: r.until };
}
export const hourOf = m => tapOf(m, 'hour', HOUR_SAY);
export const undoOf = m => tapOf(m, 'hour-undo', UNDO_SAY);

// The line in front of one on the lead's side (lib/chat-late.mjs leadText), or null. His text is not
// after it: the line says it all.
export function hourNote(m, { when = at => new Date(at).toISOString() } = {}) {
  const u = undoOf(m);
  if (u !== null) return `[Undo of Not for an hour. Jeff tapped it beside the line that a tap is coming (about ${when(u.at)}, ${KIND_WORDS[u.kind]}), and typed nothing. It says one thing: the wait until ${when(u.until)} that he asked for is over now, so an approval card may come up again when the work needs one. It approves nothing, the call that was put off included: that still needs its own card, and only his answer on that card counts. ${NOT_AN_OK}]`;
  const h = hourOf(m);
  if (h === null) return null;
  return `[Not for an hour. Jeff tapped it beside the line that a tap is coming (about ${when(h.at)}, ${KIND_WORDS[h.kind]}${h.count > 1 ? `, and ${h.count - 1} more after it` : ''}), and typed nothing. It asks one thing: bring up no new approval card before ${when(h.until)}, and do work that needs none until then. It approves nothing and refuses nothing: a card that is open already stays as it is, and only his answer on that card counts. After ${when(h.until)}, say again when the next tap is coming, and then make the call. If waiting that long would do harm, tell him so in one short reply, and wait for his answer. ${NOT_AN_OK}]`;
}
