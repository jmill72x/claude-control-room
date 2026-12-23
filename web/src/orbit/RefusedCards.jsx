import { useEffect, useRef, useState } from 'react';
import { answerRefused } from './chatApi.js';
import { SETTLE_MS } from '../lib/orbit/home-card.js';
import { ASK_AGAIN_NOTE, askedLine, refusedKey, refusedView, tapProblem } from '../lib/orbit/refused.js';
import './refused.css';

// The line about approval cards that refused themselves (src/lib/orbit/refused.js), in the open
// card's own place in Needs you: `list` is the chat status's, so only a paired device has one. It
// stands until he taps it. It comes where Allow and Deny were, so for its first second, and again
// whenever another card joins it, it takes no tap (SETTLE_MS). Neither button answers a card.
export function RefusedCards({ list, now, onDone, send = answerRefused }) {
  const [over, setOver] = useState([]); // answered here, till the next status leaves them out
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState(null);
  const [asked, setAsked] = useState(null);
  const shown = list.filter(r => !over.includes(refusedKey(r)));
  const key = shown.map(refusedKey).join(' ');
  const [settled, setSettled] = useState(null);
  useEffect(() => {
    const t = setTimeout(() => setSettled(key), SETTLE_MS);
    return () => clearTimeout(t);
  }, [key]);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const view = refusedView(shown, now);
  const tap = async act => {
    const keys = shown.map(refusedKey);
    setBusy(act);
    setNote(null);
    try {
      const r = await send(act, view.cards);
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
  return (
    <section className="o-refused" aria-label="An approval card that ended">
      <p className="o-refused-title" role="status">{view.title}</p>
      <ul className="o-refused-rows">{view.rows.map(r => <li key={r.key}>{r.text}</li>)}</ul>
      <div className="o-refused-buttons">
        <button type="button" className="o-btn o-btn-solid" disabled={off} onClick={() => tap('ask')}>{busy === 'ask' ? 'Sending…' : 'Ask me again'}</button>
        <button type="button" className="o-btn o-btn-quiet" disabled={off} onClick={() => tap('leave')}>Leave it</button>
      </div>
      <p className="o-refused-note">{ASK_AGAIN_NOTE}</p>
      {note && <p className="o-refused-note o-refused-bad" role="alert">{note}</p>}
    </section>
  );
}
