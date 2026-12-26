// What a voice note for the message was begun with: `note.about` { ref, replyTo, quote }, the thing it is
// about and the message it replies to, as they stood over the box at his tap on the microphone. A note
// that failed can stay past another message, so it keeps them: its words, or its recording, go with them
// or wait. A bare "yes, do that" would answer whatever Jarvis asked last.
// `gone`: the message it replied to, once that is not in the thread any more; `was` is then what the box
// says of it (chat-draft.js). Checked by web/test/orbit-note-about.test.js.
import { refKey } from './ask-about.js';
import { MAX_FILES } from './chat.js';
import { hasDraft } from './chat-draft.js';
import { noteAgain } from './voice.js';

// The thing as he saw it: with other words by now (`shown`) it is another, or an old "yes" would answer
// the new ones, and Jarvis would not be told that it changed.
const keyOf = ref => (ref ? JSON.stringify([refKey(ref), ref.shown ?? null]) : null);
const reworded = ({ ref }, box) => Boolean(ref && box.ref) && refKey(ref) === refKey(box.ref) && keyOf(ref) !== keyOf(box.ref);
// Whether the same stands over the box. The question of the day is another box, so a message's bare note
// is not in its way (sameBox, story-row.js, tells those two apart).
export const overSame = (about, box) => (about.replyTo ?? null) === (box.replyTo ?? null)
  && (keyOf(about.ref) === keyOf(box.ref) || (!about.ref && box.ref?.type === 'story'));

// A note that failed, or was tried again, while something else stands over the box: it is no part of what
// Send sends. With its words in the box it is his message, and what stands over that is in his hands.
export const noteApart = (note, box) => Boolean(note?.about) && (noteAgain(note) || note.again === true)
  && !(note.phase === 'ready' && note.text && note.merged) && !overSame(note.about, box);

// The message it replied to is not in the thread any more: what is left of `about`.
export const withoutReply = (about, at) => ({ ...about, replyTo: null, gone: about.replyTo, was: about.ref ? null : { title: about.quote, at } });

const name = s => `\u2068${String(s ?? '').trim().replace(/[.\s]+$/, '') || 'something'}\u2069`; // as <bdi> does
function whatFor({ ref, replyTo, gone, quote }) {
  const reply = replyTo || gone ? `as a reply to: ${name(quote)}` : null;
  const words = ref ? `Recorded about: ${name(ref.title)}${reply ? `, ${reply}` : ''}` : reply ? `Recorded ${reply}` : 'Recorded for a message of its own';
  const said = /[?!…]\u2069$/.test(words) ? words : `${words}.`;
  return gone ? `${said} That message is gone from this thread, so Jarvis won't be told of it.` : said;
}

// The line under a note, whether Try again has to wait, and whether the reply is `lost`; null when the box says it all. `box` is the
// draft with the reply that is drawn, `files` how many it has or is getting, `messages` the thread.
export function noteAbout(note, box, { files, messages }) {
  if (!note?.about || !(noteAgain(note) || note.again === true)) return null;
  const { about } = note;
  const lost = Boolean(about.replyTo) && !messages.some(m => m.id === about.replyTo);
  const apart = noteApart(note, box), changed = reworded(about, box) ? ' What it was about has changed since.' : '';
  if (!noteAgain(note)) return apart ? { waits: false, line: `${whatFor(about)}${changed} Its words go in the box with that once nothing else is there.` } : null;
  if (!apart && !lost) return !note.id && files >= MAX_FILES ? { waits: true, line: `A message takes ${MAX_FILES} files. Take one off to try again.` } : null;
  const waits = files > 0 || hasDraft(box) || box.ref !== null || box.replyTo !== null;
  return { waits, lost, line: `${whatFor(lost ? withoutReply(about) : about)}${changed} ${waits ? 'To try again, send or clear what is in the box first.' : about.ref || (about.replyTo && !lost) ? 'Try again puts that back over the box.' : 'Try again brings the words back.'}` };
}
