// "New, where you are" (single-pane build 54): one line a day at the top of Chat about one new thing
// to try, with Show me, Not for me, a cross, and the way to stop it on this device. The rules and the
// words are lib/orbit/new-here.js's; what he says of a thing goes where Try it once keeps it
// (useTried.js). It lies over the thread and takes no room, so nothing moves when it comes or goes.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useVisible } from './useUnseen.js';
import { useDraft } from './chatDraft.js';
import { useOutBox } from './outBox.js';
import { useScrolled } from './chatChoices.js';
import { useHeld } from './useLeaving.js';
import { usePlace } from './usePlace.js';
import { NOT_DRAWN } from '../lib/orbit/net.js';
import { Net } from './Net.jsx';
import {
  AGAIN, CLOSE, GONE, HOLD_MS, NEW_HERE_KEY, NEW_HERE_ON, NOTHING, NOT_FOR_ME, OPEN_MS, SAID_MS, SETTLE_MS, SHOW, STOP, UNDO,
  firstToRead, holdsBack, isClear, newWords, noteBack, noteClosed, noteFollowed, noteShown, noteStopped, notStopped, parseKept, pickNew, stillStopped, stoppedWords
} from '../lib/orbit/new-here.js';
import { proven } from './proven.js';
import './new-here.css';

const read = () => { try { return parseKept(window.localStorage.getItem(NEW_HERE_KEY)); } catch { return NOTHING; } };
// Over what is there now, another tab's too. False when this browser did not keep it.
function keep(change) {
  try {
    const text = JSON.stringify(change(read()));
    window.localStorage.setItem(NEW_HERE_KEY, text);
    return window.localStorage.getItem(NEW_HERE_KEY) === text;
  } catch { return false; }
}
const inBox = el => el?.tagName === 'TEXTAREA' || el?.tagName === 'INPUT';

// `desk` is useTried's; `ready`: the thread, its status and the stream are here; `about` holdsBack's
// facts but the message box's; `end()` how far the thread is from its end; `onShow` opens a thing's place;
// `rest()` gives what takes the focus when the line goes with it.
// One that can't be drawn is not there: nothing waits on it.
export const NewHere = props => <Net kind="newthing" fallback={null}><Line {...props} /></Net>;
function Line({ desk, ready, about, end, onShow, rest }) {
  const visible = useVisible();
  const draft = useDraft();
  const box = useOutBox();
  // { row, up, said, undo, failed }: not `up` yet, it is drawn unseen and measured. `failed`: a stop, or its Undo, not kept.
  const [line, setLine] = useState(null);
  const [, look] = useState(0);
  const visit = useRef(null); // { at, since, over }
  const slot = useRef(null), card = useRef(null);

  // Chat opened, or came back into view: it may come now, for a few seconds.
  useEffect(() => {
    if (!visible || !NEW_HERE_ON) return undefined;
    visit.current = { at: performance.now(), since: null, over: false };
    const tick = setInterval(() => look(n => n + 1), 100);
    const last = setTimeout(() => clearInterval(tick), OPEN_MS + 500);
    return () => { clearInterval(tick); clearTimeout(last); visit.current = null; setLine(null); };
  }, [visible]);

  const leave = () => {
    if (visit.current) visit.current.over = true;
    if (card.current?.contains(document.activeElement)) rest()?.focus({ preventScroll: true });
    setLine(null);
  };
  const clear = () => {
    const bar = slot.current?.previousElementSibling;
    if (!bar || !card.current) return false;
    slot.current.style.top = `${(parseFloat(getComputedStyle(bar).top) || 0) + bar.offsetHeight}px`;
    const id = firstToRead(about.messages);
    const first = id === null ? null : slot.current.parentElement.querySelector(`[data-mid="${CSS.escape(id)}"]`)?.getBoundingClientRect() ?? null;
    return isClear({ line: card.current.getBoundingClientRect(), first, box: slot.current.parentElement.querySelector('.o-chat-bottom').getBoundingClientRect().top, end: end(), up: window.scrollY });
  };
  const heldBack = () => holdsBack({ ...about, draft, box, typing: inBox(document.activeElement), dialog: document.querySelector('dialog[open], [role="dialog"]') !== null }) !== null;

  // After every draw: whether it may come, and whether it may stay.
  const judge = useRef(null);
  judge.current = () => {
    const v = visit.current;
    if (v === null || v.over) return;
    if (line?.up) { if (heldBack() || !clear()) leave(); return; }
    const at = performance.now();
    if (at - v.at > OPEN_MS) { leave(); return; }
    if (!ready || !desk.read) { v.since = null; return; }
    v.since ??= at;
    if (at - v.since < SETTLE_MS) return;
    if (heldBack()) { leave(); return; }
    const row = pickNew({ kept: read(), tried: desk.tried, used: desk.used, on: desk.on, app: desk.app, now: Date.now() });
    if (row === null) { leave(); return; }
    if (line?.row.id !== row.id) { setLine({ row, up: false, said: null, undo: null }); return; }
    if (!clear()) return;
    if (keep(k => noteShown(k, row.id, Date.now()))) setLine({ ...line, up: true });
    else leave();
  };
  useLayoutEffect(() => { judge.current(); });
  const up = line?.up === true;
  useEffect(() => {
    if (!up) return undefined;
    const now = () => judge.current();
    window.addEventListener('scroll', now, { passive: true });
    window.addEventListener('resize', now);
    document.addEventListener('focusin', now);
    return () => { window.removeEventListener('scroll', now); window.removeEventListener('resize', now); document.removeEventListener('focusin', now); };
  }, [up]);

  // What he said stands for a while, with Undo, and then goes by itself.
  const said = line?.said ?? null;
  const busy = desk.busy !== null;
  const note = desk.note !== null && desk.note.id === line?.row.id ? desk.note.words : null;
  const going = useRef(null);
  going.current = leave;
  useEffect(() => {
    if (said === null || busy) return undefined;
    const t = setTimeout(() => going.current(), SAID_MS);
    return () => clearTimeout(t);
  }, [said, busy, note, line?.failed]);

  // As on Answer here's buttons: a finger on its way to something else presses nothing.
  const fresh = useHeld(JSON.stringify([line?.row.id ?? null, up, said, note, line?.failed ?? null]), HOLD_MS);
  const place = usePlace(HOLD_MS);
  const scroll = useScrolled(HOLD_MS);
  if (line === null) return null;
  const { row } = line;
  const off = !up || fresh || place.held || scroll.on || busy;
  const tap = act => () => { if (off || scroll.now() || !place.free()) return; act(); };
  const tell = (words, undo) => { card.current?.focus({ preventScroll: true }); setLine({ ...line, said: words, undo, failed: null }); };
  const show = () => { proven('newhere'); keep(noteFollowed); leave(); onShow(row.to); };
  // Its answer may come after a card has sent the line away: then nothing more is said here.
  const stays = () => visit.current?.over === false;
  const notForMe = async () => {
    if (!await desk.tap(row.id, 'hide')) return;
    keep(noteClosed);
    if (stays()) tell(GONE, 'hide');
  };
  const stop = () => { if (keep(k => noteStopped(k, true))) tell(stoppedWords(desk.on), 'stop'); else setLine({ ...line, failed: notStopped(desk.on) }); };
  const back = async () => {
    if (line.undo === 'hide' && !await desk.tap(row.id, 'undo')) return;
    if (!keep(noteBack) && line.undo === 'stop') { setLine({ ...line, failed: stillStopped(desk.on) }); return; }
    if (stays()) tell(null, null);
  };
  const words = newWords(row, desk.on);
  const button = (label, act, name = 'o-cbtn o-newhere-btn') => <button type="button" className={name} aria-disabled={off || undefined} onClick={tap(act)}>{label}</button>;
  return (
    <div ref={slot} className="o-newhere">
      <section ref={card} className={`o-newhere-card${up ? '' : ' o-newhere-unseen'}`} aria-label="Something new to try" tabIndex={-1}>
        {said === null
          ? (
            <>
              <div className="o-newhere-top">
                {line.failed ? <p className="o-newhere-words o-newhere-failed" role="alert">{line.failed}</p> : <p className="o-newhere-words"><b>{words.title}</b> {words.say}</p>}
                <button type="button" className="o-chat-iconbtn o-newhere-close" aria-label={CLOSE} aria-disabled={off || undefined} onClick={tap(() => { keep(noteClosed); leave(); })}>×</button>
              </div>
              <div ref={place.row} className="o-newhere-row">
                {button(SHOW, show)}
                {button(NOT_FOR_ME, notForMe)}
                {button(STOP, stop, 'o-newhere-stop')}
              </div>
            </>
          )
          : <div ref={place.row} className="o-newhere-row o-newhere-said"><span role="status">{said}</span>{button(UNDO, back)}</div>}
        {said !== null && line.failed && <p className="o-newhere-note" role="alert">{line.failed}</p>}
        {note !== null && <p className="o-newhere-note" role="alert">{note}</p>}
      </section>
    </div>
  );
}

// In Chat's settings, only on a device where he stopped it: the way back.
export const NewHereRow = () => <Net kind="newthing" fallback={<p className="o-net-line">{NOT_DRAWN}</p>}><Stopped /></Net>;
function Stopped() {
  const [stopped, setStopped] = useState(() => NEW_HERE_ON && read().stopped);
  const [failed, setFailed] = useState(false);
  if (!stopped) return null;
  return (
    <div className="o-newhere-setting">
      <h3 className="o-chat-label">New things in Chat</h3>
      <p className="o-chat-sub">Stopped on this device. They come up on the Overview too, three at a time.</p>
      <div><button type="button" className="o-cbtn" onClick={() => { if (keep(k => noteStopped(k, false))) setStopped(false); else setFailed(true); }}>{AGAIN}</button></div>
      {failed && <p className="o-newhere-note" role="alert">{stillStopped(null)}</p>}
    </div>
  );
}
