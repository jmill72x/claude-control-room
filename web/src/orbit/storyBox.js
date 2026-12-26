import { useSyncExternalStore } from 'react';
import { draft } from './chatDraft.js';
import { outBox } from './outBox.js';
import { wantBox } from './chatBox.js';
import { tried } from './faults.js';
import { story } from './storyDesk.js';
import { earlier } from '../lib/orbit/chat-draft.js';
import { answerLost } from '../lib/orbit/net.js';
import { answerBox } from '../lib/orbit/story-question.js';
import { editedAt, isAnswer, isBegun } from '../lib/orbit/story-row.js';
import { mergeTranscript } from '../lib/orbit/voice.js';

// The message box while he answers the question of the day (lib/orbit/story-row.js). The draft's `ref`
// says that he does, and names the question; the words are the story desk's, never the draft's.

// Answer, or Go on: the question goes over the box and the cursor into it. False, with nothing changed,
// when the box is in use by now.
export function openAnswer({ id, shown, question }) {
  if (!outBox.answer({ type: 'story', id, shown, title: question, asks: null })) return false;
  wantBox();
  return true;
}
const putDown = ref => draft.setRef(now => (now === ref ? null : now));
export function putBack() {
  const { ref } = draft.get();
  if (isAnswer(ref)) putDown(ref);
}

// He comes to Chat again, or the page back into view: a question with nothing under it yet goes back to
// its row. Else what he types now for Jarvis would be its answer. Never while he is here: that would put
// the words he is saying into the message box. (Called as Chat comes up: one that fails leaves it as it is.)
export const putBackUnbegun = () => tried('storybox', unbegunBack, undefined);
function unbegunBack() {
  const { ref } = draft.get();
  if (!isAnswer(ref)) return;
  story.sync(); // another page of this device may have words for it
  const s = story.get();
  if (s.busy !== ref.id && !isBegun(s.drafts[ref.id])) putDown(ref);
}

// The question over the box now, or null for the message box itself.
export const boxNow = () => { const { ref } = draft.get(); return isAnswer(ref) ? ref : null; };
// Into the words of one of them: an answer's, or the message's. `v` is a value, or a function of what is
// there, as draft.setText takes them. False when it was not taken.
function writeTo(q, v, written = null) {
  if (q === null) { draft.setText(v); return true; }
  const have = story.get().drafts[q.id]?.text ?? '';
  return story.write({ id: q.id, shown: q.shown, question: q.title }, typeof v === 'function' ? v(have) : v, written);
}
export const writeBox = v => writeTo(boxNow(), v);
// A voice note's words, to `q`, which it was begun for. One that fails was not taken.
// `was`: the message they replied to, which is gone (chat-draft.js), said over the box with them.
// `written`: when he spoke them, for a note that failed; the message, or the answer, keeps it, also without the note.
export const keepNote = (q, text, was = null, written = null) => tried('storybox', () => noteTo(q, text, was, written), false);
function noteTo(q, text, was, written) {
  if (q !== null) story.sync();
  if (!writeTo(q, have => mergeTranscript(have, text), written)) return false;
  if (q === null) draft.set({ ...(was !== null ? { was } : {}), written: earlier(draft.get().written, written) });
  return true;
}

// His words went to Jarvis as a message instead: they are no answer any more.
export function dropAnswer() {
  const q = boxNow();
  if (q === null) return;
  writeTo(q, '');
  putDown(q);
}

// The question goes from over the box once the server has the whole answer, and not before.
export async function sendBox() {
  const { ref } = draft.get();
  if (!isAnswer(ref)) return;
  const gone = () => { const s = story.get(); if (s.busy === null && !s.drafts[ref.id]) putDown(ref); };
  const stop = story.subscribe(gone);
  try { await story.send(ref.id); } finally { stop(); }
}

export const useStory = () => useSyncExternalStore(story.subscribe, story.get, story.get);
// What the box has while he answers, or null. `tried`: some of it went as the answer, or was sent so.
// `edited`: when he last wrote in it, or spoke what came last; 0 when that is not known.
export function useAnswer(ref) {
  const state = useStory();
  if (!isAnswer(ref)) return null;
  const d = state.drafts[ref.id];
  return { ...tried('storybox', () => answerBox(state, ref), null) ?? answerLost(state, ref), unkept: !state.saved, tried: d?.done > 0 || d?.tried === true, edited: editedAt(d?.edited, Date.now()) };
}
