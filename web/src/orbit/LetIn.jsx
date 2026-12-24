import { useState } from 'react';
import { nightLine, letInDone } from '../lib/orbit/let-in.js';
import { faceIdError } from '../lib/orbit/stop.js';
import { letUpdatesIn, stopUpdates } from './letInApi.js';
import './let-in.css';

// "Let updates in until 7 AM" (NEXT §196; src/lib/orbit/let-in.js has the words): the second
// button on the card "An update is ready", and the line above the sections while it is on and in
// the morning after it.

const wordsOf = err => (err?.status ? String(err.message) : err?.name !== 'TypeError' ? faceIdError(err) : 'JarvisOS did not answer.');

export function LetInButton({ offer, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(null);
  const tap = async () => {
    setBusy(true);
    setSaid(null);
    try {
      await letUpdatesIn(offer.until);
      setSaid({ ok: true, text: letInDone(offer.until) });
    } catch (err) {
      setSaid({ ok: false, text: `Not done: ${wordsOf(err)}` });
    } finally {
      setBusy(false);
      onChanged?.();
    }
  };
  return (
    <div className="o-letin">
      <button type="button" className="o-btn" disabled={busy || said?.ok === true} onClick={tap}>{busy ? 'Waiting for Face ID…' : offer.label}</button>
      <p className={`o-heal-note${said && !said.ok ? ' o-heal-note-bad' : ''}`} role={said ? 'status' : undefined}>{said ? said.text : offer.note}</p>
    </div>
  );
}

export function NightLine({ night, now, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(null);
  const line = nightLine(night, now);
  if (line === null) return null;
  const off = async () => {
    setBusy(true);
    setSaid(null);
    try {
      const r = await stopUpdates(line.stop);
      setSaid(r.note ?? null);
    } catch (err) {
      setSaid(`Not turned off: ${wordsOf(err)}`);
    } finally {
      setBusy(false);
      onChanged?.();
    }
  };
  return (
    <section className={`o-night${line.bad ? ' o-night-bad' : ''}`} aria-label="Updates">
      <div className="o-night-words">
        <h2 className="o-night-title">{line.title}</h2>
        {line.sub && <p className="o-night-sub">{line.sub}</p>}
        {said && <p className="o-night-said" role="status">{said}</p>}
      </div>
      {line.stop && <button type="button" className="o-btn" disabled={busy} onClick={off}>{busy ? 'Turning off…' : 'Turn off'}</button>}
    </section>
  );
}
