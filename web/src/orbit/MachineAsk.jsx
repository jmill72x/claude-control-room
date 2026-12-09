// The card for what the Mac mini asks an approver's Face ID for (board 14c24c04;
// server/lib/machine-asks.mjs). It sits with the permission cards in the Chat tab, on
// every paired device; only an approver device gets the buttons, and Confirm opens
// Face ID. The words are in src/lib/orbit/machine-ask.js.
import { useState } from 'react';
import { confirmAsk, refuseAsk } from './machineAskApi.js';
import { askCard, ASK_CHECK_WORDS, ASK_DONE_WORDS } from '../lib/orbit/machine-ask.js';
import { faceIdError } from '../lib/orbit/stop.js';

export function MachineAskCard({ ask, approver, elapsed }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  // The ask answered or put away on this page: { id, how }. The server's next status
  // drops it for every device; until then this page shows what was sent, not the buttons.
  const [answered, setAnswered] = useState(null);
  const card = askCard(ask, { elapsed, approver });
  if (!card) return null;
  const done = answered?.id === card.id ? answered.how : null;
  const act = async how => {
    setBusy(how);
    setError(null);
    try {
      await (how === 'confirm' ? confirmAsk(card.id) : refuseAsk(card.id));
      setAnswered({ id: card.id, how });
    } catch (err) {
      setError(err?.status ? err.message : faceIdError(err));
    } finally {
      setBusy(null);
    }
  };
  // Enter never answers a card: only a tap (or Space) does.
  const noEnter = e => { if (e.key === 'Enter') e.preventDefault(); };
  return (
    <section className="o-chat-card" aria-label={`The Mac mini asks: ${card.title}`} onKeyDown={noEnter}>
      <div className="o-chat-card-head">
        <span className="o-chat-label">The Mac mini asks</span>
        <span className="o-chat-sub">{card.left}</span>
      </div>
      <h3 className="o-chat-card-tool">{card.title}</h3>
      <p className="o-chat-card-desc">{card.detail}</p>
      <div className="o-chat-card-field">
        <span className="o-chat-card-key">Check word (the terminal shows the same)</span>
        <span className="o-mono o-chat-card-tool" aria-label={`Check word ${card.check.split('').join(' ')}`}>{card.check}</span>
      </div>
      <p className="o-chat-card-why">{ASK_CHECK_WORDS}</p>
      {done && <p className="o-chat-sub" role="status">{ASK_DONE_WORDS[done]}</p>}
      {!done && !card.canConfirm && <p className="o-chat-sub">{card.why}</p>}
      {!done && card.canConfirm && (
        <div className="o-chat-card-actions">
          <button type="button" className="o-cbtn o-cbtn-deny" disabled={busy !== null} onClick={() => act('refuse')}>{busy === 'refuse' ? 'Refusing…' : 'Refuse'}</button>
          <button type="button" className="o-cbtn o-cbtn-allow" disabled={busy !== null} onClick={() => act('confirm')}>{busy === 'confirm' ? 'Waiting for Face ID…' : 'Confirm with Face ID'}</button>
        </div>
      )}
      {error && <p className="o-chat-card-error" role="alert">Couldn't answer: {error}</p>}
    </section>
  );
}
