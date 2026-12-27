import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Markdown from './Markdown.jsx';
import { Named, useNear } from './IdName.jsx';
import { Net, Written } from './Net.jsx';
import { ToldOf } from './Told.jsx';
import { useNamesSaid } from './idNames.js';
import { usePapersSaid } from './paperNames.js';
import { desk, usePlain } from './plainWords.js';
import { cardTitle } from '../lib/orbit/board.js';
import { asks, EARLY_MS, foldText, FULL_LABEL, NOTES_LABEL, plainView, SETTLE_MS } from '../lib/orbit/plain-words.js';
import { CUT, addedParts } from '../lib/orbit/board-moved.js';
import { NOT_DRAWN, written } from '../lib/orbit/net.js';
import './plain-words.css';

// An open item's words (board 76738d41; src/lib/orbit/plain-words.js has the rules): In plain words,
// as its button or as Jarvis's explanation, then the item's text, its notes folded. Jarvis's words
// may quote anything, so they are drawn by the chat's own Markdown; the item's are text.

// `files`: whether a file's name shows as its title. Not on an item that asks him.
function Explained({ view, onAsk, files }) {
  // The tapped button goes: the focus stays on what took its place.
  const top = useRef(null);
  const tapped = useRef(false);
  useEffect(() => {
    if (!tapped.current || view.busy) return;
    tapped.current = false;
    if (document.activeElement === document.body) top.current.focus({ preventScroll: true });
  });
  const word = view.button ?? view.redo;
  const ask = word !== null && <button type="button" className={`o-btn o-btn-quiet${view.button === null ? ' o-plain-redo' : ''}`} disabled={view.busy} onClick={() => { tapped.current = true; onAsk(); }}>{word}</button>;
  return (
    <div className={`o-plain${view.words !== null || view.line !== null ? ' o-plain-said' : ''}`} aria-live="polite" ref={top} tabIndex={-1}>
      {view.words !== null && (
        <>
          <h4 className="o-mono o-field-label">In plain words</h4>
          <div className="o-plain-words" dir="auto"><Markdown text={view.words} className="o-md" names={files ? true : 'items'} /></div>
          <p className="o-note"><span>{view.when}</span> · <a href={view.chat.href}>{view.chat.text}</a></p>
          {view.stale && <p className="o-note o-plain-stale">{view.stale}</p>}
        </>
      )}
      {view.line !== null && <p className="o-note">{view.line}{view.link && <> <a href={view.link.href}>{view.link.text}</a></>}</p>}
      {ask}
      {view.note && <p className="o-note o-plain-stale" role="alert">{view.note}</p>}
    </div>
  );
}
// What stands there when that can't be drawn: still said to be Jarvis's words and not the item's own, from
// when, and whether the item changed since. Before there are any, a line alone.
const ExplainedLost = ({ view }) => (view.words === null ? <p className="o-net-line">{NOT_DRAWN}<ToldOf kind="card" /></p> : (
  <div className="o-plain o-plain-said">
    <h4 className="o-mono o-field-label">In plain words</h4>
    <Written text={view.words} />
    <p className="o-note">{written(view.when)}</p>
    {view.stale && <p className="o-note o-plain-stale">{written(view.stale)}</p>}
  </div>
));

// What is drawn here moves the card's other buttons, so they take no tap for a moment after it
// changed (plain-words.css, .o-plain-moved): a second tap, or one on its way to them, lands on none.
// `own` is what he did himself: what changes with that is no surprise.
function useMoved(shape, own) {
  const [moved, setMoved] = useState({ shape, own, on: false });
  if (moved.shape !== shape || moved.own !== own) setMoved({ shape, own, on: moved.on || (moved.shape !== shape && moved.own === own) });
  useEffect(() => {
    if (!moved.on) return undefined;
    const id = setTimeout(() => setMoved(was => ({ ...was, on: false })), SETTLE_MS);
    return () => clearTimeout(id);
  }, [moved]);
  return moved.on;
}

// The linked card stays in place while its item changes, so each item has its own (what was opened).
// Words that can't be drawn show as they were written (Net.jsx). That moves the card's buttons too, so
// they wait then as well: each fall is a new Settling.
export const ItemWords = props => <OneItem key={props.item.id} {...props} />;
function OneItem(props) {
  const [falls, setFalls] = useState(0);
  const onFall = useCallback(() => setFalls(n => n + 1), []);
  return (
    <>
      <Net kind="card" reset={props.detail} onFall={onFall} fallback={<Written text={props.detail} className="o-card-detail" />}><Words {...props} /></Net>
      {falls > 0 && <Settling key={falls} />}
    </>
  );
}
function Settling() {
  const [on, setOn] = useState(true);
  useEffect(() => { const id = setTimeout(() => setOn(false), SETTLE_MS); return () => clearTimeout(id); }, []);
  return on && <span className="o-plain-moved" hidden />;
}

// A text of the item's, marked from `at` on: what was added since he last looked (board-moved.js).
// `files` as above: none in the new words of an item that asks him either.
const WithNew = ({ text, at, files }) => (at === null ? <Named text={text} files={files} /> : <><Named text={text.slice(0, at)} files={files} /><mark className="o-moved-new"><Named text={text.slice(at)} files={files} /></mark></>);

// `added`: where in `detail` that begins, or null.
function Words({ item, detail, now, added = null }) {
  const entry = usePlain(item);
  const [openedAt] = useState(() => Date.now());
  const [picked, setPicked] = useState(null); // whether he opened or folded the notes himself
  const notesId = useId();
  const view = plainView(entry, item, now);
  const { first, notes, whole } = foldText(detail, view?.fits === true, asks(item));
  const open = picked ?? (whole && entry.since > openedAt + EARLY_MS);
  const at = addedParts(added, detail, { first, notes });
  // While the notes are folded, what is new in them stands under their button by itself.
  const fresh = at.notes !== null && !open ? notes.slice(at.notes) : null;
  // (The title too: a name in it stands over all of this.)
  const near = useNear();
  const said = [cardTitle(item).text, view?.words, first, open ? notes : fresh, ...near].filter(Boolean).join('\n');
  const files = !asks(item);
  const named = [useNamesSaid(said), usePapersSaid(files ? said : '')];
  const moved = useMoved(JSON.stringify([view && [view.words, view.stale, view.line, view.button, view.note], fresh, notes !== null, named]), picked);
  return (
    <>
      {moved && <span className="o-plain-moved" hidden />}
      {view && <Net reset={view.words} fallback={<ExplainedLost view={view} />}><Explained view={view} onAsk={() => desk.ask(item)} files={files} /></Net>}
      {first && <p className="o-card-detail"><WithNew text={first} at={at.first} files={files} /></p>}
      {notes !== null && (
        <div className="o-notes">
          <button type="button" className="o-btn o-btn-quiet o-notes-btn" aria-expanded={open} aria-controls={notesId} onClick={() => setPicked(!open)}>
            {whole ? FULL_LABEL : NOTES_LABEL}<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          </button>
          <p className="o-card-detail" id={notesId} hidden={!open}><WithNew text={notes} at={at.notes} files={files} /></p>
          {fresh !== null && <><h4 className="o-mono o-field-label o-moved-h">New since your last look</h4><p className="o-card-detail">{at.notes > 0 && CUT}<WithNew text={fresh} at={0} files={files} /></p></>}
        </div>
      )}
    </>
  );
}
