import { useState } from 'react';
import { canAck, untilChoices, ackBody, hideSaved, savedId } from '../lib/orbit/acks.js';
import { ack } from './ackApi.js';
import { isLeadDownAlert } from '../lib/orbit/runbook.js';
import { RunbookLink } from './Runbook.jsx';
import { stripText } from '../lib/orbit/local-alerts.js';
import { ALERT_LOST, NOT_DRAWN, alertsReset } from '../lib/orbit/net.js';
import { Net } from './Net.jsx';
import { ToldOf } from './Told.jsx';

// Acknowledging a known miss (docs/design/2026-11-10-jarvis-os-home.md, §6). The
// red strip under the header keeps its alerts; a failed job or a down service gets
// an Acknowledge button, which opens a two-field form (a note, and until when) in
// the strip. Saving POSTs to /api/acks and asks the page to reload the payload:
// the alert then leaves the strip and the Jobs chip reads "all OK · 1 ack".

// `variant` is 'strip' (white on the red strip) or 'card' (in a Needs you card).
export function AckForm({ alert, now, onDone, onCancel, variant = 'strip' }) {
  const [note, setNote] = useState('');
  const [choice, setChoice] = useState('next');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const choices = untilChoices(alert, now);

  // The browser's own submit is stopped here: the policy allows no form action.
  const submit = async e => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await ack(ackBody(alert, { note, choice }, Date.now()));
      onDone(alert);
    } catch (err) {
      setError(String(err?.message ?? err));
      setBusy(false);
    }
  };

  return (
    <form className={`o-ack-form${variant === 'card' ? ' o-ack-form-card' : ''}`} onSubmit={submit} aria-label={`Acknowledge: ${alert.text}`}>
      <span className="o-ack-what">Acknowledge: {alert.text}</span>
      <label className="o-ack-field">
        <span className="o-ack-label">Note</span>
        <input className="o-input o-ack-input" value={note} maxLength={200} autoComplete="off"
          placeholder="what happened (optional)" onChange={e => setNote(e.target.value)} />
      </label>
      <div className="o-ack-choices" role="radiogroup" aria-label="Silence it">
        {choices.map(c => (
          <label key={c.id} className="o-ack-choice">
            <input type="radio" name="ack-until" value={c.id} checked={choice === c.id} onChange={() => setChoice(c.id)} />
            {c.label}
          </label>
        ))}
      </div>
      <div className="o-ack-actions">
        <button type="submit" className="o-ack-btn o-ack-save" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" className="o-ack-btn" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
      {error && <span className="o-ack-error" role="status">Couldn't save: {error}</span>}
    </form>
  );
}

// "<lead> is not running" also offers "Bring Jarvis Back" (lib/orbit/runbook.js),
// on every tab: `services` is the health panel's list and `leadName` the roster's lead.
export function AlertStrip({ alerts: given, now, onChanged, services = null, leadName = null }) {
  const [open, setOpen] = useState(null);
  const [saved, setSaved] = useState(() => new Set());
  const alerts = hideSaved(given, saved);
  if (!alerts?.length) return null;
  const opened = open ? alerts.find(a => a?.key === open) : null;
  return (
    <div className="o-alerts" role="alert">
      <div className="o-wrap o-alerts-inner">
        <span className="o-mono o-alerts-tag">Attention</span>
        {alerts.map((a, i) => (
          <Net key={a?.key ?? i} kind="strip" reset={alertsReset([a])} fallback={<span className="o-net-line">{ALERT_LOST}<ToldOf kind="strip" /></span>}>
            <Alert a={a} services={services} leadName={leadName} open={open} setOpen={setOpen} />
          </Net>
        ))}
        {opened && (
          <Net key={opened.key} kind="strip" fallback={<span className="o-net-line">{NOT_DRAWN}<ToldOf kind="strip" /> <button type="button" className="o-ack-btn" onClick={() => setOpen(null)}>Cancel</button></span>}>
            <AckForm alert={opened} now={now} onCancel={() => setOpen(null)}
              onDone={a => { setSaved(s => new Set([...s, savedId(a)])); setOpen(null); onChanged?.(); }} />
          </Net>
        )}
      </div>
    </div>
  );
}
// Each has a net of its own, so one that can't be drawn hides none of the others.
function Alert({ a, services, leadName, open, setOpen }) {
  return (
    <span className="o-alert">
      <span>{stripText(a)}</span>
      {isLeadDownAlert(a, services, leadName) && <RunbookLink className="o-ack-btn o-runbook-btn" />}
      {canAck(a) && open !== a.key && (
        <button type="button" className="o-ack-btn" onClick={() => setOpen(a.key)}>Acknowledge</button>
      )}
    </span>
  );
}
