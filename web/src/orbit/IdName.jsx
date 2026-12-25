// An item's name where a text has its number (docs/next/2026-12-25-names-not-numbers.md): the chip,
// and the sheet a tap on it opens over the page. The rules are lib/orbit/id-names.js. A title and
// an item's words are outside text, drawn as text.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { numberPieces, numbersOf, spoken } from '../lib/orbit/id-names.js';
import { nameSheet } from '../lib/orbit/name-sheet.js';
import { askItem } from '../lib/orbit/ask-about.js';
import { askAbout } from './chatDraft.js';
import { holdReload } from './buildWatch.js';
import { fetchArchive } from './useBoard.js';
import { closeName, openName, useName, useOpenName } from './idNames.js';
import './id-name.css';

// The number is the chip's only text, as it was written, and so all that a copy has. The title and
// the lane are the stylesheet's to draw (id-name.css), each in a look of its own: no title can pass
// for a lane. Not a <button>, whose words Safari leaves out of a selection. `flat`: inside a button
// of its own (a closed card), so nothing to tap.
export function IdName({ short, all, flat = false }) {
  const view = useName(short, all);
  if (view === null) return short;
  const number = <span className="o-idname-n" aria-hidden="true">{short}</span>;
  if (flat) return <span className="o-idname" data-name={view.title} data-lane={view.lane}>{number}</span>;
  const tap = () => { if (window.getSelection()?.isCollapsed !== false) openName(view); };
  return (
    <span className="o-idname o-idname-tap" data-name={view.title} data-lane={view.lane} role="button" tabIndex={0} aria-haspopup="dialog" aria-label={spoken(view)} onClick={tap}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openName(view); } }}>
      {number}
    </span>
  );
}

// A plain text (a board item's) with its numbers named.
export function Named({ text, flat = false }) {
  const pieces = useMemo(() => numberPieces(text), [text]);
  const all = useMemo(() => numbersOf(pieces), [pieces]);
  return pieces.map((p, i) => (p.short ? <IdName key={i} short={p.short} all={all} flat={flat} /> : p.text));
}

// A copy with a chip in it is plain text alone. The browser would add the page's own styles for apps
// that paste them, and there the number would be as small as it is here.
function plainCopy(e) {
  const picked = window.getSelection();
  if (e.defaultPrevented || !e.clipboardData || !picked || picked.isCollapsed) return;
  if (![...document.querySelectorAll('.o-idname')].some(el => picked.containsNode(el, true))) return;
  e.clipboardData.setData('text/plain', picked.toString());
  e.preventDefault();
}

// Once, in the app (OrbitApp.jsx). `onOpen(id, archived)` goes to the item on the Board.
export function NameSheet({ board, onOpen }) {
  const view = useOpenName();
  useEffect(() => { document.addEventListener('copy', plainCopy); return () => document.removeEventListener('copy', plainCopy); }, []);
  return view === null ? null : <Sheet key={view.id} view={view} board={board} onOpen={onOpen} />;
}

// A tap this soon after the one that opened it is the second of a double tap.
const DOUBLE_MS = 600;

function Sheet({ view, board, onOpen }) {
  const dialog = useRef(null);
  const here = board.todos.find(t => String(t.id) === view.id) ?? null;
  // Not on the board, or no more: the archive's copy, by its id, once.
  const [kept, setKept] = useState(null); // null while it is asked for, else { item } or { error }
  const away = here === null;
  useEffect(() => {
    if (!away) return undefined;
    let on = true;
    fetchArchive({ id: view.id }).then(got => { if (on) setKept({ item: got.items[0] ?? null }); }, () => { if (on) setKept({ error: true }); });
    return () => { on = false; };
  }, [away, view.id]);
  const s = nameSheet({ view, here, kept });
  const ask = s.item === null ? null : askItem(s.item, { archived: s.archived });

  useEffect(() => { holdReload('id-name', true); return () => holdReload('id-name', false); }, []);
  useLayoutEffect(() => { if (!dialog.current.open) dialog.current.showModal(); }, []);
  // The page went somewhere else under it (Back, a tapped notification).
  useEffect(() => { window.addEventListener('hashchange', closeName); return () => window.removeEventListener('hashchange', closeName); }, []);
  const [opened] = useState(() => performance.now());
  const shut = () => { dialog.current?.close(); closeName(); };
  const once = act => () => { if (performance.now() - opened >= DOUBLE_MS) act(); };

  return (
    <dialog ref={dialog} className="o-chat o-idsheet" aria-modal="true" aria-labelledby="o-idsheet-h" onCancel={e => { e.preventDefault(); shut(); }} onClose={closeName}
      onClick={e => { if (e.target === e.currentTarget) once(shut)(); }}>
      <div className="o-idsheet-in">
        <div className="o-idsheet-head">
          <span className="o-idsheet-lane">{s.line} · <span className="o-mono o-idsheet-n">{s.number}</span></span>
          <button type="button" className="o-cbtn o-idsheet-close" onClick={once(shut)}>Close</button>
        </div>
        <h2 id="o-idsheet-h" className="o-idsheet-title" dir="auto">{s.title}</h2>
        <p className="o-idsheet-words" dir="auto" role="status">{s.words === null ? s.note : <Named text={s.words} flat />}</p>
        <div className="o-idsheet-foot">
          {s.can && <button type="button" className="o-cbtn o-cbtn-primary" onClick={once(() => { shut(); onOpen(view.id, s.archived); })}>Open on the board</button>}
          {ask && <button type="button" className="o-cbtn" onClick={once(() => { shut(); askAbout(ask); })}>Ask Jarvis</button>}
        </div>
      </div>
    </dialog>
  );
}
