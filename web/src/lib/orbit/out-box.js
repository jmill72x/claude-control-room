// What a tap puts in the message box (chat-draft.js): Stepping out's draft (stepping-out.js), and a
// message back from its bubble. Nothing here sends or stores.
// Checked by web/test/orbit-stepping-out.test.js.
//
// Two rules. What is in the box already is never lost and never mixed with this: with anything
// there the draft stays out, unless he sets his own aside, whole, and he takes that back himself.
// And the tap that filled the box does nothing else: Send, or an approval card's Allow or Deny, can
// stand where that button was, and Enter may have pressed it. So from that tap until a second
// after the box is drawn none of them takes a tap (`held`).
import { backInBox, EMPTY_DRAFT, hasDraft } from './chat-draft.js';

export const HOLD_MS = 1000;

// `draft` is the page's (createDraft). `lines` keeps the line on what could not be added (left-out.js).
export function createOutBox({ draft, lines = { read: () => null, write: () => {} }, setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = t => clearTimeout(t) }) {
  // made: the draft's text, as it left the sheet. adding: files still being made ready, whatever tab
  // he is on. unread: the line on what could not be added, there when he comes back to the tab, and after the page loaded itself again.
  // noting: a voice note under way, or one that goes with what is in the box: 'message' or 'answer',
  // whichever it was begun for (voice-desk.js), else false.
  let state = { made: null, aside: null, adding: 0, unread: lines.read(), noting: false, held: false };
  let timer = null;
  let pairing = 0; // each one's files are its own
  const listeners = new Set();
  const set = patch => { state = { ...state, ...patch }; for (const fn of [...listeners]) fn(); };
  // His own words, a file (also one still being made ready), a thing or a reply over the box.
  // Not this sheet's own draft as it left it: a tap makes that again.
  const isMade = d => d.text === state.made && d.files.length === 0 && d.ref === null && d.replyTo === null;
  const isUsed = d => state.adding > 0 || state.noting !== false || (!isMade(d) && (hasDraft(d) || d.ref !== null || d.replyTo !== null));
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
    // Nor with a voice note: its words and its recording would come into the draft put there instead.
    // A box that is empty by now (its file could not be read) leaves nothing to set aside.
    canSetAside: () => state.adding === 0 && !state.noting && (state.aside === null || !isUsed(draft.get())),
    setAside(text) {
      if (state.adding > 0 || state.noting) return false;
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
    // A message back from its bubble, into an empty box only: a file still being made ready or a voice
    // note under way is a message already.
    takeBack(m) {
      const next = state.adding > 0 || state.noting ? null : backInBox(draft.get(), m);
      if (next === null) return false;
      fill(next, { made: null });
      return true;
    },
    // What a voice note was begun with (note-about.js), over an empty box again. The note itself is no
    // reason against it, nor is a reply to a message that is `gone`: that one is not drawn.
    over({ ref, replyTo, gone = null }) {
      const d = draft.get();
      if (state.adding > 0 || hasDraft(d) || d.ref !== null || (d.replyTo !== null && d.replyTo !== gone)) return false;
      fill({ ...EMPTY_DRAFT, ref, replyTo }, { made: null });
      return true;
    },
    // The question of the day over an empty box (orbit/storyBox.js): `ref` names it, and what he writes
    // from then on is kept with it, not here. False, with nothing changed, when the box is in use.
    answer(ref) {
      if (isUsed(draft.get()) || hasDraft(draft.get())) return false;
      fill({ ...EMPTY_DRAFT, ref }, { made: null });
      return true;
    },
    // A message with a paste from before the page was opened again (paste-keep.js): into the box, or set
    // aside when that is in use by now. False when both are.
    bring(kept) {
      const next = { ...EMPTY_DRAFT, ...kept };
      if (!isUsed(draft.get())) { fill(next, { made: null }); return true; }
      if (state.aside !== null) return false;
      set({ aside: next });
      return true;
    },
    // The box was drawn: the first time since it was filled, its second starts.
    drawn() {
      if (!state.held || timer !== null) return;
      timer = setTimer(() => { timer = null; set({ held: false }); }, HOLD_MS);
    },
    // Files being made ready: `n` more, or fewer. `of` is the pairing they were picked in, and once
    // that is over they are nobody's.
    pairing: () => pairing,
    adding: (n, of = pairing) => { if (of === pairing) set({ adding: Math.max(0, state.adding + n) }); },
    leftOut: (words, of = pairing) => { if (of === pairing && words !== state.unread) { lines.write(words); set({ unread: words }); } },
    // One more of the same pick: beside what was said already, so each photo is named and not the last alone.
    alsoLeftOut(words, of = pairing) { this.leftOut(state.unread === null ? words : `${state.unread.replace(/[.\s]+$/, '')}. ${words}`, of); },
    noting: on => { if (on !== state.noting) set({ noting: on }); },
    // The device is no longer paired: nothing of his stays in the page.
    forget: () => { pairing += 1; lines.write(null); set({ made: null, aside: null, adding: 0, unread: null }); }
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
