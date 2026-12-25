import { useEffect, useRef, useState } from 'react';
import { TITLE_MAX, areaOptions, editDraft, mergeEdit, settleClash } from '../lib/orbit/board.js';

// Edit text on a board card (lib/orbit/board.js, editDraft and mergeEdit, has the rules). The words
// others put on the item while the form is open are never written over: Save writes the fields he
// changed, and one that both changed waits for his say, with his words still in the form.

const NAMES = { title: 'title', detail: 'detail', tag: 'area' };

// What both changed: what it says now, and his say. It stands under Save, which so stays where it is.
function Clash({ draft, setDraft, save }) {
  const box = useRef(null);
  const n = draft.clash.length;
  const had = useRef(0);
  useEffect(() => {
    if (n > had.current) { box.current.focus({ preventScroll: true }); box.current.scrollIntoView({ block: 'nearest' }); }
    if (n === 0 && had.current > 0) save.current?.focus({ preventScroll: true });
    had.current = n;
  }, [n, save]);
  if (n === 0) return null;
  return (
    <div className="o-edit-clash" role="alert" ref={box} tabIndex={-1}>
      <p className="o-note">Not saved yet: this changed on the board while you were editing. Your words are still above.</p>
      {draft.clash.map(c => (
        <div key={c.field} className="o-edit-clash-one">
          <span className="o-mono o-field-label">{c.added !== null ? 'Added to the detail meanwhile' : `The ${NAMES[c.field]} is now`}</span>
          <p className="o-card-detail">{(c.added ?? c.now).trim() || (c.field === 'tag' ? 'No area' : 'Empty')}</p>
          <div className="o-actions">
            {c.added !== null && <button type="button" className="o-btn o-btn-solid" onClick={() => setDraft(d => settleClash(d, c.field, 'both'))}>Put it after mine</button>}
            <button type="button" className="o-btn o-btn-quiet" onClick={() => setDraft(d => settleClash(d, c.field, 'mine'))}>Use only mine</button>
            <button type="button" className="o-btn o-btn-quiet" onClick={() => setDraft(d => settleClash(d, c.field, 'theirs'))}>Drop mine, use this</button>
          </div>
        </div>
      ))}
    </div>
  );
}

// `dom` gives an id for one of its fields; `placeholder` stands in an empty title.
export function EditText({ item, items, draft, setDraft, update, dom, placeholder }) {
  const [busy, setBusy] = useState(false);
  const save = useRef(null);
  const type = field => e => { const v = e.target.value; setDraft(d => ({ ...d, [field]: v })); };
  const commit = async () => {
    const now = mergeEdit(item, draft);
    if (now.item === null && now.clash.length === 0) { setDraft(null); return; }
    setBusy(true);
    let got = now;
    const ok = await update(item.id, t => { got = mergeEdit(t, draft); return got.item; });
    setBusy(false);
    // Not saved, for whatever reason: the form stays open, so nothing typed is lost. Nor is what he typed meanwhile.
    if (ok) setDraft(d => (d === draft || d === null ? null : { ...d, start: editDraft(got.item).start }));
    else if (got.clash.length > 0) setDraft(d => d && { ...d, clash: got.clash });
  };
  return (
    <div className="o-edit" onKeyDown={e => { if (e.key === 'Escape') setDraft(null); }}>
      <label htmlFor={dom('title')} className="o-mono o-field-label">Title</label>
      <input id={dom('title')} className="o-input" value={draft.title} maxLength={TITLE_MAX} placeholder={placeholder} onChange={type('title')} />
      <label htmlFor={dom('detail')} className="o-mono o-field-label">Detail</label>
      <textarea id={dom('detail')} className="o-input o-textarea" rows={4} value={draft.detail} onChange={type('detail')} />
      <label htmlFor={dom('tag')} className="o-mono o-field-label">Area</label>
      <select id={dom('tag')} className="o-input" value={draft.tag} onChange={type('tag')}>
        {!draft.tag && <option value="">No area</option>}
        {areaOptions(items, draft.tag).map(a => <option key={a} value={a}>{a}</option>)}
      </select>
      <div className="o-actions">
        <button type="button" className="o-btn o-btn-solid" disabled={busy} onClick={commit} ref={save}>Save</button>
        <button type="button" className="o-btn o-btn-quiet" onClick={() => setDraft(null)}>Cancel</button>
      </div>
      <Clash draft={draft} setDraft={setDraft} save={save} />
    </div>
  );
}

// Words he typed for an item that has left the board meanwhile (board.js, leftOver).
export function LeftOver({ list, onDiscard }) {
  return list.map(([id, d]) => (
    <section key={id} className="o-panel o-edit-clash" aria-label="Words that were not saved">
      <p className="o-note" role="alert">The item you were editing has left the board, so your words were not saved. Here they are.</p>
      {d.title.trim() !== '' && <p className="o-card-title">{d.title}</p>}
      {d.detail.trim() !== '' && <p className="o-card-detail">{d.detail}</p>}
      <div className="o-actions"><button type="button" className="o-btn o-btn-quiet" onClick={() => onDiscard(id)}>Discard</button></div>
    </section>
  ));
}
