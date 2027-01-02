import { useEffect, useRef } from 'react';
import { TITLE_MAX, afterFailed, areaOptions, editLine, mergeEdit, savedDraft, settleClash } from '../lib/orbit/board.js';
import { useSettled } from './useSettled.js';

// Edit text on a board card (lib/orbit/board.js, editDraft and mergeEdit, has the rules). The words
// others put on the item while the form is open are never written over: Save writes the fields he
// changed, and one that both changed waits for his say, with his words still in the form.

const NAMES = { title: 'title', detail: 'detail', tag: 'area' };

// One field that both changed. It comes under his finger while he saves, and the next one moves up as
// one is settled, so its buttons wait a moment (useSettled.js).
function ClashOne({ c, setDraft }) {
  const still = useSettled(c.now);
  const say = how => () => { if (still.free()) setDraft(d => settleClash(d, c.field, how)); };
  return (
    <div className="o-edit-clash-one">
      <span className="o-mono o-field-label">{c.added !== null ? 'Added to the detail meanwhile' : `The ${NAMES[c.field]} is now`}</span>
      <p className="o-card-detail">{(c.added ?? c.now).trim() || (c.field === 'tag' ? 'No area' : 'Empty')}</p>
      <div className="o-actions" ref={still.row}>
        {c.added !== null && <button type="button" className="o-btn o-btn-solid" disabled={still.held} onClick={say('both')}>Put it after mine</button>}
        <button type="button" className="o-btn o-btn-quiet" disabled={still.held} onClick={say('mine')}>Use only mine</button>
        <button type="button" className="o-btn o-btn-quiet" disabled={still.held} onClick={say('theirs')}>Drop mine, use this</button>
      </div>
    </div>
  );
}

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
  const line = editLine(draft);
  if (n === 0) return line && <p className="o-note" role="status">{line}</p>;
  return (
    <div className="o-edit-clash" role="alert" ref={box} tabIndex={-1}>
      <p className="o-note">{line}</p>
      {draft.clash.map(c => <ClashOne key={c.field} c={c} setDraft={setDraft} />)}
    </div>
  );
}

// `dom` gives an id for one of its fields; `placeholder` stands in an empty title.
export function EditText({ item, items, draft, setDraft, update, dom, placeholder }) {
  const save = useRef(null);
  const type = field => e => { const v = e.target.value; setDraft(d => ({ ...d, [field]: v })); };
  const commit = async () => {
    const now = mergeEdit(item, draft);
    if (now.item === null && now.clash.length === 0) { setDraft(null); return; }
    const saving = {}; // (this save and no other: he may close the form meanwhile, and open it anew)
    setDraft(d => d && { ...d, saving });
    let got = now;
    const ok = await update(item.id, t => { got = mergeEdit(t, draft); return got.item; });
    // Not saved, for whatever reason: the form stays open, so nothing typed is lost. Nor is what he typed meanwhile.
    // `null`: no answer came, and it isn't known whether it was.
    setDraft(d => (d?.saving !== saving ? (ok ? d : afterFailed(d, draft, ok === null)) : ok ? savedDraft(d, draft, got.item) : { ...d, saving: null, unsaved: true, unsure: d.unsure || ok === null, clash: got.clash }));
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
        <button type="button" className="o-btn o-btn-solid" disabled={draft.saving !== null} onClick={commit} ref={save}>Save</button>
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
      {d.tag !== d.start.tag && <p className="o-note">Area: {d.tag || 'No area'}</p>}
      <div className="o-actions"><button type="button" className="o-btn o-btn-quiet" onClick={() => onDiscard(id)}>Discard</button></div>
    </section>
  ));
}
