// "Discord: what is left" (lib/retire.mjs, lib/retire-routes.mjs; NEXT §210): each row read, not
// read and out of date; when Discord itself counts as off; and who may ask. Every agent, item,
// time and version is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdtemp, readFile, rm, symlink, mkdir, writeFile, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  readRetireConfig, backupRow, iphoneRow, feedsRow, drillRow, daysRow, channelRow, agentsRow, stepRow, lanesOf, switchOf, ledgerPlain, fileGone,
  readPluginSwitch, readLaunch, LAUNCH_MAX_BYTES, createRetire, ROWS, DAY_MS, DRILL_FOR_MS, FEED_FOR_MS, SAID_FOR_MS, AHEAD_MS, KEEP_MS, STEPS_MAX, SEEN_MAX, RETIRE_FILE_MAX_BYTES
} from '../lib/retire.mjs';
import { CLEAN_ALERTS, CLEAN_DAYS } from '../lib/reached.mjs';
import { createRetireRoutes, RETIRE_PATH } from '../lib/retire-routes.mjs';
import { createDrill } from '../lib/drill.mjs';
import { createSentStore } from '../lib/sent-store.mjs';

const NOW = new Date(2031, 5, 18, 14).getTime();
const A = 'aaaaaaaa-1111-4222-8333-000000000001', B = 'bbbbbbbb-1111-4222-8333-000000000002';
const states = (row, state, why) => { assert.equal(row.state, state, JSON.stringify(row)); if (why !== undefined) assert.equal(row.why, why); };
const JUNK = [null, undefined, 'x', 7, {}, [null]];

// ---- the rows ----

test('backup alerts: done only with a name and his word that a test arrived', () => {
  assert.deepEqual(backupRow({ topic: 'here', provenAt: NOW - DAY_MS }, NOW), { id: 'backup', state: 'done', at: NOW - DAY_MS });
  states(backupRow({ topic: 'none', provenAt: null }, NOW), 'open', 'none');
  // A name replaced since the proof reads as one with none (lib/backup-topic.mjs).
  states(backupRow({ topic: 'here', provenAt: null }, NOW), 'open', 'untested');
  states(backupRow({ topic: 'unknown', provenAt: null }, NOW), 'unknown');
  for (const v of JUNK) states(backupRow(v, NOW), 'unknown');
  for (const at of [undefined, 'soon', NaN, 0, NOW + AHEAD_MS + 1]) states(backupRow({ topic: 'here', provenAt: at }, NOW), 'unknown');
});

test('an iPhone: counted, and with its notifications on', () => {
  assert.deepEqual(iphoneRow([{ name: 'Old phone', push: false }, { name: 'New phone', push: true }]), { id: 'iphone', state: 'done', name: 'New phone' });
  states(iphoneRow([]), 'open', 'none');
  assert.deepEqual(iphoneRow([{ name: 'Old phone', push: false }]), { id: 'iphone', state: 'open', why: 'push', name: 'Old phone' });
  for (const v of [...JUNK, [{ name: 'x' }], [{ push: true }]]) states(iphoneRow(v), 'unknown');
});

test('the feeds: done only while the switch reads plainly on', () => {
  assert.deepEqual(feedsRow({ on: true, why: 'file' }, NOW - 5), { id: 'feeds', state: 'done', at: NOW - 5 });
  assert.equal(feedsRow({ on: true, why: 'file' }, null).at, null);
  states(feedsRow({ on: false, why: 'missing' }), 'open', 'both');
  for (const why of ['link', 'folder', 'fifo', 'not-a-file', 'not-mine']) states(feedsRow({ on: false, why }), 'open', 'odd');
  for (const why of ['EACCES', 'error', undefined, 'toString']) states(feedsRow({ on: false, why }), 'unknown');
  for (const v of JUNK) states(feedsRow(v), 'unknown');
});

const PROOF = Object.freeze({ clean: CLEAN_DAYS, alerts: CLEAN_ALERTS, critical: 1, ntfy: 2, criticalNtfy: 1, late: 1, waits: false, miss: null, lost: 0, stop: null, today: false });
test('the seven days: done only with all of them, enough alerts and a critical one; every doubt is "can\'t tell"', () => {
  assert.deepEqual([CLEAN_DAYS, CLEAN_ALERTS], [7, 10]);
  assert.deepEqual(daysRow(FEEDS, PROOF), { id: 'days', state: 'done', of: 7, day: 7, clean: 7, alerts: 10, critical: 1, ntfy: 2, criticalNtfy: 1, late: 1, miss: null, lost: 0, stop: null, today: false });
  const more = daysRow(FEEDS, { ...PROOF, clean: 12, lost: 2 }); assert.deepEqual([more.state, more.clean, more.day, more.lost], ['done', 12, 7, 2], 'how many there are');
  states(daysRow({ on: false, why: 'missing' }, PROOF), 'open', 'feeds');
  states(daysRow({ on: false, why: 'link' }, PROOF), 'open', 'feeds');
  states(daysRow({ on: false, why: 'EACCES' }, PROOF), 'unknown');
  for (const [over, why, day] of [[{ clean: 6 }, 'days', 7], [{ clean: 0 }, 'days', 1], [{ alerts: 9 }, 'few', 7], [{ critical: 0 }, 'few', 7], [{ clean: 0, waits: true }, 'late', 1], [{ clean: 0, waits: true, miss: { at: NOW, critical: true } }, 'again', 1]]) {
    const row = daysRow(FEEDS, { ...PROOF, ...over }); states(row, 'open', why); assert.equal(row.day, day, why);
  }
  for (const v of [...JUNK, { ...PROOF, clean: null }, { ...PROOF, alerts: -1 }, { ...PROOF, critical: 'x' }, { ...PROOF, lost: undefined }, { ...PROOF, ntfy: undefined }, { ...PROOF, late: undefined }, { ...PROOF, criticalNtfy: undefined }, { ...PROOF, waits: undefined }]) states(daysRow(FEEDS, v), 'unknown');
});

const drilled = (days, state, o = {}) => ({ darkAt: NOW - days * DAY_MS, state, alert: 'yes', closed: true, ...o });
test('the fire drill: the newest one that says something, and only for 14 days', () => {
  assert.deepEqual([DRILL_FOR_MS / DAY_MS, FEED_FOR_MS / DAY_MS, SAID_FOR_MS / DAY_MS], [14, 7, 14], 'the page says these days too');
  assert.deepEqual(drillRow([drilled(3, 'passed')], NOW), { id: 'drill', state: 'done', at: NOW - 3 * DAY_MS, alert: 'yes' });
  states(drillRow([{ ...drilled(0, 'passed'), darkAt: NOW - DRILL_FOR_MS }], NOW), 'done');
  states(drillRow([{ ...drilled(0, 'passed'), darkAt: NOW - DRILL_FOR_MS - 1 }], NOW), 'open', 'old');
  states(drillRow([], NOW), 'open', 'none');
  states(drillRow([drilled(5, 'passed'), drilled(1, 'failed', { alert: 'no' })], NOW), 'open', 'failed');
  assert.equal(drillRow([drilled(1, 'failed', { alert: 'no' })], NOW).alert, 'no');
  states(drillRow([drilled(5, 'failed'), drilled(1, 'passed')], NOW), 'done');
  // Neither gives a pass nor takes one away.
  for (const s of ['practice', 'unfinished', 'short', 'none']) {
    states(drillRow([drilled(5, 'passed'), drilled(1, s)], NOW), 'done');
    states(drillRow([drilled(1, s)], NOW), 'open', s === 'practice' || s === 'short' ? s : 'unfinished');
  }
  // No result before his answers are final, whatever they say so far.
  states(drillRow([drilled(0, 'passed', { closed: false })], NOW), 'open', 'answers');
  states(drillRow([drilled(3, 'failed'), drilled(0, 'passed', { closed: false })], NOW), 'open', 'answers');
  states(drillRow([drilled(3, 'passed'), drilled(0, 'failed', { closed: false })], NOW), 'done');
  assert.equal(drillRow([drilled(1, 'passed', { alert: null })], NOW).alert, null, 'a record that does not say is said by nobody');
  for (const v of [...JUNK, [{ darkAt: NOW + AHEAD_MS + 1, state: 'passed', closed: true }], [{ darkAt: 'x', state: 'passed' }]]) states(drillRow(v, NOW), 'unknown');
});

test('the channel: connected now, with a version only when it is a plain one', () => {
  assert.deepEqual(channelRow({ connected: true, since: 1, version: '9.8.7' }), { id: 'channel', state: 'done', version: '9.8.7' });
  assert.equal(channelRow({ connected: true, version: '<b>9</b>' }).version, null);
  assert.equal(channelRow({ connected: true, version: null }).version, null);
  states(channelRow({ connected: false, version: null }), 'open', 'away');
  for (const v of [...JUNK, { connected: 'yes' }]) states(channelRow(v), 'unknown');
});

const AGENTS = [{ key: 'chief', name: 'Inventlead' }, { key: 'quill', name: 'Quill' }, { key: 'moss', name: 'Moss' }];
const post = (agent, days, o = {}) => ({ agent, at: NOW - days * DAY_MS, title: null, text: 'x', ...o });
const feedOf = (posts, o = {}) => ({ status: 'ok', posts, pinned: { brief: null, digest: null }, unreadable: 0, dropped: 0, skipped: 0, ...o });
test('the agents: each has posted once, whenever, and somebody in the last 7 days', () => {
  assert.deepEqual(agentsRow(feedOf([post('chief', 0), post('quill', 60), post('quill', 90), post('moss', 20)]), AGENTS, NOW),
    { id: 'agents', state: 'done', of: 3, quietest: { name: 'Quill', at: NOW - 60 * DAY_MS, since: null } });
  states(agentsRow(feedOf([post('quill', 40), post('moss', 40)], { pinned: { brief: post('chief', 2), digest: null } }), AGENTS, NOW), 'done', undefined);
  // Nobody at all for longer than that: it does not work now, whoever posted before.
  const all = d => feedOf(AGENTS.map(a => post(a.key, d)));
  states(agentsRow(all(7), AGENTS, NOW), 'done');
  assert.deepEqual(agentsRow(feedOf(AGENTS.map(a => ({ agent: a.key, at: NOW - FEED_FOR_MS - 1 }))), AGENTS, NOW), { id: 'agents', state: 'open', why: 'silent', of: 3 });
  states(agentsRow(feedOf([]), AGENTS, NOW), 'open', 'silent');
  states(agentsRow(feedOf([]), AGENTS, NOW, new Map(AGENTS.map(a => [a.key, NOW - 1]))), 'open', 'silent');
});
test('the agents: one who never posted is named, and one seen before has posted', () => {
  const some = feedOf([post('chief', 0)]);
  assert.deepEqual(agentsRow(some, AGENTS, NOW), { id: 'agents', state: 'open', why: 'never', of: 3, never: ['Quill', 'Moss'] });
  assert.deepEqual(agentsRow(some, AGENTS, NOW, new Map([['quill', NOW - 9]])).never, ['Moss']);
  assert.deepEqual(agentsRow(some, AGENTS, NOW, new Map([['quill', NOW - 9], ['moss', NOW - 8]])), { id: 'agents', state: 'done', of: 3, quietest: { name: 'Quill', at: null, since: NOW - 9 } });
  // Only the roster's own, by the key the Feed's reader gives: a post that names him in its text is not his.
  assert.deepEqual(agentsRow(feedOf([post('chief', 0), post('stray', 0), post('Quill', 0), { ...post('chief', 0), title: 'moss' }]), AGENTS, NOW).never, ['Quill', 'Moss']);
  states(agentsRow(feedOf([post('stray', 0), ...AGENTS.map(a => post(a.key, 30))]), AGENTS, NOW), 'open', 'silent');
});
test('the agents: what could hide a post is "can\'t tell", and a post from the future is no post', () => {
  const some = [post('chief', 0), post('quill', 0)], moss = new Map([['moss', NOW - 9]]);
  for (const status of ['off', 'missing', 'refused']) states(agentsRow(feedOf([...some, post('moss', 0)], { status }), AGENTS, NOW), 'unknown');
  for (const o of [{ unreadable: 1 }, { dropped: 4 }]) {
    states(agentsRow(feedOf(some, o), AGENTS, NOW), 'unknown');
    states(agentsRow(feedOf(some, o), AGENTS, NOW, moss), 'done');
    states(agentsRow(feedOf([], o), AGENTS, NOW), 'unknown');
  }
  states(agentsRow(feedOf(some), AGENTS, NOW, new Map(), false), 'unknown');
  states(agentsRow(feedOf(some), AGENTS, NOW, moss, false), 'done');
  // Old posts left out are older than those here; a file that can't be read may hold a new one.
  states(agentsRow(feedOf([post('chief', 9)], { dropped: 4 }), AGENTS, NOW), 'open', 'silent');
  states(agentsRow(feedOf([post('chief', 9)], { unreadable: 1 }), AGENTS, NOW), 'unknown');
  assert.equal(agentsRow(feedOf(some, { unreadable: 1 }), AGENTS, NOW, moss).quietest, null, 'who is quietest is not known then');
  states(agentsRow(feedOf([...some, post('moss', -1)]), AGENTS, NOW), 'open', 'never');
  states(agentsRow(feedOf(some), [], NOW), 'unknown');
  for (const v of JUNK) states(agentsRow(v, AGENTS, NOW), 'unknown');
});

const step = (...items) => ({ name: 'The kiln runs alone', items });
test('a step: a tick only when every one of its items is done', () => {
  const lanes = lanesOf([{ id: A, lane: 'done' }, { id: B, lane: 'doing' }], []);
  assert.deepEqual(stepRow(step(A), 0, lanes), { id: 'step-1', state: 'done', name: 'The kiln runs alone', of: 1, ready: 1, missing: 0 });
  states(stepRow(step(A, B), 1, lanes), 'open', 'items');
  states(stepRow(step(A, 'cccccccc-gone'), 0, lanes), 'unknown');
  states(stepRow(step(B, 'cccccccc-gone'), 0, lanes), 'open');
  states(stepRow(step(A), 0, null), 'unknown');
  states(stepRow({ name: null, items: null }, 0, lanes), 'unknown');
});
test('a step: the archive holds what was done, and the board\'s own word comes first', () => {
  states(stepRow(step(A), 0, lanesOf([], [{ id: A }])), 'done');
  states(stepRow(step(A), 0, lanesOf([{ id: A, lane: 'idea' }], [{ id: A }])), 'open');
  states(stepRow(step(A), 0, lanesOf([], null)), 'unknown');
  assert.equal(lanesOf(null, [{ id: A }]), null);
  assert.equal(lanesOf({ todos: [] }, []), null);
  assert.equal(lanesOf([null, { id: 4 }], [null]).size, 0);
});

// ---- config ----

test('config: no block is the six rows, `off` takes the card out, and a slip shows as a row', () => {
  assert.deepEqual(readRetireConfig({}), { on: true, steps: [], problems: [] });
  assert.deepEqual(readRetireConfig({ retire: { off: true, steps: 'x' } }), { on: false, steps: [], problems: [] });
  assert.deepEqual(readRetireConfig({ retire: { steps: [{ name: ' Kiln ', items: [A, A] }] } }), { on: true, steps: [{ name: 'Kiln', items: [A] }], problems: [] });
  for (const retire of ['x', [], { steps: 'x' }]) { const r = readRetireConfig({ retire }); assert.deepEqual([r.on, r.steps, r.problems.length], [true, [{ name: null, items: null }], 1]); }
  for (const bad of [null, {}, { name: 'x' }, { name: 'x', items: [] }, { name: 'x', items: ['short'] }, { name: 'x', items: [`${A}\n`] }, { name: 'x', items: A }]) {
    const r = readRetireConfig({ retire: { steps: [bad] } });
    assert.deepEqual([r.steps.length, r.steps[0].items, r.problems.length], [1, null, 1], JSON.stringify(bad));
  }
  for (const name of ['', ' ', 'a\nb', 'a\u202eb', 'x'.repeat(81), 4]) assert.deepEqual(readRetireConfig({ retire: { steps: [{ name, items: [A] }] } }).steps, [{ name: null, items: null }]);
  const many = readRetireConfig({ retire: { steps: Array.from({ length: STEPS_MAX + 2 }, () => ({ name: 'x', items: [A] })) } });
  assert.deepEqual([many.steps.length, many.steps.at(-1), many.problems.length], [STEPS_MAX + 1, { name: null, items: null }, 1]);
  assert.deepEqual(readRetireConfig({ retire: { off: 'yes' } }).on, true);
});

// ---- Discord itself ----

const FILE = { on: true, why: 'file', at: 1000 }, FEEDS = { on: true, why: 'file' }, LEFT_OUT = { at: 1001, discord: false };
test('Discord is off only with its own switch, a start after it that says so, and the feeds\' switch', () => {
  const sw = o => switchOf({ plugin: FILE, launch: LEFT_OUT, feeds: FEEDS, ...o });
  assert.equal(sw({}), 'off');
  assert.equal(sw({ plugin: { on: false, why: 'missing', at: null } }), 'none');
  assert.equal(sw({ plugin: { on: false, why: 'link', at: null } }), 'odd');
  for (const at of [1000, 999]) for (const discord of [true, null]) assert.equal(sw({ launch: { at, discord } }), 'waits');
  // Off and on again with no start between: not off yet, and it does not wait to leave Discord out.
  for (const at of [1000, 999]) assert.equal(sw({ launch: { at, discord: false } }), 'again');
  // A start from before the field, and one that kept Discord: never off, whatever the feeds say.
  for (const feeds of [FEEDS, null, { on: false, why: 'missing' }]) {
    for (const discord of [null, undefined, 'false', 0]) assert.equal(sw({ launch: { at: 1001, discord }, feeds }), 'unsaid');
    assert.equal(sw({ launch: { at: 1001, discord: true }, feeds }), 'kept');
  }
  assert.equal(sw({ feeds: { on: false, why: 'missing' } }), 'feeds');
  for (const o of [{ plugin: null }, { plugin: { on: false, why: 'EACCES' } }, { plugin: { on: true } }, { launch: null }, { launch: { discord: false } }, { feeds: null }, { feeds: { on: false, why: 'EACCES' } }]) assert.equal(sw(o), 'unknown', JSON.stringify(o));
});

test('the two files are read by the switch\'s own rule, and by their own times', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'ccr-retire-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const flag = join(dir, 'flag'), launch = join(dir, 'launch.json');
  assert.deepEqual(readPluginSwitch(flag), { on: false, why: 'missing', at: null });
  assert.equal(await readLaunch(launch), null);
  await writeFile(flag, ''); await utimes(flag, 50, 50);
  await writeFile(launch, '{"pid":1,"discord":false}', { mode: 0o600 }); await utimes(launch, 60, 60);
  assert.deepEqual(readPluginSwitch(flag), { on: true, why: 'file', at: 50e3 });
  assert.deepEqual(await readLaunch(launch), { at: 60e3, discord: false });
  await symlink(flag, join(dir, 'link')); await mkdir(join(dir, 'folder'));
  assert.deepEqual(readPluginSwitch(join(dir, 'link')), { on: false, why: 'link', at: null });
  await symlink(launch, join(dir, 'launch-link'));
  assert.equal(await readLaunch(join(dir, 'launch-link')), null);
  assert.equal(await readLaunch(join(dir, 'folder')), null);
  assert.equal(await readLaunch(launch, { uid: -1 }), null);
  await chmod(launch, 0o622);
  assert.equal(await readLaunch(launch), null, 'somebody else can write it');
  await chmod(launch, 0o600);
  const as = async raw => { await writeFile(launch, raw); return readLaunch(launch); };
  for (const [raw, discord] of [['{"pid":1}', null], ['{"discord":true}', true], ['{"discord":"false"}', null], ['{"discord":0}', null], ['{"discord":null}', null], ['{"Discord":false}', null]]) assert.equal((await as(raw)).discord, discord, raw);
  for (const raw of ['', '{"discord":fal', '[]', 'false', 'null']) assert.equal(await as(raw), null, raw);
  const long = n => `{"discord":false}${' '.repeat(n - 17)}`;
  assert.equal((await as(long(LAUNCH_MAX_BYTES))).discord, false);
  assert.equal(await as(long(LAUNCH_MAX_BYTES + 1)), null, 'past its size');
});

test('an empty ledger is no drill, and one that can\'t be read is not', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'ccr-retire-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'drill.json'), store = createSentStore(path);
  assert.equal(await ledgerPlain(store, path), true, 'none there');
  await writeFile(path, '{"v":1,"drills":[]}');
  assert.equal(await ledgerPlain(store, path), true);
  await writeFile(path, '{"v":1,"dri');
  assert.equal(await ledgerPlain(store, path), false);
  await rm(path); await symlink(join(dir, 'x'), path);
  assert.equal(await ledgerPlain(store, path), false, 'a link that leads nowhere is there');
  assert.equal(await ledgerPlain(store, path, { lstat: () => { throw Object.assign(new Error('x'), { code: 'EACCES' }); } }), false);
});

test('the drill hands out what is over, with his answer on the backup alert and whether it is final', async () => {
  const id = c => c.repeat(16), T = NOW - 5 * DAY_MS;
  const kept = (c, o) => ({ id: id(c), state: 'back', askedAt: T, darkAt: T, until: T + 480e3, backAt: T + 480e3, notReady: [], answers: { alert: 'yes', jarvis: 'yes', prompt: 'yes' }, closedAt: T + 9e5, fedAt: T, toldAt: T, ...o });
  const store = { read: async () => ({ v: 1, drills: [kept('a', { answers: { alert: 'no', jarvis: 'yes', prompt: 'yes' } }), kept('b', { darkAt: T + 9e5, until: T + 9e5 + 480e3, backAt: T + 9e5 + 480e3, closedAt: null })] }), write: async () => {} };
  const drill = createDrill({ store, markerPath: '/nowhere', startedAt: NOW, now: () => NOW, log: () => {} });
  await drill.load();
  assert.deepEqual(drill.results(), [{ darkAt: T, state: 'failed', alert: 'no', closed: true }, { darkAt: T + 9e5, state: 'passed', alert: 'yes', closed: false }]);
});

// ---- the whole ----

const ALL = () => ({
  backup: () => ({ topic: 'here', provenAt: NOW - 1 }), iphones: () => [{ name: 'A phone', push: true }], feeds: () => FEEDS, feedsSince: () => NOW - 7,
  drills: () => [drilled(1, 'passed')], proof: () => PROOF, channel: () => ({ connected: true, version: '9.8.7' }), feed: async () => feedOf(AGENTS.map(a => post(a.key, 1))),
  board: async () => [{ id: A, lane: 'done' }], archived: async () => [], plugin: () => ({ on: false, why: 'missing', at: null }), launch: () => LEFT_OUT
});
function rig({ reads = {}, steps = [step(A)], kept = {}, ...opts } = {}) {
  const r = { now: NOW, saved: [], logs: [], file: kept, fails: false };
  r.reads = { ...ALL(), ...reads };
  r.store = { read: async () => r.file, write: async v => { if (r.fails) throw Object.assign(new Error('x'), { code: 'ENOSPC' }); r.saved.push(v); r.file = v; } };
  r.retire = createRetire({ steps, agents: AGENTS, reads: r.reads, store: r.store, now: () => r.now, readMs: 40, keepMs: 0, gone: () => r.file === null, log: l => r.logs.push(l), ...opts });
  return r;
}
const SEEN = Object.fromEntries(AGENTS.map(a => [a.key, NOW - 30 * DAY_MS]));
test('all read: every row in its order, the step last, and nothing written', async () => {
  const r = rig({ kept: { seen: SEEN } });
  await r.retire.load();
  const v = await r.retire.view();
  assert.deepEqual([v.state, v.switch, v.steps, v.at], ['left', 'none', true, NOW]);
  assert.deepEqual(v.rows.map(x => [x.id, x.state]), [...ROWS, 'step-1'].map(id => [id, 'done']));
  assert.equal(v.rows[2].at, NOW - 7);
  assert.deepEqual(r.saved, []);
});
test('each source alone: gone, thrown or too slow makes its own row "can\'t tell" and no other', async () => {
  const rowOf = { backup: 'backup', iphones: 'iphone', feeds: 'feeds', drills: 'drill', proof: 'days', channel: 'channel', feed: 'agents', board: 'step-1' };
  for (const [name, id] of Object.entries(rowOf)) for (const how of [undefined, () => { throw new Error('x'); }, async () => { throw new Error('x'); }, () => new Promise(() => {}), () => null]) {
    const v = await rig({ reads: { [name]: how } }).retire.view();
    // The days are counted from the feeds' switch, so with that unread they can't be told either.
    assert.deepEqual(v.rows.filter(x => x.state !== 'done').map(x => [x.id, x.state]), [[id, 'unknown'], ...(id === 'feeds' ? [['days', 'unknown']] : [])], `${name} ${how}`);
  }
});
test('without steps the board is never read, and the answer says that there are none', async () => {
  let asked = 0;
  const v = await rig({ steps: [], reads: { board: () => { asked++; }, archived: () => { asked++; } } }).retire.view();
  assert.deepEqual([v.steps, v.rows.length, asked], [false, 7, 0]);
});
test('asks close together share one look, one at a time, and a clock set back asks again', async () => {
  let n = 0;
  const r = rig({ keepMs: KEEP_MS, reads: { channel: () => { n++; return { connected: true, version: null }; } } });
  await Promise.all([r.retire.view(), r.retire.view()]);
  r.now += KEEP_MS - 1; await r.retire.view();
  assert.equal(n, 1);
  r.now += 1; await r.retire.view();
  assert.equal(n, 2);
  r.now -= DAY_MS; await r.retire.view();
  assert.equal(n, 3);
});

test('off: said for 14 days from when it was first seen, then gone, and a restart does not say it again', async () => {
  const r = rig({ reads: { plugin: () => FILE, drills: () => null }, kept: { seen: SEEN } });
  await r.retire.load();
  assert.deepEqual(await r.retire.view(), { state: 'off', at: NOW, rows: [] });
  assert.deepEqual(r.saved, [{ offAt: NOW, seen: SEEN }]);
  r.now = NOW + SAID_FOR_MS - 1;
  assert.equal((await r.retire.view()).state, 'off');
  r.now = NOW + SAID_FOR_MS;
  assert.equal((await r.retire.view()).state, 'gone');
  assert.equal(r.saved.length, 1);
  const again = rig({ reads: { plugin: () => FILE }, kept: r.file });
  await again.retire.load(); again.now = r.now;
  assert.equal((await again.retire.view()).state, 'gone');
  assert.equal(again.saved.length, 0);
});
test('off, then a read that fails: it stays off; plainly back on, the rows are back', async () => {
  const r = rig({ reads: { plugin: () => FILE }, kept: { seen: SEEN } });
  await r.retire.load();
  await r.retire.view();
  for (const [name, bad] of [['plugin', () => null], ['plugin', () => ({ on: false, why: 'EACCES', at: null })], ['launch', () => null], ['feeds', () => null]]) {
    const good = r.reads[name]; r.reads[name] = bad;
    assert.equal((await r.retire.view()).state, 'off', name);
    r.reads[name] = good;
  }
  r.reads.plugin = () => ({ on: false, why: 'missing', at: null });
  assert.equal((await r.retire.view()).state, 'left');
  assert.equal('offAt' in r.saved.at(-1), false);
  r.now += 5 * DAY_MS; r.reads.plugin = () => FILE;
  assert.equal((await r.retire.view()).state, 'off', 'a second switch day is said again');
  r.now += SAID_FOR_MS - 1;
  assert.equal((await r.retire.view()).state, 'off', 'for 14 days of its own');
});
test('a switch made after the last switch day is a new one, though nobody looked in between', async () => {
  const T = NOW - 20 * DAY_MS;
  const day = async at => {
    const r = rig({ kept: { offAt: T, seen: SEEN }, reads: { plugin: () => ({ ...FILE, at }), launch: () => ({ at: NOW - 1, discord: false }) } });
    await r.retire.load();
    return [(await r.retire.view()).state, r.saved, (await r.retire.view()).state, r.saved.length];
  };
  for (const at of [T - 1, T]) assert.deepEqual(await day(at), ['gone', [], 'gone', 0]);
  assert.deepEqual(await day(T + 1), ['off', [{ offAt: NOW, seen: SEEN }], 'off', 1]);
});
test('the count: told of each switch day, shown until the card goes, and then one event', async () => {
  const marks = [], told = [], v = { off: true, whole: true, since: NOW, alerts: 3 };
  let answers = { status: 'made' };
  let ran = 0;
  const count = { ran: () => { ran++; }, mark: at => marks.push(at), view: () => v }, tell = async f => { told.push(f); return answers; };
  const r = rig({ kept: { seen: SEEN }, count, tell });
  await r.retire.load();
  assert.equal((await r.retire.view()).count, v, 'the days before are shown too');
  r.reads.plugin = () => ({ on: false, why: 'EACCES', at: null });
  await r.retire.pass();
  assert.equal(ran, 1, 'its sign at each look of the timer, whatever the switch reads');
  assert.deepEqual(marks, [null], 'a switch that can\'t be read is no word that Discord is on');
  r.reads.plugin = () => FILE;
  await r.retire.pass();
  assert.deepEqual([marks, r.saved.at(-1).offAt], [[null, NOW], NOW], 'nobody at the page');
  assert.deepEqual(await r.retire.view(), { state: 'off', at: NOW, rows: [], count: v });
  r.now = NOW + SAID_FOR_MS - 1; await r.retire.pass();
  assert.deepEqual(told, []);
  r.now = NOW + SAID_FOR_MS; answers = { status: 'away' }; await r.retire.pass();
  assert.deepEqual(told, [{ ...v, days: 14 }]);
  assert.equal('told' in r.file, false);
  answers = { status: 'made' }; await r.retire.pass(); await r.retire.pass();
  assert.equal(told.length, 2, 'tried again until it was made, then never again');
  assert.deepEqual(await r.retire.view(), { state: 'gone', at: r.now, rows: [] });
  const again = rig({ kept: r.file, reads: { plugin: () => FILE }, count, tell }); again.now = r.now;
  await again.retire.load(); await again.retire.pass();
  assert.equal(told.length, 2, 'nor after a restart');
  // Back on, and off again: the card goes at once, and a new 14 days with an event of its own.
  again.reads.plugin = () => ({ on: false, why: 'missing', at: null }); await again.retire.pass();
  assert.deepEqual([marks.at(-1), 'told' in again.file, (await again.retire.view()).state], [null, false, 'left']);
  again.reads.plugin = () => FILE; again.now += DAY_MS; const second = again.now; await again.retire.pass();
  assert.equal(marks.at(-1), second);
  again.now = second + SAID_FOR_MS; await again.retire.pass();
  assert.equal(told.length, 3);
});
test('an event is asked for again until it was made', async () => {
  for (const [status, n] of [['made', 1], ['held', 2], ['off', 2], ['refused', 2], [undefined, 2]]) {
    let told = 0;
    const r = rig({ kept: { seen: SEEN }, reads: { plugin: () => FILE }, count: { ran: () => {}, mark: () => {}, view: () => ({ off: true }) }, tell: async () => { told++; return { status }; } });
    await r.retire.load(); await r.retire.pass(); r.now += SAID_FOR_MS; await r.retire.pass(); await r.retire.pass();
    assert.equal(told, n, status);
  }
});
test('with no count the card is what it was, for as long as it is told, and there is no event', async () => {
  let told = 0;
  const r = rig({ kept: { seen: SEEN }, reads: { plugin: () => FILE }, saidMs: DAY_MS, tell: async () => { told++; } });
  await r.retire.load(); await r.retire.pass(); r.now += DAY_MS; await r.retire.pass();
  assert.deepEqual([(await r.retire.view()).state, told], ['gone', 0]);
});
test('the switch made, and not yet counted: the rows stay, and the answer says which', async () => {
  assert.equal((await rig({ reads: { plugin: () => FILE, launch: () => ({ at: 900, discord: true }) } }).retire.view()).switch, 'waits');
  assert.equal((await rig({ reads: { plugin: () => FILE, launch: () => ({ at: 900, discord: false }) } }).retire.view()).switch, 'again');
  for (const [discord, word] of [[null, 'unsaid'], [true, 'kept']]) {
    const r = rig({ reads: { plugin: () => FILE, launch: () => ({ at: 1001, discord }) } });
    const v = await r.retire.view();
    assert.deepEqual([v.state, v.switch, v.rows.length], ['left', word, 8]);
    // Off, and then such a start: the rows are back.
    r.reads.launch = () => LEFT_OUT; assert.equal((await r.retire.view()).state, 'off');
    r.reads.launch = () => ({ at: 1002, discord }); assert.equal((await r.retire.view()).state, 'left');
  }
  assert.equal((await rig({ reads: { plugin: () => FILE, feeds: () => ({ on: false, why: 'missing' }) } }).retire.view()).switch, 'feeds');
});
test('a disk that takes no write says so once, and a record that is not one is dropped', async () => {
  const r = rig({ reads: { plugin: () => FILE } });
  r.fails = true;
  assert.equal((await r.retire.view()).state, 'off');
  assert.equal(r.logs.length, 1);
  assert.match(r.logs[0], /ENOSPC/);
  r.reads.plugin = () => ({ on: false, why: 'missing', at: null });
  assert.equal((await r.retire.view()).state, 'left');
  assert.equal(r.logs.length, 1, 'the second failed write is not said');
  for (const offAt of ['x', null, NOW + DAY_MS, -1]) {
    const k = rig({ kept: { offAt }, reads: { plugin: () => null } });
    await k.retire.load();
    assert.equal((await k.retire.view()).state, 'left', String(offAt));
  }
});

// ---- who was seen in the Feed ----

const agentsOf = async r => (await r.retire.view()).rows.find(x => x.id === 'agents');
const feedNow = (...posts) => async () => feedOf(posts);
test('seen once is kept: the first day, written once, and it holds across a restart when the post is gone', async () => {
  const r = rig({ kept: null, reads: { feed: feedNow(post('chief', 0), post('quill', 50)) } });
  await r.retire.load();
  assert.deepEqual([(await agentsOf(r)).why, r.saved], ['never', [{ seen: { chief: NOW, quill: NOW } }]], 'no file yet is a plain start');
  r.now += DAY_MS;
  r.reads.feed = feedNow(post('chief', -1), post('moss', -1));
  assert.equal((await agentsOf(r)).state, 'done');
  assert.deepEqual(r.saved.slice(1), [{ seen: { chief: NOW, quill: NOW, moss: NOW + DAY_MS } }]);
  const again = rig({ kept: r.file, reads: { feed: async () => feedOf([post('chief', 0)], { dropped: 9 }) } });
  again.now = r.now; await again.retire.load();
  const row = await agentsOf(again);
  assert.deepEqual([row.state, row.quietest], ['done', { name: 'Quill', at: null, since: NOW }]);
  assert.deepEqual([again.saved, again.logs], [[], []]);
});
test('a record that can\'t be read names nobody, also after a restart, until every agent is in it again', async () => {
  const many = Object.fromEntries(Array.from({ length: SEEN_MAX + 1 }, (_, i) => [`a${i}`, NOW]));
  for (const kept of [{}, { offAt: 5 }, { seen: [] }, { seen: null }, { seen: { quill: 'x' } }, { seen: { quill: NOW + DAY_MS } }, { seen: { 'Not a key': NOW } }, { seen: many }]) {
    const r = rig({ kept, reads: { feed: feedNow(post('chief', 0)) } });
    await r.retire.load();
    assert.deepEqual([(await agentsOf(r)).state, r.logs.length], ['unknown', 1], JSON.stringify(kept).slice(0, 80));
    assert.deepEqual([r.file.seen, r.file.part], [{ chief: NOW }, true]);
    const next = rig({ kept: r.file, reads: { feed: feedNow(post('chief', 0), post('quill', 3)) } });
    await next.retire.load();
    assert.deepEqual([(await agentsOf(next)).state, next.logs.length], ['unknown', 0], 'still not whole');
    next.reads.feed = feedNow(post('chief', 0), post('moss', 0));
    assert.equal((await agentsOf(next)).state, 'done');
    assert.equal('part' in next.file, false);
  }
});
test('the record fits its file, is never overfilled, and a write that fails or hangs is tried again', async () => {
  const agents = Array.from({ length: SEEN_MAX + 1 }, (_, i) => ({ key: `${'k'.repeat(37)}-${String(i).padStart(2, '0')}`, name: `N${i}` }));
  const full = rig({ kept: null, reads: { plugin: () => FILE, feed: async () => feedOf(agents.slice(0, SEEN_MAX).map(a => post(a.key, 0))) }, agents });
  full.reads.plugin = () => ({ on: false, why: 'missing', at: null });
  await full.retire.load();
  assert.equal((await agentsOf(full)).state, 'unknown', 'a full record can\'t say never');
  full.reads.feed = async () => feedOf(agents.map(a => post(a.key, 0)));
  assert.equal((await agentsOf(full)).state, 'done');
  assert.equal(Object.keys(full.file.seen).length, SEEN_MAX);
  assert.ok(JSON.stringify({ offAt: NOW, ...full.file, part: true }, null, 2).length <= RETIRE_FILE_MAX_BYTES);

  const r = rig({ kept: null });
  await r.retire.load();
  r.fails = true; await r.retire.view(); await r.retire.view();
  assert.deepEqual([r.logs.length, r.saved.length], [1, 0]);
  r.fails = false; await r.retire.view();
  assert.deepEqual(r.saved, [{ seen: { chief: NOW, quill: NOW, moss: NOW } }]);
  let writes = 0;
  const slow = rig({ kept: null, reads: { feed: feedNow(post('chief', 0)) } }); slow.store.write = () => { writes++; return new Promise(() => {}); };
  assert.equal((await slow.retire.view()).state, 'left');
  slow.reads.feed = feedNow(post('chief', 0), post('quill', 0));
  await slow.retire.view();
  assert.equal(writes, 1, 'one at a time');
});
test('no file is told from one that can\'t be read', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'retire-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'retire.json'), store = createSentStore(path, { maxBytes: RETIRE_FILE_MAX_BYTES });
  const row = async () => { const r = createRetire({ agents: AGENTS, reads: { feed: feedNow(post('chief', 0)) }, store, gone: () => fileGone(path), now: () => NOW, readMs: 400, keepMs: 0, log: () => {} }); await r.load(); return (await r.view()).rows.at(-1); };
  assert.equal((await row()).why, 'never');
  assert.equal((await row()).why, 'never', 'as this server wrote it');
  await writeFile(path, `{"seen":{"chief":${NOW},"moss":1}}${' '.repeat(RETIRE_FILE_MAX_BYTES)}`);
  assert.equal((await row()).state, 'unknown', 'past its size');
  await writeFile(path, '{"seen":{"chi');
  assert.equal((await row()).state, 'unknown', 'cut short');
});

// ---- who may ask, and the wiring ----

const call = async (routes, { method = 'GET', headers = {} } = {}) => {
  const out = {};
  const res = { headersSent: false, writeHead: (code, h) => { out.code = code; out.headers = h; }, end: b => { out.body = b ? JSON.parse(b) : null; } };
  await routes.handler({ method, url: RETIRE_PATH, headers }, res);
  return out;
};
test('the route: a paired device and the owner\'s login, reads only, and 404 when taken out', async () => {
  const devices = { authenticate: c => (c === 'good' ? { id: 'd' } : null) };
  const routes = createRetireRoutes({ retire: { view: async () => ({ state: 'gone' }) }, devices, login: 'owner@example.test', log: () => {} });
  const good = { cookie: 'good', 'tailscale-user-login': 'Owner@example.test' };
  const ok = await call(routes, { headers: good });
  assert.deepEqual([ok.code, ok.body, ok.headers['Cache-Control']], [200, { state: 'gone' }, 'no-store']);
  assert.equal((await call(routes, { headers: { cookie: 'good' } })).code, 403);
  assert.equal((await call(routes, { headers: { ...good, cookie: 'bad' } })).code, 401);
  for (const method of ['POST', 'PUT', 'DELETE']) assert.equal((await call(routes, { method, headers: good })).code, 405);
  assert.equal((await call(createRetireRoutes({ retire: null, devices }), { headers: good })).code, 404);
  assert.equal((await call(createRetireRoutes({ retire: null, devices }), {})).code, 401, 'what is out is said to a paired device only');
  assert.equal((await call(createRetireRoutes({ retire: { view: async () => ({}) } }), { headers: good })).code, 401, 'no chat, no device');
  const said = [];
  const broke = await call(createRetireRoutes({ retire: { view: async () => { throw new Error('/a/path'); } }, devices, log: (...a) => said.push(a.join(' ')) }), { headers: good });
  assert.deepEqual([broke.code, broke.body], [500, { error: 'internal error' }]);
  assert.equal(said.join().includes('/a/path'), false);
  assert.deepEqual([routes.owns('/api/retire'), routes.owns('/api/retire/x')], [true, false]);
});

test('the server: the parts\' own answers, the board from its file, and nothing in the dashboard', async () => {
  const read = f => readFile(new URL(f, import.meta.url), 'utf8');
  const server = await read('../server.mjs');
  for (const line of [
    'backup: () => backupTopic.status(),',
    'iphones: () => chatDevices.list().filter(d => !d.revokedAt && countedDevices().includes(d.id)).map(d => ({ name: d.name, push: d.push && push.on() })),',
    "drills: async () => { const list = drill.results(); return list.length > 0 || await ledgerPlain(drillFile, join(HERE, 'data', 'drill.json')) ? list : null; },",
    'channel: () => socketRouter.channelLine()',
    'feeds: () => readDiscordSwitch(DISCORD_SWITCH_PATH),',
    'feedsSince: () => { const v = discordSwitchView(); return v?.on === true ? v.since : null; },',
    'proof: () => reached.proof(retireReads.feedsSince()),',
    'feed: () => feedReader.read(),',
    "board: async () => JSON.parse(await readFile(TODOS_PATH, 'utf8')),",
    'archived: async () => (await todos.archived()).items,',
    'plugin: () => readPluginSwitch(pluginSwitchPath),',
    'const pluginSwitchPath = join(stateDir, PLUGIN_SWITCH_NAME);',
    'launch: () => readLaunch(join(stateDir, LAUNCH_NAME))',
    'await retire.load();',
    "const retirePath = join(HERE, 'data', 'retire.json');",
    'store: retireFile, gone: () => fileGone(retirePath),',
    'const retireRoutes = createRetireRoutes({ retire, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });',
    "if (retireRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return retireRoutes.handler(req, res);"
  ]) assert.ok(server.includes(line), line);
  assert.equal(/retire/i.test(await read('../routes.mjs')), false, '/api/dashboard and the rest of the API know nothing of it');
  // It writes one small file of its own through its store, and has no way to anything else.
  const lib = await read('../lib/retire.mjs');
  assert.deepEqual([...lib.matchAll(/from '([^']+)'/g)].map(m => m[1]).sort(), ['./channel-health.mjs', './discord-switch.mjs', './own-file.mjs', './reached.mjs', './roster.mjs', 'node:fs']);
  assert.deepEqual([...lib.matchAll(/import \{ ([^}]+) \} from 'node:fs'/g)].map(m => m[1]), ['lstatSync']);
  assert.deepEqual(readRetireConfig(JSON.parse(await read('../config.example.json'))).problems, []);
});
