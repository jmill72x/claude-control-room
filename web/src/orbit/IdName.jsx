// An item's name where a text has its number (docs/next/2026-12-25-names-not-numbers.md): the chip,
// and the sheet a tap on it opens over the page. The rules are lib/orbit/id-names.js. A title and
// an item's words are outside text, drawn as text.
import { Fragment, createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { askTexts, numberPieces, numbersOf, questionNumbers, spoken, tagOf } from '../lib/orbit/id-names.js';
import { nameSheet } from '../lib/orbit/name-sheet.js';
import { paperPieces } from '../lib/orbit/paper-names.js';
import { plainCopy } from '../lib/orbit/plain-copy.js';
import { asks } from '../lib/orbit/plain-words.js';
import { holdTaps } from '../lib/orbit/after-close.js';
import { askItem } from '../lib/orbit/ask-about.js';
import { askCard, isMoved, SHEET_ASKS } from '../lib/orbit/ask-here.js';
import { inSightBox } from '../lib/orbit/question-run.js';
import { ApprovalLine } from './ApprovalLine.jsx';
import { AskHere } from './AskHere.jsx';
import { askAbout } from './chatDraft.js';
import { holdReload } from './buildWatch.js';
import { fetchArchive } from './useBoard.js';
import { closeName, openName, useName, useOpenName } from './idNames.js';
import { Net, WrittenInline } from './Net.jsx';
import { PaperName } from './PaperName.jsx';
import { proven } from './proven.js';
import './id-name.css';

// All that is before him where he answers or picks (`texts`): a question with its title (askTexts), or a list of
// them. Two items that read the same in it both keep their numbers, whichever of its texts and buttons they
// stand in. One inside another compares with both.
const NONE = [];
const One = createContext(NONE);
// The numbers around what is drawn here. A name among them can turn one here back into its number, so whoever
// makes buttons wait for a late name (idNames.js) asks for these too.
export const useNear = () => useContext(One);
export function Question({ texts, children }) {
  const near = useNear();
  const key = JSON.stringify([...near, ...texts]);
  const numbers = useMemo(() => questionNumbers(JSON.parse(key).filter(Boolean)), [key]);
  return <One.Provider value={numbers}>{children}</One.Provider>;
}

// The number is the chip's only text, as it was written, and so all that a copy has. The title and
// the lane are the stylesheet's to draw (id-name.css), each in a look of its own: no title can pass
// for a lane. Not a <button>, whose words Safari leaves out of a selection. `flat`: inside a button
// of its own (a closed card), so nothing to tap.
// One that can't be drawn is its number, like one that names nothing (Net.jsx).
export const IdName = props => <Net kind="name" reset={props.short} fallback={props.short}><Chip {...props} /></Net>;
// `among`: the numbers of its own text, where no question has it.
function Chip({ short, all, flat = false, among = null }) {
  const one = useNear();
  const view = useName(short, all, one.includes(short) ? one : among);
  if (view === null) return short;
  const number = <span className="o-idname-n" aria-hidden="true">{short}</span>;
  if (flat) return <span className="o-idname" data-name={view.title} data-lane={tagOf(view)}>{number}</span>;
  const open = () => { proven('names'); openName(view); };
  const tap = () => { if (window.getSelection()?.isCollapsed !== false) open(); };
  return (
    <span className="o-idname o-idname-tap" data-name={view.title} data-lane={tagOf(view)} role="button" tabIndex={0} aria-haspopup="dialog" aria-label={spoken(view)} onClick={tap}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } }}>
      {number}
    </span>
  );
}

// A plain text (a board item's) with its numbers named, and the files it names (PaperName.jsx), but
// for those with `files` false: the text of an item that asks him, and a title. `draw` draws what stands
// between the numbers (Linked.jsx); `all` are the numbers it may ask about, its own when nobody gives them.
export const Named = props => <Net reset={props.text} fallback={<WrittenInline text={props.text} />}><Pieces {...props} /></Net>;
function Pieces({ text, flat = false, files = true, draw = null, all: given = null }) {
  const pieces = useMemo(() => (files ? paperPieces(numberPieces(text)) : numberPieces(text)), [text, files]);
  const own = useMemo(() => numbersOf(pieces), [pieces]);
  const all = given ?? own;
  return pieces.map((p, i) => (p.short ? <IdName key={i} short={p.short} all={all} flat={flat} among={flat ? own : null} /> : p.paper ? <PaperName key={i} path={p.paper} flat={flat} /> : draw ? <Fragment key={i}>{draw(p.text)}</Fragment> : p.text));
}

const onCopy = e => plainCopy(e, window);

// Once, in the app (OrbitApp.jsx). `onOpen(id, archived)` goes to the item on the Board. `answers` is
// the page's one answer desk (useAnswers.js): an item that asks him takes its answer here (AskHere.jsx).
// `approvals` says that an approval card waits behind it (null: none), and `onApprovals` goes there.
export function NameSheet({ board, answers = null, now = 0, approvals = null, onApprovals, onOpen }) {
  const view = useOpenName();
  useEffect(() => { document.addEventListener('copy', onCopy); return () => document.removeEventListener('copy', onCopy); }, []);
  return view === null ? null : <Sheet key={view.id} view={view} board={board} answers={answers} now={now} approvals={approvals} onApprovals={onApprovals} onOpen={onOpen} />;
}

// A tap this soon after the one that opened it is the second of a double tap.
const DOUBLE_MS = 600;

function Sheet({ view, board, answers, now, approvals, onApprovals, onOpen }) {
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
  const asked = SHEET_ASKS && answers?.state.can === true ? askCard(here) : null;

  useEffect(() => { holdReload('id-name', true); return () => holdReload('id-name', false); }, []);
  useLayoutEffect(() => { if (!dialog.current.open) dialog.current.showModal(); }, []);
  // The page went somewhere else under it (Back, a tapped notification).
  useEffect(() => { window.addEventListener('hashchange', closeName); return () => window.removeEventListener('hashchange', closeName); }, []);
  // Or he tapped a notification, whose place may be the one under it already: no address changes then
  // (pushApi.js, registerWorker).
  useEffect(() => {
    const worker = navigator.serviceWorker;
    if (!worker) return undefined;
    const onMessage = e => { if (/^open-/.test(String(e.data?.type))) closeName(); };
    worker.addEventListener('message', onMessage);
    return () => worker.removeEventListener('message', onMessage);
  }, []);
  // His tap opened it, so the question's words are before him, new ones too (AskHere.jsx).
  const holdAnswer = answers?.hold ?? null;
  useLayoutEffect(() => { holdAnswer?.(view.id); }, [holdAnswer, view.id]);
  // An iPhone's keyboard lies over the page and does not shrink it: the sheet stands on top of it, no
  // taller than what is left, with the box he types in brought back into the part that scrolls.
  useEffect(() => {
    const seen = window.visualViewport;
    if (!seen) return undefined;
    const fit = () => {
      const full = document.documentElement.clientHeight;
      const at = inSightBox(seen, full);
      const { style } = dialog.current;
      const was = style.bottom;
      style.bottom = at ? `${Math.max(0, full - at.top - at.height)}px` : '';
      if (at) style.setProperty('--o-idsheet-room', `${at.height}px`); else style.removeProperty('--o-idsheet-room');
      if (at && was !== style.bottom && dialog.current.contains(document.activeElement)) document.activeElement.scrollIntoView({ block: 'nearest' });
    };
    fit();
    seen.addEventListener('resize', fit);
    seen.addEventListener('scroll', fit);
    return () => { seen.removeEventListener('resize', fit); seen.removeEventListener('scroll', fit); };
  }, []);
  const [opened] = useState(() => performance.now());
  const shut = () => { holdTaps(); dialog.current?.close(); closeName(); };
  const once = act => () => { if (performance.now() - opened >= DOUBLE_MS) act(); };

  return (
    <dialog ref={dialog} className="o-chat o-idsheet" aria-modal="true" aria-labelledby="o-idsheet-h" onCancel={e => { e.preventDefault(); shut(); }} onClose={closeName}
      onClick={e => { if (e.target === e.currentTarget && !isMoved(e.currentTarget)) once(shut)(); }}>
      <div className="o-idsheet-in"><Question texts={asked ? askTexts(s.title, asked, [s.words]) : []}>
        <div className="o-idsheet-head">
          <span className="o-idsheet-lane">{s.line} · <span className="o-mono o-idsheet-n">{s.number}</span></span>
          <button type="button" className="o-cbtn o-idsheet-close" onClick={once(shut)}>Close</button>
        </div>
        <h2 id="o-idsheet-h" className="o-idsheet-title" dir="auto"><Named text={s.title} flat files={false} /></h2>
        <p className="o-idsheet-words" dir="auto" role="status">{s.words === null ? s.note : <Named text={s.words} flat files={!asks(s.item)} />}</p>
        {SHEET_ASKS && answers && <AskHere id={view.id} item={here} answers={answers} now={now} flat />}
        <div className="o-idsheet-foot">
          {s.can && <button type="button" className="o-cbtn o-cbtn-primary" onClick={once(() => { shut(); onOpen(view.id, s.archived); })}>Open on the board</button>}
          {ask && <button type="button" className="o-cbtn" onClick={once(() => { shut(); askAbout(ask); })}>Ask Jarvis</button>}
        </div>
        {approvals !== null && <div className="o-idsheet-ok"><ApprovalLine text={approvals} onShow={once(() => { shut(); onApprovals(); })} /></div>}
      </Question></div>
    </dialog>
  );
}
