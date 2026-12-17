// The Board tab's archive view and the Added line (board 17924110): plain functions
// in src/lib/orbit/board.js. All items are invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { archiveView, archiveKeys, archivedLine, archiveNote, addedLine, shortDate, joinArchivePage, ARCHIVE_SHOWN } from '../src/lib/orbit/board.js';

const NOW = new Date('2026-11-25T17:00:00.000Z');

test('shortDate: weekday and month-day on the viewer\'s clock, the year only when it is not this one', () => {
  const d = new Date(2026, 10, 5, 10, 0); // a local time, so the test holds in any zone
  assert.equal(shortDate(d.toISOString(), NOW), 'Thu 11-05');
  const old = new Date(2025, 11, 31, 10, 0);
  assert.equal(shortDate(old.toISOString(), NOW), 'Wed 2025-12-31');
  for (const bad of [null, undefined, '', 'soon']) assert.equal(shortDate(bad, NOW), null);
});

test('archiveView: newest finished first, undated last (newest added first); more while the archive holds more', () => {
  const items = [
    { id: 'u1', text: 'undated, archived first' },
    { id: 'a', text: 'a', doneAt: '2026-11-01T10:00:00.000Z' },
    { id: 'b', text: 'b', doneAt: '2026-11-09T10:00:00.000Z' },
    { id: 'u2', text: 'undated, archived later' }
  ];
  assert.deepEqual(archiveView(items).shown.map(t => t.id), ['b', 'a', 'u2', 'u1']);
  // One page loaded of a bigger archive: shown as loaded, more to come.
  const page = Array.from({ length: ARCHIVE_SHOWN }, (_, i) => ({ id: i, text: `${i}`, doneAt: new Date(Date.UTC(2026, 9, 1 + i)).toISOString() }));
  const v = archiveView(page, { total: ARCHIVE_SHOWN + 5 });
  assert.equal(v.shown.length, ARCHIVE_SHOWN);
  assert.equal(v.total, ARCHIVE_SHOWN + 5);
  assert.equal(v.more, true);
  assert.equal(v.shown[0].id, ARCHIVE_SHOWN - 1, 'the newest first');
  assert.equal(archiveView(page, { total: ARCHIVE_SHOWN }).more, false);
  assert.equal(archiveView(page).more, false, 'no total: what is loaded is all');
  assert.deepEqual(archiveView(null), { shown: [], total: 0, more: false });
});

test('archivedLine says when it was finished and archived, and plainly when the date is unknown', () => {
  const done = new Date(2026, 10, 5, 9).toISOString();
  const moved = new Date(2026, 10, 25, 9).toISOString();
  assert.equal(archivedLine({ doneAt: done, archivedAt: moved }, NOW), 'Done Thu 11-05 · archived Wed 11-25');
  assert.equal(archivedLine({ archivedAt: moved }, NOW), 'Done before dates were kept · archived Wed 11-25');
});

test('archiveNote names the days, or says archiving is off', () => {
  assert.equal(archiveNote(14, 3), '3 archived items. Done items move here 14 days after they are finished, to keep the board small enough to save.');
  assert.equal(archiveNote(1, 1), '1 archived item. Done items move here 1 day after they are finished, to keep the board small enough to save.');
  assert.equal(archiveNote(null, 0), 'Nothing is archived. Archiving is off, so nothing new moves here.');
});

test('addedLine: the date, "before dates were kept" for null, nothing when the server has not stamped it yet', () => {
  assert.equal(addedLine({ createdAt: new Date(2026, 10, 5, 9).toISOString() }, NOW), 'Added Thu 11-05');
  assert.equal(addedLine({ createdAt: null }, NOW), 'Added before dates were kept');
  assert.equal(addedLine({}, NOW), null);
  assert.equal(addedLine(null, NOW), null);
});

test('joinArchivePage: a changed total reloads from the start; otherwise the page joins, less ids already loaded', () => {
  const loaded = [{ id: 'a' }, { id: 'b' }];
  assert.deepEqual(joinArchivePage(loaded, { total: 5, items: [{ id: 'c' }] }, 4), { reload: true }, 'a move or a Bring back in between');
  assert.deepEqual(joinArchivePage(loaded, { total: 3, items: [{ id: 'c' }] }, 4), { reload: true });
  assert.deepEqual(joinArchivePage(loaded, { items: [{ id: 'c' }] }, 4), { reload: true }, 'no total: read again');
  const joined = joinArchivePage(loaded, { total: 4, items: [{ id: 'b' }, { id: 'c' }, { id: 1 }] }, 4);
  assert.equal(joined.reload, false);
  assert.deepEqual(joined.items.map(t => t.id), ['a', 'b', 'c', 1], 'b is not shown twice');
});

// Flipped from the L-a..L-f round's pin ("ids compared as text"), board 0e290542: the
// archive can hold 7 and "7" as two copies (§116), and archiveKeys keys them apart, so
// Show more must not hide one behind the other. See NEXT §119.
test('joinArchivePage: ids matched by type and text, as archiveKeys keys them, so a copy written the other way is added (board 0e290542)', () => {
  const ids = r => r.items.map(t => t.id);
  assert.deepEqual(ids(joinArchivePage([{ id: 1 }], { total: 3, items: [{ id: '1' }, { id: 2 }] }, 3)), [1, '1', 2], 'a "1" on a later page beside a loaded 1');
  assert.deepEqual(ids(joinArchivePage([{ id: '1' }], { total: 3, items: [{ id: 1 }, { id: 2 }] }, 3)), ['1', 1, 2], 'and the other way round');
  // The same copy again (a page that shifted) is still left out, written either way.
  assert.deepEqual(ids(joinArchivePage([{ id: 1 }, { id: '1' }], { total: 3, items: [{ id: '1' }, { id: 1 }, { id: 2 }] }, 3)), [1, '1', 2]);
  // An id's text is not its type: no id, null, and the words for them are four ids.
  const odd = joinArchivePage([{}, { id: null }], { total: 4, items: [{ id: 'undefined' }, { id: 'null' }, {}, { id: null }] }, 4);
  assert.deepEqual(ids(odd), [undefined, null, 'undefined', 'null']);
  // The join's ids and archiveKeys' agree: each joined copy gets its own key.
  const joined = joinArchivePage([{ id: 7 }], { total: 2, items: [{ id: '7' }] }, 2).items;
  assert.deepEqual(archiveKeys(joined), ['1:number:7', '1:string:7']);
});

test('archiveKeys: one key per archived copy, by type and count, so 7 and "7" (or one id twice) never share a key (board 2362078d)', () => {
  const items = [{ id: 7 }, { id: '7' }, { id: 'a' }, { id: '7' }, { id: 'a b' }, { id: 'a_b' }, {}, { id: null }, { id: 'null' }];
  const keys = archiveKeys(items);
  assert.deepEqual(keys, ['1:number:7', '1:string:7', '1:string:a', '2:string:7', '1:string:a b', '1:string:a_b',
    '1:undefined:undefined', '1:object:null', '1:string:null']);
  assert.equal(new Set(keys).size, items.length, 'no two copies share a key');
  // A repeat's count can't be read as part of another id: with the count as a suffix,
  // "7" twice and the id "7:2" would share "string:7:2".
  const tricky = archiveKeys([{ id: '7' }, { id: '7' }, { id: '7:2' }]);
  assert.equal(new Set(tricky).size, 3);
  // A key stays put when an item before it goes (a Bring back): no list index in it.
  assert.deepEqual(archiveKeys([{ id: 'x' }, { id: 'y' }]).slice(1), archiveKeys([{ id: 'y' }]));
  assert.deepEqual(archiveKeys(null), []);
});

// Ultron's 12-16 L1 on §119: the board takes only text and number ids, but a hand edit of
// the archive file can leave any JSON value as an id, and their text alone collides
// ([1,2] and ["1","2"] are both "1,2"; every object is "[object Object]").
test('archiveKeys and joinArchivePage: object and list ids hand-edited into the archive keep apart (Ultron L1 on §119)', () => {
  const items = [{ id: [1, 2] }, { id: ['1', '2'] }, { id: { a: 1 } }, { id: { a: 2 } }, { id: '1,2' }, { id: null }, { id: true }, { id: 'true' }];
  const keys = archiveKeys(items);
  assert.deepEqual(keys, ['1:object:[1,2]', '1:object:["1","2"]', '1:object:{"a":1}', '1:object:{"a":2}',
    '1:string:1,2', '1:object:null', '1:boolean:true', '1:string:true']);
  assert.equal(new Set(keys).size, items.length, 'no two copies share a key');
  // The same object id twice is one id written twice, counted like any other.
  assert.deepEqual(archiveKeys([{ id: { a: 1 } }, { id: { a: 1 } }]), ['1:object:{"a":1}', '2:object:{"a":1}']);
  // Show more: a list id on a later page is added beside a loaded list with the same text.
  const ids = r => r.items.map(t => t.id);
  assert.deepEqual(ids(joinArchivePage([{ id: [1, 2] }, { id: { a: 1 } }], { total: 4, items: [{ id: ['1', '2'] }, { id: { a: 2 } }] }, 4)),
    [[1, 2], { a: 1 }, ['1', '2'], { a: 2 }]);
  // The same one again (a page that shifted) is still left out.
  assert.deepEqual(ids(joinArchivePage([{ id: [1, 2] }], { total: 2, items: [{ id: [1, 2] }, { id: 3 }] }, 2)), [[1, 2], 3]);
});

test('the archive panel keys, opens and labels each card by archiveKeys, never by the bare id (board 2362078d)', () => {
  const jsx = readFileSync(new URL('../src/orbit/Board.jsx', import.meta.url), 'utf8');
  assert.match(jsx, /const keys = archiveKeys\(view\.shown\)/);
  assert.match(jsx, /<ArchivedCard key=\{keys\[i\]\}/);
  assert.match(jsx, /open=\{openId === keys\[i\]\}/);
  assert.match(jsx, /setOpenId\(k => \(k === keys\[i\] \? null : keys\[i\]\)\)/);
  assert.match(jsx, /bodyId=\{`archive-body-\$\{i\}`\}/);
  assert.doesNotMatch(jsx, /archive-\$\{t\.id\}/, 'the old per-id key');
  assert.doesNotMatch(jsx, /domId\('archive-body'/, 'a body id from the cleaned id can clash');
});
