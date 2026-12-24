import { bellKey, bellView, WORDS } from '../lib/orbit/tell-when.js';
import { useBells } from './useTellWhen.js';
import './tell-when.css';

// "Tell me when it's done" (NEXT §199; src/lib/orbit/tell-when.js has the rules): on a running
// agent's row (Live.jsx), a board item's card (Board.jsx) and the update card (Waiting.jsx). One
// line of one height in each of its states, its empty place before the server has spoken
// included, so a tap or a late answer moves nothing under it. `about` names the thing for a
// screen reader; `label` draws the Board's field name before it.

const Icon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9Z" /><path d="M10 20a2.2 2.2 0 0 0 4 0" /></svg>
);

export function Bell({ kind, about, refId = kind, offer = true, label = false }) {
  const bells = useBells();
  const view = bells === null ? null : bellView(bells.state, kind, refId, offer);
  if (view === null) return null;
  const { held, notes } = bells.state;
  const note = notes[bellKey(kind, refId)];
  const on = view === 'set';
  return (
    <div className="o-bell">
      <div className="o-bell-row">
        {label && <span className="o-mono o-field-label">When done</span>}
        <span className="o-bell-said" role="status">{on && <><Icon />{WORDS.set}</>}</span>
        {view !== 'wait' && (
          <button type="button" className="o-bell-btn" disabled={held} aria-label={`${on ? WORDS.undo : WORDS.ask}: ${about}`} onClick={() => bells.tap(kind, refId, !on)}>
            {!on && <Icon />}{on ? WORDS.undo : WORDS.ask}
          </button>
        )}
      </div>
      {note && <p className="o-bell-note" role="alert">{note}</p>}
    </div>
  );
}
