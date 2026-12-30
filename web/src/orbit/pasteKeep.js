import { useSyncExternalStore } from 'react';
import { createPasteKeep } from '../lib/orbit/paste-keep.js';
import { draft } from './chatDraft.js';
import { outBox } from './outBox.js';

// The page's own record of a message that carries a paste, in this device's storage (lib/orbit/paste-keep.js).
export const pasteKeep = createPasteKeep({ store: () => window.localStorage, locks: window.navigator.locks ?? null });
const look = () => pasteKeep.boxes(draft.get(), outBox.get().aside);
draft.subscribe(look);
outBox.subscribe(look);
// He goes to another app: the phone may end the page there without another word.
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') pasteKeep.flush(); });
window.addEventListener('pagehide', pasteKeep.flush);

export const usePasteKept = () => useSyncExternalStore(pasteKeep.subscribe, pasteKeep.saved, pasteKeep.saved);

// One of the pages before this one had it in its box.
export function bringBack(kept, others) {
  if (!outBox.bring(kept)) return false;
  if (others > 0) outBox.leftOut(`${others === 1 ? 'A file' : `${others} files`} beside your paste ${others === 1 ? 'was' : 'were'} not kept when JarvisOS closed. Add ${others === 1 ? 'it' : 'them'} again.`);
  return true;
}
