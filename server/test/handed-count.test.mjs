// How his messages reached the lead, a day at a time (lib/handed-count.mjs): what is counted, that
// nothing but numbers is kept, and the one command that shows it. Every id and word here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createReminderFile } from '../lib/reminders.mjs';
import { createHandedCount, handedTable, validDays, DAYS_KEPT, HANDED_FILE_MAX_BYTES, LOOK_FOR_MS, LOOKED_FOR_MAX, MISSED_SAY, WHYS } from '../lib/handed-count.mjs';

const T0 = new Date(2026, 11, 30, 9, 0).getTime();
const day = { own: 0, midStep: 0, notSeen: 0, waited: 0, okOwn: 0, okMid: 0, waitedNoOk: 0, why: {} };
const atOnce = { why: 'atOnce', waited: false, ok: false };

async function rig() {
  const dir = await mkdtemp(join(tmpdir(), 'handed-'));
  const path = join(dir, 'handed-over.json');
  const c = { dir, path, t: T0, looks: 0, logs: [], tick: null };
  c.make = async () => {
    c.count = createHandedCount({
      store: createReminderFile(path, { maxBytes: HANDED_FILE_MAX_BYTES }), look: () => { c.looks += 1; }, now: () => c.t, log: l => c.logs.push(l),
      setTick: fn => { c.tick = fn; return 1; }, clearTick: () => { c.tick = null; }
    });
    await c.count.load();
  };
  await c.make();
  c.done = async () => { await c.count.settled(); await rm(dir, { recursive: true, force: true }); };
  return c;
}

test('each message is counted once, by how it arrived, and one mid-step by why it had gone', async () => {
  const c = await rig();
  try {
    c.count.sent({ id: 'a' }, atOnce);
    c.count.sent({ id: 'b' }, { why: 'turnEnd', waited: true, ok: true });
    c.count.sent({ id: 'd' }, { why: 'limit', waited: true, ok: true });
    assert.deepEqual(c.count.ids(), ['a', 'b', 'd']);
    c.count.saw('a', 'own');
    c.count.saw('b', 'own');
    c.count.saw('b', 'midStep');
    c.count.saw('d', 'midStep');
    c.count.saw('nobody', 'own');
    assert.deepEqual(c.count.view(), { '2026-12-30': { own: 2, midStep: 1, notSeen: 0, waited: 2, okOwn: 1, okMid: 1, waitedNoOk: 0, why: { limit: 1 } } });
    assert.equal(c.tick, null, 'nothing left to look for');
    await c.count.settled();
    await c.make();
    assert.equal(c.count.view()['2026-12-30'].own, 2, 'kept over a restart');
  } finally { await c.done(); }
});

test('L4: one that waited and was no plain OK is counted by itself, and a day saved before that still reads and counts on', async () => {
  const c = await rig();
  try {
    const { waitedNoOk, ...old } = { ...day, waited: 3, why: { hisTurn: 1 } };
    await writeFile(c.path, JSON.stringify({ v: 1, days: { '2026-12-29': old, '2026-12-30': old } }));
    await c.make();
    assert.deepEqual(c.logs, []);
    c.count.sent({ id: 'a' }, { why: 'turnEnd', waited: true, ok: true });
    assert.deepEqual(c.count.view()['2026-12-30'], { ...old, waited: 4 }, 'an OK is none');
    c.count.sent({ id: 'b' }, { why: 'lately', waited: false, ok: false });
    c.count.sent({ id: 'd' }, { why: 'limit', waited: true, ok: false });
    c.count.saw('b', 'midStep');
    assert.deepEqual(c.count.view()['2026-12-30'], { ...old, waited: 5, waitedNoOk: 1, midStep: 1, why: { hisTurn: 1, lately: 1 } });
    const [, before, now] = handedTable(c.count.view()).split('\n');
    assert.match(before, /^2026-12-29 .* 3 +- +0\/0/, 'not counted is not none');
    assert.match(now, / 5 +1 +0\/0 +mid-step: 1 during a turn of his own, 1 soon after something else of his$/);
    assert.equal(validDays({ v: 1, days: { '2026-12-30': { ...day, waitedNoOk: 'one' } } }), false);
  } finally { await c.done(); }
});

test('it looks once a tick while one is out, and gives up after ten minutes', async () => {
  const c = await rig();
  try {
    assert.equal(c.tick, null);
    c.count.sent({ id: 'a' }, atOnce);
    c.tick();
    c.t += LOOK_FOR_MS - 1;
    c.tick();
    assert.equal(c.looks, 2);
    assert.deepEqual(c.count.view(), {});
    c.t += 1;
    c.tick();
    assert.equal(c.looks, 2);
    assert.deepEqual(c.count.view(), { '2026-12-30': { ...day, notSeen: 1 } });
    for (let i = 0; i < LOOKED_FOR_MAX + 1; i++) c.count.sent({ id: `x${i}` }, atOnce);
    assert.equal(c.count.ids().length, LOOKED_FOR_MAX);
    assert.equal(c.count.view()['2026-12-30'].notSeen, 2);
  } finally { await c.done(); }
});

test('five in a row that no row names, and the log says so once, until one is found', async () => {
  const c = await rig();
  let n = 0;
  const lose = times => { for (let i = 0; i < times; i++) { c.count.sent({ id: `m_lost${n += 1}` }, atOnce); c.t += LOOK_FOR_MS; c.tick(); } };
  try {
    lose(MISSED_SAY - 1);
    c.count.sent({ id: 'a' }, atOnce);
    c.count.saw('a', 'midStep');
    lose(MISSED_SAY - 1);
    assert.deepEqual(c.logs, [], 'never five in a row');
    lose(MISSED_SAY + 2);
    assert.equal(c.logs.length, 1);
    assert.match(c.logs[0], /^handed-over: the last 5 of his messages were not found /);
    c.count.sent({ id: 'b' }, atOnce);
    c.count.saw('b', 'own');
    lose(MISSED_SAY);
    assert.equal(c.logs.length, 2);
  } finally { await c.done(); }
});

test('the file holds days and numbers alone, readable by him only, sixty days of them', async () => {
  const c = await rig();
  try {
    for (let i = 0; i < DAYS_KEPT + 3; i++) {
      c.t = new Date(2026, 9, 1 + i, 12).getTime();
      c.count.sent({ id: 'm_secretid', text: 'the ferns', device: 'a tablet' }, { why: i % 2 ? 'passed' : 'made up', waited: true, ok: true });
      c.count.saw('m_secretid', 'midStep');
    }
    await c.count.settled();
    const text = await readFile(c.path, 'utf8');
    assert.doesNotMatch(text, /secretid|ferns|tablet|made up/);
    assert.ok(text.length < HANDED_FILE_MAX_BYTES);
    const raw = JSON.parse(text);
    assert.equal(Object.keys(raw.days).length, DAYS_KEPT);
    assert.equal(validDays(raw), true);
    assert.equal((await stat(c.path)).mode & 0o777, 0o600);
  } finally { await c.done(); }
});

test('a file not as written is set aside, and one that can\'t be written costs only the file', async () => {
  const c = await rig();
  try {
    for (const bad of [{ v: 2, days: {} }, { v: 1, days: { soon: day } }, { v: 1, days: { '2026-12-30': { ...day, own: -1 } } }, { v: 1, days: { '2026-12-30': { ...day, why: { words: 1 } } } }, { v: 1 }, null, []]) assert.equal(validDays(bad), false, JSON.stringify(bad));
    await writeFile(c.path, '{"v":1,"days":{"soon":{}}}');
    await c.make();
    assert.deepEqual(c.count.view(), {});
    assert.equal(c.logs.length, 1);
    assert.ok((await readdir(c.dir)).length >= 1);
    c.logs.length = 0;
    const failing = createHandedCount({ store: { write: async () => { throw Object.assign(new Error('x'), { code: 'ENOSPC' }); } }, now: () => T0, log: l => c.logs.push(l), setTick: () => 1, clearTick: () => {} });
    for (const id of ['a', 'b']) { failing.sent({ id }, atOnce); failing.saw(id, 'own'); }
    await failing.settled();
    assert.equal(failing.view()['2026-12-30'].own, 2);
    assert.equal(c.logs.length, 1, 'said once');
    assert.match(c.logs[0], /ENOSPC/);
  } finally { await c.done(); }
});

test('the command prints a line a day, own turn against mid-step', async () => {
  const c = await rig();
  const run = path => new Promise(r => execFile(process.execPath, [fileURLToPath(new URL('../handed-over.mjs', import.meta.url)), path], (err, out) => r({ code: err?.code ?? 0, out })));
  try {
    assert.deepEqual(await run(join(c.dir, 'none.json')), { code: 0, out: 'No count yet: the file is not there, or not as the server writes it.\n' });
    for (const [id, why, how] of [['a', 'turnEnd', 'own'], ['b', 'atOnce', 'own'], ['d', 'limit', 'midStep']]) { c.count.sent({ id }, { why, waited: why !== 'atOnce', ok: true }); c.count.saw(id, how); }
    await c.count.settled();
    const { code, out } = await run(c.path);
    assert.equal(code, 0);
    assert.equal(out, 'day         own turn  mid-step  not seen  held first  of these no OK  OKs: own/mid\n2026-12-30         2         1         0           2               0           2/1   mid-step: 1 had waited its longest\n');
    assert.equal(handedTable({}), 'No message of his has been counted yet.');
    const many = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`2026-12-${String(i + 1).padStart(2, '0')}`, day]));
    assert.equal(handedTable(many).split('\n').length, 15);
    for (const why of WHYS) assert.doesNotMatch(handedTable({ '2026-12-30': { ...day, why: { [why]: 1 } } }), /undefined/);
  } finally { await c.done(); }
});
