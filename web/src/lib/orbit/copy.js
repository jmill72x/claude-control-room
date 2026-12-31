// Copy on the lead's code blocks, and Paste the result (board 5f602302): which blocks have a
// button, what a tap puts on the clipboard, and how what comes back goes into the message box.
// Plain functions, checked by web/test/orbit-copy.test.js; drawn by CodeBlock.jsx, and the box is
// the composer's (Chat.jsx). Nothing here runs a command or sends a message.
import { MAX_TEXT } from './chat.js';
import { shownPieces } from './findings.js';

// ---- the block ----

// Whether a message's code blocks have the buttons: the lead's own, stored chat messages only.
// A routine's message carries `meta.routine`, whatever its kind, and is never one.
export const takesCopy = m => m?.from === 'jarvis' && m.kind === 'chat' && Number.isInteger(m.seq) && (m.meta?.routine ?? null) === null;

// `s` without the line breaks at its end (and lines of only spaces or tabs there): the last
// break would run the command as it is pasted.
export function dropLastBreaks(s) {
  let end = s.length;
  for (;;) {
    let i = end;
    while (i > 0 && (s[i - 1] === ' ' || s[i - 1] === '\t')) i--;
    if (i === 0 || s[i - 1] !== '\n') return s.slice(0, end);
    end = i - 1;
  }
}

// The text in pieces, what can't be seen as its marker. That is what shownPieces marks (hidden
// and direction-changing characters), and what looks like a plain space or like nothing: the
// other spaces, the braille blank and private-use characters, which an approval card marks too.
const LOOKALIKE = new RegExp('[\\p{Zs}\\p{Co}\\u{2800}]', 'u');
function pieces(text) {
  const out = [];
  for (const p of shownPieces(text)) {
    if (p.hidden) { out.push(p); continue; }
    let run = '';
    for (const ch of p.text) {
      if (ch === ' ' || !LOOKALIKE.test(ch)) { run += ch; continue; }
      if (run) out.push({ text: run, hidden: false });
      out.push({ text: `⟦U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}⟧`, hidden: true });
      run = '';
    }
    if (run) out.push({ text: run, hidden: false });
  }
  return out;
}

export const HIDDEN_WHY = 'No Copy button: this holds characters that can\'t be seen or that change how it reads. They are marked ⟦ ⟧ here. Ask Jarvis to send it again.';
export const PART_WHY = 'No Copy button: only the start of this is here. All of it is in the Chat tab.';
const NAME_MAX = 60;

// A code block as the page draws it. `block` is the parser's; `cut` says that the message is
// only its start (a long reply on a card), so a block that never closes may be half a command.
// What is drawn is what is copied, character for character.
export function codeView(block, { cut = false } = {}) {
  const text = dropLastBreaks(block.text);
  const parts = pieces(text);
  const hidden = parts.some(p => p.hidden);
  const why = hidden ? HIDDEN_WHY : cut && block.open === true ? PART_WHY : null;
  const can = why === null && text.trim() !== '';
  const lines = text.split('\n');
  const first = [...(lines.find(l => l.trim() !== '') ?? '').trim()];
  return {
    text, lines, pieces: hidden ? parts : null, why, can,
    hint: can && lines.length > 1 ? `${lines.length} lines. Pasted into a terminal, each may run on its own.` : null,
    name: `${first.slice(0, NAME_MAX).join('')}${first.length > NAME_MAX ? '…' : ''}${lines.length > 1 ? `, ${lines.length} lines` : ''}`
  };
}

// A line in pieces, `stay` true on each one or two hyphens with what follows them: a browser
// may break a line after a hyphen, and half of `--log` at the end of a line reads as another
// option. The pieces are the line, whole and in order.
export function hyphenRuns(line) {
  return line.split(/(-{1,2}[^\s-]?)/).filter(t => t !== '').map(t => ({ text: t, stay: t[0] === '-' }));
}

// ---- the clipboard ----

// Both are called right in the tap: a browser gives the clipboard to nothing else. A browser
// that has none (a page not on https), or refuses, or whose own Paste prompt was turned down,
// answers false or null.
//
// The text of a long paste may still be on its way when he copies something else (paste-chip.js). The later copy
// counts, so each one begins here and ends the one before it, which would land over it later. Answers the
// signal that the copy begun now is over.
let coming = null;
export function startClip() {
  coming?.abort();
  coming = new AbortController();
  return coming.signal;
}
export async function writeClip(nav, text) {
  startClip();
  try { await nav.clipboard.writeText(text); return true; } catch { return false; }
}
export async function readClip(nav) {
  try { const t = await nav.clipboard.readText(); return typeof t === 'string' ? t : null; } catch { return null; }
}

// ---- the result, into the box ----

const n = v => v.toLocaleString('en-US');
const breaks = s => s.replace(/\r\n?/g, '\n');
export const REFUSED = 'This device didn\'t give the page its clipboard. Paste it yourself: hold a finger on the box and pick Paste, or press Cmd+V.';
export const EMPTY = 'There is no text on the clipboard. Copy the result first, then tap Paste the result again.';
export const SAME = 'The clipboard still holds the command, not its result. Copy what came back, then tap Paste the result again.';
export const TWICE = 'That is in the box already.';
const tooLong = (size, room) => `The clipboard holds ${n(size)} characters, and ${room > 0 ? `only ${n(room)} fit` : 'nothing more fits'} in this message. Nothing was put in the box. Copy less of it: its last lines, for example.`;

// The box after a tap on Paste the result: { text, added, note }, `text` null when nothing goes
// in, `added` what Take it out takes out. The draft stays as it is, with the result under it in a code block whose fence is longer
// than any run of backticks in it, so no line of the result can end the block. The line break
// after the block keeps what he types next out of it. All of it goes in, or none.
export function pasteInto({ draft, clip, command, max = MAX_TEXT }) {
  const none = note => ({ text: null, added: null, note });
  if (clip === null) return none(REFUSED);
  const result = dropLastBreaks(breaks(clip));
  if (result.trim() === '') return none(EMPTY);
  if (result.trim() === command.trim()) return none(SAME);
  const fence = '`'.repeat(Math.max(3, 1 + (result.match(/`+/g) ?? []).reduce((most, run) => Math.max(most, run.length), 0)));
  const block = `${fence}\n${result}\n${fence}\n`;
  if (draft.includes(block)) return { text: null, added: block, note: TWICE };
  const had = draft.trim() === '' ? '' : draft;
  const added = `${had === '' || had.endsWith('\n\n') ? '' : had.endsWith('\n') ? '\n' : '\n\n'}${block}`;
  const text = had + added;
  // (`over`: what did not fit, for long-paste.js to make a file of.)
  if (text.length > max) return { ...none(tooLong(result.length, max - (text.length - result.length))), over: result };
  const lines = result.split('\n').length;
  return { text, added, note: `Pasted ${lines === 1 ? 'one line' : `${n(lines)} lines`}. Read it before you send it: a result can hold a password or a key.` };
}

// The box without what Paste the result put there, or null when that has been changed since.
export function takeOut(text, added) {
  const at = text.lastIndexOf(added);
  return at === -1 ? null : text.slice(0, at) + text.slice(at + added.length);
}

// A paste by hand that would not fit: the browser cuts it to the box's limit and says nothing.
// The words to show instead of pasting, or null when all of it fits. (They are shown only where it can't go
// as a file instead: long-paste.js, takePaste.)
export function handPaste({ text, start, end, clip, max = MAX_TEXT }) {
  const size = breaks(clip).length;
  const room = max - (text.length - (end - start));
  return size > room ? tooLong(size, room) : null;
}
