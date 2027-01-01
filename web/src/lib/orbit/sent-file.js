// A file on a message in Chat (docs/readme/a-file-in-chat.md): what a tap on it does, and how it leaves the page.
// JarvisOS opened from the Home Screen of an iPhone or iPad has one view and no Back. A link to a file, a download
// too, puts the file in that view, and then only closing the app gets him out. So no such link is drawn there: a text
// opens in the page, and any other file goes to the system's share sheet, which lies over the page.
// Plain functions, checked by web/test/orbit-sent-file.test.js; drawn by FileChip.jsx, FileHand.jsx, PasteChip.jsx
// and PaperSheet.jsx.
import { fileLabel, fileSize, fileWord } from './chat.js';
import { shownPieces } from './findings.js';
import { paperProblem } from './papers.js';

// ---- what a tap does ----

export const isText = a => a?.type === 'text/markdown' || a?.type === 'text/plain';
const isMarkdown = a => a?.type === 'text/markdown' || (isText(a) && /\.(?:md|markdown)$/i.test(a.name ?? ''));

// Whether this browser hands a file like this one to the system.
export function canHand(nav, File, a) {
  try { return typeof nav.share === 'function' && nav.canShare({ files: [new File(['x'], a.name, { type: a.type })] }) === true; } catch { return false; }
}
// JarvisOS opened from the Home Screen of an iPhone or iPad: one view, and no way back in it.
const oneView = ({ kind, standalone }) => Boolean(standalone) && (kind === 'iphone' || kind === 'ipad');
// Whether a link would put this page's own address into that one view. `host` is the page's, its port with it if it has
// one: http or https is the same place, and another port is another program's.
export function ownLink(href, { kind, standalone, host }) {
  if (!oneView({ kind, standalone })) return false;
  const plain = h => h.toLowerCase().replace(/\.(?=:|$)/, '');
  try { return plain(new URL(href).host) === plain(host); } catch { return false; }
}
// How a file leaves the page. `link`: the download link, in any browser that has a way back from one. `share`: the share
// sheet. `none`: the installed app on a device that shares no files; there is no safe way, so it has none.
export function wayOut({ kind, standalone, can }) {
  if (!oneView({ kind, standalone })) return 'link';
  return can ? 'share' : 'none';
}

const DOES = {
  open: { hint: 'Tap to open', verb: 'Open' },
  share: { hint: 'Tap to share', verb: 'Share' },
  link: { hint: 'Tap to download', verb: 'Download' },
  none: { hint: 'Open it on the Mac', verb: null }
};
// The name as it is shown and read out: what would show as nothing, or turn the words around, is a mark (⟦U+202E⟧).
// The file itself keeps the name it has.
export const shownName = a => shownPieces(fileLabel(a)).map(p => p.text).join('');
export const aboutFile = a => `${shownName(a)}, ${fileWord(a.type)}, ${fileSize(a.bytes)}`;
// The chip: { does, hint, label }, `label` what a screen reader says.
export function chipOf(a, way) {
  const does = isText(a) ? 'open' : way, { hint, verb } = DOES[does];
  return { does, hint, label: verb === null ? `${aboutFile(a)}. ${hint}` : `${verb} ${aboutFile(a)}` };
}

// ---- the share sheet ----

export const HAND_SAYS = {
  getting: 'Getting the file…',
  again: 'Tap again to share',
  gone: 'This file is no longer kept',
  offline: 'Not shared: no connection',
  refused: 'Not shared. Try once more'
};
// How long it says so; one that isn't here stays until the next tap.
export const HAND_MS = { offline: 5000, refused: 5000 };

// A tap on Share while its file is on the way. The browser opens the sheet for a moment after any tap on the page, not
// only this one's: a slow file's would come up over what he taps next, an approval card say. So any other tap or key
// makes this one `late`. A second tap on the same button (`own`) doesn't: it asks for the same. One at a time on the
// page: a new one ends the one still running (`stop`). `end` once nothing waits any more.
const OTHER = ['pointerdown', 'click', 'keydown'];
let running = null;
export function beginHand({ view, own, stop, over }) {
  running?.stop();
  let late = false;
  const heard = e => { if (e.type === 'keydown' ? !e.repeat : !e.composedPath().includes(own)) late = true; };
  const me = {
    stop, late: () => late,
    end() { for (const t of OTHER) view.removeEventListener(t, heard, true); if (running === me) running = null; }
  };
  for (const t of OTHER) view.addEventListener(t, heard, true);
  over.addEventListener('abort', me.end, { once: true });
  running = me;
  return me;
}

// What came of a tap: { state, file }, or null when there is nothing to say (shared, or he closed the sheet). `held` is
// the file from the tap before. The system opens its sheet only for a moment after a tap. Where getting the file
// outlasted that, the file is held, and the next tap needs no wait. `over`: he is gone from here, so no sheet may come
// up. `late()`: he has tapped something else since, so it waits for a tap of its own. `onSheet` hears that the page is done
// with its part.
export async function handOver({ nav, File, a, held = null, read, over = null, late = () => false, onSheet = () => {} }) {
  let file = held;
  if (file === null) {
    try { file = new File([await read()], a.name, { type: a.type }); } catch (err) {
      // An answer with a status came from the server, so the connection is there.
      return { state: err?.status === 404 || err?.status === 410 ? 'gone' : Number.isInteger(err?.status) ? 'refused' : 'offline', file: null };
    }
  }
  if (over?.aborted) return null;
  if (held === null && late()) return { state: 'again', file };
  try {
    const done = nav.share({ files: [file] });
    onSheet();
    await done;
    return null;
  } catch (err) {
    if (err?.name === 'AbortError') return null;
    return { state: err?.name === 'NotAllowedError' && held === null ? 'again' : 'refused', file };
  }
}

// ---- a text, in the page ----

// As much as Files opens (server/lib/papers.mjs, FILE_MAX). Of a longer one the start is shown.
export const SHOWN_MAX = 256 * 1024;
const n = v => v.toLocaleString('en-US');

// The file as the sheet knows it before its text is here: what the Files' list says of one of its own. A file on a
// message of his may be another's words (a Shortcut shares what he was reading), so it isn't said to be from him.
export const sentView = (a, mine) => ({ id: a.id, title: shownName(a), name: null, folder: `${mine ? 'On your message' : 'From Jarvis'} · ${fileSize(a.bytes)}` });

// A line break this far into what is shown is where a cut goes. An earlier one would leave too little to read.
const LATE_BREAK = 0.9;
// And with its text, for the Files' reader (papers.js, bodyParts). `plain`: a text that is no Markdown, shown as it is.
export function sentPaper(view, a, bytes, max = SHOWN_MAX) {
  const all = new TextDecoder().decode(bytes);
  let text = all;
  if (all.length > max) {
    // To the end of a line, or through a very long one, and never through a character.
    const line = all.lastIndexOf('\n', max);
    text = all.slice(0, line > max * LATE_BREAK ? line : max).toWellFormed();
  }
  const note = text.length === all.length ? null : `Only the start of this file is shown here: ${n(text.length)} of its ${n(all.length)} characters.`;
  // Counted as Files counts them (server/lib/hidden-chars.mjs, hiddenIn), in what is shown.
  const hidden = shownPieces(text).filter(p => p.hidden).length;
  return { ...view, state: 'ok', hidden, text, note, plain: !isMarkdown(a) };
}

export const sentProblem = err => (err?.status === 404 || err?.status === 410 ? 'This file is no longer kept.' : paperProblem(err));
