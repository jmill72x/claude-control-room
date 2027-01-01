import { useEffect, useMemo, useState } from 'react';
import { attachmentBytes } from './chatApi.js';
import { sentPaper, sentProblem } from '../lib/orbit/sent-file.js';

// The text of a file on a message, read once as its sheet opens (usePaper's answer, for a file the server
// serves to a paired device): { paper, problem, retry, bytes }.
export function useSentText(view, file) {
  const [state, setState] = useState({ bytes: null, problem: null });
  const [tries, setTries] = useState(0);
  useEffect(() => {
    const over = new AbortController();
    setState({ bytes: null, problem: null });
    attachmentBytes(file.id, { over: over.signal }).then(
      bytes => { if (!over.signal.aborted) setState({ bytes, problem: null }); },
      err => { if (!over.signal.aborted) setState({ bytes: null, problem: sentProblem(err) }); }
    );
    return () => over.abort();
  }, [file.id, tries]);
  const paper = useMemo(() => (state.bytes === null ? null : sentPaper(view, file, state.bytes)), [view, file, state.bytes]);
  return { paper, problem: state.problem, bytes: state.bytes, retry: () => setTries(t => t + 1) };
}
