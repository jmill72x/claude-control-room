// What a push says when the lead's message is the list of builds that are ready to land (single-pane build 114;
// docs/readme/when-landings-wait.md): "3 builds are ready to land", "One answer lands them", in place of
// "New message". Fixed words and the number of rows, and nothing of the message.
//
// A PROGRAM WRITES THE LIST, and the lead posts it word for word: `cp-sheet --issue` in the jarvis repo
// (jarvis/cp_sheet.py: message, row_line, answer_words, spoken, COUNTS, MAX_ROWS, SHEET_ID, LIFETIME). It is
// known here by its whole form: the head with the list's id, the numbered rows, and the last line, which is
// worked out again from the rows' numbers (answerWords) and must be the same to the letter. Anything else, a
// list with one word more too, is an ordinary message. SO WHEN THAT TEXT CHANGES THERE, change it here and in
// test/helpers/landing-lists.mjs in the same round, or the push says "New message" again, and nothing fails.
//
// The tag names the message by a hash, so an open page can close the notification once the list is over
// (landingsOver; lib/card-notices.mjs).
//
// THE WAY BACK: LANDINGS_ON = false, and restart the server.
import { createHash } from 'node:crypto';

export const LANDINGS_ON = true;
// The longest list there is (SCREEN_MAX there is 850), with room; also the most lib/one-screen.mjs lets through.
export const LIST_MAX = 1200;
export const LIST_ROWS = 9;
// How long a list takes an answer (LIFETIME there).
export const LIST_LIFE_MS = 12 * 3600e3;

const HEAD = /^Ready to land, (?:[1-9]|1[0-2]):[0-5]\d [AP]M \(S\d{4}[a-z]\)$/;
const ROW = /^([1-9])\. [ -~]+: [ -~]*[.!?]$/;
const COUNTS = { 1: 'it', 2: 'both', 3: 'all three', 4: 'all four', 5: 'all five', 6: 'all six', 7: 'all seven', 8: 'all eight', 9: 'all nine' };
const spoken = ns => (ns.length > 1 ? `${ns.slice(0, -1).join(', ')} and ${ns.at(-1)}` : String(ns[0]));

// answer_words there: `rows` are the numbers on the list, `deploys` those that put a site live, `taken`
// those that "all" takes.
export function answerWords(rows, deploys, taken) {
  const last = rows.at(-1);
  const numbers = rows.filter(n => !deploys.includes(n)), others = numbers.filter(n => !taken.includes(n));
  const howMany = deploys.length > 0 ? spoken(numbers) : COUNTS[rows.length];
  const said = [];
  if (rows.length === 1 && taken.length > 0) said.push('"C&P" lands it.');
  else if (numbers.length > 0 && others.length === 0) {
    said.push(`"C&P all" lands ${howMany}.`);
    if (deploys.length === 0) said.push(`"C&P ${numbers[0]}" lands one, "C&P all but ${last}" leaves one out.`);
  } else if (numbers.length > 0) {
    said.push(`"C&P ${numbers.join(' ')}" lands ${howMany}.`);
    if (taken.length > 0) said.push(`"C&P all" lands only ${spoken(taken)}: ${spoken(others)} need${others.length === 1 ? 's' : ''} the number.`);
  }
  for (const n of deploys) said.push(`${n} deploys the live site, so it needs its own number: "C&P ${n}".`);
  return [...said, `"hold ${last}" keeps ${rows.length === 1 ? 'it' : 'one'} back.`].join(' ');
}

const digits = s => (s.match(/[1-9]/g) ?? []).map(Number);

// How many builds the list names, or 0 when `text` is no such list.
export function landingsOf(text) {
  if (typeof text !== 'string' || text.length > LIST_MAX) return 0;
  const parts = text.trim().split('\n\n');
  if (parts.length !== 3 || !HEAD.test(parts[0])) return 0;
  const rows = parts[1].split('\n').map(line => Number(ROW.exec(line)?.[1] ?? 0));
  if (rows.length > LIST_ROWS || rows.some((n, i) => n <= (rows[i - 1] ?? 0))) return 0;
  // Which rows deploy and which ones "all" takes, as the line itself has it. Read wrong, it can't come out the same.
  const line = parts[2];
  const deploys = [...line.matchAll(/([1-9]) deploys the live site/g)].map(m => Number(m[1]));
  const only = /"C&P all" lands only ([^:]*):/.exec(line);
  const taken = only ? digits(only[1]) : /"C&P(?: all)?" lands /.test(line) ? rows.filter(n => !deploys.includes(n)) : [];
  return answerWords(rows, deploys, taken) === line ? rows.length : 0;
}

export const landingTitle = n => (n === 1 ? '1 build is ready to land' : `${n} builds are ready to land`);
export const landingWords = n => (n === 1 ? 'One answer lands it' : 'One answer lands them');

const hashOf = id => createHash('sha256').update(`landings:${id}`).digest('hex').slice(0, 16);
export const landingTag = id => `jos-landings-${hashOf(id)}`;

// What a chat push is told instead of a line: { landings, seq, id }, the number and which message it is.
// Nothing else passes it (chat-push.mjs, payloadFor).
export const isLandingPush = b => b !== null && typeof b === 'object' && Number.isInteger(b.landings) && b.landings >= 1 && b.landings <= LIST_ROWS
  && Number.isSafeInteger(b.seq) && b.seq > 0 && typeof b.id === 'string' && /^m_[a-z0-9]{6,24}$/.test(b.id);
export function landingPush(m, { on = LANDINGS_ON } = {}) {
  const landings = on ? landingsOf(m.text) : 0;
  return landings > 0 ? { landings, seq: m.seq, id: m.id } : null;
}
// Where a tap goes: the Chat at that message (web/src/lib/orbit/page.js, parseRoute).
export const landingAt = b => `#chat/${b.seq}/${b.id}`;

// Which of `asked` (the tags' hashes) are of lists that are over, as a Set: the owner wrote in the Chat after it
// (a Shortcut's message isn't his answer), a newer list came, its time ran out, or it was edited into something
// else. A list that Jarvis called back in his own program alone can't be known here. Any fault: none.
export function landingsOver(store, asked, at) {
  const over = new Set();
  try {
    const wanted = new Set(asked);
    if (wanted.size === 0) return over;
    let later = false; // whether an answer or a newer list came after the message in hand
    const all = store.newest(store.size);
    for (let i = all.length - 1; i >= 0; i--) {
      const m = all[i];
      if (m.kind !== 'chat') continue;
      if (m.from === 'jeff') { later ||= !m.meta?.shortcut; continue; }
      if (m.from !== 'jarvis') continue;
      const list = landingsOf(m.text) > 0;
      const hash = hashOf(m.id);
      if (wanted.has(hash) && (later || !list || at - m.at >= LIST_LIFE_MS)) over.add(hash);
      later ||= list;
    }
  } catch { return new Set(); }
  return over;
}
