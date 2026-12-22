// Needs you by place (board 44267fad): where the owner has to be to clear a board ask. The
// ask says it itself (`ask.where`, one of the server's ASK_PLACES in server/todos.mjs; a
// server test holds the two lists together). An ask that says nothing, or a word this page
// doesn't know, is "Place not set": it is never guessed from the ask's words.
//
// Only a label on a task. The place he picks on the page stays in the page's memory: it is
// not saved, not in the address and not sent, so nothing here says where he is.
// Checked by web/test/orbit-places.test.js.

export const NO_PLACE = 'none';
// `label` is the filter's button and the line on a card, `showing` ends "Showing 4 …".
export const PLACES = [
  { id: 'here', label: 'Answer here', showing: 'to answer here', empty: 'Nothing is waiting for an answer here.' },
  { id: 'mini', label: 'At the mini', showing: 'at the mini', empty: 'Nothing is waiting at the mini.' },
  { id: 'pi', label: 'At the Pi', showing: 'at the Pi', empty: 'Nothing is waiting at the Pi.' },
  { id: 'web', label: 'On a website', showing: 'on a website', empty: 'Nothing is waiting on a website.' },
  { id: NO_PLACE, label: 'Place not set', showing: 'with no place set', empty: 'Every ask on the board has its place set.' }
];

// An ask's place: one of the ids above, NO_PLACE for none or an unknown word.
export const placeOf = ask => (PLACES.some(p => p.id === ask?.where) ? ask.where : NO_PLACE);
// The line on a card, or null when its place is not set (the filter says that, not each card).
export const placeLine = id => (id === NO_PLACE ? null : PLACES.find(p => p.id === id)?.label ?? null);

// The panel's filter holds one thing at a time: a tile's id, or a place written "place:mini".
export const placeFilter = id => `place:${id}`;
export const pickedPlace = filter => PLACES.find(p => placeFilter(p.id) === filter) ?? null;

// The row of places over the board's asks (`asks`: every card made from one). Each place
// with its count, a zero too, so the row keeps its shape; "Place not set" only while an ask
// has none (or while picked). No row at all until some ask names a place: on a board with
// no labels it could only say "Place not set" for all of them.
export function placeChips(asks, picked = null) {
  const count = id => asks.filter(c => c.place === id).length;
  if (picked === null && asks.every(c => c.place === NO_PLACE)) return [];
  return PLACES.map(p => ({ id: p.id, label: p.label, n: count(p.id) }))
    .filter(p => p.id !== NO_PLACE || p.n > 0 || picked === NO_PLACE);
}
