// "Ask Jarvis" on a board item, a Feed post or a file (build 19, NEXT §173): what a button
// takes along to the chat, what the message box and the bubble say it is about, and what is
// sent. The server's side is server/lib/refs.mjs and ref-note.mjs. Plain functions, no React
// and no DOM; checked by web/test/orbit-ask-about.test.js.
//
// Only a type, an id and a hash of what he saw are sent. The title is outside text (agents and
// jobs write it): it is shown to him here, as text on one line, and never sent as his words.
import { cardTitle } from './board.js';
import { clock, routeHash } from './page.js';
import { tryName } from './try-once.js';

// The ids the server takes (server/lib/ref-note.mjs, REF_ID; a server test holds them together).
export const REF_ID = Object.freeze({
  item: /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9]{13}-[a-z0-9]{6,12})$/,
  post: /^[0-9a-f]{16}(?:-[1-9][0-9]{0,3})?$/,
  file: /^[0-9a-f]{16}$/,
  try: /^[a-z][a-z0-9-]{1,23}$/
});
export const canRef = (type, id) => Object.hasOwn(REF_ID, type) && typeof id === 'string' && REF_ID[type].test(id);

const str = v => (typeof v === 'string' ? v : '');
// The item as he saw it, as one string: the server builds the same one (ref-note.mjs, itemText).
export const itemText = t => JSON.stringify(['about-1', str(t?.id), str(t?.title), str(t?.text), str(t?.ask?.kind), str(t?.ask?.what), str(t?.ask?.why)]);

// A title on one line, without what shows as nothing, and never very long.
const TITLE_MAX = 160;
export function oneTitle(v) {
  const s = Array.from(str(v).replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/gu, '').trim());
  return s.length > TITLE_MAX ? `${s.slice(0, TITLE_MAX - 1).join('')}…` : s.join('');
}
const THING = { item: 'a board item', post: 'a Feed post', file: 'a file', try: 'something new to try' };

// What each button takes along: `saw` is the text to hash (null for a post, whose id is a hash
// of it already), `title` what the message box shows, `asks` what an open item wants of him.
// Null for a thing the server would not know by its id, so it has no button.
export function askItem(t, { archived = false } = {}) {
  if (!canRef('item', t?.id)) return null;
  const open = !archived && t.lane !== 'done' && str(t.ask?.what).trim() !== '';
  return { type: 'item', id: t.id, saw: itemText(t), title: oneTitle(cardTitle(t).text), archived, asks: !open ? null : t.ask.kind === 'word' ? 'word' : t.ask.kind === 'decide' || t.ask.kind === 'do' ? 'question' : null };
}
export const postTitle = (title, who, at) => oneTitle(title) || `${oneTitle(who) || 'An agent'}'s post, ${clock(at)}`;
export const askPost = (p, who) => (canRef('post', p?.id) ? { type: 'post', id: p.id, saw: null, title: postTitle(p.title, who, p.at), asks: null } : null);
export const askFile = p => (canRef('file', p?.id) && typeof p.text === 'string' ? { type: 'file', id: p.id, saw: p.text, title: oneTitle(p.title), asks: null } : null);

// What goes in a send (sendBody, chat.js): never the title. `on` is the kind of device, with a new
// thing to try alone (try-once.js, askTry).
export const refBody = r => ({ type: r.type, id: r.id, ...(typeof r.shown === 'string' ? { shown: r.shown } : {}), ...(r.type === 'try' ? { on: r.on } : {}) });

// The lead's channel hands on 8,000 characters, the server's line among them (at most 1,300), and
// beside it a late note, a voice note's and one for each line his words may imitate. So that much
// less fits in the box: his own last words would be what is cut. A server test holds the sum. The boxes
// of a card take as much (answers.js, findings.js).
export const REF_TEXT_MAX = 5900;

// Under the title over the message box: what sending this does not do.
export const refNote = r => (r?.type === 'try' ? 'Say what is off, typed or dictated, and tap Send. It approves nothing.' : r?.asks === 'word'
  ? 'Asking approves nothing. To give your word on it, take this off first.'
  : r?.asks === 'question' ? 'Asking approves nothing, and its card stays in Needs you.' : 'Asking approves nothing.');

// The server behind the page may be older than the page: one that says nothing of `refs`
// in its status would drop the reference and pass the words on alone, so nothing is sent.
export const REF_OLD = 'JarvisOS can\'t say what a message is about until it is updated';
export const refTaken = status => status?.refs === true;
// Whether a failed send can go without what it is about, on his tap.
export const canDropRef = m => m?.failed === true && Boolean(m.ref) && (m.refGone === true || m.refOld === true);

// ---- the line on a message's bubble ----

// The reference a message carries: a stored one's from the server (`meta.ref`), or a pending
// one's own. Null for one of another shape.
export function refOn(m) {
  const r = Number.isInteger(m?.seq) ? m?.meta?.ref : m?.ref ?? null;
  if (m?.from !== 'jeff' || r === null || typeof r !== 'object' || !canRef(r.type, r.id)) return null;
  if (r.type === 'try') return { type: 'try', id: r.id, changed: false, title: tryName(r.id, r.on), archived: false };
  return { type: r.type, id: r.id, changed: r.changed === true, title: Number.isInteger(m.seq) ? null : str(r.title) || null, archived: r.archived === true || r.place === 'archive' };
}
export const refKey = r => `${r.type}/${r.id}`;
export const refHash = (r, archived = false) => (r.type === 'try' ? null : r.type === 'item' ? routeHash({ tab: 'board', item: r.id, archived }) : r.type === 'post' ? `#feed/post/${r.id}` : `#feed/files/${r.id}`);

// The server's answer about one (GET /api/refs/<type>/<id>), checked, or null.
export function cleanLook(body, r) {
  if (body === null || typeof body !== 'object' || body.type !== r.type || body.id !== r.id || !['ok', 'gone', 'unread'].includes(body.state)) return null;
  if (body.state !== 'ok') return { state: body.state };
  return { state: 'ok', title: str(body.title), opening: str(body.opening), agent: str(body.agent), at: Number.isFinite(body.at) ? body.at : null, archived: body.archived === true };
}

// What the bubble says and where a tap goes. `look` is cleanLook's, or null while it is not
// known. Always two lines, so the bubble keeps its height as the answer comes: the type, then
// the title (outside text), or fixed words in its place (`say`): that it opens, or that it is
// gone, and then a tap goes nowhere. `nameOf` makes an agent's name of its key.
const GONE = { item: 'It isn\'t on the board any more', post: 'It isn\'t in the Feed any more', file: 'It isn\'t in Files any more', try: 'It isn\'t on the list any more' };
export function refLine(r, look, nameOf = k => k) {
  const gone = look?.state === 'gone' || (r.type === 'try' && r.title === null);
  let title = gone ? null : r.title;
  if (look?.state === 'ok') {
    title = r.type === 'item' ? oneTitle(cardTitle({ title: look.title, text: look.opening }).text) || '(no text)'
      : r.type === 'post' ? postTitle(look.title, nameOf(look.agent), look.at ?? 0) : oneTitle(look.title) || 'Untitled';
  }
  return { label: `About ${THING[r.type]}${r.changed ? ', changed before you sent this' : ''}`, title, say: title !== null ? null : gone ? GONE[r.type] : 'Open it', hash: gone ? null : refHash(r, look?.state === 'ok' ? look.archived : r.archived) };
}
export const POST_GONE = 'That post is not in the Feed any more. It shows each agent\'s newest posts only.';
