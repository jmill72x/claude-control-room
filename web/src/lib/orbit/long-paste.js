// A paste too long for a message goes as a file, whole (docs/readme/a-long-paste.md). It is text from
// somewhere else, so it is never put among his own words: the server keeps it as a text file under one
// name (server/lib/pasted-text.mjs), and tells the lead that none of it is his.
// Plain functions, checked by web/test/orbit-long-paste.test.js.
import { MAX_FILES, MAX_TEXT, PASTED_NAME, PASTED_TYPE } from './chat.js';
import { REF_TEXT_MAX } from './ask-about.js';

// What the server's line about a paste takes of the 8,000 characters the lead's channel hands on. So much
// less of his own words fits beside one: else their end is what is cut.
export const PASTE_LINE = 500;

const n = v => v.toLocaleString('en-US');
// One that has not gone yet. (On a message that has: chat.js, isPasted.)
export const isPaste = f => f?.kind === 'paste';

// The room for his own words in the message box.
export const roomFor = ({ ref = null, files = [] }) => (ref ? REF_TEXT_MAX : MAX_TEXT) - (files.some(isPaste) ? PASTE_LINE : 0);

// The text as it is, but for characters that no one sees and that would make it no text file: a slide's or a
// document's line break (a vertical tab) is made a real one, and other control characters go.
const BREAKS = /\r\n?|\u000b/g; // eslint-disable-line no-control-regex
const CONTROLS = /[\u0000-\u0008\u000e-\u001f\u007f]/g; // eslint-disable-line no-control-regex
export const cleanPaste = clip => clip.replace(BREAKS, '\n').replace(CONTROLS, '');

// Made anew each time from the words: a browser may lose what is behind a Blob, and the words it can't.
export const pasteBlob = text => new Blob([text], { type: PASTED_TYPE });
export const pasteFile = text => ({ name: PASTED_NAME, kind: 'paste', text, blob: pasteBlob(text), width: null, height: null });
export const chipWords = f => `Pasted text \u00b7 ${n(f.text.length)} characters`;

export const PASTE_CHECK = 'Send it only if it holds no password or key.';
export const PASTED_TWICE = 'That text is with this message already.';

// A paste that does not fit in the box: { file, note }, `file` null when it can't be one, and then nothing is
// taken. `files` are those with the message, `held` how many places are used (also by one being made ready and
// a voice note), `most` the server's limit, or anything else from a server that takes none. Then it is null,
// and the box says what it did before (copy.js).
export function takePaste({ clip, files = [], held = files.length, most, max = MAX_TEXT }) {
  if (!Number.isSafeInteger(most) || most < 1) return null;
  const text = cleanPaste(clip);
  if (text.trim() === '') return null;
  const none = note => ({ file: null, note });
  const size = n(text.length);
  if (files.some(f => isPaste(f) && f.text === text)) return none(PASTED_TWICE);
  if (text.length > most) return none(`That is ${size} characters, and one paste can have ${n(most)} at most. Nothing was added. Copy it in parts and paste them one after the other.`);
  if (held >= MAX_FILES) return none(`That is ${size} characters, too long for the box, and this message has its ${MAX_FILES} files already. Nothing was added. Send it first, or take a file out, then paste again.`);
  return { file: pasteFile(text), note: `${size} characters: ${text.length > max ? 'too long for a message' : 'more than still fits in this message'}, so it goes as a file. ${PASTE_CHECK}` };
}

// Under the chip: whether this device keeps it (paste-keep.js).
export const KEPT = 'Kept on this device until it is sent.';
export const NOT_KEPT = 'This device has no room to keep that text if JarvisOS closes. Send it before you leave.';
