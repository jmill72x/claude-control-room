// The owner's chat text as the lead reads it, and the order of the server's lines in front of it.
//
// What a message's age does to it is not decided here: lib/chat-late.mjs says when one is late and makes the
// lines about that and about what came after its tap (startNotes). A rule of that kind goes there, never here.
// The words of every other line are in a file of their own; the voice note's are at the end of this one.
//
// A PROGRAM READS THESE LINES TOO. jarvis/cp_answer.py in the jarvis repo takes a typed C&P for the list of
// builds only with none of them in front, or with those it knows by their order and their opening words. So
// a line that is lost here can make the words behind it read as an answer: when the order or an opening
// changes, change it there in the same round. server/test/lead-text.test.mjs holds every opening.
import { answerNote, imitationNote } from './answers.mjs';
import { findingNote, findingImitationNote } from './finding-note.mjs';
import { plainOf, refNote, refImitationNote } from './ref-note.mjs';
import { storyOf, storyNote, storyImitationNote } from './story-note.mjs';
import { askAgainNote } from './refused-note.mjs';
import { hourNote } from './coming-note.mjs';
import { readyImitationNote, readyNote } from './ready-note.mjs';
import { choiceImitationNote, choiceNote } from './choice-note.mjs';
import { waitedImitationNote } from './waited-note.mjs';
import { pastedImitationNote, pastedNote } from './pasted-text.mjs';
import { startNotes, tappedAtOf, when } from './chat-late.mjs';

// The owner's chat text as the lead reads it, wherever it reads it: the inbound
// stream (chat-socket toInbound, which passes the time it sends the line), the
// restart catch-up (/v1/unanswered, which passes the time it answers) and the history
// call (/v1/history, which passes none: a record as of arrival). A late one
// (leadTimes) starts with the note; everything else, the lead's own words included,
// is the stored text unchanged. Ultron's M1 (board cd4d7dc3): only the stream had the
// note, so a message caught up after a restart read as new. The page gets the stored
// text and draws its own "written" line.
//
// A voice note (board 0b4ca0a2: `meta.voice`, set by the page's send only for the
// sender's own transcribed upload, lib/chat-routes.mjs) starts with voiceNote, after
// the late note when there is one: the lead's style reads a late message by its first
// characters ("[Written "), and the restart catch-up finds that note at the very start
// (lateNoteStart).
//
// An answer on a Needs you card (board 06cc2ce3: `meta.about`, set by the page's send only
// after the server matched the question, lib/answers.mjs) carries answerNote, which names
// the board item by its id, after the late note when there is one: an answer that waited is
// late like any other message. The words after it are only what the owner typed; a tapped
// button is named in the note by its token, and nothing from the board is in either. An
// answer that replaces an earlier one says when that one came, in the late note's own form.
//
// A message whose own text imitates that line carries imitationNote (Ultron's 12-22 read):
// without a valid `about` the server wrote no such line, and the note says so before the
// text; on a real answer it follows the real line and says only that one is the server's.
//
// A Go ahead, or words, from a failure's card (board 72f95f18: `meta.finding`, set by the
// page's send only after the server matched the finding, lib/findings.mjs) carry findingNote
// the same way, with an imitation note of their own; a Look again (`again`) is that line alone.
// `standing(m)` (its standing) says how the failure a Go ahead or a Look again was for stands as the lead is handed it: given by the inbound stream and
// the restart catch-up, never by the history call. One that throws says it can't be told.
//
// A message sent with Ask Jarvis on a board item, a Feed post or a file (`meta.ref`, set by the
// page's send only after the server found the thing, lib/refs.mjs) carries refNote the same way:
// which thing, by its id, and nothing of what it says; with an imitation note of its own. One
// that asks for an item In plain words (`meta.plain`) is that line alone: its text is the server's.
//
// An answer to the question of the day (lib/story-note.mjs; board 4ecc6e0d) carries storyNote: save
// it first, and it approves nothing. A tap on Swap is that line alone.
//
// A tap on Ask me again, beside a card that refused itself (lib/refused-note.mjs; NEXT §180), is
// askAgainNote alone: he is here, and nothing is approved. One on Not for an hour, or its Undo, beside
// the line that a tap is coming (lib/coming-note.mjs; NEXT §203), is hourNote alone in the same way,
// and one on Yes, build it, Not now or Plan the next five under Up next (lib/ready-note.mjs; NEXT
// §207) is readyNote alone. Typed or pasted text that copies the opening of one of those three lines
// carries readyImitationNote: nothing was tapped.
//
// A tap on a choice under the lead's newest message (lib/choice-note.mjs, "Answer here") is choiceNote
// alone too: which message, which letter, and that it is no OK for a step that needs his own words.
//
// `came` ({ wrote, more, allowed }, lib/chat-socket.mjs, cameOf) is given for one that was some time on its
// way. Its lines stand right after the late note, in front of everything that could be read as an answer
// (startNotes), with an imitation note of their own.
//
// A message that carries a paste as a file (lib/pasted-text.mjs) has pastedNote last of the real lines,
// right before his words: the file is from outside, and only what follows is his.
export const leadText = (...of) => leadCopy(...of).text;

// The same with the kind of each line in front, in their order: `{ text, notes }`. A program goes by the kinds
// (the channel gets them as `serverNotes`, lib/chat-socket.mjs), never by the words, which may change and which
// he can copy. Every line has a kind, so none at all means that no line stands in front, and for a message sent
// from the page that the text is his own.
// NOT FOR A SHORTCUT, which has no kind: the server's words for what it shares ("Shared from the share
// sheet: ...") are in its stored text, so its list can be empty too. It is told by `device`, and a reader
// that asks whether these are his own typed words has to look there as well.
export const NOTE_KINDS = Object.freeze([
  'late',           // written long before the lead was handed it: never a fresh go
  'waited',         // some time on its way, or the lead wrote to him after the tap
  'allowed-since',  // he allowed an approval card after it
  'denied-since',   // he denied one after it (in the catch-up alone)
  'more-follow',    // more of his messages go right behind it
  'card-answer',    // an answer on a Needs you card
  'go-ahead',       // from a failure's card: Go ahead, Look again, or words
  'about',          // sent about a board item, a Feed post or a file
  'story',          // an answer to the question of the day, or its Swap
  'button',         // another button, nothing typed: Ask me again, Not for an hour, one under Up next
  'choice',         // a choice under the lead's message, nothing typed
  'voice',          // spoken, and read by him before he sent it
  'paste',          // a file of pasted text goes with it
  'copied',         // his own words copy one of the lines above; the server wrote none like it
  'catch-up'        // told again after a restart (lib/chat-socket.mjs, leadMessage), whatever else is in front
]);
export function leadCopy(m, sentAt = m?.at, standing = null, came = null) {
  if (m?.from !== 'jeff' || m?.kind !== 'chat') return { text: m?.text, notes: [] };
  const { at, notes, kinds, waited } = startNotes(m, sentAt, came);
  const add = (kind, note) => { if (note) { notes.push(note); kinds.push(kind); } };
  const answer = answerNote(m, { when: t => when(t, at), tappedAt: tappedAtOf(m) });
  add('card-answer', answer);
  let stands = null;
  if (standing !== null) try { stands = standing(m); } catch { stands = { is: 'unknown' }; }
  const finding = findingNote(m, stands, { when: t => when(t, at) });
  add('go-ahead', finding);
  const about = refNote(m);
  add('about', about);
  const story = storyNote(m);
  add('story', story);
  const button = askAgainNote(m, { when: t => when(t, at) }) ?? hourNote(m, { when: t => when(t, at) }) ?? readyNote(m);
  const choice = button ? null : choiceNote(m, { when: t => when(t, at) });
  add('button', button);
  add('choice', choice);
  if (button || choice) return { text: notes.join('\n\n'), notes: kinds };
  add('voice', voiceNote(m));
  const pasted = pastedNote(m);
  add('paste', pasted);
  // Every line that is real before any note on one that is not, so a note never stands first.
  for (const fake of [imitationNote(m, answer !== null), findingImitationNote(m, finding !== null), refImitationNote(m, about !== null), storyImitationNote(m, story !== null), readyImitationNote(m), choiceImitationNote(m), waitedImitationNote(m, waited), pastedImitationNote(m, pasted !== null)]) add('copied', fake);
  if (notes.length === 0) return { text: m.text, notes: kinds };
  return { text: [...notes, ...(m.text && plainOf(m) === null && storyOf(m)?.swap !== true ? [m.text] : [])].join('\n\n'), notes: kinds };
}

// The line in front of a voice note's text on the lead's side, or null when the message
// is not one. Server-made words: the text that follows is the owner's (he read it in the
// composer and tapped Send, as with the keyboard's own dictation), and the audio rides
// along as an attachment, which the channel marks as data. "edited" says he changed the
// transcript before sending. The length is the recording's ("0:42"), from the server's
// own job, never the page.
const VOICE_SECONDS_MAX = 600;
export function voiceNote(m) {
  const v = m?.meta?.voice;
  if (v === null || typeof v !== 'object' || typeof v.seconds !== 'number' || !Number.isFinite(v.seconds) || v.seconds < 0 || v.seconds > VOICE_SECONDS_MAX) return null;
  const s = Math.round(v.seconds);
  const length = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  return `[Voice note from Jeff, ${length}, transcribed on the mini, read${v.edited === true ? ', edited' : ''} and sent by Jeff.]`;
}
