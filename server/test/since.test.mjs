// What happened since the owner was last here (lib/since.mjs, since-routes.mjs, starts.mjs,
// ask-log.mjs, live-agents.mjs finishedRuns; board f2de89a1). Every name and figure is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSince, SINCE_MAX_MS, READING_GAP_MS } from '../lib/since.mjs';
import { createSinceRoutes, SINCE_PATH } from '../lib/since-routes.mjs';
import { createStarts, STARTS_KEEP_MS } from '../lib/starts.mjs';
import { createAskLog, GONE_KEEP_MS } from '../lib/ask-log.mjs';
import { finishedRuns, FUTURE_MAX_MS } from '../lib/live-agents.mjs';
import { createRestartLoop } from '../lib/heal-restart.mjs';
import { createSentStore } from '../lib/sent-store.mjs';

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const NOW = new Date(2026, 9, 21, 7, 0).getTime();
const FROM = NOW - 7 * HOUR; // midnight: the counts run over the change of day
const UNREAD = { state: 'unread' };
const sha = c => c.repeat(40);

// ---- the whole answer ----

const PANEL = { status: 'ok' };
const every5 = (from, to, pct) => Array.from({ length: Math.floor((to - from) / (5 * MIN)) }, (_, i) => ({ t: from + (i + 1) * 5 * MIN, limits: [{ label: 'Weekly · all models', pct: 99 }, { label: 'Current session', pct: pct(i) }] }));
function world(over = {}) {
  const reads = {
    panels: () => ({ sessions: PANEL, crons: PANEL, health: PANEL, board: PANEL }),
    runs: () => ({ whole: true, list: [
      { agent: 'quill', kind: 'build', at: FROM + 1 }, { agent: 'forge', kind: 'build', at: FROM + HOUR }, { agent: 'forge', kind: 'build', at: NOW },
      { agent: 'forge', kind: 'build', at: FROM }, { agent: 'warden', kind: 'review', at: NOW - MIN }
    ] }),
    live: () => ({ state: 'ok', n: 2, part: false }),
    asks: async () => ({ state: 'ok', n: 3, part: false }),
    alerts: async () => ({ alerts: [
      { kind: 'cron', key: 'cron:launchd:a', since: FROM + HOUR }, { kind: 'cron', key: 'cron:launchd:b', since: FROM - HOUR }, { kind: 'cron', key: 'cron:ingest:c', since: null },
      { kind: 'service', key: 'service:x', since: NOW - HOUR }, { kind: 'service', key: 'service:y', since: FROM - 1 },
      { kind: 'credits', key: 'credits:promo' }, { kind: 'board', key: 'board:size:85:d' },
      { kind: 'limit', key: 'limit:Current session' }, { kind: 'projection', key: 'projection:Weekly' }, { kind: 'needs-you', key: 'needs-you:1', since: NOW - MIN }
    ] }),
    told: async () => ({ 'credits:promo': FROM - DAY, 'cron:ingest:c': FROM + 1, 'board:size:85:d': FROM + MIN }),
    history: () => ({ ok: true, readings: every5(FROM, NOW, i => (i === 40 ? 71 : 20)) }),
    ...over
  };
  const lines = [];
  return { reads, lines, make: (from = FROM) => createSince({ reads, now: () => NOW, log: l => lines.push(l) }).make(from) };
}

test('each part counts what came after the time given, up to now and over midnight', async () => {
  assert.deepEqual(await world().make(), {
    from: FROM, to: NOW,
    builds: { state: 'ok', n: 3, part: false, by: [{ agent: 'forge', n: 2 }, { agent: 'quill', n: 1 }] },
    reviews: { state: 'ok', n: 1, part: false, by: [{ agent: 'warden', n: 1 }] },
    live: { state: 'ok', n: 2, part: false },
    jobs: { state: 'ok', n: 2, part: false },
    alerts: { state: 'ok', n: 2, part: false },
    asks: { state: 'ok', n: 3, part: false },
    session: { state: 'ok', pct: 71, part: false }
  });
});

test('an alert nobody was told of yet is new; one told of before he left is not', async () => {
  const alerts = async () => ({ alerts: [{ kind: 'credits', key: 'credits:promo' }] });
  assert.equal((await world({ alerts, told: async () => ({}) }).make()).alerts.n, 1);
  assert.equal((await world({ alerts, told: async () => ({ 'credits:promo': FROM - 1 }) }).make()).alerts.n, 0);
});

test('a service down since before he left is no new alert after a restart, which sees it down afresh; a job keeps its last run', async () => {
  const old = { kind: 'service', key: 'service:launchd:x', since: NOW - HOUR };
  const n = async (alerts, told) => { const { alerts: a, jobs } = await world({ alerts: async () => ({ alerts }), told: async () => told }).make(); return [a.n, jobs.n]; };
  assert.deepEqual(await n([old], { 'service:launchd:x': FROM - DAY }), [0, 0]);
  assert.deepEqual(await n([{ ...old, since: FROM - 1 }], { 'service:launchd:x': FROM + 1 }), [0, 0], 'the earlier of the two');
  assert.deepEqual(await n([old], {}), [1, 0], 'not told yet');
  assert.deepEqual(await n([old], { 'service:launchd:x': NOW - MIN }), [1, 0]);
  assert.deepEqual(await n([{ kind: 'cron', key: 'cron:launchd:a', since: FROM + HOUR }], { 'cron:launchd:a': FROM - DAY }), [0, 1]);
});

test('a restart since he left may have lost a hand-made alert: at least, and none found is not "could not check"', async () => {
  const make = (startedAt, alerts) => createSince({ reads: { ...world().reads, alerts }, startedAt, now: () => NOW }).make(FROM);
  const one = async () => ({ alerts: [{ kind: 'service', key: 'service:x', since: NOW - HOUR }] });
  assert.deepEqual((await make(FROM + 1, one)).alerts, { state: 'ok', n: 1, part: true });
  assert.deepEqual((await make(FROM, one)).alerts, { state: 'ok', n: 1, part: false });
  assert.deepEqual((await make(FROM + 1, none)).alerts, { state: 'ok', n: 0, part: true });
});

test('more than seven days back is counted from seven days, and the answer says from when', async () => {
  let asked = null;
  const out = await world({ live: from => { asked = from; return { state: 'off' }; } }).make(1);
  assert.equal(out.from, NOW - SINCE_MAX_MS);
  assert.equal(asked, NOW - SINCE_MAX_MS);
});

const boom = () => { throw Object.assign(new Error('/a/secret/path'), { code: 'EIO' }); };
const panels = over => () => ({ sessions: PANEL, crons: PANEL, health: PANEL, board: PANEL, ...over });
const none = async () => ({ alerts: [] });
for (const [what, over, parts] of [
  ['the runs', { runs: boom }, ['builds', 'reviews']],
  ['the runs, before the first pass', { runs: () => null }, ['builds', 'reviews']],
  ['a sessions panel that is old', { panels: panels({ sessions: { status: 'stale' } }) }, ['builds', 'reviews']],
  ['a transcript that could not be read, and nothing found', { runs: () => ({ whole: false, list: [] }) }, ['builds', 'reviews']],
  ['the starts', { live: boom }, ['live']],
  ['the alerts', { alerts: boom }, ['jobs', 'alerts']],
  ['when each alert was told', { told: boom }, ['jobs', 'alerts']],
  ['a crons panel that is old, and nothing found', { alerts: none, panels: panels({ crons: { status: 'stale' } }) }, ['jobs']],
  ['posted jobs whose feed is old, and nothing found', { alerts: none, panels: panels({ ingestCrons: { status: 'stale' } }) }, ['jobs']],
  ['a health panel that is not there, and nothing found', { alerts: none, panels: panels({ health: undefined }) }, ['alerts']],
  ['a board panel that is old, and nothing found', { alerts: none, panels: panels({ board: { status: 'stale' } }) }, ['alerts']],
  ['a credits panel that is not there, and nothing found', { alerts: none, panels: panels({ accountCredits: { status: 'unavailable' } }) }, ['alerts']],
  ['the questions', { asks: boom }, ['asks']],
  ['the usage history', { history: boom }, ['session']],
  ['a usage history with no reading in it', { history: () => ({ ok: true, readings: [] }) }, ['session']],
  ['readings without a session limit', { history: () => ({ ok: true, readings: [{ t: NOW, limits: null }, { t: NOW - 1, limits: [{ label: 'Weekly · all models', pct: 4 }] }] }) }, ['session']],
  ['the panels', { panels: boom }, ['builds', 'reviews']]
]) {
  test(`${what}: not checked, never a zero, and the other parts are counted`, async () => {
    const w = world(over);
    const out = await w.make();
    for (const p of ['builds', 'reviews', 'live', 'jobs', 'alerts', 'asks', 'session']) {
      assert.equal(out[p].state, parts.includes(p) ? 'unread' : 'ok', p);
      if (parts.includes(p)) assert.equal(out[p].n, undefined, p);
    }
    assert.doesNotMatch(w.lines.join(), /secret/, 'a code or a name, never the message');
  });
}

test('some of a source missing with something found: at least that many', async () => {
  const w = world({ runs: () => ({ whole: false, list: [{ agent: 'forge', kind: 'build', at: NOW }] }), panels: panels({ crons: { status: 'stale' }, health: { status: 'stale' } }) });
  const out = await w.make();
  assert.deepEqual([out.builds.part, out.jobs, out.alerts], [true, { state: 'ok', n: 2, part: true }, { state: 'ok', n: 2, part: true }]);
  assert.deepEqual(out.reviews, { ...UNREAD, by: [] });
  const bare = await world({ runs: () => ({ whole: true, list: [{ agent: null, kind: null, at: NOW }, { agent: 'forge', kind: 'build', at: NOW }] }) }).make();
  assert.deepEqual([bare.builds.n, bare.builds.part, bare.reviews.state], [1, true, 'unread'], 'one nothing says the kind of');
});

test('a hole in the usage readings can hide the peak, at either end too; an unreadable file as well', async () => {
  const all = every5(FROM, NOW, () => 30);
  const session = async history => (await world({ history: () => history }).make()).session;
  assert.equal((await session({ ok: true, readings: all })).part, false);
  assert.equal((await session({ ok: true, readings: all.filter(r => r.t > FROM + READING_GAP_MS + 5 * MIN) })).part, true);
  assert.equal((await session({ ok: true, readings: all.filter(r => r.t < NOW - READING_GAP_MS) })).part, true);
  assert.equal((await session({ ok: true, readings: all.filter(r => Math.abs(r.t - FROM - 3 * HOUR) > READING_GAP_MS / 2 + 1) })).part, true);
  assert.equal((await session({ ok: false, readings: all })).part, true);
  assert.equal((await session({ ok: true, readings: [...all, { t: NOW + MIN, limits: [{ label: 'Current session', pct: 98 }] }] })).pct, 30, 'one ahead of the clock is no reading');
});

test('a source that keeps failing is said once in the log, and again after it came back', async () => {
  let ok = false;
  const lines = [];
  const reads = { panels: panels(), runs: () => null, live: () => { if (ok) return { state: 'off' }; return boom(); }, asks: async () => UNREAD, alerts: none, told: async () => ({}), history: () => ({ ok: true, readings: [] }) };
  const s = createSince({ reads, now: () => NOW, log: l => lines.push(l) });
  for (const v of [false, false, true, false]) { ok = v; await s.make(FROM); }
  assert.deepEqual(lines, ['since: could not read starts (EIO)', 'since: could not read starts (EIO)']);
});

// ---- went live ----

async function withStore(name, fn) {
  const dir = await mkdtemp(join(tmpdir(), 'since-'));
  try { await fn(join(dir, name), dir); } finally { await rm(dir, { recursive: true, force: true }); }
}
const startAt = async (path, at, commit, log) => {
  const s = createStarts({ on: true, store: createSentStore(path), startedAt: at, log });
  await s.note(commit);
  return s;
};

test('went live: a start on another commit than the one before; the same commit again is only a restart', async () => {
  await withStore('starts.json', async path => {
    await startAt(path, FROM - DAY, sha('a'));
    await startAt(path, FROM + HOUR, sha('b'));
    await startAt(path, FROM + 2 * HOUR, sha('b'));
    const s = await startAt(path, FROM + 3 * HOUR, sha('c'));
    assert.deepEqual(s.since(FROM), { state: 'ok', n: 2, part: false });
    assert.deepEqual(s.since(FROM + HOUR), { state: 'ok', n: 1, part: false }, 'compared with the start before the time, not from it on');
    assert.deepEqual(s.since(FROM + 3 * HOUR), { state: 'ok', n: 0, part: false });
    assert.equal((await stat(path)).mode & 0o777, 0o600);
  });
});

test('went live: a rollback is no update, and is said; one taken back is not counted either', async () => {
  const after = async (before, later) => {
    let out;
    await withStore('starts.json', async path => {
      let s, at = FROM - before.length;
      for (const c of [...before, ...later]) { s = await startAt(path, at, c === '?' ? null : sha(c)); at = at < FROM - 1 ? at + 1 : Math.max(at, FROM) + 1; }
      out = s.since(FROM);
    });
    return out;
  };
  const said = (n, back = false, part = false) => ({ state: 'ok', n, part, ...(back ? { back } : {}) });
  assert.deepEqual(await after('ab', 'a'), said(0, true), 'a rollback alone');
  assert.deepEqual(await after('a', 'ba'), said(0, true), 'an update and its rollback');
  assert.deepEqual(await after('a', 'bcb'), said(1, true));
  assert.deepEqual(await after('a', 'bab'), said(1), 'and on again');
  assert.deepEqual(await after('aba', 'a'), said(0), 'he left on the older one, and only a restart since');
  assert.deepEqual(await after('aba', 'b'), said(0), 'a version he had before');
  assert.deepEqual(await after('aba', 'c'), said(1));
  assert.deepEqual(await after('ab', '?a'), UNREAD);
  assert.deepEqual(await after('ab', 'a?a'), said(0, true, true));
});

test('went live: the first start ever, one with no commit and the one after it can\'t be told', async () => {
  await withStore('starts.json', async path => {
    const first = await startAt(path, FROM + 1, sha('a'));
    assert.deepEqual(first.since(FROM), UNREAD);
    assert.deepEqual(first.since(FROM + 1), { state: 'ok', n: 0, part: false }, 'he was here after it');
    const second = await startAt(path, FROM + 2, sha('b'));
    assert.deepEqual(second.since(FROM), { state: 'ok', n: 1, part: true });
    for (const bad of [null, 'main', undefined]) assert.deepEqual((await startAt(path, FROM + 3, bad)).since(FROM + 2), UNREAD);
    assert.deepEqual((await startAt(path, FROM + 4, sha('c'))).since(FROM + 3), UNREAD);
  });
});

test('went live: off with no way to read the checkout, not checked before this start is noted, and a damaged file or a failed save costs no more than that', async () => {
  await withStore('starts.json', async path => {
    const off = createStarts({ on: false, store: { read: boom, write: boom }, startedAt: NOW });
    await off.note(null);
    assert.deepEqual(off.since(FROM), { state: 'off' });
    assert.deepEqual(createStarts({ on: true, store: createSentStore(path), startedAt: NOW }).since(FROM), UNREAD);
    await writeFile(path, JSON.stringify({ starts: [null, 7, { at: 'x', commit: sha('a') }, { at: FROM - 1, commit: 'z' }, { at: FROM - STARTS_KEEP_MS, commit: sha('a') }, { at: NOW + DAY, commit: sha('d') }, { at: FROM - 2, commit: sha('a'), note: 'x' }] }));
    const s = await startAt(path, NOW, sha('b'));
    assert.deepEqual(s.since(FROM), { state: 'ok', n: 1, part: false });
    assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), { starts: [{ at: FROM - 2, commit: sha('a') }, { at: NOW, commit: sha('b') }] });
    const lines = [];
    const unsaved = createStarts({ on: true, store: { read: async () => ({ starts: [{ at: 1 + NOW - DAY, commit: sha('a') }] }), write: async () => boom() }, startedAt: NOW, log: l => lines.push(l) });
    await unsaved.note(sha('b'));
    assert.equal(unsaved.since(FROM).n, 1);
    assert.match(lines.join(), /^starts: this start was not saved \(EIO\)/);
  });
});

test('the restart loop hands each start its commit, or null, and a failure to note it stops nothing', async () => {
  const loop = (head, onCommit, log = () => {}) => createRestartLoop({
    settings: { enabled: false, targets: new Map(), off: new Set() }, ledger: { lines: () => [], problem: () => null, append: async () => true }, status: () => ({ status: 'off' }),
    git: { head }, runProgram: boom, onCommit, log
  });
  const told = [];
  const first = loop(async () => sha('a'), async c => told.push(c));
  await first.start();
  await loop(async () => boom(), async c => told.push(c)).start();
  assert.deepEqual(told, [sha('a'), null]);
  const lines = [];
  // What it answers: the starts before this one, for the timed yes (lib/heal-restart.mjs).
  const kept = { starts: [{ at: 5, commit: sha('b') }] };
  const s = createStarts({ on: true, store: { read: async () => kept, write: async () => boom() }, startedAt: 9, log: () => {} });
  assert.deepEqual(await s.note(sha('a')), [{ at: 5, commit: sha('b') }], 'also when this one could not be saved');
  assert.equal(await createStarts({ on: false, store: null, startedAt: 9 }).note(sha('a')), null);
  const bad = loop(async () => sha('a'), boom, l => lines.push(l));
  await bad.start();
  assert.equal(bad.commit(), sha('a'));
  assert.deepEqual(lines, ['starts: this start was not noted (EIO)']);
});

// ---- new questions ----

// A board id for each name.
const idOf = name => `${Buffer.from(name.padEnd(4, '_')).toString('hex').slice(0, 8)}-0000-4000-8000-000000000000`;
const ask = (id, extra = {}, kind = 'decide') => ({ id: idOf(id), text: 'x', lane: 'doing', ask: { what: 'Pick a fern', kind }, ...extra });
async function withAsks(fn) {
  await withStore('asks-seen.json', async path => {
    const e = { board: [], now: FROM - DAY, off: () => false, lines: [], store: createSentStore(path) };
    e.make = () => createAskLog({ readBoard: async () => { if (e.board === null) throw boom(); return typeof e.board === 'string' ? e.board : JSON.stringify(e.board); }, store: e.store, putOff: (t, at) => e.off(t, at), clock: () => e.now, log: l => e.lines.push(l) });
    e.path = path;
    await fn(e);
  });
}

test('a question is new when it is first seen after he left, on an old item too, and a restart keeps the times', async () => {
  await withAsks(async e => {
    e.board = [ask('old'), { id: idOf('later'), text: 'x', lane: 'idea', createdAt: '2026-08-01T00:00:00Z' }];
    await e.make().pass();
    e.now = FROM + HOUR;
    e.board = [ask('old', { ask: { what: 'Pick a moss', kind: 'decide' } }), ask('later', { createdAt: '2026-08-01T00:00:00Z' }), ask('word', {}, 'word'), ask('do', {}, 'do'), ask('gone', { lane: 'done' })];
    const log = e.make();
    assert.deepEqual(await log.since(FROM), { state: 'ok', n: 3, part: false }, 'a reworded one is no new one');
    e.now = NOW;
    assert.deepEqual(await e.make().since(FROM + 2 * HOUR), { state: 'ok', n: 0, part: false });
    assert.deepEqual(await e.make().since(FROM), { state: 'ok', n: 3, part: false });
    e.off = t => t.id === idOf('do');
    assert.equal((await e.make().since(FROM)).n, 2, 'one he put off is not on his list');
    e.board = [ask('old')];
    assert.equal((await e.make().since(FROM)).n, 0, 'answered ones are gone');
    e.board = [ask('old'), ask('later')];
    assert.equal((await e.make().since(FROM + 2 * HOUR)).n, 0, 'the same one back within a day');
    e.board = [ask('old')];
    await e.make().pass();
    e.now = NOW + GONE_KEEP_MS;
    e.board = [ask('old'), ask('later')];
    const late = e.make();
    await late.pass();
    assert.equal((await late.since(FROM + 2 * HOUR)).n, 1, 'asked again a day later');
  });
});

test('a board written without its questions and put back makes none of them new, over a restart too; another question on an item is new', async () => {
  await withAsks(async e => {
    const all = Array.from({ length: 30 }, (_, i) => ask(`q${i}`));
    const shape = async () => Object.keys(JSON.parse(await readFile(e.path, 'utf8')).gone).length;
    e.board = all;
    const log = e.make();
    await log.pass();
    e.now = FROM + HOUR;
    for (const [bad, make] of [[[], () => log], [all.map(({ ask: _ask, ...t }) => t), () => log], [[], e.make]]) {
      e.board = bad;
      const l = make();
      await l.pass();
      assert.equal(await shape(), 30);
      e.board = all;
      assert.deepEqual(await make().since(FROM), { state: 'ok', n: 0, part: false });
      assert.equal(await shape(), 0);
    }
    await writeFile(e.path, JSON.stringify({ began: 1, seen: { x: 'y' }, gone: { a: 5, b: ['x', 1], c: [1], d: null } }));
    e.board = [];
    await e.make().pass();
    assert.deepEqual(JSON.parse(await readFile(e.path, 'utf8')), { began: 1, seen: {}, gone: {} }, 'a damaged file is read for what is sound');
    await log.pass();
    e.board = [ask('q1'), ask('q2', { ask: { what: 'Pick a moss', kind: 'decide' } })];
    assert.equal((await log.since(FROM)).n, 1, 'answered, and then asked something else');
    e.now += GONE_KEEP_MS;
    await log.pass();
    assert.equal(await shape(), 0, 'a day later the rest are dropped');
  });
});

test('the first look can\'t know when a question came, so it says so until he has been here since', async () => {
  await withAsks(async e => {
    e.now = FROM + HOUR;
    e.board = [ask('old'), ask('fresh', { createdAt: new Date(FROM + 1).toISOString() }), ask('odd', { createdAt: 'soon' }), ask('ahead', { createdAt: new Date(NOW + DAY).toISOString() })];
    const log = e.make();
    assert.deepEqual(await log.since(FROM), { state: 'ok', n: 1, part: true });
    e.board = [ask('old')];
    assert.deepEqual(await log.since(FROM), UNREAD, 'none found, and not all could be told');
    assert.deepEqual(await log.since(FROM + HOUR), { state: 'ok', n: 0, part: false });
  });
});

test('a board that can\'t be read is not checked and forgets nothing; a file that can\'t be saved is said once', async () => {
  await withAsks(async e => {
    e.board = [ask('old')];
    await e.make().pass();
    const log = e.make();
    for (const bad of [null, '{', '{}']) { e.board = bad; assert.deepEqual(await log.since(FROM), UNREAD); }
    e.now = NOW;
    e.board = [ask('old')];
    assert.equal((await log.since(FROM)).n, 0);
    e.store = { read: async () => ({}), write: async () => boom() };
    const failing = e.make();
    for (const id of ['a', 'b']) { e.board = [ask(id)]; await failing.pass(); }
    assert.deepEqual(e.lines, ['asks seen: not saved (EIO)']);
  });
});

// ---- finished runs ----

const roster = { agents: [{ key: 'atlas', name: 'Atlas' }, { key: 'forge', name: 'Forge' }, { key: 'warden', name: 'Warden' }], reviewers: ['warden'] };
const run = (agentType, extra = {}) => ({ subagent: true, sessionId: 's', meta: { agentType }, records: [{ ts: NOW - HOUR, tokens: 1 }], ended: true, stoppedAt: NOW - MIN, ...extra });
const finished = (...transcripts) => finishedRuns({ transcripts, roster, now: NOW });

test('a finished run is a build or a review with its final answer; a stopped one, one still waiting on a command and a helper are not', () => {
  assert.deepEqual(finished(run('forge'), run('Warden'), run('Explore'), run('atlas')), [{ agent: 'forge', kind: 'build', at: NOW - MIN }, { agent: 'warden', kind: 'review', at: NOW - MIN }]);
  assert.deepEqual(finished({ ...run('x'), subagent: false, meta: undefined, agentSetting: 'warden' }, { ...run('x'), subagent: false, meta: undefined, agentSetting: 'forge' }), [{ agent: 'warden', kind: 'review', at: NOW - MIN }], 'a routine\'s run is no build');
  assert.deepEqual(finished(run('forge', { ended: false }), run('forge', { stoppedAt: null }), run('forge', { records: [] }), run('forge', { background: [{ at: NOW - MIN, until: null }] }), null), []);
  assert.equal(finished(run('forge', { background: [{ at: NOW - DAY, until: null }] })).length, 1);
  assert.deepEqual(finished(run('forge', { meta: null })), [{ agent: null, kind: null, at: NOW - MIN }]);
  assert.deepEqual(finished(run('forge', { stoppedAt: NOW + MIN }), run('forge', { stoppedAt: NOW + FUTURE_MAX_MS + 1 })).map(r => r.at), [NOW]);
  assert.deepEqual(finishedRuns({ transcripts: undefined, roster: undefined, now: NOW }), []);
});

// ---- the route ----

const devices = { authenticate: cookie => (cookie === 'ok' ? { id: 'd1' } : null) };
async function call({ method = 'GET', url = SINCE_PATH, headers = {}, make = async from => ({ from }), login = null } = {}) {
  const lines = [];
  const routes = createSinceRoutes({ since: { make }, devices, login, now: () => NOW, log: (...a) => lines.push(a.join(' ')) });
  const res = { headersSent: false, writeHead(status, h) { this.status = status; this.headers = h; this.headersSent = true; return this; }, end(b) { this.body = b; } };
  await routes.handler({ method, url, headers: { cookie: 'ok', 'x-since': String(FROM), ...headers } }, res);
  return { status: res.status, json: JSON.parse(res.body), store: new Headers(res.headers).get('cache-control'), lines };
}

test('only a paired device reads it, as the owner when a login is set, and nothing is written by it', async () => {
  const ok = await call();
  assert.deepEqual([ok.status, ok.json, ok.store], [200, { from: FROM }, 'no-store']);
  assert.equal((await call({ headers: { cookie: 'no' } })).status, 401);
  assert.equal((await call({ login: 'me@example.test' })).status, 403);
  assert.equal((await call({ login: 'me@example.test', headers: { 'tailscale-user-login': 'me@example.test' } })).status, 200);
  for (const method of ['POST', 'PUT', 'DELETE']) assert.equal((await call({ method })).status, 405);
});

test('the time comes in a header, whole and past; in the address, or anything else, is refused unsaid', async () => {
  assert.equal((await call({ url: `${SINCE_PATH}?from=1` })).status, 400);
  for (const bad of [undefined, '', '-1', '1.5', '1e3', 'yesterday', '9'.repeat(16), String(NOW), String(NOW + 1)]) {
    const r = await call({ headers: { 'x-since': bad } });
    assert.equal(r.status, 400, String(bad));
    assert.equal(r.json.error, 'X-Since must be a time in the past, in ms');
  }
  const failed = await call({ make: boom });
  assert.deepEqual([failed.status, failed.json, failed.lines], [500, { error: 'internal error' }, ['since: the counts could not be made EIO']]);
});

test('server.mjs: the same guard as the Feed, every read this server\'s own, and nothing of it in /api/dashboard', async () => {
  const src = (await readFile(new URL('../server.mjs', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  assert.match(src, /createSinceRoutes\(\{ since, devices: chatDevicesForFeed, login: chatSettings\.on \? chatSettings\.login : null \}\)/);
  assert.match(src, /if \(sinceRoutes\.owns\(new URL\(req\.url, 'http:\/\/localhost'\)\.pathname\)\) return sinceRoutes\.handler\(req, res\);/);
  assert.match(src, /finishedNow = \{ list: finishedRuns\(\{ transcripts, closedSessions, roster, now \}\), whole: !sessionsMissedSome\(\{ unreadablePaths, unavailableRoots \}\) \};/);
  assert.match(src, /startedAt: STARTED_AT,\s*onCommit: starts\.note,/);
  assert.match(src, /createStarts\(\{ on: Boolean\(toPushSettings\.gitRead\),/);
  assert.match(src, /history\.recent\(from\) \}\)\s*\},\s*startedAt: STARTED_AT\s*\}\);/);
  // What a cut-short write left goes at start, before either store's first write.
  for (const [file, made] of [['startsFile', 'createStarts({'], ['asksFile', 'createAskLog({']]) {
    const at = src.indexOf(`await ${file}.sweep();`);
    assert.ok(at > 0 && at < src.indexOf(made), file);
  }
  assert.ok(src.indexOf("['toPush.gitRead', toPushSettings, 'gitRead']") < src.indexOf('createStarts({'), 'once the program is checked');
  assert.match(src, /setInterval\(lookAtAsks, PROACTIVE_EVERY_MS\)\.unref\(\);/);
  assert.match(src, /panels: at => cache\.snapshot\(at\),\s*runs: \(\) => finishedNow,\s*live: starts\.since,\s*asks: askLog\.since,/);
  assert.equal(src.match(/\bfinishedNow\b/g).length, 3, 'set, kept and read by this alone');
  assert.doesNotMatch(await readFile(new URL('../routes.mjs', import.meta.url), 'utf8'), /finishedRuns|since\.mjs|ask-log|starts\.mjs/);
});
