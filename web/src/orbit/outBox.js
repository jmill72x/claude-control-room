import { useSyncExternalStore } from 'react';
import { outBox } from './chatDraft.js';
import { holdReload } from './buildWatch.js';

// The page's one box (lib/orbit/out-box.js), in memory only.
export { outBox };
// A message set aside is only in this page, so a new build waits for it as it does for a draft.
outBox.subscribe(() => holdReload('chat-aside', outBox.get().aside !== null));
export const useOutBox = () => useSyncExternalStore(outBox.subscribe, outBox.get, outBox.get);
