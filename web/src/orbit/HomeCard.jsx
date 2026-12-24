import { useEffect, useState } from 'react';
import { PermissionCard } from './Chat.jsx';
import { useLeaving } from './useLeaving.js';
import { approvalTitle } from '../lib/orbit/waiting.js';
import { MOVED_SHOWN_MS } from '../lib/orbit/chat.js';
import { GONE_LINE, SETTLE_MS } from '../lib/orbit/home-card.js';

// Where the focus goes when the card has gone: the panel's own name (Waiting.jsx).
const panelName = () => document.getElementById('o-wait');

// The open approval card, in its one place in Needs you: between the tiles and the list
// (src/lib/orbit/home-card.js). The card itself is the Chat tab's PermissionCard, so both
// places show and check the same things. `own` is the dashboard's wait for the same
// prompt: its words say who asks. Keyed by the request and when it came up, so a card
// that has just taken its place takes no tap for a second (SETTLE_MS): the page may have
// moved under a finger. One the server no longer lists says so and goes by itself, as an
// answered one does (NEXT §195).
// `rest` gives what takes the focus when the card has gone, where that is not Needs you (Stand.jsx).
export function HomeCard({ card, own, home, now, rest = panelName }) {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSettled(true), SETTLE_MS);
    return () => clearTimeout(t);
  }, []);
  const over = useLeaving({ ms: card.gone ? MOVED_SHOWN_MS : null, leave: () => home.dismissPermission(card.id), line: card.gone, rest });
  return (
    <div ref={over.card} {...over.mark} className="o-chat o-wait-ok" role="region" aria-label="An approval card">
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
              <span ref={over.said} tabIndex={-1} role="status">{GONE_LINE}</span>
            </div>
          </section>
        )
        : <PermissionCard p={card.p} chat={home} now={now} hold={!settled} rest={rest} />}
    </div>
  );
}
