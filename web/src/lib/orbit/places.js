// Needs you by place (board 44267fad): where the owner has to be to clear a board ask. The
// ask says it itself (`ask.where`, one of the server's ASK_PLACES in server/todos.mjs; a
// server test holds the two lists together). An ask that says nothing, or a word this page
// doesn't know, is "Place not set": it is never guessed from the ask's words.
//
// Only a label on a task. The place he picks on the page stays in the page's memory: it is
// not saved, not in the address and not sent, so nothing here says where he is.
//
// This device first (board a97c82ef): until he picks, the panel opens on the place whose asks
// the device in his hand can clear, a Mac on the mini's and an iPhone or iPad on the ones to
// answer here. Only the kind of device is known, read by the page itself, so the words say "on
// a Mac" and never where he is. It is kept, and not sent, the same way.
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

// The place a device starts on, by its name (chat.js, defaultDeviceName, which tells an iPad
// that calls itself a Mac); null for any other, which starts on the whole list as before.
export const firstPlace = device => (device === 'Mac' ? 'mini' : device === 'iPhone' || device === 'iPad' ? 'here' : null);

// The panel's state once the board is there: `start` is the place the device starts on until
// he picks anything (then null), and `places` the row's counts. Nothing waits there, now or
// after a while: the whole list, and it stays so, whatever comes in after that. On a phone or a
// tablet that list is still the device's start (`WHOLE`), so it is as short (short-needs.js).
export const WHOLE = 'all';
export function settleStart(state, places) {
  if (!state.start || state.start === WHOLE) return state;
  if (!places.some(p => p.id === state.start && p.n > 0)) return { ...state, start: state.start === 'here' ? WHOLE : null, filter: null, all: false };
  const filter = placeFilter(state.start);
  return state.filter === filter ? state : { ...state, filter };
}

// The line over a list the device started on: `shown` of its place's cards are drawn. `drafts`
// is how many posts wait to be read: they have no place, so only this line says they are there.
export function startLine(id, places, shown, drafts = 0) {
  const n = places.find(p => p.id === id)?.n ?? 0;
  const some = shown < n ? `${shown} of the ${n}` : `the ${n}`;
  if (id === 'mini') return `You're on a Mac: showing ${some} that ${n === 1 ? 'waits' : 'wait'} at the mini.`;
  const rest = PLACES.map(p => ({ ...p, n: places.find(x => x.id === p.id)?.n ?? 0 })).filter(p => p.id !== id && p.n > 0);
  if (rest.length + drafts === 0) return `Showing ${some} ${PLACES.find(p => p.id === id).showing}.`;
  const waits = m => (m === 1 ? 'waits' : 'wait');
  const parts = rest.map((p, i) => `${p.n}${i > 0 ? '' : ` ${waits(p.n)}`} ${p.showing}`);
  if (drafts > 0) parts.push(`${drafts} draft${drafts === 1 ? '' : 's'}${rest.length > 0 ? '' : ` ${waits(drafts)}`}`);
  return `${parts.join(', ')}.`;
}

// The line under the few cards a phone or a tablet starts on (short-needs.js): `hidden`, every card that is
// not drawn, by where it is done, what can be answered here first and then the most. A draft and a
// repo have no place, so they are named. The tap draws the first nine, not all it counts: "Show more".
export function restLine(hidden) {
  const at = PLACES.map(p => ({ id: p.id, n: hidden.filter(c => c.place === p.id).length, words: () => p.showing }));
  const of = (group, one, many) => ({ id: group, n: hidden.filter(c => c.group === group).length, words: n => (n === 1 ? one : many) });
  const all = [...at, of('posts', 'draft', 'drafts'), of('push', 'repo to push', 'repos to push')].filter(p => p.n > 0);
  const parts = all.sort((a, b) => (b.id === 'here') - (a.id === 'here') || b.n - a.n);
  const said = parts.map((p, i) => `${p.n}${i > 0 ? '' : ' more'} ${p.words(p.n)}`).join(', ');
  return `${said}. Show more.`;
}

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
