import { useState } from 'react';
import { nightLine, letInDone, dayLine, DAY_BACK_DONE } from '../lib/orbit/let-in.js';
import { DAY_ROW } from '../lib/orbit/switches.js';
import { faceIdError } from '../lib/orbit/stop.js';
import { letUpdatesIn, stopUpdates } from './letInApi.js';
import { setSwitch } from './switchesApi.js';
import { useSettled } from './useSettled.js';
import './let-in.css';

// "Let updates in until 7 AM" (NEXT §196; src/lib/orbit/let-in.js has the words): the second
// button on the card "Update JarvisOS", and the line above the sections while it is on and in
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

export function NightLine({ night, day, now, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(null);
  const line = nightLine(night, now, day);
  const still = useSettled(line?.stop ?? '');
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
      {line.stop && (
        <div className="o-night-btns" ref={still.row}>
          <button type="button" className="o-btn" disabled={busy || still.held} onClick={() => { if (still.free()) off(); }}>{busy ? 'Turning off…' : 'Turn off'}</button>
        </div>
      )}
    </section>
  );
}

// "Updates go in by themselves, by day": the same line for the day's standing yes (the row in
// Switches). While it is on, Turn off, one tap from any device. Once something stopped it, Back on
// (the row's own change, with Face ID on a device that may approve) and Leave off.
export function DayLine({ day, night, now, onChanged }) {
  const [busy, setBusy] = useState(null); // 'off' or 'on'
  const [said, setSaid] = useState(null);
  const line = dayLine(day, now, night);
  // (Leave off comes where Turn off stood.)
  const still = useSettled(`${line?.stop ?? ''} ${line?.back === true}`);
  if (line === null) return said && <section className="o-night" aria-label="Updates by day"><div className="o-night-words"><p className="o-night-said" role="status">{said}</p></div></section>;
  const run = async (what, go, done, failed) => {
    setBusy(what);
    setSaid(null);
    try {
      setSaid(done(await go()));
    } catch (err) {
      setSaid(`${failed}: ${wordsOf(err)}`);
    } finally {
      setBusy(null);
      onChanged?.();
    }
  };
  const off = () => run('off', () => stopUpdates(line.stop), r => r.note ?? null, line.back ? 'Not done' : 'Not turned off');
  const on = () => run('on', () => setSwitch({ row: DAY_ROW, value: 'on', from: 'off' }), () => DAY_BACK_DONE, 'Not back on');
  return (
    <section className={`o-night${line.bad ? ' o-night-bad' : ''}`} aria-label="Updates by day">
      <div className="o-night-words">
        <h2 className="o-night-title">{line.title}</h2>
        {line.sub && <p className="o-night-sub">{line.sub}</p>}
        {said && <p className="o-night-said" role="status">{said}</p>}
      </div>
      <div className="o-night-btns" ref={still.row}>
        {line.back && <button type="button" className="o-btn" disabled={busy !== null || still.held} onClick={() => { if (still.free()) on(); }}>{busy === 'on' ? 'Waiting for Face ID…' : 'Back on'}</button>}
        {line.stop && <button type="button" className="o-btn" disabled={busy !== null || still.held} onClick={() => { if (still.free()) off(); }}>{busy === 'off' ? (line.back ? 'Leaving it off…' : 'Turning off…') : line.back ? 'Leave off' : 'Turn off'}</button>}
      </div>
    </section>
  );
}
