import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { answerTest, backupStatus, countThis, nameWithFaceId, sendTest, stopCounting } from './backupApi.js';
import { awayNote, backupView, CLIP_LEFT, countTitle, countView, INTRO, NAME_WARNING, NOT_ARRIVED, REPLACE_ASK, SHOWN_MS, steps, YES_HOLD_MS } from '../lib/orbit/backup-alerts.js';
import { askSwitchesAgain } from './switchesApi.js';
import { faceIdError } from '../lib/orbit/stop.js';
import { writeClip } from '../lib/orbit/copy.js';
import { holdReload } from './buildWatch.js';
import './backup-alerts.css';

// "If JarvisOS is down" and "Count this iPhone", in Chat's settings ("single pane" build 29;
// src/lib/orbit/backup-alerts.js has the words). The private name lives in this component's
// state alone: never in storage, the address or a message, and gone when the settings close.
// The clipboard keeps a copy he made, so Hide it and Yes, both taps, write a blank over it.

const LABELS = { again: 'Look again', make: 'Set up backup alerts', test: 'Send a test', yes: 'Yes, it arrived', no: 'No', show: 'Show the name', replace: 'Replace it' };
const MAIN = new Set(['make', 'yes', 'test']);
const FACE = new Set(['make', 'show', 'replace', 'count']);

function PrivateName({ name, replaced, onCopied, onHide }) {
  const code = useRef(null);
  const [said, setSaid] = useState(null);
  const copy = async () => {
    const ok = await writeClip(window.navigator, name);
    if (ok) onCopied();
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
  const [ready, setReady] = useState(null);   // the test whose Yes and No have waited their moment
  const copied = useRef(false);               // the name is on the clipboard, by this page
  // One that fails after an act leaves that act's own words up.
  const load = useCallback(() => backupStatus().then(setStatus, err => setError(was => was ?? (err?.status ? String(err.message) : 'JarvisOS did not answer. Look again in a moment.'))), []);
  useEffect(() => {
    load();
    // Back from the ntfy app: what it says now, and a name whose time ran out while away.
    const onSee = () => { if (document.visibilityState !== 'visible') return; load(); setShown(s => (s !== null && Date.now() >= s.until ? null : s)); };
    document.addEventListener('visibilitychange', onSee);
    return () => document.removeEventListener('visibilitychange', onSee);
  }, [load]);
  // While the name is up: it goes by itself, and a new build doesn't take it away before. Once
  // copied, it is taken off as he leaves for the other app, before the phone keeps its
  // picture of this page for the app switcher.
  useEffect(() => {
    if (shown === null) return undefined;
    holdReload('backup-name', true);
    const t = setTimeout(() => setShown(null), Math.max(0, shown.until - Date.now()));
    const onLeave = () => { if (document.visibilityState === 'hidden' && copied.current) flushSync(() => { setShown(null); setNote(awayNote(shown.replaced)); }); };
    document.addEventListener('visibilitychange', onLeave);
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', onLeave); holdReload('backup-name', false); };
  }, [shown]);
  // Yes and No are held from the first time a test is drawn, not from an effect after it.
  const test = status?.test?.id ?? null;
  const held = ready !== test;
  useEffect(() => {
    if (test === null) return undefined;
    const t = setTimeout(() => setReady(test), YES_HOLD_MS);
    return () => clearTimeout(t);
  }, [test]);
  // In the tap itself: a browser gives its clipboard to nothing later.
  const wipe = () => {
    if (!copied.current) return;
    copied.current = false;
    writeClip(window.navigator, ' ').then(ok => { if (!ok) setNote(CLIP_LEFT); });
  };

  const act = async (what, version = null) => {
    if (busy !== null) return;
    setBusy(what);
    setError(null);
    setNote(null);
    if (what === 'yes') wipe();
    try {
      if (what === 'make' || what === 'show' || what === 'replace') {
        const name = await nameWithFaceId(what, version);
        if (what !== 'show') copied.current = false; // what he copied before was another name
        setShown({ name, replaced: what === 'replace', until: Date.now() + SHOWN_MS });
      } else if (what === 'test') await sendTest();
      else if (what === 'yes' || what === 'no') {
        await answerTest(test, what === 'yes');
        if (what === 'no') setNote(NOT_ARRIVED);
        else setShown(null);
      } else if (what === 'count') await countThis(count.instead);
      else if (what === 'uncount') await stopCounting();
    } catch (err) {
      // A TypeError is a request that got no answer, not Face ID's own.
      setError(err?.status ? String(err.message) : FACE.has(what) && err?.name !== 'TypeError' ? faceIdError(err) :'JarvisOS did not answer. Nothing changed that this page knows of. Try again.');
    } finally {
      setAsking(null);
      askSwitchesAgain(); // the switches below say what is not ready; also after an act whose answer was lost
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
          {shown !== null && <PrivateName key={shown.until} name={shown.name} replaced={shown.replaced} onCopied={() => { copied.current = true; }} onHide={() => { wipe(); setShown(null); }} />}
          {view.no && <p className="o-chat-sub">{view.no}</p>}
          {asking === null ? (
            <div className="o-backup-row">
              {view.actions.filter(a => a !== 'show' || shown === null).map(a => (
                <button key={a} type="button" className={`o-cbtn${MAIN.has(a) ? ' o-cbtn-primary' : ''}`} disabled={busy !== null || ((a === 'yes' || a === 'no') && held)} onClick={() => tap(a)}>{words(a)}</button>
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
          <h3 id="o-count-title" className="o-chat-label">{countTitle(status)}</h3>
          <p className="o-backup-line" role="status">{count.line}</p>
          {count.also && <p className="o-backup-line">{count.also}</p>}
          {count.before && <p className="o-backup-line">{count.before}</p>}
          {count.action && <div className="o-backup-row"><button type="button" className={`o-cbtn${count.action === 'count' ? ' o-cbtn-primary' : ''}`} disabled={busy !== null} onClick={() => act(count.action)}>{busy === 'count' ? 'Waiting for Face ID…' : count.action === 'count' ? 'Count this iPhone' : 'Stop counting it'}</button></div>}
        </>
      )}
    </section>
  );
}
