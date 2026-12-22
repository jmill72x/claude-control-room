import { useCallback, useEffect, useRef, useState } from 'react';
import { getPapers, getPaper } from './papersApi.js';
import { NO_PAPERS, applyPapers, applyPapersFailure, cleanOpened, paperProblem, PAPERS_POLL_MS } from '../lib/orbit/papers.js';

// The Files' list (lib/orbit/papers.js): read when the Feed tab opens, so the switch knows
// whether there are any, then once a minute while the list is in view and when the page comes
// back. The last list is kept, so going back shows it at once. `wanted` is the name of a file
// the Overview would link to (This morning's), or null: the list is read for it once a visit,
// until it holds that name.
export function usePapers({ active, listing, wanted = null }) {
  const [state, setState] = useState(NO_PAPERS);
  const busy = useRef(false);

  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const body = await getPapers();
      setState(s => applyPapers(s, body));
    } catch (err) {
      setState(s => applyPapersFailure(s, err));
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => { if (active) load(); }, [active, load]);
  const missing = wanted !== null && !state.papers.some(p => p.name === wanted);
  useEffect(() => { if (missing) load(); }, [missing, wanted, load]);
  useEffect(() => {
    if (!active || !listing) return undefined;
    const look = () => { if (document.visibilityState === 'visible') load(); };
    const timer = setInterval(look, PAPERS_POLL_MS);
    document.addEventListener('visibilitychange', look);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', look); };
  }, [active, listing, load]);

  return { ...state, reload: load };
}

// One paper, read when it is opened and never again while it is read, so the text does not
// move under your eyes.
export function usePaper(id) {
  const [state, setState] = useState({ id: null, paper: null, problem: null });
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    setState({ id, paper: null, problem: null });
    getPaper(id).then(body => {
      const paper = cleanOpened(body);
      if (live) setState({ id, paper, problem: paper ? null : 'The server sent something else.' });
    }, err => { if (live) setState({ id, paper: null, problem: paperProblem(err) }); });
    return () => { live = false; };
  }, [id, tries]);
  // The answer for another id is never shown under this one.
  return { paper: state.id === id ? state.paper : null, problem: state.id === id ? state.problem : null, retry: () => setTries(n => n + 1) };
}
