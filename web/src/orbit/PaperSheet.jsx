// The sheet a tap on a file's name opens over the page (PaperName.jsx): the Files' own reader
// (Papers.jsx), read once, by the id the server's list gave. The file's text is outside text and is
// drawn by that reader's rules; this file reads none of it.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ago } from '../lib/orbit/page.js';
import { askFile } from '../lib/orbit/ask-about.js';
import { holdTaps } from '../lib/orbit/after-close.js';
import { ApprovalLine } from './ApprovalLine.jsx';
import { holdReload } from './buildWatch.js';
import { askAbout } from './chatDraft.js';
import { PaperText } from './Papers.jsx';
import { backToName, closePaper, useOpenPaper } from './paperNames.js';
import { usePaper } from './usePapers.js';
import './paper-sheet.css';

// Once, in the app (OrbitApp.jsx). `approvals` says that an approval card waits behind it (null:
// none), and `onApprovals` goes there.
export function PaperSheet({ now, approvals, onApprovals }) {
  const open = useOpenPaper();
  return open === null ? null : <Sheet key={open.view.id} open={open} now={now} approvals={approvals} onApprovals={onApprovals} />;
}

// A tap this soon after the one that opened it is the second of a double tap.
const DOUBLE_MS = 600;

function Sheet({ open, now, approvals, onApprovals }) {
  const { view } = open;
  const { paper, problem, retry } = usePaper(view.id);
  const dialog = useRef(null);
  const title = useRef(null);
  const [opened] = useState(() => performance.now());

  useEffect(() => { holdReload('paper-name', true); return () => holdReload('paper-name', false); }, []);
  // The focus on the title: it is read out, and the keys that scroll do so at once.
  useLayoutEffect(() => { if (!dialog.current.open) dialog.current.showModal(); title.current.focus({ preventScroll: true }); }, []);
  // The page went somewhere else under it (Back, a tapped notification).
  useEffect(() => { window.addEventListener('hashchange', closePaper); return () => window.removeEventListener('hashchange', closePaper); }, []);
  // Or he tapped a notification, whose place may be the one under it already (IdName.jsx has the same).
  useEffect(() => {
    const worker = navigator.serviceWorker;
    if (!worker) return undefined;
    const onMessage = e => { if (/^open-/.test(String(e.data?.type))) closePaper(); };
    worker.addEventListener('message', onMessage);
    return () => worker.removeEventListener('message', onMessage);
  }, []);
  const leave = () => { holdTaps(); dialog.current?.close(); closePaper(); };
  const shut = () => { leave(); backToName(open); };
  // Nothing in it takes the second tap of a double tap, a link in the file neither.
  const early = e => { if (performance.now() - opened < DOUBLE_MS) { e.preventDefault(); e.stopPropagation(); } };

  // Only on a file whose text is here, as in Files.
  const ask = paper ? askFile(paper) : null;
  return (
    <dialog ref={dialog} className="o-chat o-papersheet" aria-modal="true" aria-labelledby="o-papersheet-h" onCancel={e => { e.preventDefault(); shut(); }} onClose={closePaper}
      onClickCapture={early} onClick={e => { if (e.target === e.currentTarget) shut(); }}>
      <div className="o-papersheet-in">
        <div className="o-papersheet-head">
          <span className="o-papersheet-from">{paper ? `${paper.folder} · ${ago(now - paper.at)}` : view.folder}</span>
          {ask && <button type="button" className="o-cbtn o-papersheet-ask" onClick={() => { leave(); askAbout(ask); }}>Ask Jarvis</button>}
          <button type="button" className="o-cbtn o-papersheet-close" onClick={shut}>Close</button>
        </div>
        <div className="o-papersheet-text">
          <article className="o-paper o-papersheet-page">
            <PaperText known={view} paper={paper} problem={problem} retry={retry} title={title} titleId="o-papersheet-h" written={open.written === view.name ? null : open.written} flat />
          </article>
        </div>
        {approvals !== null && <div className="o-papersheet-ok"><ApprovalLine text={approvals} onShow={() => { leave(); onApprovals(); }} /></div>}
      </div>
    </dialog>
  );
}
