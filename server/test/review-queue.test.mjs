// The review queue (lib/review-queue.mjs; board 73fbf9a2): the post drafts another project
// keeps in a folder, read for Needs you. Every draft, name and address here is invented;
// nothing reads the real drafts or touches :8322.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, chmod, symlink, link, rm, readdir, realpath } from 'node:fs/promises';
import { constants, openSync, closeSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createReviewQueue, readReviewQueueConfig, cleanReviewUrl, cleanTitle, draftOf, FILE_MAX, FILES_MAX, TITLE_MAX } from '../lib/review-queue.mjs';

const REVIEW = 'https://review.example.com';
const NONCE = '0f0f0f0f-aaaa-4bbb-8ccc-123456789abc';
const URN = 'urn:li:share:1234567890';
const THEME = 'a private note about the angle';
// The shape the other project writes, everything it holds included.
const draft = (id, extra = {}) => ({
  id, created: '2026-05-04T15:00:00.000Z', text: `The invented words of ${id}.\n\nA second paragraph.`,
  theme: THEME, topicTitle: `Title of ${id}`, dryRun: false, state: 'pending', nonce: NONCE, urn: URN, publishedAt: null, ...extra
});
// The folder rule for a temp folder: some machines' own temp folder fails the real one.
const anyFolder = async path => ({ real: await realpath(path), problem: null });

async function make(t) {
  const top = await mkdtemp(join(tmpdir(), 'review-queue-'));
  const dir = join(top, 'drafts');
  for (const d of ['', 'pending', 'held']) await mkdir(join(dir, d), { mode: 0o755 });
  t.after(() => rm(top, { recursive: true, force: true }));
  const put = (name, body, where = 'pending') => writeFile(join(dir, where, name), typeof body === 'string' ? body : JSON.stringify(body, null, 2), { mode: 0o644 });
  const log = [];
  const queue = createReviewQueue({ dir, reviewUrl: REVIEW, owner: 'writer', folder: anyFolder, log: l => log.push(l) });
  return { top, dir, put, log, queue };
}

test('each waiting draft comes with its own fields only: no nonce, urn, note, path or media name', async t => {
  const { top, put, queue } = await make(t);
  await put('2026-05-13.json', draft('2026-05-13', { originalText: 'the words before the edit', editedAt: '2026-05-05T09:30:00.000Z', editCount: 2, media: { file: 'secret-name.png', kind: 'image', title: 'alt words' }, laterField: 'not known here' }));
  await put('2026-05-06.json', draft('2026-05-06', { dryRun: true }));
  const got = await queue.read();
  assert.deepEqual(got, {
    status: 'ok', reviewUrl: REVIEW, owner: 'writer', unreadable: 0, more: 0,
    drafts: [
      { id: '2026-05-06', title: 'Title of 2026-05-06', text: 'The invented words of 2026-05-06.\n\nA second paragraph.', created: Date.parse('2026-05-04T15:00:00.000Z'), editedAt: null, dryRun: true, media: null, hidden: 0, held: false },
      { id: '2026-05-13', title: 'Title of 2026-05-13', text: 'The invented words of 2026-05-13.\n\nA second paragraph.', created: Date.parse('2026-05-04T15:00:00.000Z'), editedAt: Date.parse('2026-05-05T09:30:00.000Z'), dryRun: false, media: 'image', hidden: 0, held: false }
    ]
  });
  const sent = JSON.stringify(got);
  for (const s of [NONCE, URN, 'urn:li', THEME, 'the words before', 'secret-name', 'alt words', 'not known here', top, 'pending', 'nonce', 'theme']) assert.equal(sent.includes(s), false, s);
});

test('hidden characters in a draft are counted, and its text goes out as it is', () => {
  const c = (...points) => String.fromCodePoint(...points);
  const of = text => { const d = draftOf(JSON.stringify(draft('a1', { text })), 'a1'); assert.equal(d.text, text); return d.hidden; };
  assert.equal(of('Plain words,\r\n\n\ta second line.'), 0);
  assert.equal(of(`a${c(0x200b)}b${c(0x202e)}c${c(0xe0041)}`), 3, 'zero-width, a direction override, a tag character');
  // Joiners and selectors inside an emoji are part of it; on their own they are hidden.
  assert.equal(of(`${c(0x2764, 0xfe0f)} ${c(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467)} ${c(0x270a, 0xfe0f)} ${c(0x31, 0xfe0f, 0x20e3)}`), 0);
  assert.equal(of(`a${c(0x200d)}b${c(0xfe0f)}`), 2);
});

test('media is a kind and never a name; anything odd there reads as a file', () => {
  const kind = media => draftOf(JSON.stringify(draft('a1', { media })), 'a1').media;
  assert.equal(kind(null), null);
  assert.equal(kind({ kind: 'image', file: 'x.png' }), 'image');
  assert.equal(kind({ kind: 'video', file: 'x.mp4' }), 'video');
  assert.equal(kind({ kind: '../x', file: 'x' }), 'file');
  assert.equal(kind('x.png'), 'file');
});

test("a title loses its hold note, line breaks and hidden characters; none, or an odd one, is null", () => {
  assert.equal(cleanTitle('Five notes on ferns — [hold until 2026-05-13]'), 'Five notes on ferns');
  assert.equal(cleanTitle('Five notes on ferns - [Hold until spring] '), 'Five notes on ferns');
  assert.equal(cleanTitle('Five notes [hold until 2026-05-13]'), 'Five notes');
  assert.equal(cleanTitle('[hold until x] first, then ferns'), '[hold until x] first, then ferns', 'only at the end');
  assert.equal(cleanTitle('Ferns:\n why   they wait'), 'Ferns: why they wait');
  assert.equal(cleanTitle(`Ferns ${String.fromCodePoint(0x202e)}snref`), 'Ferns ⟦U+202E⟧snref');
  assert.ok([...cleanTitle('f'.repeat(5000))].length < TITLE_MAX + 40);
  for (const v of [null, undefined, 7, '', '  ', ' — [hold until 2026-05-13]']) assert.equal(cleanTitle(v), null, String(v));
});

test('a file that is not a whole waiting draft of its own name is counted, never shown', async t => {
  const { put, queue } = await make(t);
  await put('good.json', draft('good'));
  await put('b-json.json', '{ "id": "b-json", ');
  await put('c-list.json', '[1,2]');
  await put('d-null.json', 'null');
  await put('e-other.json', draft('good'));          // another draft's id inside
  await put('F-case.json', draft('f-case'));         // the same name but for its case
  await put('g-done.json', draft('g-done', { state: 'published' }));
  await put('h-notext.json', draft('h-notext', { text: '  ' }));
  await put('i-badtext.json', draft('i-badtext', { text: { a: 1 } }));
  await put('j.dot.json', draft('j.dot'));           // not an id
  await put('-dash.json', draft('-dash'));
  const got = await queue.read();
  assert.deepEqual(got.drafts.map(d => d.id), ['good']);
  assert.equal(got.unreadable, 10);
  assert.equal(got.status, 'ok');
});

test('other files in the folder are not drafts: not read, not counted', async t => {
  const { put, queue } = await make(t);
  await put('note.txt', 'x');
  await put('good.json.tmp', 'x');
  const got = await queue.read();
  assert.deepEqual([got.status, got.drafts, got.unreadable, got.more], ['ok', [], 0, 0]);
});

test('a link, a second name, a folder, an oversize file and one others can write are not read', async t => {
  const { top, dir, put, queue } = await make(t);
  const p = n => join(dir, 'pending', n);
  await writeFile(join(top, 'elsewhere.json'), JSON.stringify(draft('a-link')));
  await symlink(join(top, 'elsewhere.json'), p('a-link.json'));
  await writeFile(join(top, 'second.json'), JSON.stringify(draft('b-hard')));
  await link(join(top, 'second.json'), p('b-hard.json'));
  await mkdir(p('c-folder.json'));
  await put('d-big.json', draft('d-big', { text: 'f'.repeat(FILE_MAX) }));
  await put('e-open.json', draft('e-open'));
  await chmod(p('e-open.json'), 0o666);
  const fits = draft('f-fits');
  await put('f-fits.json', JSON.stringify(fits) + ' '.repeat(FILE_MAX - Buffer.byteLength(JSON.stringify(fits))));
  const got = await queue.read();
  assert.deepEqual(got.drafts.map(d => d.id), ['f-fits'], 'a file of exactly the limit is read');
  assert.equal(got.unreadable, 5);
});

test("another user's file is not read", async t => {
  const { dir, put } = await make(t);
  await put('good.json', draft('good'));
  const got = await createReviewQueue({ dir, folder: anyFolder, uid: process.getuid() + 1 }).read();
  assert.deepEqual([got.drafts, got.unreadable], [[], 1]);
});

test('a FIFO in the folder never holds the read up', async t => {
  const { dir, put, queue } = await make(t);
  const fifo = join(dir, 'pending', 'a-fifo.json');
  execFileSync('/usr/bin/mkfifo', [fifo]);
  await put('good.json', draft('good'));
  // Should the read block, a writer that opens and closes it after 2 s ends the wait.
  const timer = setTimeout(() => { try { closeSync(openSync(fifo, constants.O_WRONLY | constants.O_NONBLOCK)); } catch { /* nobody is reading */ } }, 2000);
  const from = Date.now();
  const got = await queue.read();
  clearTimeout(timer);
  assert.ok(Date.now() - from < 1500, 'answered at once');
  assert.deepEqual([got.drafts.map(d => d.id), got.unreadable], [['good'], 1]);
});

test('held: the marker is there, or can not be looked at; no marker and no held folder are not', async t => {
  const { dir, put, queue } = await make(t);
  await put('a1.json', draft('a1'));
  await put('b2.json', draft('b2'));
  await put('a1.json', 'not even json', 'held');
  const held = async () => Object.fromEntries((await queue.read()).drafts.map(d => [d.id, d.held]));
  assert.deepEqual(await held(), { a1: true, b2: false });
  await rm(join(dir, 'held'), { recursive: true });
  assert.deepEqual(await held(), { a1: false, b2: false });
  await writeFile(join(dir, 'held'), 'a file where the folder was'); // every look fails with ENOTDIR
  assert.deepEqual(await held(), { a1: true, b2: true }, 'any doubt is held');
});

test('at most 20 files are read, the oldest dates first, and the rest are counted', async t => {
  const { put, queue } = await make(t);
  const ids = Array.from({ length: FILES_MAX + 3 }, (_, i) => `2026-05-${String(i + 1).padStart(2, '0')}`);
  for (const id of ids) await put(`${id}.json`, draft(id));
  const got = await queue.read();
  assert.deepEqual(got.drafts.map(d => d.id), ids.slice(0, FILES_MAX));
  assert.equal(got.more, 3);
});

test('off, a missing folder and a folder others can write: a status, no drafts, one log line with no path', async t => {
  const off = await createReviewQueue({ dir: null, reviewUrl: REVIEW, owner: 'writer', log: () => assert.fail('off says nothing') }).read();
  assert.deepEqual(off, { status: 'off', reviewUrl: null, owner: null, drafts: [], unreadable: 0, more: 0 });
  const { top, dir, put, queue, log } = await make(t);
  await put('good.json', draft('good'));
  // The real folder rule, by default.
  await chmod(join(dir, 'pending'), 0o777);
  const lines = [];
  const real = createReviewQueue({ dir, reviewUrl: REVIEW, log: l => lines.push(l) });
  for (let i = 0; i < 2; i++) {
    const got = await real.read();
    assert.deepEqual([got.status, got.drafts], ['refused', []]);
  }
  assert.equal(lines.length, 1, 'said once');
  assert.equal(lines[0].includes(top), false);
  await rm(join(dir, 'pending'), { recursive: true });
  for (let i = 0; i < 2; i++) assert.equal((await queue.read()).status, 'missing');
  assert.equal(log.length, 1);
  assert.equal(log[0].includes(top), false);
  await mkdir(join(dir, 'pending'));
  assert.equal((await queue.read()).status, 'ok', 'read again once it is back');
});

test('a draft answered between the listing and the read is gone, not unreadable; a listing that fails is refused', async t => {
  const { dir, put } = await make(t);
  await put('good.json', draft('good'));
  const got = await createReviewQueue({ dir, folder: anyFolder, list: async p => [...await readdir(p), 'answered.json'] }).read();
  assert.deepEqual([got.drafts.map(d => d.id), got.unreadable], [['good'], 0]);
  const failed = await createReviewQueue({ dir, folder: anyFolder, log: () => {}, list: async () => { throw Object.assign(new Error('x'), { code: 'EACCES' }); } }).read();
  assert.deepEqual([failed.status, failed.drafts], ['refused', []]);
});

test('requests at the same moment share one read, and a later one reads afresh', async t => {
  const { dir, put } = await make(t);
  let looks = 0;
  const queue = createReviewQueue({ dir, folder: async p => { looks++; return anyFolder(p); } });
  const [a, b] = await Promise.all([queue.read(), queue.read()]);
  assert.equal(looks, 1);
  assert.equal(a, b);
  await put('good.json', draft('good'));
  assert.deepEqual((await queue.read()).drafts.map(d => d.id), ['good']);
  await rm(join(dir, 'pending', 'good.json'));
  assert.deepEqual((await queue.read()).drafts, [], 'an approved draft is gone at the next read');
});

test('the reader never writes', async t => {
  const { dir, put, queue } = await make(t);
  await put('good.json', draft('good'));
  await queue.read();
  assert.deepEqual((await readdir(dir)).sort(), ['held', 'pending']);
  assert.deepEqual(await readdir(join(dir, 'pending')), ['good.json']);
  assert.deepEqual(await readdir(join(dir, 'held')), []);
});

// ---- config ----

test('no block is off with nothing said; a good one is read, and its address loses the last slash', () => {
  const roster = [{ key: 'lead' }, { key: 'writer' }];
  const off = { dir: null, reviewUrl: null, owner: null, problems: [] };
  for (const c of [undefined, null, {}, { reviewQueue: null }]) assert.deepEqual(readReviewQueueConfig(c, roster), off);
  assert.deepEqual(readReviewQueueConfig({ reviewQueue: { dir: '/x/drafts', reviewUrl: `${REVIEW}/`, owner: 'writer' } }, roster), { dir: '/x/drafts', reviewUrl: REVIEW, owner: 'writer', problems: [] });
  assert.deepEqual(readReviewQueueConfig({ reviewQueue: { dir: '/x/drafts', reviewUrl: REVIEW } }, roster), { dir: '/x/drafts', reviewUrl: REVIEW, owner: null, problems: [] });
});

test('a bad folder or address keeps it off; a bad owner costs the owner; no line quotes either', () => {
  const roster = [{ key: 'writer' }];
  const bad = [
    'a string', [1], { reviewUrl: REVIEW }, { dir: 'relative/drafts', reviewUrl: REVIEW }, { dir: 7, reviewUrl: REVIEW }, { dir: '/x/secret-folder' },
    ...['http://review.example.com', 'https://me:secret@review.example.com', 'https://me@review.example.com', 'https://:secret@review.example.com', `${REVIEW}/?secret=1`, `${REVIEW}/#secret`, 'javascript:alert(1)', '/secret', 7, null].map(reviewUrl => ({ dir: '/x/secret-folder', reviewUrl }))
  ];
  for (const reviewQueue of bad) {
    const r = readReviewQueueConfig({ reviewQueue }, roster);
    assert.deepEqual([r.dir, r.reviewUrl, r.owner, r.problems.length], [null, null, null, 1], JSON.stringify(reviewQueue));
    assert.equal(/secret|example/.test(r.problems[0]), false, r.problems[0]);
  }
  for (const owner of ['stranger', '../x', 7]) {
    const r = readReviewQueueConfig({ reviewQueue: { dir: '/x/drafts', reviewUrl: REVIEW, owner } }, roster);
    assert.deepEqual([r.dir, r.owner, r.problems.length], ['/x/drafts', null, 1]);
  }
  assert.equal(cleanReviewUrl('https://review.example.com/posts//'), 'https://review.example.com/posts');
});
