import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { onSwitchesAsked, setSwitch, switchesStatus } from './switchesApi.js';
import { choiceLabel, discordAsk, doneNote, COMING_ABOUT, COMING_ROW, DISCORD_ROW, FRONT_ROW, LIST_HOLD_MS, LIST_ROW, INTRO, INTRO_START, NO_ANSWER, NO_ANSWER_AT_ROW, switchesView } from '../lib/orbit/switches.js';
import { startAsk, START_LOOK_MS, START_ROW } from '../lib/orbit/start-switch.js';
import { asksFaceId, closesAsk, LIST_UNCHECKED, openAsk, stillAt } from '../lib/orbit/switch-ask.js';
import { tabsEnd } from './idNames.js';
import { FRONT_ABOUT, handLine } from '../lib/orbit/front.js';
import { rowDomId } from '../lib/orbit/go-there.js';
import { faceIdError } from '../lib/orbit/stop.js';
import { deviceWord, hand, useHand } from './inHand.js';
import { latestReads } from '../lib/orbit/latest.js';
import { RecoverButton, useLastRestart, useRestarting } from './Recover.jsx';
import { StartAsk, StartBack } from './StartAsk.jsx';
import { ReleaseChecking } from './Release.jsx';
import { askReleaseAgain } from './useRelease.js';
import { askReadyAgain } from './useReady.js';
import './switches.css';

// Switches, in Chat's settings ("single pane" build 32; src/lib/orbit/switches.js has the
// words and the list). Each row is a sentence with its state; a tap on a choice asks for Face
// ID and changes that one row at once. Moving the feeds off Discord first shows what changes
// and what is not ready, and takes a second tap; so does "Start Jarvis without Discord" (StartAsk.jsx),
// which restarts nothing and leads to the Restart Jarvis sheet, with its own Face ID. Both read
// the list afresh before they show it, since the server takes a tap only over the list as it is.

// Why a tap did nothing, at the row it was made on, and brought on the screen once the row has settled.
// Not when he had moved on from the row before a reading failed (`bring` false).
function Refused({ words, bring = true, settled }) {
  const line = useRef(null);
  useEffect(() => { if (settled && bring) line.current?.scrollIntoView({ block: 'nearest' }); }, [settled, bring]);
  return <p ref={line} className="o-chat-card-error o-switches-refused" role="alert">{words}</p>;
}
const missedWords = (err, none = NO_ANSWER) => (err?.status ? String(err.message) : none);
const atRow = id => { const row = document.getElementById(rowDomId(id)); return row !== null && stillAt(row.getBoundingClientRect(), tabsEnd(), window.innerHeight); };

export function Switches() {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(null);   // "row:value" of the change under way, or "row:look" before an ask
  const [error, setError] = useState(null); // { row, words }: the row it is about, null for the whole list
  const [note, setNote] = useState(null);
  const [asking, setAsking] = useState(null); // the row whose "before you do" is open: Discord's or start's
  // Of several readings on their way only the newest applies, and none from before a change was made.
  const [reads] = useState(latestReads);
  const read = useCallback((may = () => true) => { const ticket = reads.take(); return switchesStatus().then(s => { if (may() && reads.claim(ticket)) setStatus(s); }, err => { if (!reads.past(ticket)) throw err; }); }, [reads]);
  // One that fails under an open ask closes it and says so at its row: its list may not be true any more.
  const stands = useRef({ asking, busy });
  useLayoutEffect(() => { stands.current = { asking, busy }; }, [asking, busy]);
  const missed = useCallback(() => {
    const row = closesAsk(stands.current);
    if (row === null) return false;
    const bring = atRow(row); // before the ask goes and the page grows shorter
    setAsking(null);
    setError({ row, words: LIST_UNCHECKED, bring });
    return true;
  }, []);
  // One that fails after a change leaves that change's own words up.
  const load = useCallback(() => read().catch(err => { if (!missed()) setError(was => was ?? { row: null, words: missedWords(err) }); }), [read, missed]);
  useEffect(() => {
    load();
    // Back on the page: another device may have changed one.
    const onSee = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onSee);
    return () => document.removeEventListener('visibilitychange', onSee);
  }, [load]);
  // The part above proved the backup alerts or counted an iPhone, or this part comes back on the
  // screen: read again. One that fails says nothing unless an ask is open: he asked for none.
  const part = useRef(null);
  useEffect(() => {
    const again = () => { read().catch(missed); };
    const off = onSwitchesAsked(again);
    if (typeof IntersectionObserver === 'undefined') return off;
    let was = null; // the first word is where it stands, not a return
    const io = new IntersectionObserver(all => { const now = all.at(-1).isIntersecting; if (now && was === false) again(); was = now; });
    io.observe(part.current);
    return () => { off(); io.disconnect(); };
  }, [read, missed]);
  // A restart that ended while this is open: the start row says how he runs now.
  const last = useLastRestart(), restarting = useRestarting(), ended = last?.id ?? null;
  useEffect(() => { if (ended !== null) load(); }, [ended, load]);
  // While he may run without Discord, whether he is connected is looked at again and again. Not during a
  // change, an ask or a restart, and an answer that comes after one began is dropped. One that fails says nothing.
  const startOn = status?.rows?.find(r => r.id === START_ROW)?.value === 'on', still = busy === null && asking === null && !restarting;
  useEffect(() => {
    if (!startOn || !still) return undefined;
    let over = false;
    const look = () => { if (document.visibilityState === 'visible') read(() => !over).catch(() => {}); };
    const timer = setInterval(look, START_LOOK_MS);
    return () => { over = true; clearInterval(timer); };
  }, [startOn, still, read]);

  const change = async (row, value, knowing = null) => {
    if (busy !== null) return;
    setBusy(`${row.id}:${value}`);
    setError(null);
    setNote(null);
    try {
      const after = await setSwitch({ row: row.id, value, from: row.value, knowing });
      reads.reset();
      setStatus(after);
      setNote(doneNote(row.id, value));
      if (row.id === FRONT_ROW || row.id === COMING_ROW) hand.again();
    } catch (err) {
      // A TypeError is a request that got no answer, not Face ID's own.
      setError({ row: row.id, words: err?.status ? String(err.message) : err?.name !== 'TypeError' ? faceIdError(err) : NO_ANSWER });
      await load();
    } finally {
      setAsking(null);
      setBusy(null);
      // Also after a change whose answer was lost: it may have gone through.
      if (row.id === LIST_ROW) askReadyAgain();
      if (row.id === 'release') askReleaseAgain();
    }
  };
  // The ask opens over the list as the server has it now, and not at all without an answer. Then one
  // that stood open at the other row goes too: its list was not checked either.
  const open = async row => {
    if (busy !== null) return;
    setBusy(`${row.id}:look`);
    setError(null);
    setNote(null);
    try { await read(); setAsking(row.id); } catch (err) { const bring = atRow(row.id); setAsking(null); setError({ row: row.id, words: missedWords(err, NO_ANSWER_AT_ROW), bring }); } finally { setBusy(null); }
  };
  const tap = (row, choice) => {
    if ((row.id === DISCORD_ROW && choice.value === 'jarvisos') || (row.id === START_ROW && choice.value === 'on')) { open(row); return; }
    change(row, choice.value);
  };

  const said = useHand(); // what the server last said of this device: whether it is the one in hand
  const view = status === null ? null : switchesView(status, { last, restarting });
  // The ask that is drawn, or null. One whose choice is gone is forgotten, so it can't come back by itself.
  const drawn = openAsk(view, asking);
  useEffect(() => { if (asking !== null && drawn === null) setAsking(null); }, [asking, drawn]);
  const ask = drawn === DISCORD_ROW ? discordAsk(status) : null;
  // A list that has just come up, or changed under an open ask, holds the ask's button a moment.
  const list = ask !== null ? ask.knowing.join() : drawn === START_ROW ? startAsk(status.start).knowing.join() : null;
  const [seen, setSeen] = useState(null);
  useEffect(() => {
    if (list === null) { setSeen(null); return undefined; }
    const t = setTimeout(() => setSeen(list), LIST_HOLD_MS);
    return () => clearTimeout(t);
  }, [list]);
  const held = seen !== list;
  const lost = error !== null && !view?.rows.some(r => r.id === error.row); // no row drawn to say it at
  return (
    <section ref={part} className="o-switches" aria-labelledby="o-switches-title">
      <h3 id="o-switches-title" className="o-chat-label">Switches</h3>
      <p className="o-chat-sub">{INTRO}{view?.rows.some(r => r.id === START_ROW) ? ` ${INTRO_START}` : ''}</p>
      {view === null && error === null && <p className="o-chat-sub">Checking…</p>}
      {view === null && error !== null && <div className="o-switches-row"><button type="button" className="o-cbtn" onClick={() => { setError(null); load(); }}>Look again</button></div>}
      {view !== null && (
        <>
          {view.note && <p className="o-switches-line" role="status">{view.note}</p>}
          {view.no && <p className="o-chat-sub">{view.no}</p>}
          <ul className="o-switches-list">
            {view.rows.map(row => (
              <li key={row.id} id={rowDomId(row.id)} className="o-switches-item">
                <p className="o-switches-line"><span className="o-switches-name">{row.name}:</span> <strong className="o-switches-state">{row.state}</strong></p>
                {row.id === COMING_ROW && <p className="o-chat-sub">{COMING_ABOUT}</p>}
                {row.id === FRONT_ROW && <p className="o-chat-sub">{FRONT_ABOUT}</p>}
                {row.source && <p className="o-chat-sub">{row.source}</p>}
                {row.id === FRONT_ROW && handLine(row.value, said, deviceWord) && <p className="o-switches-line">{handLine(row.value, said, deviceWord)}</p>}
                {row.lines?.map(line => <p key={line} className="o-chat-sub">{line}</p>)}
                {row.id === 'release' && row.value === 'on' && <ReleaseChecking className="o-chat-sub" />}
                {row.restart && <div className="o-switches-row"><RecoverButton className="o-cbtn o-cbtn-primary" /></div>}
                {row.back && <StartBack />}
                {row.id === START_ROW && drawn === START_ROW ? (
                  <StartAsk start={status.start} busy={busy !== null} faceId={asksFaceId(busy, START_ROW)} held={held} onGo={knowing => change(row, 'on', knowing)} onNot={() => setAsking(null)} />
                ) : row.id === DISCORD_ROW && ask !== null ? (
                  <div className="o-switches-ask" role="group" aria-label="Before you move them">
                    <p className="o-switches-line">{ask.changes}</p>
                    {ask.notReady.length > 0 && <ul className="o-switches-not">{ask.notReady.map(line => <li key={line}>{line}</li>)}</ul>}
                    <p className="o-chat-sub">{ask.ready}</p>
                    <div className="o-switches-row">
                      <button type="button" className="o-cbtn o-cbtn-deny" disabled={busy !== null || held} onClick={() => change(row, 'jarvisos', ask.knowing)}>{asksFaceId(busy, DISCORD_ROW) ? 'Waiting for Face ID…' : ask.go}</button>
                      <button type="button" className="o-cbtn" disabled={busy !== null} onClick={() => setAsking(null)}>Not now</button>
                    </div>
                  </div>
                ) : row.choices.length > 0 && (
                  <div className="o-switches-row">
                    {row.choices.map(c => (
                      <button key={c.value} type="button" className="o-cbtn" disabled={busy !== null} onClick={() => tap(row, c)}>{busy === `${row.id}:${c.value}` ? 'Waiting for Face ID…' : busy === `${row.id}:look` ? 'Checking…' : choiceLabel(row, c)}</button>
                    ))}
                  </div>
                )}
                {error?.row === row.id && <Refused words={error.words} bring={error.bring} settled={busy === null} />}
              </li>
            ))}
          </ul>
        </>
      )}
      {note && <p className="o-switches-line" role="status">{note}</p>}
      {lost && <p className="o-chat-card-error" role="alert">{error.words}</p>}
    </section>
  );
}
