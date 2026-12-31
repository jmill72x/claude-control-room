// Which chat message is the list of builds that are ready to land. This file is there twice, letter for
// letter: server/lib/landing-list.mjs for the push and the rule of one screen, and
// web/src/lib/orbit/landing-list.js for the line under a list that is over. A server test holds the two
// equal. No imports, so each can stay a plain copy of the other.
//
// A PROGRAM WRITES THE LIST, and the lead posts it word for word: `cp-sheet --issue` in the jarvis repo
// (jarvis/cp_sheet.py: message, row_line, answer_words, spoken, COUNTS, MAX_ROWS, SHEET_ID, LIFETIME). It is
// known here by its whole form: the head with the list's id, the numbered rows, and the last line, which is
// worked out again from the rows' numbers (answerWords) and must be the same to the letter. Anything else, a
// list with one word more too, is an ordinary message. SO WHEN THAT TEXT CHANGES THERE, change it here and in
// server/test/helpers/landing-lists.mjs in the same round, or a list is a plain message again, and nothing fails.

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

// Whether `text` starts with a list's first line, whatever follows it.
export const hasListHead = text => typeof text === 'string' && text.startsWith('Ready to land, ') && HEAD.test(text.slice(0, 60).split('\n')[0]);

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
