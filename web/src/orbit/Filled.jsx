// "Used it all?" (lib/orbit/filled.js; NEXT §208): the session's ring, on the Now tab and On the
// desk, and the day's line in the evening and in This morning, whose tap shows the last seven days.
// View only. The ring asks the server for nothing; the line reads GET /api/filled while it stands
// on the page. To take them out, let both return null.
import { useEffect, useId, useState } from 'react';
import { ringOf, filledView, cleanFilled, FILLED_POLL_MS, RING_R } from '../lib/orbit/filled.js';
import { stoodLine } from '../lib/orbit/card-asks.js';
import './filled.css';

// The percent is written in it, and the second, dashed arc is where it is heading: no colour says
// anything. `children` go beside it in place of its own words.
export function SessionRing({ ring, children = null }) {
  return (
    <span className={`o-fring o-fring-${ring.state}`}>
      <span className="o-fring-dial" role="img" aria-label={ring.label}>
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <g transform="rotate(-90 50 50)" fill="none">
            <circle cx="50" cy="50" r={RING_R} className="o-fring-track" />
            {ring.reach && <circle cx="50" cy="50" r={RING_R} className="o-fring-reach" strokeDasharray={dashed(ring.reach)} />}
            {ring.fill[0] > 0 && <circle cx="50" cy="50" r={RING_R} className="o-fring-fill" strokeDasharray={ring.fill.join(' ')} />}
          </g>
        </svg>
        <b aria-hidden="true">{ring.center}</b>
      </span>
      <span className="o-fring-words" aria-hidden={children ? undefined : true}>{children ?? ring.words}</span>
    </span>
  );
}
// Short dashes up to the arc's end, then nothing for the rest of the circle.
function dashed([length, whole]) {
  const n = Math.floor(length / 6);
  return [...Array.from({ length: n }, () => '3 3'), 0, whole].join(' ');
}
export { ringOf };

function useFilled() {
  const [filled, setFilled] = useState(null);
  useEffect(() => {
    let over = false;
    const load = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const res = await fetch('/api/filled', { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
        const body = res.ok ? await res.json().catch(() => null) : null;
        // A refusal (not paired, a server without it) ends it; a stumble keeps what was read.
        if (!over && (res.ok || [401, 403, 404].includes(res.status))) setFilled(cleanFilled(body));
      } catch { /* kept as it was */ }
    };
    load();
    const timer = setInterval(load, FILLED_POLL_MS);
    document.addEventListener('visibilitychange', load);
    return () => { over = true; clearInterval(timer); document.removeEventListener('visibilitychange', load); };
  }, []);
  return filled;
}

// `day` is the day it speaks of; `card` draws it as a card of its own; `cardCount` is the dashboard's.
export function FilledLine({ day, now, card = false, cardCount = null }) {
  const view = filledView(useFilled(), day, now, d => stoodLine(cardCount, d));
  const [open, setOpen] = useState(false);
  const id = useId();
  if (!view) return null;
  return (
    <section className={`o-filled${card ? ' o-filled-card' : ''}`} aria-label="Used it all?">
      <button type="button" className="o-filled-line" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <svg className={open ? 'o-filled-turned' : undefined} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
        <span>{view.line}</span>
      </button>
      <div id={id} hidden={!open}>
        <ul className="o-filled-days">
          {view.rows.map(r => (
            <li key={r.key}>
              <b>{r.name}</b>
              <span>{r.sessions}</span>
              {r.idle && <span>{r.idle}</span>}
              {r.cards && <span>{r.cards}</span>}
            </li>
          ))}
        </ul>
        <p className="o-filled-foot">{view.foot}</p>
      </div>
    </section>
  );
}
