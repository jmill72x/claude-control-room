import { useId, useState } from 'react';
import { sinceView } from '../lib/orbit/since.js';
import './since.css';

// Since you were last here (board f2de89a1): one line over the Overview, folded, whose parts
// each open the place that shows them (`onGo`). Close puts it away for good; nothing here acts.
export function Since({ state, now, roster, onGo }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const view = state.from === null ? null : sinceView({ ...state, now, roster });
  if (!view) return null;
  const more = view.rows.length > 0;
  return (
    <section className="o-since" aria-label="Since you were last here">
      <div className="o-since-head">
        {more ? (
          <button type="button" className="o-since-line" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
            <svg className={open ? 'o-since-turned' : undefined} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
            <span>{view.line}</span>
          </button>
        ) : <p className="o-since-line">{view.line}</p>}
        <button type="button" className="o-since-close" aria-label="Close: since you were last here" onClick={state.close}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
        </button>
      </div>
      {more && (
        <div id={id} hidden={!open}>
          <ul className="o-since-rows">
            {view.rows.map(r => (
              <li key={r.key}>
                <button type="button" className="o-since-row" onClick={() => onGo(r.to)}>
                  <span className="o-since-what">{r.text[0].toUpperCase() + r.text.slice(1)}</span>
                  {r.sub && <span className="o-since-sub">{r.sub}</span>}
                </button>
              </li>
            ))}
          </ul>
          {view.at && <p className="o-since-at">{view.at}</p>}
        </div>
      )}
      {view.unchecked && (open || !more) && <button type="button" className="o-since-again" onClick={state.again}>Check again</button>}
    </section>
  );
}
