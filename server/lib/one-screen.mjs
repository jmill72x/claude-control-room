// A message of the lead's fits about one phone screen (2026-12-30). Asked twice to write shorter, he
// wrote longer, so the server holds the line where it takes his replies and edits (lib/chat-socket.mjs):
// one over its number is refused in fixed words and nothing of it is stored. The channel hands the words
// to him as the tool's answer, and he sends it again: what the owner must read or answer in the message,
// the rest as a file with it.
//
//   UNASKED_MAX   the owner wrote nothing in the ASKED_MS before it, and it asks him nothing
//   ASKED_MAX     any other; choices that get buttons (lib/choice-rule.mjs) ask, and a reply that names one
//                 of his chat messages (`replyTo`) answers it, however long ago he wrote it. The list of
//                 builds that are ready to land (lib/landing-push.mjs) asks too, with no buttons: a program
//                 writes it, up to 850 characters, and it counts only word for word
//
// Not counted: a block of code with both its fences, since a command must arrive whole, and a file that
// goes with the message. A sign-off sheet, known by its answer line, passes at any length: a program
// writes it, and he can't shorten it.
//
// What must arrive does. These go as they are:
// - a reply the channel kept while this server was down. He was told "queued" then, and the channel drops
//   one that is refused, so nobody would hear of it. Such a reply is still in the channel's own file as it
//   is sent, by its id (`kept`);
// - any at all while the switch is off, and when anything here fails.
//
// It also counts, for each local day, his messages, their characters and the refusals: numbers only, in
// server/data/one-screen.json. A count that can't be kept never holds a message up.
import { isOwnerChat } from './chat-store.mjs';
import { choicesOf } from './choice-rule.mjs';
import { landingsOf } from './landing-push.mjs';
import { readOwnFile } from './own-file.mjs';
import { localDay } from './put-off.mjs';

export const UNASKED_MAX = 600;
export const ASKED_MAX = 1200;
export const ASKED_MS = 10 * 60e3;
// The off switch: false, or the file beside the sockets, read at every message (server.mjs).
export const ONE_SCREEN_ON = true;
export const ONE_SCREEN_KILL_FILE = 'one-screen-off';
// The channel's file of kept replies (its SPOOL_MAX_BYTES is 2 MB), and the most that is read of it.
export const SPOOL_FILE = 'jos-spool.jsonl';
export const SPOOL_READ_MAX = 3 * 1024 * 1024;
export const DAYS_KEPT = 60;
export const ONE_SCREEN_FILE_MAX_BYTES = 64 * 1024;

// The channel cuts an error at 120 characters: these stay under it with five digits and four.
export const replyWords = (n, max) => `not sent: ${n} characters, the most is ${max}. Keep what he must read or answer, send the rest as a file with it.`;
export const editWords = (n, max) => `not changed: ${n} characters, the most is ${max}. Send the rest in a new message, as a file with it.`;

// The fences as lib/choice-rule.mjs reads them.
const FENCE = /^ {0,3}(?:(?:[-*+]|[0-9]{1,9}[.)]) {1,4})?(`{3,}|~{3,})(.*)$/;
const FENCE_END = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const SHEET = /^[*_ ]*Answer \(the whole message\):/m;

// The characters that count. A block whose end is missing counts, or one fence on top would hide it all.
export function sizeOf(text) {
  const out = [];
  let fence = null, block = [];
  for (const line of text.split(/\r\n|[\r\n]/)) {
    if (fence !== null) {
      block.push(line);
      const end = FENCE_END.exec(line);
      if (end !== null && end[1][0] === fence[0] && end[1].length >= fence.length) { fence = null; block = []; }
      continue;
    }
    const open = FENCE.exec(line);
    if (open !== null && !(open[1][0] === '`' && open[2].includes('`'))) { fence = open[1]; block = [line]; } else out.push(line);
  }
  return Array.from([...out, ...block].join('\n').trim()).length;
}

// Whether the channel's file at `path` holds a reply of this id. One that can't be read throws, and the
// message goes.
export const createKept = path => async clientId => {
  const file = await readOwnFile(path, { max: SPOOL_READ_MAX });
  if (file === 'missing') return false;
  if (typeof file === 'string') throw new Error(`the channel's file is ${file}`);
  return file.raw.includes(`"clientId":${JSON.stringify(clientId)}`);
};

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const NUMBERS = ['messages', 'characters', 'refused'];
const isDay = ([day, d]) => /^\d{4}-\d{2}-\d{2}$/.test(day) && isObject(d) && NUMBERS.every(k => Number.isSafeInteger(d[k]) && d[k] >= 0);
const validDays = raw => isObject(raw) && raw.v === 1 && isObject(raw.days) && Object.entries(raw.days).every(isDay);

// `chat` is the chat store, `off()` the kill file's switch, `kept(clientId)` createKept's, `file`
// createReminderFile's (lib/reminders.mjs) for the count, or null for none.
export function createOneScreen({ chat, off = () => false, kept = async () => false, file = null, on = ONE_SCREEN_ON, now = () => Date.now(), log = console.log }) {
  let days = {};
  let saving = Promise.resolve(), said = false;
  const errorOf = err => err?.code ?? err?.name ?? 'error';

  function add(put) {
    const day = localDay(now());
    days[day] ??= Object.fromEntries(NUMBERS.map(k => [k, 0]));
    put(days[day]);
    days = Object.fromEntries(Object.entries(days).sort(([a], [b]) => (a < b ? -1 : 1)).slice(-DAYS_KEPT));
    if (file === null) return;
    saving = saving.then(() => file.write({ v: 1, days })).then(() => { said = false; }, err => {
      if (!said) log(`one screen: the count could not be written (${errorOf(err)}); it is kept in memory until it can be`);
      said = true;
    });
  }

  // The number over which `text` is refused, or null when it may go. `asked()`: whether the owner wrote lately
  // or it answers one of his.
  function over(text, asked) {
    if (!on || off() || typeof text !== 'string') return null;
    const size = sizeOf(text);
    if (size <= UNASKED_MAX || SHEET.test(text)) return null;
    const max = asked() || choicesOf(text).length > 0 || landingsOf(text) > 0 ? ASKED_MAX : UNASKED_MAX;
    return size > max ? { size, max } : null;
  }
  const lately = () => chat.ownerSince(now() - ASKED_MS).length > 0;
  // The words of a refusal, or null.
  async function look(words, judge) {
    try {
      const long = await judge();
      if (long === null) return null;
      log(`one screen: a message of the lead's was refused (${long.size} characters, the most is ${long.max})`);
      add(d => { d.refused += 1; });
      return words(long.size, long.max);
    } catch (err) {
      log(`one screen: a message could not be measured (${errorOf(err)}); it goes as it is`);
      return null;
    }
  }

  return {
    async load() {
      await file.sweep();
      const raw = await file.read();
      if (validDays(raw)) { days = raw.days; return; }
      if (raw.v === undefined && !await file.there()) return;
      log('one screen: the count\'s file could not be read as written; it is set aside and the count starts again');
      try { await file.setAside(); } catch { /* the next write replaces it */ }
    },
    reply: ({ text, clientId, replyTo }) => look(replyWords, async () => {
      const long = over(text, () => lately() || isOwnerChat(chat.get(replyTo)));
      return long === null || await kept(clientId) ? null : long;
    }),
    // An edit has the room its message had when it was sent, and one that makes it no longer always goes.
    edit: ({ id, text }) => look(editWords, async () => {
      const m = chat.get(id);
      if (!m) return null;
      const long = over(text, () => lately() || isOwnerChat(chat.get(m.replyTo)) || chat.ownerSince(m.at - ASKED_MS).some(x => x.seq < m.seq));
      return long === null || long.size <= sizeOf(m.text) ? null : long;
    }),
    sent(text) { try { add(d => { d.messages += 1; d.characters += text.length; }); } catch (err) { log(`one screen: a message was not counted (${errorOf(err)})`); } },
    view: () => structuredClone(days),
    settled: () => saving
  };
}
