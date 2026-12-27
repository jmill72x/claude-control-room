// One project's desk ("single pane" build 37; NEXT §194): what it needs from the owner, what is
// coming, what got done this week, and its jobs. The cards are Needs you's own panel over this
// desk's half of the same list (Waiting.jsx, `desk`), so an answer here is the one given there.
// What is on a desk, and every word that isn't a card's, is lib/orbit/desks.js.
import { useEffect, useState } from 'react';
import { deskView, deskAsk, desksOf, NO_COMING, NO_DONE, NO_DESK } from '../lib/orbit/desks.js';
import { getFeed } from './feedApi.js';
import { deskHash } from '../lib/orbit/page.js';
import { approvalLine } from '../lib/orbit/question-run.js';
import { ApprovalLine } from './ApprovalLine.jsx';
import { Avatar } from './Avatar.jsx';
import { Waiting } from './Waiting.jsx';
import { Named } from './IdName.jsx';
import { OutsidePart } from './Outside.jsx';
import { useOutside } from './useOutside.js';
import { outsideOn } from '../lib/orbit/outside.js';
import { wantBox } from './chatBox.js';
import { outBox } from './chatDraft.js';
import './desks.css';

const Back = ({ onBack }) => (
  <a className="o-desk-back" href="#overview" onClick={onBack}>
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5" /><path d="m11 18-6-6 6-6" /></svg>
    Overview
  </a>
);

// A list that starts short: `first` of its rows, and a button for the rest.
function List({ title, rows, first, none, draw, note = null }) {
  const [all, setAll] = useState(false);
  const id = `o-desk-${title.toLowerCase().replace(/[^a-z]+/g, '-')}`;
  const shown = all ? rows : first;
  return (
    <section className="o-panel o-desk-part" aria-labelledby={id}>
      <h3 id={id} className="o-h2 o-h2-day">{title}{rows.length > 0 ? ` (${rows.length})` : ''}</h3>
      {note && <p className="o-note">{note}</p>}
      {rows.length === 0 ? !note && <p className="o-desk-none">{none}</p> : <ul className="o-desk-list">{shown.map(r => <li key={r.key ?? r.id}>{draw(r)}</li>)}</ul>}
      {rows.length > first.length && (
        <button type="button" className="o-btn o-btn-quiet o-more" aria-expanded={all} onClick={() => setAll(v => !v)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button>
      )}
    </section>
  );
}

function Ask({ name }) {
  const [full, setFull] = useState(false);
  const toChat = () => { wantBox(); window.location.hash = '#chat'; };
  return (
    <>
      <button type="button" className="o-btn" onClick={() => { if (outBox.put(deskAsk(name))) toChat(); else setFull(true); }}>Ask about this desk</button>
      {full && (
        <div className="o-desk-full" role="alert">
          <p>The message box has words of yours in it, so nothing was put there.</p>
          <button type="button" className="o-btn o-btn-quiet" onClick={toChat}>Open Chat</button>
        </div>
      )}
    </>
  );
}

// The Feed, read when a desk opens and when he comes back to the page: whether a job's owner said
// anything around its last run (desks.js, saidNothing), with when it was read. A read that fails,
// or a device that may not read it, leaves what was known, and with nothing known no job says so.
function useDeskFeed() {
  const [feed, setFeed] = useState(null);
  useEffect(() => {
    let over = false;
    const read = () => getFeed().then(body => { if (!over && body !== null && typeof body === 'object') setFeed({ ...body, readAt: Date.now() }); }, () => {});
    const back = () => { if (document.visibilityState === 'visible') read(); };
    read();
    document.addEventListener('visibilitychange', back);
    return () => { over = true; document.removeEventListener('visibilitychange', back); };
  }, []);
  return feed;
}

export function Desk({ desk, needs, payload, payloadAt, since, now, roster, board, filters, onOpenItem, onOpenLinked, onChanged, reminders, findings, answers, home, posts }) {
  const outside = useOutside();
  const feed = useDeskFeed();
  const view = deskView({ key: desk.at, needs, payload, board, roster, posts, now, feed });
  if (view.state !== 'ok') {
    const loading = view.state === 'loading';
    return (
      <main className="o-wrap o-main o-desk">
        <Back onBack={desk.onBack} />
        <section className="o-panel o-desk-none-here">
          <h2 id="o-desk" className="o-h2 o-h2-day">{loading ? 'Desk' : 'No desk here'}</h2>
          <p className="o-note">{loading ? board.error ?? 'Loading…' : NO_DESK}</p>
          {!loading && <ul className="o-desks-row o-desks-all">{desksOf(roster).map(d => <li key={d.key}><a className="o-desk-chip" href={deskHash(d.key)}><b dir="auto">{d.name}</b></a></li>)}</ul>}
        </section>
        <ApprovalLine text={approvalLine(needs.cards)} onShow={desk.toApprovals} />
      </main>
    );
  }
  const item = r => (
    <button type="button" className="o-desk-line" onClick={() => onOpenLinked(r.id)}>
      <span className={`o-desk-when${r.late ? ' o-desk-late' : ''}`}>{r.when}</span>
      <span className="o-desk-text" dir="auto"><Named text={r.title ?? r.text} flat files={false} />{r.waits && <em> For you</em>}</span>
    </button>
  );
  const plain = r => (
    <p className="o-desk-line">
      <span className={`o-desk-when${r.late ? ' o-desk-late' : ''}`}>{r.when}</span>
      <span className="o-desk-text" dir="auto">{r.title}{r.waits && <em> For you</em>}</span>
    </p>
  );
  const own = view.open && !view.rest;
  return (
    <main className="o-wrap o-main o-desk">
      <Back onBack={desk.onBack} />
      <div className="o-desk-head">
        {view.agent && <Avatar agent={view.agent} size={44} />}
        <div>
          <h2 id="o-desk" className="o-desk-name" dir="auto">{view.name}</h2>
          <p className="o-desk-who">{view.agent ? view.agent.name : 'What no other desk has'}</p>
        </div>
      </div>
      <Waiting needs={needs} desk={{ ...view, onApprovals: desk.toApprovals }} board={board} payload={payload} payloadAt={payloadAt} since={since} roster={roster} now={now} state={desk.state} setState={desk.setState}
        onOpenItem={onOpenItem} onChanged={onChanged} reminders={reminders} findings={findings} answers={answers} home={home} />
      <div className="o-desk-parts">
        {/* What the project says of itself, under the cards so that new words move none of their buttons. Its drafts are cards above. */}
        <OutsidePart groups={outsideOn(view.key, { outside, posts: null, now })} owner={view.key} posts={posts} roster={roster} />
        <List title="Coming up" rows={view.coming} first={view.comingFirst} none={NO_COMING} draw={r => (r.id === null ? plain(r) : item(r))} />
        <List title="Done this week" rows={view.done} first={view.doneFirst} none={NO_DONE} draw={item} />
        {(view.jobs.length > 0 || view.jobsNote) && (
          <List title={view.rest ? 'Other jobs' : 'Its jobs'} rows={view.jobs} first={view.jobsFirst} note={view.jobsNote}
            draw={j => <p className={`o-desk-job o-desk-job-${j.tone}`}><b>{j.name}</b><span>{j.words}</span></p>} />
        )}
      </div>
      <div className="o-desk-go">
        <a className="o-btn" href="#board" onClick={() => { filters.setPriority(null); filters.setOwner(own ? view.key : null); }}>{own ? 'Open its board' : 'Open the board'}</a>
        <Ask name={view.name} />
      </div>
    </main>
  );
}
