// "A tap is coming" (lib/orbit/coming.js; NEXT §203): the line, "Not for an hour" and its Undo. Drawn at the
// top of what comes next (UpNext.jsx) and On the desk (Stand.jsx), and nothing while there is none.
// Its button comes where another could have been, so for its first second it takes no tap. It
// answers no approval card: it sends one message of his, in the server's fixed words.
import { useComing } from './useComing.js';
import { useHeld } from './useLeaving.js';
import { comingView, HOUR_BUTTON, HOUR_NOTE, UNDO_BUTTON, UNDO_NOTE } from '../lib/orbit/coming.js';
import { SETTLE_MS } from '../lib/orbit/home-card.js';
import './coming.css';

export function Coming({ payload, now, className = '' }) {
  const cards = (payload?.approvalWaits ?? []).map(w => w?.key).join(' ');
  const { state, hour, undo } = useComing(cards);
  const v = comingView(state, now);
  const held = useHeld(`${v?.key ?? ''} ${v?.button === true}`, SETTLE_MS);
  if (v === null) return state.problem === null ? null : <p className={`o-coming-bad ${className}`} role="alert">{state.problem}</p>;
  return (
    <section className={`o-coming ${className}`} aria-label="A tap is coming">
      <p className="o-coming-line" role="status"><b>{v.lead}</b> {v.words}</p>
      {v.button && (
        <>
          <button type="button" className="o-btn o-btn-quiet o-coming-hour" disabled={state.busy} aria-disabled={held || undefined} onClick={() => { if (!held) hour(v.id); }}>{state.busy ? 'Sending…' : HOUR_BUTTON}</button>
          <p className="o-coming-note">{HOUR_NOTE}</p>
        </>
      )}
      {v.asked && (
        <>
          <button type="button" className="o-btn o-btn-quiet o-coming-hour" disabled={state.busy} aria-disabled={held || undefined} onClick={() => { if (!held) undo(v.id); }}>{state.busy ? 'Sending…' : UNDO_BUTTON}</button>
          <p className="o-coming-note">{UNDO_NOTE}</p>
        </>
      )}
      {v.note &&<p className="o-coming-note">{v.note}</p>}
      {state.problem !== null && <p className="o-coming-bad" role="alert">{state.problem}</p>}
    </section>
  );
}
