// This morning, under Needs you on the Overview (lib/orbit/morning.js): did everything run, a few
// lines, how many more, and the way to the whole brief. Every word of it is drawn as text.
// Opening the brief, or "Mark read", folds it to one line until the next one, on this device.
// (Opening only notes it: the link must still be on the page as the tap follows it, and coming
// back finds the card folded.)
import { useLayoutEffect, useRef, useState } from 'react';
import { readMark, writeMark, openWords } from '../lib/orbit/morning.js';

const storage = () => { try { return globalThis.localStorage; } catch { return null; } };

export function Morning({ view, href }) {
  const [read, setRead] = useState(() => readMark(storage()));
  const mark = id => { setRead(id); writeMark(storage(), id); };
  // The button just pressed is gone from the page, so the focus goes to what took its place.
  const fold = useRef(null), body = useRef(null), pressed = useRef(false);
  const folded = view !== null && read === view.id;
  useLayoutEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    (folded ? fold : body).current?.focus({ preventScroll: true });
  }, [folded]);
  if (!view) return null;
  if (folded) {
    return (
      <section aria-label="This morning" className="o-morning-read">
        <button type="button" ref={fold} className="o-fold-toggle" aria-expanded={false} onClick={() => { pressed.current = true; mark(null); }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          <span>This morning · read</span>
        </button>
      </section>
    );
  }
  return (
    <section aria-labelledby="o-morning" className="o-panel o-morning">
      <div className="o-panel-head">
        <h2 id="o-morning" className="o-h2 o-h2-day" tabIndex={-1} ref={body}>This morning</h2>
        <span className="o-sub">{view.sub}</span>
      </div>
      {view.lead && <p className={`o-morning-lead${view.allRan ? '' : ' o-morning-lead-look'}`}>{view.lead}</p>}
      {view.rows.length > 0 && (
        <ul className="o-morning-rows">
          {view.rows.map(r => (
            <li key={r.key} className={`o-morning-row o-morning-${r.kind}`}>
              <span className="o-morning-kind">{r.label}</span>
              <span className="o-morning-text">{r.text}</span>
            </li>
          ))}
        </ul>
      )}
      {view.foot && <p className="o-note">{view.foot}</p>}
      <div className="o-morning-acts">
        <a className="o-btn o-morning-open" href={href} onClick={() => writeMark(storage(), view.id)}>{openWords(view, href)}</a>
        <button type="button" className="o-btn o-btn-quiet" onClick={() => { pressed.current = true; mark(view.id); }}>Mark read</button>
      </div>
    </section>
  );
}
