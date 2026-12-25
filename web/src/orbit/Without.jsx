import { useId, useState } from 'react';
import { withoutView, timeNow, STOPPED_SAYS } from '../lib/orbit/without.js';
import { SETTLE_MS } from '../lib/orbit/plain-words.js';
import { stopUpdates } from './letInApi.js';
import { keepOff } from './keepApi.js';
import { loadKeep } from './useKeep.js';
import { usePlace } from './usePlace.js';
import { useWithout } from './useWithout.js';
import { Net } from './Net.jsx';
import './without.css';

// What went without him today (lib/orbit/without.js; docs/readme/what-went-without-you.md): one
// folded line, with the standing words this server holds under it and each one's way off. It stands
// under Needs you, so that it can come, grow and go without moving an approval card's buttons.
// Stop takes one tap and no Face ID, by the route each word already has. Nothing here gives one.
const STOPS = { day: stopUpdates, night: stopUpdates, keep: keepOff };

function Word({ w, busy, onStop }) {
  // The rows change under a finger as answers come in: for a moment after a move, no tap counts.
  const place = usePlace(SETTLE_MS);
  return (
    <li className="o-without-word">
      <div className="o-without-says">
        <b>{w.name}</b>
        {w.sub && <span>{w.sub}</span>}
      </div>
      {w.stop && Object.hasOwn(STOPS, w.key) && (
        <div ref={place.row}>
          <button type="button" className="o-btn" aria-label={`Stop: ${w.name}`} disabled={busy !== null || place.held} onClick={() => { if (place.free()) onStop(w); }}>{busy === w.key ? 'Stopping…' : 'Stop'}</button>
        </div>
      )}
    </li>
  );
}

function Line({ now, onChanged }) {
  const { answer, receivedAt, load } = useWithout();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(null);
  const [said, setSaid] = useState(null);
  const id = useId();
  const view = withoutView(answer, timeNow({ answer, receivedAt, now }));
  if (view === null) return null;
  const stop = async w => {
    setBusy(w.key);
    setSaid(null);
    try {
      const r = await STOPS[w.key](w.stop);
      setSaid(r.note ?? STOPPED_SAYS[w.key]);
    } catch (err) {
      setSaid(`Not stopped: ${err?.status ? err.message : 'JarvisOS did not answer.'}`);
    } finally {
      await load();
      setBusy(null);
      loadKeep();
      onChanged?.();
    }
  };
  return (
    <section className="o-without" aria-label="What went without you today">
      <button type="button" className="o-without-line" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <svg className={open ? 'o-without-turned' : undefined} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
        <span>{view.line}</span>
      </button>
      {open && (
        <div id={id} className="o-without-more">
          {view.words.length > 0 && <ul className="o-without-words">{view.words.map(w => <Word key={`${w.key} ${w.stop ?? ''}`} w={w} busy={busy} onStop={stop} />)}</ul>}
          {said && <p className="o-without-said" role="status">{said}</p>}
          <p className="o-without-foot">{[view.landed, view.at].filter(Boolean).join(' ')}</p>
        </div>
      )}
    </section>
  );
}

export const Without = props => <Net kind="strip" fallback={null}><Line {...props} /></Net>;
