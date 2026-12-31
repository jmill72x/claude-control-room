// The line under a list of builds in the Chat whose numbers may no longer count (docs/readme/when-landings-wait.md).
// A list has one exactly when its notification may leave the lock screen (server/lib/landing-push.mjs,
// landingsOver; a server test holds the two together): he wrote after it, a newer list came, twelve hours
// passed, or it was edited (one with nothing of a list left in it needs no line). Checked by web/test/orbit-landing-over.test.js.
//
// The words say no more than the page knows:
// - "You answered" only for a message that surely was an answer to that list (kindOf). Anything the jarvis
//   repo's cp_answer.py would refuse or ask about, as far as it shows here, is only "you wrote".
// - Any other message of his ends the notification, but the list may still take an answer in Jarvis's own
//   program, so the line says "may be".
// - A hold alone lands nothing, and the list still takes a C&P: its words don't sound finished.
// - A list that Jarvis called back there, or one from before a restart of his, with nothing written since,
//   can't be known here: it has no line.
import { hasListHead, landingsOf, LIST_LIFE_MS } from './landing-list.js';

export const LIST_LINES = Object.freeze({
  answered: 'You answered this list.',
  answeredNewer: 'You answered this list. A newer one is below.',
  held: 'So far you only held something back here.',
  newer: 'This list is over. A newer one is below.',
  late: 'This list is over. Ask Jarvis for a new one.',
  changed: 'This list is over. Ask Jarvis for a new one.',
  wrote: 'You wrote after this list, so it may be over.'
});

// Sooner than this after the list, he was answering something else (READ_AFTER in cp_answer.py).
export const READ_AFTER_MS = 20e3;

const SAID = '(?:c ?(?:&|and|n) ?p|hold(?= (?:row |rows |number |numbers )?[1-9]))';
const REST = '(?:all|both|but|except|and|not|hold|row|rows|number|numbers|[1-9])';
const ANSWER = new RegExp(`^(?:(?:ok|okay|yes|yep|yeah|great|please|go ahead|jarvis) )*${SAID}(?: ${REST})*(?: (?:please|now|thanks|thank you|jarvis))*$`);
const NAMES = / (?:all|both|[1-9])(?= |$)/;
// (Not "C+P": that program doesn't read it as a C&P.)
const CP = /(?:^| )c ?(?:&|and|n) ?p(?= |$)/;

// What a list takes: its rows' numbers, and whether its last line offers "C&P all" and a C&P alone.
export function takesOf(text) {
  const bare = text.includes('"C&P" lands it.');
  return { rows: [...text.matchAll(/^([1-9])\. /gm)].map(m => Number(m[1])), bare, all: bare || text.includes('"C&P all"') };
}

// Whether a message of his answers a list that takes these (takesOf), and nothing else: 'named' with a number,
// "all" or "both", 'bare' for a C&P alone, 'held' for a hold alone, else null. A number the list doesn't
// have, or a word its last line doesn't offer, is no answer to it.
export function answerIn(text, { rows, bare, all: every }) {
  if (typeof text !== 'string' || text.length > 120) return null;
  const words = text.toLowerCase().replace(/[\s.,!#]+/g, ' ').trim();
  if (!ANSWER.test(words)) return null;
  const all = words.split(' ');
  if (all.some(w => /^[1-9]$/.test(w) && !rows.includes(Number(w)))) return null;
  if ((all.includes('all') && !every) || (all.includes('both') && !(every && rows.length === 2))) return null;
  return !CP.test(words) ? 'held' : NAMES.test(words) ? 'named' : bare ? 'bare' : null;
}

// What a message can carry and still be typed in the Chat as itself. A mark of a new kind doesn't count until
// it is added here. Not among them: about (a Needs you card), finding (a failure's card), ref (Ask Jarvis, a
// button, a story question), composedAt (it came late).
const MARKS = new Set(['tappedAt']);

// 'answered', 'held' or 'wrote', for one message of his after the list `open`.
function kindOf(m, open) {
  if (m.state === 'undelivered' || (m.attachments ?? []).length > 0) return 'wrote';
  // Not with him yet, or Jarvis wrote something before he had it (`readAfter`, server lib/chat-store.mjs): it may
  // have come late or in the middle of a step, where he has to ask again.
  if (m.state === 'queued' || Number.isInteger(m.readAfter)) return 'wrote';
  if ((m.replyTo ?? null) !== null && m.replyTo !== open.id) return 'wrote';
  if (Object.entries(m.meta ?? {}).some(([k, v]) => v !== null && !MARKS.has(k))) return 'wrote';
  const at = m.meta?.tappedAt ?? m.at;
  if (at - open.at < READ_AFTER_MS || (open.editedAt !== null && at >= open.editedAt)) return 'wrote';
  const said = answerIn(m.text, open.takes);
  if (said === 'held') return 'held';
  // A C&P alone may be for something Jarvis wrote after the list, unless it is a reply to the list.
  return said === 'named' || (said === 'bare' && (open.alone || m.replyTo === open.id)) ? 'answered' : 'wrote';
}

// The line for each list that has one: a Map from the message's id. `list` is the thread as the page holds
// it: every message from some point on, oldest first. One of his still on its way counts once it is there.
export function listLines(list, now) {
  const why = new Map();
  let open = null; // the newest list so far: { id, at, editedAt, takes, why, alone }
  const close = newer => {
    if (open === null) return;
    const { why: is, editedAt, at } = open;
    const last = is === 'answered' ? (newer ? 'answeredNewer' : is) : newer ? 'newer' : editedAt !== null ? 'changed' : now - at >= LIST_LIFE_MS ? 'late' : is;
    if (last !== null) why.set(open.id, last);
  };
  for (const m of list) {
    if (m?.kind !== 'chat' || !Number.isInteger(m.seq)) continue;
    if (m.from === 'jeff') {
      if (open === null || m.meta?.shortcut || open.why === 'answered') continue;
      const is = kindOf(m, open);
      if (is !== 'wrote' || open.why === null) open.why = is;
    } else if (m.from === 'jarvis') {
      if (!hasListHead(m.text) || landingsOf(m.text) === 0) {
        if (open !== null) open.alone = false;
        if (m.editedAt && hasListHead(m.text)) why.set(m.id, 'changed');
        continue;
      }
      close(true);
      open = { id: m.id, at: m.at, editedAt: m.editedAt ?? null, takes: takesOf(m.text), why: null, alone: true };
    }
  }
  close(false);
  return new Map([...why].map(([id, w]) => [id, LIST_LINES[w]]));
}
