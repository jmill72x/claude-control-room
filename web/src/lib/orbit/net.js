// When a part of the page can't be drawn (docs/next/2026-12-25-message-net.md): what is said, what a
// message, a post and an approval card fall back to, and how a fault is told. Plain functions, no
// React and no DOM; checked by web/test/orbit-net.test.js. Drawn by orbit/Net.jsx.
//
// What holds:
// - What falls back shows its text as it was written, whole, and a line that says so. Nothing here
//   parses, shortens or marks it, for that is what may just have failed.
// - A fault is told once for each kind of thing, in fixed words and the error's own class. Never a
//   text, and never the error's message, which may quote one.
// - An approval card's text holds every part that a verdict is given for (chat.js, shownInput), or
//   there is none: cardWritten throws, and the card then offers no Allow.
import { cardWords, eventLine, failedLine, hasMarker, restoredLine, shownInput, viaWords, writtenWords } from './chat.js';

export const AS_WRITTEN = "Shown as it was written: this page couldn't lay it out.";
export const AS_WRITTEN_SHORT = '(shown as written)';
export const NOT_DRAWN = "This part couldn't be drawn.";
export const CARD_WRITTEN = "This page couldn't lay this request out, so here is all of it as it was sent.";
export const CARD_UNSHOWN = "This page can't show what this request asks, so it can't be allowed here. You can deny it, or answer it at the Mac mini.";
export const CARD_LOST = "Jarvis asks for something, and this page couldn't draw the card. It can't be answered here: answer it at the Mac mini, or reload the page.";
export const CARD_LOST_OVER = "A card that is over couldn't be drawn.";
export const LINES_LOST = "What kind of request this is couldn't be drawn. Read the request itself.";
export const ASK_LOST = 'Something waits for Face ID, and this page couldn\'t draw its card. Reload the page, or use another device.';
export const ALERT_LOST = "One alert couldn't be drawn.";
export const SHEET_LOST = "That couldn't be opened here.";
export const ROW_LOST = "The question of the day couldn't be drawn, so it can't be answered here. Reload the page.";
export const ROW_KEPT = 'What you wrote for it is kept on this device.';
export const STRIP_LOST = "What you type here is your answer to the question of the day, not a message to Jarvis. This page couldn't draw the rest of this.";
export const OK_LOST = "Nothing was sent. This reads as an OK, and this page couldn't ask who it is for. If it is for Jarvis, put the question back and type it again as a message.";
export const ANSWER_LOST = "This page couldn't work out how your answer stands, so it can't be sent from here. Your words are kept: reload the page, or put the question back.";
// The same two where the device could not store his words: a reload would lose them.
export const ROW_UNKEPT = "The question of the day couldn't be drawn, so it can't be answered here. This page couldn't keep what you wrote for it on this device either. Copy it from here before you reload the page:";
export const ANSWER_UNKEPT = "This page couldn't work out how your answer stands, so it can't be sent from here. It couldn't keep your words on this device either. Copy them from the box before you reload the page.";

// Every kind of thing with a net under it, in the words a fault is told in.
export const KINDS = Object.freeze({
  message: 'a message in Chat', post: 'a post in the Feed', brief: 'a brief', card: 'a board card\'s words', words: 'a text', name: 'a name in a text', choices: 'the choices under a message',
  approval: 'what an approval card asks', approvaltext: 'an approval card\'s plain text', approvalline: 'an approval card\'s first lines', approvalcard: 'an approval card', ask: 'a Face ID request',
  story: 'the question of the day', storybox: 'the question over the message box', newthing: 'the line about a new thing',
  sheet: 'a sheet over the page', strip: 'a line at the top of the page', today: 'the things for today',
  chat: 'the Chat tab', feed: 'the Feed tab', board: 'the Board tab', overview: 'the Overview', desk: 'a desk', stand: 'the desk screen',
  // No net holds these two: the page's last boundary (ErrorBoundary.jsx), and an error that nothing caught.
  page: 'the whole page', script: 'a script of the page'
});
export const TABS = Object.freeze({ chat: 'Chat', feed: 'The Feed', board: 'The Board', overview: 'The Overview', desk: 'This desk', stand: 'This screen' });

export const CLASSES = Object.freeze(['TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'DOMException', 'Error']);
// An error's class, as one of those. The browser's own (DOMException) carries a name of its kind.
export function classOf(error) {
  try {
    const name = error?.name;
    if (CLASSES.includes(name)) return name;
    if (typeof DOMException === 'function' && error instanceof DOMException) return 'DOMException';
  } catch { /* an error that can't be read is an error */ }
  return 'Error';
}
export const faultLine = (kind, error) => `JarvisOS couldn't draw ${Object.hasOwn(KINDS, kind) ? KINDS[kind] : 'a part of the page'} (${classOf(error)}).`;

// `say(line)` is the console, `count()` the page's own count of script errors, which "Check this
// iPhone" sends on (orbit/checkPage.js), `tell` the page's report to the server (broke.js), which
// never throws. `n`: a message's number.
export function createFaults({ say, count, tell = () => {} }) {
  const said = new Set();
  const tries = new Set();
  const noted = (kind, error, n = null) => {
    count();
    tell(kind, 'drawing', error, n);
    if (said.has(kind)) return;
    said.add(kind);
    say(faultLine(kind, error));
  };
  return {
    noted,
    // Something worked out for the whole page: `other` when it fails. It may be worked out each
    // second, so it counts once.
    tried(kind, work, other) {
      try { return work(); } catch (error) {
        if (!tries.has(kind)) { tries.add(kind); noted(kind, error); }
        return other;
      }
    }
  };
}

// ---- as it was written ----

// Any value as a text that React can draw.
export function written(v) {
  if (typeof v === 'string') return v;
  if (v === undefined || v === null) return '';
  try { return JSON.stringify(v) ?? String(v); } catch { return ''; }
}

const WHO = { jeff: 'You', jarvis: 'Jarvis' };
export const NOTICE = 'JarvisOS notice';
export const NOT_SENT = 'Not sent.';
// A message: who, the whole text, and the names of its files. `notice`: any other thing in the thread (an
// event, a request, a stop), whose words may come from outside: never under Jarvis's name or in his bubble.
// `marks`: what the message's own line says of it, each worked out by itself, for one may be what failed.
export const STOP_UNDELIVERED = "Not delivered: Jarvis's channel did not take it in time";
const MARKS = [
  m => (m.kind === 'event' || m.kind === 'permission' ? eventLine(m).note : null),
  m => (m.kind === 'stop' && m.state === 'undelivered' ? STOP_UNDELIVERED : null),
  m => (m.kind === 'chat' ? writtenWords(m) : null),
  m => (m.kind === 'chat' && m.from === 'jeff' && viaWords(m) ? `via ${viaWords(m)}` : null)
];
export function messageWritten(m) {
  const files = Array.isArray(m?.attachments) ? m.attachments.map(a => written(a?.name)).filter(Boolean) : [];
  const notice = m?.kind !== 'chat' || !Object.hasOwn(WHO, m?.from);
  return { who: notice ? NOTICE : WHO[m.from], notice, mine: !notice && m.from === 'jeff', text: written(m?.text), files, marks: MARKS.map(f => { try { return written(f(m)); } catch { return ''; } }).filter(Boolean), unsent: Boolean(m?.failed) };
}
export const POST_CUT = 'The post was too long to keep whole: this is its start.';
export const postWritten = post => ({ who: written(post?.agent), title: written(post?.title), text: written(post?.text), cut: post?.truncated === true ? POST_CUT : null });

// ---- the question of the day ----

// Where the row's view or the box can't be worked out: a line and no button, and his words as they are
// kept, which can't be sent from here.
export const LOST_ROW = Object.freeze({ kind: 'line', say: `${ROW_LOST} ${ROW_KEPT}`, note: null, act: null, held: false });
// Not stored on the device (`saved`): the line has his words themselves, as they stand in the page.
export function lostRow(state) {
  if (state?.saved !== false) return LOST_ROW;
  const words = Object.values(state.drafts ?? {}).map(d => written(d?.text)).filter(t => t.trim() !== '').join('\n\n');
  return words === '' ? { ...LOST_ROW, say: ROW_LOST } : { ...LOST_ROW, say: ROW_UNKEPT, note: words };
}
export function answerLost(state, ref) {
  const text = written(state?.drafts?.[ref.id]?.text);
  const sending = state?.busy === ref.id;
  return { id: ref.id, today: state?.said?.question?.id === ref.id, text, blank: text.trim() === '', any: true, sending, canSend: false, label: sending ? 'Sending…' : 'Send', note: state?.saved === false ? ANSWER_UNKEPT : ANSWER_LOST, more: null };
}

// ---- an approval card ----

// Another value, and a card that fell is drawn anew: another request, or this one with other words.
export function cardReset(p) {
  try { return `${p?.requestId} ${cardWords(p)}`; } catch { return `${p?.requestId} ${p?.view}`; }
}
// Whether the request may still wait at the Mac mini: only a card that ended is over, and not one that
// refused itself while its call looked open, nor one that nothing is known of.
export const mayWait = p => p?.view !== 'closed' || p.state === 'unsure' || (p.state === 'refused' && p.refusedAs === 'open');
export const lostLine = p => (mayWait(p) ? CARD_LOST : CARD_LOST_OVER);
// What became of a tap that was sent before the card fell, or null: also where the card's end is that tap's.
export function lostTap(p) {
  const f = p?.failed;
  if (!f || (!f.pending && p.state === { allow: 'allowed', deny: 'denied' }[f.tap])) return null;
  return failedLine(f);
}
export const NO_PREVIEW = 'No input preview.';
export const RESTORED_UNKNOWN = 'This request may have come back after a restart.';
// The ordinary card marks each of these; here one line says that they are there. The lines are counted
// here as exactRows (chat.js) does it, and not by it: that may be what failed.
export function spacingLine(exact) {
  if (typeof exact !== 'string' || !/\t|\n|  |^ | $/.test(exact)) return null;
  const lines = exact.split('\n');
  const n = lines.length > 1 && lines.at(-1) === '' ? lines.length - 1 : lines.length;
  return `Look closely at the exact command: it has tabs, line breaks or extra spaces, which are not marked here. It has ${n} ${n === 1 ? 'line' : 'lines'}.`;
}

// An approval card's request, [{ label, text }], and what must be said with it. It takes strings
// alone, puts nothing in their place, and looks once more that nothing a verdict covers is missing.
export function cardWritten(p) {
  const rows = [];
  const put = (label, v) => {
    if (v === undefined || v === null || v === '') return;
    if (typeof v !== 'string') throw new TypeError('not a text');
    rows.push({ label, text: v });
  };
  put('Tool', p.tool);
  put('The exact command', p.exact);
  put('The request, as it was relayed', p.inputPreview);
  if (!p.inputPreview) for (const f of Array.isArray(p.fields) ? p.fields : []) put(written(f?.[0]) || 'input', f?.[1]);
  put('Jarvis\'s own summary', p.description);
  put('Why it asks', p.why);
  put('Note', p.exactNote);
  const covered = JSON.parse(shownInput(p)).map(x => (x !== null && typeof x === 'object' && !Array.isArray(x) ? x.note : x));
  if (rows.length === 0 || !covered.every(x => x === '' || rows.some(r => r.text === x))) throw new Error('not all of it');
  let hidden = null; // not known
  try { hidden = hasMarker(p); } catch { /* said as not known */ }
  let back = RESTORED_UNKNOWN;
  try { back = restoredLine(p); } catch { /* said as not known */ }
  const notes = [
    spacingLine(p.exact),
    p.inputPreview || (Array.isArray(p.fields) && p.fields.length > 0) ? null : NO_PREVIEW,
    hidden === true ? 'Part of this request is hidden, masked or cut short: this card does not show all of it.' : null,
    hidden === null ? 'Part of this request may be hidden, masked or cut short.' : null,
    back
  ].filter(Boolean);
  return { rows, notes };
}

// ---- the lines at the top ----

// Other values, and a line that fell is drawn anew: another alert, or a chip that says other things. No
// time in them, or one that keeps failing would be tried each minute.
const keyOf = work => { try { return JSON.stringify(work()); } catch { return ''; } };
export const alertsReset = alerts => keyOf(() => alerts.map(a => a?.key ?? a?.text));
export const chipReset = chip => keyOf(() => chip && [chip.tone, chip.lead?.state, chip.working?.map(w => w.name), chip.next?.text]);
