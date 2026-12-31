// What a push says when the lead's message is the list of builds that are ready to land (single-pane build 114;
// docs/readme/when-landings-wait.md): "3 builds are ready to land", "One answer lands them", in place of
// "New message". Fixed words and the number of rows, and nothing of the message.
//
// Which message is such a list: lib/landing-list.mjs, which the page has too.
//
// The tag names the message by a hash, so an open page can close the notification once the list is over
// (landingsOver; lib/card-notices.mjs). The page says it under the list itself by the same rule
// (web/src/lib/orbit/landing-over.js; a test holds the two together).
//
// THE WAY BACK: LANDINGS_ON = false, and restart the server.
import { createHash } from 'node:crypto';
import { landingsOf, LIST_LIFE_MS, LIST_ROWS } from './landing-list.mjs';

export { answerWords, landingsOf, LIST_LIFE_MS, LIST_MAX, LIST_ROWS } from './landing-list.mjs';
export const LANDINGS_ON = true;

export const landingTitle = n => (n === 1 ? '1 build is ready to land' : `${n} builds are ready to land`);
export const landingWords = n => (n === 1 ? 'One answer lands it' : 'One answer lands them');

const hashOf = id => createHash('sha256').update(`landings:${id}`).digest('hex').slice(0, 16);
export const landingTag = id => `jos-landings-${hashOf(id)}`;

// What a chat push is told instead of a line: { landings, seq, id }, the number and which message it is.
// Nothing else passes it (chat-push.mjs, payloadFor).
export const isLandingPush = b => b !== null && typeof b === 'object' && Number.isInteger(b.landings) && b.landings >= 1 && b.landings <= LIST_ROWS
  && Number.isSafeInteger(b.seq) && b.seq > 0 && typeof b.id === 'string' && /^m_[a-z0-9]{6,24}$/.test(b.id);
export function landingPush(m, { on = LANDINGS_ON } = {}) {
  const landings = on && !m.editedAt ? landingsOf(m.text) : 0; // cp_answer.py takes no answer to an edited one
  return landings > 0 ? { landings, seq: m.seq, id: m.id } : null;
}
// Where a tap goes: the Chat at that message (web/src/lib/orbit/page.js, parseRoute).
export const landingAt = b => `#chat/${b.seq}/${b.id}`;

// Which of `asked` (the tags' hashes) are of lists that are over, as a Set: the owner wrote in the Chat after it
// (a Shortcut's message isn't his answer), a newer list came, its time ran out, or it was edited (the jarvis
// repo's cp_answer.py takes no answer to it then, whatever it says). A list that Jarvis called back in his own
// program alone, or one from before a restart of his, can't be known here. Any fault: none.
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
      if (wanted.has(hash) && (later || !list || m.editedAt || at - m.at >= LIST_LIFE_MS)) over.add(hash);
      later ||= list;
    }
  } catch { return new Set(); }
  return over;
}
