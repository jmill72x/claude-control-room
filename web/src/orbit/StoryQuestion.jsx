import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { story } from './storyDesk.js';
import { holdReload } from './buildWatch.js';
import { useVisible } from './useUnseen.js';
import { FIRST_TIME, LONG_NOTE, NOT_KEPT, STORY_KEY, STORY_POLL_MS, TIME_FROM, TIME_TO, goesTo, storyView, timeProblem } from '../lib/orbit/story-question.js';
import './story.css';

// Question of the day (src/lib/orbit/story-question.js has the rules; board 4ecc6e0d), in Needs
// you between the tiles and the list. Not drawn while the question stands in the Chat (story-place.js,
// StoryRow.jsx). With words in the box only Send and Discard stand under it:
// Swap and Not today come back once it is empty, so no tap beside Send can cost him a story.
// While a card of the list is open (`still`) nothing here grows or goes because of a read, or the
// open card would move under his finger; what he taps here himself changes it at once.

function Box({ box, desk, now, held, again, pause }) {
  const id = useId();
  const [asked, setAsked] = useState(false);
  const q = { id: box.id, shown: box.shown, question: box.question };
  const off = held || box.sending;
  useEffect(() => { if (box.blank) setAsked(false); }, [box.blank]);
  return (
    <div className="o-answer o-story-box">
      <p className="o-mono o-wcard-h">{box.today ? 'Today\'s question' : 'Not sent yet'}</p>
      <label htmlFor={id} className={box.today ? 'o-story-q' : 'o-story-q o-story-q-old'}><bdi>{box.question}</bdi></label>
      {again && <p className="o-answer-note">{again}</p>}
      <textarea id={id} className="o-answer-text o-story-text" rows={box.today ? 5 : 3} dir="auto" autoCapitalize="sentences" placeholder="Type, or dictate with the keyboard's mic"
        value={box.text} readOnly={box.sending} onChange={e => desk.write(q, e.target.value)} />
      {box.note && <p className="o-answer-note o-answer-note-bad" role="alert">{box.note}</p>}
      {box.more && <p className="o-answer-note" role="status">{box.more}</p>}
      {asked && !box.sending ? (
        <div className="o-answer-buttons" role="group" aria-label="Discard your words">
          <button type="button" className="o-btn o-answer-plain" disabled={off} onClick={() => { setAsked(false); }}>Keep them</button>
          <button type="button" className="o-btn o-answer-plain" disabled={off} onClick={() => { setAsked(false); desk.discard(box.id); }}>Discard {box.words === 1 ? 'this word' : `these ${box.words} words`}</button>
        </div>
      ) : (
        <div className="o-answer-buttons" role="group" aria-label="Answer this question">
          <button type="button" className="o-btn o-btn-accent" disabled={!box.canSend || off} onClick={() => desk.send(box.id)}>{box.label}</button>
          {box.any && <button type="button" className="o-btn o-answer-plain" disabled={off} onClick={() => { setAsked(true); }}>Discard…</button>}
          {!box.any && box.today && <button type="button" className="o-btn o-answer-plain" disabled={off} onClick={() => desk.tap({ swap: true })}>Swap</button>}
          {!box.any && box.today && <button type="button" className="o-btn o-answer-plain" disabled={off} onClick={() => desk.tap({ skip: true })}>Not today</button>}
        </div>
      )}
      {!box.any && pause && <p className="o-answer-note">{pause}</p>}
      <p className="o-answer-note">{box.left ?? LONG_NOTE}</p>
    </div>
  );
}

function Time({ time, desk, held }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(time.value ?? FIRST_TIME);
  const picking = open || time.first;
  if (!picking) {
    return (
      <div className="o-story-time">
        <span className="o-answer-note">{time.line}</span>
        <button type="button" className="o-btn o-answer-plain" disabled={held} onClick={() => { setValue(time.value ?? FIRST_TIME); setOpen(true); }}>Change</button>
      </div>
    );
  }
  const problem = timeProblem(value);
  return (
    <div className="o-story-pick" role="group" aria-label="When the question comes">
      <label htmlFor={id} className="o-story-when">{time.first ? 'When should the next ones come? Monday to Friday, at' : 'Monday to Friday, at'}</label>
      <div className="o-answer-buttons">
        <input id={id} type="time" className="o-story-clock" min={TIME_FROM} max={TIME_TO} value={value} disabled={held} onChange={e => setValue(e.target.value)} />
        <button type="button" className="o-btn o-answer-plain" disabled={held || problem !== null} onClick={async () => { if (await desk.tap({ time: value })) setOpen(false); }}>Save the time</button>
        {!time.first && <button type="button" className="o-btn o-answer-plain" disabled={held} onClick={() => setOpen(false)}>Close</button>}
        {!time.first && <button type="button" className="o-btn o-answer-plain" disabled={held} onClick={async () => { if (await desk.tap({ on: false })) setOpen(false); }}>Turn it off</button>}
      </div>
      <p className="o-answer-note">{problem ?? goesTo(time.to)}</p>
    </div>
  );
}

const LINE_TAPS = { on: ['Turn it on', { on: true }], back: ['Bring it back', { skip: false }] };

export function StoryQuestion({ now, still = false, desk = story }) {
  const state = useSyncExternalStore(desk.subscribe, desk.get, desk.get);
  const visible = useVisible();
  const top = useRef(null);
  useEffect(() => {
    if (!visible) return undefined;
    // The words first: out of sight this page heard nothing of what another one wrote.
    const look = () => { desk.sync(); desk.load(); };
    look();
    const other = e => { if (e.key === STORY_KEY || e.key === null) desk.sync(); };
    const timer = setInterval(look, STORY_POLL_MS);
    window.addEventListener('focus', look);
    window.addEventListener('online', look);
    window.addEventListener('storage', other);
    return () => { clearInterval(timer); window.removeEventListener('focus', look); window.removeEventListener('online', look); window.removeEventListener('storage', other); };
  }, [desk, visible]);
  useEffect(() => { holdReload('story', state.busy !== null); return () => holdReload('story', false); }, [state.busy]);

  // What the server said, held as it was drawn while a card of the list is open.
  const drawn = useRef({ said: null, mine: -1 });
  if (!still || drawn.current.mine !== state.mine || state.can !== true) drawn.current = { said: state.said, mine: state.mine };
  const view = storyView({ ...state, said: drawn.current.said }, now);

  // A tap on the notification (#question): the card comes in sight once it is there.
  const [wanted, setWanted] = useState(() => window.location.hash === '#question');
  useEffect(() => {
    const on = () => { if (window.location.hash === '#question') setWanted(true); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const there = view !== null;
  const known = state.can !== null;
  useEffect(() => {
    if (!wanted || !known) return;
    setWanted(false);
    if (window.location.hash === '#question') window.history.replaceState(null, '', '#overview');
    if (there) { top.current?.scrollIntoView({ block: 'start' }); top.current?.focus({ preventScroll: true }); }
  }, [wanted, there, known]);

  if (view === null) return null;
  const act = view.line?.act ? LINE_TAPS[view.line.act] : null;
  return (
    <section className={`o-story${view.boxes.length === 0 ? ' o-story-quiet' : ''}`} aria-label="Question of the day" ref={top} tabIndex={-1}>
      {view.line && (
        <div className="o-story-time">
          <p className="o-answer-note o-story-line" role="status">{view.line.line}</p>
          {act && <button type="button" className="o-btn o-answer-plain" disabled={view.held} onClick={() => desk.tap(act[1])}>{act[0]}</button>}
        </div>
      )}
      {view.boxes.map(b => <Box key={b.id} box={b} desk={desk} now={now} held={view.held} again={b.today ? view.again : null} pause={view.pause} />)}
      {view.unkept && <p className="o-answer-note o-answer-note-bad" role="alert">{NOT_KEPT}</p>}
      {view.note && <p className="o-answer-note o-answer-note-bad" role="alert">{view.note}</p>}
      {view.time?.show && <Time time={view.time} desk={desk} held={view.held} />}
    </section>
  );
}
