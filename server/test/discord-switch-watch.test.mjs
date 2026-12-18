// The Discord switch's watch (lib/discord-switch-watch.mjs; board e5157761, Ultron's 12-15
// M7): every change is told once, a start with the switch on and no record is told, and
// the first-seen time is the Control Room's own. Fakes for the switch and the alert; the
// record goes through the real lib/sent-store.mjs in a temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSwitchWatch, SWITCH_WORDS, SWITCH_WATCH_MS, SWITCH_ALERT_RETRY_MS, SWITCH_STATE_FILE } from '../lib/discord-switch-watch.mjs';
import { createSentStore } from '../lib/sent-store.mjs';
import { NTFY, isNtfyTitle } from '../lib/ntfy-note.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

async function rig(t, { on = false, record = undefined, alertAnswer = () => true } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'dsww-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const path = join(dir, SWITCH_STATE_FILE);
  if (record !== undefined) await writeFile(path, typeof record === 'string' ? record : JSON.stringify(record));
  const state = { on, wall: 1_000_000, mono: 0 };
  const told = [];
  const lines = [];
  const store = createSentStore(path);
  const watch = createSwitchWatch({
    read: () => ({ on: state.on, why: state.on ? 'file' : 'missing' }),
    store,
    alert: async kind => { told.push(kind); return alertAnswer(kind); },
    now: () => state.wall,
    mono: () => state.mono,
    log: l => lines.push(l)
  });
  const saved = async () => JSON.parse(await readFile(path, 'utf8'));
  return { watch, state, told, lines, path, saved, store };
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
  for (let i = 0; i < 100 && told.length === 0; i++) await new Promise(res => setImmediate(res));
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
});

guardLivePort(test, assert);
