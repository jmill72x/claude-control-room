import { useEffect, useRef, useState } from 'react';
import { boxValue, canRemind, dayTime, goesTo, isNight, lastAt, NIGHT_NOTE, NO_DEVICE, NOT_TOLD, pickedAt, pickProblem, quickTimes, reminderOf } from '../lib/orbit/reminders.js';
import './remind.css';

// Remind me (src/lib/orbit/reminders.js has the rules; board 54b42be4), on an open item's card on
// the Board and in Needs you. The first tap only opens the times. Each says its day and time, which
// is what is saved, and where the notification goes stands above them. Once set, the time shows
// here with Change and Remove. Nothing is sent to Jarvis, and the board is not changed.

// One whose time has come: Clear reminder takes it away, Remind me in 1 hour moves it. Both name the
// reminder: on a card that waits on his word a plain OK could be read as his OK to that. On a Needs
// you card they stand under the head, open or not. `onDone` is told when a tap went through.
export function RemindDue({ id, entry, reminders, now, plain, onDone }) {
  const { state } = reminders;
  const off = state.held;
  const hour = quickTimes(now).find(c => c.label === 'In 1 hour').at;
  const tap = async at => { if (await reminders.save(id, at)) onDone?.(); };
  return (
    <div className="o-remind o-remind-due" role="group" aria-label="Your reminder">
      <p className="o-remind-line">A reminder you set for {dayTime(entry.at)}</p>
      <div className="o-remind-row">
        <button type="button" className="o-btn o-btn-accent" disabled={off} onClick={() => tap(null)}>Clear reminder</button>
        <button type="button" className={`o-btn ${plain} o-remind-time o-remind-hour`} disabled={off} onClick={() => tap(hour)}><b>Remind me in 1 hour</b> <span>{dayTime(hour)}</span></button>
      </div>
      {!entry.told && !entry.trying && <p className="o-remind-note">{NOT_TOLD}</p>}
      {state.to.length === 0 && <p className="o-remind-note">{NO_DEVICE}</p>}
      {isNight(hour) && <p className="o-remind-note">{NIGHT_NOTE}</p>}
      {state.notes[id] && <p className="o-remind-note o-remind-bad" role="alert">{state.notes[id]}</p>}
    </div>
  );
}

function Times({ id, reminders, now, plain, onSaved }) {
  const { state } = reminders;
  const [value, setValue] = useState('');
  const off = state.held;
  const quick = quickTimes(now);
  const picked = pickedAt(value);
  const problem = pickProblem(picked, now);
  const tap = async at => { if (await reminders.save(id, at)) onSaved(); };
  return (
    <div className="o-remind-times" role="group" aria-label="When to remind you">
      <p className="o-remind-note">{goesTo(state)}</p>
      {quick.map(c => (
        <button key={c.label} type="button" className={`o-btn ${plain} o-remind-time o-remind-quick`} disabled={off} onClick={() => tap(c.at)}><b>{c.label}</b> <span>{dayTime(c.at)}</span></button>
      ))}
      <div className="o-remind-row">
        <input type="datetime-local" className="o-remind-pick" aria-label="Another day and time" min={boxValue(now)} max={boxValue(lastAt(now))} value={value} disabled={off} onChange={e => setValue(e.target.value)} />
        <button type="button" className={`o-btn ${plain}`} disabled={off || problem !== null} onClick={() => tap(picked)}>{problem === null ? `Set for ${dayTime(picked)}` : 'Set'}</button>
      </div>
      {value !== '' && problem !== null && <p className="o-remind-note o-remind-bad" role="status">{problem}</p>}
      {(problem === null ? isNight(picked) : quick.some(c => isNight(c.at))) && <p className="o-remind-note">{NIGHT_NOTE}</p>}
    </div>
  );
}

// `label` draws the Board's field name before it; `plain` is the look of a quiet button there.
export function RemindMe({ item, reminders, now, plain = 'o-btn-quiet', label = false }) {
  const [open, setOpen] = useState(false);
  const top = useRef(null);
  // What was tapped may be gone: the focus goes to the line that took its place.
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current || top.current === null) return;
    moved.current = false;
    if (document.activeElement === document.body) top.current.focus({ preventScroll: true });
  });
  const state = reminders?.state ?? null;
  if (!canRemind(state, item)) return null;
  const { id } = item;
  const entry = reminderOf(state, id, now);
  const off = state.held;
  const close = () => { moved.current = true; setOpen(false); };
  const name = label ? <span className="o-mono o-field-label">Reminder</span> : null;
  if (entry?.due) {
    return <div className="o-remind" ref={top} tabIndex={-1}>{name}<RemindDue id={id} entry={entry} reminders={reminders} now={now} plain={plain} onDone={close} /></div>;
  }
  return (
    <div className="o-remind" ref={top} tabIndex={-1}>
      <div className="o-field-row">
        {name}
        {entry && <span className="o-remind-line">{label ? '' : 'Reminder: '}{dayTime(entry.at)}</span>}
        <button type="button" className={`o-btn ${plain}`} aria-expanded={open} disabled={off} onClick={() => setOpen(v => !v)}>{open ? 'Cancel' : entry ? 'Change' : 'Remind me…'}</button>
        {entry && !open && <button type="button" className={`o-btn ${plain}`} disabled={off} onClick={async () => { if (await reminders.save(id, null)) close(); }}>Remove</button>}
      </div>
      {open && <Times id={id} reminders={reminders} now={now} plain={plain} onSaved={close} />}
      {state.notes[id] && <p className="o-remind-note o-remind-bad" role="alert">{state.notes[id]}</p>}
    </div>
  );
}
