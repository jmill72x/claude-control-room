import { useState } from 'react';
import { keepOffer, keepLine, keepDone } from '../lib/orbit/keep-building.js';
import { faceIdError } from '../lib/orbit/stop.js';
import { keepOn, keepOff, keepSeen } from './keepApi.js';
import { loadKeep, useKeep, useKeepWatch } from './useKeep.js';
import './keep-building.css';

// "Keep building until the reset" (NEXT §202; src/lib/orbit/keep-building.js has the words): the
// offer in the Usage panel from 90% of the week, and the line above the sections while it is on
// and after it ended.

const wordsOf = err => (err?.status ? String(err.message) : err?.name !== 'TypeError' ? faceIdError(err) : 'JarvisOS did not answer.');

// In the Usage panel, which is navy on every page: what it does, when it ends and what it can
// cost come before the button, in that order.
export function KeepOffer({ now }) {
  const view = useKeep();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(null);
  const offer = keepOffer(view, now);
  // "On until…" is said while it is on; a refusal until the next tap.
  const note = said && (said.ok ? Boolean(view?.on) : true) ? said : null;
  if (offer === null && note === null) return null;
  const tap = async () => {
    setBusy(true);
    setSaid(null);
    try {
      const r = await keepOn(offer.ask);
      setSaid({ ok: true, text: keepDone(r.until) });
    } catch (err) {
      setSaid({ ok: false, text: `Not turned on: ${wordsOf(err)}` });
    } finally {
      setBusy(false);
      loadKeep();
    }
  };
  return (
    <div className="o-keep-offer" role="group" aria-label="Keep building">
      {offer && (
        <>
          <p className="o-keep-covers">{offer.covers}</p>
          <p className="o-keep-does">{offer.does}</p>
          <p className="o-keep-does">{offer.ends}</p>
          <p className="o-keep-cost">{offer.cost}</p>
          <button type="button" className="o-btn o-keep-go" disabled={busy} onClick={tap}>{busy ? 'Waiting for Face ID…' : offer.label}</button>
        </>
      )}
      {note && <p className={`o-keep-said${note.ok ? '' : ' o-keep-said-bad'}`} role="status">{note.text}</p>}
    </div>
  );
}

// Above the sections, on every device: on, with the end, the percent now, what started since
// and its way off; at 98%, what still runs and the way to it; and once it ended, why, until read.
export function KeepLine({ now, readingAt = null, onShowRunning }) {
  useKeepWatch(readingAt);
  const view = useKeep();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(null);
  const line = keepLine(view, now);
  if (line === null) return null;
  const act = async (fn, failed) => {
    setBusy(true);
    setSaid(null);
    try {
      const r = await fn();
      setSaid(r.note ?? null);
    } catch (err) {
      setSaid(`${failed}: ${wordsOf(err)}`);
    } finally {
      setBusy(false);
      loadKeep();
    }
  };
  return (
    <section className={`o-night o-keep-line${line.bad ? ' o-night-bad' : ''}`} aria-label="Keep building">
      <div className="o-night-words">
        <h2 className="o-night-title">{line.title}</h2>
        {line.sub && <p className="o-night-sub">{line.sub}</p>}
        {said && <p className="o-night-said" role="status">{said}</p>}
      </div>
      <div className="o-keep-acts">
        {line.show && onShowRunning && <button type="button" className="o-btn" onClick={onShowRunning}>Show what is running</button>}
        {line.stop && <button type="button" className="o-btn" disabled={busy} onClick={() => act(() => keepOff(line.stop), 'Not turned off')}>{busy ? 'Turning off…' : 'Turn off'}</button>}
        {line.seen && <button type="button" className="o-btn" disabled={busy} onClick={() => act(() => keepSeen(line.seen), 'Not cleared')}>OK</button>}
      </div>
    </section>
  );
}
