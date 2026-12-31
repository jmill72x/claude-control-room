import { useSyncExternalStore } from 'react';
import { createDraft, forWord } from '../lib/orbit/chat-draft.js';
import { sha256Hex } from '../lib/orbit/chat.js';
import { createOutBox } from '../lib/orbit/out-box.js';
import { wantBox } from './chatBox.js';
import { leftOut } from './leftOut.js';

// The page's one draft (lib/orbit/chat-draft.js), and what fills its box (outBox.js has the rest).
export const draft = createDraft();
export const outBox = createOutBox({ draft, lines: leftOut });
export const useDraft = () => useSyncExternalStore(draft.subscribe, draft.get, draft.get);

// Ask Jarvis was tapped: what it is about (ask-about.js askItem, askPost, askFile) goes over
// the message box, in place of any before it, and the Chat tab opens with the cursor in the
// box. What was written there stays. Of two quick taps the last one counts. A page that can't
// hash (no https) is not a paired one either: the Chat tab opens and says so.
let taps = 0;
export async function askAbout({ saw, ...about }) {
  taps += 1;
  const mine = taps;
  let shown = null;
  if (saw !== null) {
    try { shown = await sha256Hex(saw); } catch { window.location.hash = '#chat'; return; }
  }
  if (mine !== taps) return;
  draft.setRef({ ...about, shown });
  wantBox();
  window.location.hash = '#chat';
}
export function openForWord() {
  const { adding, noting } = outBox.get();
  draft.set(forWord(draft.get(), adding > 0 || noting === 'message'));
  wantBox();
}
// A bubble's message back in the box without what it was about; false when the box is not empty.
export function takeBack(m) {
  if (!outBox.takeBack(m)) return false;
  wantBox();
  return true;
}
