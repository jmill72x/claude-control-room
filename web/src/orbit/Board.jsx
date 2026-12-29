import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTick } from '../hooks/useTick.js';
import { localToday } from '../lib/due.js';
import {
  PRIORITIES, TITLE_MAX, TAG_MAX, tagProblem, existingTag, cardTitle, cardDetail, editDraft, leftOver, newItem, withPriority, withDue, areaOptions,
  isMarked, withoutMarker, MARKED_NOTE,
  ownerOf, agentOf, ownerChips, boardView, priorityFilters, moves, dueLook, showingLine,
  archiveView, archiveKeys, archivedLine, archiveNote, notInArchive, addedLine, joinArchivePage, ARCHIVE_SHOWN
} from '../lib/orbit/board.js';
import { agentColors } from '../lib/orbit/page.js';
import { Avatar } from './Avatar.jsx';
import { askItem } from '../lib/orbit/ask-about.js';
import { AskButton } from './AskAbout.jsx';
import { reminderOf, WENT_LINE } from '../lib/orbit/reminders.js';
import { RemindMe } from './RemindMe.jsx';
import { Bell } from './Bell.jsx';
import { SETTLE_MS, asks, moreMark, opening } from '../lib/orbit/plain-words.js';
import { ItemWords } from './PlainWords.jsx';
import { Named, Question } from './IdName.jsx';
import { askTexts } from '../lib/orbit/id-names.js';
import { AskHere } from './AskHere.jsx';
import { BOARD_ASKS, askCard } from '../lib/orbit/ask-here.js';
import { BoardMoved, MovedTags } from './BoardMoved.jsx';
import { useBoardMoved } from './useBoardMoved.js';
import { ShortDoing } from './ShortDoing.js';
import './short-doing.css';
import { useShortDoing } from './useShortDoing.js';
import { keptOf } from '../lib/orbit/short-doing.js';
import { CUT, addedIn } from '../lib/orbit/board-moved.js';
import { EditText, LeftOver } from './EditText.jsx';
import { useDrafts } from './useDrafts.js';
import { useHeld } from './useLeaving.js';
import { NO_ANSWERS } from '../lib/orbit/answers.js';
import { newId, fetchArchive } from './useBoard.js';

const BAR = { P0: '#FF6B5C', P1: '#FF7A45', P2: '#F8F7F3', P3: '#A9B4CB', none: 'rgba(248, 247, 243, 0.3)' };
const BAR_LABEL = { P0: 'P0', P1: 'P1', P2: 'P2', P3: 'P3', none: 'no priority' };

// ---- the band under the title, on the Board tab ----

export function BoardBand({ board, roster, totals, filters }) {
  const chips = ownerChips(board.todos, roster);
  const parts = Object.entries(totals.byPriority).filter(([, n]) => n > 0);
  return (
    <div className="o-boardband">
      <div className="o-bb-counts">
        <div className="o-bb-open">
          <span className="o-bb-big">{board.loaded ? totals.open : '—'}</span>
          <h2 className="o-mono o-eyebrow-night o-bb-label">Open on<br />the board</h2>
        </div>
        <div className="o-pri-bar" aria-hidden="true">
          {parts.map(([p, n]) => <span key={p} style={{ width: `${(n / Math.max(totals.open, 1)) * 100}%`, background: BAR[p] }} />)}
        </div>
        <div className="o-bb-legend">
          {parts.map(([p, n]) => <span key={p}><b>{n}</b> {BAR_LABEL[p]}</span>)}
          <span><b>{totals.doing}</b> doing</span>
          <span><b>{totals.done}</b> done</span>
        </div>
      </div>
      <div role="group" aria-label="Show one owner's items" className="o-bb-owners">
        <span className="o-mono o-eyebrow-night">By owner · tap one to see only theirs</span>
        {chips.length === 0
          ? <span className="o-sub-night">{roster.agents.length === 0 ? 'Owners appear once config.json has a roster.' : 'No open item has an owner yet.'}</span>
          : (
            <div className="o-owner-chips">
              {chips.map(c => {
                const on = filters.owner === c.key;
                return (
                  <button key={c.key} type="button" aria-pressed={on} className="o-owner-chip"
                    style={{ borderColor: on ? agentColors(c.index).night : 'transparent' }}
                    onClick={() => filters.setOwner(on ? null : c.key)}>
                    <Avatar agent={c} size={40} tone="night" />
                    <span className="o-owner-text">
                      <span className="o-owner-name">{c.name}</span>
                      <span className="o-mono o-owner-n">{c.open} open</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
      </div>
    </div>
  );
}

// ---- one card ----

const domId = (prefix, id) => `${prefix}-${String(id).replace(/[^A-Za-z0-9_-]/g, '_')}`;

function Chip({ on, onClick, children, label }) {
  return <button type="button" aria-pressed={on} aria-label={label} className={`o-mono o-chip${on ? ' o-chip-on' : ''}`} onClick={onClick}>{children}</button>;
}

// `moved`: what changed of it since he last looked (useBoardMoved.js), or null; `tagged`: it is one of
// the cards shown for that, and says so. `draft`: its Edit text form, null when not editing (EditText.jsx).
function Card({ item, roster, today, open, onToggle, items, update, standalone = false, where, reminders = null, answers = null, now, went = false, moved = null, tagged = false, draft, setDraft }) {
  const title = cardTitle(item);
  const detail = cardDetail(item);
  const agent = agentOf(ownerOf(item, roster), roster);
  const due = dueLook(item, today);
  const pri = PRIORITIES.includes(item.priority) ? item.priority : null;
  const done = item.lane === 'done';
  const marked = isMarked(item);
  const bodyId = domId(`${where}-body`, item.id);
  const dueId = domId(`${where}-due`, item.id);
  // Ask Jarvis (AskAbout.jsx): on every open card, one with an answer box in Needs you too.
  const ask = open ? askItem(item) : null;
  // Its title and its words are read with the question in it, so they are compared with it.
  const asked = open && BOARD_ASKS && answers?.state.can === true ? askCard(item) : null;
  const added = moved !== null && (open || tagged) ? addedIn(item, detail, moved.from) : null;

  const head = (
    <>
      <Avatar agent={agent} fallback={item.tag} size={32} />
      <span className="o-card-main">
        <span className="o-card-top">
          <span className="o-card-title">{title.text ? <Named text={title.text} flat files={false} /> : '(no text)'}</span>
          <span className={`o-mono o-pri o-pri-${pri ?? 'none'}`} title={pri ? `Priority ${pri}` : 'No priority'}>{pri ?? '–'}</span>
        </span>
        {!open && detail && (added === null
          ? <span className="o-card-snippet"><Named text={asks(item) ? detail : opening(detail)} flat files={!asks(item)} /></span>
          : <span className="o-card-snippet">{added > 0 && CUT}<mark className="o-moved-new"><Named text={detail.slice(added)} flat files={!asks(item)} /></mark></span>)}
        <span className="o-card-meta">
          {moved !== null && tagged && <MovedTags moved={moved} />}
          <span className="o-mono o-card-tag">{item.tag || 'No area'}</span>
          {!open && moreMark(item, detail) && <span className="o-mono o-card-notes">{moreMark(item, detail)}</span>}
          {marked && <span className="o-mono o-card-marked">For agents</span>}
          {due && <span className={`o-mono o-due o-due-${due.tone}`} title={due.title}>{due.label}</span>}
        </span>
      </span>
    </>
  );

  return (
    <Question texts={asked ? askTexts(title.text, asked, [detail]) : []}><article className={`o-card${done ? ' o-card-done' : ''}${open ? ' o-card-open' : ''}`}>
      {standalone
        ? <div className="o-card-head">{head}</div>
        : <button type="button" className="o-card-head" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>{head}</button>}
      {open && (
        <div className="o-card-body" id={bodyId}>
          <ItemWords item={item} detail={detail} now={now} added={added} />
          {/* Its question and the answer box, when it asks him (AskHere.jsx): Needs you's own desk. */}
          {BOARD_ASKS && answers && <AskHere id={item.id} item={item} answers={answers} now={now} />}
          <span className="o-card-owner">{agent ? agent.name : 'No owner'} · {item.tag || 'No area'} · {done ? 'Done' : item.lane === 'doing' ? 'Doing' : 'Ideas'}{addedLine(item) ? ` · ${addedLine(item)}` : ''}</span>
          {/* A marked item (Run B): the server takes only an unmark, a move to Done or an
              ask from the page, and says "unmark it first" for anything else. */}
          {marked && (
            <div className="o-field-row">
              <span className="o-note">{MARKED_NOTE}</span>
              <button type="button" className="o-btn o-btn-quiet" onClick={() => update(item.id, t => (isMarked(t) ? withoutMarker(t) : null))}>Unmark</button>
            </div>
          )}
          <div role="group" aria-label="Priority" className="o-field-row">
            <span className="o-mono o-field-label">Priority</span>
            {[...PRIORITIES, 'none'].map(p => (
              <Chip key={p} on={(pri ?? 'none') === p} label={p === 'none' ? 'No priority' : undefined}
                onClick={() => update(item.id, t => ((PRIORITIES.includes(t.priority) ? t.priority : 'none') === p ? null : withPriority(t, p)))}>
                {p === 'none' ? 'None' : p}
              </Chip>
            ))}
          </div>
          <div className="o-field-row">
            <label htmlFor={dueId} className="o-mono o-field-label">Due</label>
            {/* Saved when the field is left, not on each change: typing a year
                digit by digit would otherwise save four dates. */}
            <input id={dueId} key={item.due ?? ''} type="date" className="o-input o-input-date" defaultValue={item.due ?? ''}
              onBlur={e => { const v = e.target.value; if (v !== (item.due ?? '')) update(item.id, t => withDue(t, v)); }}
              onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
            {item.due && <button type="button" className="o-btn o-btn-quiet" onClick={() => update(item.id, t => withDue(t, ''))}>Clear</button>}
          </div>
          {went && (done || reminderOf(reminders?.state, item.id, now) === null) && <p className="o-note" role="status">{WENT_LINE}</p>}
          {/* A due date sends nothing; this does (RemindMe.jsx). It is no part of the item. */}
          <RemindMe item={item} reminders={reminders} now={now} label />
          <Bell kind="item" refId={item.id} about="this item" offer={!done} label />
          {draft && (
            <EditText item={item} items={items} draft={draft} setDraft={setDraft} update={update} dom={part => domId(`${where}-${part}`, item.id)}
              placeholder={title.fallback ? title.text : 'A short title'} />
          )}
          <div className="o-actions">
            {moves(item.lane).map(m => (
              <button key={m.label} type="button" className={`o-btn ${m.main ? 'o-btn-solid' : 'o-btn-quiet'}`}
                onClick={() => update(item.id, t => (t.lane === m.to ? null : { ...t, lane: m.to }))}>{m.label}</button>
            ))}
            {!draft && <button type="button" className="o-btn o-btn-quiet" onClick={() => setDraft(editDraft(item))}>Edit text</button>}
            {!draft && ask && <AskButton about={ask} className="o-btn o-btn-quiet" />}
          </div>
        </div>
      )}
    </article></Question>
  );
}

// ---- an archived item (board 17924110): read-only, with Bring back ----

function ArchivedCard({ item, bodyId, roster, open, onToggle, onBringBack, now, standalone = false }) {
  const [busy, setBusy] = useState(false);
  const ask = open ? askItem(item, { archived: true }) : null;
  const title = cardTitle(item);
  const detail = cardDetail(item);
  const agent = agentOf(ownerOf(item, roster), roster);
  const back = async () => {
    setBusy(true);
    await onBringBack(item.id);
    setBusy(false);
  };
  const head = (
    <>
      <Avatar agent={agent} fallback={item.tag} size={32} />
      <span className="o-card-main">
        <span className="o-card-top"><span className="o-card-title">{title.text ? <Named text={title.text} flat files={false} /> : '(no text)'}</span></span>
        <span className="o-card-meta">
          <span className="o-mono o-card-tag">{item.tag || 'No area'}</span>
          <span className="o-mono o-card-tag">{archivedLine(item)}</span>
          {isMarked(item) && <span className="o-mono o-card-marked">For agents</span>}
        </span>
      </span>
    </>
  );
  return (
    <article className={`o-card o-card-done${open ? ' o-card-open' : ''}`}>
      {standalone
        ? <div className="o-card-head">{head}</div>
        : <button type="button" className="o-card-head" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>{head}</button>}
      {open && (
        <div className="o-card-body" id={bodyId}>
          <ItemWords item={item} detail={detail} now={now} />
          <span className="o-card-owner">{agent ? agent.name : 'No owner'} · {item.tag || 'No area'}{addedLine(item) ? ` · ${addedLine(item)}` : ''}</span>
          <div className="o-actions">
            <button type="button" className="o-btn o-btn-quiet" disabled={busy} onClick={back}>Bring back to Done</button>
            {ask && <AskButton about={ask} className="o-btn o-btn-quiet" />}
          </div>
        </div>
      )}
    </article>
  );
}

// The item an address names when the board does not hold it, or when the address asks for the
// archive's copy: read from the archive by its id (GET /api/todos/archive?id=). `onBoard` is
// the board's own card for that id, shown when the archive has none.
function FocusArchived({ id, board, roster, onBoard, onBack, now }) {
  const [{ items, error }, setState] = useState({ items: null, error: null });
  useEffect(() => {
    let live = true;
    fetchArchive({ id }).then(got => { if (live) setState({ items: got.items, error: null }); }, e => { if (live) setState({ items: null, error: e.message }); });
    return () => { live = false; };
  }, [id]);
  if (items === null && error === null) return <p className="o-note" role="status">Looking in the archive…</p>;
  if (items?.length > 0) {
    const bringBack = async () => { if (await board.bringBack([id])) onBack(id); };
    return items.map((t, i) => <ArchivedCard key={i} item={t} bodyId={`focus-archived-${i}`} roster={roster} open standalone now={now} onBringBack={bringBack} />);
  }
  const note = notInArchive({ error, onBoard: onBoard !== null });
  return (
    <>
      {note && <p className="o-note" role={error ? 'alert' : undefined}>{note}</p>}
      {onBoard}
    </>
  );
}

// The Done lane's archive, read when it is opened (GET /api/todos/archive).
function ArchivePanel({ board, roster, onClose, onBack, now }) {
  const [state, setState] = useState({ loading: true, error: null, days: null, total: 0, items: [] });
  const [openId, setOpenId] = useState(null);
  const [note, setNote] = useState(null);
  // The first `count` items (at least a page), again: on open and after a Bring back.
  const load = async (count = ARCHIVE_SHOWN) => {
    try {
      const got = await fetchArchive({ offset: 0, limit: Math.min(200, Math.max(ARCHIVE_SHOWN, count)) });
      setState({ loading: false, error: null, ...got });
    } catch (e) {
      setState(s => ({ ...s, loading: false, error: `Could not load the archive: ${e.message}` }));
    }
  };
  // The next page, added to what is shown; read again from the start if the archive
  // changed in between (joinArchivePage), so nothing repeats or goes missing.
  const more = async () => {
    try {
      const got = await fetchArchive({ offset: state.items.length, limit: ARCHIVE_SHOWN });
      const joined = joinArchivePage(state.items, got, state.total);
      if (joined.reload) return load(state.items.length + ARCHIVE_SHOWN);
      setState(s => ({ ...s, error: null, days: got.days, total: got.total, items: joined.items }));
    } catch (e) {
      setState(s => ({ ...s, error: `Could not load more of the archive: ${e.message}` }));
    }
  };
  useEffect(() => { load(); }, []);
  const view = archiveView(state.items, { total: state.total });
  // Per copy, not per id (board 2362078d): see archiveKeys.
  const keys = archiveKeys(view.shown);
  const bringBack = async id => {
    const ok = await board.bringBack([id]);
    if (ok) {
      setNote('Back on the board, in Done: it is shown at the top of the tab.');
      setOpenId(null);
      onBack(id);
      await load(state.items.length);
    }
  };
  return (
    <section aria-labelledby="o-archive" className="o-lane o-archive">
      <div className="o-lane-head">
        <h3 id="o-archive" className="o-mono o-lane-title">Archived</h3>
        <span className="o-mono o-lane-count">{state.loading ? '…' : view.total}</span>
        <button type="button" className="o-btn o-btn-quiet" onClick={onClose}>Hide</button>
      </div>
      {state.loading
        ? <span className="o-lane-empty">Loading the archive…</span>
        : state.error
          ? <span className="o-lane-empty" role="alert">{state.error}</span>
          : <span className="o-lane-note">{archiveNote(state.days, view.total)}</span>}
      {note && <span className="o-lane-note" role="status">{note}</span>}
      {view.shown.map((t, i) => (
        // The body's DOM id goes by position: an id cleaned for the DOM can clash ("a b", "a_b").
        <ArchivedCard key={keys[i]} item={t} bodyId={`archive-body-${i}`} roster={roster} now={now} open={openId === keys[i]}
          onToggle={() => setOpenId(k => (k === keys[i] ? null : keys[i]))} onBringBack={bringBack} />
      ))}
      {view.more && (
        <button type="button" className="o-btn o-btn-quiet o-more" onClick={more}>
          {`Show ${Math.min(ARCHIVE_SHOWN, view.total - view.shown.length)} more of ${view.total}`}
        </button>
      )}
    </section>
  );
}

// ---- the New item form ----

// The Area list's "Other…" choice: a value no tag can have (areaOptions trims every
// tag, so none starts with a space).
const OTHER_AREA = ' other';

function NewItemForm({ areas, items, onAdd, onCancel }) {
  const [f, setF] = useState(() => ({ title: '', detail: '', tag: areas[0] ?? '', newTag: '', priority: 'P2', due: '', lane: 'idea' }));
  const [busy, setBusy] = useState(false);
  const other = f.tag === OTHER_AREA;
  // A typed tag is checked as the server checks one; the message shows once something is typed.
  const tagWhy = other ? tagProblem(f.newTag) : null;
  const joins = other && !tagWhy ? existingTag(items, f.newTag) : null;
  const empty = !f.title.trim();
  const set = key => e => { const v = e.target.value; setF(prev => ({ ...prev, [key]: v })); };
  const pick = (key, v) => () => setF(prev => ({ ...prev, [key]: v }));
  const submit = async e => {
    e.preventDefault();
    if (empty || busy || tagWhy) return;
    setBusy(true);
    const { newTag, ...form } = f;
    await onAdd(other ? { ...form, tag: newTag.trim() } : form);
    setBusy(false);
  };
  return (
    <section aria-labelledby="o-new" className="o-panel o-form">
      <form onSubmit={submit} className="o-form-inner">
        <h2 id="o-new" className="o-h2 o-h2-day">New item</h2>
        <div className="o-form-grid">
          <div className="o-field">
            <label htmlFor="o-new-title" className="o-mono o-field-label">Title</label>
            <input id="o-new-title" className="o-input" value={f.title} onChange={set('title')} maxLength={TITLE_MAX} placeholder="What needs doing" />
          </div>
          <div className="o-field">
            <label htmlFor="o-new-tag" className="o-mono o-field-label">Area</label>
            <select id="o-new-tag" className="o-input" value={f.tag} onChange={set('tag')}>
              {areas.length === 0 && <option value="">No area</option>}
              {areas.map(a => <option key={a} value={a}>{a}</option>)}
              <option value={OTHER_AREA}>Other…</option>
            </select>
            {other && (
              <>
                <label htmlFor="o-new-tag-other" className="o-mono o-field-label">New area</label>
                <input id="o-new-tag-other" className="o-input" value={f.newTag} onChange={set('newTag')} maxLength={TAG_MAX}
                  placeholder="Name it" autoComplete="off" autoCapitalize="words" enterKeyHint="done" autoFocus
                  aria-invalid={Boolean(tagWhy && f.newTag)} aria-describedby="o-new-tag-note" />
                <span id="o-new-tag-note" className={`o-field-note${tagWhy && f.newTag ? ' o-field-note-bad' : ''}`} aria-live="polite">
                  {!f.newTag ? `Type a name, up to ${TAG_MAX} characters.` : tagWhy ?? (joins ? `Joins ${joins}, already on the board.` : 'A new area.')}
                </span>
              </>
            )}
          </div>
          <div className="o-field o-field-wide">
            <label htmlFor="o-new-detail" className="o-mono o-field-label">Detail</label>
            <textarea id="o-new-detail" className="o-input o-textarea" rows={2} value={f.detail} onChange={set('detail')} placeholder="Optional" />
          </div>
          <div role="group" aria-label="Priority" className="o-field-row">
            <span className="o-mono o-field-label">Priority</span>
            {PRIORITIES.map(p => <Chip key={p} on={f.priority === p} onClick={pick('priority', p)}>{p}</Chip>)}
          </div>
          <div className="o-field-row">
            <label htmlFor="o-new-due" className="o-mono o-field-label">Due</label>
            <input id="o-new-due" type="date" className="o-input o-input-date" value={f.due} onChange={set('due')} />
            {f.due && <button type="button" className="o-btn o-btn-quiet" onClick={pick('due', '')}>Clear</button>}
          </div>
          <div role="group" aria-label="Lane" className="o-field-row">
            <span className="o-mono o-field-label">Lane</span>
            <Chip on={f.lane === 'idea'} onClick={pick('lane', 'idea')}>Ideas</Chip>
            <Chip on={f.lane === 'doing'} onClick={pick('lane', 'doing')}>Doing</Chip>
          </div>
        </div>
        <div className="o-actions">
          <button type="submit" className="o-btn o-btn-accent" disabled={empty || busy || Boolean(tagWhy)}>Add to the board</button>
          <button type="button" className="o-btn o-btn-quiet" onClick={onCancel}>Cancel</button>
        </div>
      </form>
    </section>
  );
}

// ---- the tab ----

// What the focus box says about the item the board was opened on.
// `back`: brought back from the archive (board 17924110). It returns to Done with its
// old doneAt, so it would sit below the eight the lane shows; the box shows it instead.
const FOCUS_TITLES = { added: 'Just added', waiting: 'From Waiting on you', link: 'Linked item', back: 'Back from the archive', find: 'From Find', archived: 'From the archive', named: 'Linked item' };

function Lane({ id, title, count, children, empty, footer, mark = '' }) {
  return (
    <section aria-labelledby={id} className={`o-lane${mark}`}>
      <div className="o-lane-head">
        <h3 id={id} className="o-mono o-lane-title">{title}</h3>
        <span className="o-mono o-lane-count">{count}</span>
      </div>
      {children}
      {empty && <span className="o-lane-empty">Nothing here with these filters.</span>}
      {footer}
    </section>
  );
}

export function BoardTab({ board, roster, filters, focus, focusWhy, focusFrom, archived, onResults, onOpen, onCloseFocus, reminders = null, answers = null, now = null }) {
  const today = localToday(new Date(useTick(60 * 1000)));
  const [openId, setOpenId] = useState(null);
  const [form, setForm] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const items = board.todos;
  const moved = useBoardMoved({ board, desk: answers?.state ?? NO_ANSWERS });
  const view = boardView(items, { owner: filters.owner, priority: filters.priority, sort: filters.sort, ideasAll: filters.ideasAll, roster, only: moved.only });
  const areas = areaOptions(items);
  const lead = roster.agents[0] ?? null;
  const focusItem = focus ? items.find(t => String(t.id) === focus) : null;
  // Opened by its address, as by a tap on its head (onToggle, below): he has its question before him, with
  // any new words (AskHere.jsx). Not when the card is only drawn anew.
  const holdAnswer = answers?.hold ?? null;
  useLayoutEffect(() => { if (focus && !archived) holdAnswer?.(focus); }, [focus, archived, holdAnswer]);
  // An item Find or its name in a text opened, or an archived one opened from Your answers at the
  // end of a long page, comes into view under the pinned tabs, and its heading is read out.
  const focusBox = useRef(null);
  const focusHead = useRef(null);
  const found = focusWhy === 'find' || focusWhy === 'archived' || focusWhy === 'named' ? focusFrom : null;
  useEffect(() => {
    if (found === null || !focusBox.current) return;
    focusBox.current.scrollIntoView({ block: 'start' });
    focusHead.current.focus({ preventScroll: true });
  }, [found]);

  // Change one item; `change` returns the new item, or null for no change. Marked done, its reminder
  // goes at the server's next look at the board, and does not come back when it is opened again: so
  // that look is asked for at once, and the card says it (`went`, for as long as this tab is open).
  // One opened again before that look has its reminder still: then nothing went, and nothing is said.
  const [went, setWent] = useState({});
  const update = async (id, change) => {
    let finished = false, reopened = false;
    let saved = () => {}; // what he changes himself is no news to him (useBoardMoved.js), if it is saved
    const ok = await board.save(list => {
      let changed = false;
      const next = list.map(t => {
        if (String(t.id) !== String(id)) return t;
        const u = change(t);
        if (!u || u === t) return t;
        changed = true;
        finished = u.lane === 'done' && t.lane !== 'done';
        reopened = u.lane !== 'done' && t.lane === 'done';
        saved = moved.own(t, u);
        return u;
      });
      return changed ? next : null;
    });
    saved(ok);
    if (ok && finished && reminderOf(reminders?.state, id, now) !== null) {
      setWent(w => ({ ...w, [id]: true }));
      reminders.look();
    }
    if (ok && reopened && went[id] === true) {
      reminders.look().then(state => { if (state && reminderOf(state, id, now) !== null) setWent(w => ({ ...w, [id]: false })); });
    }
    return ok;
  };

  const add = async f => {
    const item = newItem(f, newId());
    if (!item) return false;
    const saved = moved.own(null, item);
    const ok = await board.save(list => [...list, item]);
    saved(ok);
    if (ok) { setForm(false); onOpen(String(item.id), 'added'); }
    return ok;
  };
  // The board as the archive's parts have it: one he brings back is no news to him either.
  const archiveBoard = { ...board, bringBack: async ids => {
    const notOwn = ids.map(moved.bring);
    const ok = await board.bringBack(ids);
    if (!ok) for (const back of notOwn) back();
    return ok;
  } };

  // What stands on a card beside the item itself: what moved of it, and his Edit text form.
  const drafts = useDrafts();
  const lost = board.loaded ? leftOver(drafts.drafts, items) : [];
  // What both changed comes up under Save, and goes: for a moment nothing takes a tap (board-moved.css).
  const shifted = useHeld(JSON.stringify([lost.map(([id]) => id), ...[...drafts.drafts].map(([id, d]) => [id, d.clash.map(c => c.field)]).filter(([, c]) => c.length > 0)]), SETTLE_MS, { first: false });
  const movedOf = t => ({ moved: moved.view?.items.get(String(t.id)) ?? null, tagged: moved.only !== null, ...drafts.of(t.id) });
  // The Doing lane, shorter (useShortDoing.js). A card he has open, was opened by its address, edits or has
  // typed an answer in stays in sight.
  const short = useShortDoing({
    loaded: board.loaded, doing: items.filter(t => t.lane === 'doing'), whole: filters.owner !== null || filters.priority !== null || moved.only !== null, moved: moved.ids, base: moved.base,
    kept: keptOf({ openId, focus: archived ? null : focus, edits: drafts.drafts.keys(), answers: answers?.state.drafts ?? {} })
  });
  const card = (t, where) => (
    <Card key={`${where}-${t.id}`} item={t} roster={roster} today={today} items={items} update={update} where={where} reminders={reminders} answers={answers} now={now} went={went[t.id] === true} {...movedOf(t)}
      open={openId === String(t.id)} onToggle={() => { if (openId !== String(t.id)) answers?.hold(t.id); setOpenId(id => (id === String(t.id) ? null : String(t.id))); }} />
  );

  const focusCard = focusItem ? <Card item={focusItem} roster={roster} today={today} items={items} update={update} where="focus" open standalone reminders={reminders} answers={answers} now={now} went={went[focusItem.id] === true} {...movedOf(focusItem)} /> : null;
  // After Seen its button is gone: the focus goes to the line that says what the Board shows.
  const showing = useRef(null);
  const onSeen = () => { moved.seen(); moved.showAll(); showing.current.focus({ preventScroll: true }); };

  return (
    <main className="o-wrap o-main o-board">
      {board.loaded && <BoardMoved view={moved.view} showing={moved.only !== null} line={moved.line} onAll={moved.showAll} onSeen={onSeen}
        onShow={() => { filters.setOwner(null); filters.setPriority(null); moved.show([...(openId === null ? [] : [openId]), ...drafts.drafts.keys()]); }} />}
      {(shifted || short.shifted) && <span className="o-moved-fresh" hidden />}
      <div className="o-controls">
        <button type="button" className="o-btn o-btn-accent o-new" onClick={() => setForm(true)} disabled={!board.loaded}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14" /><path d="M5 12h14" /></svg>
          New item
        </button>
        <div role="group" aria-label="Priority filter" className="o-field-row">
          <span className="o-mono o-field-label">Priority</span>
          {priorityFilters(items).map(p => (
            <Chip key={p.label} on={filters.priority === p.key} onClick={() => filters.setPriority(p.key)}>{p.label}</Chip>
          ))}
        </div>
        <div role="group" aria-label="Sort" className="o-field-row">
          <span className="o-mono o-field-label">Sort</span>
          <Chip on={filters.sort === 'priority'} onClick={() => filters.setSort('priority')}>Priority</Chip>
          <Chip on={filters.sort === 'due'} onClick={() => filters.setSort('due')}>Due date</Chip>
        </div>
      </div>

      {board.error && (
        <div className="o-board-error" role="alert">
          <span>{board.error}</span>
          {board.loaded && <button type="button" className="o-btn o-btn-quiet" onClick={board.clearError}>Dismiss</button>}
        </div>
      )}

      <LeftOver list={lost} onDiscard={id => drafts.set(id, null)} />
      {form && <NewItemForm areas={areas} items={items} onAdd={add} onCancel={() => setForm(false)} />}

      <div className="o-showing">
        <span ref={showing} tabIndex={-1}>{board.loaded ? showingLine(view.showing) : 'Loading the board…'}</span>
        <span>Tap a card to open it.{lead ? ` Only you and ${lead.name} write the board.` : ''}</span>
      </div>

      {focus && (
        <section aria-labelledby="o-focus" className="o-focus" ref={focusBox}>
          <div className="o-panel-head">
            <h2 id="o-focus" className="o-h2 o-h2-accent o-focus-h" ref={focusHead} tabIndex={-1}>{FOCUS_TITLES[focusWhy] ?? FOCUS_TITLES.link}</h2>
            <span className="o-focus-btns">
              {onResults && <button type="button" className="o-btn o-btn-quiet" onClick={onResults}><span aria-hidden="true">‹</span> Results</button>}
              <button type="button" className="o-btn o-btn-quiet" onClick={onCloseFocus}>Close</button>
            </span>
          </div>
          {!board.loaded && <p className="o-note">Loading the board…</p>}
          {board.loaded && (focusItem && !archived
            ? focusCard
            : <FocusArchived key={focus} id={focus} board={archiveBoard} roster={roster} onBoard={focusCard} now={now} onBack={id => onOpen(String(id), 'back')} />)}
        </section>
      )}

      {board.loaded && (
        <div className="o-lanes">
          <Lane id="o-lane-doing" title="Doing" count={view.doing.length} empty={view.doing.length === 0} mark=" o-doing">
            <ShortDoing short={short} doing={view.doing} card={t => card(t, 'doing')} news={moved.view !== null} />
          </Lane>
          <Lane id="o-lane-ideas" title="Ideas" count={view.ideas.total} empty={view.ideas.total === 0}
            footer={view.ideas.more && (
              <button type="button" className="o-btn o-btn-quiet o-more" onClick={() => filters.setIdeasAll(!filters.ideasAll)}>
                {filters.ideasAll ? 'Show fewer' : `Show all ${view.ideas.total}`}
              </button>
            )}>
            {view.ideas.shown.map(t => card(t, 'ideas'))}
          </Lane>
          <Lane id="o-lane-done" title="Done" count={view.done.total} empty={view.done.total === 0}
            footer={(
              <>
                {view.done.older > 0 && (
                  <span className="o-lane-note">{view.done.older} older done item{view.done.older === 1 ? ' is' : 's are'} not shown.</span>
                )}
                <button type="button" className="o-btn o-btn-quiet o-more" aria-expanded={archiveOpen} aria-controls="o-archive-panel"
                  onClick={() => setArchiveOpen(o => !o)}>
                  {archiveOpen ? 'Hide archived' : 'Show archived'}
                </button>
              </>
            )}>
            {view.done.shown.map(t => card(t, 'done'))}
          </Lane>
        </div>
      )}
      {board.loaded && archiveOpen && (
        <div id="o-archive-panel">
          <ArchivePanel board={archiveBoard} roster={roster} now={now} onClose={() => setArchiveOpen(false)} onBack={id => onOpen(String(id), 'back')} />
        </div>
      )}
    </main>
  );
}
