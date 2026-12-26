// The question of the day at the end of the Chat ("single pane" build 60): one row with Answer, Another
// and Not today. The question, his words and the sends are story-question.js's, as on the card before
// it; this file says what the row shows, when it keeps away, and what stands over the message box while
// he answers. Plain functions, checked by web/test/orbit-story-row.test.js. Drawn by orbit/StoryRow.jsx.
//
// What holds:
// - The row is the page's, not a message. It comes only on its turn (chat-turn.js), and not over his own
//   words: with anything in the message box, a voice note running, or a message of his that Jarvis has
//   not answered yet, there is none (`rowWaits`).
// - Answer sends nothing. It puts the question over the message box; what he writes there from then on
//   is the answer and nothing else, kept on the device with its question from the first letter
//   (createStoryDesk). What was in the box as an ordinary message is another thing, and is never mixed
//   with it: no word of an answer can go as a message, or the other way round.
// - A question with nothing written under it is put back when he comes to Chat again (storyBox.js), and a
//   whole answer that is an OK and nothing else is asked about first: neither a yes nor a C&P meant for
//   Jarvis is taken for the story.
// - A voice note's words go to what it was begun for, whatever stands over the box by then.
// - He sends it himself, with the Chat's own Send, and it goes as the card's answers went.
// - Words not sent bring the row back with "Go on", also after a reload, and also for an earlier question.
import { clock } from './page.js';
import { STALE_SEND_MS, writtenAt } from './chat.js';
import { newestSaid } from './chat-choices.js';
import { OFF_NOTE, SKIPS_MAX, dayWord, storyLine, wordCount } from './story-question.js';

// All has stood still this long before the row comes, and this long no button takes a tap after it
// came, changed or moved, or after a scroll.
export const COME_MS = 600;
export const ROW_HOLD_MS = 700;
// While Jarvis may still be answering what he just wrote.
export const TALK_MS = 10 * 60e3;

export const isAnswer = ref => ref?.type === 'story';

// ---- when it keeps away ----

export function rowWaits({ draft, box, messages, now }) {
  if (draft.text !== '' || draft.files.length > 0 || draft.replyTo !== null || draft.ref !== null) return true;
  if (box.adding > 0 || box.aside !== null || box.noting) return true;
  const m = newestSaid(messages);
  return m !== null && m.from === 'jeff' && m.meta?.ref?.type !== 'story' && (!Number.isInteger(m.seq) || now - m.at < TALK_MS);
}

// ---- what it shows ----

// The device could not store his words (its storage is full, say).
const HERE_ONLY = 'is on this page only: send it before you close or reload the page.';
const unsent = d => d.text.trim() !== '' || d.done > 0;
// Whether there is anything of an answer, by its draft: words, or a part that has gone already.
export const isBegun = d => Boolean(d) && unsent(d);
const wordsOf = n => `${n} ${n === 1 ? 'word' : 'words'}`;
const away = said => (said.sent?.queued && !said.online ? '. Jarvis is away and gets it when he is back.' : '');
const next = said => (said.next === null ? '' : ` The next question comes ${dayWord(said.next, said.day)}.`);

// null for no row; { kind: 'ask' }, { kind: 'kept' } for words of his that have not gone, or { kind: 'line' }
// for a line alone. `ref` is the message box's: while he answers there is no row, the question stands over
// the box. `spoke`: the row asked him on this visit, so what became of it is said, until he writes on.
export function storyRow({ state, ref = null, spoke = false, now }) {
  if ((state.can !== true && state.off !== true) || isAnswer(ref)) return null;
  const said = state.can === true ? state.said : null;
  const q = said?.question ?? null;
  const held = state.held || state.busy !== null;
  const drafts = Object.values(state.drafts).filter(unsent).sort((a, b) => b.edited - a.edited);
  const mine = drafts.find(d => d.id === q?.id) ?? drafts[0] ?? null;
  if (mine !== null) {
    const n = wordCount(mine.text);
    return {
      kind: 'kept', id: mine.id, shown: mine.shown, question: mine.question, held, title: mine.id === q?.id ? TITLE : 'Not sent yet, for an earlier question', words: n,
      say: `${mine.done > 0 ? 'Part of your answer is with Jarvis. The rest' : `Your answer so far, ${wordsOf(n)},`} ${state.saved !== false ? 'is kept on this device.' : state.off === true ? HERE_ONLY.replace('send', 'copy') : HERE_ONLY}`, note: state.off === true ? OFF_NOTE : mine.note
    };
  }
  if (said === null) return null;
  if (q !== null) {
    return {
      kind: 'ask', id: q.id, shown: q.shown, question: q.text, held, title: TITLE, note: state.note,
      say: said.kept ? 'Jarvis has not put another question here yet, so this one is back.' : said.skips >= SKIPS_MAX - 1 ? 'One more "Not today" pauses the questions.' : null
    };
  }
  const line = (say, act = null) => ({ kind: 'line', say, act, held, note: state.note });
  // An answer that is never filed holds every question after it back: said on each visit.
  if (said.mode === 'filing') return line(storyLine(said, now).line);
  if (!spoke) return null;
  if (said.mode === 'answered') return line(`Told ${clock(said.sent?.at)}${away(said)}`);
  if (said.mode === 'skipped') return line(`Not today.${next(said)}`, 'back');
  if (said.mode === 'swapping') return line(storyLine(said, now).line);
  if (said.mode === 'stopped') return line(storyLine(said, now).line, 'on');
  return state.note === null ? null : line(null);
}

export const TITLE = 'Today\'s question, for your posts';
export const ANSWER = 'Answer';
export const GO_ON = 'Go on';
export const ANOTHER = 'Another';
export const NOT_TODAY = 'Not today';
export const KEEP = 'Keep them';
export const discardWords = n => (n === 0 ? 'Discard the rest' : `Discard ${n === 1 ? 'this word' : `these ${n} words`}`);
export const LINE_ACTS = Object.freeze({ on: ['Turn it on', { on: true }], back: ['Bring it back', { skip: false }] });

// ---- over the message box while he answers ----

// Why these can't go as an answer, or null: the server takes his words and nothing beside them.
// `failed`: a recording that did not get through and can be tried again; it would be lost with the send, or
// its words come after it. `audio`: a voice note that has no words to go.
export function answerBlock({ files, preparing, replyTo, failed = false, audio }) {
  if (failed) return 'Your recording is not in this answer. Try it again or remove it, then send.';
  if (files > 0 || preparing > 0) return 'An answer is words alone. Take the file off to send it, or put the question back first.';
  if (replyTo) return 'An answer can\'t be a reply too. Take the reply off to send it, or put the question back first.';
  if (audio) return 'This recording has no words to send. Remove it, then record again or type.';
  return null;
}
export const PASTE_ELSEWHERE = 'You are answering today\'s question, so nothing was pasted. Put the question back first.';

// The strip's words. `box` is answerBox's (story-question.js); `voice`: a voice note stands in the box;
// `mic`: one can be recorded here. A recording is on the Mac from Stop on, and an unsent one is
// deleted there an hour later, at the next sweep (server/lib/chat-routes.mjs).
export function stripWords({ box, blocked, voice, mic, unkept, notKept }) {
  const top = box.today ? 'Answers today\'s question' : 'Answers an earlier question';
  if (box.sending) return { top, say: box.label, bad: false };
  const bad = blocked ?? box.note ?? (unkept ? notKept : null);
  if (bad !== null) return { top, say: bad, bad: true };
  return { top, say: box.more ?? (voice ? GOES : mic ? RECORD : TYPE), bad: false };
}
const GOES = 'Jarvis gets your words, not the recording. The Mac deletes that after about an hour.';
const TYPE = 'Type or dictate, then tap Send. Until then your words stay on this device.';
const RECORD = 'Type, dictate or record, then tap Send. Until then typed words stay on this device. A recording goes to the Mac, which deletes it after about an hour.';

// ---- a voice note belongs to what it was begun for ----

// `mine`: the question a note was begun for, null for the message box; `ref`: what stands over the box
// now. False once another thing does: the note's words still go to its own, and its recording to none.
export const sameBox = (mine, ref) => (mine?.id ?? null) === (isAnswer(ref) ? ref.id : null);
export const NOTE_GOES = 'This is for your answer to the question of the day. Its words go there.';
export const NOTE_STAYS = 'This is for your answer to the question of the day, and does not go with a message.';
export const NOTE_KEPT = 'What you recorded is kept with your answer to the question of the day.';
export const NOTE_HERE = `What you recorded is in your answer to the question of the day, which ${HERE_ONLY}`;
// By the story desk's state. Off on the server it can't be sent, so it is to be copied.
export const noteKeptLine = ({ saved, off }) => (saved ? NOTE_KEPT : off === true ? NOTE_HERE.replace('send', 'copy') : NOTE_HERE);

// ---- an OK typed where a story goes ----

export const OK_ASK = 'This reads as an OK for Jarvis. Sent as your answer, it is kept as a story and approves nothing.';
// Written longer ago than the chat's own window for a late message: when, and that Jarvis hears it too.
export const okWritten = (edited, now) => {
  if (now - edited <= STALE_SEND_MS) return null;
  const days = Math.floor((now - edited) / 86400e3);
  return `Written ${days >= 6 ? `${days} days ago` : writtenAt(edited, now)}. Jarvis is told so: it is no new OK.`;
};
// `edited` as a time that can be right, else 0 for not known: one before 2020 the server refuses, and one
// ahead of now (a clock that was wrong) would read as new. A minute ahead is two clocks that differ.
const FLOOR = Date.UTC(2020, 0, 1); // as chat-late.mjs has it
export const editedAt = (edited, now) => (Number.isSafeInteger(edited) && edited >= FLOOR && edited <= now + 60e3 ? edited : 0);
// What goes along to Jarvis: `note` is noteForSend's (voice.js), or null. One the Mac could not write
// out goes as the recording alone, with no voice note's mark.
export const okVoice = note => (note === null ? '' : ` To Jarvis it goes with your recording${note.transcribed ? ', as a voice note' : ''}.`);
export const OK_STORY = 'It is my answer';
export const OK_JARVIS = 'Send to Jarvis instead';
export const PUT_BACK = 'Put the question back. Your words are kept with it.';

// ---- in Chat's settings ----

// The way to turn the questions off, and on again after five Not today; null while there are none.
export function storySetting(state) {
  if (state.can !== true || state.said === null || state.said.mode === 'none') return null;
  const off = state.said.mode === 'stopped';
  return { say: off ? storyLine(state.said).line : 'One at the end of the Chat, Monday to Friday from 7 AM. No notification.', label: off ? 'Turn it on' : 'Turn it off', act: { on: off }, held: state.held || state.busy !== null, note: state.note };
}
