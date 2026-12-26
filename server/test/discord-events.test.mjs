// The Discord switch as Control Room events (lib/events.mjs, `discord`; board bd50bcd2,
// Retire Discord Phase 1, Ultron's 12-15 M7): each flip the watch sees, either way, is
// one `discord-switch` event, and feed lines that disagree with the switch are one
// `discord-feed-disagrees`; fixed words with a time and a count, the first at once, six
// an hour and 24 a day under each name, the newest held past that, toward nobody else's
// caps; held while the kill switch is on; and no socket source may take a `discord`
// name. Every number is invented; the store and the ledger live in a temp folder, and
// nothing here touches :8322 or the real switch file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readFile, stat, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createChatStore } from '../lib/chat-store.mjs';
import {
  createEvents, readEventsConfig, isReservedSource, discordText, checkDiscord, DISCORD_SOURCE, DISCORD_EVENTS,
  DISCORD_HOURLY, DISCORD_DAILY, DAILY_TOTAL, EVENT_TTL_MS, COUNT_MAX
} from '../lib/events.mjs';
import { toInbound } from '../lib/chat-socket.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const at = (d, h, min = 0) => new Date(2026, 11, d, h, min).getTime(); // December 2026, local
const T0 = at(18, 14, 5);
const ALL = new Set(['cron:launchd', 'service']);
const cronAlert = n => ({ text: 'x', kind: 'cron', key: `cron:launchd:com.example.j${n}`, since: T0, exit: 1 });

async function setup(t, { clockAt = T0 } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'discord-events-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const clock = { t: clockAt };
  const logs = [];
  const store = createChatStore({ dir: join(dir, 'chat'), now: () => clock.t });
  await store.load();
  const killSwitchPath = join(dir, 'events-off');
  let refuse = false;
  const shown = new Proxy(store, {
    get(target, k) {
      if (k === 'append' && refuse) return async () => { throw Object.assign(new Error('refused'), { code: 'EFAKE' }); };
      const v = target[k];
      return typeof v === 'function' ? v.bind(target) : v;
    }
  });
  const ledgerPath = join(dir, 'events.json');
  const make = () => createEvents({ store: shown, ledgerPath, killSwitchPath, clock: () => clock.t, log: l => logs.push(l), setTimer: () => 0 });
  const events = make();
  await events.load();
  const eventsOf = () => store.list({ after: 0, limit: 200 }).filter(m => m.kind === 'event');
  return { dir, clock, logs, store, events, make, eventsOf, killSwitchPath, ledgerPath, failAppend: v => { refuse = v; } };
}

const ON = 'Discord switch: Discord is switched off (the discord-feeds-off file is in the JarvisOS state folder), first seen by the JarvisOS server at 14:05. Posts stay in the Feed tab, and the server\'s alerts go to the paired devices.';
const OFF = 'Discord switch: Discord is switched back on (the discord-feeds-off file is gone), first seen by the JarvisOS server at 14:05. Posts and alerts go to Discord again.';

// ---- the words ----

test('the words are fixed: which way, when this server first saw it, and for the feed check how many posts', () => {
  assert.equal(discordText('on', { since: T0 }), ON);
  assert.equal(discordText('off', { since: T0 }), OFF);
  assert.equal(discordText('start-on', { since: T0 }), 'Discord switch: the JarvisOS server started at 14:05 with Discord switched off (the discord-feeds-off file is in the JarvisOS state folder) and no record of when that began. Posts stay in the Feed tab.');
  assert.equal(discordText('disagree-posting', { since: T0, n: 1 }), 'Discord switch: Discord reads switched off since 14:05 (the discord-feeds-off file), but 1 feed post since then went to Discord all the same; the poster may not be reading the switch. The JarvisOS log has the line.');
  assert.equal(discordText('disagree-posting', { since: T0, n: 3 }).includes('but 3 feed posts since then went'), true);
  assert.equal(discordText('disagree-skipping', { since: T0, n: 2 }), 'Discord switch: Discord reads on since 14:05 (no discord-feeds-off file), but 2 feed posts since then were kept from Discord as if it were switched off. The JarvisOS log has the line.');
  // Folded flips say how many, and that this is where it stands now.
  assert.equal(discordText('off', { since: T0 }, { changes: 3, firstAt: T0 - 40 * MIN }), `${OFF} It changed 3 times since 13:25; this is where it stands now.`);
  for (const changes of [1, 0, -2, 1.5, '3', null]) assert.equal(discordText('on', { since: T0 }, { changes, firstAt: T0 }), ON, String(changes));
  assert.equal(discordText('on', { since: T0 }, { changes: 2, firstAt: null }), ON, 'no first time, no fold note');
  // A count far past anything real is capped, never echoed as given.
  assert.ok(discordText('disagree-skipping', { since: T0, n: 1e9 }).includes(`but ${COUNT_MAX} feed posts`));
  // Nothing else is ever a word in it: refused shapes are null.
  for (const [what, fields] of [
    ['other', { since: T0 }], ['constructor', { since: T0 }], [undefined, { since: T0 }], ['on', {}], ['on', undefined], ['on', { since: NaN }],
    ['on', { since: '14:05' }], ['disagree-posting', { since: T0 }], ['disagree-posting', { since: T0, n: 0 }],
    ['disagree-skipping', { since: T0, n: 1.5 }], ['disagree-skipping', { since: T0, n: '2' }], ['disagree-posting', { n: 2 }]
  ]) {
    assert.equal(discordText(what, fields), null, `${what} ${JSON.stringify(fields)}`);
    assert.equal(checkDiscord(what, fields), null, `${what} ${JSON.stringify(fields)}`);
  }
  // A switch event carries no count, whatever it is handed.
  assert.deepEqual(checkDiscord('on', { since: T0, n: 5, path: '/x' }), { since: T0 });
});

test('the names: one source, three names, none another source\'s', () => {
  assert.equal(DISCORD_SOURCE, 'discord');
  assert.deepEqual(Object.keys(DISCORD_EVENTS), ['on', 'off', 'start-on', 'disagree-posting', 'disagree-skipping', 'counted']);
  assert.deepEqual([...new Set(Object.values(DISCORD_EVENTS))], ['discord-switch', 'discord-feed-disagrees', 'discord-counted']);
  for (const name of Object.values(DISCORD_EVENTS)) assert.ok(name.startsWith('discord-'), name);
});

// ---- one call, one event ----

test('one call is one event: source discord, its own type, fixed words, no alert key, deliverable for two hours', async t => {
  const s = await setup(t);
  assert.deepEqual(await s.events.discord('on', { since: T0 }), { status: 'made' });
  const [m] = s.eventsOf();
  assert.equal(s.eventsOf().length, 1);
  assert.equal(m.from, 'system');
  assert.equal(m.text, ON);
  assert.deepEqual(m.meta.event, { v: 1, source: 'discord', type: 'discord-switch', count: 1, keys: [], live: false });
  const line = toInbound(m, { eventOk: () => true });
  assert.deepEqual([line.type, line.source, line.event, line.text], ['event', 'discord', 'discord-switch', ON]);
  assert.deepEqual(s.events.ledger.keys, {});
  assert.deepEqual(s.events.ledger.made, [{ source: 'discord-switch', at: T0 }]);
  assert.deepEqual(JSON.parse(await readFile(s.ledgerPath, 'utf8')).made, [{ source: 'discord-switch', at: T0 }], 'the ledger is saved, so the hour holds across a restart');
  assert.ok(s.events.deliverable(m));
  s.clock.t = T0 + EVENT_TTL_MS;
  assert.ok(!s.events.deliverable(m), 'two hours on it says nothing new');
  // The feed check's, under its own name.
  assert.deepEqual(await s.events.discord('disagree-posting', { since: T0, n: 2 }), { status: 'made' });
  assert.deepEqual(s.eventsOf().at(-1).meta.event.type, 'discord-feed-disagrees');
  assert.equal(s.eventsOf().at(-1).text, discordText('disagree-posting', { since: T0, n: 2 }));
});

test('the alerts since the switch: numbers in fixed words, a heads-up to the channel, and nothing half filled', async t => {
  const s = await setup(t);
  const n = { since: T0, whole: true, days: 14, alerts: 11, sent: 8, ntfy: 1, held: 1, none: 1, critical: 4, criticalSent: 2, criticalNtfy: 1, criticalHeld: 1, criticalNone: 0, again: 2, late: 0, gaps: [], stops: 0, other: false };
  assert.deepEqual(await s.events.discord('counted', { ...n, last: { source: 'mini' } }), { status: 'made' });
  // Asked again (a restart that forgot it was made): one event. Another switch day has its own.
  assert.deepEqual([await s.events.discord('counted', n), s.eventsOf().length], [{ status: 'made' }, 1]);
  await s.events.discord('counted', { ...n, since: T0 + 1 }); assert.equal(s.eventsOf().length, 2);
  const [m] = s.eventsOf();
  assert.equal(m.text, 'Alerts since Discord went off 14 days ago: 11. Sent to a device: 8. By ntfy alone: 1. Not sent to a device, held by a push limit: 1. Taken by no device: 1. Critical: 4, of which sent to a device: 2, by ntfy alone: 1, held by a push limit: 1, taken by no device: 0. A script\'s own ntfy is not counted here. Repeats of alerts nobody had opened: 2. Sent means that a push service took it, not that it was seen, and nothing was counted while JarvisOS was down. The card on the Overview is gone now.');
  assert.match(discordText('counted', { ...n, late: 2 }), / By ntfy alone: 1\. Of these, sent more than an hour late: 2\. Not sent to a device, /);
  assert.deepEqual([m.meta.event.type, m.meta.event.source], ['heads-up', 'discord']);
  assert.match(discordText('counted', { ...n, whole: false }), / Sent means that a push service took it, not that it was seen, .+ The count is not complete/, 'what sent means is said in both cases');
  const part = o => discordText('counted', { ...n, whole: false, other: true, ...o }).match(/The count is not complete.*(?= The card on)/)[0];
  assert.equal(part(), 'The count is not complete, so there may have been more. What it missed, and when, is not known.');
  const gaps = [{ from: new Date(2031, 5, 18, 15, 10).getTime(), to: new Date(2031, 5, 18, 15, 31).getTime() }, { from: new Date(2031, 5, 20, 1, 0).getTime(), to: new Date(2031, 5, 20, 9, 5).getTime() }];
  assert.equal(part({ gaps: gaps.slice(0, 1), stops: 1, other: false }), 'The count is not complete, so there may have been more. It did not run from 06-18 15:10 to 06-18 15:31.');
  assert.match(part({ gaps, stops: 4 }), /from 06-18 15:10 to 06-18 15:31, from 06-20 01:00 to 06-20 09:05, and 2 more times\. It is not complete for another reason too\.$/);
  assert.equal(checkDiscord('counted', { ...n, gaps: [{ from: 1 }] }), null);
  for (const k of Object.keys(n)) assert.equal(checkDiscord('counted', { ...n, [k]: 'x' }), null, k);
});

test('anything but these, or fields that are not the shape: refused, nothing made, held or counted', async t => {
  const s = await setup(t);
  for (const [what, fields] of [['other', { since: T0 }], ['__proto__', { since: T0 }], ['on', null], ['on', { since: 'x' }], ['disagree-skipping', { since: T0 }]]) {
    assert.deepEqual(await s.events.discord(what, fields), { status: 'refused' }, what);
  }
  assert.equal(s.eventsOf().length, 0);
  assert.deepEqual(s.events.ledger.made, []);
  await s.events.release();
  assert.equal(s.eventsOf().length, 0, 'nothing waited');
});

test('a flip is told at night too: it goes to the lead, not to a phone', async t => {
  const s = await setup(t, { clockAt: at(18, 23, 30) });
  assert.deepEqual(await s.events.discord('off', { since: at(18, 23, 29) }), { status: 'made' });
  assert.equal(s.eventsOf().length, 1);
  assert.deepEqual(s.events.ledger.quiet, []);
});

// ---- its own caps ----

test('six an hour under a name: the seventh is held, a later one takes its place, and the pass after the hour tells the newest with the count of flips', async t => {
  const s = await setup(t);
  const flips = ['on', 'off', 'on', 'off', 'on', 'off'];
  for (const [i, what] of flips.entries()) {
    s.clock.t = T0 + i * MIN;
    assert.deepEqual(await s.events.discord(what, { since: s.clock.t }), { status: 'made' }, `${i}`);
  }
  assert.equal(DISCORD_HOURLY, 6);
  s.clock.t = T0 + 10 * MIN;
  assert.deepEqual(await s.events.discord('on', { since: T0 + 10 * MIN }), { status: 'held' });
  s.clock.t = T0 + 11 * MIN;
  assert.deepEqual(await s.events.discord('off', { since: T0 + 11 * MIN }), { status: 'held' });
  // The other name has its own hour.
  assert.deepEqual(await s.events.discord('disagree-skipping', { since: T0 + 11 * MIN, n: 1 }), { status: 'made' });
  assert.equal(s.eventsOf().length, 7);
  // A pass inside the hour tells nothing.
  s.clock.t = T0 + 59 * MIN;
  await s.events.release();
  assert.equal(s.eventsOf().length, 7);
  // An hour after the first: the newest state, standing for the two held.
  s.clock.t = T0 + HOUR;
  await s.events.release();
  assert.equal(s.eventsOf().length, 8);
  assert.equal(s.eventsOf().at(-1).text, discordText('off', { since: T0 + 11 * MIN }, { changes: 2, firstAt: T0 + 10 * MIN }));
  assert.ok(s.eventsOf().at(-1).text.endsWith('It changed 2 times since 14:15; this is where it stands now.'));
  // Nothing waits now.
  s.clock.t = T0 + HOUR + MIN;
  await s.events.release();
  assert.equal(s.eventsOf().length, 8);
});

test('24 a day under a name: past that the newest waits for the first to be a day old', async t => {
  const s = await setup(t);
  // 24 in the last day, none in the last hour: the first 23 hours old.
  const made = Array.from({ length: DISCORD_DAILY }, (_, i) => ({ source: 'discord-switch', at: T0 - 23 * HOUR + i * 30 * MIN }));
  await writeFile(s.ledgerPath, JSON.stringify({ v: 1, made }));
  const events = s.make();
  await events.load();
  assert.deepEqual(await events.discord('on', { since: T0 }), { status: 'held' });
  s.clock.t = T0 + HOUR - 1;
  await events.release();
  assert.equal(s.eventsOf().length, 0, 'the first is not yet a day old');
  s.clock.t = T0 + HOUR;
  await events.release();
  assert.equal(s.eventsOf().length, 1, 'the first is a day old now');
  assert.equal(s.eventsOf()[0].text, ON);
});

test('discord events count toward neither the day\'s 30 nor a source\'s hour, and the others\' never hold one', async t => {
  const s = await setup(t);
  const made = [
    ...Array.from({ length: DAILY_TOTAL - 1 }, (_, i) => ({ source: i % 2 ? 'launchd' : 'service', at: T0 - 2 * HOUR - i * MIN })),
    ...Object.values(DISCORD_EVENTS).flatMap(source => Array.from({ length: 4 }, (_, i) => ({ source, at: T0 - 2 * HOUR - i * HOUR })))
  ];
  await writeFile(s.ledgerPath, JSON.stringify({ v: 1, made }));
  const events = s.make();
  await events.load();
  const out = await events.fromAlerts([cronAlert(1)], { observable: ALL });
  assert.equal(out.made, 1, 'the 30th job failure of the day is still told');
  // The other way: a day's 30 used up holds no discord event.
  const full = await setup(t);
  await writeFile(full.ledgerPath, JSON.stringify({ v: 1, made: Array.from({ length: DAILY_TOTAL + 5 }, (_, i) => ({ source: 'launchd', at: T0 - i * MIN })) }));
  const busy = full.make();
  await busy.load();
  assert.deepEqual(await busy.discord('on', { since: T0 }), { status: 'made' });
  assert.deepEqual(await busy.discord('disagree-posting', { since: T0, n: 4 }), { status: 'made' });
});

// ---- the kill switch ----

test('the kill switch: nothing made and no file write; the held flips join the suppressed line at the next pass', async t => {
  const s = await setup(t);
  await writeFile(s.killSwitchPath, '');
  assert.deepEqual(await s.events.discord('on', { since: T0 }), { status: 'off' });
  assert.deepEqual(await s.events.discord('off', { since: T0 + MIN }), { status: 'off' });
  assert.equal(s.eventsOf().length, 0);
  await assert.rejects(stat(s.ledgerPath), { code: 'ENOENT' }, 'a call that only holds wrote the ledger');
  s.clock.t = T0 + 5 * MIN;
  await s.events.release();
  const [line] = s.eventsOf();
  assert.equal(s.eventsOf().length, 1);
  assert.equal(line.text, '2 events suppressed since 14:05: events were off');
  assert.equal(line.state, 'off');
  assert.ok(!s.events.deliverable(line));
  await unlink(s.killSwitchPath);
  s.clock.t = T0 + 6 * MIN;
  await s.events.release();
  assert.equal(s.eventsOf().length, 1, 'nothing waited');
  assert.deepEqual(await s.events.discord('on', { since: s.clock.t }), { status: 'made' });
});

test('held while the switch was on, told once it is off before the pass', async t => {
  const s = await setup(t);
  await writeFile(s.killSwitchPath, '');
  await s.events.discord('on', { since: T0 });
  await unlink(s.killSwitchPath);
  s.clock.t = T0 + MIN;
  await s.events.release();
  assert.deepEqual(s.eventsOf().map(m => m.text), [ON]);
});

// ---- a store that refuses ----

test('a store that refuses: held and logged, and the next pass tells it; a newer flip meanwhile wins', async t => {
  const s = await setup(t);
  s.failAppend(true);
  assert.deepEqual(await s.events.discord('on', { since: T0 }), { status: 'held' });
  assert.deepEqual(s.logs, ['events: a discord switch event failed (EFAKE); it is tried again at the next pass']);
  assert.equal(s.eventsOf().length, 0);
  assert.deepEqual(s.events.ledger.made, []);
  // A pass while the store still refuses: logged, and the pass goes on.
  await s.events.release();
  assert.equal(s.logs.at(-1), 'events: a discord switch event failed (EFAKE)');
  s.failAppend(false);
  s.clock.t = T0 + MIN;
  await s.events.release();
  assert.deepEqual(s.eventsOf().map(m => m.text), [ON]);
  // A newer flip while one waits takes its place.
  s.failAppend(true);
  assert.deepEqual(await s.events.discord('off', { since: T0 + 2 * MIN }), { status: 'held' });
  s.failAppend(false);
  assert.deepEqual(await s.events.discord('on', { since: T0 + 3 * MIN }), { status: 'made' });
  assert.equal(s.eventsOf().at(-1).text, discordText('on', { since: T0 + 3 * MIN }, { changes: 2, firstAt: T0 + 2 * MIN }));
  s.clock.t = T0 + 5 * MIN;
  await s.events.release();
  assert.equal(s.eventsOf().length, 2, 'the one it replaced is not told as well');
});

// ---- the names are the server's own ----

test('no socket source may be named discord or discord-anything, in config or at the post', async t => {
  const sources = { discord: { title: 'A' }, 'discord-switch': { title: 'B' }, 'discord-x': { title: 'C' }, discordx: { title: 'D' }, 'nas-discord': { title: 'E' } };
  const r = readEventsConfig({ events: { sources } });
  assert.deepEqual([...r.sources.keys()], ['discordx', 'nas-discord']);
  assert.deepEqual(r.problems, ['discord', 'discord-switch', 'discord-x'].map(n =>
    `events.sources: "${n}" is not a source name (a-z, 0-9 and -, not launchd, service, limit, proactive, proactive-anything, board, board-anything, bundle, bundle-anything, card, card-anything, discord, discord-anything, server, server-anything, device, device-anything or presence)`));
  for (const n of ['discord', 'discord-feed-disagrees']) assert.equal(isReservedSource(n), true, n);
  const s = await setup(t);
  const forged = createEvents({ store: s.store, sources: new Map([['discord', { title: 'Discord', failure: true }]]), clock: () => T0, setTimer: () => 0 });
  assert.deepEqual(await forged.post({ source: 'discord', count: 1 }), { status: 'refused' });
  assert.equal(s.eventsOf().length, 0);
});

guardLivePort(test, assert);
