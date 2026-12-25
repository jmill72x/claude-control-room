// "Ask Jarvis" on a board item, a Feed post or a file (build 19, NEXT §173). The page sends one
// reference with a chat message (`ref: {type, id, shown}`, POST /api/chat/messages,
// lib/chat-routes.mjs); this looks the thing up and says what is stored, from which
// lib/ref-note.mjs writes the lead's line.
//
// What holds:
// - Only what a paired device can already open: an item on the board or in its archive, a post
//   the Feed shows now, a file Files opens now. It asks those three the way the page does, by
//   id; a path, a name or a title is never taken from the page. So a reference is no new way to
//   read anything, and a file the Feed tab withholds, or finds too long, can't be referred to.
// - One that is not there is refused with `refGone` and fixed words, and nothing is stored;
//   the same words whether it was there once or never, since the server can't tell. One whose
//   source can't be read just now is a 503, never "gone".
// - One that changed since he tapped goes, and both he and the lead are told (`changed`).
// - What is stored is small and holds no title: lib/ref-note.mjs, refOf.
// - Something new to try ("Try it once", lib/tried.mjs) is the fourth type: a row of this server's
//   own list and the kind of device, with no text of anyone's. How many of those go in an hour is
//   counted there, and `sent` notes one that was stored.
// - `look` is for the page to draw what a message was about and to open it again
//   (lib/refs-routes.mjs, a paired device only). It reads the title then, so no copy is kept.
// - `short` is for the page to draw an item's name where a text has the first eight characters of
//   its id (docs/next/2026-12-25-names-not-numbers.md): `look` at the one item, on the board or in
//   its archive, that starts so. Two that do, or none, name nothing.
// The log says the type and why, never a title, a name or an id.
import { REF_ID, REF_PRINT, itemPrint, filePrint, plainName } from './ref-note.mjs';
import { isDevice } from './tried-text.mjs';
import { asksOwner, needsWord, questionPrint } from './answers.mjs';

export const REF_GONE = Object.freeze({
  item: 'That item is not on the board any more, so this was not sent.',
  post: 'That post is not in the Feed any more, so this was not sent.',
  file: 'That file is not in Files any more, so this was not sent.',
  try: 'That is not on the list of things to try any more, so this was not sent.'
});
export const REF_SHUT = Object.freeze({
  withheld: 'That file is not opened here any more, because something in it looks like a password or key, so this was not sent.',
  long: 'That file is too long to open here now, so this was not sent.'
});
export const REF_UNREAD = Object.freeze({
  item: 'The board could not be read just now, so this was not sent. Try again in a moment.',
  post: 'The Feed could not be read just now, so this was not sent. Try again in a moment.',
  file: 'The files could not be read just now, so this was not sent. Try again in a moment.'
});
export const TRY_OFTEN = 'That is a lot of messages about new things for one hour, so this was not sent. Try again later.';
// An item's number as texts write it: the first eight characters of its id.
export const SHORT = /^[0-9a-f]{8}$/;
const KEYS = new Set(['type', 'id', 'shown', 'on']);
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// Why a body's `ref` is refused before anything is looked up, or null.
export function badRef(ref) {
  if (!isObject(ref) || Object.keys(ref).some(k => !KEYS.has(k))) return 'ref must be { type, id, shown }';
  if (typeof ref.type !== 'string' || !Object.hasOwn(REF_ID, ref.type)) return 'ref.type must be item, post, file or try';
  if (typeof ref.id !== 'string' || !REF_ID[ref.type].test(ref.id)) return `ref.id is not the id of ${ref.type === 'item' ? 'an item' : ref.type === 'try' ? 'a thing to try' : `a ${ref.type}`} that can be asked about`;
  if (ref.type === 'try') return ref.shown === undefined && isDevice(ref.on) ? null : 'a thing to try is sent with ref.on, the kind of device, and no ref.shown';
  if (ref.on !== undefined) return 'ref.on goes with a thing to try alone';
  if (ref.type === 'post' ? ref.shown !== undefined : typeof ref.shown !== 'string' || !REF_PRINT.test(ref.shown)) return ref.type === 'post' ? 'a post is sent with no ref.shown' : 'ref.shown must be the hash of what was shown';
  return null;
}

// `board` reads the board ({ todos }), `archived` its archive's items, `feed` the Feed
// (lib/feed.mjs read) and `papers` the files (lib/papers.mjs); each a function, since the
// server makes some of them after the chat. `tried` is "Try it once" (lib/tried.mjs), null for none.
export function createRefs({ board, archived, feed, papers, tried = null, log = console.error }) {
  const UNREAD = Symbol('unread');
  const read = async (what, fn) => {
    try { return await fn(); } catch (err) { log(`ask: the ${what} could not be read (${err?.code ?? err?.name ?? 'error'})`); return UNREAD; }
  };

  // The item by its id: { t, place }, null, or UNREAD. The board's copy comes first; an
  // archived one with the same id is taken when it is the copy he had open.
  async function item(id, shown) {
    const live = await read('board', async () => (await board()).todos.find(t => t?.id === id) ?? null);
    if (live === UNREAD) return UNREAD;
    const at = live === null ? null : { t: live, place: live.lane === 'done' ? 'done' : 'open' };
    if (at !== null && (shown === null || itemPrint(live) === shown)) return at;
    const kept = await read('archive', async () => (await archived()).filter(t => t?.id === id));
    if (kept === UNREAD) return at ?? UNREAD;
    const same = kept.find(t => itemPrint(t) === shown);
    return same ? { t: same, place: 'archive' } : at ?? (kept.length ? { t: kept[0], place: 'archive' } : null);
  }
  async function post(id) {
    const got = await read('Feed', () => feed().read());
    if (got === UNREAD) return UNREAD;
    const p = [...got.posts, got.pinned?.brief, got.pinned?.digest].find(x => x?.id === id);
    // An agent's file that could not be read may be where it was.
    return p ?? (got.status === 'refused' || got.unreadable > 0 ? UNREAD : null);
  }
  const file = id => read('files', () => papers().get(id));

  // An item as lib/plain-words.mjs needs it: where it is, the hash of its words, and when it was
  // made, which tells it from another that has its id. Null when it is gone, 'unread' when that
  // can't be told.
  const copyOf = ({ t, place }) => ({ place, shown: itemPrint(t), made: typeof t.createdAt === 'string' ? t.createdAt : null });
  async function copy(id, shown = null) {
    const got = await item(id, shown);
    return got === UNREAD ? 'unread' : got === null ? null : copyOf(got);
  }

  const refuse = (status, error, more = {}) => ({ ok: false, status, body: { error, ...more } });

  // A send's reference, already of the right shape (badRef): { ok, ref } with what is stored,
  // or the refusal.
  async function take({ type, id, shown = null, on = null }) {
    if (type === 'try') {
      const may = tried?.send(id, on) ?? 'gone';
      return may === 'ok' ? { ok: true, ref: { type, id, on } } : may === 'often' ? refuse(429, TRY_OFTEN) : refuse(409, REF_GONE.try, { refGone: true });
    }
    const got = type === 'item' ? await item(id, shown) : type === 'post' ? await post(id) : await file(id);
    if (got === UNREAD) return refuse(503, REF_UNREAD[type]);
    if (got === null) return refuse(409, REF_GONE[type], { refGone: true });
    if (type === 'item') {
      const asks = got.place === 'open' ? (needsWord(got.t) ? 'word' : asksOwner(got.t) ? 'question' : null) : null;
      const changed = itemPrint(got.t) !== shown;
      return { ok: true, copy: copyOf(got), ref: { type, id, place: got.place, asks, changed, ...(asks === 'question' && !changed ? { question: questionPrint(got.t) } : {}) } };
    }
    if (type === 'post') return { ok: true, ref: { type, id, agent: got.agent, at: got.at } };
    if (typeof got.text !== 'string') return refuse(409, REF_SHUT[got.state] ?? REF_GONE.file, { refGone: true });
    return { ok: true, ref: { type, id, folder: got.folder, name: plainName(got.name), changed: filePrint(got.text) !== shown } };
  }

  // What the page draws over a message: its title as it is now, and where it is; or gone.
  // `state` is 'ok', 'gone' or 'unread'. A title is outside text, for the page to draw as text.
  async function look(type, id) {
    const got = type === 'item' ? await item(id, null) : type === 'post' ? await post(id) : await file(id);
    if (got === UNREAD) return { type, id, state: 'unread' };
    if (got === null) return { type, id, state: 'gone' };
    if (type === 'item') return { type, id, state: 'ok', title: cut(got.t.title), ...(String(got.t.title ?? '').trim() === '' ? { opening: cut(got.t.text) } : {}), archived: got.place === 'archive' };
    if (type === 'post') return { type, id, state: 'ok', title: cut(got.title), agent: got.agent, at: got.at };
    return { type, id, state: 'ok', title: cut(got.title) };
  }
  // The one item whose id starts with these eight characters. `state` is 'ok', with what `look`
  // says of it, 'none' (nothing starts so), 'many' (two do) or 'unread': with the board or the
  // archive not read, nobody can say that it is the only one. An id of the old shape is a time, and
  // its start is no number of its own: alone it is 'none', as the page has it (id-names.js), and
  // beside another id it makes 'many'.
  async function short(start) {
    const lists = [await read('board', async () => (await board()).todos), await read('archive', archived)];
    if (lists.includes(UNREAD)) return { short: start, state: 'unread' };
    const ids = new Set(lists.flat().map(t => String(t?.id)).filter(id => id.startsWith(start)));
    if (ids.size > 1) return { short: start, state: 'many' };
    const [id] = ids;
    if (!id?.startsWith(`${start}-`)) return { short: start, state: 'none' };
    const got = await look('item', id);
    // (Gone between the two reads.)
    return { short: start, ...(got.state === 'gone' ? { state: 'none' } : got) };
  }
  const cut = v => (typeof v === 'string' ? v.trim().slice(0, 300).toWellFormed() : '');

  // A message is stored with this reference.
  const sent = async ref => { if (ref.type === 'try') await tried?.off(ref.id, ref.on); };

  return { take, sent, look, short, copy };
}
