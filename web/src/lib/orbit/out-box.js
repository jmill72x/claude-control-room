// The message box's side of Stepping out (stepping-out.js): how its draft gets into the one message
// being written (chat-draft.js). Nothing here sends or stores.
// Checked by web/test/orbit-stepping-out.test.js.
//
// Two rules. What is in the box already is never lost and never mixed with this: with anything
// there the draft stays out, unless he sets his own aside, whole, and he takes that back himself.
// And the tap that filled the box does nothing else: Send, or an approval card's Allow or Deny, can
// stand where that button was, and Enter may have pressed it. So from that tap until a second
// after the box is drawn none of them takes a tap (`held`).
import { EMPTY_DRAFT, hasDraft } from './chat-draft.js';

export const HOLD_MS = 1000;

// `draft` is the page's (createDraft).
export function createOutBox({ draft, setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = t => clearTimeout(t) }) {
  let state = { made: null, aside: null, adding: 0, held: false }; // made: the draft's text, as it left the sheet
  let timer = null;
  const listeners = new Set();
  const set = patch => { state = { ...state, ...patch }; for (const fn of [...listeners]) fn(); };
  // His own words, a file (also one still being made ready), a thing or a reply over the box.
  // Not this sheet's own draft as it left it: a tap makes that again.
  const isMade = d => d.text === state.made && d.files.length === 0 && d.ref === null && d.replyTo === null;
  const isUsed = d => state.adding > 0 || (!isMade(d) && (hasDraft(d) || d.ref !== null || d.replyTo !== null));
  // The hold stands before the box changes, so nothing is drawn moved and not held.
  const fill = (next, patch) => {
    if (timer !== null) clearTimer(timer);
    timer = null;
    set({ ...patch, held: true });
    draft.set(next);
  };
  // The draft into the box; false, with nothing changed, when the box is in use.
  const put = text => {
    if (isUsed(draft.get())) return false;
    fill({ ...EMPTY_DRAFT, text }, { made: text });
    return true;
  };
  return {
    get: () => state,
    subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
    used: () => isUsed(draft.get()),
    put,
    // His own message out of the way first. One at a time, and not while a file is being added to it.
    // A box that is empty by now (its file could not be read) leaves nothing to set aside.
    canSetAside: () => state.adding === 0 && (state.aside === null || !isUsed(draft.get())),
    setAside(text) {
      if (state.adding > 0) return false;
      const was = draft.get();
      if (!isUsed(was)) return put(text);
      if (state.aside !== null) return false;
      fill({ ...EMPTY_DRAFT, text }, { made: text, aside: was });
      return true;
    },
    // And back, into an empty box, or over this sheet's draft as it left it.
    canPutBack: () => state.aside !== null && !isUsed(draft.get()),
    putBack() {
      if (state.aside === null || isUsed(draft.get())) return false;
      fill(state.aside, { made: null, aside: null });
      return true;
    },
    // The box was drawn: the first time since it was filled, its second starts.
    drawn() {
      if (!state.held || timer !== null) return;
      timer = setTimer(() => { timer = null; set({ held: false }); }, HOLD_MS);
    },
    adding: n => set({ adding: Math.max(0, state.adding + n) }),
    // The device is no longer paired: nothing of his stays in the page.
    forget: () => set({ made: null, aside: null })
  };
}
export const ASIDE = 'Your earlier message is set aside';
export const ASIDE_WAITS = 'Send or clear this one first, then it can go back.';
// What it says of the message set aside: never blank, also for one that is only a file, a reply
// (`quote` is that message's line) or a thing.
export const asideLine = (aside, quote) => [
  aside.text.replace(/\s+/g, ' ').trim(),
  aside.files.length > 0 && `${aside.files.length} file${aside.files.length === 1 ? '' : 's'}`,
  aside.ref !== null && `About: ${aside.ref.title}`,
  aside.replyTo !== null && `Reply to: ${quote}`
].filter(Boolean).join(' \u00b7 ') || 'A blank message';
