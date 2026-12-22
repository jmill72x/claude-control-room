import { useEffect, useState } from 'react';
import { PermissionCard } from './Chat.jsx';
import { approvalTitle } from '../lib/orbit/waiting.js';
import { GONE_LINE, SETTLE_MS } from '../lib/orbit/home-card.js';

// The open approval card, in its one place in Needs you: between the tiles and the list
// (src/lib/orbit/home-card.js). The card itself is the Chat tab's PermissionCard, so both
// places show and check the same things. `own` is the dashboard's wait for the same
// prompt: its words say who asks. Keyed by the request and when it came up, so a card
// that has just taken its place takes no tap for a second (SETTLE_MS): the page may have
// moved under a finger.
export function HomeCard({ card, own, home, now }) {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSettled(true), SETTLE_MS);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="o-chat o-wait-ok" role="region" aria-label="An approval card">
      {card.live && (
        <div className="o-wait-ok-head">
          <span className="o-wait-ok-title">Waiting on your OK</span>
          {own && <span className="o-chat-sub">{approvalTitle(own)}</span>}
          {card.more && <span className="o-chat-sub">{card.more}</span>}
        </div>
      )}
      {card.note && <p className="o-wait-ok-note" role="status">{card.note}</p>}
      {card.gone
        ? (
          <section className="o-chat-card o-chat-card-expired" aria-label="A closed approval card">
            <div className="o-chat-card-expired-note">
              <span role="status">{GONE_LINE}</span>
              <button type="button" className="o-cbtn o-cbtn-small" onClick={() => home.dismissPermission(card.id)}>Dismiss</button>
            </div>
          </section>
        )
        : <PermissionCard p={card.p} chat={home} now={now} hold={!settled} />}
    </div>
  );
}
