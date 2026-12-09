// What the Mac mini asks an approver's Face ID for (server/lib/machine-asks.mjs; board
// 14c24c04): the card's words, from the typed fields every chat status carries as
// `machineAsk` ({ id, kind, check, left, device, name }). The Mac's admin socket can be
// reached by any program running there, so turning a device into an approver, or
// making the code for a Shortcut key, happens only when an approver device confirms it
// here with Face ID. Checked by web/test/orbit-machine-ask.test.js.

const ID = /^[a-f0-9]{16}$/;
const CHECK = /^[A-Z]{4}$/;
// A name as the card shows it: one line, never empty.
const shown = (v, fallback) => (typeof v === 'string' && v.trim() ? v.trim() : fallback);

// How long is left, in words that only get shorter; null once nothing is.
export function askLeft(ms) {
  const s = Math.ceil(ms / 1000);
  if (!(s > 0)) return null;
  return s > 60 ? `${Math.ceil(s / 60)} minutes left` : `${s} s left`;
}

// When this page got a status's ask, on this device's own clock: `left` is the
// server's count of what remained as it made the status, so the card counts down from
// the moment the status arrived and never compares this device's clock with the
// server's. A status is a new object each time, so a later one starts the count again
// from its own `left`. `prev` is the last answer ({ ask, at }), or null.
export function noteAsk(prev, ask, at) {
  if (ask === null || typeof ask !== 'object') return null;
  return prev && prev.ask === ask ? prev : { ask, at };
}

// The card for a status's ask, or null: no ask, one this page can't read, or one whose
// time has run out. `elapsed` is the ms since this page got that status (noteAsk);
// `approver` is whether this device is marked approver (the status route's `device`).
export function askCard(ask, { elapsed = 0, approver = false } = {}) {
  if (ask === null || typeof ask !== 'object') return null;
  if (!ID.test(String(ask.id ?? '')) || !CHECK.test(String(ask.check ?? '')) || !Number.isFinite(ask.left)) return null;
  // A tick that is a moment behind the status's arrival is no time gained.
  const left = askLeft(ask.left - Math.max(0, Number.isFinite(elapsed) ? elapsed : 0));
  if (left === null) return null;
  let title, detail;
  if (ask.kind === 'approver-on') {
    const device = shown(ask.device, 'a device');
    title = `Let “${device}” allow permissions?`;
    detail = `The Mac mini was asked (bin/chat-pair approver) to mark ${device} as an approver: it could then answer Jarvis's permission requests with Allow, and set up Face ID for stops and restarts.`;
  } else if (ask.kind === 'shortcut-code') {
    const name = shown(ask.name, 'unnamed');
    title = `Make a code for the Shortcut key “${name}”?`;
    detail = `The Mac mini was asked (bin/chat-pair shortcut-code) for the one-time code of a new Shortcut key. Whoever enters that code gets a key that sends messages to Jarvis as you.`;
  } else {
    return null;
  }
  return {
    id: ask.id, kind: ask.kind, title, detail, check: ask.check, left,
    canConfirm: approver === true,
    // Said on a device that can't confirm, in place of the buttons.
    why: approver === true ? null : 'Only an approver device with Face ID can confirm or refuse this. Open JarvisOS on one.'
  };
}

// The pairing screen's "how to approve this code". The Mac mini approves only the first
// device (`first` true: nothing is paired yet); a later one is approved from a device
// already paired, and the Mac refuses its code. `first` comes with the code; after a
// reload it is unknown (null) and both ways are said. `command` is whether to show the
// bin/chat-pair line after the words.
export function pairHow(first) {
  if (first === true) return { text: 'Nothing is paired yet, so this first device is approved at the Mac mini. In its terminal run', command: true };
  if (first === false) return { text: 'Approve it from a device that is already paired: in its Chat tab open the menu, then Settings, then Approve another device, and enter this code.', command: false };
  return { text: 'Approve it from a device that is already paired (its Chat tab, the menu, Settings, Approve another device). Only the very first device is approved at the Mac mini instead, with', command: true };
}

export const ASK_CHECK_WORDS = 'Confirm only if you just ran that command yourself and the terminal shows the same check word. If not, refuse: something else on the Mac mini asked.';
// After the answer, for a moment, before the server's next status takes the card away.
export const ASK_DONE_WORDS = Object.freeze({ confirm: 'Confirmed. The terminal has the result.', refuse: 'Refused. Nothing was done.' });
