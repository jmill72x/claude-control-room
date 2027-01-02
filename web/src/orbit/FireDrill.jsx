import { useTick } from '../hooks/useTick.js';
import { askTail, callOff, clearError, loadDrill, sayAnswer, startNow, useFireDrill } from './useFireDrill.js';
import { ANSWER_ELSEWHERE, INTRO, NOT_READY_HEAD, STEPS, STEPS_HEAD, TAIL_ASK, drillAsk, drillBar, drillNow, drillPhase, drillSection, mayAnswer, planOf } from '../lib/orbit/fire-drill.js';
import { RUNBOOK_LABEL, RUNBOOK_URL } from '../lib/orbit/runbook.js';
import './fire-drill.css';

// Fire drill ("single pane" build 33; src/lib/orbit/fire-drill.js has the words and the
// rules, useFireDrill.js what this page knows). Two places draw it: a section in Chat's
// settings, where a drill is started, and a band under the alert strip on every tab while
// one is planned, dark or waiting for its answers. Before the start the section says first
// what is not ready, then the three things to do while JarvisOS is dark; those three stay on
// the screen for the whole dark time, since the server can't be asked for them then.

// The buttons of the two places: the page's own, and the settings sheet's.
const SKINS = {
  page: { plain: 'o-btn', on: 'o-btn o-btn-solid', sub: 'o-drill-sub' },
  sheet: { plain: 'o-cbtn', on: 'o-cbtn o-cbtn-primary', sub: 'o-chat-sub' }
};

const Steps = () => <ol className="o-drill-list">{STEPS.map(s => <li key={s}>{s}</li>)}</ol>;

// One is planned, dark, or late.
function DrillNow({ view, id, may, skin, busy }) {
  const k = SKINS[skin];
  return (
    <div className="o-drill-now">
      <p className="o-drill-title">{view.title}</p>
      <p className="o-drill-line">{view.line}</p>
      {view.steps && <Steps />}
      {view.foot && <p className={k.sub}>{view.foot}</p>}
      {view.link && <p className="o-drill-line"><a className="o-drill-link" href={RUNBOOK_URL} target="_blank" rel="noopener noreferrer" aria-label={`${RUNBOOK_LABEL}, the run sheet (opens in a new tab)`}>{RUNBOOK_LABEL}<span aria-hidden="true"> ↗</span></a></p>}
      {view.cancel && may && id && <div className="o-drill-row"><button type="button" className={k.plain} disabled={busy !== null} onClick={() => callOff(id)}>Call it off</button></div>}
    </div>
  );
}

const YesNo = ({ ask, a, skin, busy, onSay }) => (
  <div className="o-drill-q" role="group" aria-label={ask}>
    <p className="o-drill-line">{ask}</p>
    <div className="o-drill-row">
      {['yes', 'no'].map(v => (
        <button key={v} type="button" className={a === v ? SKINS[skin].on : SKINS[skin].plain} aria-pressed={a === v} disabled={busy !== null} onClick={() => onSay(a === v ? null : v)}>{v === 'yes' ? 'Yes' : 'No'}</button>
      ))}
    </div>
  </div>
);

// Back: what reached him, each a tap on Yes or No. A tap on the chosen one takes it back.
function DrillQuestions({ ask, may, skin, busy, tail = true }) {
  const k = SKINS[skin];
  return (
    <div className="o-drill-ask">
      <p className="o-drill-title">{ask.title}</p>
      {ask.line && <p className={k.sub}>{ask.line}</p>}
      {ask.practice && <p className="o-drill-line">{ask.practice}</p>}
      {may ? ask.rows.map(r => <YesNo key={r.id} ask={r.ask} a={r.a} skin={skin} busy={busy} onSay={a => sayAnswer(ask.id, r.id, a)} />)
        : <p className="o-drill-line">{ANSWER_ELSEWHERE}</p>}
      {ask.soFar && <p className="o-drill-result" role="status">{ask.soFar}</p>}
      <p className={k.sub}>{ask.settles}</p>
      {tail && may && ask.tail && (
        <div className="o-drill-tail">
          <p className={k.sub}>{ask.tail.words}</p>
          {ask.tail.state === 'offer'
            ? <div className="o-drill-row"><button type="button" className={k.plain} disabled={busy !== null} onClick={() => askTail(ask.id)}>Send the test notification in 30 seconds</button></div>
            : <YesNo ask={TAIL_ASK} a={ask.tail.a} skin={skin} busy={busy} onSay={a => sayAnswer(ask.id, 'tail', a)} />}
        </div>
      )}
    </div>
  );
}

// The band on every tab. It takes the quiet band's box (.o-discord-off), whose colours the
// dark page already points at its own.
export function FireDrillBar({ now }) {
  const s = useFireDrill();
  // The page's clock steps every ten seconds on two of the tabs; the count to the dark needs one.
  const tick = useTick(1000);
  const bar = drillBar({ status: s.status, fresh: s.fresh, local: s.local, now: Math.max(now, tick) });
  if (!bar) return null;
  return (
    <section className="o-discord-off o-drill-bar" aria-labelledby="o-drill-bar-title">
      <div className="o-wrap o-drill-bar-inner">
        <h2 id="o-drill-bar-title" className="o-drill-kicker">Fire drill</h2>
        {bar.now && <DrillNow view={bar.now} id={bar.id} may={bar.may} skin="page" busy={s.busy} />}
        {bar.ask && <DrillQuestions ask={bar.ask} may={bar.may} skin="page" busy={s.busy} tail={false} />}
        {s.error && <p className="o-drill-error" role="alert">{s.error}</p>}
      </div>
    </section>
  );
}

// The section in Chat's settings.
export function FireDrill({ now }) {
  const s = useFireDrill();
  const phase = drillPhase({ status: s.status, fresh: s.fresh, local: s.local, now });
  const view = phase === 'idle' ? drillSection(s.status) : null;
  const plan = (s.fresh ? planOf(s.status) : null) ?? s.local;
  const going = phase === 'planned' || phase === 'dark' || phase === 'late' ? drillNow({ phase, plan, now }) : null;
  const ask = phase === 'questions' ? drillAsk(s.status.last) : null;
  const may = s.status?.approver === true;
  return (
    <section className="o-drill" aria-labelledby="o-drill-title">
      <h3 id="o-drill-title" className="o-chat-label">Fire drill</h3>
      <p className="o-chat-sub">{INTRO}</p>
      {phase === 'none' && !s.asked && <p className="o-chat-sub">Checking…</p>}
      {phase === 'none' && s.asked && (
        <>
          <p className="o-chat-sub">JarvisOS did not answer.</p>
          <div className="o-drill-row"><button type="button" className="o-cbtn" onClick={() => { clearError(); loadDrill(); }}>Look again</button></div>
        </>
      )}
      {going && <div className="o-drill-box"><DrillNow view={going} id={plan?.id ?? null} may={may} skin="sheet" busy={s.busy} /></div>}
      {ask && <div className="o-drill-box"><DrillQuestions ask={ask} may={mayAnswer(s.status)} skin="sheet" busy={s.busy} /></div>}
      {view && (
        <>
          {view.notReady.length > 0 ? (
            <div className="o-drill-box" role="group" aria-label="Not ready yet">
              <p className="o-drill-line">{NOT_READY_HEAD}</p>
              <ul className="o-drill-list">{view.notReady.map(line => <li key={line}>{line}</li>)}</ul>
            </div>
          ) : <p className="o-drill-line">{view.ready}</p>}
          <p className="o-drill-line">{STEPS_HEAD}</p>
          <Steps />
          <p className="o-chat-sub">{view.when}</p>
          {view.runs && <p className="o-chat-sub">{view.runs}</p>}
          {view.off && <p className="o-drill-line" role="status">{view.off}</p>}
          {view.no && <p className="o-chat-sub">{view.no}</p>}
          {!view.no && view.hold && <p className="o-drill-line">{view.hold}</p>}
          {view.can && <div className="o-drill-row"><button type="button" className="o-cbtn o-cbtn-deny" disabled={s.busy !== null} onClick={() => startNow(view.knowing)}>{s.busy === 'start' ? 'Waiting for Face ID…' : view.go}</button></div>}
          {view.last && (
            <div className="o-drill-last">
              <p className="o-drill-result">{view.last.words}</p>
              <p className="o-chat-sub">{view.last.told}</p>
            </div>
          )}
        </>
      )}
      {s.error && <p className="o-chat-card-error" role="alert">{s.error}</p>}
    </section>
  );
}
