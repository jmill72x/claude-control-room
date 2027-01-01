import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { createPaperNames, papersIn, spokenPaper } from '../lib/orbit/paper-names.js';
import { sentView } from '../lib/orbit/sent-file.js';
import { getPapers } from './papersApi.js';
import { keepPlace } from './idNames.js';

// The page's one list of the files that a text may name (lib/orbit/paper-names.js), and the sheet a
// tap on one opens (PaperSheet.jsx), with the place he left for it.

export const paperNames = createPaperNames({ ask: getPapers, around: keepPlace });

// The file a name stands for, { id, title, folder, name }, or null.
export function usePaperName(path) {
  const view = useSyncExternalStore(paperNames.subscribe, () => paperNames.get(path), () => null);
  useEffect(() => paperNames.watch(path), [path]);
  return view;
}

// What the names in a text say now, as one string (as useNamesSaid, idNames.js).
export function usePapersSaid(text) {
  const found = useMemo(() => papersIn(text), [text]);
  const read = () => found.map(p => { const view = paperNames.get(p.text); return view === null ? p.text : spokenPaper(view); }).join('\n');
  return useSyncExternalStore(paperNames.subscribe, read, () => '');
}

// ---- the sheet ----

let open = null; // { view, written, el, top, file }: the file, its name as the text has it, the chip that was tapped, where that stood on the screen, and the attachment when it is one
const watchers = new Set();
const put = next => { open = next; for (const fn of [...watchers]) fn(); };
export const openPaper = (view, written, el) => put({ view, written, el,top: el.getBoundingClientRect().top });
export const closePaper = () => put(null);
// A file on a message in Chat, in the same sheet (lib/orbit/sent-file.js). Chat closes it as it goes itself: on a
// device that is taken off the list, nothing of the thread stays.
export const openSent = (file, mine, el) => put({ file, view: sentView(file, mine), written: null, el, top: el.getBoundingClientRect().top });
export const closeSent = () => { if (open?.file) closePaper(); };
export const useOpenPaper = () => useSyncExternalStore(fn => { watchers.add(fn); return () => watchers.delete(fn); }, () => open, () => null);

// A paper takes minutes to read, and the page goes on under it: the thread runs to its end as a
// message comes in. When he closes it, the name he tapped stands where it stood. (One in a sheet of
// its own scrolls with that, not with the page.)
export function backToName({ el, top, file }) {
  if (!el.isConnected || el.closest('dialog') !== null || el.getClientRects().length === 0) return;
  // (Safari gives a button no focus as it is tapped, so the dialog has none to give back.)
  if (file) el.focus({ preventScroll: true });
  const by = el.getBoundingClientRect().top - Math.min(top, window.innerHeight - 80);
  if (Math.abs(by) >= 1) window.scrollBy({ top: by, behavior: 'instant' });
}
