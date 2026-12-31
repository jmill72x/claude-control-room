import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AskButton } from './AskAbout.jsx';
import { holdReload } from './buildWatch.js';
import { Linked } from './Linked.jsx';
import { Named, Question } from './IdName.jsx';
import { askTexts } from '../lib/orbit/id-names.js';
import { useNamesSaid } from './idNames.js';
import { ShowIt } from './ShowIt.js';
import { askItem } from '../lib/orbit/ask-about.js';
import { STILL_ASKS } from '../lib/orbit/answers.js';
import { lineRoom } from '../lib/orbit/question-run.js';
import { PICK_HOLD_MS, READ_FIRST, cardNow, foldRow, growPicks, pickLine, pickTap, placeAt, sentPick, showNewWords, goTap } from '../lib/orbit/picks.js';
import './question-run.css';
import './picks.css';

// Jarvis's picks (src/lib/orbit/picks.js has the rules; board a72807fe): the line in Needs you, and
// the list it opens over the whole screen, in the shell of Answer one at a time (question-run.css).
// Each answer goes out through the cards' desk (useAnswers.js); this file sends nothing itself.
//
// What this file keeps:
// - Every button of the list is off for PICK_HOLD_MS after it opens and after anything in it changed
//   its shape (useHeld), in the very draw that moves the rows. So neither the second tap of a double
//   tap nor one on its way as a row above grows can answer a question.
// - The question's own words and the pick stand whole above the button, never clamped or cut. A tap
//   while a start or an end of them has not been on the screen yet (a fast fling, very large text)
//   goes to the row's top, says so and sends nothing; the next tap answers (wasRead).
// - His place is saved as the list goes, whatever takes it away (its card, Ask Jarvis, Back), and
//   found again when it comes back.
// - Close takes no tap for the first PICK_HOLD_MS either: it may lie where the line was tapped. Show it takes
//   none for its own first second (ShowIt.js), whenever its line comes.
// - The line about an approval card sits at the bottom, over the scrolling part, and keeps its room
//   when it goes: a list scrolled to its end would slide otherwise.

const Turn = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
);
const Check = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
);

// While a card below is open (`still`) the line neither comes nor goes, so that no answer button on
// that card moves under a finger.
export function PicksLine({ n, on, still, line, onOpen }) {
  const here = n > 0 || on;
  const drawn = useRef(here);
  if (!still) drawn.current = here;
  if (!drawn.current) return null;
  if (!here) return <p className="o-btn o-picks-line o-picks-none">{pickLine(0)}</p>;
  return <button type="button" ref={line} className="o-btn o-picks-line" onClick={onOpen}>{pickLine(n, on)}<Turn /></button>;
}

// True from the draw in which `shape` is another one until PICK_HOLD_MS after it.
function useHeld(shape) {
  const [was, setWas] = useState({ shape, on: true });
  if (was.shape !== shape) setWas({ shape, on: true });
  useEffect(() => {
    if (!was.on) return undefined;
    const id = setTimeout(() => setWas(w => ({ ...w, on: false })), PICK_HOLD_MS);
    return () => clearTimeout(id);
  }, [was]);
  return was.on;
}

// `about` is what Ask Jarvis takes along, null for none.
function Row({ row, held, about, onFold, onGo, onShow, onCard }) {
  const words = useRef(null);
  const seen = useRef(new Set());
  const [{ shown, said }, setTapped] = useState({ shown: false, said: false }); // goTap's
  const edgesOf = () => words.current.querySelectorAll('.o-pick-edge');
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver(all => {
      for (const e of all) if (e.isIntersecting) seen.current.add(e.target);
    }, { root: words.current.closest('.o-run-body') });
    for (const e of edgesOf()) io.observe(e);
    return () => io.disconnect();
  }, []);
  const go = () => {
    const tap = goTap({ edges: edgesOf().length, seen: seen.current.size, shown });
    setTapped(tap);
    return onGo(row, tap.sends ? null : words.current);
  };
  const { act } = row;
  const named = `o-pick-${row.id}`;
  return (
    <li className="o-wcard o-wcard-decide o-pick" data-row={row.id}>
      <button type="button" className="o-pick-title" aria-expanded={row.unfolded} onClick={() => onFold(row.id)}>
        <span className="o-pick-top"><span className="o-mono o-pick-meta">{row.due ? `${row.due} · ` : ''}{row.meta}</span><Turn /></span>
        <b id={named} dir="auto"><Named text={row.title} flat files={false} /></b>
        <span className="o-pick-more">{row.unfolded ? 'Show less' : 'Show the whole question'}</span>
      </button>
      <div ref={words} tabIndex={-1} className="o-pick-asked">
        <div>
          <h3 className="o-mono o-wcard-h">The question</h3>
          <span className="o-pick-edge" />
          <p className="o-pick-lead" id={`${named}-lead`} dir="auto"><Linked text={row.unfolded ? row.what : row.lead} links={row.links} flat /></p>
          <span className="o-pick-edge" />
        </div>
        {row.pick && (
          <div className="o-pick-words">
            <h3 className="o-mono o-wcard-h">Jarvis&apos;s pick, of {row.pick.of} choices</h3>
            <span className="o-pick-edge" />
            <p className="o-pick-text" id={`${named}-pick`} dir="auto"><b>({row.pick.letter})</b> <Linked text={row.pick.text} links={row.links} flat /></p>
            <span className="o-pick-edge" />
          </div>
        )}
      </div>
      {row.why && (
        <div>
          <h3 className="o-mono o-wcard-h">Why it matters</h3>
          <p dir="auto"><Linked text={row.why} links={row.links} flat /></p>
        </div>
      )}
      <div role="status" className="o-pick-say">
        {row.say.map((s, i) => (row.done && i === 0 ? <p key={s} className="o-answer-line"><Check /><span>{s}</span></p> : <p key={s} className="o-answer-note o-answer-note-bad">{s}</p>))}
        {said && act?.kind === 'go' && <p className="o-answer-note o-answer-note-bad">{READ_FIRST}</p>}
      </div>
      {(act || row.card) && (
        <div className="o-pick-go">
          {act?.kind === 'go' && <button type="button" className="o-btn o-btn-solid" aria-describedby={`${named} ${named}-lead ${named}-pick`} disabled={held || row.off} onClick={go}>{act.label}</button>}
          {act?.kind === 'show' && <button type="button" className="o-btn o-answer-plain" aria-describedby={named} disabled={held} onClick={() => onShow(row)}>{act.label}</button>}
          {row.card && (row.unfolded || act === null) && <button type="button" className="o-btn o-answer-plain" aria-describedby={named} disabled={held} onClick={() => onCard(row.id)}>Open its card</button>}
          {row.unfolded && about && <AskButton about={about} className="o-btn o-answer-plain" />}
        </div>
      )}
    </li>
  );
}

// `list` is picksList's, `items` the board's, `setPicks` takes a function of the list's state.
export function PicksScreen({ view, picks, setPicks, cards, list, items, answers, approvals, onClose, onApprovals, onCard }) {
  const dialog = useRef(null);
  const body = useRef(null);
  const title = useRef(null);
  const [moves, setMoves] = useState(0);
  // A name that comes in where a number stood moves the rows as well (idNames.js).
  const texts = view.rows.flatMap(row => askTexts(row.title, row, [row.lead, row.pick?.text]));
  const named = useNamesSaid(texts.join('\n'));
  const held = useHeld(`${moves} ${view.shape} ${named}`);
  const rowEl = id => body.current.querySelector(`[data-row="${id}"]`);

  // Up, and where he was: the row that stood at the top, as far down as it stood.
  const place = useRef(picks.place);
  const save = useRef(setPicks);
  save.current = setPicks;
  useLayoutEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
    const el = body.current;
    const at = place.current && rowEl(place.current.id);
    if (at) el.scrollTop += at.getBoundingClientRect().top - el.getBoundingClientRect().top - place.current.top;
    (at?.querySelector('.o-pick-title') ?? title.current).focus({ preventScroll: true });
    return () => {
      const top = el.getBoundingClientRect().top;
      const first = [...el.querySelectorAll('[data-row]')].find(r => r.getBoundingClientRect().bottom > top + 1);
      const spot = first && el.scrollTop > 0 ? { id: first.dataset.row, top: first.getBoundingClientRect().top - top } : null;
      save.current(p => placeAt(p, spot));
    };
  }, []);
  useEffect(() => { holdReload('picks', true); return () => holdReload('picks', false); }, []);
  // A turned screen moves the rows too.
  useEffect(() => {
    const turned = () => setMoves(n => n + 1);
    window.addEventListener('resize', turned);
    return () => window.removeEventListener('resize', turned);
  }, []);
  // What came in since goes to the end.
  useLayoutEffect(() => { if (growPicks(picks, list) !== picks) setPicks(p => growPicks(p, list)); });

  // A button that was tapped may be gone: the focus goes to its row's title. New words go to the top.
  const tapped = useRef(null);
  useEffect(() => {
    const t = tapped.current;
    if (t === null || (!t.show && document.activeElement !== document.body && document.activeElement !== dialog.current)) return;
    tapped.current = null;
    const row = rowEl(t.id);
    if (!row) return;
    if (t.show) row.scrollIntoView({ block: 'start' });
    row.querySelector('.o-pick-title').focus({ preventScroll: true });
  });

  const go = async (row, unread) => {
    if (unread) {
      setMoves(n => n + 1);
      rowEl(row.id).scrollIntoView({ block: 'start' });
      unread.focus({ preventScroll: true });
      return;
    }
    const tap = pickTap(row, cards);
    if (tap === null) return;
    tapped.current = { id: row.id, show: false };
    const went = await answers.send(tap.card, tap.how);
    if (went) setPicks(p => sentPick(p, row.id, went.choice));
  };
  const show = row => {
    const card = cardNow(cards, row.id);
    if (card === null) return;
    tapped.current = { id: row.id, show: true };
    setPicks(p => showNewWords(p, card));
    answers.hold(row.id);
  };
  const about = row => { const t = row.ask ? items.find(i => i.id === row.id) : null; return t ? askItem(t) : null; };

  // The second tap of a double tap on the line can land on Close, at the bottom of the screen.
  const opened = useRef(performance.now());
  const late = act => () => { if (performance.now() - opened.current >= PICK_HOLD_MS) act(); };

  const room = useRef(null);
  room.current = lineRoom(room.current, 'picks', approvals);
  return (
    <dialog ref={dialog} className="o-run o-picks" aria-modal="true" aria-labelledby="o-picks-h" onCancel={e => { e.preventDefault(); onClose(); }} onClose={onClose}>
      <div className="o-run-body" ref={body}>
        <div className="o-picks-head">
          <h2 id="o-picks-h" className="o-run-title" ref={title} tabIndex={-1}>Jarvis&apos;s picks</h2>
          <p className="o-mono o-run-at" role="status">{view.count}</p>
          <p className="o-picks-note">One tap answers one question, and Jarvis gets it as a chat message. A pick you don&apos;t tap stays an open question. {STILL_ASKS}</p>
        </div>
        {/* All rows at once: two of them may name items that read the same. */}
        <Question texts={texts}><ul className="o-picks-rows">
          {view.rows.map(row => (
            <Row key={`${row.id} ${row.question}`} row={row} held={held} about={about(row)} onFold={id => setPicks(p => foldRow(p, id))} onGo={go} onShow={show} onCard={onCard} />
          ))}
        </ul></Question>
        <p className="o-picks-note o-picks-end">That&apos;s the end of the list.</p>
      </div>
      <div className="o-run-foot">
        {room.current && (
          <div key={room.current.gone ? 'gone' : 'line'} className={`o-run-ok${room.current.gone ? ' o-run-ok-gone' : ''}`} role={room.current.gone ? undefined : 'alert'}>
            <span>{room.current.text}</span>
            <ShowIt onShow={onApprovals} />
          </div>
        )}
        <div className="o-run-go"><button type="button" className="o-btn" onClick={late(onClose)}>Close</button></div>
      </div>
    </dialog>
  );
}
