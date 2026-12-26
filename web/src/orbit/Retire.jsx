// "Discord: what is left" (lib/orbit/retire.js; NEXT §210): one folded card on the Overview until
// Discord is off, and behind it a row for each step with where it was read. View only: its two
// buttons open the part of Chat's settings that has the real one. It reads GET /api/retire while it
// stands on the page. To take it out, drop <Retire> from Overview.jsx, or set config's `retire.off`.
import { useEffect, useId, useState } from 'react';
import { cleanRetire, retireView, RETIRE_POLL_MS } from '../lib/orbit/retire.js';
import './retire.css';

function useRetire() {
  const [data, setData] = useState(null);
  useEffect(() => {
    let over = false;
    const load = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const res = await fetch('/api/retire', { cache: 'no-store', signal: AbortSignal.timeout(15_000) });
        const body = res.ok ? await res.json().catch(() => null) : null;
        // A refusal (not paired, taken out) ends it; a stumble keeps what was read, and its time.
        if (!over && (res.ok || [401, 403, 404].includes(res.status))) setData(cleanRetire(body));
      } catch { /* kept as it was */ }
    };
    load();
    const timer = setInterval(load, RETIRE_POLL_MS);
    document.addEventListener('visibilitychange', load);
    return () => { over = true; clearInterval(timer); document.removeEventListener('visibilitychange', load); };
  }, []);
  return data;
}

// The states' shapes: a tick, an open ring and a question mark, beside their words.
const MARKS = { done: <path d="m5 12.5 4.5 4.5L19 7.5" />, open: <circle cx="12" cy="12" r="7" />, unknown: <path d="M9 9.2a3 3 0 1 1 4.4 2.7c-.9.5-1.4 1.1-1.4 2.1M12 17.6v.1" /> };

export function Retire({ now, onSettings }) {
  const view = retireView(useRetire(), now);
  const [open, setOpen] = useState(false);
  const id = useId();
  if (!view) return null;
  const head = (
    <button type="button" className="o-retire-line" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
      <svg className={open ? 'o-retire-turned' : undefined} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      <span>{view.line}</span>
    </button>
  );
  // Discord is off: the numbers stand on the closed card, and the rest of the count is behind it.
  if (view.off) {
    const [sum, ...rest] = view.notes;
    return (
      <section className="o-retire" aria-label="Discord: what is left">
        {rest.length > 0 ? head : <p className="o-retire-off">{view.line}</p>}
        {sum && <p className="o-retire-sum">{sum}</p>}
        {rest.length > 0 && <div id={id} hidden={!open}>{rest.map(n => <p key={n} className="o-retire-foot">{n}</p>)}</div>}
      </section>
    );
  }
  return (
    <section className="o-retire" aria-label="Discord: what is left">
      {head}
      <div id={id} hidden={!open}>
        <ul className="o-retire-rows">
          {view.rows.map(r => (
            <li key={r.key} className={`o-retire-row o-retire-${r.state}`}>
              <div className="o-retire-head">
                <h3 className="o-retire-name">{r.name}</h3>
                <span className="o-retire-mark"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{MARKS[r.state]}</svg>{r.mark}</span>
              </div>
              <p className="o-retire-say">{r.line}</p>
              <p className="o-retire-from">Read from {r.from}.</p>
              {r.button && <button type="button" className="o-btn" onClick={() => onSettings(r.button.to)}>{r.button.label}</button>}
            </li>
          ))}
        </ul>
        {view.notes.map(n => <p key={n} className="o-retire-foot">{n}</p>)}
      </div>
    </section>
  );
}
