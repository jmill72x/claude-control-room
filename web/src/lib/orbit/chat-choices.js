// "Answer here" (single-pane build 52): the buttons under Jarvis's newest message when it lists
// choices as (a), (b), (c). Which choices a message has is choice-rule.js's; server/lib/chat-choices.mjs
// decides whether a tap goes, waits the ten seconds and sends the letter. Plain functions and a small
// controller with the page's calls passed in, checked by web/test/orbit-chat-choices.test.js;
// Choices.jsx draws and chatChoices.js wires.
//
// What goes with a tap is the message's id, the letter and the hash of the text as this page drew it,
// never the choice's words. A tap with no network is not kept for later: the page says that nothing
// was sent. The page never sends one by itself.
import { choicesOf, LETTERS, namesStep } from './choice-rule.js';
import { writtenAt } from './chat.js';

// The server's own limits (a server test holds each to it).
export const CHOICE_AGE_MS = 12 * 3600e3;
// The buttons take no tap this long after they came, after the thread moved, and after a scroll.
export const HOLD_MS = 700;
// How long a wait that ended with a stop of the server is looked for in the thread before it is said.
export const LOOK_MS = 3000;
// How long a line that nobody closes holds back a new build's reload.
export const LINE_HOLD_MS = 3600e3;

const MESSAGE_ID = /^m_[a-z0-9]{6,24}$/;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isLetter = v => typeof v === 'string' && v.length === 1 && LETTERS.includes(v);
const isTap = v => isObject(v) && typeof v.message === 'string' && MESSAGE_ID.test(v.message) && isLetter(v.letter);

// The status's `choice`, checked, or null: a server from before the buttons says nothing of them,
// and then there are none.
export function cleanChoice(c) {
  if (!isObject(c) || typeof c.run !== 'string' || !Number.isSafeInteger(c.n)) return null;
  const lost = isTap(c.lost) && typeof c.lost.say === 'string' && Number.isFinite(c.lost.at) ? { message: c.lost.message, letter: c.lost.letter, at: c.lost.at, say: c.lost.say.slice(0, 200) } : null;
  return { run: c.run, n: c.n, on: c.on === true, tap: isTap(c.tap) ? { message: c.tap.message, letter: c.tap.letter } : null, lost };
}

// The newest message either of them wrote in the chat, one of his still on its way included: not an
// event, a notice, an approval card or the answer to one.
export function newestSaid(list) {
  for (let i = list.length - 1; i >= 0; i--) if (list[i].kind === 'chat' && (list[i].from === 'jarvis' || list[i].from === 'jeff')) return list[i];
  return null;
}

// The message a tap on a choice sent (server/lib/choice-note.mjs), or null: which message it answers.
export function choiceOn(m) {
  const r = m?.meta?.ref;
  return m?.from === 'jeff' && m?.kind === 'chat' && isObject(r) && r.type === 'choice' && isTap({ message: r.id, letter: r.letter }) && Number.isFinite(r.sentAt) ? { message: r.id, letter: r.letter, sentAt: r.sentAt } : null;
}
// The small line on that bubble.
export function choiceMark(m) {
  const c = choiceOn(m);
  return c === null ? null : `answers Jarvis, ${writtenAt(c.sentAt, m.at)}`;
}
const answered = (list, message) => list.some(m => choiceOn(m)?.message === message);

// What stands under a message, or null: { message, mode: 'ask', text, choices, step } or
// { message, mode: 'wait', letter, undo }. `step`: it names a step that may need his own words, so
// PICKS stands under the buttons. `cardsUp`: something waits for him above the message box.
// It stays while that is so for a tap that waits, whose Undo is still his.
export function choicesUnder({ state, messages, now, cardsUp = false }) {
  const { choice, busy } = state;
  if (choice === null) return null;
  if (choice.tap !== null) return { message: choice.tap.message, mode: 'wait', letter: choice.tap.letter, undo: busy === null };
  if (busy?.what === 'tap') return { message: busy.message, mode: 'wait', letter: busy.letter, undo: false };
  if (!choice.on || cardsUp || busy !== null) return null;
  const m = newestSaid(messages);
  if (m === null || m.from !== 'jarvis' || (m.meta?.routine ?? null) !== null || !(now - m.at <= CHOICE_AGE_MS)) return null;
  const choices = choicesOf(m.text);
  return choices.length === 0 ? null : { message: m.id, mode: 'ask', text: m.text, choices, step: namesStep(m.text) };
}

export const PICKS = 'A tap picks. It is not your go-ahead.';
export const sendingWords = letter => `Sending (${letter})…`;
export const UNDO_BUTTON = 'Undo';
export const notSent = (letter, why) => `Your (${letter}) was not sent. ${why}`;
export const OFFLINE = 'You\'re offline, and it is not waiting either. Tap again when you\'re back.';
export const NO_HASH = 'This page can\'t check what it showed. Type your answer.';
export const STOPPED ='JarvisOS restarted while it waited. Tap again.';
export const maybeSent = letter => `JarvisOS did not answer, so your (${letter}) may not have gone. If it did, it shows here.`;
export const maybeUndone = letter => `JarvisOS did not answer the Undo, so your (${letter}) may still go.`;

// The lines about taps that did not go, { key, text, at }, without those he has closed.
function linesOf({ state, messages, now }) {
  const { choice, note, saw, closed } = state;
  const lines = [];
  if (note !== null && !(note.unsure && (choice?.tap?.message === note.message || answered(messages, note.message)))) lines.push({ key: `note:${note.at}`, text: note.text, at: note.at });
  if (choice?.lost) lines.push({ key: `lost:${choice.lost.at}`, text: notSent(choice.lost.letter, choice.lost.say), at: choice.lost.at });
  // It waited on a server that has stopped since, and never came into the thread.
  if (saw !== null && saw.endedAt !== null && now - saw.endedAt >= LOOK_MS && !answered(messages, saw.message)) lines.push({ key: `stopped:${saw.endedAt}`, text: notSent(saw.letter, STOPPED), at: saw.endedAt });
  return lines.filter(l => !closed.includes(l.key));
}

// The one line over the message box, { key, text }, or null: what became of a tap that did not go.
// One he has closed does not come back.
export function choiceNote(at) {
  const line = linesOf(at)[0];
  return line === undefined ? null : { key: line.key, text: line.text };
}

// `choice` the server's word (cleanChoice); `busy` a tap or an Undo on its way, { what, message,
// letter }; `note` what became of the last one made here; `saw` the last tap this page saw wait, and
// when the server it waited on turned out to have stopped; `closed` the lines he has closed.
// Whether a new build's reload has to wait (orbit/buildWatch.js) for a tap that is on its way or waits.
export const choiceHolds = state => state.busy !== null || (state.choice?.tap ?? null) !== null;
// And until when for a line about one that is there or about to come: a time, or null for no line. It
// is in this page only, but nothing in it is unsent, so one that nobody closes ends its hold by itself.
export function lineHoldsUntil({ state, messages }) {
  const lines = linesOf({ state, messages, now: Infinity });
  return lines.length === 0 ? null : Math.max(...lines.map(l => l.at)) + LINE_HOLD_MS;
}

export const NO_CHOICE = Object.freeze({ choice: null, busy: null, note: null, saw: null, closed: Object.freeze([]) });

// `api`: { tap(body), undo(body) }, each the server's answer, or an error with its `status` and `body`
// (none of them when nothing answered). `hash(text)` is a promise of the sha256.
export function createChoiceDesk({ api, hash, online = () => true, now = Date.now }) {
  let state = NO_CHOICE;
  let round = 0; // a clear makes an answer on its way too old
  const listeners = new Set();
  const set = patch => { state = { ...state, ...patch }; for (const fn of [...listeners]) fn(); };

  // The server's word, from a status or an answer. An older one of the same server's is dropped.
  function heard(raw) {
    const choice = cleanChoice(raw);
    const had = state.choice;
    if (choice !== null && had !== null && choice.run === had.run && choice.n < had.n) return;
    let saw = state.saw;
    if (choice?.tap) saw = { ...choice.tap, run: choice.run, endedAt: null };
    else if (choice !== null && saw !== null) {
      if (saw.run === choice.run) saw = null; // it went, was undone, or is `lost`
      else if (saw.endedAt === null) saw = { ...saw, endedAt: now() };
    }
    set({ choice, saw });
  }

  const noted = (message, text, unsure = false) => ({ message, text, unsure, at: now() });
  async function ask(what, { message, letter }, call, failed) {
    if (state.busy !== null) return;
    if (!online()) { set({ note: noted(message, notSent(letter, OFFLINE)) }); return; }
    const mine = ++round;
    set({ busy: { what, message, letter }, note: null, ...(what === 'tap' ? { saw: null } : {}) });
    let note = null, answer = null;
    try {
      answer = await call();
    } catch (err) {
      answer = err?.body ?? null;
      // No answer, or one from in front of a server that is not there: it may have been taken.
      note = Number.isInteger(err?.status) && err.status < 500 ? noted(message, what === 'tap' ? notSent(letter, String(err.message)) : String(err.message)) : noted(message, failed(letter), true);
    }
    if (mine !== round) return;
    if (isObject(answer?.choice)) heard(answer.choice);
    set({ busy: null, note });
  }

  return {
    get: () => state,
    subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
    heard,
    // `text` is the message's as it was drawn when he tapped.
    tap: ({ message, letter, text }) => ask('tap', { message, letter }, async () => {
      const composedAt = now();
      let shown;
      try { shown = await hash(text); } catch { throw Object.assign(new Error(NO_HASH), { status: 0 }); }
      return api.tap({ do: 'tap', message, letter, shown, composedAt });
    }, maybeSent),
    undo: ({ message, letter }) => ask('undo', { message, letter }, () => api.undo({ do: 'undo', message }), maybeUndone),
    close: key => set({ closed: [...state.closed, key].slice(-20) }),
    // The pairing ended: nothing of it stays.
    clear() { round += 1; state = NO_CHOICE; for (const fn of [...listeners]) fn(); }
  };
}
