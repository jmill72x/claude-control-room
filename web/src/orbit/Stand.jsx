// "On the desk" (NEXT §200): the Overview's counts in large type over the whole screen, which stays
// awake: all day on an iPad on a stand, a quick look on a phone. What it says is lib/orbit/stand.js's,
// from what the page has read already; it asks the server for nothing of its own. No item's title is
// on it: a tap opens the page at what was tapped. An open approval card is the one Needs you shows
// (HomeCard.jsx), with the same holds and checks, and a tap on it never leaves the screen, nor does
// one on the line that a tap is coming (Coming.jsx, which reads its own; not at night) or on
// "Keep this screen on".
import { useEffect, useRef, useState } from 'react';
import { standView, standStart, standOver, standPlace, awakeLine, AWAKE_BUTTON, AWAKE_REFUSED, STAND_KEY } from '../lib/orbit/stand.js';
import { SETTLE_MS } from '../lib/orbit/home-card.js';
import { useWakeLock } from './useWakeLock.js';
import { useHeld } from './useLeaving.js';
import { HomeCard } from './HomeCard.jsx';
import { RefusedCards } from './RefusedCards.jsx';
import { Coming } from './Coming.jsx';
import { Avatar } from './Avatar.jsx';
import { SessionRing } from './Filled.jsx';
import { proven } from './proven.js';
import './stand.css';

const kept = () => { try { return window.sessionStorage.getItem(STAND_KEY); } catch { return null; } };
const keep = at => { try { if (at === null) window.sessionStorage.removeItem(STAND_KEY); else window.sessionStorage.setItem(STAND_KEY, String(at)); } catch { /* this visit only */ } };

// The button in the header, on every device.
export const StandButton = () => (
  <a className="o-stand-open" id="o-stand-open" href="#stand">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M12 16v4" /><path d="M8 20h8" /></svg>
    On the desk
  </a>
);

// `onLeave(place)` closes the screen, at one of stand.js's places.
export function Stand({ needs, chip, roster, payload, answer, fresh, home, now, onLeave }) {
  const [startedAt] = useState(() => standStart(kept(), Date.now()));
  useEffect(() => { keep(startedAt); return () => keep(null); }, [startedAt]);
  const { state: awake, can: canAsk, ask: askAwake } = useWakeLock();
  const [refusedOn, setRefusedOn] = useState(false);
  // The tap itself asks: Safari takes no request without one after a reload.
  const stayOn = e => {
    e.stopPropagation();
    askAwake().then(on => setRefusedOn(!on), () => setRefusedOn(true));
  };
  const card = needs?.card ?? null;
  const refused = home?.state?.refused ?? [];
  const v = standView({ needs, chip, roster, payload, answer, fresh, card, refused, older: home?.state?.refusedOlder ?? null, now });
  // The second tap of two, on the button that opened this or on a card that has just gone, does not
  // close the screen.
  const held = useHeld(`${card ? `${card.key} ${card.gone} ${card.p.view}` : ''} ${v.dim}`, SETTLE_MS);
  const leave = useRef(onLeave);
  leave.current = onLeave;
  const over = standOver(startedAt, now, card);
  useEffect(() => { if (over) leave.current('page'); }, [over]);
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') leave.current('page'); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const heading = useRef(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);

  const tap = e => {
    if (held || e.target.closest('.o-stand-ask')) return;
    proven('stand');
    onLeave(standPlace(e.target.closest('[data-to]')?.dataset.to));
  };
  const asks = !v.dim && (card !== null || refused.length > 0);
  const awakeWords = awakeLine(awake, startedAt);
  return (
    // The buttons inside carry each tap; the bare screen around them is a larger place for a finger.
    <main className={`o-chat o-stand${v.dim ? ' o-stand-dim' : ''}${asks ? ' o-stand-asks' : ''}`} data-noswipe="" onClick={tap}>
      <div className="o-stand-in">
        <h2 className="o-stand-name" ref={heading} tabIndex={-1}>On the desk</h2>
        <p className="o-stand-clock"><b>{v.clock}</b><span>{v.date}</span></p>
        <button type="button" className={`o-stand-count${v.count.n > 0 ? ' o-stand-some' : ''}${v.count.n === null ? ' o-stand-unsure' : ''}`} data-to="needs">
          <span role="status">{v.count.words}</span>
          {!v.dim && v.count.note && <small>{v.count.note}</small>}
        </button>
        {v.old && <p className="o-stand-old" role="status">{v.old}</p>}
        {v.ended && <p className="o-stand-ended" role="status">{v.ended}</p>}
        {asks && (
          <div className="o-stand-ask">
            {card && <HomeCard key={card.key} card={card} own={needs.beside.own} home={home} now={now} rest={() => heading.current} />}
            {refused.length > 0 && <RefusedCards list={refused} now={now} onDone={home.readAgain} />}
          </div>
        )}
        {!v.dim && (
          <div className="o-stand-rest">
            <Coming payload={payload} now={now} className="o-stand-ask" />
            {v.now && (
              <button type="button" className={`o-stand-part o-stand-${v.now.tone}`} data-to="now">
                <span className="o-stand-tag">Now</span>
                <span className="o-stand-words">{v.now.words}</span>
                {v.now.agents.length > 0 && (
                  <span className="o-stand-agents">
                    {v.now.agents.map(a => (
                      <span key={a.name} className={`o-stand-agent${a.held ? ' o-stand-held' : ''}`}>
                        <Avatar agent={a} size="100%" tone="day" /><b dir="auto">{a.name}</b><small>{a.what}</small>
                      </span>
                    ))}
                    {v.now.more > 0 && <span className="o-stand-agent"><small>and {v.now.more} more</small></span>}
                  </span>
                )}
              </button>
            )}
            {v.next && (
              <button type="button" className="o-stand-part" data-to="next">
                <span className="o-stand-tag">Next</span>
                <span className="o-stand-words"><b>{v.next.at}</b> <span dir="auto">{v.next.name}</span></span>
              </button>
            )}
            {(v.ring || v.session) && (
              <button type="button" className="o-stand-part" data-to="session">
                <span className="o-stand-tag">Session</span>
                {/* The percent can't be read, but its end is known: that alone. */}
                {v.ring && !(v.ring.state === 'unread' && v.session) ? <SessionRing ring={v.ring} /> : <span className="o-stand-small">{v.session}</span>}
              </button>
            )}
          </div>
        )}
      </div>
      <div className="o-stand-foot">
        <button type="button" className="o-stand-back" data-to="page">Back to the page</button>
        {awake === 'none' && canAsk && <button type="button" className="o-stand-back o-stand-awake" onClick={stayOn}>{AWAKE_BUTTON}</button>}
        <span role="status">{awake === 'none' && canAsk ? (refusedOn ? AWAKE_REFUSED : null) : awakeWords}</span>
      </div>
    </main>
  );
}
