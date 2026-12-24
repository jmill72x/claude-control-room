import { useSyncExternalStore } from 'react';
import { outBox } from './chatDraft.js';
import { holdReload } from './buildWatch.js';

// The page's one box (lib/orbit/out-box.js), in memory only.
export { outBox };
// A message set aside, and a file still being made ready, are only in this page, so a new build waits
// for them as it does for a draft.
outBox.subscribe(() => { const { aside, adding } = outBox.get(); holdReload('chat-aside', aside !== null || adding > 0); });
export const useOutBox = () => useSyncExternalStore(outBox.subscribe, outBox.get, outBox.get);
