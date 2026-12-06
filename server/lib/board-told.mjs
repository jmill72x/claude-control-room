// What the board token's check told before anything could hear it (boards be178c63,
// 01c44f6a). server.mjs reads the token file once at the start, for the mode line, and
// that read is the one that can find the file unusable, or removed or written while the
// server was down (lib/board-token.mjs, the marker). The events it would tell through are
// made later, with the chat. So the fixed words wait in a short list and are handed on
// once the events exist. Each word once, in the order told; anything that is not one of
// the token's words is dropped. Kept out of lib/board-token.mjs on purpose: that module
// holds no search or comparison but its two constant-time ones, and a test counts them.
import { BOARD_TOKEN_CHANGES } from './board-token.mjs';

export function holdBoardTold(list, what) {
  if (BOARD_TOKEN_CHANGES.includes(what) && !list.includes(what)) list.push(what);
}

// `send(what)` may throw or reject for one without losing the rest; the list is empty after.
export function flushBoardTold(list, send) {
  for (const what of list.splice(0)) {
    try { Promise.resolve(send(what)).catch(() => {}); } catch { /* one that fails never holds the others */ }
  }
}
