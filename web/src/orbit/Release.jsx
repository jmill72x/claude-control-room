import { useEffect, useState } from 'react';
import { askNow, leaveTap, startNow, useRelease } from './useRelease.js';
import { CodeBlock } from './CodeBlock.jsx';
import { CHECKING, FACE_ARM_MS, LOOK, TAP_WORDS, releaseChecking, releaseLine, releaseView } from '../lib/orbit/release.js';
import { SETTLE_MS } from '../lib/orbit/home-card.js';
import { clock } from '../lib/orbit/page.js';
import { usePlace } from './usePlace.js';
import { RecoverButton } from './Recover.jsx';
import './release.css';

// "Release from the phone" (build 34; NEXT §198; src/lib/orbit/release.js has the words). The
// card in Needs you shows only what the pinned script worked out, starts one release with two
// taps (the second is Face ID), shows it while it runs, and says how it ended.

// Whether Needs you has a release to show, for its "nothing here" words.
export const useReleaseShown = () => { const s = useRelease(); return releaseView(s.status, { fresh: s.fresh }) !== null; };

function Buttons({ card, tap }) {
  const place = usePlace(SETTLE_MS);
  const [armed, setArmed] = useState(null);
  const face = tap.step === 'face' && tap.bound === card.bound;
  useEffect(() => {
    if (!face) return undefined;
    const t = setTimeout(() => setArmed(tap.at), FACE_ARM_MS);
    return () => clearTimeout(t);
  }, [face, tap.at]);
  // Enter never starts one: only a tap (or Space) does.
  const noEnter = e => { if (e.key === 'Enter') e.preventDefault(); };
  return (
    <div className="o-release-buttons" ref={place.row} onKeyDown={noEnter}>
      {face ? (
        <>
          <button type="button" className="o-btn o-btn-solid" disabled={place.held || armed !== tap.at || !card.can} onClick={() => { if (place.free()) startNow(card.bound); }}>{TAP_WORDS.face}</button>
          <button type="button" className="o-btn o-btn-quiet" onClick={leaveTap}>{TAP_WORDS.back}</button>
        </>
      ) : (
        <button type="button" className="o-btn o-btn-solid" disabled={place.held || !card.can || tap.step !== 'idle'} onClick={() => { if (place.free()) askNow(card.bound); }}>
          {tap.step === 'asking' ? TAP_WORDS.asking : tap.step === 'starting' ? TAP_WORDS.starting : card.button.label}
        </button>
      )}
    </div>
  );
}

// The command to look with, drawn as the lead's own are in Chat, with the same Copy under it.
const Look = () => (
  <div className="o-release-look">
    <p className="o-release-line">{LOOK.line}</p>
    <CodeBlock block={{ text: LOOK.command }} tools={{}} />
  </div>
);

export function ReleaseCard() {
  const { status, readAt, fresh, tap } = useRelease();
  const v = releaseView(status, { fresh, readAt, clock });
  if (v === null) return tap.error === null ? null : <section className="o-release" aria-label="Release"><p className="o-release-bad" role="alert">{tap.error}</p><div className="o-release-buttons"><button type="button" className="o-btn o-btn-quiet" onClick={leaveTap}>OK</button></div></section>;
  const { run, ended, still, stillLook, card, checking } = v;
  return (
    <section className={`o-release${still ? ' o-release-bad' : ended ? ` o-release-${ended.tone}` : ''}`} aria-label="Release">
      {run && (
        <>
          <h3 className="o-release-title" role="status">Release: {run.step}</h3>
          {run.by && <p className="o-release-sub">Started on {run.by}.</p>}
          {run.notes.map(n => <p key={n} className="o-release-line">{n}</p>)}
        </>
      )}
      {still && <h3 className="o-release-title" role="status">{still}</h3>}
      {stillLook && <Look />}
      {ended && (
        <div className="o-release-ended">
          <h3 className="o-release-title" role="status">{ended.title}</h3>
          {ended.why && <p className="o-release-line">{ended.why}</p>}
          {ended.line && <p className="o-release-line">{ended.line}</p>}
          {ended.look && <Look />}
          {ended.restartNote && <p className="o-release-line">{ended.restartNote}</p>}
          <p className="o-release-sub">Release {ended.commit}, {clock(ended.at)}.</p>
          {ended.restart && v.old === null && <div className="o-release-buttons"><RecoverButton className="o-btn o-btn-solid" /></div>}
        </div>
      )}
      {card && (
        <div className="o-release-card">
          <h3 className="o-release-title">{card.title}</h3>
          <ul className="o-release-titles">
            {card.titles.map((t, i) => <li key={i}>{t}</li>)}
            {card.more && <li>{card.more}</li>}
          </ul>
          <p className="o-release-line">{card.line}</p>
          {card.notes.map(n => <p key={n} className="o-release-sub">{n}</p>)}
          {card.holds.map(h => <p key={h} className="o-release-hold">{h}</p>)}
          {card.cannot && <p className="o-release-hold">{card.cannot}</p>}
          {tap.step === 'face' && <p className="o-release-sub" role="status">{TAP_WORDS.faceNote}</p>}
          {card.button && <Buttons key={card.bound} card={card} tap={tap} />}
          <p className="o-release-sub">Release {card.commit}.</p>
        </div>
      )}
      {checking && <p className="o-release-line" role="status">{checking}</p>}
      {tap.error && <p className="o-release-bad" role="alert">{tap.error}</p>}
      {v.old && <p className="o-release-sub" role="status">{v.old}</p>}
    </section>
  );
}

// The same words under the row that turns releases on, where the owner stands when he does.
export function ReleaseChecking({ className }) {
  const { status, fresh } = useRelease();
  return releaseChecking(status, fresh) ? <p className={className} role="status">{CHECKING}</p> : null;
}

// The line under the Now chip, on every tab, while one runs.
export function ReleaseLine() {
  const { status, fresh } = useRelease();
  const v = releaseLine(status, { fresh });
  if (v === null) return null;
  return <p className={`o-release-band${v.warn ? ' o-release-band-warn' : ''}`} id="o-release-line"><b>Release:</b> {v.text}{v.old ? ' (not read just now)' : ''}</p>;
}
