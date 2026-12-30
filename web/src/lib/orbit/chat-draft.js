// The message being written: its words, its files, the message it replies to and what it is
// about (ask-about.js). Kept in the page's memory and not in the Chat tab, so going to the
// board and back, or tapping Ask Jarvis there, leaves it as it was. Written to the
// device only while it carries a paste as a file (paste-keep.js), and let go when the device is no longer paired (useChat.js). A voice note is kept
// the same way, by itself (voice-desk.js). Checked by web/test/orbit-ask-about.test.js.
// `was` is only for a message that came back from its bubble without its thing (backInBox): what
// that was and when he wrote it, { title, at }, said over the box until it is sent or cleared, or
// is about something again.
// `written`: when the oldest words in it were his, if that was before this box: those of a bubble that
// came back, or of a voice note that failed. It goes with Send, so an old "yes" is not a new one, and
// stays until the box is empty.
import { writtenLongAgo, writtenOf } from './chat.js';

export const EMPTY_DRAFT = Object.freeze({ text: '', files: Object.freeze([]), replyTo: null, ref: null, was: null, written: null });
// The earlier of two such times; null when neither is one.
export const earlier = (a, b) => [a, b].filter(Number.isSafeInteger).sort((x, y) => x - y)[0] ?? null;
// Over the box while Send would mark its words late, also new ones typed over the old: from when, and what
// ends it. null for a message that is new. `box`: the time the box keeps (`written`), `files` whether it has
// some, `note`: the time of the voice note by it.
export function countsAs({ box, files = false, note }, now) {
  const when = writtenLongAgo(earlier(box, note), now);
  if (when === null) return null;
  const clear = writtenLongAgo(box, now) && `clear the box${files ? ' and its files' : ''}`;
  const ends = [clear, writtenLongAgo(note, now) && 'remove the voice note'].filter(Boolean).join(' and ');
  return `Counts as written ${when}. ${ends[0].toUpperCase()}${ends.slice(1)} to start anew.`;
}

export function createDraft() {
  let state = EMPTY_DRAFT;
  const listeners = new Set();
  const put = patch => {
    const next = { ...state, ...patch };
    if (next.was && (next.ref !== null || !hasDraft(next))) next.was = null;
    if (next.written !== null && !hasDraft(next)) next.written = null;
    if (Object.keys(next).every(k => Object.is(next[k], state[k]))) return;
    state = next;
    for (const fn of [...listeners]) fn();
  };
  // Each takes a value, or a function of the one there now, as React's own setters do.
  const setter = key => v => put({ [key]: typeof v === 'function' ? v(state[key]) : v });
  return {
    get: () => state,
    subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
    setText: setter('text'), setFiles: setter('files'), setReplyTo: setter('replyTo'), setRef: setter('ref'),
    set: put, clear: () => put(EMPTY_DRAFT)
  };
}
// Whether anything in it would be lost with the page. What it is about alone is one tap away.
export const hasDraft = d => d.text !== '' || d.files.length > 0;
// "Open Chat" on a card that waits for his own word (YourWord.jsx): a reference left there with
// nothing written yet would make that word a question, and a reply left there would tie it to
// another message, so both go. With something written both stay, in sight over the box: without
// them his words about that thing would read as the word he is asked for here.
// So they do while a file is still being made ready for it, or a voice note (`adding`).
export const forWord = (d, adding = false) => (hasDraft(d) || adding ? d : { ...d, ref: null, replyTo: null });
// A message whose thing is gone, back in the box without it, to be read and sent again by his own
// Send: never sent bare from the bubble, where "yes, go ahead" would answer whatever the lead
// asked last. Its words, its files (a voice note's recording is one of them) and its reply. Null
// when the box holds anything already: nothing of either is lost or mixed.
export const backInBox = (d, m) => (hasDraft(d) || d.ref !== null || d.replyTo !== null ? null : { text: m.text ?? '', files: m.files ?? [], replyTo: m.replyTo ?? null, ref: null, was: m.ref ? { title: m.ref.title ?? null, at: writtenOf(m) ?? null } : null, written: earlier(writtenOf(m), null) });
export const BACK_LABEL = 'Back to the box without it';
export const BOX_FULL = 'The message box is not empty. Send or clear what is there first, then this one can go back to it.';
// The same with an empty box and a voice note by it (`noting`, out-box.js).
export const BOX_NOTE = 'A voice note is by the message box. Finish or remove it first, then this one can go back to the box.';
export const boxFull = (d, noting) => (noting && !hasDraft(d) && d.ref === null && d.replyTo === null ? BOX_NOTE : BOX_FULL);
