// One byte range from a Range header, for audio a page plays: Safari's <audio> asks
// for `bytes=0-1` first and won't play a file served without ranges. Shared by read
// aloud (lib/chat-speech.mjs) and the chat's voice notes and videos (lib/file-part.mjs),
// so this file imports nothing.
//
// Answers { start, end } (inclusive), 'unsatisfiable' (a 416), or null: no header, a
// shape this doesn't take (several ranges, another unit, a backwards range), which is
// served as the whole body.
export function parseRange(header, size) {
  if (typeof header !== 'string') return null;
  const m = /^bytes=(\d{0,15})-(\d{0,15})$/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  if (m[1] === '') {
    const n = Number(m[2]);
    return n === 0 ? 'unsatisfiable' : { start: Math.max(0, size - n), end: size - 1 };
  }
  const start = Number(m[1]);
  if (start >= size) return 'unsatisfiable';
  const end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  return end < start ? null : { start, end };
}
