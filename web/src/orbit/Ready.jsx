// "Always something ready" (lib/orbit/ready.js; NEXT §207): the builds that are ready to start,
// under what comes next on the Now tab (Agents.jsx). Each entry opens its board item and says by whose word it
// stands; one that waits on him has "Yes, build it" and "Not now", and for a few seconds after a tap
// "Undo" stands where they were. "Plan the next five" sends his own message. Nothing here starts a
// build, and a yes approves no commit, landing, restart or card: the note under the buttons says so.
// A button that has just come takes no tap for its first second: another could have stood there.
import { useState } from 'react';
import { useReady } from './useReady.js';
import { useHeld } from './useLeaving.js';
import { readyView, NO_BUTTON, PLAN_BUTTON, PLAN_NOTE, UNDO_BUTTON, YES_BUTTON, YES_NOTE } from '../lib/orbit/ready.js';
import { SETTLE_MS } from '../lib/orbit/home-card.js';
import './ready.css';

export function Ready({ board, now, onOpenItem }) {
  const { state, yes, no, undo, plan, undoPlan } = useReady();
  const [all, setAll] = useState(false);
  const v = readyView(state, board, now);
  const held = useHeld(`${v?.shape ?? ''} ${all}`, SETTLE_MS);
  if (v === null) return state.problem === null ? null : <p className="o-ready-bad" role="alert">{state.problem}</p>;
  const tap = act => () => { if (!held && !state.busy) act(); };
  const rows = all ? v.rows : v.rows.filter(r => !r.folded);
  return (
    <section className="o-ready" aria-label="Builds that are ready">
      <h3 className="o-ready-h" role="status">{v.head}</h3>
      {rows.length > 0 && (
        <ul className="o-ready-list">
          {rows.map(r => (
            <li key={r.key} className="o-ready-row">
              <button type="button" className="o-ready-open" onClick={() => onOpenItem(r.id)}><span className="o-ready-name">{r.name}</span></button>
              <p className="o-ready-where">{r.where}</p>
              <p className={`o-ready-words${r.tone === 'yes' ? ' o-ready-asks' : ''}`}>{r.words}</p>
              {(r.yes || r.no) && (
                <>
                  <div className="o-ready-btns">
                    {r.yes && <button type="button" className="o-btn o-btn-solid o-ready-yes" disabled={state.busy} aria-disabled={held || undefined} onClick={tap(() => yes(r.key))}>{YES_BUTTON}</button>}
                    {r.no && <button type="button" className="o-btn o-btn-quiet o-ready-no" disabled={state.busy} aria-disabled={held || undefined} onClick={tap(() => no(r.key))}>{NO_BUTTON}</button>}
                  </div>
                  {r.yes && <p className="o-ready-note">{YES_NOTE}</p>}
                </>
              )}
              {r.pending && (
                <div className="o-ready-btns">
                  <p className="o-ready-going" role="status">{r.pending.words}</p>
                  {r.pending.undo && <button type="button" className="o-btn o-btn-quiet o-ready-undo" disabled={state.busy} aria-disabled={held || undefined} onClick={tap(() => undo(r.key))}>{UNDO_BUTTON}</button>}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {v.folded > 0 && <button type="button" className="o-ready-more" aria-expanded={all} onClick={() => setAll(a => !a)}>{all ? 'Show fewer' : `Show all ${v.rows.length}`}</button>}
      {v.gone && <p className="o-ready-note">{v.gone}</p>}
      <div className="o-ready-plan">
        {v.plan.button && (
          <>
            <button type="button" className="o-btn o-btn-quiet o-ready-planbtn" disabled={state.busy} aria-disabled={held || undefined} onClick={tap(plan)}>{PLAN_BUTTON}</button>
            <p className="o-ready-note">{PLAN_NOTE}</p>
          </>
        )}
        {v.plan.words && (
          <div className="o-ready-btns">
            <p className="o-ready-going" role="status">{v.plan.words}</p>
            {v.plan.undo && <button type="button" className="o-btn o-btn-quiet o-ready-undo" disabled={state.busy} aria-disabled={held || undefined} onClick={tap(undoPlan)}>{UNDO_BUTTON}</button>}
          </div>
        )}
      </div>
      {v.offline && <p className="o-ready-note">{v.offline}</p>}
      {state.problem !== null && <p className="o-ready-bad" role="alert">{state.problem}</p>}
    </section>
  );
}
