import { attachmentUrl } from './chatApi.js';
import { openSent } from './paperNames.js';
import { useHand, wayFor } from './useHand.js';
import { fileSize, PDF_TYPE } from '../lib/orbit/chat.js';
import { chipOf, HAND_SAYS, shownName } from '../lib/orbit/sent-file.js';
import './file-chip.css';

export const PdfIcon = () => (
  <svg className="o-chat-pdf-icon" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 2.8h8l4.2 4.2V20a1.2 1.2 0 0 1-1.2 1.2H6A1.2 1.2 0 0 1 4.8 20V4A1.2 1.2 0 0 1 6 2.8Z M14 2.8V7h4.2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /><path d="M8 13h8M8 16.5h5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
);

// A sent file that is no photo and no voice note: its name, its size, and what a tap does
// (lib/orbit/sent-file.js). A text opens in the page; what it holds is drawn there as data (PaperSheet.jsx).
// Its size on the screen never changes: what it says after a tap has its room from the start.
export function FileChip({ a, mine }) {
  const way = wayFor(a);
  const { does, hint, label } = chipOf(a, way);
  const hand = useHand(a);
  const said = does === 'share' ? hand.said : null;
  const look = {
    className: 'o-chat-file o-chat-pdf',
    children: (
      <>
        {a.type === PDF_TYPE && <PdfIcon />}
        <span className="o-filechip-words">
          <span className="o-chat-pdf-name">{shownName(a)}</span>
          <span className="o-chat-pdf-size o-filechip-line">
            <span>{said ?? `${fileSize(a.bytes)} · ${hint}`}</span>
            {does === 'share' && Object.values(HAND_SAYS).map(s => <span key={s} className="o-filechip-room" aria-hidden="true">{s}</span>)}
          </span>
        </span>
      </>
    )
  };
  if (does === 'open') return <button type="button" {...look} aria-haspopup="dialog" aria-label={label} onClick={e => openSent(a, mine, e.currentTarget)} />;
  if (does === 'link') return <a {...look} href={attachmentUrl(a.id)} download={a.name} aria-label={label} />;
  if (does === 'none') return <span {...look} />;
  return <span className="o-filechip"><button type="button" {...look} aria-label={label} onClick={hand.tap} /><span className="o-filechip-told" role="status">{said ?? ''}</span></span>;
}
