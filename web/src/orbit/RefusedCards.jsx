import { useEffect, useRef, useState } from 'react';
import { answerRefused } from './chatApi.js';
import { SETTLE_MS } from '../lib/orbit/home-card.js';
import { askedLine, refusedKey, refusedView, tapProblem } from '../lib/orbit/refused.js';
import './refused.css';

// The line about approval cards that refused themselves (src/lib/orbit/refused.js), in the open
// card's own place in Needs you: `list` is the chat status's, so only a paired device has one. It
// stands until he taps it. It comes where Allow and Deny were, so for its first second, and again
// whenever another card joins it, it takes no tap (SETTLE_MS). Neither button answers a card.
// `here` is Chat's (RefusedHere.jsx), null elsewhere: { row, hold, free(), onShape(said) }. The thread
// moves, so a tap asks free() first, and of several cards the list is folded, under the buttons.
export function RefusedCards({ list, older = null, now, onDone, send = answerRefused, here = null }) {
  const [over, setOver] = useState([]); // answered here, till the next status leaves them out
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState(null);
  const [asked, setAsked] = useState(null);
  const shown = list.filter(r => !over.includes(refusedKey(r)));
  // (With none of the listed ones left to show, the next status lists what is left of these.)
  const before = shown.length > 0 && !over.includes(older?.key) ? older : null;
  const key = [...shown.map(refusedKey), before?.key ?? ''].join(' ');
  const [settled, setSettled] = useState(null);
  useEffect(() => {
    const t = setTimeout(() => setSettled(key), SETTLE_MS);
    return () => clearTimeout(t);
  }, [key]);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const shape = useRef(null);
  shape.current = here?.onShape;
  useEffect(() => { shape.current?.(asked !== null); }, [key, asked, note]);

  const view = refusedView(shown, now, before);
  const tap = async act => {
    if (here !== null && !here.free()) return;
    const keys = [...shown.map(refusedKey), ...(before === null ? [] : [before.key])];
    setBusy(act);
    setNote(null);
    try {
      const r = await send(act, view.cards, view.older);
      if (!alive.current) return;
      setOver(o => [...o, ...keys]);
      setAsked(act === 'ask' ? askedLine(r?.connected) : null);
    } catch (err) {
      if (!alive.current) return;
      if (err?.body?.over === true) { setOver(o => [...o, ...keys]); setAsked(tapProblem(err)); } else setNote(tapProblem(err));
    }
    setBusy(null);
    onDone?.();
  };
  if (view === null) {
    return asked === null ? null : <div className="o-refused o-refused-said" role="status"><p>{asked}</p><button type="button" className="o-btn o-btn-quiet" onClick={() => setAsked(null)}>OK</button></div>;
  }
  const off = settled !== key || busy !== null;
  const wait = here?.hold || undefined;
  const fold = here !== null && view.rows.length > 1;
  const rows = <ul className="o-refused-rows">{view.rows.map(r => <li key={r.key}>{r.text}</li>)}</ul>;
  return (
    <section className="o-refused" aria-label="An approval card that ended">
      <p className="o-refused-title" role="status">{view.title}</p>
      {!fold && rows}
      <div ref={here?.row} className="o-refused-buttons">
        <button type="button" className="o-btn o-btn-solid" disabled={off} aria-disabled={wait} onClick={() => tap('ask')}>{busy === 'ask' ? 'Sending…' : 'Ask me again'}</button>
        <button type="button" className="o-btn o-btn-quiet" disabled={off} aria-disabled={wait} onClick={() => tap('leave')}>Leave it</button>
      </div>
      <p className="o-refused-note">{view.note}</p>
      {note && <p className="o-refused-note o-refused-bad" role="alert">{note}</p>}
      {fold && <details className="o-refused-which" open={!view.plain}><summary>What they were</summary>{rows}</details>}
    </section>
  );
}
