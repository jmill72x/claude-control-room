// "New, where you are" (single-pane build 54): at the top of Chat, at most one line a day on each
// device, about one new thing he can try. The things are Try it once's own (try-once.js) and so are
// the answers. Plain functions, no React and no DOM; checked by web/test/orbit-new-here.test.js.
// Drawn by orbit/NewHere.jsx.
//
// What holds:
// - One thing a day on a device, by the device's own calendar. The same line may stand there again
//   that day, each time Chat opens, until he taps something on it. A thing gets TURNS days at most.
// - Never one he has used on this device already (proven.js), said anything about, on any device; one that has no place to show; or one the
//   server does not name (it leaves out what it has not, or has switched off).
// - It comes only as Chat opens, at the thread's end, and never later in the visit. It lies over the
//   thread, so nothing moves when it comes or goes (new-here.css), and only where nothing that
//   came after the last message he wrote in Chat itself (`firstToRead`), and not the message box, is
//   under it or close to it (`isClear`).
// - With a card or the answer buttons up there is none (`holdsBack`).
// - It goes, for that visit, once anything else wants his eye: `holdsBack`.
// - Kept in this browser alone: the day, the thing, how often each was shown, and the stop. A
//   browser that keeps nothing shows no line, since it would forget the cross.
import { deviceWord, rowText, rowsFor, saidOf, usedOn } from './try-once.js';

// THE ONE SWITCH FOR ALL: false, and a build of the page, and no device shows the line.
export const NEW_HERE_ON = true;

export const NEW_HERE_KEY = 'jos-new-here';
export const TURNS = 2;
// It comes this soon after Chat opened, or not on this visit; and this long after all is there.
export const OPEN_MS = 4000;
export const SETTLE_MS = 400;
// No button takes a tap this long after the line came, changed or moved, or after a scroll.
export const HOLD_MS = 700;
// "Not for me" and the stop leave a line with Undo for this long.
export const SAID_MS = 10_000;
// The room it needs under it, and how far from the end he may be.
export const CLEAR_PX = 16;
export const END_PX = 48;

// ---- what this browser keeps ----

const DAY = /^\d{4}-\d\d-\d\d$/;
const ID = /^[a-z][a-z0-9-]{1,23}$/;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const pad = n => String(n).padStart(2, '0');
export const dayOf = now => { const d = new Date(now); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const NOTHING = Object.freeze({ stopped: false, day: null, id: null, done: false, shown: Object.freeze({}) });

// The kept text, checked. One that can't be read counts as nothing kept.
export function parseKept(raw) {
  let k;
  try { k = JSON.parse(raw); } catch { return NOTHING; }
  if (!isObject(k)) return NOTHING;
  const whole = typeof k.day === 'string' && DAY.test(k.day) && typeof k.id === 'string' && ID.test(k.id);
  const shown = Object.fromEntries(Object.entries(isObject(k.shown) ? k.shown : {}).filter(([id, n]) => ID.test(id) && Number.isSafeInteger(n) && n > 0).slice(0, 60));
  return { stopped: k.stopped === true, day: whole ? k.day : null, id: whole ? k.id : null, done: whole && k.done === true, shown };
}

// The line is up: the day's thing, counted once for the day.
export function noteShown(kept, id, now) {
  const day = dayOf(now);
  if (kept.day === day && kept.id === id) return kept;
  return { ...kept, day, id, done: false, shown: { ...kept.shown, [id]: (kept.shown[id] ?? 0) + 1 } };
}
// The cross: no more today. Show me: nor on another day here, he has seen where it is.
export const noteClosed = kept => ({ ...kept, done: true });
export const noteFollowed = kept => ({ ...kept, done: true, shown: { ...kept.shown, [kept.id]: TURNS } });
export const noteStopped = (kept, stopped) => ({ ...kept, stopped, done: true });
// Undo, of either.
export const noteBack = kept => ({ ...kept, stopped: false, done: false });

// ---- which thing ----

// The day's thing for this device, or null. `tried`, `used`, `on`, `app`: useTried's.
export function pickNew({ kept, tried, used = null, on, app = false, now, rows, enabled = NEW_HERE_ON }) {
  if (enabled !== true || kept.stopped || tried === null || on === null) return null;
  const fits = rowsFor({ tried, on, app, now, rows }).filter(r => r.to !== null && r.to !== 'morning' && !saidOf(tried, r.id) && !usedOn(used, r.id, on));
  const day = dayOf(now);
  // A clock that went back over midnight has had this day's line. Further back, it was wrong before.
  if (kept.day !== null && (kept.day === day || kept.day === dayOf(now + 24 * 3600e3))) return kept.done ? null : fits.find(r => r.id === kept.id) ?? null;
  const times = r => kept.shown[r.id] ?? 0;
  // Those never shown first, then the newest; of one day the list's order.
  return fits.filter(r => times(r) < TURNS).sort((a, b) => times(a) - times(b) || (a.since < b.since ? 1 : a.since > b.since ? -1 : 0))[0] ?? null;
}

// ---- when it keeps away ----

// What wants his eye before a new thing does, as one word, or null.
//   cardsUp   an approval card, or anything else over the message box
//   choices   choicesUnder's: buttons under Jarvis's message, or a tap of his that waits
//   lost      a line on a tap that did not go; `jump` one on a message being looked for
//   away      the address names a message, or the chat's menu, search, settings or a picture is open;
//             `dialog`: any dialog is, an item's sheet or Find
//   banner    bannerFor's
//   box       the message box: chatDraft's draft and outBox's state; `typing`: the cursor is in it
//   messages  the thread's
export function holdsBack({ cardsUp, choices, lost, jump, away, dialog, banner, draft, box, typing, messages }) {
  if (cardsUp) return 'card';
  if (choices !== null || lost !== null) return 'choices';
  if (jump !== null || away || dialog) return 'elsewhere';
  if ((banner.runbook ?? null) !== null || banner.tone === 'waiting') return 'banner';
  if (box.noting) return 'voice';
  if (draft.text !== '' || draft.files.length > 0 || (draft.ref ?? null) !== null || (draft.replyTo ?? null) !== null || box.adding > 0 || box.aside !== null || typing) return 'draft';
  if (messages.some(m => m.from === 'jeff' && !Number.isInteger(m.seq))) return 'unsent';
  return null;
}

// Whether he wrote it in Chat, with the thread before him: typed or spoken there, about a thing too, or
// a tap on a choice under the message it answers. Not an answer from a card, a request made with a
// button elsewhere, a Shortcut's or a shared one, nor one that reached the thread over five minutes after he
// wrote it (`composedAt`). Only what is listed counts: a mark of a new kind doesn't, until it is added here.
const MARKS = new Set(['tappedAt', 'voice', 'ref']);
export const FROM_CHAT = new Set(['item', 'post', 'file', 'try', 'choice']);
const inChat = ({ from, kind, meta }) => from === 'jeff' && kind === 'chat'
  && Object.keys(meta ?? {}).every(k => MARKS.has(k)) && ((meta?.ref ?? null) === null || FROM_CHAT.has(meta.ref.type));

// The first message he may still have to read: the one after his last from Chat, or an earlier one of
// Jarvis's that was stored after he tapped Send on that. With neither, his own.
export function firstToRead(messages) {
  const last = messages.findLastIndex(inChat), sent = messages[last]?.meta?.tappedAt;
  const crossed = messages.findIndex((m, i) => i < last && m.from === 'jarvis' && m.at > sent);
  if (crossed !== -1) return messages[crossed].id;
  return (messages[last + 1] ?? messages[last])?.id ?? null;
}

// Whether the line may lie there. `line` and `first` are boxes on the screen ({ top, bottom }; `first`
// null when its message is not drawn), `box` the top of the message box's part, `end` how far the
// thread is from its end and `up` how far it can go up: one that can't would leave what is under the line hidden.
export function isClear({ line, first, box, end, up }) {
  return first !== null && end <= END_PX && up >= line.bottom - line.top && line.bottom + CLEAR_PX <= first.top && line.bottom + CLEAR_PX <= box;
}

// ---- its words ----

export const SHOW = 'Show me';
export const NOT_FOR_ME = 'Not for me';
export const CLOSE = 'Not today';
export const STOP = 'Stop showing new things here';
export const UNDO = 'Undo';
export const newWords = (row, on) => { const t = rowText(row, on); return { title: `New: ${t.name}.`, say: t.say }; };
export const GONE = 'Gone, on all your devices.';
export const stoppedWords = on => `New things no longer show in Chat on this ${deviceWord(on)}.`;
// The stop was not kept: in the place of the thing's words, so the line grows no taller.
export const notStopped = on => `This ${deviceWord(on)} could not save that, so new things still show here. Try again.`;
// Its Undo, or Show them again (`on` null), was not kept.
export const stillStopped = on => `This ${deviceWord(on) ?? 'device'} could not save that, so they stay stopped. Try again.`;
export const AGAIN = 'Show them again';
