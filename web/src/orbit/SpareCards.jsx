import { permissionView, cardGone } from '../lib/orbit/chat.js';
import { homeCard, SETTLE_MS } from '../lib/orbit/home-card.js';
import { askCard } from '../lib/orbit/machine-ask.js';
import { ASK_LOST, CARD_LOST, cardReset, lostLine } from '../lib/orbit/net.js';
import { canClear } from '../lib/orbit/refused.js';
import { PermissionCard } from './Chat.jsx';
import { tried } from './faults.js';
import { HomeCard } from './HomeCard.jsx';
import { Net } from './Net.jsx';
import { useCardsKept } from './useCardsKept.js';
import { useHeld } from './useLeaving.js';

const Fell = ({ children }) => <p className="o-net-line" role="alert">{children}</p>;

// The approval cards of a tab that could not be drawn (Net.jsx, TabNet), by themselves: Chat's from
// the thread's own list, the Overview's from its own one. The same cards, with the same guards.
// The list has a net, and each card in it one of its own: a new request, or the same one corrected,
// is drawn anew, and a card drawn anew holds its buttons for its first second like any other.
export function SpareCards({ chat, home, now, askSeen }) {
  const all = tried('approvalcard', () => (chat === null ? [home?.state?.card, home?.state?.gone] : [...chat.permissions.values()]).map(p => (p !== null && typeof p === 'object' ? cardReset(p) : String(p))).join(' '), '');
  return <Net kind="approvalcard" reset={all} fallback={<Fell>{CARD_LOST}</Fell>}>{chat === null ? home !== null && <HomeCards home={home} now={now} /> : <ChatCards chat={chat} now={now} askSeen={askSeen} />}</Net>;
}

const CardNetOf = ({ p, gone = false, children }) => <Net kind="approvalcard" reset={`${gone} ${cardReset(p)}`} fallback={<Fell>{lostLine(p)}</Fell>}>{children}</Net>;

function HomeCards({ home, now }) {
  const card = homeCard(home.state, now);
  return card !== null && <CardNetOf key={card.key} p={card.p} gone={card.gone}><HomeCard card={card} own={null} home={home} now={now} /></CardNetOf>;
}

// `askSeen`: when this page got the status with the Face ID request in it (noteAsk), as in the thread.
function ChatCards({ chat, now, askSeen }) {
  const context = { approver: chat.device?.approver === true, approvals: chat.status?.approvals ?? null };
  const cards = [...chat.permissions.values()].map(p => permissionView(p, now, context)).filter(p => p && !cardGone(p, now));
  const ask = chat.status?.machineAsk ?? null;
  const asked = tried('ask', () => askCard(ask, { elapsed: askSeen ? now - askSeen.at : 0, approver: context.approver }) !== null, true);
  const moved = useHeld(`${cards.map(p => `${p.requestId}:${p.view}:${canClear(p)}`).join(' ')} ${asked}`, SETTLE_MS);
  const list = useCardsKept(`${cards.map(p => `${p.requestId}:${p.view}:${canClear(p)}`).join(' ')} ${asked}`);
  if (cards.length === 0 && !asked) return null;
  return (
    <div ref={list} className="o-chat o-chat-cards" role="region" aria-label="Requests waiting for you">
      {asked && <p className="o-chat-card o-chat-card-hidden" role="alert">{ASK_LOST}</p>}
      {cards.map(p => <CardNetOf key={p.requestId} p={p}><PermissionCard p={p} chat={chat} now={now} hold={moved} /></CardNetOf>)}
    </div>
  );
}
