import { useState } from 'react';
import { allWords, DROPPED_SAYS, HEADING, owesMorning, owesView, SHOWN } from '../lib/orbit/owes.js';
import { useOwes } from './useOwes.js';
import { Net } from './Net.jsx';
import './owes.css';

// "Jarvis owes you" (lib/orbit/owes.js; docs/readme/jarvis-owes-you.md): what he said he would tell the
// owner, until it is delivered. It stands under Needs you, so that it can come, grow and go without moving
// an approval card's buttons. With nothing to show there is no list. Its one button only unfolds it. The
// labels are Jarvis's words, drawn as text.
function List({ now }) {
  const view = owesView(useOwes({ reads: true }), now);
  const [open, setOpen] = useState(false);
  if (view === null) return null;
  const rows = open ? view.rows : view.rows.slice(0, SHOWN);
  return (
    <section className="o-owes" aria-label={HEADING}>
      {view.rows.length > 0 && <h2 className="o-owes-head">{HEADING}</h2>}
      {rows.length > 0 && (
        <ul className="o-owes-rows">
          {rows.map(r => (
            <li key={r.id} className={r.late ? 'o-owes-late' : undefined}>
              <b><bdi>{r.label}</bdi></b>
              <span>{r.sub}</span>
            </li>
          ))}
        </ul>
      )}
      {!open && view.rows.length > SHOWN && <button type="button" className="o-owes-all" onClick={() => setOpen(true)}>{allWords(view.rows.length)}</button>}
      {view.dropped.length > 0 && (
        <div className="o-owes-dropped">
          <p>{DROPPED_SAYS}</p>
          <ul>{view.dropped.map(d => <li key={d.id}><bdi>{d.label}</bdi></li>)}</ul>
        </div>
      )}
    </section>
  );
}
export const Owes = props => <Net kind="strip" fallback={null}><List {...props} /></Net>;

// Its one line in This morning (Morning.jsx): how many were late before this morning and still are.
function Line({ now }) {
  const words = owesMorning(useOwes(), now);
  return words === null ? null : <p className="o-owes-morning">{words}</p>;
}
export const OwesMorning = props => <Net kind="strip" fallback={null}><Line {...props} /></Net>;
