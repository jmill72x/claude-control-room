// In plain words (board 76738d41, NEXT §176): one tap on a board item asks the lead for a short
// explanation of it, and his reply is shown on the item, on every paired device.
//
// What holds:
// - The request is a chat message about the item (lib/refs.mjs), with the server's own fixed text
//   and line (lib/ref-note.mjs, plainNote). Nothing of the item is in it, and it approves nothing.
// - Nothing is stored but that message: the hash of the item's words then, and when the item was
//   made (`meta.plain`). What an item shows is worked out from the chat at each read.
// - A reply is an item's explanation when it is the lead's own chat message (never a routine's),
//   it names the request (`replyTo`), and it starts with PLAIN_MARK (a heading or a greeting may
//   stand before it, HELLO). Of it only the first
//   paragraph is taken, as it reads now, so an edit counts and what follows a blank line does not.
//   Of several the newest counts. A reply that names the request without the mark is said to be
//   there, with where to read it, and none of its words; one that names nothing is not known here.
// - An explanation belongs to one item: the id and the time that item was made both match, so one
//   that comes back under an old id has none, and a deleted one shows nothing. The board stamps
//   that time and keeps it (todos.mjs), whatever a writer sends.
// - It can go stale: `changed` says that the item reads otherwise than when he asked, or was
//   finished or opened again since.
// - A bare "On it, sir." to a request is no answer: the wait goes on.
// - Each request costs the lead a turn. One for an item waits at a time, for WAIT_MS, and longer
//   while his channel has not taken it; after that he may ask again. At most WAITING_MAX wait at
//   once. An item whose explanation still fits it takes one only from a tap that names those very
//   words (`again`, the message he had in sight): Not right? Ask again. They stay until new ones come,
//   and the lead is told which reply it was (`not`).
// The log says a refusal's kind and the device, never an id or a word.
import { PLAIN_MARK, plainOf } from './ref-note.mjs';
import { isMessageId } from './finding-note.mjs';
import { isRoutineMessage } from './routine-chat.mjs';

export const WAIT_MS = 30 * 60e3;
export const WAITING_MAX = 3;
export const EXPLAIN_MAX = 700;
export const ASKED_ALREADY = 'You asked already, and Jarvis hasn\'t answered yet.';
export const EXPLAINED_ALREADY = 'Jarvis explained this already, and the item hasn\'t changed since.';
export const TOO_MANY = `${WAITING_MAX} items wait for Jarvis's words already. Ask again when one has come.`;

// The explanation in a reply, or null for one that does not start with the mark. The mark may be a
// heading (then on a line of its own it needs no colon), in bold or italics, alone or with all that
// follows (the end of that goes too), and after one of these few greetings, which are no part of it.
// `cut`: only its start is here; `more`: other paragraphs follow it.
const HELLO = /^\s*(?:(?:ok(?:ay)?|on it|got it|sure|certainly|of course|hello|hi|good (?:morning|afternoon|evening)|here (?:it is|you (?:are|go))|sir)\b[.,!:]*\s+){0,4}/i;
const NAME = PLAIN_MARK.slice(0, -1);
const MARK = new RegExp(`^(#{1,6}[ \\t]+)?(\\*\\*|__|\\*|_)?${NAME}(?::(\\2)|(\\2):|:|(\\2)[ \\t]*(?=\\n))`, 'i');
// Where a bold or italic text that began before the mark ends.
const ENDS = { '**': /\*\*/, __: /__/, '*': /(?<![\s*])\*(?!\*)/, _: /(?<![\s_])_(?![\p{L}\p{N}_])/u };
// "On it, sir." and the like: only words on the way, no answer, so the wait goes on.
const ON_THE_WAY = /^(?:ok(?:ay)?|sure|certainly|on it|got it|will do|looking(?: into it)?|checking|working on it|one (?:moment|sec(?:ond)?)|i['\u2019]?m|i am|right away|now|sir)(?: |$)/;
const BARE_MAX = 120;
function isBare(text) {
  if (text.length > BARE_MAX || text.trim() === '') return false;
  let left = text.toLowerCase().replace(/[^\p{L}\p{N}'\u2019]+/gu, ' ').trim();
  for (let m; (m = ON_THE_WAY.exec(left)) !== null;) left = left.slice(m[0].length);
  return left === '';
}
export function explanationOf(text) {
  if (typeof text !== 'string') return null;
  const from = HELLO.exec(text)[0].length;
  const m = MARK.exec(text.slice(from));
  if (!m) return null;
  const [mark, heading, opened, after, before, alone] = m;
  if (alone !== undefined && !heading) return null; // no colon, and no heading: only the words
  const closed = opened === undefined || Boolean(after || before || alone);
  const lines = text.slice(from + mark.length).trim().split('\n');
  const end = lines.findIndex(l => l.trim() === '');
  const para = (end === -1 ? lines : lines.slice(0, end)).join('\n');
  const said = (closed ? para : para.replace(ENDS[opened], '')).trim();
  if (said === '') return null;
  const all = Array.from(said);
  return { text: all.length > EXPLAIN_MAX ? `${all.slice(0, EXPLAIN_MAX - 1).join('').trimEnd()}…` : said, cut: all.length > EXPLAIN_MAX, more: end !== -1 };
}

// `store` is the chat store; `copy(id, shown)` an item as it is now (lib/refs.mjs): { place, shown,
// made }, null when it is gone, or 'unread'; `online` whether the lead's channel is connected.
export function createPlainWords({ store, copy, online = () => true, now = () => Date.now() }) {
  const asks = new Map();    // item id -> his requests for it, the oldest first
  const replies = new Map(); // a request's id -> the lead's replies to it, the oldest first
  const taking = new Set();  // item ids with a request between its check and its write
  const note = m => {
    if (m?.from === 'jarvis') {
      if (m.kind !== 'chat' || !isMessageId(m.replyTo) || isRoutineMessage(m) || plainOf(store.get(m.replyTo)) === null) return;
      replies.set(m.replyTo, [...(replies.get(m.replyTo) ?? []), m]);
      return;
    }
    const p = plainOf(m);
    if (p !== null) asks.set(p.item, [...(asks.get(p.item) ?? []), m]);
  };
  for (const m of store.newest(store.size)) note(m);
  store.subscribe(e => { if (e?.type === 'message') note(e.message); });

  // The newest reply to a request that is an explanation, or null.
  function explained(m) {
    for (const r of [...(replies.get(m.id) ?? [])].reverse()) {
      const said = explanationOf(r.text);
      if (said) return { r, said };
    }
    return null;
  }
  const answers = m => (replies.get(m.id) ?? []).filter(r => !isBare(String(r.text ?? '')));
  const waits = m => answers(m).length === 0 && (m.state === 'queued' || now() - m.at < WAIT_MS);
  const waiting = () => [...asks.values()].filter(list => waits(list.at(-1))).length;

  const changedSince = (p, c) => (p.place === 'open' && c.place !== 'open' ? 'finished'
    : p.place !== 'open' && c.place === 'open' ? 'reopened' : p.shown !== c.shown ? 'words' : null);

  // How an item stands, `c` being its copy: `explained`, the lead's words from the newest request
  // that has any, and `asked`, the newest request while it has none.
  function stand(id, c) {
    const mine = (asks.get(id) ?? []).filter(m => plainOf(m).made === c.made);
    const last = mine.at(-1) ?? null;
    let words = null;
    for (const m of [...mine].reverse()) {
      const got = explained(m);
      if (!got) continue;
      words = { id: got.r.id, seq: got.r.seq, at: got.r.at, editedAt: got.r.editedAt ?? null, ...got.said, askedAt: m.at, changed: changedSince(plainOf(m), c) };
      break;
    }
    const other = last && answers(last).at(-1);
    const asked = last === null || explained(last) ? null
      : { at: last.at, queued: last.state === 'queued', again: !waits(last), reply: other ? { id: other.id, seq: other.seq, at: other.at } : null };
    return { made: c.made, explained: words, asked };
  }
  // Whether the lead can answer now: his channel is there, and no approval card holds him.
  const lead = () => ({ online: online() === true, held: store.openPermissions().length > 0 });

  // One item, for a paired device's page (lib/refs-routes.mjs). The board is read only for an item
  // he asked about once.
  async function view(id, shown = null) {
    const none = { item: id, state: 'ok', made: null, explained: null, asked: null, ...lead() };
    if (!asks.has(id)) return none;
    const c = await copy(id, shown);
    if (c === 'unread') return { ...none, state: 'unread' };
    return c === null ? { ...none, state: 'gone' } : { ...none, ...stand(id, c) };
  }

  // A request for an item the server has just looked up: { ok, plain, release }, or the refusal.
  // `again` is the explanation he asks to have anew, or null. `plain` goes in the message's meta;
  // `release()` is called once it is stored, or was not.
  function take(id, c, again = null) {
    const as = stand(id, c);
    const refuse = (status, error, why, more = {}) => ({ ok: false, status, why, body: { error, ...more, plain: { item: id, state: 'ok', ...as, ...lead() } } });
    if (taking.has(id) || (as.asked !== null && !as.asked.again)) return refuse(409, ASKED_ALREADY, 'asked already', { asked: true });
    const fits = as.asked === null && as.explained !== null && as.explained.changed === null;
    if (fits && as.explained.id !== again) return refuse(409, EXPLAINED_ALREADY, 'explained already', { explained: true });
    if (waiting() + taking.size >= WAITING_MAX) return refuse(429, TOO_MANY, 'too many wait');
    taking.add(id);
    return { ok: true, plain: { shown: c.shown, made: c.made, ...(fits ? { not: again } : {}) }, release: () => { taking.delete(id); } };
  }

  return { view, take };
}
