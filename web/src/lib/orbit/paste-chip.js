// A tap on the chip of a long paste of Jeff's copies its text (docs/readme/a-long-paste.md). Before it is
// sent the page has the text. Afterwards only the server does, and a phone lets a page write to its clipboard
// inside the tap alone, which a request outlasts: so the write begins in the tap, with the text still to come.
// Where a browser won't have that, the text is held for a second tap.
// Plain functions, checked by web/test/orbit-paste-chip.test.js; drawn by PasteChip.jsx.
import { fileSize, isPasted, PASTED_TYPE } from './chat.js';
import { startClip, writeClip } from './copy.js';
import { isPaste, pasteBlob } from './long-paste.js';

// Under the chip's words: what a tap does, and what came of it.
export const TAP = 'Tap to copy';
export const SAYS = {
  copied: 'Copied',
  getting: 'Getting the text…',
  again: 'Tap again to copy',
  gone: 'This text is no longer kept',
  offline: 'Not copied: no connection',
  refused: 'Not copied. Try once more'
};
// How long it says so; one that isn't here stays until the next tap.
export const SAY_MS = { copied: 2000, offline: 5000, refused: 5000 };

// The text of a paste on a message that has not gone, or null.
export const unsentPaste = (m, i) => (isPaste(m?.files?.[i]) ? m.files[i].text : null);
// A file on a message that has: only one he pasted himself, not one of that name from somebody else.
export const sentPaste = (m, a) => m?.from === 'jeff' && isPasted(a);
export const sizeWords = (a, uploading) => `Pasted text \u00b7 ${fileSize(a.bytes)}${uploading ? ' \u00b7 uploading…' : ''}`;

// What came of a tap: { state, held }, `held` the text for the next one, or null when he copied something else
// before the text was here. `text` when the page has it, else `read(signal)` gets it. Both writes are begun
// before anything is waited for.
export async function copyPaste({ nav, Item, text = null, read }) {
  const say = (state, held = null) => ({ state, held });
  if (text !== null) return say(await writeClip(nav, text) ? 'copied' : 'refused', text);
  if (!nav.clipboard) return say('refused');
  const signal = startClip();
  const coming = read(signal).then(t => { signal.throwIfAborted(); return t; }), blob = coming.then(pasteBlob);
  blob.catch(() => {}); // it is told below, also when the browser never took it
  try {
    await nav.clipboard.write([new Item({ [PASTED_TYPE]: blob })]);
    await coming;
    return say('copied');
  } catch { /* the browser's no, or no text: which one is told by the text */ }
  try { return say('again', await coming); } catch (err) {
    if (signal.aborted) return null;
    // An answer with a status came from the server, so the connection is there.
    return say(err?.status === 404 || err?.status === 410 ? 'gone' : Number.isInteger(err?.status) ? 'refused' : 'offline');
  }
}
