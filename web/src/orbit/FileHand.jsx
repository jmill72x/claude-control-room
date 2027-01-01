import { attachmentUrl } from './chatApi.js';
import { useHand, wayFor } from './useHand.js';
import { aboutFile } from '../lib/orbit/sent-file.js';
import './file-chip.css';

// Share or Download in the sheet of a file (PaperSheet.jsx), by what the device has (lib/orbit/sent-file.js).
// `bytes` once the sheet has read it: then the share sheet comes up with no wait.
export function FileHand({ file, bytes }) {
  const way = wayFor(file);
  const hand = useHand(file, bytes);
  if (way === 'none') return null;
  if (way === 'link') return <a className="o-cbtn" href={attachmentUrl(file.id)} download={file.name} aria-label={`Download ${aboutFile(file)}`}>Download</a>;
  return (
    <>
      <button type="button" className="o-cbtn" onClick={hand.tap} aria-label={`Share ${aboutFile(file)}`}>{hand.said ?? 'Share'}</button>
      <span className="o-filechip-told" role="status">{hand.said ?? ''}</span>
    </>
  );
}
