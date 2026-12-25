import { useEffect, useLayoutEffect, useRef } from 'react';
import { holdReload } from './buildWatch.js';
import { findGroups, findLine, canRetry, WORDS_MAX } from '../lib/orbit/find.js';
import { inSightBox } from '../lib/orbit/question-run.js';
import { shortDate } from '../lib/orbit/board.js';
import { clock } from '../lib/orbit/page.js';
import { proven } from './proven.js';
import './find.css';

// Find (board 565d5fb5): the magnifier beside the tabs, and its sheet with one box over the
// board, the files and the chat (src/lib/orbit/find.js has the rules, useFind.js the state
// and the history). A native dialog shown as a modal, so the page behind takes no tap, key or
// screen reader, and Escape closes it. A result is a link to its address in the page, and
// what it quotes is drawn as text and nothing else.

export function FindButton({ find }) {
  // Where the focus goes back to when the sheet closes, unless a result was opened.
  const button = useRef(null);
  const was = useRef(null);
  useEffect(() => {
    if (was.current !== null && find.open === null && !find.left.current) button.current?.focus({ preventScroll: true });
    was.current = find.open;
  }, [find.open, find.left]);
  return (
    <button ref={button} type="button" className="o-tab o-seek-open" aria-label="Find" aria-haspopup="dialog" onClick={() => find.start('new')}>
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" /><path d="m12.8 12.8 4.4 4.4" /></svg>
    </button>
  );
}

const Marked = ({ parts }) => parts.map((p, i) => (p.mark ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>));

// "Tue 05-12", with the time for a chat message.
const dayOf = (at, key) => (at === null ? null : `${shortDate(new Date(at).toISOString())}${key === 'chat' ? ` ${clock(at)}` : ''}`);

function Row({ r, group, id, onOpen }) {
  const words = (
    <>
      <span className="o-seek-top">
        <span className="o-seek-title"><Marked parts={r.title} /></span>
        {r.tag && <span className={`o-mono o-seek-tag${r.done ? ' o-seek-done' : ''}`}>{r.tag}</span>}
      </span>
      {r.parts.length > 0 && <span className="o-seek-piece">{r.before && '… '}<Marked parts={r.parts} />{r.after && ' …'}</span>}
      <span className="o-seek-meta">{[...r.meta, dayOf(r.at, group)].filter(Boolean).join(' · ')}</span>
    </>
  );
  // An archived item with no id has no address: read here, opened from the Board's archive.
  if (r.hash === null) return <div className="o-seek-row">{words}<span className="o-seek-meta">It has no id, so it opens only from the Board's archive.</span></div>;
  const tap = e => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // a new tab, as asked
    e.preventDefault();
    proven('find');
    onOpen(r.hash, id);
  };
  return <a className="o-seek-row" id={id} href={r.hash} onClick={tap}>{words}</a>;
}

// `onOpen(hash)` moves the page to a result.
export function Find({ find, onOpen }) {
  const dialog = useRef(null);
  const box = useRef(null);
  const list = useRef(null);
  const { words, phase, answer, problem, open, place } = find;

  useEffect(() => { holdReload('find', true); return () => holdReload('find', false); }, []);
  // Opened by the button, the box has the focus, its last words picked so that typing replaces
  // them; in the tap itself, or an iPhone shows no keyboard. Returned to from a result, the
  // list is where it was, on the row that was opened, and no keyboard covers it.
  useLayoutEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
    const row = open === 'back' && place.current.row !== null ? document.getElementById(place.current.row) : null;
    if (open === 'back') list.current.scrollTop = place.current.top;
    if (row) row.focus({ preventScroll: true });
    else { box.current.focus({ preventScroll: true }); box.current.select(); }
  }, [open, place]);
  // An iPhone's keyboard lies over the page and does not shrink it: the sheet takes the part
  // still in sight, so the last result can be scrolled above the keys.
  useEffect(() => {
    const seen = window.visualViewport;
    if (!seen) return undefined;
    const fit = () => {
      const at = inSightBox(seen, document.documentElement.clientHeight);
      const { style } = dialog.current;
      style.top = at ? `${at.top}px` : '';
      style.height = at ? `${at.height}px` : '';
      style.maxHeight = at ? 'none' : '';
    };
    fit();
    seen.addEventListener('resize', fit);
    seen.addEventListener('scroll', fit);
    return () => { seen.removeEventListener('resize', fit); seen.removeEventListener('scroll', fit); };
  }, []);

  const groups = findGroups(answer, find.shown);
  const line = problem ? problem.text : findLine({ phase, answer, words });
  const openRow = (hash, row) => find.leave({ top: list.current.scrollTop, row }, () => onOpen(hash));
  // Escape in a search box with words in it would only empty the box: here it closes, and the
  // words are kept. Not while a word is being composed, where the key belongs to the keyboard.
  const onKey = e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.preventDefault(); find.close(); } };
  // The newest words start at the top of their results.
  useEffect(() => { if (phase === 'ok' && place.current.row === null) list.current.scrollTop = 0; }, [phase, answer, place]);

  return (
    <dialog ref={dialog} className="o-chat o-seek" aria-modal="true" aria-label="Find" onCancel={e => { e.preventDefault(); find.close(); }} onClose={find.close} onKeyDown={onKey}
      onClick={e => { if (e.target === e.currentTarget) find.close(); }}>
      <div className="o-seek-in">
        <form className="o-seek-head" role="search" onSubmit={e => { e.preventDefault(); box.current.blur(); }}>
          <input ref={box} type="search" className="o-input o-seek-box" value={words} maxLength={WORDS_MAX} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            enterKeyHint="search" placeholder="Board, Files and Chat" aria-label="Words to find" aria-describedby="o-seek-line" onChange={e => find.type(e.target.value)} />
          <button type="button" className="o-cbtn o-seek-close" onClick={find.close}>Close</button>
        </form>
        <div className="o-seek-line">
          <p id="o-seek-line" role="status">{line}</p>
          {problem?.kind === 'unpaired' && <a className="o-cbtn o-cbtn-small o-seek-act" href="#chat" onClick={e => { e.preventDefault(); openRow('#chat', null); }}>Go to Chat</a>}
          {canRetry(problem) && <button type="button" className="o-cbtn o-cbtn-small o-seek-act" onClick={find.again}>Try again</button>}
        </div>
        <div className={`o-seek-list${phase === 'busy' ? ' o-seek-old' : ''}`} ref={list} aria-busy={phase === 'busy' || undefined}>
          {answer && groups.some(g => g.total > 0 || g.failed || g.note !== 'Nothing here.') && groups.map(g => (
            <section key={g.key} aria-labelledby={`o-seek-${g.key}`}>
              <h2 className="o-mono o-seek-h" id={`o-seek-${g.key}`}>{g.name}{!g.failed && <span className="o-seek-n"> {g.total.toLocaleString('en-US')}</span>}</h2>
              {g.rows.length > 0 && (
                <ul>
                  {g.rows.map((r, i) => <li key={i}><Row r={r} group={g.key} id={`o-seek-${g.key}-${i}`} onOpen={openRow} /></li>)}
                </ul>
              )}
              {g.more && <button type="button" className="o-cbtn o-cbtn-small o-seek-more" onClick={() => find.setShown(keys => [...keys, g.key])}>{g.more}</button>}
              {g.note && <p className={`o-seek-note${g.failed ? ' o-seek-failed' : ''}`}>{g.note}</p>}
            </section>
          ))}
        </div>
      </div>
    </dialog>
  );
}
