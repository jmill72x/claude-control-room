import { useCallback, useEffect, useRef, useState } from 'react';
import { answerTest, backupStatus, countThis, sendTest, withFaceId } from './backupApi.js';
import { backupView, countTitle, countView, INTRO, NAME_WARNING, NOT_ARRIVED, REPLACE_ASK, SHOWN_MS, steps, YES_HOLD_MS } from '../lib/orbit/backup-alerts.js';
import { faceIdError } from '../lib/orbit/stop.js';
import { writeClip } from '../lib/orbit/copy.js';
import { holdReload } from './buildWatch.js';
import './backup-alerts.css';

// "If JarvisOS is down" and "Count this iPhone", in Chat's settings ("single pane" build 29;
// src/lib/orbit/backup-alerts.js has the words). The private name lives in this component's
// state alone: never in storage, the address or a message, and gone when the settings close.

const LABELS = { again: 'Look again', make: 'Set up backup alerts', test: 'Send a test', yes: 'Yes, it arrived', no: 'No', show: 'Show the name', replace: 'Replace it' };
const MAIN = new Set(['make', 'yes', 'test']);

function PrivateName({ name, replaced, onHide }) {
  const code = useRef(null);
  const [said, setSaid] = useState(null);
  const copy = async () => {
    const ok = await writeClip(window.navigator, name);
    if (!ok && code.current) window.getSelection()?.selectAllChildren(code.current);
    setSaid(ok ? 'Copied' : 'Not copied. The name is selected, so you can copy it by hand.');
  };
  return (
    <div className="o-backup-name" role="group" aria-label="The private name">
      <code ref={code} className="o-mono" translate="no">{name}</code>
      <div className="o-backup-row">
        <button type="button" className="o-cbtn o-cbtn-primary" onClick={copy}>Copy the name</button>
        <button type="button" className="o-cbtn" onClick={onHide}>Hide it</button>
        <span className="o-chat-sub" role="status">{said}</span>
      </div>
      <ol className="o-backup-steps">{steps(replaced).map(s => <li key={s}>{s}</li>)}</ol>
      <p className="o-chat-sub">{NAME_WARNING}</p>
    </div>
  );
}

export function BackupAlerts() {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(null); // the act under way
  const [error, setError] = useState(null);
  const [note, setNote] = useState(null);
  const [asking, setAsking] = useState(null); // the version a Replace was asked for
  const [shown, setShown] = useState(null);   // { name, replaced, until }
  const [heldFor, setHeldFor] = useState(null); // the test whose Yes and No wait a moment
  const load = useCallback(() => backupStatus().then(setStatus, err => setError(String(err?.message ?? err))), []);
  useEffect(() => {
    load();
    // Back from the ntfy app: what it says now, and a name whose time ran out while away.
    const onSee = () => { if (document.visibilityState !== 'visible') return; load(); setShown(s => (s !== null && Date.now() >= s.until ? null : s)); };
    document.addEventListener('visibilitychange', onSee);
    return () => document.removeEventListener('visibilitychange', onSee);
  }, [load]);
  // While the name is up: it goes by itself, and a new build doesn't take it away before.
  useEffect(() => {
    if (shown === null) return undefined;
    holdReload('backup-name', true);
    const t = setTimeout(() => setShown(null), Math.max(0, shown.until - Date.now()));
    return () => { clearTimeout(t); holdReload('backup-name', false); };
  }, [shown]);
  const test = status?.test?.id ?? null;
  useEffect(() => {
    if (test === null) return undefined;
    setHeldFor(test);
    const t = setTimeout(() => setHeldFor(null), YES_HOLD_MS);
    return () => clearTimeout(t);
  }, [test]);

  const act = async (what, version = null) => {
    if (busy !== null) return;
    setBusy(what);
    setError(null);
    setNote(null);
    try {
      if (what === 'make' || what === 'show' || what === 'replace') {
        const name = await withFaceId(what, version);
        setShown({ name, replaced: what === 'replace', until: Date.now() + SHOWN_MS });
      } else if (what === 'test') await sendTest();
      else if (what === 'yes' || what === 'no') {
        await answerTest(test, what === 'yes');
        if (what === 'no') setNote(NOT_ARRIVED);
        else setShown(null);
      } else if (what === 'count' || what === 'uncount') await countThis(what === 'count');
    } catch (err) {
      setError(err?.status ? String(err.message) : what === 'make' || what === 'show' || what === 'replace' ? faceIdError(err) : 'JarvisOS did not answer. Nothing changed that this page knows of. Try again.');
    } finally {
      setAsking(null);
      await load();
      setBusy(null);
    }
  };

  const view = status === null ? null : backupView(status);
  const count = status === null ? null : countView(status);
  const tap = a => { if (a === 'replace') { setError(null); setNote(null); setAsking(status.version); } else act(a); };
  const words = a => (busy !== a ? LABELS[a] : a === 'make' || a === 'show' ? 'Waiting for Face ID…' : a === 'test' ? 'Sending…' : LABELS[a]);
  return (
    <section className="o-backup" aria-labelledby="o-backup-title">
      <h3 id="o-backup-title" className="o-chat-label">If JarvisOS is down</h3>
      <p className="o-chat-sub">{INTRO}</p>
      {view === null && error === null && <p className="o-chat-sub">Checking…</p>}
      {view === null && error !== null && <div className="o-backup-row"><button type="button" className="o-cbtn" onClick={() => { setError(null); load(); }}>Look again</button></div>}
      {view !== null && (
        <>
          <p className={`o-backup-line o-backup-${view.state}`} role="status">{view.line}</p>
          {shown !== null && <PrivateName key={shown.name} name={shown.name} replaced={shown.replaced} onHide={() => setShown(null)} />}
          {view.no && <p className="o-chat-sub">{view.no}</p>}
          {asking === null ? (
            <div className="o-backup-row">
              {view.actions.filter(a => a !== 'show' || shown === null).map(a => (
                <button key={a} type="button" className={`o-cbtn${MAIN.has(a) ? ' o-cbtn-primary' : ''}`} disabled={busy !== null || ((a === 'yes' || a === 'no') && heldFor === test)} onClick={() => tap(a)}>{words(a)}</button>
              ))}
            </div>
          ) : (
            <>
              <p className="o-backup-line">{REPLACE_ASK}</p>
              <div className="o-backup-row">
                <button type="button" className="o-cbtn o-cbtn-deny" disabled={busy !== null} onClick={() => act('replace', asking)}>{busy === 'replace' ? 'Waiting for Face ID…' : 'Replace the name'}</button>
                <button type="button" className="o-cbtn" disabled={busy !== null} onClick={() => setAsking(null)}>Keep it</button>
              </div>
            </>
          )}
        </>
      )}
      {note && <p className="o-backup-line" role="status">{note}</p>}
      {error && <p className="o-chat-card-error" role="alert">{error}</p>}
      {count !== null && (
        <>
          <h3 className="o-chat-label">{countTitle(status)}</h3>
          <p className="o-backup-line" role="status">{count.line}</p>
          {count.action && <div className="o-backup-row"><button type="button" className={`o-cbtn${count.action === 'count' ? ' o-cbtn-primary' : ''}`} disabled={busy !== null} onClick={() => act(count.action)}>{count.action === 'count' ? 'Count this iPhone' : 'Stop counting it'}</button></div>}
        </>
      )}
    </section>
  );
}
