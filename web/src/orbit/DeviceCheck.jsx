import { Component, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CANT_SEE, DEVICE_WORDS, SCREENS, badLine, headline, lastLine, reasonLines, totals } from '../lib/orbit/device-check.js';
import { clock } from '../lib/orbit/page.js';
import { coverBroke, kind, lastCheck, run, startCheck, useCheck } from './deviceCheck.js';
import './device-check.css';

// "Check this iPhone" ("single pane" build 30): the row in Chat's settings that starts it, and
// what covers the page while it runs. The cover takes every tap, so nothing under it can be
// touched by hand meanwhile, and it stays a moment after Done: the second tap of a double one
// must not land on a card. It stands beside the page, not in it (main.jsx), so it is still there
// to say so when a screen can't be drawn.

const DEVICE = DEVICE_WORDS[kind];
const SHIELD_MS = 700;
const when = at => `${new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${clock(at)}`;

export function DeviceCheckRow() {
  const state = useCheck();
  const last = state.phase === 'idle' && !state.reporting ? lastCheck() : null;
  return (
    <div className="o-check-row">
      <h3 id="o-check-title" className="o-chat-label">Check this {DEVICE}</h3>
      <p className="o-chat-sub">JarvisOS goes through its own screens and measures them, for about a minute. Then it asks you to type one letter and to tap one test notification. Jarvis gets the result.</p>
      <div><button type="button" className="o-cbtn" onClick={startCheck}>Check this {DEVICE}</button></div>
      {state.refused && <p className="o-chat-sub" role="alert">{state.refused}</p>}
      {last && <p className="o-chat-sub">{lastLine(last, when)}</p>}
    </div>
  );
}

const Button = ({ main = false, ...rest }) => <button type="button" className={`o-cbtn${main ? ' o-cbtn-primary' : ''}`} {...rest} />;

function Walk({ state }) {
  const at = SCREENS.findIndex(([k]) => k === state.screen);
  return (
    <>
      <h2>Checking this {DEVICE}</h2>
      <p role="status">{at < 0 ? 'Getting ready.' : `Looking at ${SCREENS[at][1]}, ${at + 1} of ${SCREENS.length}.`}</p>
      <p className="o-check-sub">The screens change by themselves. Leave JarvisOS open. Nothing is sent, answered or changed.</p>
      <div className="o-check-row2"><Button onClick={run.stop}>Stop</Button></div>
    </>
  );
}
const phone = kind === 'iphone' || kind === 'ipad';
function Type({ state }) {
  const on = state.phase === 'typing';
  return (
    <>
      <h2>{on ? 'Type any letter' : 'Now type one letter'}</h2>
      <p role="status">{on ? 'It goes into the box at the bottom of the screen.' : `Tap Start typing, then any letter.${phone ? ` The keyboard comes up only from a tap of yours: ${DEVICE}s don't let a page open it.` : ''}`}</p>
      <p className="o-check-sub">The letter is sent nowhere and kept nowhere.</p>
      <div className="o-check-row2">
        {!on && <Button main onClick={run.type}>Start typing</Button>}
        {on && <Button onClick={run.noLetter}>It didn’t work</Button>}
        <Button onClick={run.pass}>Skip</Button>
        <Button onClick={run.stop}>Stop</Button>
      </div>
    </>
  );
}
function Push({ state }) {
  const sent = state.phase === 'sent';
  return (
    <>
      <h2>{sent ? 'Tap the notification' : 'Last, one test notification'}</h2>
      <p role="status">{sent ? `It says “A test.” and brings you back here.${phone ? ' If it isn’t on the screen, pull down from the top.' : ''}` : 'Tap Send it, then tap the notification when it comes. Only this device gets it, and only you can tap it, so the page waits for you.'}</p>
      {state.failed && <p role="alert">It could not be sent just now. Try again in a moment, or skip it.</p>}
      <div className="o-check-row2">
        {!sent && <Button main disabled={state.phase === 'sending'} onClick={run.push}>{state.phase === 'sending' ? 'Sending…' : 'Send it'}</Button>}
        {sent && <Button onClick={() => run.notHere('none')}>Nothing came</Button>}
        {sent && <Button onClick={() => run.notHere('elsewhere')}>I tapped it, and nothing happened here</Button>}
        {state.phase !== 'sending' && <Button onClick={run.pass}>Skip</Button>}
      </div>
    </>
  );
}
function Result({ state, onDone }) {
  const { tone, title, line } = headline(state.results);
  const { wrong } = totals(state.results);
  const left = reasonLines(state.results, 'not'), skipped = reasonLines(state.results, 'skip');
  const told = state.phase === 'telling' ? 'Telling Jarvis…'
    : state.told === true ? 'Jarvis has this result. He gets the names of the checks and the numbers, and nothing the page showed.'
    : state.told === null ? 'It was stopped before it measured anything, so Jarvis was told nothing.'
    : 'Jarvis did not get this result.';
  return (
    <>
      <h2 className={`o-check-title o-check-${tone}`}>{title}</h2>
      <p>{line}</p>
      {wrong.length > 0 && <ul className="o-check-list">{wrong.map(id => <li key={id}>{badLine(id, state.results[id])}</li>)}</ul>}
      {left.map(r => <p key={r.why}><b>{r.why}:</b> {r.names.join('; ')}.</p>)}
      {skipped.length > 0 && <h3>Not checked on this {DEVICE}</h3>}
      {skipped.map(r => <p key={r.why} className="o-check-sub">{r.why}: {r.names.join('; ')}.</p>)}
      <p className="o-check-sub">{CANT_SEE}</p>
      <p role="status">{told}</p>
      <div className="o-check-row2">
        {state.told === false && state.phase === 'done' && <Button onClick={run.again}>Tell Jarvis again</Button>}
        <Button main onClick={onDone}>Done</Button>
      </div>
    </>
  );
}

// A cover that can't be drawn takes the check with it: the page may send again, nothing lies over
// it, and the rest of the page never noticed. (Twice at most, should it fail with nothing up.)
export class DeviceCheck extends Component {
  constructor(props) {
    super(props);
    this.state = { broken: false };
    this.times = 0;
  }

  static getDerivedStateFromError() { return { broken: true }; }

  componentDidCatch(error) {
    console.error('device check: the cover could not be drawn', error);
    run.stop();
    run.close();
    this.times += 1;
    if (this.times <= 2) this.setState({ broken: false });
    else coverBroke(); // and no check starts again under it
  }

  render() { return this.state.broken ? null : <Cover />; }
}

function Cover() {
  const state = useCheck();
  const box = useRef(null);
  const [shield, setShield] = useState(false);
  const up = state.phase !== 'idle';
  const over = ['telling', 'done'].includes(state.phase);
  // One place for the focus, moved on only when the card asks for something new.
  const step = over ? 'over' : state.phase === 'sending' ? 'push' : state.phase;
  useEffect(() => {
    if (!up || step === 'typing') return;
    box.current?.focus({ preventScroll: true });
    if (box.current) box.current.scrollTop = 0;
  }, [up, step]);
  // New buttons come up where his finger just was: the second tap of a double one must not say
  // "Nothing came" for him.
  const stepAt = useRef(0);
  useLayoutEffect(() => { stepAt.current = performance.now(); }, [up, step]);
  const held = e => { if (performance.now() - stepAt.current < SHIELD_MS) { e.preventDefault(); e.stopPropagation(); } };
  // The keys stay here too: Escape would close the settings under it, and Tab walk away.
  useEffect(() => {
    if (!up) return undefined;
    const onKey = e => {
      if (e.target?.classList?.contains('o-check-box')) { if (e.key === 'Tab') e.preventDefault(); return; }
      e.stopPropagation();
      if (e.key !== 'Tab' || !box.current) return;
      const stops = [box.current, ...box.current.querySelectorAll('button:not(:disabled)')];
      const at = stops.indexOf(document.activeElement);
      e.preventDefault();
      stops[(at + (e.shiftKey ? stops.length - 1 : 1)) % stops.length].focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [up]);
  // A phone's keyboard moves what can be seen of the page; the card goes with it.
  useEffect(() => {
    const v = window.visualViewport;
    if (!up || !v) return undefined;
    const move = () => { if (box.current) box.current.style.transform = v.offsetTop > 0 ? `translateY(${v.offsetTop}px)` : ''; };
    move();
    v.addEventListener('resize', move);
    v.addEventListener('scroll', move);
    return () => { v.removeEventListener('resize', move); v.removeEventListener('scroll', move); };
  }, [up]);
  useEffect(() => {
    if (!shield) return undefined;
    const t = setTimeout(() => setShield(false), SHIELD_MS);
    return () => clearTimeout(t);
  }, [shield]);
  if (!up) return shield ? <div className="o-check o-check-after" aria-hidden="true" /> : null;
  return (
    <div className={`o-chat o-check${over ? ' o-check-over' : ''}`}>
      <div className="o-check-card" role="dialog" aria-modal="true" aria-label={`Check this ${DEVICE}`} tabIndex={-1} ref={box} onClickCapture={held}>
        {state.phase === 'walk' && <Walk state={state} />}
        {(state.phase === 'type' || state.phase === 'typing') && <Type state={state} />}
        {['push', 'sending', 'sent'].includes(state.phase) && <Push state={state} />}
        {over && <Result state={state} onDone={() => { setShield(true); run.close(); }} />}
      </div>
    </div>
  );
}
