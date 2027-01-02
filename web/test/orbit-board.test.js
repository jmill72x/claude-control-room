// The Orbit page's board logic (src/lib/orbit/board.js). Run with `npm test` in
// web/ (node --test, no install). Every item here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  firstSentence, cardTitle, cardDetail, joinTitleDetail, editFields, applyEdit, editDraft, mergeEdit, savedDraft, afterFailed, editLine, settleClash, toSave, leftOver, newItem, withPriority, withDue,
  areaOptions, ownerOf, agentOf, boardTotals, ownerChips, boardView, priorityFilters, moves, dueLook, showingLine,
  IDEAS_SHOWN, DONE_SHOWN, isMarked, withoutMarker, MARKED_NOTE
} from '../src/lib/orbit/board.js';

const ROSTER = {
  agents: [{ key: 'chief', name: 'Chief' }, { key: 'builder', name: 'Builder' }, { key: 'writer', name: 'Writer' }, { key: 'scout', name: 'Scout' }],
  tagOwners: { Feature: 'builder', Bug: 'builder', Blog: 'writer', Planning: 'chief' }
};

// ---- titles ----

test('the fallback title is the first sentence, without its full stop', () => {
  assert.equal(firstSentence('Fix the login bug. The token expires early.'), 'Fix the login bug');
  assert.equal(firstSentence('Is it done? Check later'), 'Is it done?');
  assert.equal(firstSentence('Use the API (e.g. the export endpoint) to pull it. Then store it.'), 'Use the API (e.g. the export endpoint) to pull it');
  assert.equal(firstSentence('Bump the parser to v1.2 tonight'), 'Bump the parser to v1.2 tonight');
  assert.equal(firstSentence('A title line\nand the detail below it'), 'A title line');
  assert.equal(firstSentence('  Water the plants.  '), 'Water the plants');
});

test('a long first sentence is cut at a word boundary to 72 characters, with an ellipsis', () => {
  const long = 'Rebuild the import step so that it reads each source file once and keeps a cache of what it parsed. More.';
  const title = firstSentence(long);
  assert.equal(title, 'Rebuild the import step so that it reads each source file once and…');
  assert.ok(Array.from(title).length <= 72, title);
  assert.ok(title.endsWith('…'));
  assert.ok(long.startsWith(title.slice(0, -1)));
  assert.equal(title.at(-2) === ' ', false);
  const word = 'x'.repeat(100);
  assert.equal(firstSentence(word), `${'x'.repeat(71)}…`);
});

test('an item\'s own title wins over the fallback', () => {
  assert.deepEqual(cardTitle({ title: '  Renew the domain ', text: 'Something else entirely.' }), { text: 'Renew the domain', fallback: false });
  assert.deepEqual(cardTitle({ title: '', text: 'Fix it. Soon.' }), { text: 'Fix it', fallback: true });
});

test('the detail leaves off a leading repeat of the title, and only a repeat', () => {
  assert.equal(cardDetail({ text: 'Fix the login bug. The token expires early.' }), 'The token expires early.');
  assert.equal(cardDetail({ text: 'Water the plants.' }), '');
  assert.equal(cardDetail({ title: 'Renew the domain', text: 'Renew the domain: the registrar emails bounce' }), 'the registrar emails bounce');
  assert.equal(cardDetail({ title: 'Renew the domain', text: 'Renew the domain before it lapses' }), 'Renew the domain before it lapses');
  assert.equal(cardDetail({ title: 'Short label', text: 'The whole story, told differently.' }), 'The whole story, told differently.');
});

// ---- editing ----

test('Edit text in an item whose text repeats its title: Detail is the rest, and a new title goes back in front', () => {
  const item = { id: 1, title: 'Renew the domain', text: 'Renew the domain. Pay by Friday.', tag: 'Ops', lane: 'idea' };
  assert.deepEqual(editFields(item), { title: 'Renew the domain', detail: 'Pay by Friday.', tag: 'Ops', repeat: true });
  const next = applyEdit(item, { title: 'Renew both domains', detail: 'Pay by Friday.', tag: 'Ops' });
  assert.deepEqual(next, { id: 1, text: 'Renew both domains. Pay by Friday.', tag: 'Ops', lane: 'idea', title: 'Renew both domains' });
});

test('a new area alone leaves the text exactly as it is on disk', () => {
  const item = { id: 2, title: 'Renew the domain', text: 'Renew the domain:   pay by Friday', tag: 'Ops', lane: 'idea' };
  const next = applyEdit(item, { ...editFields(item), tag: 'Blog' });
  assert.equal(next.text, item.text);
  assert.equal(next.tag, 'Blog');
  assert.equal(next.title, 'Renew the domain');
});

test('Edit text in an item whose text does not repeat its title: Detail is the whole text', () => {
  const item = { id: 3, title: 'Short label', text: 'The long version of the item.', tag: 'Ops', lane: 'doing' };
  assert.equal(editFields(item).detail, 'The long version of the item.');
  const next = applyEdit(item, { title: 'Short label', detail: 'A rewritten long version.', tag: 'Ops' });
  assert.equal(next.text, 'A rewritten long version.');
  assert.equal(next.title, 'Short label');
  const untitled = applyEdit(item, { title: '', detail: 'The long version of the item.', tag: 'Ops' });
  assert.equal('title' in untitled, false);
  assert.equal(untitled.text, 'The long version of the item.');
});

test('an item with no title of its own: an untouched form saves nothing, and a typed title is added', () => {
  const item = { id: 4, text: 'Fix the login bug. The token expires early.', tag: 'Bug', lane: 'idea' };
  const start = editFields(item);
  assert.equal(start.title, '');
  assert.equal(start.detail, item.text);
  assert.equal(applyEdit(item, start), null);
  const titled = applyEdit(item, { ...start, title: 'Login bug' });
  assert.equal(titled.title, 'Login bug');
  assert.equal(titled.text, item.text);
});

test('blanking every field never erases an item, and a title is cut to 120 characters', () => {
  const item = { id: 5, title: 'T', text: 'T. More.', tag: 'Ops', lane: 'idea' };
  assert.equal(applyEdit(item, { title: '', detail: '', tag: 'Ops' }), null);
  const long = applyEdit(item, { title: 'y'.repeat(130), detail: 'More.', tag: 'Ops' });
  assert.equal(long.title.length, 120);
});

test('Edit text while others write: Save touches what he typed in and leaves the rest as it is by then', () => {
  const item = { id: 6, title: 'Mend the gate', text: 'Mend the gate. The hinge is loose.', tag: 'Garden', lane: 'idea' };
  const noted = { ...item, text: `${item.text} Oil is in the shed.`, lane: 'doing' };
  const form = editDraft(item);
  assert.deepEqual(mergeEdit(noted, form), { item: null, clash: [] }, 'an untouched form saves nothing');
  // A new title or area: the notes added meanwhile stay.
  assert.deepEqual(mergeEdit(noted, { ...form, title: 'Mend both gates' }).item, { ...noted, title: 'Mend both gates', text: 'Mend both gates. The hinge is loose. Oil is in the shed.' });
  assert.deepEqual(mergeEdit(noted, { ...form, tag: 'Shed' }).item, { ...noted, tag: 'Shed' });
  // His detail, and their title and area.
  assert.deepEqual(mergeEdit({ ...item, title: 'Mend it', text: 'Mend it. The hinge is loose.', tag: 'Shed' }, { ...form, detail: 'New hinge.' }).item, { ...item, title: 'Mend it', text: 'Mend it. New hinge.', tag: 'Shed' });
  // The same words on both sides are no clash, nor are spaces around them.
  assert.deepEqual(mergeEdit({ ...item, tag: 'Shed' }, { ...form, tag: 'Shed' }), { item: null, clash: [] });
  assert.deepEqual(mergeEdit(noted, { ...form, detail: `${form.detail}\n` }), { item: null, clash: [] });
});

test('Edit text while others write: a field that both changed is his to decide, and nothing is lost before', () => {
  const item = { id: 6, title: 'Mend the gate', text: 'Mend the gate. The hinge is loose.', tag: 'Garden', lane: 'idea' };
  const noted = { ...item, text: `${item.text} Oil is in the shed.` };
  const typed = { ...editDraft(item), detail: 'The hinge is loose. I have a new one.' };
  const got = mergeEdit(noted, typed);
  assert.deepEqual(got, { item: null, clash: [{ field: 'detail', now: 'The hinge is loose. Oil is in the shed.', added: ' Oil is in the shed.' }] });
  const held = { ...typed, clash: got.clash };
  const save = (how, t = noted) => mergeEdit(t, settleClash(held, 'detail', how));
  assert.equal(save('both').item.text, 'Mend the gate. The hinge is loose. I have a new one. Oil is in the shed.');
  assert.equal(save('mine').item.text, 'Mend the gate. The hinge is loose. I have a new one.');
  assert.deepEqual(save('theirs'), { item: null, clash: [] }, 'theirs: it says that already');
  assert.deepEqual(settleClash(held, 'title', 'mine'), held);
  // What comes after his say asks again, whatever he said.
  const more = { ...noted, text: `${noted.text} And a brush.` };
  for (const how of ['both', 'mine']) assert.deepEqual(save(how, more).clash.map(c => c.added), [' And a brush.'], how);
  assert.equal(save('theirs', more).item, null);
  // A detail that was written anew, or whose last word grew, is shown whole.
  for (const text of ['Mend the gate. All of it is new.', 'Mend the gate. The hinge is loose.ish', 'Mend the gate']) {
    const c = mergeEdit({ ...item, text }, typed).clash;
    assert.deepEqual([c.length, c[0].added, c[0].now], [1, null, editFields({ ...item, text }).detail], text);
  }
  // Notes for an item that had none.
  const bare = { id: 7, title: 'Sweep', text: 'Sweep', tag: '', lane: 'idea' };
  const b = { ...editDraft(bare), detail: 'Mine.' };
  const c = mergeEdit({ ...bare, text: 'Sweep. Theirs.' }, b);
  assert.equal(mergeEdit({ ...bare, text: 'Sweep. Theirs.' }, settleClash({ ...b, clash: c.clash }, 'detail', 'both')).item.text, 'Sweep. Mine. Theirs.');
  // Two at once: both wait.
  const two = mergeEdit({ ...noted, tag: 'Shed' }, { ...typed, tag: 'Path' });
  assert.deepEqual(two.clash.map(x => x.field), ['detail', 'tag']);
  assert.deepEqual(mergeEdit({ ...noted, tag: 'Shed' }, settleClash({ ...typed, tag: 'Path', clash: two.clash }, 'detail', 'both')).clash.map(x => x.field), ['tag']);
});

test('Edit text: what he types while a save is on its way never takes back what others wrote', () => {
  const item = { id: 6, title: 'Mend the gate', text: 'Mend the gate. The hinge is loose.', tag: 'Garden', lane: 'idea' };
  const noted = { ...item, text: `${item.text} Oil is in the shed.` };
  const form = editDraft(item); // 1. opened; 2. notes are added
  const next = (sent, more, board = noted) => {
    const saved = mergeEdit(board, sent).item; // 3. saved, over the notes
    const on = savedDraft({ ...sent, ...more, saving: {} }, sent, saved); // 4. he typed on before the answer
    return [saved, on, on && mergeEdit(saved, on)]; // 5. Save again
  };
  // In the title: only the title is his, and the notes stay.
  const [one, on, again] = next({ ...form, title: 'Mend both gate' }, { title: 'Mend both gates' });
  assert.equal(one.text, 'Mend both gate. The hinge is loose. Oil is in the shed.');
  assert.deepEqual([on.start, on.saving, on.unsaved, toSave(on)], [{ title: 'Mend both gate', detail: 'The hinge is loose.', tag: 'Garden' }, null, true, true]);
  assert.deepEqual(again, { item: { ...noted, title: 'Mend both gates', text: 'Mend both gates. The hinge is loose. Oil is in the shed.' }, clash: [] });
  // In the area.
  const area = next({ ...form, tag: 'Shed' }, { tag: 'Path' });
  assert.deepEqual(area[2], { item: { ...noted, tag: 'Path' }, clash: [] });
  // In the detail, that he had not touched before: the notes he has not seen are shown first.
  const detail = next({ ...form, title: 'Mend both' }, { detail: 'The hinge is loose. I have one.' });
  assert.deepEqual(detail[2], { item: null, clash: [{ field: 'detail', now: 'The hinge is loose. Oil is in the shed.', added: ' Oil is in the shed.' }] });
  // In the detail he had just saved: his own words are no news to him.
  const own = next({ ...form, detail: 'New hinge.' }, { detail: 'New hinge. Done.' }, item);
  assert.deepEqual(own[2], { item: { ...item, text: 'Mend the gate. New hinge. Done.' }, clash: [] });
  // Nothing typed meanwhile: the form closes.
  assert.equal(next({ ...form, tag: 'Shed' }, {})[1], null);
});

test('Edit text: a title the item got meanwhile is not written twice', () => {
  const bare = { id: 8, text: 'Prune the vine. It is long.', tag: '', lane: 'idea' };
  const named = { ...bare, title: 'Prune the vine' };
  const typed = { ...editDraft(bare), detail: 'Prune the vine. It is long. Start low.' };
  assert.deepEqual(mergeEdit(named, typed), { item: { ...named, text: 'Prune the vine. It is long. Start low.' }, clash: [] }, 'the same words are no clash');
  assert.equal(mergeEdit({ ...named, title: 'Prune it', text: 'Prune it. It is long.' }, typed).clash[0].now, 'Prune it. It is long.');
  const noted = { ...named, text: `${named.text} Bring gloves.` };
  const c = mergeEdit(noted, typed).clash;
  assert.deepEqual(c.map(x => x.added), [' Bring gloves.']);
  const save = how => mergeEdit(noted, settleClash({ ...typed, clash: c }, 'detail', how)).item;
  assert.equal(save('mine').text, 'Prune the vine. It is long. Start low.');
  assert.equal(save('both').text, 'Prune the vine. It is long. Start low. Bring gloves.');
  assert.equal(save('theirs'), null);
  // An untouched detail stays as it is, and so does one that never had the title.
  assert.deepEqual(mergeEdit(named, { ...editDraft(bare), tag: 'Garden' }).item, { ...named, tag: 'Garden' });
  assert.equal(mergeEdit(named, { ...typed, detail: 'Start low.' }).item.text, 'Prune the vine. Start low.');
});

test('Edit text: a title of his own on an item that got another one meanwhile loses no sentence', () => {
  const bare = { id: 8, text: 'Prune the vine. It is long.', tag: '', lane: 'idea' };
  const named = { ...bare, title: 'Prune the vine' };
  const his = { ...editDraft(bare), title: 'Garden work' };
  const mine = (draft, item = named) => mergeEdit(item, settleClash({ ...draft, clash: mergeEdit(item, draft).clash }, 'title', 'mine')).item;
  assert.deepEqual(mergeEdit(named, his).clash.map(c => c.field), ['title']);
  assert.deepEqual(mine(his), { ...named, title: 'Garden work', text: 'Garden work. Prune the vine. It is long.' });
  assert.equal(mine({ ...his, detail: 'Prune the vine. It is long. Start low.' }).text, 'Garden work. Prune the vine. It is long. Start low.');
  // Notes added meanwhile come along too, where he left the detail alone.
  assert.equal(mine(his, { ...named, text: `${named.text} Bring gloves.` }).text, 'Garden work. Prune the vine. It is long. Bring gloves.');
  // The same title as theirs, or theirs taken: once, as before.
  assert.equal(mergeEdit(named, { ...his, title: 'Prune the vine' }).item, null);
  const theirs = settleClash({ ...his, detail: 'Prune the vine. Start low.', clash: mergeEdit(named, his).clash }, 'title', 'theirs');
  assert.equal(mergeEdit(named, theirs).item.text, 'Prune the vine. Start low.');
});

test('Edit text: Cancel and Edit text again while a save is on its way: a save that fails leaves his words to save', () => {
  const item = { id: 6, title: 'Mend the gate', text: 'Mend the gate. The hinge is loose.', tag: 'Garden', lane: 'idea' };
  const sent = { ...editDraft(item), detail: 'New hinge.' };
  const onPage = mergeEdit(item, sent).item; // the page shows the save before its answer
  const again = editDraft(onPage);
  assert.equal(mergeEdit(item, again).item, null, 'the form alone takes them for the board\'s');
  const put = afterFailed(again, sent);
  assert.deepEqual([put.detail, put.start.detail, put.unsaved, toSave(put)], ['New hinge.', 'The hinge is loose.', true, true]);
  assert.deepEqual(mergeEdit(item, put).item, { ...item, text: 'Mend the gate. New hinge.' });
  // What he typed in the new form stays, and a form opened on the board's own words is left alone.
  assert.equal(mergeEdit(item, afterFailed({ ...again, detail: 'New hinge. Today.' }, sent)).item.text, 'Mend the gate. New hinge. Today.');
  const fresh = editDraft(item);
  assert.equal(afterFailed(fresh, sent), fresh);
  assert.equal(afterFailed(null, sent), null, 'closed, it stays closed');
  // After a good save an old question about a clash is gone.
  const asked = { ...sent, title: 'Mend both', clash: [{ field: 'tag', now: 'x', added: null }] };
  assert.deepEqual(savedDraft(asked, sent, onPage).clash, []);
});

test('Edit text after a save with no answer that was taken: his own words are not offered to him as added', () => {
  const item = { id: 6, title: 'Mend the gate', text: 'Mend the gate. The hinge is loose.', tag: 'Garden', lane: 'idea' };
  const typed = { ...editDraft(item), detail: 'The hinge is loose. I have a new one.' };
  const landed = mergeEdit(item, typed).item;
  assert.deepEqual(mergeEdit(landed, typed), { item: null, clash: [] }, 'nothing came after it: Save closes the form');
  const noted = { ...landed, text: `${landed.text} Oil is in the shed.` };
  const both = (draft, t) => { const { clash } = mergeEdit(t, draft); return [clash[0].added, mergeEdit(t, settleClash({ ...draft, clash }, 'detail', 'both'))]; };
  assert.deepEqual(both(typed, noted), [' Oil is in the shed.', { item: null, clash: [] }], 'and his words stand there once');
  assert.equal(both({ ...typed, detail: `${typed.detail}\n` }, noted)[0], ' Oil is in the shed.');
  // Words that don't begin as the old ones did.
  const anew = { ...typed, detail: 'New hinge.' };
  assert.equal(both(anew, { ...item, text: 'Mend the gate. New hinge. Oil is in the shed.' })[0], ' Oil is in the shed.');
  // Shortened by him, and not taken: what he took out is not put back as if it were new.
  const less = { ...typed, detail: 'The hinge' };
  const [added, put] = both(less, { ...item, text: `${item.text} Oil is in the shed.` });
  assert.deepEqual([added, put.item.text], [' Oil is in the shed.', 'Mend the gate. The hinge Oil is in the shed.']);
  // An empty one begins every text, and says nothing.
  assert.equal(mergeEdit({ ...item, text: 'Mend the gate. All of it is new.' }, { ...typed, detail: '' }).clash[0].added, null);
});

test('Edit text: the line under Save says what is known', () => {
  const item = { id: 6, title: 'Mend the gate', text: 'Mend the gate. Soon.', tag: 'Garden', lane: 'idea' };
  const typed = { ...editDraft(item), detail: 'Now.' }, failed = { ...typed, unsaved: true }, unsure = { ...failed, unsure: true };
  assert.equal(editLine(typed), null);
  assert.equal(editLine(failed), 'Not saved yet: tap Save.');
  assert.equal(editLine(unsure), 'It isn\'t known whether this was saved. Tap Save: it is not written twice.');
  for (const d of [failed, unsure]) assert.equal(editLine({ ...d, saving: {} }), null, 'not while a save is on its way');
  const clash = [{ field: 'tag', now: 'Shed', added: null }];
  assert.match(editLine({ ...failed, clash }), /^Not saved yet: this changed on the board/);
  assert.match(editLine({ ...unsure, clash }), /^It isn't known whether your words were saved, and this changed on the board/);
  // A form opened anew meanwhile says the same, and a good save ends it.
  const again = editDraft(mergeEdit(item, typed).item);
  assert.equal(editLine(afterFailed(again, typed, true)), editLine(unsure));
  assert.equal(editLine(afterFailed(again, typed)), editLine(failed));
  assert.equal(savedDraft({ ...unsure, detail: 'Now. Today.' }, unsure, item).unsure, false);
});

test('Edit text: his words for an item that has left the board are not dropped, an untouched form is', () => {
  const item = { id: 6, title: 'Mend the gate', text: 'Mend the gate. Soon.', tag: 'Garden', lane: 'idea' };
  const drafts = new Map([['6', { ...editDraft(item), detail: 'Now.' }], ['7', editDraft({ ...item, id: 7 })]]);
  assert.deepEqual(leftOver(drafts, []).map(([id]) => id), ['6']);
  assert.deepEqual(leftOver(drafts, [item]), []);
  const form = readFileSync(new URL('../src/orbit/EditText.jsx', import.meta.url), 'utf8');
  assert.match(form, /update\(item\.id, t => \{ got = mergeEdit\(t, draft\); return got\.item; \}\)/);
  assert.match(form, /d\?\.saving !== saving \? \(ok \? d : afterFailed\(d, draft, ok === null\)\) : ok \? savedDraft\(d, draft, got\.item\)/);
  assert.ok(form.includes('unsure: d.unsure || ok === null') && form.includes('const line = editLine(draft);'));
  assert.equal((form.match(/\{line\}/g) ?? []).length, 2, 'one line, in both places');
  assert.match(form, /disabled=\{draft\.saving !== null\}/);
  assert.ok(!form.includes('useState'), 'whether a save is on its way is the draft\'s: two cards can show one item');
  assert.match(form, /d\.tag !== d\.start\.tag && .*Area: /);
  assert.ok(!readFileSync(new URL('../src/orbit/Board.jsx', import.meta.url), 'utf8').includes('applyEdit'));
});

test('a new item from the form: the title, and text made of the title and the detail', () => {
  assert.deepEqual(newItem({ title: ' Plan the launch ', detail: 'Pick a date first', tag: 'Planning', priority: 'P2', due: '2026-11-02', lane: 'idea' }, 'id-1'),
    { id: 'id-1', text: 'Plan the launch. Pick a date first', title: 'Plan the launch', lane: 'idea', tag: 'Planning', priority: 'P2', due: '2026-11-02' });
  assert.deepEqual(newItem({ title: 'Ship it!', detail: '', tag: 'Ops', priority: 'none', due: '', lane: 'doing' }, 'id-2'),
    { id: 'id-2', text: 'Ship it!', title: 'Ship it!', lane: 'doing', tag: 'Ops' });
  assert.equal(newItem({ title: '   ', detail: 'x', tag: 'Ops', lane: 'idea' }, 'id-3'), null);
  assert.equal(joinTitleDetail('Done?', 'Yes'), 'Done? Yes');
});

test('priority and due are written only when set, and cleared by dropping the key', () => {
  assert.deepEqual(withPriority({ id: 1, priority: 'P2' }, 'P0'), { id: 1, priority: 'P0' });
  assert.deepEqual(withPriority({ id: 1, priority: 'P2' }, 'none'), { id: 1 });
  assert.deepEqual(withDue({ id: 1, due: '2026-11-02' }, ''), { id: 1 });
  assert.deepEqual(withDue({ id: 1 }, '2026-11-03'), { id: 1, due: '2026-11-03' });
});

test('a marked item (Run B) reads as marked only for literal true, and Unmark drops the key and nothing else', () => {
  assert.equal(isMarked({ id: 1, bundle: true }), true);
  for (const bundle of [undefined, false, 'true', 1, null]) assert.equal(isMarked({ id: 1, bundle }), false, String(bundle));
  assert.equal(isMarked(null), false);
  const item = { id: 1, text: 'Renew it', lane: 'doing', bundle: true, owner: 'builder', due: '2026-12-20', ask: null };
  assert.deepEqual(withoutMarker(item), { id: 1, text: 'Renew it', lane: 'doing', owner: 'builder', due: '2026-12-20', ask: null });
  assert.equal('bundle' in withoutMarker(item), false);
  assert.equal(item.bundle, true, 'the item itself is left alone');
  // The card's note says what the server's refusal says to do (server/todos.mjs MARKED_SAYS).
  assert.match(MARKED_NOTE, /^Marked for agents: unmark it to edit it/);
});

test('the For agents chip has a class no tag gets, on the board and in the archive (Ultron L5 on M2)', () => {
  const src = readFileSync(new URL('../src/orbit/Board.jsx', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/orbit/orbit.css', import.meta.url), 'utf8');
  const chips = [...src.matchAll(/<span className="([^"]*)">For agents<\/span>/g)].map(m => m[1]);
  assert.deepEqual(chips, ['o-mono o-card-marked', 'o-mono o-card-marked'], 'the card and the archived card');
  assert.match(src, /\{marked && <span className="o-mono o-card-marked">/);
  assert.match(src, /\{isMarked\(item\) && <span className="o-mono o-card-marked">/);
  // A tag is drawn as o-card-tag, which never says For agents, and the chip's look is not a tag's.
  assert.doesNotMatch(src, /o-card-tag[^\n]*For agents/);
  const rule = css.match(/\.o-card-marked \{([^}]*)\}/)?.[1] ?? '';
  assert.match(rule, /border: 1px dashed var\(--heading\)/);
  assert.doesNotMatch(rule, /text-transform/);
});

test('the Area choices are the tags in use, most used first, and keep a rare tag on its item', () => {
  const items = [{ tag: 'Ops' }, { tag: 'Blog' }, { tag: 'Ops' }, { tag: 'ops' }, { tag: '' }, {}];
  assert.deepEqual(areaOptions(items), ['Ops', 'Blog']);
  assert.deepEqual(areaOptions(items, 'Docs'), ['Ops', 'Blog', 'Docs']);
});

// ---- owners ----

test('the owner is the item\'s own, else its tag\'s agent, else nobody', () => {
  assert.equal(ownerOf({ tag: 'Bug', owner: 'writer' }, ROSTER), 'writer');
  assert.equal(ownerOf({ tag: 'bug' }, ROSTER), 'builder');
  assert.equal(ownerOf({ tag: 'Docs' }, ROSTER), null);
  assert.equal(ownerOf({}, ROSTER), null);
  assert.deepEqual(agentOf('builder', ROSTER), { key: 'builder', name: 'Builder', index: 1 });
  assert.deepEqual(agentOf('stranger', ROSTER), { key: 'stranger', name: 'stranger', index: -1 });
  assert.equal(agentOf(null, ROSTER), null);
});

// ---- the band and the lanes ----

const ITEMS = [
  { id: 'i1', text: 'Idea one', lane: 'idea', tag: 'Feature', priority: 'P2' },
  { id: 'i2', text: 'Idea two', lane: 'idea', tag: 'Blog', priority: 'P1', due: '2026-11-05' },
  { id: 'i3', text: 'Idea three', lane: 'idea', tag: 'Docs' },
  { id: 'i4', text: 'Idea four', lane: 'idea', tag: 'Bug', priority: 'P0' },
  { id: 'i5', text: 'Idea five', lane: 'idea', tag: 'Feature', priority: 'P2', due: '2026-11-01' },
  { id: 'd1', text: 'Doing one', lane: 'doing', tag: 'Planning', priority: 'P3' },
  { id: 'x1', text: 'Done long ago', lane: 'done', tag: 'Feature' },
  { id: 'x2', text: 'Done Monday', lane: 'done', tag: 'Blog', doneAt: '2026-10-19T14:00:00.000Z' },
  { id: 'x3', text: 'Done later, no stamp', lane: 'done', tag: 'Bug' },
  { id: 'x4', text: 'Done Tuesday', lane: 'done', tag: 'Feature', doneAt: '2026-10-20T09:00:00.000Z' }
];

test('the band counts open items by priority, P0 and none included, and doing and done', () => {
  assert.deepEqual(boardTotals(ITEMS), { open: 6, doing: 1, done: 4, byPriority: { P0: 1, P1: 1, P2: 2, P3: 1, none: 1 } });
});

test('owner chips: agents with open items only, the most first, ties in roster order', () => {
  assert.deepEqual(ownerChips(ITEMS, ROSTER).map(c => [c.key, c.open]), [['builder', 3], ['chief', 1], ['writer', 1]]);
});

test('sorted by priority: P0 first and no priority last, then by due date, then as added', () => {
  const v = boardView(ITEMS, { roster: ROSTER });
  assert.deepEqual(v.ideas.shown.map(t => t.id), ['i4', 'i2', 'i5', 'i1', 'i3']);
  assert.equal(v.ideas.shown[0].order, undefined, 'the sort key is not left on the items');
});

test('sorted by due date: the soonest first, then the undated by priority', () => {
  assert.deepEqual(boardView(ITEMS, { sort: 'due', roster: ROSTER }).ideas.shown.map(t => t.id), ['i5', 'i2', 'i4', 'i1', 'i3']);
});

test('Done: stamped items newest first, then the unstamped, the newest added first', () => {
  assert.deepEqual(boardView(ITEMS, { roster: ROSTER }).done.shown.map(t => t.id), ['x4', 'x2', 'x3', 'x1']);
});

test('Ideas show the top 8 until all are asked for; Done shows 8 and counts the rest', () => {
  const many = [
    ...Array.from({ length: 11 }, (_, i) => ({ id: `i${i}`, text: `Idea ${i}`, lane: 'idea', priority: 'P2' })),
    ...Array.from({ length: 12 }, (_, i) => ({ id: `x${i}`, text: `Done ${i}`, lane: 'done', doneAt: new Date(Date.UTC(2026, 9, 1 + i)).toISOString() }))
  ];
  const v = boardView(many);
  assert.equal(v.ideas.shown.length, IDEAS_SHOWN);
  assert.equal(v.ideas.total, 11);
  assert.equal(v.ideas.more, true);
  assert.equal(boardView(many, { ideasAll: true }).ideas.shown.length, 11);
  assert.equal(v.done.shown.length, DONE_SHOWN);
  assert.equal(v.done.older, 4);
  assert.equal(v.done.shown[0].id, 'x11');
});

test('the owner and priority filters, None included, and the showing line', () => {
  const byOwner = boardView(ITEMS, { owner: 'builder', roster: ROSTER });
  assert.deepEqual(byOwner.ideas.shown.map(t => t.id), ['i4', 'i5', 'i1']);
  assert.deepEqual(byOwner.done.shown.map(t => t.id), ['x4', 'x3', 'x1']);
  assert.deepEqual(byOwner.showing, { open: 3, total: 6, filtered: true });
  assert.deepEqual(boardView(ITEMS, { priority: 'none', roster: ROSTER }).ideas.shown.map(t => t.id), ['i3']);
  assert.deepEqual(boardView(ITEMS, { priority: 'P2', roster: ROSTER }).ideas.shown.map(t => t.id), ['i5', 'i1']);
  assert.equal(showingLine(byOwner.showing), 'Showing 3 of 6 open items, plus the done ones that match.');
  assert.equal(showingLine(boardView(ITEMS).showing), 'All 6 open items.');
});

test('the priority filter offers P0 and None only when an open item has one', () => {
  assert.deepEqual(priorityFilters(ITEMS).map(p => p.label), ['All', 'P0', 'P1', 'P2', 'P3', 'None']);
  assert.deepEqual(priorityFilters([{ lane: 'idea', priority: 'P1' }, { lane: 'done' }]).map(p => p.label), ['All', 'P1', 'P2', 'P3']);
});

test('the move buttons follow the lane', () => {
  assert.deepEqual(moves('idea').map(m => [m.label, m.to, m.main]), [['Start it', 'doing', true], ['Mark done', 'done', false]]);
  assert.deepEqual(moves('doing').map(m => [m.label, m.to]), [['Mark done', 'done'], ['Back to ideas', 'idea']]);
  assert.deepEqual(moves('done').map(m => [m.label, m.to]), [['Reopen', 'idea']]);
});

test('due chips keep today\'s rules', () => {
  const today = '2026-10-21';
  assert.deepEqual(dueLook({ due: '2026-10-19', lane: 'idea' }, today), { label: 'Overdue Mon 10-19', tone: 'overdue', title: 'Due Mon 2026-10-19' });
  assert.equal(dueLook({ due: '2026-10-21', lane: 'idea' }, today).label, 'Due today');
  assert.equal(dueLook({ due: '2026-10-23', lane: 'doing' }, today).tone, 'soon');
  assert.equal(dueLook({ due: '2026-11-23', lane: 'idea' }, today).tone, 'later');
  assert.equal(dueLook({ due: '2026-10-19', lane: 'done' }, today).tone, 'done');
  assert.equal(dueLook({ lane: 'idea' }, today), null);
});
