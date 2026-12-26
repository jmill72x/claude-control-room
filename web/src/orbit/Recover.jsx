// Restart Jarvis from the page (board 98a30b15; server/lib/jarvis-recover.mjs). One
// provider in OrbitApp holds the status read and the one sheet, so the sheet outlives the
// alert that opened it (Jarvis coming back clears the alert while the sheet still waits
// for the result). The card sits under the alert strip on every tab; the Chat banner and
// the Chat menu open the same sheet. The logic is in src/lib/orbit/recover.js.
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { recoverStatus, restartJarvis } from './recoverApi.js';
import { setUpFaceId } from './stopApi.js';
import { faceIdError, setupWords, pendingWords, askedWords } from '../lib/orbit/stop.js';
import { askedNote } from '../lib/orbit/machine-ask.js';
import { RECOVER_COMMAND, RECOVER_WHERE, POLL_MS, RESTART_JARVIS, RESTART_JARVIS_SAYS, RUNS_CHANGED, buttonState, recoverCard, sheetPhase, sheetNotes, runsWarning, verdictWords } from '../lib/orbit/recover.js';
import { clock } from '../lib/orbit/page.js';
import { RunbookLink } from './Runbook.jsx';

const RecoverContext = createContext(null);
const useRecover = () => useContext(RecoverContext);

// `down` is the strip's alert that says the lead is down, or null (recover.js,
// leadDownAlert). The status is read once on load, again whenever he goes down or the
// sheet opens, and every POLL_MS while a run is going.
export function RecoverProvider({ down, children }) {
  const [status, setStatus] = useState(null);
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState(null);
  // True from the sheet's opening until its fresh status read is back: the sheet's
  // restart waits for it, so it warns from what is live now (board d8f27c49).
  const [checking, setChecking] = useState(false);
  const read = useCallback(async () => {
    try {
      const s = await recoverStatus();
      setStatus({ ...s, usable: true });
    } catch {
      setStatus({ usable: false });
    }
  }, []);
  const isDown = down !== null;
  useEffect(() => { read(); }, [read, isDown]);
  const running = status?.usable === true && Boolean(status.running);
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(read, POLL_MS);
    return () => clearInterval(t);
  }, [running, read]);
  const value = {
    status, read, setStatus, down, dismissed, checking,
    dismiss: setDismissed,
    open: () => { setOpen(true); setChecking(true); read().finally(() => setChecking(false)); }
  };
  return (
    <RecoverContext.Provider value={value}>
      {children}
      {open && <RecoverSheet onClose={() => setOpen(false)} />}
    </RecoverContext.Provider>
  );
}

// The one line, with Copy: the way back when the button can't be used.
export function CommandLine({ command = RECOVER_COMMAND }) {
  const [copied, setCopied] = useState(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied('Copied');
    } catch {
      setCopied('Copy failed: select the line instead');
    }
  };
  return (
    <div className="o-recover-cmd">
      <p className="o-recover-where">{RECOVER_WHERE}</p>
      <div className="o-recover-cmdrow">
        <code className="o-mono o-recover-code">{command}</code>
        <button type="button" className="o-btn o-recover-copy" onClick={copy} aria-label="Copy the command">{copied === 'Copied' ? 'Copied' : 'Copy'}</button>
      </div>
      {copied && copied !== 'Copied' && <p className="o-recover-why" role="status">{copied}</p>}
    </div>
  );
}

// The card under the alert strip: the lead down, a restart going, or how the last one
// ended (for half an hour, until put away).
export function RecoverCard({ now }) {
  const ctx = useRecover();
  if (!ctx) return null;
  const card = recoverCard({ down: ctx.down, status: ctx.status, now, dismissed: ctx.dismissed });
  if (!card) return null;
  const btn = buttonState(ctx.status);
  const offer = card.phase === 'down' || card.down === true;
  const tone = card.phase === 'done' ? (card.ok ? 'ok' : 'bad') : card.phase;
  return (
    <section className={`o-recover o-recover-${tone}`} aria-labelledby="o-recover-title">
      <div className="o-wrap o-recover-inner">
        <div className="o-recover-main">
          <h2 id="o-recover-title" className="o-recover-title">{card.title}</h2>
          {card.line && <p className="o-mono o-recover-line" role="status">{card.line}</p>}
          <p className="o-recover-text">{card.text}</p>
          {offer && btn.show && !btn.can && btn.why && <p className="o-recover-why">{btn.why}</p>}
        </div>
        <div className="o-recover-actions">
          {offer && btn.show && <button type="button" className="o-btn o-btn-accent" onClick={ctx.open} disabled={!btn.can}>Restart Jarvis</button>}
          {card.phase === 'running' && <button type="button" className="o-btn" onClick={ctx.open}>Show</button>}
          {offer && <RunbookLink className="o-btn o-runbook-btn" />}
          {card.phase === 'done' && <button type="button" className="o-btn" onClick={() => ctx.dismiss(card.runId)}>Done</button>}
        </div>
        {offer && <CommandLine />}
      </div>
    </section>
  );
}

// How the last restart ended, or null (Switches.jsx: "Start Jarvis without Discord" waits for one).
export const useLastRestart = () => useRecover()?.status?.last ?? null;
// Whether one is going now.
export function useRestarting() {
  const status = useRecover()?.status;
  return status?.usable === true && Boolean(status.running);
}

// A "Restart Jarvis" button that opens the sheet (the Chat banner, and that row of Switches), shown only
// on a device that may restart.
export function RecoverButton({ className }) {
  const ctx = useRecover();
  if (!ctx || !buttonState(ctx.status).show) return null;
  return <button type="button" className={className} onClick={ctx.open}>Restart Jarvis</button>;
}

// The Chat menu's item: always there on a device that may restart, for a Jarvis who is
// stuck in a way nothing on the page has noticed.
export function RecoverMenuItem({ onClose }) {
  const ctx = useRecover();
  if (!ctx || !buttonState(ctx.status).show) return null;
  return (
    <button type="button" role="menuitem" className="o-chat-menuitem o-chat-menuitem-two" onClick={() => { onClose(); ctx.open(); }}>
      <span>{RESTART_JARVIS}…</span> <span className="o-chat-menusays">{RESTART_JARVIS_SAYS}</span>
    </button>
  );
}

// The sheet: a confirm, Face ID, then the run going and its end. Without a passkey it
// sets one up (the Stop's own), and says how that is confirmed: the card on a device
// that already has Face ID, or, for the very first device, the code for the Mac mini.
function RecoverSheet({ onClose }) {
  const ctx = useRecover();
  const [local, setLocal] = useState(null);
  const [mine, setMine] = useState(null);
  const [code, setCode] = useState(null);
  const [asked, setAsked] = useState(null);
  const [error, setError] = useState(null);
  const [settingUp, setSettingUp] = useState(false);
  const status = ctx.status;
  const phase = sheetPhase(local, status, mine);
  const busy = local === 'working' || settingUp;
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);
  const btn = buttonState(status);
  // Agent runs it would stop: said before Face ID, with Cancel the default (d8f27c49).
  const warn = phase === 'confirm' || phase === 'working' ? runsWarning(status) : null;
  const checking = ctx.checking === true;
  const go = async () => {
    setLocal('working');
    setError(null);
    try {
      const r = await restartJarvis(warn?.ids ?? []);
      setMine(r.run?.id ?? null);
      ctx.setStatus(s => ({ ...s, running: r.run, blocked: 'A restart is going now.' }));
      setLocal(null);
      ctx.read();
    } catch (err) {
      setLocal(null);
      // The server saw runs this sheet didn't name: show its list, and say it changed.
      if (err?.status === 409 && err.body?.agents) {
        ctx.setStatus(s => ({ ...s, agents: err.body.agents }));
        setError(RUNS_CHANGED);
      } else {
        setError(err?.status ? err.message : faceIdError(err));
      }
      ctx.read();
    }
  };
  const setUp = async () => {
    setSettingUp(true);
    setError(null);
    try {
      const r = await setUpFaceId();
      // With a device that already has Face ID, the server asks it; else it answers a code.
      const note = askedNote(r);
      if (note) {
        setAsked(note);
        // Said at once, so the sheet never shows the set-up button again before the read is back.
        ctx.setStatus(s => ({ ...s, pending: true, pendingHow: 'ask', pendingUntil: r.expiresAt }));
        setLocal('asked');
      } else {
        setCode(r.code);
        setLocal('code');
      }
      ctx.read();
    } catch (err) {
      setError(err?.status ? err.message : faceIdError(err));
    } finally {
      setSettingUp(false);
    }
  };
  // A set-up waiting for Face ID on another device: the status is read until it is
  // confirmed (on to the restart), refused or timed out (back to the set-up).
  const waitingAsk = (phase === 'asked' || phase === 'pending') && status?.pendingHow === 'ask';
  const readStatus = ctx.read;
  useEffect(() => {
    if (!waitingAsk) return undefined;
    const t = setInterval(readStatus, POLL_MS);
    return () => clearInterval(t);
  }, [waitingAsk, readStatus]);
  const last = status?.last ?? null;
  const result = phase === 'done' && last ? verdictWords(last.verdict) : null;
  const pendingUntil = Number.isFinite(status?.pendingUntil) ? clock(status.pendingUntil) : null;
  return (
    <div className="o-chat o-chat-sheet-back" onClick={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="o-chat-sheet o-stop-sheet o-recover-sheet" role="dialog" aria-modal="true" aria-labelledby="o-recover-sheet-title">
        <div className="o-chat-sheet-head">
          <h2 id="o-recover-sheet-title" className="o-chat-h2">{phase === 'setup' || phase === 'pending' || phase === 'code' || phase === 'asked' ? 'Face ID for restarts' : RESTART_JARVIS}</h2>
          <button type="button" className="o-chat-iconbtn" aria-label="Close" onClick={onClose} disabled={busy}>×</button>
        </div>
        {phase === 'loading' && <p className="o-stop-small">Checking…</p>}
        {(phase === 'confirm' || phase === 'working') && (
          <>
            {warn && <p className="o-recover-runs" role="alert">{warn.text}</p>}
            <p className="o-stop-detail">{RESTART_JARVIS_SAYS}</p>
            <p className="o-stop-detail">The Mac mini runs jarvis-recover: it fixes what has stopped Jarvis before, then restarts him. A turn he is in ends. It takes a minute or two.</p>
            {sheetNotes(status).map(note => <p key={note} className="o-recover-note" role="status">{note}</p>)}
            {!btn.can && btn.why && <p className="o-stop-error" role="status">{btn.why}</p>}
          </>
        )}
        {phase === 'setup' && <p className="o-stop-detail">{setupWords('A restart')} It is the same passkey as Stop.</p>}
        {phase === 'pending' && <p className="o-stop-detail">{pendingWords(status?.pendingHow, pendingUntil)} Then come back.</p>}
        {phase === 'asked' && asked && (
          <>
            <p className="o-stop-detail">{askedWords(asked)}</p>
            <p className="o-mono o-stop-code" aria-label={`Check word ${asked.check.split('').join(' ')}`}>{asked.check}</p>
            <p className="o-stop-small">Confirm there only if the card shows the same check word. This sheet moves on once it is confirmed.</p>
          </>
        )}
        {phase === 'code' && (
          <>
            <p className="o-stop-detail">At the Mac mini, within 10 minutes, run:</p>
            <p className="o-mono o-stop-code">bin/chat-pair passkey {code}</p>
            <p className="o-stop-small">It shows this device's name; type it to confirm. Then come back and tap Restart Jarvis again.</p>
          </>
        )}
        {phase === 'running' && (
          <p className="o-stop-detail" role="status">Restarting Jarvis… asked from {status.running.by} at {clock(status.running.startedAt)}. It takes a minute or two. You can close this: the card at the top shows the result.</p>
        )}
        {phase === 'done' && result && (
          <div className={`o-recover-result o-recover-result-${result.ok ? 'ok' : 'bad'}`} role="status">
            <p className="o-recover-result-label">{result.label}</p>
            <p className="o-mono o-recover-line">{last.line || '(no line)'}</p>
          </div>
        )}
        {phase === 'unusable' && <p className="o-stop-detail">This device can't restart Jarvis: only a paired device marked approver can, with Face ID.</p>}
        {error && <p className="o-stop-error" role="alert">{error}</p>}
        <CommandLine />
        <div className="o-stop-actions">
          {(phase === 'confirm' || phase === 'working') && (
            <button type="button" className={warn ? 'o-stop-anyway' : 'o-stop-go'} onClick={go} disabled={busy || checking || !btn.can}>{busy ? 'Waiting for Face ID…' : checking ? 'Checking…' : warn ? 'Restart anyway' : 'Restart with Face ID'}</button>
          )}
          {phase === 'setup' && (
            <button type="button" className="o-stop-go o-stop-setup" onClick={setUp} disabled={busy}>{settingUp ? 'Waiting for Face ID…' : 'Set up Face ID'}</button>
          )}
          {/* With runs live, Cancel is the default: filled, and focused, so Enter cancels. */}
          <button type="button" key={warn ? 'cancel-main' : 'cancel'} className={warn ? 'o-stop-cancel o-stop-cancel-main' : 'o-stop-cancel'} onClick={onClose} disabled={busy} autoFocus={Boolean(warn)}>{phase === 'confirm' || phase === 'setup' ? 'Cancel' : 'Close'}</button>
        </div>
      </div>
    </div>
  );
}
