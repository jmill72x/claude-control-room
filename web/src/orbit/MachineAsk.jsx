// The card for what waits for an approver's Face ID (boards 14c24c04, 0a4fdfbb,
// 5cf02159; server/lib/machine-asks.mjs): what the Mac mini's admin socket asks, and
// what a paired device's page asks (a passkey once a device has one, the revoke of the
// last device with Face ID). It sits with the permission cards in the Chat tab, on every
// paired device. Confirm, which opens Face ID, is offered only on a device that holds a
// passkey; any approver device may refuse. The words are in src/lib/orbit/machine-ask.js.
//
// One card is one ask: Chat.jsx keys it by the ask's id, so a new ask is a new
// component with nothing of the last one's (no error left showing, no button mid-tap),
// and its Confirm can't be tapped for ASK_ARM_MS after it appears. A thumb on its way
// to one card never lands on the next (Ultron's 12-09 M1). Both buttons wait a second whenever
// a card comes, ends or goes, or theirs move on the screen, as a permission card's do (`hold`,
// usePlace.js; NEXT §195).
//
// An answer can come back after the card is gone: Face ID takes a moment, and another
// device may refuse the card meanwhile. This component is unmounted by then, so the
// server's refusal is handed up (`onLost`) and Chat.jsx says it (Ultron's 12-09 low).
import { useEffect, useState } from 'react';
import { confirmAsk, refuseAsk } from './machineAskApi.js';
import { askCard, askFailure, ASK_ARM_MS } from '../lib/orbit/machine-ask.js';
import { faceIdError } from '../lib/orbit/stop.js';
import { SETTLE_MS } from '../lib/orbit/home-card.js';
import { usePlace } from './usePlace.js';

export function MachineAskCard({ ask, approver, deviceId, elapsed, onLost, hold = false }) {
  const [busy, setBusy] = useState(null);
  const place = usePlace(SETTLE_MS);
  const off = hold || place.held || busy !== null;
  const [error, setError] = useState(null);
  // The ask answered or put away on this page: { id, how }. The server's next status
  // drops it for every device; until then this page shows what was sent, not the buttons.
  const [answered, setAnswered] = useState(null);
  // Confirm waits a moment after the card appears.
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setArmed(true), ASK_ARM_MS);
    return () => clearTimeout(t);
  }, []);
  const card = askCard(ask, { elapsed, approver, deviceId });
  if (!card) return null;
  const done = answered?.id === card.id ? answered.how : null;
  const act = async how => {
    if (!place.free()) return;
    setBusy(how);
    setError(null);
    try {
      await (how === 'confirm' ? confirmAsk(card.id) : refuseAsk(card.id));
      setAnswered({ id: card.id, how });
    } catch (err) {
      setError(err?.status ? err.message : faceIdError(err));
      // The card is over (lib/orbit/machine-ask.js, askFailure): the chat says so once it is off the page.
      const lost = askFailure(card.id, how, err);
      if (lost) onLost?.(lost);
    } finally {
      setBusy(null);
    }
  };
  // Enter never answers a card: only a tap (or Space) does.
  const noEnter = e => { if (e.key === 'Enter') e.preventDefault(); };
  return (
    <section className="o-chat-card" aria-label={`${card.heading}: ${card.title}`} onKeyDown={noEnter} data-waits="ask">
      <div className="o-chat-card-head">
        <span className="o-chat-label">{card.heading}</span>
        <span className="o-chat-sub">{card.left}</span>
      </div>
      {card.after && <p className="o-chat-card-why" role="note">{card.after}</p>}
      {card.named && <p className="o-chat-card-why" role="note">{card.named}</p>}
      <h3 className="o-chat-card-tool">{card.title}</h3>
      <p className="o-chat-card-desc">{card.detail}</p>
      {card.subject && (
        <div className="o-chat-card-field">
          <span className="o-chat-card-key">Device</span>
          <span className="o-chat-card-tool">{card.subject}</span>
        </div>
      )}
      <div className="o-chat-card-field">
        <span className="o-chat-card-key">{card.checkLabel}</span>
        <span className="o-mono o-chat-card-tool" aria-label={`Check word ${card.check.split('').join(' ')}`}>{card.check}</span>
      </div>
      <p className="o-chat-card-why">{card.checkWords}</p>
      {done && <p className="o-chat-sub" role="status">{card.doneWords[done]}</p>}
      {!done && card.why && <p className="o-chat-sub">{card.why}</p>}
      {!done && card.canRefuse && (
        <div className="o-chat-card-actions" ref={place.row}>
          <button type="button" className="o-cbtn o-cbtn-deny" disabled={off} onClick={() => act('refuse')}>{busy === 'refuse' ? 'Refusing…' : 'Refuse'}</button>
          {card.canConfirm && <button type="button" className="o-cbtn o-cbtn-allow" disabled={off || !armed} onClick={() => act('confirm')}>{busy === 'confirm' ? 'Waiting for Face ID…' : 'Confirm with Face ID'}</button>}
        </div>
      )}
      {error && <p className="o-chat-card-error" role="alert">Couldn't answer: {error}</p>}
    </section>
  );
}
