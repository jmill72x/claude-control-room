import { useCallback, useEffect, useState } from 'react';
import { setSwitch, switchesStatus } from './switchesApi.js';
import { choiceLabel, discordAsk, doneNote, COMING_ABOUT, COMING_ROW, DISCORD_ROW, FRONT_ROW, LIST_ROW, INTRO, INTRO_START, NO_ANSWER, switchesView } from '../lib/orbit/switches.js';
import { START_LOOK_MS, START_ROW } from '../lib/orbit/start-switch.js';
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
// which restarts nothing and leads to the Restart Jarvis sheet, with its own Face ID.

export function Switches() {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(null);   // "row:value" of the change under way
  const [error, setError] = useState(null);
  const [note, setNote] = useState(null);
  const [asking, setAsking] = useState(null); // the row whose "before you do" is open: Discord's or start's
  // Of several readings on their way only the newest applies, and none from before a change was made.
  const [reads] = useState(latestReads);
  const read = useCallback((may = () => true) => { const ticket = reads.take(); return switchesStatus().then(s => { if (may() && reads.claim(ticket)) setStatus(s); }); }, [reads]);
  // One that fails after a change leaves that change's own words up.
  const load = useCallback(() => read().catch(err => setError(was => was ?? (err?.status ? String(err.message) : NO_ANSWER))), [read]);
  useEffect(() => {
    load();
    // Back on the page: another device may have changed one.
    const onSee = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onSee);
    return () => document.removeEventListener('visibilitychange', onSee);
  }, [load]);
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
      setError(err?.status ? String(err.message) : err?.name !== 'TypeError' ? faceIdError(err) : NO_ANSWER);
      await load();
    } finally {
      setAsking(null);
      setBusy(null);
      // Also after a change whose answer was lost: it may have gone through.
      if (row.id === LIST_ROW) askReadyAgain();
      if (row.id === 'release') askReleaseAgain();
    }
  };
  const tap = (row, choice) => {
    if ((row.id === DISCORD_ROW && choice.value === 'jarvisos') || (row.id === START_ROW && choice.value === 'on')) { setError(null); setNote(null); setAsking(row.id); return; }
    change(row, choice.value);
  };

  const said = useHand(); // what the server last said of this device: whether it is the one in hand
  const view = status === null ? null : switchesView(status, { last, restarting });
  const ask = status !== null && asking === DISCORD_ROW ? discordAsk(status) : null;
  return (
    <section className="o-switches" aria-labelledby="o-switches-title">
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
                {row.id === START_ROW && asking === START_ROW && row.choices.some(c => c.value === 'on') ? (
                  <StartAsk start={status.start} busy={busy !== null} onGo={knowing => change(row, 'on', knowing)} onNot={() => setAsking(null)} />
                ) : row.id === DISCORD_ROW && ask !== null ? (
                  <div className="o-switches-ask" role="group" aria-label="Before you move them">
                    <p className="o-switches-line">{ask.changes}</p>
                    {ask.notReady.length > 0 && <ul className="o-switches-not">{ask.notReady.map(line => <li key={line}>{line}</li>)}</ul>}
                    <p className="o-chat-sub">{ask.ready}</p>
                    <div className="o-switches-row">
                      <button type="button" className="o-cbtn o-cbtn-deny" disabled={busy !== null} onClick={() => change(row, 'jarvisos', ask.knowing)}>{busy !== null ? 'Waiting for Face ID…' : ask.go}</button>
                      <button type="button" className="o-cbtn" disabled={busy !== null} onClick={() => setAsking(null)}>Not now</button>
                    </div>
                  </div>
                ) : row.choices.length > 0 && (
                  <div className="o-switches-row">
                    {row.choices.map(c => (
                      <button key={c.value} type="button" className="o-cbtn" disabled={busy !== null} onClick={() => tap(row, c)}>{busy === `${row.id}:${c.value}` ? 'Waiting for Face ID…' : choiceLabel(row, c)}</button>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {note && <p className="o-switches-line" role="status">{note}</p>}
      {error && <p className="o-chat-card-error" role="alert">{error}</p>}
    </section>
  );
}
