import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NO_FIND, createFinder, canRetry } from '../lib/orbit/find.js';
import { askFind } from './findApi.js';

// Find's state (lib/orbit/find.js), kept here in the page while its sheet is closed, so the
// words, the results and the place in them are still there when he comes back.
//
// Opening the sheet adds an entry to the history with the same address and a mark (no words:
// they are only ever in this page's memory). So Back closes the sheet, and after a result was
// opened, Back returns to that entry, which opens the sheet again as he left it. A page
// loaded on such an entry (a reload) has no results to show, so it drops the mark.
const MARK = 'josFind';
const marked = state => state !== null && typeof state === 'object' && state[MARK] === true;

export function useFind() {
  const [state, setState] = useState(NO_FIND);
  // null while closed; 'new' opened by the button, 'back' returned to from a result.
  const [open, setOpen] = useState(null);
  // The same, known at once: going back takes a moment, and a second Escape or tap on Close
  // meanwhile would go back twice.
  const up = useRef(false);
  const finder = useMemo(() => createFinder({ ask: askFind, show: setState }), []);
  // The sheet as it was when a result was opened: its scroll, the row, the groups shown in full.
  const place = useRef({ top: 0, row: null });
  const [shown, setShown] = useState([]);
  // Whether the sheet last closed for a result, and the address it opened.
  const left = useRef(false);
  const [opened, setOpened] = useState(null);

  const show = useCallback(how => { up.current = true; setOpen(how); }, []);
  const shut = useCallback(forResult => { up.current = false; left.current = forResult; finder.stop(); setOpen(null); }, [finder]);

  useEffect(() => {
    if (marked(window.history.state)) window.history.replaceState(null, '');
    const onPop = e => {
      // Setting an address pops too, with no mark: a result's own opening has shut the sheet.
      if (!marked(e.state)) { if (up.current) shut(false); return; }
      if (finder.state.phase !== 'ok') finder.again();
      show('back');
    };
    window.addEventListener('popstate', onPop);
    return () => { window.removeEventListener('popstate', onPop); finder.stop(); };
  }, [finder, show, shut]);

  // Back online: a search that failed goes again by itself.
  useEffect(() => {
    const onOnline = () => { if (canRetry(finder.state.problem)) finder.again(); };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [finder]);

  // 'new' from the magnifier: the kept words are searched again, since the board and the chat
  // have moved on. 'back' from a result's own Results button: as he left it.
  const start = useCallback(how => {
    if (up.current) return;
    window.history.pushState({ [MARK]: true }, '');
    if (finder.state.words.trim() !== '' && (how === 'new' || finder.state.phase !== 'ok')) finder.again();
    show(how);
  }, [finder, show]);
  const close = useCallback(() => {
    if (!up.current) return;
    shut(false);
    if (marked(window.history.state)) window.history.back();
  }, [shut]);
  const type = useCallback(words => { place.current = { top: 0, row: null }; setShown([]); finder.type(words); }, [finder]);
  // A result was tapped: the sheet goes, and the page moves to its address. Already there: the
  // sheet's own entry goes, and nothing else needs to move.
  const leave = useCallback((at, go) => {
    place.current = at;
    shut(true);
    go();
    setOpened(window.location.hash);
  }, [shut]);

  return { ...state, open, start, close, type, leave, again: finder.again, place, shown, setShown, left, opened };
}
