import { useEffect, useRef, useState } from 'react';
import { attachmentUrl, pastedText } from './chatApi.js';
import { useHand, wayFor } from './useHand.js';
import { aboutFile } from '../lib/orbit/sent-file.js';
import { startClip } from '../lib/orbit/copy.js';
import { copyPaste, SAY_MS, SAYS, TAP } from '../lib/orbit/paste-chip.js';
import './paste-chip.css';

// A copy by his own hand (words he marked) is a later one too. The page's own writes make no such event.
if (typeof document !== 'undefined') for (const how of ['copy', 'cut']) document.addEventListener(how, startClip);

// The chip of a long paste of his: a tap copies its text (lib/orbit/paste-chip.js). `text` while the page has
// it; else `file` is the attachment, and beside the words stands Download, or Share where a link would take the
// page away (lib/orbit/sent-file.js). Share says what came of it in the same line.
// Its size never changes: each word that comes of a tap has its room from the start.
export function PasteChip({ words, text = null, file = null }) {
  const way = file === null ? 'none' : wayFor(file);
  const hand = useHand(file);
  const [kept, setKept] = useState(null); // { state, held, of }: what the last tap came to, and for which text
  // In the box one paste's chip becomes the next one's when he takes the first out: that one was not tapped.
  const tap = kept?.of === text ? kept : null;
  const last = useRef(0); // of two taps, only what the later one came to is said
  useEffect(() => () => { last.current = -1; }, []);
  useEffect(() => {
    const ms = SAY_MS[kept?.state];
    if (ms === undefined) return undefined;
    const t = setTimeout(() => setKept(null), ms);
    return () => clearTimeout(t);
  }, [kept]);
  const copy = async () => {
    // It is on its way already: to begin again would only make a slow one slower.
    if (tap?.state === 'getting') return;
    hand.stop();
    const mine = ++last.current;
    const say = r => setKept(r && { ...r, of: text });
    // (Begun before the page is drawn anew: the clipboard is open to the tap alone.)
    const done = copyPaste({ nav: window.navigator, Item: window.ClipboardItem, text: text ?? tap?.held ?? null, read: over => pastedText(file.id, over) });
    if (text === null && !tap?.held) say({ state: 'getting', held: null });
    const r = await done;
    if (last.current === mine) say(r);
  };
  const said = hand.said ?? (tap === null ? null : SAYS[tap.state]);
  return (
    <span className="o-paste">
      {/* The box keeps the cursor, and a phone its keyboard: else all of it would move as he taps. */}
      <button type="button" className="o-paste-copy" aria-label={`Copy: ${words}`} onMouseDown={e => e.preventDefault()} onClick={copy}>
        <span>{words}</span>
        <span className="o-paste-line"><span className={said === null ? 'o-paste-hint' : 'o-paste-said'}>{said ?? TAP}</span>{Object.values(SAYS).map(s => <span key={s} className="o-paste-room" aria-hidden="true">{s}</span>)}</span>
      </button>
      {way === 'link' && <a className="o-paste-down" href={attachmentUrl(file.id)} download={file.name} aria-label={`Download ${aboutFile(file)}`}>Download</a>}
      {way === 'share' && <button type="button" className="o-paste-down" aria-label={`Share ${aboutFile(file)}`} onClick={hand.tap}>Share</button>}
      <span className="o-paste-told" role="status">{said ?? ''}</span>
    </span>
  );
}
