import { useEffect, useMemo, useRef, useState } from 'react';
import Markdown from './Markdown.jsx';
import { Net, Written } from './Net.jsx';
import { TodayThree } from './TodayThree.jsx';
import { useToday } from './useToday.js';
import { FOLD_ON, foldBrief, briefView, landBy } from '../lib/orbit/brief-fold.js';
import { dateOf } from '../lib/orbit/morning.js';
import { asksIn } from '../lib/orbit/paper-names.js';

// The morning brief or the weekly digest in Chat (NEXT §182): what is stopped or broken, the
// things for today, and the whole text behind a button (lib/orbit/brief-fold.js has the rules). A
// text the fold can't follow shows whole. The whole comes under everything else, so the tap moves
// nothing above it, and the thread stays where he is. A message a search leads to (`found`)
// opens whole, for the words he looked for may be behind the fold. `onGrow` keeps the end of the
// thread in sight when the things for today come in under the last message. When the thread opens
// on this message and it is taller than the screen, it opens at its top (useLanding), for the
// first line is the one that matters; never once he has touched the page.
const TOUCHES = ['pointerdown', 'wheel', 'touchstart', 'keydown'];
function useLanding(card, { last, found, size }) {
  const held = useRef(false);
  if (found) held.current = true;
  useEffect(() => {
    const touch = () => { held.current = true; };
    for (const t of TOUCHES) window.addEventListener(t, touch, { passive: true, capture: true });
    return () => { for (const t of TOUCHES) window.removeEventListener(t, touch, { capture: true }); };
  }, []);
  // After the thread's own move to its end, which comes with the same draw; and again when the bar
  // over the thread grows, for its words come in later than the card.
  useEffect(() => {
    let id = 0, landed = false;
    const land = () => {
      if (card.current === null) return;
      const page = document.scrollingElement ?? document.documentElement;
      const by = landBy({
        last, held: held.current, end: landed ? 0 : page.scrollHeight - page.scrollTop - window.innerHeight,
        top: card.current.getBoundingClientRect().top, bar: document.querySelector('.o-chat-banner')?.getBoundingClientRect().bottom ?? 0
      });
      if (by === 0) return;
      landed = true;
      window.scrollBy({ top: -by, behavior: 'auto' });
    };
    const soon = () => { cancelAnimationFrame(id); id = requestAnimationFrame(land); };
    soon();
    const bar = document.querySelector('.o-chat-banner');
    const watch = bar === null || typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(soon);
    watch?.observe(bar);
    return () => { cancelAnimationFrame(id); watch?.disconnect(); };
  }, [card, last, size]);
}

// Some browsers hold on to what stands under the button when the whole text comes in over it, and
// so throw the page down past the text. Off for the two draws the change takes.
function stayPut() {
  const page = document.documentElement;
  page.style.overflowAnchor = 'none';
  requestAnimationFrame(() => requestAnimationFrame(() => { page.style.overflowAnchor = ''; }));
}

// One that can't be drawn shows its whole text as it was written (Net.jsx).
export const BriefBubble = props => <Net kind="brief" reset={props.m.text} fallback={<Written text={props.m.text} className="o-chat-text" />}><Bubble {...props} /></Net>;
function Bubble({ m, list, found, onGrow }) {
  const today = useToday();
  const kind = m.meta.routine;
  const fold = useMemo(() => (FOLD_ON ? foldBrief(kind, m.text, dateOf(m.at)) : null), [kind, m.text, m.at]);
  const view = briefView(m, list, today?.now ?? Date.now());
  const [open, setOpen] = useState(false);
  useEffect(() => { if (found) setOpen(true); }, [found]);
  const three = view.now ? today?.view ?? null : null;
  const size = three && `${three.busy} ${three.rows.length} ${three.go} ${three.note}`;
  useEffect(() => { if (size !== null) onGrow(); }, [size, onGrow]);
  const card = useRef(null);
  useLanding(card, { last: fold !== null && list[list.length - 1] === m, found, size });
  const names = asksIn(m.text) ? 'items' : true; // the whole text's, for the fold may leave out what asks
  const whole = <Markdown text={m.text} className="o-chat-text o-md" names={names} />;
  if (fold === null) return <>{whole}{view.now && <TodayThree chat />}</>;
  return (
    <div className="o-brief" ref={card}>
      <h3 className="o-brief-h">{view.title}</h3>
      <p className="o-three-sub">{view.said}</p>
      <Markdown text={fold.short} className="o-chat-text o-md" names={names} />
      {view.now && <TodayThree chat />}
      <button type="button" className="o-cbtn o-brief-more" aria-expanded={open} onClick={() => { stayPut(); setOpen(o => !o); }}>{open ? 'Hide' : 'Read'} the whole {view.called}</button>
      {open && whole}
    </div>
  );
}
