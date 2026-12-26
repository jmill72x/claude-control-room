import { useId } from 'react';
import { shownPieces, LOOK_AGAIN, GO_IF_FITS, SHOW_CHANGE } from '../lib/orbit/findings.js';
import { REF_TEXT_MAX } from '../lib/orbit/ask-about.js';
import { STILL_ASKS } from '../lib/orbit/answers.js';

// What Jarvis found, in the open card of a failed job or a service that is down
// (src/lib/orbit/findings.js; board 72f95f18): when he was told, or why he was not; his
// reply, as text only, each character that shows as nothing drawn as its marker; Go ahead,
// only for a reply in its three lines; and a box for words, once he was told. A finding about
// an earlier failure offers Look again instead, and once his new reply is overtaken as well, a
// Go ahead that has him check first (board d6cc41df). When any of that changes while the card
// is open, a line right above the buttons says so (view.reworded) and none of them sends until
// he taps "Show what changed", as on an answer card (AnswerBox.jsx); `onShowWords` puts the
// finding, `top`, before him.
const Shown = ({ text }) => shownPieces(text).map((p, i) => (p.hidden ? <mark key={i} className="o-find-hidden">{p.text}</mark> : <span key={i}>{p.text}</span>));

const LABELS = [['broke', 'What broke'], ['checked', 'What he checked'], ['would', 'What he would do']];

export function Finding({ view, alertKey, title, findings, top, onShowWords }) {
  const boxId = useId();
  const off = view.busy || view.hold;
  return (
    <div className="o-answer o-find" ref={top} tabIndex={-1}>
      <p className="o-answer-line" role="status">{view.told ? view.toldLine : view.line}</p>
      {view.more && <p className="o-answer-note">{view.more}</p>}
      {view.stale && <p className="o-answer-note o-answer-note-bad">The last read failed, so this may be out of date.</p>}
      {view.earlier && <p className="o-answer-note o-answer-note-bad">{view.earlier}</p>}
      {view.answered && <h3 className="o-mono o-wcard-h">{view.answered}</h3>}
      {view.lines && (
        <dl className="o-find-lines">
          {LABELS.map(([k, label]) => <div key={k} className="o-find-line"><dt>{label}</dt><dd dir="auto"><Shown text={view.lines[k]} /></dd></div>)}
        </dl>
      )}
      {view.text !== null && view.text !== undefined && <div className="o-answer-words o-find-whole" dir="auto" tabIndex={0} role="group" aria-label="Jarvis's reply"><Shown text={view.text} /></div>}
      {view.files && <p className="o-answer-note">{view.files}</p>}
      {view.shared && <p className="o-answer-note o-answer-note-bad">{view.shared}</p>}
      {view.undated && <p className="o-answer-note o-answer-note-bad">{view.undated}</p>}
      {view.told && !view.answered && !view.asking && <p className="o-answer-note">No reply yet.</p>}
      {view.asking && <p className="o-answer-note o-answer-note-bad" role="status">{view.asking}</p>}
      {view.said && <div className="o-answer-said"><span className="o-answer-note o-answer-note-bad">{view.said}</span>{view.saidWords && <div className="o-answer-words" dir="auto">{view.saidWords}</div>}</div>}
      {view.went && <div className="o-answer-said"><span className="o-answer-note o-answer-note-bad">{view.went}</span>{view.wentWords && <div className="o-answer-words" dir="auto">{view.wentWords}</div>}</div>}
      {view.box && (
        <>
          <label className="o-mono o-wcard-h" htmlFor={boxId}>Tell Jarvis</label>
          <textarea id={boxId} className="o-answer-text" rows={2} maxLength={REF_TEXT_MAX} dir="auto" autoCapitalize="sentences"
            placeholder="Type, or dictate with the keyboard's mic" value={view.draft} disabled={view.busy}
            onChange={e => findings.setDraft(alertKey, e.target.value, title)} />
          {view.reworded && (
            <div className="o-answer-kept o-answer-new" role="alert">
              <span className="o-answer-note o-answer-note-bad">{view.reworded}</span>
              <button type="button" className="o-btn o-answer-plain" onClick={() => { findings.hold(alertKey); onShowWords(); }}>{SHOW_CHANGE}</button>
            </div>
          )}
          <div className="o-answer-buttons" role="group" aria-label="Answer Jarvis">
            {view.offer && <button type="button" className="o-btn o-btn-accent" disabled={off} onClick={() => findings.send(alertKey, { kind: 'go', title })}>Go ahead</button>}
            {view.again && <button type="button" className="o-btn o-btn-accent" disabled={off} onClick={() => findings.send(alertKey, { kind: 'look', title })}>{LOOK_AGAIN}</button>}
            {view.check && <button type="button" className="o-btn o-answer-plain" disabled={off} onClick={() => findings.send(alertKey, { kind: 'check', title })}>{GO_IF_FITS}</button>}
            <button type="button" className={`o-btn ${view.offer || view.again ? 'o-answer-plain' : 'o-btn-accent'}`} disabled={!view.canSend} onClick={() => findings.send(alertKey, { title })}>{view.busy ? 'Sending…' : 'Send'}</button>
          </div>
        </>
      )}
      {view.note && (
        <div className="o-answer-kept" role="alert">
          <span className="o-answer-note o-answer-note-bad">{view.note.text}</span>
          {view.note.action && <button type="button" className="o-btn o-answer-plain" disabled={off} onClick={() => findings.send(alertKey, { confirmed: true, title })}>{view.note.action}</button>}
          {view.unsent && <button type="button" className="o-btn o-answer-plain" disabled={view.busy} onClick={() => findings.discard(alertKey)}>Discard</button>}
        </div>
      )}
      {view.offer && !view.note && <p className="o-answer-note">Go ahead covers only what he would do, above, and sends at once with anything you typed. {STILL_ASKS}</p>}
      {view.again && !view.note && <p className="o-answer-note">Look again asks Jarvis to look at the newest failure and reply here. It approves nothing, and what you typed stays in the box.</p>}
      {view.noCheck && <p className="o-answer-note">{view.noCheck}</p>}
      {view.noLook && <p className="o-answer-note">{view.noLook}</p>}
      {view.nextLook && <p className="o-answer-note">{view.nextLook}</p>}
      {view.check && !view.note && <p className="o-answer-note">{GO_IF_FITS}: he looks at the newest failure first, and does what he would do, above, only if the cause is the same and it still fits. It sends at once with anything you typed. {STILL_ASKS}</p>}
      {view.chat && <div className="o-answer-buttons"><a className="o-btn o-answer-plain" href="#chat">Tell him in the Chat tab</a></div>}
    </div>
  );
}

// What was typed, or tapped and not sent, for a failure whose card has left the list.
export function LostFindings({ lost, onDiscard }) {
  if (!lost.length) return null;
  return (
    <div className="o-answer-gone" role="alert">
      {lost.map(l => (
        <div key={l.key} className="o-answer-kept">
          <span className="o-answer-note o-answer-note-bad">{l.title ? <><b>{l.title}</b>: </> : null}{l.note}</span>
          {l.text && <div className="o-answer-words" dir="auto">{l.text}</div>}
          <span className="o-answer-gone-actions">
            <a className="o-btn o-answer-plain" href="#chat">Open the Chat tab</a>
            <button type="button" className="o-btn o-answer-plain" onClick={() => onDiscard(l.key)}>Discard</button>
          </span>
        </div>
      ))}
    </div>
  );
}
