// The Discord switch's watch (lib/discord-switch-watch.mjs; board e5157761, Ultron's 12-15
// M7): every change is told once, a start with the switch on and no record is told, and
// the first-seen time is the Control Room's own. Fakes for the switch and the alert; the
// record goes through the real lib/sent-store.mjs in a temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSwitchWatch, feedDisagrees, feedLine, SWITCH_WORDS, SWITCH_WATCH_MS, SWITCH_ALERT_RETRY_MS, SWITCH_STATE_FILE, FEED_GRACE_MS, FEED_TELL_GAP_MS, FEED_TRIED } from '../lib/discord-switch-watch.mjs';
import { DISCORD_VALUES } from '../lib/feed.mjs';
import { createSentStore } from '../lib/sent-store.mjs';
import { NTFY, isNtfyTitle } from '../lib/ntfy-note.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

async function rig(t, { on = false, record = undefined, alertAnswer = () => true, eventAnswer = () => ({ status: 'made' }), withEvent = false, feed = null } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'dsww-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const path = join(dir, SWITCH_STATE_FILE);
  if (record !== undefined) await writeFile(path, typeof record === 'string' ? record : JSON.stringify(record));
  const state = { on, wall: 1_000_000, mono: 0 };
  const told = [];
  const asked = [];
  const lines = [];
  const store = createSentStore(path);
  const watch = createSwitchWatch({
    read: () => ({ on: state.on, why: state.on ? 'file' : 'missing' }),
    store,
    alert: async kind => { told.push(kind); return alertAnswer(kind); },
    ...(withEvent ? { event: async (kind, fields) => { asked.push([kind, fields]); return eventAnswer(kind); } } : {}),
    ...(feed ? { feed } : {}),
    now: () => state.wall,
    mono: () => state.mono,
    log: l => lines.push(l)
  });
  const saved = async () => JSON.parse(await readFile(path, 'utf8'));
  return { watch, state, told, asked, lines, path, saved, store };
}

test('no record and the switch off: a record starts quietly, with this server\'s time', async t => {
  const r = await rig(t);
  assert.deepEqual(await r.watch.start(), { on: false, since: 1_000_000 });
  assert.deepEqual(r.told, []);
  assert.deepEqual(await r.saved(), { on: false, since: 1_000_000 });
  assert.equal((await stat(r.path)).mode & 0o777, 0o600);
});

test('no record and the switch on: told once ("started with it on"), and not again at the next start', async t => {
  const r = await rig(t, { on: true });
  assert.deepEqual(await r.watch.start(), { on: true, since: 1_000_000 });
  assert.deepEqual(r.told, ['start-on']);
  assert.ok(r.lines.includes('discord switch: it reads on at start, with no record of when that began'));
  await r.watch.pass();
  assert.deepEqual(r.told, ['start-on'], 'told once');
  // A restart: the record says on, the switch is on: nothing told, the first-seen time kept.
  const again = createSwitchWatch({ read: () => ({ on: true, why: 'file' }), store: r.store, alert: async k => { r.told.push(k); return true; }, now: () => 9_999_999, log: () => {} });
  assert.deepEqual(await again.start(), { on: true, since: 1_000_000 });
  assert.deepEqual(r.told, ['start-on']);
});

test('a record that differs from the switch at start is a change while the server was down: told', async t => {
  const on = await rig(t, { on: true, record: { on: false, since: 5 } });
  assert.deepEqual(await on.watch.start(), { on: true, since: 1_000_000 });
  assert.deepEqual(on.told, ['on']);
  assert.deepEqual(await on.saved(), { on: true, since: 1_000_000 });
  const off = await rig(t, { on: false, record: { on: true, since: 5 } });
  await off.watch.start();
  assert.deepEqual(off.told, ['off']);
  const same = await rig(t, { on: true, record: { on: true, since: 5 } });
  assert.deepEqual(await same.watch.start(), { on: true, since: 5 }, 'the first-seen time is the record\'s, never a file time');
  assert.deepEqual(same.told, []);
});

test('a record that is no record (junk, wrong types, a link) reads as none', async t => {
  for (const record of ['not json', '[]', { on: 'yes', since: 5 }, { on: true, since: 'x' }, { on: true }, { since: 5 }, { on: true, since: null }]) {
    const r = await rig(t, { on: true, record });
    await r.watch.start();
    assert.deepEqual(r.told, ['start-on'], JSON.stringify(record));
  }
});

test('a pass tells each change once; the same state tells nothing', async t => {
  const r = await rig(t);
  await r.watch.start();
  await r.watch.pass();
  assert.deepEqual(r.told, []);
  r.state.on = true;
  r.state.wall = 2_000_000;
  await r.watch.pass();
  assert.deepEqual(r.told, ['on']);
  assert.deepEqual(r.watch.view(), { on: true, since: 2_000_000 });
  assert.deepEqual(await r.saved(), { on: true, since: 2_000_000 });
  await r.watch.pass();
  r.state.on = false;
  await r.watch.pass();
  assert.deepEqual(r.told, ['on', 'off']);
  assert.ok(r.lines.includes('discord switch: it now reads on (Discord is switched off)'));
  assert.ok(r.lines.includes('discord switch: told (on)'));
});

test('a change not told is owed: tried again on a pass only after the retry wait, until it goes; a newer change takes its place', async t => {
  let ok = false;
  const r = await rig(t, { alertAnswer: () => ok });
  await r.watch.start();
  r.state.on = true;
  await r.watch.pass();
  assert.deepEqual(r.told, ['on']);
  assert.ok(r.lines.some(l => l.startsWith('discord switch: telling the owner failed (on); tried again on a pass at least 15 min on')));
  r.state.mono += SWITCH_ALERT_RETRY_MS - 1;
  await r.watch.pass();
  assert.deepEqual(r.told, ['on'], 'not before the wait');
  r.state.mono += 1;
  await r.watch.pass();
  assert.deepEqual(r.told, ['on', 'on']);
  // A newer change is tried at once, whatever the wait.
  r.state.on = false;
  await r.watch.pass();
  assert.deepEqual(r.told, ['on', 'on', 'off']);
  ok = true;
  r.state.mono += SWITCH_ALERT_RETRY_MS;
  await r.watch.pass();
  assert.deepEqual(r.told, ['on', 'on', 'off', 'off']);
  r.state.mono += SWITCH_ALERT_RETRY_MS;
  await r.watch.pass();
  assert.equal(r.told.length, 4, 'told: nothing owed');
  // Only `true` is sent: a throw, or anything else, is not.
  for (const answer of [() => { throw new Error('x'); }, () => ({ sent: true }), () => 'yes']) {
    const x = await rig(t, { on: true, alertAnswer: answer });
    await x.watch.start();
    x.state.mono += SWITCH_ALERT_RETRY_MS;
    await x.watch.pass();
    assert.equal(x.told.length, 2, String(answer));
  }
});

test('a change while its alert is still going: the newer one is owed and goes on the next pass', async t => {
  let release = null;
  const r = await rig(t);
  const told = [];
  const watch = createSwitchWatch({
    read: () => ({ on: r.state.on }), store: r.store, now: () => r.state.wall, mono: () => r.state.mono, log: () => {},
    alert: kind => { told.push(kind); return kind === 'on' ? new Promise(res => { release = res; }) : true; }
  });
  await watch.start();
  r.state.on = true;
  const first = watch.pass();
  // The alert starts after a write to disk, so this waits by the clock, not a count of turns.
  for (const end = Date.now() + 10e3; Date.now() < end && told.length === 0;) await new Promise(res => setTimeout(res, 2));
  assert.deepEqual(told, ['on'], 'the first alert is under way');
  r.state.on = false;
  await watch.pass(); // held: one alert at a time
  assert.deepEqual(told, ['on']);
  release(true);
  await first;
  await watch.pass();
  assert.deepEqual(told, ['on', 'off'], 'the newer change, at the next pass');
  await watch.pass();
  assert.deepEqual(told, ['on', 'off']);
});

test('a record that can\'t be written is said once a spell, and the change is still told', async () => {
  const told = [], lines = [];
  let fail = true;
  let on = true;
  const watch = createSwitchWatch({
    read: () => ({ on }), store: { read: async () => ({}), write: async () => { if (fail) throw Object.assign(new Error('x'), { code: 'ENOSPC' }); } },
    alert: async k => { told.push(k); return true; }, log: l => lines.push(l)
  });
  await watch.start();
  assert.deepEqual(told, ['start-on']);
  on = false;
  await watch.pass();
  assert.deepEqual(told, ['start-on', 'off']);
  assert.equal(lines.filter(l => l.includes('could not be written (ENOSPC)')).length, 1, 'once a spell');
  // A write that works ends the spell; the next failure is said again.
  fail = false;
  on = true;
  await watch.pass();
  fail = true;
  on = false;
  await watch.pass();
  assert.equal(lines.filter(l => l.includes('could not be written (ENOSPC)')).length, 2);
  // A store whose read throws is no record.
  const thrown = createSwitchWatch({ read: () => ({ on: true }), store: { read: async () => { throw new Error('x'); }, write: async () => {} }, alert: async k => { told.push(k); return true; }, log: () => {} });
  told.length = 0;
  await thrown.start();
  assert.deepEqual(told, ['start-on']);
});

test('a pass before the start does nothing; the view is null until then', async t => {
  const r = await rig(t, { on: true });
  assert.equal(r.watch.view(), null);
  await r.watch.pass();
  assert.deepEqual(r.told, []);
});

test('the words: fixed, no path, no time; the ntfy titles are known ones', () => {
  assert.deepEqual(Object.keys(SWITCH_WORDS).sort(), ['off', 'on', 'start-on']);
  for (const w of Object.values(SWITCH_WORDS)) {
    assert.doesNotMatch(w, /[/~]|\d/, w);
  }
  assert.equal(isNtfyTitle(NTFY.discordOff), true);
  assert.equal(isNtfyTitle(NTFY.discordOn), true);
  assert.equal(SWITCH_WATCH_MS, 60e3);
  assert.equal(SWITCH_ALERT_RETRY_MS, 15 * 60e3);
});

// ---- the lead's event (board bd50bcd2) ----

test('each change is one event to the lead, with this server\'s first-seen time: a pass, a change while down, a start with it on and no record', async t => {
  const r = await rig(t, { withEvent: true });
  await r.watch.start();
  assert.deepEqual(r.asked, [], 'a quiet start tells the lead nothing');
  r.state.on = true;
  r.state.wall = 2_000_000;
  await r.watch.pass();
  await r.watch.pass();
  r.state.on = false;
  r.state.wall = 3_000_000;
  await r.watch.pass();
  assert.deepEqual(r.asked, [['on', { since: 2_000_000 }], ['off', { since: 3_000_000 }]]);
  const down = await rig(t, { on: true, record: { on: false, since: 5 }, withEvent: true });
  await down.watch.start();
  assert.deepEqual(down.asked, [['on', { since: 1_000_000 }]]);
  const fresh = await rig(t, { on: true, withEvent: true });
  await fresh.watch.start();
  assert.deepEqual(fresh.asked, [['start-on', { since: 1_000_000 }]]);
  const same = await rig(t, { on: true, record: { on: true, since: 5 }, withEvent: true });
  await same.watch.start();
  assert.deepEqual(same.asked, []);
});

test('the event is asked once a change, never again on a retry; one not made is said once until one is', async t => {
  let answer = () => ({ status: 'refused' });
  const r = await rig(t, { withEvent: true, alertAnswer: () => false, eventAnswer: () => answer() });
  await r.watch.start();
  r.state.on = true;
  await r.watch.pass();
  r.state.mono += SWITCH_ALERT_RETRY_MS;
  await r.watch.pass();
  assert.equal(r.told.length, 2, 'the alert is tried again');
  assert.equal(r.asked.length, 1, 'the event is not: the events module holds its own');
  r.state.on = false;
  await r.watch.pass();
  answer = () => { throw Object.assign(new Error('x'), { code: 'EFAKE' }); };
  r.state.on = true;
  await r.watch.pass();
  assert.deepEqual(r.lines.filter(l => l.startsWith('discord switch: the event to the lead')), ['discord switch: the event to the lead was not made (refused)']);
  for (const status of ['made', 'held', 'off']) {
    answer = () => ({ status });
    r.state.on = !r.state.on;
    await r.watch.pass();
  }
  answer = () => undefined;
  r.state.on = !r.state.on;
  await r.watch.pass();
  assert.deepEqual(r.lines.filter(l => l.startsWith('discord switch: the event to the lead')), [
    'discord switch: the event to the lead was not made (refused)',
    'discord switch: the event to the lead was not made (none)'
  ], 'the throw is inside the first spell; said again after one went');
  assert.equal(r.asked.length, 7);
  // No event function: nothing asked, nothing said, the alert as before.
  const none = await rig(t, { on: true });
  await none.watch.start();
  assert.deepEqual(none.told, ['start-on']);
  assert.ok(!none.lines.some(l => l.includes('event')));
});

// ---- the feed check (Ultron's M7) ----

const post = (at, discord) => ({ id: `p${at}`, agent: 'pepper', at, text: 'x', ...(discord === undefined ? {} : { discord }) });

test('feedDisagrees: with the switch on, posts sent toward Discord; with it off, posts kept from it; only after the grace', () => {
  const S = 10_000_000;
  const late = S + FEED_GRACE_MS + 1;
  assert.deepEqual([...FEED_TRIED].sort(), ['failed', 'ok', 'partial', 'pending']);
  for (const v of FEED_TRIED) assert.ok(DISCORD_VALUES.has(v), `${v} is a value the reader passes`);
  const on = { on: true, since: S };
  const off = { on: false, since: S };
  for (const d of FEED_TRIED) assert.deepEqual(feedDisagrees(on, [post(late, d)]), { kind: 'disagree-posting', n: 1, newestAt: late }, d);
  for (const d of ['skipped', 'unknown', undefined, null, 'OK']) assert.equal(feedDisagrees(on, [post(late, d)]), null, String(d));
  assert.deepEqual(feedDisagrees(off, [post(late, 'skipped')]), { kind: 'disagree-skipping', n: 1, newestAt: late });
  for (const d of [...FEED_TRIED, 'unknown', undefined]) assert.equal(feedDisagrees(off, [post(late, d)]), null, String(d));
  // The grace: a post at or before since + grace says nothing.
  assert.equal(feedDisagrees(on, [post(S + FEED_GRACE_MS, 'ok'), post(S - 1, 'ok')]), null);
  assert.equal(feedDisagrees(on, [post(late, 'ok')], { graceMs: 2 * FEED_GRACE_MS }), null);
  // Counted, with the newest time, whatever the order.
  assert.deepEqual(feedDisagrees(on, [post(late + 50, 'ok'), post(late, 'pending'), post(late + 20, 'skipped'), post(late + 10, 'failed')]), { kind: 'disagree-posting', n: 3, newestAt: late + 50 });
  // Junk in: no answer, never a throw.
  for (const view of [null, {}, { on: 'yes', since: S }, { on: true, since: 'x' }]) assert.equal(feedDisagrees(view, [post(late, 'ok')]), null);
  assert.equal(feedDisagrees(on, null), null);
  assert.equal(feedDisagrees(on, [null, 7, { at: 'x', discord: 'ok' }, { discord: 'ok' }]), null);
  assert.equal(FEED_GRACE_MS, 2 * 60e3);
  assert.equal(FEED_TELL_GAP_MS, 6 * 3600e3);
});

// A feed reader stand-in: what lib/feed.mjs's read answers, settable.
const fakeFeed = () => {
  const f = { value: { status: 'ok', posts: [], pinned: { brief: null, digest: null } }, reads: 0, throws: false };
  f.read = async () => { f.reads++; if (f.throws) throw new Error('x'); return f.value; };
  return f;
};

test('the feed check: one log line a spell, one event for posts newer than the last told, at most one in the gap', async t => {
  const feed = fakeFeed();
  const r = await rig(t, { on: true, record: { on: true, since: 1_000_000 }, withEvent: true, feed });
  await r.watch.start();
  assert.equal(feed.reads, 0, 'the start reads no feed');
  await r.watch.pass();
  assert.equal(feed.reads, 1);
  assert.deepEqual(r.asked, [], 'an agreeing feed says nothing');
  const t1 = 1_000_000 + FEED_GRACE_MS + 60e3;
  feed.value.posts = [post(t1, 'ok'), post(t1 - 10, 'skipped'), post(500, 'ok')];
  await r.watch.pass();
  assert.deepEqual(r.asked, [['disagree-posting', { since: 1_000_000, n: 1 }]]);
  assert.deepEqual(r.lines.filter(l => l.includes('feed post')), [feedLine('disagree-posting', 1, 1_000_000)]);
  assert.equal(feedLine('disagree-posting', 1, 1_000_000), 'discord switch: it reads on (Discord switched off) since 1970-01-01T00:16:40.000Z, but 1 feed post since then went to Discord all the same; the poster may not be reading the switch');
  assert.deepEqual(await r.saved(), { on: true, since: 1_000_000, feedToldUpTo: t1 });
  // The same posts: nothing more.
  await r.watch.pass();
  assert.equal(r.asked.length, 1);
  // A newer one inside the gap: waits; after it: told, with the count so far.
  feed.value.posts = [...feed.value.posts, post(t1 + 1000, 'pending')];
  r.state.mono += FEED_TELL_GAP_MS - 1;
  await r.watch.pass();
  assert.equal(r.asked.length, 1);
  r.state.mono += 1;
  await r.watch.pass();
  assert.deepEqual(r.asked.at(-1), ['disagree-posting', { since: 1_000_000, n: 2 }]);
  assert.equal(r.lines.filter(l => l.includes('feed post')).length, 1, 'the log line is once a spell');
  // A pinned post counts too (the brief and the digest are posts).
  feed.value.pinned = { brief: post(t1 + 2000, 'ok'), digest: null };
  r.state.mono += FEED_TELL_GAP_MS;
  await r.watch.pass();
  assert.deepEqual(r.asked.at(-1), ['disagree-posting', { since: 1_000_000, n: 3 }]);
});

test('the feed check across a restart: the told posts are not told again; a change of the switch starts afresh', async t => {
  const feed = fakeFeed();
  const t1 = 1_000_000 + FEED_GRACE_MS + 60e3;
  const r = await rig(t, { on: true, record: { on: true, since: 1_000_000, feedToldUpTo: t1 }, withEvent: true, feed });
  feed.value.posts = [post(t1, 'ok')];
  await r.watch.start();
  await r.watch.pass();
  assert.deepEqual(r.asked, [], 'told before the restart');
  assert.equal(r.lines.filter(l => l.includes('feed post')).length, 1, 'the log still says it once');
  // The switch goes off: the record drops the mark, and kept posts after the new time count.
  r.state.on = false;
  r.state.wall = 5_000_000;
  await r.watch.pass();
  assert.deepEqual(await r.saved(), { on: false, since: 5_000_000 });
  const t2 = 5_000_000 + FEED_GRACE_MS + 1;
  feed.value.posts = [post(t1, 'ok'), post(t2, 'skipped')];
  await r.watch.pass();
  assert.deepEqual(r.asked.at(-1), ['disagree-skipping', { since: 5_000_000, n: 1 }]);
  assert.ok(r.lines.includes(feedLine('disagree-skipping', 1, 5_000_000)));
  // A mark from a record of the other state is not taken: the kept post (t2) is told,
  // though it is far older than the mark.
  const other = await rig(t, { on: false, record: { on: true, since: 1_000_000, feedToldUpTo: 9e15 }, withEvent: true, feed });
  await other.watch.start();
  await other.watch.pass();
  assert.deepEqual(other.asked, [['off', { since: 1_000_000 }], ['disagree-skipping', { since: 1_000_000, n: 1 }]]);
});

test('a flip lifts the gap: a disagreement right after it is told at once', async t => {
  const feed = fakeFeed();
  const r = await rig(t, { on: true, record: { on: true, since: 1_000_000 }, withEvent: true, feed });
  await r.watch.start();
  feed.value.posts = [post(1_000_000 + FEED_GRACE_MS + 1, 'ok')];
  await r.watch.pass();
  assert.deepEqual(r.asked.map(a => a[0]), ['disagree-posting']);
  r.state.on = false;
  r.state.wall = 2_000_000;
  r.state.mono += 1000;
  await r.watch.pass();
  feed.value.posts = [post(2_000_000 + FEED_GRACE_MS + 1, 'skipped')];
  r.state.mono += 1000;
  await r.watch.pass();
  assert.deepEqual(r.asked.map(a => a[0]), ['disagree-posting', 'off', 'disagree-skipping']);
});

test('the feed check says nothing on a read that fails, a feed that is not ok, no feed, or before the start', async t => {
  const feed = fakeFeed();
  feed.value.posts = [post(9e12, 'ok')];
  const r = await rig(t, { on: true, record: { on: true, since: 1_000_000 }, withEvent: true, feed });
  await r.watch.pass();
  assert.equal(feed.reads, 0, 'before the start');
  await r.watch.start();
  feed.throws = true;
  await r.watch.pass();
  feed.throws = false;
  for (const status of ['off', 'missing', 'refused']) {
    feed.value = { status, posts: [post(9e12, 'ok')], pinned: {} };
    await r.watch.pass();
  }
  feed.value = { status: 'ok' };
  await r.watch.pass();
  assert.deepEqual(r.asked, []);
  assert.ok(!r.lines.some(l => l.includes('feed post')));
  // A pass with a change reads no feed (the next pass does).
  feed.reads = 0;
  r.state.on = false;
  await r.watch.pass();
  assert.equal(feed.reads, 0);
  // No event function: the log line alone.
  const quiet = fakeFeed();
  quiet.value.posts = [post(9e12, 'ok')];
  const q = await rig(t, { on: true, record: { on: true, since: 1_000_000 }, feed: quiet });
  await q.watch.start();
  await q.watch.pass();
  assert.equal(q.lines.filter(l => l.includes('feed post')).length, 1);
});

const code = s => s.replace(/^\s*\/\/.*$/gm, '');
test('server.mjs starts the watch after the chat\'s push, on the switch the alerts read, with its record in data/, and tells through sendAlertOrThrow', async () => {
  const src = code(await readFile(new URL('../server.mjs', import.meta.url), 'utf8'));
  const at = src.indexOf('const switchWatch = createSwitchWatch({');
  assert.ok(at > 0);
  assert.ok(src.indexOf('alertCopyPush = (ntfyTitle, opts) => push.alertCopy(ntfyTitle, opts);') < at, 'after the push is set');
  const block = src.slice(at, src.indexOf('\n});', at));
  assert.match(block, /read: discordFeedsOff\.read,/);
  assert.match(block, /store: createSentStore\(join\(HERE, 'data', SWITCH_STATE_FILE\)\),/);
  assert.match(block, /await sendAlertOrThrow\(\{ topic: await getTopic\(\), title: 'JarvisOS', message: SWITCH_WORDS\[kind\], ntfyTitle: kind === 'off' \? NTFY\.discordOn : NTFY\.discordOff, priority: 'high', logKey: 'discord-switch' \}\); return true;/);
  assert.match(src, /switchWatch\.start\(\)[\s\S]{0,200}\.finally\(\(\) => \{ setInterval\(\(\) => \{ switchWatch\.pass\(\)\.catch\(\(\) => \{\}\); \}, SWITCH_WATCH_MS\)\.unref\(\); \}\);/);
  assert.equal(SWITCH_STATE_FILE, 'discord-switch.json');
  // Board bd50bcd2: the lead's event through the events module's `discord` alone, the
  // Feed tab's own reader, and the watch's view as the dashboard's.
  assert.match(block, /event: \(kind, fields\) => \(events \? events\.discord\(kind, fields\) : \{ status: '[^']+' \}\),/);
  assert.match(block, /feed: feedReader\b/);
  assert.match(src, /const feedReader = createFeedReader\(\{ dir: feedSettings\.dir,/);
  assert.match(src, /createFeedRoutes\(\{\s*feed: feedReader,/);
  assert.ok(src.indexOf('const feedReader = createFeedReader(') < at, 'the reader is made before the watch');
  assert.match(src, /\ndiscordSwitchView = \(\) => switchWatch\.view\(\);/);
  assert.ok(src.indexOf('discordSwitchView = () => switchWatch.view();') > at);
  assert.match(src, /let discordSwitchView = \(\) => null;/);
  const handler = src.slice(src.indexOf('const api = createHandler({'), src.indexOf('\n});', src.indexOf('const api = createHandler({')));
  assert.match(handler, /discordSwitch: \(\) => discordSwitchView\(\)/);
});

guardLivePort(test, assert);
