// In plain words on a board item (board 76738d41, NEXT §176): one tap asks Jarvis for a short
// explanation, which then stays on the item. The server has the rules and finds the reply
// (server/lib/plain-words.mjs); this checks what it says, words it, folds an item's long text
// under "Working notes", and holds what the page knows (createPlainDesk). Plain functions, no
// React and no DOM; checked by web/test/orbit-plain-words.test.js.
import { canRef, itemText } from './ask-about.js';
import { newClientId } from './chat.js';
import { clock } from './page.js';
import { chatHash } from './reply.js';

export const PLAIN_POLL_MS = 30_000;
// While an answer is awaited on the open card.
export const PLAIN_WAIT_POLL_MS = 10_000;
export const PLAIN_TIMEOUT_MS = 15_000;
// The buttons under the words stay off this long after the words above them came or changed.
export const SETTLE_MS = 700;
// An explanation known this soon after the card opened folds the long text. One that comes later
// leaves it as it is: he may be reading it.
export const EARLY_MS = 1000;

// ---- the fold ----

export const NOTES_LABEL = 'Working notes';
// The button's words where the whole of a text is folded: it may hold more than notes.
export const FULL_LABEL = 'The full text';
export const LONG_TEXT = 280;
const NOTES_MARK = `${NOTES_LABEL}:`;

// An item's text whose writer set its notes apart ("Nothing for you to do. Working notes: …"):
// what stands before the mark, and the notes. The mark starts a sentence or a line. Null for a
// text without one.
export function splitNotes(text) {
  const s = String(text ?? '');
  for (let i = s.indexOf(NOTES_MARK); i !== -1; i = s.indexOf(NOTES_MARK, i + 1)) {
    const before = s.slice(0, i);
    const first = before.trimEnd();
    const starts = first === '' || (first !== before && (/[.!?:)"\u2019\u201d\u2026]$/.test(first) || before.slice(first.length).includes('\n')));
    const notes = s.slice(i + NOTES_MARK.length).trim();
    if (starts && notes !== '') return { first, notes };
  }
  return null;
}
// What a closed card shows of a text: the part before its notes, when there is one.
export const opening = text => splitNotes(text)?.first || String(text ?? '');
// Its mark, so that nobody takes that part for all of it; null where the text is shown from its start.
export const NOTES_MORE = '+ notes';
export const moreMark = (t, text) => (!asks(t) && splitNotes(text)?.first ? NOTES_MORE : null);

// What of an open item's text folds: its notes, or all of a long one that has an explanation
// which still fits it. `first` stays in sight; `notes` null for nothing folded. Nothing folds on
// an open item that asks him something: he answers from its text.
export const asks = t => t?.lane !== 'done' && String(t?.ask?.what ?? '').trim() !== '';
export function foldText(text, fits, asking = false) {
  if (asking) return { first: text, notes: null, whole: false };
  const split = splitNotes(text);
  if (split) return { ...split, whole: false };
  if (fits && Array.from(text).length > LONG_TEXT) return { first: '', notes: text, whole: true };
  return { first: text, notes: null, whole: false };
}

// ---- what the server says ----

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const MESSAGE_ID = /^m_[a-z0-9]{6,24}$/;
const message = r => isObject(r) && typeof r.id === 'string' && MESSAGE_ID.test(r.id) && Number.isSafeInteger(r.seq) && r.seq > 0 && Number.isFinite(r.at);
const CHANGED = ['words', 'finished', 'reopened'];
const made = t => (typeof t?.createdAt === 'string' ? t.createdAt : null);

// GET /api/refs/item/<id>/plain's answer about this very item, checked field by field, or null
// for anything else. One about an item made at another time under the same id is not about it.
export function cleanPlain(raw, t) {
  if (!isObject(raw) || raw.item !== t?.id || !['ok', 'gone', 'unread'].includes(raw.state)) return null;
  if (raw.state === 'unread') return null;
  const mine = raw.state === 'ok' && raw.made === made(t);
  const e = mine && message(raw.explained) && typeof raw.explained.text === 'string' && raw.explained.text.trim() !== '' ? raw.explained : null;
  const a = mine && isObject(raw.asked) && Number.isFinite(raw.asked.at) ? raw.asked : null;
  return {
    explained: e && { id: e.id, seq: e.seq, at: e.at, text: e.text, rest: e.cut === true || e.more === true, editedAt: Number.isFinite(e.editedAt) ? e.editedAt : null, changed: CHANGED.includes(e.changed) ? e.changed : null },
    asked: a && { at: a.at, queued: a.queued === true, again: a.again === true, reply: message(a.reply) ? { id: a.reply.id, seq: a.reply.seq, at: a.reply.at } : null },
    online: raw.online !== false, held: raw.held === true
  };
}

// ---- the words ----

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "Tue, Dec 22, 9:16 PM", with the year when it is another one.
export function dateOf(at, now) {
  const d = new Date(at);
  return `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}${d.getFullYear() === new Date(now).getFullYear() ? '' : `, ${d.getFullYear()}`}, ${clock(at)}`;
}
// "9:14 PM" today, with its day on any other.
export const timeOf = (at, now) => (new Date(at).toDateString() === new Date(now).toDateString() ? clock(at) : dateOf(at, now));

export const REDO = 'Not right? Ask again';
const STALE = {
  words: 'This item changed after you asked, so this may be out of date.',
  finished: 'This item was finished after you asked, so this may be out of date.',
  reopened: 'This item was opened again after you asked, so this may be out of date.'
};

// What the server's answer was about: the copy this page had when it asked. One the page has now
// that differs is a change the answer knows nothing of, also when no read has worked since.
const copyOf = t => ({ text: itemText(t), done: t.lane === 'done' });
function movedSince(read, t) {
  if (!read) return null;
  const c = copyOf(t);
  return read.done !== c.done ? (c.done ? 'finished' : 'reopened') : read.text !== c.text ? 'words' : null;
}

// A card's part, from what the desk knows: null where there is none (not paired, an older
// server, an id the server would not know). `button` is the one word on it, or null while a
// request waits; `redo` the small one under words that still fit; `words` his explanation, with `when`, `stale` and a link to it in Chat; `line`
// what became of the request.
export function plainView(entry, t, now) {
  if (!entry || !canRef('item', t?.id)) return null;
  const { explained: e, asked: a, online, held } = entry.said;
  const changed = e && (e.changed ?? movedSince(entry.read, t));
  let line = null, link = null;
  if (a) {
    const asked = `Asked ${e ? 'again ' : ''}${timeOf(a.at, now)}`;
    if (a.reply) {
      line = `${asked}. Jarvis replied ${timeOf(a.reply.at, now)}, but not with an explanation.`;
      link = { href: chatHash(a.reply), text: 'Read it in Chat' };
    } else if (a.again) line = `${asked}, and no answer for this item has come yet.`;
    else line = `${asked}. Jarvis's answer will show here.${a.queued && !online ? ' He is offline now, and gets it when he is back.' : held ? ' An approval card is waiting on you, and he may not answer before you do.' : ''}`;
  }
  return {
    words: e ? e.text : null,
    when: e ? `Jarvis, ${dateOf(e.at, now)}${e.editedAt !== null ? `, edited ${timeOf(e.editedAt, now)}` : ''}` : null,
    stale: changed ? STALE[changed] : null,
    chat: e ? { href: chatHash(e), text: e.rest ? 'Read the rest in Chat' : 'Open it in Chat' } : null,
    line, link,
    button: a ? (a.again ? 'Ask again' : null) : !e ? 'In plain words' : changed ? 'Ask again' : null,
    redo: e && !a && !changed ? REDO : null,
    busy: entry.busy, note: entry.note,
    fits: e !== null && changed === null
  };
}

export const TOO_LATE = 'That took too long to reach JarvisOS, so it was not sent. Tap again.';
// The server's refusals that are whole sentences stand as they are; anything else is worded here.
function refusal(err, online) {
  if (err?.body?.stale === true) return TOO_LATE;
  const said = typeof err?.body?.error === 'string' ? err.body.error : null;
  if (said !== null && (err.body.refGone === true || err.status === 429 || err.status === 503)) return said;
  return `Not sent: ${said ?? (Number.isInteger(err?.status) ? `HTTP ${err.status}` : online ? 'can\'t reach JarvisOS' : 'you\'re offline')}. Tap again.`;
}

// ---- the desk ----

// An item by its id and when it was made: another one under the same id is another key.
export const plainKey = t => (canRef('item', t?.id) ? JSON.stringify([t.id, made(t)]) : null);

// What the page knows of each item whose card was opened. `api` is { get(id, shown), send(body) };
// an error carries `status` and `body`. `hash` makes the sha256 of a text.
export function createPlainDesk({ api, hash, now = Date.now, online = () => true }) {
  const known = new Map();  // key -> { said, read, since, busy, note }
  const turns = new Map();  // key -> { asked, shown }: which read's answer is the newest one drawn
  const listeners = new Set();
  let era = 0;              // moves on at each clear()
  const turn = key => { if (!turns.has(key)) turns.set(key, { asked: 0, shown: 0 }); return turns.get(key); };
  const tell = () => { for (const fn of [...listeners]) fn(); };
  const put = (key, patch) => { known.set(key, { said: null, read: null, since: null, busy: false, note: null, ...known.get(key), ...patch }); tell(); };
  // `since`: from when this page has had an explanation that fits the item.
  // `read`: the copy the answer is about.
  function take(key, said, read) {
    const fits = said.explained !== null && said.explained.changed === null;
    const was = known.get(key);
    put(key, { said, read, since: fits ? was?.since ?? now() : null, note: said.asked?.again === false ? null : was?.note ?? null });
  }

  async function load(t) {
    const key = plainKey(t);
    if (key === null) return;
    const at = turn(key), mine = ++at.asked, begun = era;
    const read = copyOf(t);
    let body;
    try { body = await api.get(t.id, await hash(itemText(t))); } catch (err) {
      // Not paired, not the owner, or a server from before this: nothing is shown. Any other
      // failure leaves what was known.
      if (begun === era && [401, 403, 404].includes(err?.status) && mine > at.shown) { at.shown = mine; if (known.delete(key)) tell(); }
      return;
    }
    const said = cleanPlain(body, t);
    if (said === null || begun !== era || mine <= at.shown) return;
    at.shown = mine;
    take(key, said, read);
  }

  // The tap. One send at a time for an item; the server takes one request for it and refuses the
  // rest with how it stands, from whichever device they come.
  async function ask(t) {
    const key = plainKey(t);
    if (key === null || !known.get(key)?.said || known.get(key).busy) return;
    put(key, { busy: true, note: null });
    const at = turn(key), begun = era;
    const settle = (said, read, note = null) => { if (begun !== era) return; at.shown = ++at.asked; if (said) take(key, said, read); put(key, { busy: false, note }); };
    // A send whose answer was lost may have landed: the read after it says so, and drops the note.
    try {
      const again = known.get(key).said.explained?.id;
      const shown = await hash(itemText(t));
      if (begun !== era) return;
      const composedAt = now();
      await api.send({ clientId: newClientId(composedAt), text: '', composedAt, ref: { type: 'item', id: t.id, shown }, plain: again ? { again } : true });
      if (begun !== era) return;
      settle({ ...known.get(key).said, asked: { at: composedAt, queued: true, again: false, reply: null } }, known.get(key).read);
    } catch (err) {
      const said = isObject(err?.body?.plain) ? cleanPlain(err.body.plain, t) : null;
      settle(said, copyOf(t), said && (err.body.asked || err.body.explained) ? null : refusal(err, online()));
    }
    if (begun === era) await load(t);
  }

  // The device is no longer paired: nothing read before that is kept or drawn, and an answer still
  // on its way is not either.
  function clear() {
    era += 1;
    known.clear();
    turns.clear();
    tell();
  }

  return {
    load, ask, clear,
    get: key => (key === null ? null : known.get(key)?.said ? known.get(key) : null),
    subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); }
  };
}
