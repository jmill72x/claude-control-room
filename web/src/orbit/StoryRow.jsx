// The question of the day at the end of the Chat ("single pane" build 60): the row in the thread, the
// strip over the message box while he answers, and its lines in Chat's settings. The rules and the words
// are lib/orbit/story-row.js's; storyBox.js has the box. The question is another program's text and is
// drawn as text alone, here and in the strip: no Markdown, no links, no names made of ids.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { story } from './storyDesk.js';
import { openAnswer, putBack, useStory } from './storyBox.js';
import { holdReload } from './buildWatch.js';
import { useDraft } from './chatDraft.js';
import { useOutBox } from './outBox.js';
import { useVisible } from './useUnseen.js';
import { useScrolled } from './chatChoices.js';
import { useHeld } from './useLeaving.js';
import { usePlace } from './usePlace.js';
import { tried } from './faults.js';
import { Net } from './Net.jsx';
import { NOT_KEPT, STORY_KEY, STORY_POLL_MS } from '../lib/orbit/story-question.js';
import { NOT_DRAWN, OK_LOST, ROW_KEPT, ROW_LOST, STRIP_LOST, lostRow, written } from '../lib/orbit/net.js';
import { STORY_IN_CHAT } from '../lib/orbit/story-place.js';
import { ANOTHER, ANSWER, COME_MS, GO_ON, KEEP, LINE_ACTS, NOT_TODAY, OK_ASK, OK_JARVIS, OK_STORY, PUT_BACK, ROW_HOLD_MS, discardWords, isAnswer, okVoice, okWritten, rowWaits, storyRow, storySetting, stripWords } from '../lib/orbit/story-row.js';
import './story-row.css';

// The row as Thread needs it: `view` is storyRow's, undefined until this visit has heard of the question.
// Thread says whose turn it is (chat-turn.js) and hands that back to useRowUp.
export function useStoryRow({ messages, now }) {
  const state = useStory();
  const draft = useDraft();
  const box = useOutBox();
  const visible = useVisible();
  const [read, setRead] = useState(null); // whether the server answered, on this visit
  const [stale, setStale] = useState(true); // back in sight and not read again yet: the buttons wait
  useEffect(() => {
    if (!visible || !STORY_IN_CHAT) return undefined;
    let on = true;
    // The words first: out of sight this page heard nothing of what another one wrote.
    const look = () => tried('story', () => { story.sync(); story.load().then(ok => { if (!on) return; setRead(was => was === true || ok); setStale(false); }); }, undefined);
    const other = e => { if (e.key === STORY_KEY || e.key === null) story.sync(); };
    look();
    const timer = setInterval(look, STORY_POLL_MS);
    window.addEventListener('focus', look);
    window.addEventListener('online', look);
    window.addEventListener('storage', other);
    return () => { on = false; setStale(true); clearInterval(timer); window.removeEventListener('focus', look); window.removeEventListener('online', look); window.removeEventListener('storage', other); };
  }, [visible]);
  // An answer or a swap that comes into the thread, another device's too: how the question stands changed.
  const newest = messages.findLast(m => m.meta?.ref?.type === 'story')?.id ?? null;
  const heard = useRef(newest);
  useEffect(() => { if (heard.current === newest) return; heard.current = newest; if (STORY_IN_CHAT) story.load(); }, [newest]);
  useEffect(() => { holdReload('story-row', state.busy !== null); return () => holdReload('story-row', false); }, [state.busy]);

  // What became of the question is said until he writes something else.
  const wrote = messages.findLast(m => m.from === 'jeff' && m.kind === 'chat' && m.meta?.ref?.type !== 'story');
  const upTo = wrote?.clientId ?? wrote?.id ?? 'nothing';
  const asked = useRef(null);
  if (isAnswer(draft.ref)) asked.current = upTo;
  const view = !STORY_IN_CHAT ? null : read === null ? undefined : read === false ? null : tried('story', () => storyRow({ state, ref: draft.ref, spoke: asked.current === upTo, now }), lostRow(state));
  return { view, stale, waits: tried('story', () => rowWaits({ draft, box, messages, now }), true), spoke: () => { asked.current = upTo; } };
}

// Whether the row is there: it comes once all has stood still for a moment (`ready`: the thread, its
// cards and its status are here), and goes in the same draw as its turn does.
export function useRowUp(wanted, ready) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!wanted) { setOn(false); return undefined; }
    if (on || !ready) return undefined;
    const t = setTimeout(() => setOn(true), COME_MS);
    return () => clearTimeout(t);
  }, [wanted, ready, on]);
  return wanted && on;
}

// `onGrow` hears that the thread got longer, so it keeps its end in sight when he is there, and stays
// where it is when he is not. `rest()` gives what takes the focus when the row goes with it.
// A row that can't be drawn keeps the question, and has no button: their waits are what fell with it.
export const StoryRow = props => <Net kind="story" reset={JSON.stringify(props.view)} onFall={props.onGrow} fallback={<RowLost view={props.view} />}><Asking {...props} /></Net>;
function RowLost({ view }) {
  const { say, note } = lostRow(useStory()); // `note`: his words, where the device has them not
  return (
    <section className="o-qrow" aria-label="Question of the day" tabIndex={-1}>
      <p className="o-net-text" dir="auto">{written(view.question)}</p>
      <p className="o-net-line" role="alert">{note !== null ? say : view.kind === 'kept' ? `${ROW_LOST} ${ROW_KEPT}` : ROW_LOST}</p>
      {note !== null && <p className="o-net-text" dir="auto">{note}</p>}
    </section>
  );
}
function Asking({ view, stale, spoke, onGrow, rest }) {
  const row = useRef(null);
  const [asking, setAsking] = useState(false); // Discard… was tapped
  if (view.kind !== 'line') spoke();
  const shape = JSON.stringify([view.kind, view.id ?? null, view.question ?? null, view.say, view.note, view.act ?? null, asking]);
  const fresh = useHeld(shape, ROW_HOLD_MS);
  const place = usePlace(ROW_HOLD_MS);
  const scroll = useScrolled(ROW_HOLD_MS);
  const off = stale || view.held || fresh || place.held || scroll.on;
  useEffect(() => { onGrow(); }, [shape, onGrow]);
  useEffect(() => { if (view.kind !== 'kept') setAsking(false); }, [view.kind, view.id]);
  // The button he tapped is gone from the row, or the row from the thread: the focus is not lost.
  const tapped = useRef(false);
  useEffect(() => { if (tapped.current && document.activeElement === document.body) row.current?.focus({ preventScroll: true }); tapped.current = false; }, [shape]);
  const resting = useRef(rest);
  resting.current = rest;
  useLayoutEffect(() => { const el = row.current; return () => { if (el?.contains(document.activeElement)) resting.current()?.focus({ preventScroll: true }); }; }, []);
  const tap = act => () => { if (off || scroll.now() || !place.free()) return; tapped.current = true; act(); };
  const button = (label, act, name = '') => <button type="button" className={`o-cbtn o-qrow-btn${name}`} aria-disabled={off || undefined} onClick={tap(act)}>{label}</button>;
  const act = view.act ? LINE_ACTS[view.act] : null;
  return (
    <section ref={row} className={`o-qrow${view.kind === 'line' ? ' o-qrow-quiet' : ''}`} aria-label="Question of the day" tabIndex={-1}>
      {view.kind !== 'line' && <p className="o-qrow-q"><span className="o-qrow-top">{view.title}</span> <bdi>{view.question}</bdi></p>}
      {view.say && <p className="o-qrow-say" role="status">{view.say}</p>}
      {view.note && <p className="o-qrow-say o-qrow-bad" role="alert">{view.note}</p>}
      {view.kind === 'ask' && (
        <div ref={place.row} className="o-qrow-buttons" role="group" aria-label="Answer this question">
          {button(ANSWER, () => openAnswer(view), ' o-cbtn-primary')}
          {button(ANOTHER, () => story.tap({ swap: true }))}
          {button(NOT_TODAY, () => story.tap({ skip: true }))}
        </div>
      )}
      {view.kind === 'kept' && !asking && (
        <div key="kept" ref={place.row} className="o-qrow-buttons" role="group" aria-label="Your answer so far">
          {button(GO_ON, () => openAnswer(view), ' o-cbtn-primary')}
          {button('Discard…', () => setAsking(true))}
        </div>
      )}
      {view.kind === 'kept' && asking && (
        <div key="asking" ref={place.row} className="o-qrow-buttons" role="group" aria-label="Discard your words">
          {button(KEEP, () => setAsking(false))}
          {button(discardWords(view.words), () => { setAsking(false); story.discard(view.id); })}
        </div>
      )}
      {act && <div key="act" ref={place.row} className="o-qrow-buttons">{button(act[0], () => story.tap(act[1]))}</div>}
    </section>
  );
}

// Over the message box while he answers. `box` is useAnswer's; `blocked` answerBlock's. With an approval
// card up (`tight`) it is as low as it can be. While a voice note is recorded or written out (`busy`) the
// question stays, so that he sees its words arrive.
// One that can't be drawn still says whose words are in the box, why they can't go or what became of a
// send, and has the way out of it.
export const AnswerStrip = props => <Net kind="storybox" reset={`${props.about.id} ${props.blocked}`} fallback={<StripLost {...props} />}><Strip {...props} /></Net>;
function StripLost({ about, box, blocked, busy, onBack }) {
  const say = written(box.sending ? box.label : blocked ?? box.note ?? (box.unkept ? NOT_KEPT : null));
  return (
    <div className="o-qstrip" role="group" aria-label="The question you are answering">
      <div className="o-qstrip-words">
        <span className="o-qstrip-q o-net-text" dir="auto" tabIndex={0}>{written(about.title)}</span>
        <span className="o-net-line" role="alert">{STRIP_LOST}</span>
        {say !== '' && <span className={`o-qstrip-say${box.sending ? '' : ' o-qrow-bad'}`} role={box.sending ? 'status' : 'alert'}>{say}</span>}
      </div>
      <button type="button" className="o-chat-iconbtn" aria-label={PUT_BACK} disabled={box.sending || busy} onClick={() => { putBack(); onBack(); }}>×</button>
    </div>
  );
}
function Strip({ about, box, blocked, voice, mic, tight, busy, onBack }) {
  const words = stripWords({ box, blocked, voice, mic, unkept: box.unkept, notKept: NOT_KEPT });
  return (
    <div className={`o-qstrip${tight ? ' o-qstrip-tight' : ''}`} role="group" aria-label="The question you are answering">
      <div className="o-qstrip-words">
        <span className="o-qrow-top">{words.top}</span>
        <bdi className="o-qstrip-q" tabIndex={0}>{about.title}</bdi>
        <span className={`o-qstrip-say${words.bad ? ' o-qrow-bad' : ''}`} role={words.bad ? 'alert' : 'status'}>{words.say}</span>
      </div>
      <button type="button" className="o-chat-iconbtn" aria-label={PUT_BACK} disabled={box.sending || busy} onClick={() => { putBack(); onBack(); }}>×</button>
    </div>
  );
}

// Under the strip, once he tapped Send on an answer that is an OK and nothing else. No button takes the
// tap that brought it, or its double. `edited`: when the words were written. With no such time they can't
// go to Jarvis from here, since they would read as new: he types them again.
// One that can't be drawn sends nothing, to nobody: Send stays off until he changes the words.
export const OkAsk = props => <Net kind="storybox" fallback={<p className="o-chat-sub" role="alert">{OK_LOST}</p>}><AskOk {...props} /></Net>;
function AskOk({ edited, voice, onStory, onJarvis }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(t); }, []);
  const written = edited > 0 ? okWritten(edited, now) : null;
  const fresh = useHeld('ok', ROW_HOLD_MS);
  const place = usePlace(ROW_HOLD_MS);
  const off = fresh || place.held;
  const button = (label, act) => <button type="button" className="o-cbtn o-qrow-btn" aria-disabled={off || undefined} onClick={() => { if (!off && place.free()) act(); }}>{label}</button>;
  return (
    <div className="o-qstrip-ok" role="group" aria-label="Who is this for?">
      <p role="alert">{written !== null && <b>{written} </b>}{OK_ASK}{edited > 0 ? okVoice(voice) : ''}</p>
      <div ref={place.row} className="o-qrow-buttons">{edited > 0 && button(OK_JARVIS, onJarvis)}{button(OK_STORY, onStory)}</div>
    </div>
  );
}

// In Chat's settings: the way to turn the questions off, and on again.
export const StorySetting = () => <Net kind="story" fallback={<p className="o-net-line">{NOT_DRAWN}</p>}><Setting /></Net>;
function Setting() {
  const view = storySetting(useStory());
  if (!STORY_IN_CHAT || view === null) return null;
  return (
    <div className="o-qrow-setting">
      <h3 className="o-chat-label">Question of the day</h3>
      <p className="o-chat-sub" role="status">{view.say}</p>
      <div><button type="button" className="o-cbtn" disabled={view.held} onClick={() => story.tap(view.act)}>{view.label}</button></div>
      {view.note && <p className="o-chat-sub o-qrow-bad" role="alert">{view.note}</p>}
    </div>
  );
}
