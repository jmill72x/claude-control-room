// Stepping out (single-pane build 23, NEXT §175): the button at the top of the Overview, and its
// sheet: what waits on him, when he is back, and then the Chat tab with the first words of a message in
// its box. He changes them and taps Send; nothing here sends. The rules and the words are
// lib/orbit/stepping-out.js, the box's side lib/orbit/out-box.js.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { bedLine } from './BeforeBed.jsx';
import { useMine } from './useBeforeBed.js';
import { holdReload } from './buildWatch.js';
import { wantBox } from './chatBox.js';
import { useDraft } from './chatDraft.js';
import { outBox, useOutBox } from './outBox.js';
import { useNeeds } from './needsCount.js';
import {
  bedTold, boxValue, dayTime, keepRows, lastDayAt, NOT_PAIRED, outText, outTimes, outView, pickedAt, pickProblem, timeLabel, timeOf
} from '../lib/orbit/stepping-out.js';
import './stepping-out.css';

export function SteppingOut(page) {
  const [open, setOpen] = useState(false);
  const button = useRef(null);
  const close = () => { setOpen(false); button.current?.focus({ preventScroll: true }); };
  return (
    <div className="o-leave-row">
      <button ref={button} id="o-out" type="button" className="o-btn" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M13 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h7M10 12h10m-4-4 4 4-4 4" /></svg>
        Stepping out
      </button>
      {open && <Sheet page={page} onClose={close} />}
    </div>
  );
}

// A tap this soon after the one before it is the second of a double tap: what stands under his
// finger by then is another button.
const DOUBLE_MS = 600;

function Sheet({ page, onClose }) {
  const { now, since, bed, bedState, onGo, ...reads } = page;
  const dialog = useRef(null);
  const [opened] = useState(() => Date.now());
  const { mine } = useMine(true);
  const line = bed === null ? null : bedLine({ ...reads, now, since, bed, state: bedState });
  const [told] = useState(() => (bed === null ? null : bedTold(line, bed.night, now)));
  // Once Before bed names none of it any more, what waits is listed here for as long as this is open.
  const over = useRef(false);
  const view = outView({ ...reads, now, since, opened, mine, bed, told: over.current ? { ...told, over: true } : told, line, needs: useNeeds() });
  if (view.told?.to === null) over.current = true;
  // The rows keep their places while the sheet is open (keepRows); the same view twice changes nothing.
  const kept = useRef([]);
  kept.current = keepRows(kept.current, view);

  // Counted from when the sheet opened, or the page last came back to it.
  const from = Math.max(opened, since);
  const times = outTimes(from);
  const [picking, setPicking] = useState(null); // the date and time box's text, null while shut
  const [until, setUntil] = useState(null);     // the time he chose while the box was in use
  useDraft(); // the box may be filled or emptied by a photo still being made ready
  useOutBox();

  useEffect(() => { holdReload('stepping-out', true); return () => holdReload('stepping-out', false); }, []);
  useLayoutEffect(() => { if (!dialog.current.open) dialog.current.showModal(); }, []);
  const tapped = useRef(performance.now());
  const once = act => () => {
    if (performance.now() - tapped.current < DOUBLE_MS) return;
    tapped.current = performance.now();
    act();
  };

  // The page behind takes no focus until the dialog itself is shut.
  const shut = () => { dialog.current.close(); onClose(); };
  const go = act => { shut(); act(); };
  const toBed = () => {
    const line = document.querySelector('section[aria-label="Before bed"] button.o-since-line');
    if (line?.getAttribute('aria-expanded') === 'false') line.click();
    line?.scrollIntoView({ block: 'center' });
    line?.focus({ preventScroll: true });
  };
  const toChat = () => { wantBox(); window.location.hash = '#chat'; };
  const choose = at => { if (outBox.put(outText(at))) go(toChat); else setUntil(at); };

  const paired = mine.pair !== 'no';
  const picked = picking === null ? null : pickedAt(picking);
  const problem = picking === null ? null : pickProblem(picked, now);

  return (
    <dialog ref={dialog} className="o-chat o-leave" aria-modal="true" aria-labelledby="o-leave-h" onCancel={e => { e.preventDefault(); shut(); }} onClose={onClose}
      onClick={e => { if (e.target === e.currentTarget) once(shut)(); }}>
      <div className="o-leave-in">
        <div className="o-leave-head">
          <h2 id="o-leave-h" className="o-chat-h2">Stepping out</h2>
          <button type="button" className="o-cbtn o-leave-close" onClick={once(shut)}>Close</button>
        </div>
        <p className="o-leave-line" role="status">{view.line}</p>
        <div className="o-leave-list">
          <ul>
            {view.told && <li><Row r={view.told} onTap={once(() => go(toBed))} /></li>}
            {kept.current.map((r, i) => <li key={i}><Row r={r} onTap={once(() => go(() => onGo(r.to)))} /></li>)}
          </ul>
          {view.status && <p className="o-leave-status">{view.status}</p>}
        </div>
        <div className="o-leave-foot">
          {!paired ? <><p className="o-leave-note">{NOT_PAIRED}</p><button type="button" className="o-cbtn" onClick={once(() => go(toChat))}>Go to Chat</button></>
            : until !== null ? <Used until={until} onOpen={once(() => go(toChat))} onAside={once(() => { if (outBox.setAside(outText(until))) go(toChat); })} onBack={once(() => setUntil(null))} />
            : (
              <>
                <p className="o-leave-ask" id="o-leave-ask">Back when? Your message to {page.roster?.agents?.[0]?.name ?? 'the lead'} opens in Chat, and you send it.</p>
                <div className="o-leave-times" role="group" aria-labelledby="o-leave-ask">
                  {times.map(t => {
                    const at = timeOf(t, now);
                    return <button key={t.key} type="button" className="o-cbtn o-leave-time" disabled={at <= now} onClick={once(() => choose(at))}><b>{timeLabel(t, now)}</b><span>{dayTime(at)}</span></button>;
                  })}
                  <button type="button" className="o-cbtn o-leave-time" aria-expanded={picking !== null} onClick={once(() => setPicking(p => (p === null ? boxValue(timeOf(times[0], now)) : null)))}><b>Another time</b><span>{picking === null ? 'Pick a day and a time' : 'Not now'}</span></button>
                </div>
                {picking !== null && (
                  <div className="o-leave-pick">
                    <input type="datetime-local" className="o-input" aria-label="Back on this day, at this time" value={picking} min={boxValue(now)} max={boxValue(lastDayAt(now))} onChange={e => setPicking(e.target.value)} />
                    <button type="button" className="o-cbtn o-cbtn-primary" disabled={problem !== null} onClick={once(() => choose(picked))}>{problem ?? dayTime(picked)}</button>
                  </div>
                )}
              </>
            )}
        </div>
      </div>
    </dialog>
  );
}

function Row({ r, onTap }) {
  const words = <><bdi className="o-leave-what">{r.text}</bdi>{r.sub && <bdi className="o-leave-sub">{r.sub}</bdi>}</>;
  return r.to === null ? <div className="o-leave-item o-leave-gone">{words}</div> : <button type="button" className="o-leave-item" onClick={onTap}>{words}</button>;
}

// The box holds a message of his: nothing was changed, and he says what goes first.
function Used({ until, onOpen, onAside, onBack }) {
  const { aside, adding, noting } = outBox.get();
  return (
    <>
      <p className="o-leave-ask" role="status">A message you haven't sent is in the box, so nothing was put there.</p>
      <button type="button" className="o-cbtn o-cbtn-primary" onClick={onOpen}>Open that message</button>
      <button type="button" className="o-cbtn" disabled={!outBox.canSetAside()} onClick={onAside}>Set it aside, and write that I'm out</button>
      <p className="o-leave-note">{adding > 0 ? 'A file is still being added to it, so it can\'t be set aside yet.' : noting ? 'It has a voice note with it, so it can\'t be set aside.' : aside !== null ? 'Another message is set aside already. Open this one and send or clear it, then come back here.' : `It is kept whole over the box, and one tap there puts it back. Out until ${dayTime(until)}.`}</p>
      <button type="button" className="o-cbtn o-leave-back" onClick={onBack}>Back to the times</button>
    </>
  );
}
