// "Try it once" (single-pane build 35, NEXT §188): one folded line under Needs you, and behind it at
// most three new things, each with Show me, Worked, Something's off and Hide. The rules and the
// words are lib/orbit/try-once.js, the reads and the taps useTried.js. Something's off sends
// nothing: it opens Chat with the thing's name over the message box, as Ask Jarvis does.
import { useEffect, useId, useState } from 'react';
import { askAbout } from './chatDraft.js';
import { TRY_HOLD_MS, askTry } from '../lib/orbit/try-once.js';
import './try-once.css';

// True from the draw in which `shape` is another one until TRY_HOLD_MS after it: the second tap of
// a double tap, or one on its way as a row went, lands on nothing.
function useHeld(shape) {
  const [was, setWas] = useState({ shape, on: true });
  if (was.shape !== shape) setWas({ shape, on: true });
  useEffect(() => {
    if (!was.on) return undefined;
    const id = setTimeout(() => setWas(w => ({ ...w, on: false })), TRY_HOLD_MS);
    return () => clearTimeout(id);
  }, [was]);
  return was.on;
}

function Row({ row, desk, off, onShow }) {
  const label = what => `${what}: ${row.name}`;
  return (
    <li className={`o-try-row${desk.busy === row.id ? ' o-try-busy' : ''}`}>
      <div className="o-try-head">
        <h3 className="o-try-name">{row.name}</h3>
        {!row.done && <button key="hide" type="button" className="o-try-plain" disabled={off} aria-label={label('Hide')} onClick={() => desk.tap(row.id, 'hide')}>Hide</button>}
        {row.undo && <button key="undo" type="button" className="o-try-plain" disabled={off} aria-label={label('Undo')} onClick={() => desk.tap(row.id, 'undo')}>Undo</button>}
      </div>
      {!row.done && <p className="o-try-say">{row.say}</p>}
      <div role="status">{row.said && <p className="o-try-said">{row.said}</p>}</div>
      {!row.done && (
        <div className="o-try-buttons">
          {row.to !== null && <button type="button" className="o-btn" disabled={off} aria-label={label('Show me')} onClick={() => onShow(row.to)}>Show me</button>}
          <button type="button" className="o-btn" disabled={off} aria-label={label('Worked')} onClick={() => desk.tap(row.id, 'worked')}>Worked</button>
          <button type="button" className="o-btn" disabled={off} aria-label={label("Something's off")} onClick={() => askAbout(askTry(row.id, desk.on))}>Something&apos;s off</button>
        </div>
      )}
      {desk.note?.id === row.id && <p className="o-try-note" role="alert">{desk.note.words}</p>}
    </li>
  );
}

// `view` is tryView's, never null; `desk` useTried's; `onShow` opens a row's place.
export function TryOnce({ view, desk, onShow }) {
  // A line a row gains ("Used on the iPhone today") moves the buttons under it as much as a row does.
  const held = useHeld(`${view.shape} ${view.rows.map(r => r.said ?? '').join('|')}`);
  const id = useId();
  const off = held || desk.busy !== null;
  return (
    <section className="o-try" aria-label="New things to try">
      <button type="button" className="o-try-line" aria-expanded={desk.open} aria-controls={id} onClick={() => desk.setOpen(!desk.open)}>
        <svg className={desk.open ? 'o-try-turned' : undefined} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
        <span>{view.title}</span>
      </button>
      <ul id={id} hidden={!desk.open} className="o-try-rows">
        {view.rows.map(r => <Row key={r.id} row={r} desk={desk} off={off} onShow={onShow} />)}
      </ul>
    </section>
  );
}
