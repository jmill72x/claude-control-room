// Live agents, the Now tab of the Agents card on the Overview (war room; a panel of
// its own until 2026-11-14): the agent runs going right now, from the `liveAgents`
// block in the sessions panel. The card (Agents.jsx) draws the heading and the
// "3 running · each minute" line; this draws the rows. Slice 2 adds a Stop
// button on the lead's background agents, for an approver device only: a confirm
// sheet, then Face ID, then the server asks Jarvis to stop the run (server
// lib/agent-stop.mjs). The logic is in src/lib/orbit/live.js and stop.js.
import { Fragment, useEffect, useState } from 'react';
import { envelopeOf } from '../lib/format.js';
import { liveRows, approvalNote, okWaits, okAnswers } from '../lib/orbit/live.js';
import { stopQuestion, faceIdError, setupWords, pendingWords, askedWords } from '../lib/orbit/stop.js';
import { askedNote } from '../lib/orbit/machine-ask.js';
import { unavailable, PARTIAL } from '../lib/orbit/page.js';
import { stepUpStatus, setUpFaceId, stopRun } from './stopApi.js';
import { Avatar } from './Avatar.jsx';
import { Bell } from './Bell.jsx';
import { Note } from './Note.jsx';

// What the Stop button needs of the Face ID status: a passkey, or a set-up still waiting
// (until when, and for what: 'code' at the Mac mini, 'ask' on a device with Face ID).
const readStep = () => stepUpStatus().then(s => ({ ok: true, passkey: s.passkey === true, pendingUntil: s.pending === true ? s.pendingUntil : null, pendingHow: s.pending === true ? s.pendingHow ?? null : null }));

export function LiveList({ payload, now, roster }) {
  const env = envelopeOf(payload?.sessions);
  const live = env.data?.liveAgents ?? null;
  const partial = (env.data?.unreadablePaths?.length ?? 0) > 0;
  // The approval cards waiting (board c096fc21): a run's row is marked; the rest are named
  // in a line, in place of "No agents running." or under the list.
  const waits = okWaits(payload);
  // And the ones answered here whose call goes on (board 383b8656).
  const answered = okAnswers(payload);
  const rows = live ? liveRows({ live, roster, now, waits, answered }) : [];
  const cards = live ? approvalNote(waits, now, rows, answered) : null;
  const anyStoppable = rows.some(r => r.stoppable);
  // Whether this device may stop (an approver) and has Face ID set up: asked once,
  // and only when a row could show a Stop.
  const [step, setStep] = useState(null);
  const [sheet, setSheet] = useState(null);
  useEffect(() => {
    if (!anyStoppable || step !== null) return;
    let gone = false;
    readStep().then(s => { if (!gone) setStep(s); }).catch(() => { if (!gone) setStep({ ok: false }); });
    return () => { gone = true; };
  }, [anyStoppable, step]);
  // A tap on Stop while the last read showed no passkey reads again first: a set-up is
  // confirmed somewhere else (another device's Face ID, or the Mac mini), and this page
  // hears of it only by asking.
  const openSheet = async row => {
    if (step?.ok && !step.passkey) { try { setStep(await readStep()); } catch { /* the last read stands */ } }
    setSheet(row);
  };
  let note = null;
  if (env.status === 'unavailable' && !live) note = unavailable(env);
  else if (env.data && !live) note = 'The server running now does not send live agents. They arrive with the next JarvisOS update.';
  else if (!env.data) note = 'Nothing to show yet.';
  else if (rows.length === 0) note = cards ?? 'No agents running.';
  return (
    <div className="o-live">
      {note ? <Note>{note}</Note> : (
        <ul className="o-live-list">
          {rows.map(r => (
            <li key={r.key} className="o-live-row">
              <Avatar agent={r.agent} size={32} />
              <div className="o-live-body">
                <p className="o-live-top">
                  <b className="o-live-name">{r.name}</b>
                  {r.kind && <span className="o-live-kind">{r.kind}</span>}
                  {r.model && <span className="o-live-model">{r.model}</span>}
                  <span className="o-mono o-live-for">{r.running}</span>
                </p>
                <p className="o-live-task">{r.task}</p>
                <p className="o-live-meta">
                  {[r.tokens, r.session].filter(Boolean).map((piece, i) => (
                    <Fragment key={i}>{i > 0 && ' · '}<span className="o-live-piece">{piece}</span></Fragment>
                  ))}
                  {r.quiet && <span className={r.ok ? 'o-live-quiet o-live-ok' : 'o-live-quiet'}>{r.quiet}</span>}
                </p>
                {r.bell && <Bell kind="run" refId={r.id} about={`${r.name}'s run`} />}
              </div>
              {r.stoppable && step?.ok && (
                <button type="button" className="o-live-stop" onClick={() => openSheet(r)} aria-label={`Stop ${r.name}`}>Stop</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!note && cards && <Note>{cards}</Note>}
      {live && partial && <Note>{PARTIAL}</Note>}
      {sheet && <StopSheet row={sheet} step={step} onStep={setStep} onClose={() => setSheet(null)} />}
    </div>
  );
}

// The confirm sheet: two taps and Face ID. Without a passkey yet, it sets one up and
// says how that is confirmed instead: the card on a device that already has Face ID
// (`asked`), or, for the very first device, the code to type at the Mac mini (`code`).
function StopSheet({ row, step, onStep, onClose }) {
  const [state, setState] = useState({ phase: step.passkey ? 'confirm' : 'setup' });
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const q = stopQuestion(row);
  const busy = state.phase === 'working';
  const go = async () => {
    setState({ phase: 'working' });
    try {
      const r = await stopRun(row.id);
      setState({ phase: 'sent', text: r.note });
    } catch (err) {
      setState({ phase: 'confirm', error: err?.status ? err.message : faceIdError(err) });
    }
  };
  const setUp = async () => {
    setState({ phase: 'working' });
    try {
      const r = await setUpFaceId();
      // With a device that already has Face ID, the server asks it; else it answers a code.
      const note = askedNote(r);
      onStep({ ...step, pendingUntil: r.expiresAt, pendingHow: note ? 'ask' : 'code' });
      setState(note ? { phase: 'asked', note } : { phase: 'code', code: r.code });
    } catch (err) {
      setState({ phase: 'setup', error: err?.status ? err.message : faceIdError(err) });
    }
  };
  return (
    <div className="o-chat o-chat-sheet-back" onClick={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="o-chat-sheet o-stop-sheet" role="dialog" aria-modal="true" aria-labelledby="o-stop-title">
        <div className="o-chat-sheet-head">
          <h2 id="o-stop-title" className="o-chat-h2">{state.phase === 'setup' || state.phase === 'code' || state.phase === 'asked' ? 'Face ID for stops' : q.title}</h2>
          <button type="button" className="o-chat-iconbtn" aria-label="Close" onClick={onClose} disabled={busy}>×</button>
        </div>
        {(state.phase === 'confirm' || state.phase === 'working') && step.passkey && (
          <>
            <p className="o-stop-detail">{q.detail}</p>
            <p className="o-stop-small">Jarvis stops it at its next turn and answers in the chat. A stop ends the run; it does not undo what the run already did.</p>
          </>
        )}
        {(state.phase === 'setup' || (state.phase === 'working' && !step.passkey)) && (
          <p className="o-stop-detail">{step.pendingUntil
            ? `${pendingWords(step.pendingHow, new Date(step.pendingUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))} Then tap Stop again.`
            : setupWords('A stop')}</p>
        )}
        {state.phase === 'asked' && (
          <>
            <p className="o-stop-detail">{askedWords(state.note)}</p>
            <p className="o-mono o-stop-code" aria-label={`Check word ${state.note.check.split('').join(' ')}`}>{state.note.check}</p>
            <p className="o-stop-small">Confirm there only if the card shows the same check word. Then come back and tap Stop again.</p>
          </>
        )}
        {state.phase === 'code' && (
          <>
            <p className="o-stop-detail">At the Mac mini, within 10 minutes, run:</p>
            <p className="o-mono o-stop-code">bin/chat-pair passkey {state.code}</p>
            <p className="o-stop-small">It shows this device's name; type it to confirm. Then come back and tap Stop again.</p>
          </>
        )}
        {state.phase === 'sent' && <p className="o-stop-detail">{state.text}</p>}
        {state.error && <p className="o-stop-error" role="alert">{state.error}</p>}
        <div className="o-stop-actions">
          {step.passkey && (state.phase === 'confirm' || state.phase === 'working') && (
            <button type="button" className="o-stop-go" onClick={go} disabled={busy}>{busy ? 'Waiting for Face ID…' : 'Stop with Face ID'}</button>
          )}
          {!step.passkey && !step.pendingUntil && (state.phase === 'setup' || state.phase === 'working') && (
            <button type="button" className="o-stop-go o-stop-setup" onClick={setUp} disabled={busy}>{busy ? 'Waiting for Face ID…' : 'Set up Face ID'}</button>
          )}
          <button type="button" className="o-stop-cancel" onClick={onClose} disabled={busy}>{state.phase === 'sent' || state.phase === 'code' || state.phase === 'asked' ? 'Done' : 'Cancel'}</button>
        </div>
      </div>
    </div>
  );
}
