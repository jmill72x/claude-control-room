// What Jarvis replied to an answer, or to a request for the steps, as GET /api/answers has it
// (server/lib/answers.mjs, publicReply; board 0e9c1b7d). His newest chat message that names
// that message; the server never takes a routine's message for one. Plain functions, checked by
// web/test/orbit-outcomes.test.js. The words are drawn by the chat's own Markdown
// (JarvisReply in Outcomes.jsx), so what they quote from outside is text there, as in Chat.
import { writtenAt } from './chat.js';

const MESSAGE_ID = /^m_[a-z0-9]{6,24}$/;
const count = (v, least) => Number.isSafeInteger(v) && v >= least;

// Checked field by field; null for none, and for anything that is not whole.
export function cleanReply(r) {
  if (r === null || typeof r !== 'object' || typeof r.id !== 'string' || !MESSAGE_ID.test(r.id) || !count(r.seq, 1) || !Number.isFinite(r.at)) return null;
  return {
    id: r.id, seq: r.seq, at: r.at, text: typeof r.text === 'string' && r.text.trim() ? r.text : null, cut: r.cut === true,
    editedAt: Number.isFinite(r.editedAt) ? r.editedAt : null, files: count(r.files, 1) ? r.files : 0, n: count(r.n, 1) ? r.n : 1
  };
}

// The Chat tab at one message (lib/orbit/page.js).
export const chatHash = m => `#chat/${m.seq}/${m.id}`;
export const repliedLine = (r, now) => `Jarvis replied ${writtenAt(r.at, now)}`;

// A reply as the page shows it: when it came, its words, what is not all here, and where the
// rest is.
export function replyView(r, now) {
  if (!r) return null;
  const more = [
    r.n > 1 ? `This is the newest of ${r.n} replies.` : null,
    r.cut ? 'Only its start is here.' : null,
    r.files > 0 ? `${r.files === 1 ? 'A file' : `${r.files} files`} came with it.` : null
  ].filter(Boolean);
  return {
    line: repliedLine(r, now),
    title: `Jarvis's reply, ${writtenAt(r.at, now)}${r.editedAt !== null ? `, edited ${writtenAt(r.editedAt, now)}` : ''}`,
    text: r.text, cut: r.cut, more: more.length ? `${more.join(' ')} See the Chat tab for the rest.` : null, href: chatHash(r)
  };
}
