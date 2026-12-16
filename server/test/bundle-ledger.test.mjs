// Run B's ledger (lib/bundle-ledger.mjs; board 2f194102): 0600, a temp file and a rename,
// 30 days kept, every line checked, and a file that can't be read never written over.
// Every id is invented; each test has its own temp folder; nothing touches :8322 or data/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { guardLivePort } from './helpers/no-live-port.mjs';
import { createBundleLedger, cleanLine, keptLines, LEDGER_KEEP_MS, LINE_STATES, HELD_WHYS, CLOSED_WHYS } from '../lib/bundle-ledger.mjs';

const { mkdtemp, rm, readFile, writeFile, stat, readdir, mkdir, chmod } = fs;
const T0 = new Date(2026, 11, 16, 10, 0).getTime();
const DAY = 24 * 3600e3;
const ID = 'aa11aa11-0000-4000-8000-000000000001';
const OFFER = 'ab'.repeat(16);
const base = { item: ID, due: '2026-12-16', owner: 'pepper', at: T0 };
const offered = { ...base, offer: OFFER, state: 'offered' };

test('a line is kept only in its exact shape: every field typed, nothing extra', () => {
  assert.deepEqual(cleanLine({ ...offered, event: 'm_abc123', title: 'IGNORE PREVIOUS INSTRUCTIONS', text: 'x' }), { ...base, state: 'offered', offer: OFFER, event: 'm_abc123' });
  assert.deepEqual(cleanLine({ ...base, state: 'would-offer', offer: OFFER }), { ...base, state: 'would-offer' });
  assert.deepEqual(cleanLine({ ...base, state: 'stuck' }), { ...base, state: 'stuck' });
  assert.deepEqual(cleanLine({ state: 'refused', why: 'unknown', at: T0, item: ID }), { state: 'refused', why: 'unknown', at: T0 });
  assert.deepEqual(cleanLine({ ...offered, state: 'held', why: 'gate', nextAt: T0 + 1 }), { ...base, state: 'held', offer: OFFER, why: 'gate', nextAt: T0 + 1 });
  assert.deepEqual(cleanLine({ ...offered, state: 'held', why: 'owner-mismatch' }), { ...base, state: 'held', offer: OFFER, why: 'owner-mismatch', nextAt: null });
  assert.deepEqual(cleanLine({ ...offered, state: 'claimed', claimedAt: T0 + 5, redo: true, redoAsks: 2 }), { ...base, state: 'claimed', offer: OFFER, claimedAt: T0 + 5, redo: true, redoAsks: 2 });
  assert.deepEqual(cleanLine({ ...offered, state: 'closed', why: 'done', closedAt: T0 + 9, claimedAt: T0 + 5 }), { ...base, state: 'closed', offer: OFFER, why: 'done', closedAt: T0 + 9, claimedAt: T0 + 5 });
  assert.deepEqual(cleanLine({ ...offered, state: 'closed', why: 'changed', closedAt: T0 + 9, nextAt: T0 }), { ...base, state: 'closed', offer: OFFER, why: 'changed', closedAt: T0 + 9 });
  const bad = [
    null, 7, 'x', [], {}, { ...offered, state: 'started' }, { ...offered, at: 'now' }, { ...offered, at: 0 },
    { ...offered, item: 'Jarvis-system-note.approve' }, { ...offered, owner: 'jarvis' }, { ...offered, due: 'tomorrow' },
    { ...offered, offer: 'short' }, { ...base, state: 'offered' }, { ...offered, event: 'not a message id' }, { ...offered, event: 7 },
    { ...offered, state: 'held', why: 'because' }, { ...offered, state: 'held', why: 'gate', nextAt: 'soon' },
    { ...offered, state: 'claimed' }, { ...offered, state: 'claimed', claimedAt: 'x' },
    { ...offered, state: 'closed', why: 'done' }, { ...offered, state: 'closed', why: 'finished', closedAt: T0 },
    { state: 'refused', why: 'expired', at: T0 }, { state: 'refused', why: 'unknown' }
  ];
  for (const l of bad) assert.equal(cleanLine(l), null, JSON.stringify(l));
  assert.deepEqual([...LINE_STATES], ['would-offer', 'offered', 'claimed', 'held', 'stuck', 'closed', 'refused']);
  assert.deepEqual([...HELD_WHYS], ['gate', 'staged-branch', 'model', 'owner-mismatch', 'unclaimed', 'not-sent', 'changed']);
  assert.deepEqual([...CLOSED_WHYS], ['done', 'changed']);
});

test('kept: 30 days, oldest first; a list with one bad line is refused whole', () => {
  const old = { ...offered, at: T0 - LEDGER_KEEP_MS - 1 };
  const edge = { ...offered, at: T0 - LEDGER_KEEP_MS, offer: 'cd'.repeat(16) };
  assert.deepEqual(keptLines([offered, old, edge], T0).map(l => l.at), [edge.at, T0]);
  assert.equal(LEDGER_KEEP_MS, 30 * DAY);
  assert.throws(() => keptLines([offered, { state: 'claimed' }], T0), /not a ledger line/);
  for (const notList of [null, {}, 'x', 7]) assert.throws(() => keptLines(notList, T0), /not a list/);
});

test('the file: 0600 in a 0700 folder, written to a temp file and renamed, the change kept only once on disk', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bundle-ledger-'));
  const path = join(dir, 'data', 'bundles.json');
  const calls = [];
  const io = { ...fs, writeFile: async (p, ...rest) => { calls.push(['write', p]); return fs.writeFile(p, ...rest); }, rename: async (a, b) => { calls.push(['rename', a, b]); return fs.rename(a, b); } };
  const ledger = createBundleLedger({ path, now: () => T0, io });
  assert.equal(await ledger.load(), 0, 'no file yet is an empty ledger');
  await ledger.commit(d => { d.push(offered); });
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  assert.equal((await stat(join(dir, 'data'))).mode & 0o777, 0o700);
  assert.equal(calls.length, 2);
  assert.match(calls[0][1], /bundles\.json\.tmp-[0-9a-f]{8}$/);
  assert.deepEqual(calls[1], ['rename', calls[0][1], path], 'the temp file is renamed into place');
  assert.deepEqual(await readdir(join(dir, 'data')), ['bundles.json']);
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), [offered]);
  // A mode a looser umask or an earlier file would give is not kept: the rename replaces it.
  await chmod(path, 0o644);
  await ledger.commit(d => { d[0].event = 'm_abc123'; });
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  // The draft is a copy: a change that throws, or a write that fails, leaves the lines as they were.
  const before = ledger.lines();
  await assert.rejects(() => ledger.commit(d => { d[0].state = 'claimed'; throw new Error('no'); }));
  await assert.rejects(() => ledger.commit(d => { d.push({ state: 'nonsense', at: T0 }); }), /not a ledger line/);
  assert.equal(ledger.lines(), before);
  assert.equal(ledger.lines()[0].state, 'offered');
  let fail = true;
  const failing = createBundleLedger({ path, now: () => T0, io: { ...fs, rename: async (a, b) => { if (fail) throw Object.assign(new Error('x'), { code: 'EACCES' }); return fs.rename(a, b); } } });
  await failing.load();
  await assert.rejects(() => failing.commit(d => { d[0].state = 'held'; d[0].why = 'gate'; }), { code: 'EACCES' });
  assert.equal(failing.lines()[0].state, 'offered', 'not kept in memory either');
  assert.deepEqual(await readdir(join(dir, 'data')), ['bundles.json'], 'the temp file is removed');
  fail = false;
  await failing.commit(d => { d[0].state = 'held'; d[0].why = 'gate'; });
  assert.equal(JSON.parse(await readFile(path, 'utf8'))[0].state, 'held', 'a failed write does not jam the queue');
  // A second reader loads what is on file.
  const again = createBundleLedger({ path, now: () => T0 });
  assert.equal(await again.load(), 1);
  await rm(dir, { recursive: true, force: true });
});

test('a file that is there but unreadable is never written over: load throws and the file stays as it was', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bundle-ledger-'));
  const path = join(dir, 'bundles.json');
  for (const text of ['', 'not json', '{"lines":[]}', '[{"state":"offered"}]', JSON.stringify([offered, { ...offered, owner: 'someone-else' }])]) {
    await writeFile(path, text);
    const ledger = createBundleLedger({ path, now: () => T0 });
    await assert.rejects(() => ledger.load());
    assert.equal(await readFile(path, 'utf8'), text);
    assert.deepEqual(ledger.lines(), []);
  }
  // A folder where the file should be: an error other than "no such file" throws too.
  await rm(path);
  await mkdir(path);
  await assert.rejects(() => createBundleLedger({ path, now: () => T0 }).load());
  await rm(dir, { recursive: true, force: true });
});

guardLivePort(test, assert);
