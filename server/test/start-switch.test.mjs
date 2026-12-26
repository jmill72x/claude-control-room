// "Start Jarvis without Discord" (lib/start-switch.mjs, its row in lib/switches.mjs and its part of
// lib/switches-routes.mjs; docs/readme/start-without-discord.md). Every file is in a temp folder made for
// the test: nothing in a real state folder is read, made or removed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeChatEnv } from './helpers/chat-env.mjs';
import { enrol, HOST, PAGE } from './helpers/passkey.mjs';
import { createStepUp } from '../lib/stepup.mjs';
import { createChatRoutes } from '../lib/chat-routes.mjs';
import { createSwitches, switchEventText, switchLine, rowOf, OWN_ROWS, START_ROW, START_ROW_ON, SWITCHES_FILE, SWITCH_ROWS, SET_WORDS } from '../lib/switches.mjs';
import { createSwitchRoutes, purposeOf, SWITCH_ROUTE_WORDS } from '../lib/switches-routes.mjs';
import { APPROVALS_FLAG_NAME, CHANNEL_FLAG_NAME, createStartSwitch, knowingOf, standOf, START_WORDS, STOPS } from '../lib/start-switch.mjs';
import { createApprovals } from '../lib/approvals.mjs';
import { createRetire, LAUNCH_NAME, PLUGIN_SWITCH_NAME, readLaunch, readPluginSwitch } from '../lib/retire.mjs';
import { DISCORD_SWITCH_NAME } from '../lib/discord-switch.mjs';

const DEFAULTS = Object.freeze({ night: 'hold', repush: 'off', story: 'on', coming: 'on', front: 'off', release: 'off', waited: 'on' });
// The real clock's now: the file the row makes has the time it was made.
const MIN = 60e3, NOW = Date.now();
const READY = Object.freeze({
  backup: () => ({ topic: 'here', provenAt: NOW - 60 * MIN }),
  iphones: () => [{ name: 'Porch phone', push: true }],
  feeds: () => ({ on: true, why: 'on' }),
  drills: () => [{ darkAt: NOW - 90 * MIN, state: 'passed', alert: 'yes', closed: true }],
  proof: () => ({ clean: 7, alerts: 12, critical: 1, ntfy: 0, criticalNtfy: 0, late: 0, waits: false, miss: null, lost: 0, stop: null, today: false })
});

const folders = [];
test.after(() => { for (const dir of folders) rmSync(dir, { recursive: true, force: true }); });

// The state folder of a machine where all is in place and the lead runs with Discord.
function rig({ reads = READY, launch = { discord: true }, readMs = 60 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ccr-start-'));
  folders.push(dir);
  const f = { dir, path: join(dir, PLUGIN_SWITCH_NAME), launchPath: join(dir, LAUNCH_NAME), channelPath: join(dir, CHANNEL_FLAG_NAME), approvalsPath: join(dir, APPROVALS_FLAG_NAME) };
  const r = { ...f, hears: true, allows: true, reads: { ...reads }, logs: [] };
  r.start = createStartSwitch({ ...f, hears: () => r.hears, allows: () => r.allows, reads: r.reads, now: () => NOW, readMs });
  r.launch = (v, at = NOW - 10 * MIN) => { writeFileSync(f.launchPath, typeof v === 'string' ? v : JSON.stringify(v), { mode: 0o600 }); utimesSync(f.launchPath, at / 1e3, at / 1e3); };
  r.touch = (at = NOW - 5 * MIN) => { writeFileSync(f.path, '', { mode: 0o600 }); utimesSync(f.path, at / 1e3, at / 1e3); };
  writeFileSync(f.channelPath, ''); writeFileSync(f.approvalsPath, '');
  if (launch !== null) r.launch(launch);
  r.switches = createSwitches({ path: join(dir, SWITCHES_FILE), discordPath: join(dir, DISCORD_SWITCH_NAME), defaults: DEFAULTS, own: { start: r.start.row }, now: () => NOW, log: l => r.logs.push(l) });
  return r;
}
const isOn = r => { try { return lstatSync(r.path).isFile(); } catch { return false; } };

test('one constant shows the row; it is last, off, and its file is the one his start and the Discord card read', async () => {
  assert.equal(START_ROW_ON, true);
  assert.deepEqual(SWITCH_ROWS.at(-1), { id: 'start', name: 'Start Jarvis without Discord', values: { off: 'off', on: 'on' } });
  assert.equal(OWN_ROWS[START_ROW], 'off');
  assert.equal(PLUGIN_SWITCH_NAME, 'discord-plugin-off');
  const lib = await readFile(new URL('../lib/switches.mjs', import.meta.url), 'utf8');
  assert.match(lib, /\.\.\.\(START_ROW_ON \? \[\{ id: START_ROW, /);
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  for (const line of [
    'const pluginSwitchPath = join(stateDir, PLUGIN_SWITCH_NAME);',
    'path: pluginSwitchPath, launchPath: join(stateDir, LAUNCH_NAME), channelPath: join(stateDir, CHANNEL_FLAG_NAME), approvalsPath: join(stateDir, APPROVALS_FLAG_NAME),',
    "hears: () => channelLine?.().connected === true, allows: () => approvals?.status().mode === 'on',",
    'plugin: () => readPluginSwitch(pluginSwitchPath),',
    'own: { day: updatesDay.row, start: startSwitch.row }',
    'switches, stepUp, devices: chatDevices, start: startSwitch,',
    'drills: () => retireReads.drills?.(), proof: () => retireReads.proof?.() }'
  ]) assert.ok(src.includes(line), line);
  assert.equal(src.split('PLUGIN_SWITCH_NAME)').length, 2, 'the path is put together once');
  // Nothing may hold the row back both ways: `available` has no word on it.
  assert.ok(!/available: \{[^\n]*\bstart:/.test(src));
  // It can restart nothing, and start nothing.
  const own = (await readFile(new URL('../lib/start-switch.mjs', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/child|spawn|exec|launchctl|recover/.test(own));
  assert.deepEqual([...own.matchAll(/\b(open|unlink)\(([^)]*)\)/g)].map(m => m[0]), ["open(path, 'wx', 0o600)", 'unlink(path)']);
});

test('on makes an empty file of his own, off takes it away, and neither is kept anywhere else', async () => {
  const r = rig();
  assert.deepEqual(r.switches.read().rows.start, { value: 'off', from: 'own', at: null, by: null, odd: null, can: true });
  const on = await r.switches.set('start', 'on', { from: 'off', by: 'Porch phone' });
  assert.deepEqual([on.ok, on.changed, on.was, on.value], [true, true, 'off', 'on']);
  const st = lstatSync(r.path);
  assert.deepEqual([st.isFile(), st.size, st.mode & 0o777], [true, 0, 0o600]);
  assert.equal(on.at, st.mtimeMs);
  assert.equal(r.switches.read().rows.start.value, 'on');
  assert.equal(existsSync(join(r.dir, SWITCHES_FILE)), false);
  const off = await r.switches.set('start', 'off', { from: 'on' });
  assert.deepEqual([off.ok, off.value, existsSync(r.path)], [true, 'off', false]);
  assert.deepEqual(readdirSync(r.dir).sort(), [APPROVALS_FLAG_NAME, CHANNEL_FLAG_NAME, LAUNCH_NAME].sort());
});

test('a second on leaves the file and its time alone, and so does one made by hand in between', async () => {
  const r = rig();
  r.touch(NOW - 60 * MIN);
  const before = lstatSync(r.path);
  assert.equal((await r.switches.set('start', 'on', { from: 'on' })).changed, false);
  assert.equal((await r.start.row.set('on')).ok, true);
  const after = lstatSync(r.path);
  assert.deepEqual([after.ino, after.mtimeMs], [before.ino, before.mtimeMs]);
});

test('switches.json never says anything about this row', async () => {
  const r = rig();
  writeFileSync(join(r.dir, SWITCHES_FILE), JSON.stringify({ v: 1, set: { start: { value: 'on', at: NOW, by: 'Porch phone' } } }), { mode: 0o600 });
  assert.equal(r.switches.get('start'), 'off');
  r.touch();
  writeFileSync(join(r.dir, SWITCHES_FILE), JSON.stringify({ v: 1, set: { start: { value: 'off' } } }), { mode: 0o600 });
  assert.equal(r.switches.get('start'), 'on');
  // Nor is it carried along when another row is saved.
  assert.equal((await r.switches.set('night', 'awake', { from: 'hold' })).ok, true);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(r.dir, SWITCHES_FILE), 'utf8')).set), ['night']);
});

test('anything else in the file\'s place reads as Discord on, is left alone, and is refused both ways', async () => {
  const odd = {
    link: r => { writeFileSync(join(r.dir, 'other'), ''); symlinkSync(join(r.dir, 'other'), r.path); },
    'dangling link': r => symlinkSync(join(r.dir, 'nowhere'), r.path),
    folder: r => mkdirSync(r.path)
  };
  for (const [name, put] of Object.entries(odd)) {
    const r = rig();
    put(r);
    const was = readdirSync(r.dir).sort();
    const row = r.switches.read().rows.start;
    assert.deepEqual([row.value, row.odd !== null, row.can], ['off', true, true], name);
    for (const value of ['on', 'off']) {
      const s = await r.start.row.set(value);
      assert.deepEqual([s.ok, s.status, s.error], [false, 409, START_WORDS.odd], `${name} ${value}`);
    }
    assert.deepEqual(readdirSync(r.dir).sort(), was, name);
    if (name !== 'folder') assert.ok(readlinkSync(r.path));
    assert.equal(existsSync(join(r.dir, 'nowhere')), false, 'nothing is made through a link');
    assert.equal((await r.start.view()).stand, 'unknown');
  }
  // Another user's file.
  const r = rig();
  r.touch();
  const theirs = createStartSwitch({ ...r, hears: () => true, reads: READY, uid: process.getuid() + 1 });
  assert.equal(theirs.row.read().value, 'off');
  for (const value of ['on', 'off']) assert.equal((await theirs.row.set(value)).status, 409);
  assert.equal(isOn(r), true);
});

test('on is refused for each thing that would leave him without a way to Jarvis, and off for none of them', async () => {
  const cases = {
    away: r => { r.hears = false; },
    allow: r => { r.allows = false; },
    channel: r => rmSync(r.channelPath),
    'channel (a link)': r => { rmSync(r.channelPath); symlinkSync(r.approvalsPath, r.channelPath); },
    approvals: r => rmSync(r.approvalsPath),
    'approvals (a folder)': r => { rmSync(r.approvalsPath); mkdirSync(r.approvalsPath); },
    release: r => r.launch({}),
    'release (no boolean)': r => r.launch({ discord: 'true' }),
    launch: r => rmSync(r.launchPath),
    'launch (cut short)': r => r.launch('{"discord":')
  };
  for (const [name, spoil] of Object.entries(cases)) {
    const r = rig(), code = name.split(' ')[0];
    spoil(r);
    assert.deepEqual(await r.start.stops(), [code], name);
    const on = await r.switches.set('start', 'on', { from: 'off' });
    assert.deepEqual([on.ok, on.status, on.error, isOn(r)], [false, 409, STOPS[code], false], name);
    r.touch();
    assert.deepEqual(await r.switches.set('start', 'off', { from: 'on' }).then(s => [s.ok, isOn(r)]), [true, false], `off: ${name}`);
  }
  // A reading that throws, answers late or something else is "not connected".
  const f = rig();
  for (const doubt of [() => { throw new Error('no'); }, () => 'yes', () => null, () => 1, () => undefined]) {
    assert.deepEqual(await createStartSwitch({ ...f, hears: doubt, allows: () => true, reads: READY }).stops(), ['away']);
    assert.deepEqual(await createStartSwitch({ ...f, hears: () => true, allows: doubt, reads: READY }).stops(), ['allow']);
  }
  assert.deepEqual(await createStartSwitch({ ...f, hears: () => true, allows: undefined, reads: READY }).stops(), ['allow'], 'nobody said');
  // Everything at once: off still goes.
  const all = rig({ launch: null, reads: {} });
  all.hears = all.allows = false; rmSync(all.channelPath); rmSync(all.approvalsPath);
  assert.deepEqual(await all.start.stops(), ['launch', 'away', 'channel', 'approvals', 'allow']);
  all.touch();
  assert.equal((await all.switches.set('start', 'off', { from: 'on' })).ok, true);
});

// The server's own answer, from the real gate: config, the kill file, a test's cap and what his channel says.
test('on goes only while the server would take an Allow, whatever takes it away', async () => {
  const f = rig(), box = { killed: false };
  const stops = async ({ mode = 'on', relay = 'allow', testing = false, killed = false } = {}) => {
    box.killed = killed;
    const gate = createApprovals({ mode, killPath: join(f.dir, 'approvals-off'), exists: () => box.killed, onEvent: () => {} });
    if (relay !== null) gate.noteChannelRelay(relay);
    gate.noteChannelTest(testing);
    return createStartSwitch({ ...f, hears: () => true, allows: () => gate.status().mode === 'on', reads: READY }).stops();
  };
  assert.deepEqual(await stops(), []);
  for (const o of [{ mode: 'off' }, { mode: 'deny' }, { killed: true }, { relay: 'deny' }, { relay: 'off' }, { relay: 'sideways' }, { relay: null }, { testing: true }]) assert.deepEqual(await stops(o), ['allow'], JSON.stringify(o));
});

test('how things stand comes from the file and his last start, both ways', () => {
  const on = { on: true, why: 'on', at: 100 }, off = { on: false, why: 'missing', at: null }, odd = { on: false, why: 'link', at: null };
  for (const [plugin, launch, want] of [
    [off, { at: 50, discord: true }, 'with'], [off, { at: 50, discord: null }, 'with'], [off, { at: 50, discord: false }, 'waits-off'], [off, null, 'unknown'],
    [on, { at: 150, discord: false }, 'without'], [on, { at: 50, discord: true }, 'waits-on'], [on, { at: 100, discord: true }, 'waits-on'], [on, { at: 150, discord: true }, 'kept'],
    [on, { at: 150, discord: null }, 'unknown'], [on, null, 'unknown'], [odd, { at: 50, discord: true }, 'unknown'], [undefined, { at: 50, discord: true }, 'unknown']
  ]) assert.equal(standOf(plugin, launch), want, JSON.stringify([plugin, launch]));
});

test('what is only not ready is shown in the card\'s own rows, and every doubt there is "can\'t tell"', async () => {
  const r = rig();
  assert.deepEqual((await r.start.cards()).map(c => [c.id, c.state]), [['backup', 'done'], ['iphone', 'done'], ['feeds', 'done'], ['drill', 'done'], ['days', 'done']]);
  assert.deepEqual(knowingOf(await r.start.cards()), []);
  Object.assign(r.reads, { backup: () => { throw new Error('locked'); }, iphones: () => [], feeds: () => new Promise(() => {}), drills: () => [] });
  assert.deepEqual(knowingOf(await r.start.cards()), ['backup:unknown', 'iphone:none', 'feeds:unknown', 'drill:none', 'days:unknown'], 'and the days without the feeds are nothing');
  for (const k of Object.keys(r.reads)) delete r.reads[k];
  assert.deepEqual(knowingOf(await r.start.cards()), ['backup:unknown', 'iphone:unknown', 'feeds:unknown', 'drill:unknown', 'days:unknown']);
  // The day count stands in none of what Face ID signs: midnight does not take the picture away.
  Object.assign(r.reads, READY, { proof: () => ({ ...READY.proof(), clean: 2 }) });
  assert.deepEqual(knowingOf(await r.start.cards()), ['days:days']);
  // None of it stops the change by itself.
  assert.deepEqual(await r.start.stops(), []);
  assert.equal((await r.start.row.set('on')).ok, true);
});

test('the Discord card says it waits for his next start once the row is on, and nothing of it once off', async () => {
  const r = rig();
  const store = { read: async () => ({}), write: async () => {} };
  const card = async () => {
    const c = createRetire({ agents: [], reads: { ...READY, plugin: () => readPluginSwitch(r.path), launch: () => readLaunch(r.launchPath) }, store, gone: () => true, now: () => NOW, keepMs: 0, log: () => {} });
    await c.load();
    return (await c.view()).switch;
  };
  assert.equal(await card(), 'none');
  await r.switches.set('start', 'on', { from: 'off' });
  assert.equal(await card(), 'waits');
  r.launch({ discord: false }, Date.now() + MIN);
  assert.notEqual(await card(), 'waits');
  r.launch({ discord: false }, Date.now() - MIN);
  await r.switches.set('start', 'off', { from: 'on' });
  assert.equal(await card(), 'none');
  assert.equal((await r.start.view()).stand, 'waits-off', 'the row says what that card can\'t');
  // On again before he starts: the two agree that his last start left it out.
  await r.switches.set('start', 'on', { from: 'off' });
  assert.deepEqual([await card(), (await r.start.view()).stand], ['again', 'without']);
});

test('the Feed\'s line and the lead\'s own never say that it counts at once', () => {
  assert.match(switchLine({ id: 'start', was: 'off', value: 'on', device: 'Porch phone', at: NOW }), /Start Jarvis without Discord: on \(it was: off\)\. It counts from Jarvis's next start: he starts without Discord, and #jarvis goes quiet\.$/);
  assert.match(switchLine({ id: 'start', was: 'on', value: 'off', device: 'Porch phone', at: NOW }), /It counts from Jarvis's next start: he starts with Discord again\.$/);
  const text = switchEventText({ id: 'start', was: 'off', value: 'on', kind: 'iPhone', at: NOW });
  assert.match(text, /next start, and restarts nothing/);
  assert.doesNotMatch(text, /at once/);
  assert.match(switchEventText({ id: 'night', was: 'hold', value: 'always', kind: 'iPhone', at: NOW }), /It counts at once, with no restart\./);
});

// ---- the routes ----

async function setup() {
  const env = await makeChatEnv();
  try {
    const r = rig();
    Object.assign(env, { r, logs: [], feed: [] });
    env.stepUp = createStepUp({ path: join(env.dir, 'passkeys.json'), now: env.now });
    await env.stepUp.load();
    const routes = createSwitchRoutes({ switches: r.switches, stepUp: env.stepUp, devices: env.devices, start: r.start, tell: l => env.feed.push(l), log: l => env.logs.push(l) });
    env.routes = createChatRoutes({ store: env.store, devices: env.devices, socket: env.socket, config: { allowedHosts: [HOST], chat: { login: 'owner@example.test' } }, now: env.now, log: () => {}, pingMs: 60e3, switches: routes });
    env.extra.push(async (req, res) => { await env.routes.handler(req, res); return true; });
    const LOGIN = { 'tailscale-user-login': 'owner@example.test' };
    env.post = (what, dev, body) => env.call({ method: 'POST', path: `/api/switches/${what}`, headers: { ...PAGE, ...LOGIN, cookie: dev.cookie }, body });
    env.view = dev => env.call({ method: 'GET', path: '/api/switches', headers: { host: HOST, ...LOGIN, cookie: dev.cookie } });
    env.device = async (name, { approver = true } = {}) => {
      const d = await env.pair(name);
      if (approver) await env.devices.setApprover(d.id, true);
      return { ...d, auth: await enrol(env.stepUp, env.devices, { id: d.id, name }) };
    };
    return env;
  } catch (err) { await env.close(); throw err; }
}
const scenario = (name, fn) => test(name, async () => { const env = await setup(); try { await fn(env); } finally { await env.close(); } });
const ON = Object.freeze({ row: 'start', value: 'on', from: 'off', knowing: [] });
const OFF = Object.freeze({ row: 'start', value: 'off', from: 'on' });

scenario('with Face ID it goes on and off again; without it, or with another change\'s, nothing is made', async env => {
  const { r } = env, phone = await env.device('Porch phone');
  assert.deepEqual((await env.view(phone)).json.start, { stand: 'with', stops: [], cards: await r.start.cards() });
  assert.equal((await env.post('set', phone, ON)).status >= 400, true);
  assert.equal(isOn(r), false);
  // An answer to another row's challenge.
  const other = await env.post('challenge', phone, { row: 'night', value: 'always', from: 'hold' });
  assert.equal((await env.post('set', phone, { ...ON, ...phone.auth.get({ challenge: other.json.publicKey.challenge }) })).status >= 400, true);
  assert.equal(isOn(r), false);
  const c = await env.post('challenge', phone, ON);
  assert.equal(c.status, 200, JSON.stringify(c.json));
  assert.equal(isOn(r), false, 'the challenge makes nothing');
  const s = await env.post('set', phone, { ...ON, ...phone.auth.get({ challenge: c.json.publicKey.challenge }) });
  assert.deepEqual([s.status, s.json.rows.at(-1).value, s.json.start.stand, isOn(r)], [200, 'on', 'waits-on', true]);
  await new Promise(ok => setImmediate(ok));
  assert.equal(env.feed.length, 1);
  assert.match(env.feed[0], /Porch phone.*next start/);
  const back = await env.post('challenge', phone, OFF);
  assert.equal((await env.post('set', phone, { ...OFF, ...phone.auth.get({ challenge: back.json.publicKey.challenge }) })).status, 200);
  assert.equal(isOn(r), false);
});

scenario('a device that may not approve can\'t change it either way', async env => {
  const { r } = env, tablet = await env.device('Shed tablet', { approver: false }).catch(() => null);
  const d = tablet ?? await env.pair('Shed tablet');
  assert.equal((await env.post('challenge', d, ON)).status, 403);
  r.touch();
  assert.equal((await env.post('challenge', d, OFF)).status, 403);
  assert.equal(isOn(r), true);
});

scenario('on is refused before Face ID, and again when Jarvis goes away while Face ID is up', async env => {
  const { r } = env, phone = await env.device('Porch phone');
  r.hears = false;
  const no = await env.post('challenge', phone, ON);
  assert.deepEqual([no.status, no.json.error], [409, STOPS.away]);
  r.hears = true;
  const c = await env.post('challenge', phone, ON);
  assert.equal(c.status, 200);
  r.hears = false;
  const s = await env.post('set', phone, { ...ON, ...phone.auth.get({ challenge: c.json.publicKey.challenge }) });
  assert.deepEqual([s.status, s.json.error, isOn(r)], [409, STOPS.away, false]);
  // At the very write too: gone after the routes' own look.
  r.hears = true;
  const again = await env.post('challenge', phone, ON);
  let looks = 0;
  const start = r.start.stops;
  r.start.stops = async () => { looks++; const v = await start(); r.hears = false; return v; };
  const late = await env.post('set', phone, { ...ON, ...phone.auth.get({ challenge: again.json.publicKey.challenge }) });
  assert.deepEqual([looks, late.status, late.json.error, isOn(r)], [1, 409, STOPS.away, false]);
});

scenario('an Allow that JarvisOS can\'t take any more refuses it before Face ID, and while Face ID is up', async env => {
  const { r } = env, phone = await env.device('Porch phone');
  r.allows = false;
  const no = await env.post('challenge', phone, ON);
  assert.deepEqual([no.status, no.json.error], [409, STOPS.allow]);
  r.allows = true;
  const c = await env.post('challenge', phone, ON);
  r.allows = false;
  const s = await env.post('set', phone, { ...ON, ...phone.auth.get({ challenge: c.json.publicKey.challenge }) });
  assert.deepEqual([s.status, s.json.error, isOn(r)], [409, STOPS.allow, false]);
});

test('the picture asks for both readings side by side', async () => {
  let started = 0, release = null;
  const wait = new Promise(ok => { release = ok; });
  const both = async v => { started++; await wait; return v; };
  const rows = Object.fromEntries(SWITCH_ROWS.map(r => [r.id, { value: Object.keys(r.values)[0], from: 'own', at: null, by: null, odd: null, can: true }]));
  const routes = createSwitchRoutes({ switches: { read: () => ({ store: 'none', rows }) }, stepUp: { has: () => true }, devices: {}, ready: () => both({ backup: true, counted: true }), start: { view: () => both({ stand: 'with', stops: [], cards: [] }) } });
  const sent = {};
  const done = routes.handle({ method: 'GET', headers: {} }, { writeHead(status) { sent.status = status; return this; }, setHeader() {}, end(text) { sent.body = JSON.parse(text); } }, '/api/switches', { requireDevice: () => ({ id: 'd', approver: true }), requireLogin: () => {}, notifyHosts: [] });
  await new Promise(ok => setImmediate(ok));
  assert.equal(started, 2);
  release();
  await done;
  assert.deepEqual([sent.status, sent.body.start.stand, sent.body.notReady], [200, 'with', []]);
});

scenario('off goes through with the lead away, an older release and nothing readable', async env => {
  const { r } = env, phone = await env.device('Porch phone');
  r.touch();
  r.hears = r.allows = false; r.launch({}); rmSync(r.channelPath); rmSync(r.approvalsPath);
  for (const k of Object.keys(r.reads)) delete r.reads[k];
  const c = await env.post('challenge', phone, OFF);
  assert.equal(c.status, 200, JSON.stringify(c.json));
  assert.equal((await env.post('set', phone, { ...OFF, ...phone.auth.get({ challenge: c.json.publicKey.challenge }) })).status, 200);
  assert.equal(isOn(r), false);
});

scenario('what he was shown goes with the tap, and into what Face ID signs', async env => {
  const { r } = env, phone = await env.device('Porch phone');
  r.reads.drills = () => [];
  r.reads.backup = () => { throw new Error('locked'); };
  const saw = ['backup:unknown', 'drill:none'];
  for (const knowing of [undefined, [], ['drill:none'], [...saw].reverse(), [...saw, 'feeds:both']]) {
    const no = await env.post('challenge', phone, { ...ON, knowing });
    assert.deepEqual([no.status, no.json.error], [409, SWITCH_ROUTE_WORDS.ready], JSON.stringify(knowing));
  }
  const c = await env.post('challenge', phone, { ...ON, knowing: saw });
  assert.equal(c.status, 200);
  // Something else came undone while Face ID was up.
  r.reads.iphones = () => [];
  assert.equal((await env.post('set', phone, { ...ON, knowing: saw, ...phone.auth.get({ challenge: c.json.publicKey.challenge }) })).status, 409);
  assert.equal(isOn(r), false);
  r.reads.iphones = READY.iphones;
  const d = await env.post('challenge', phone, { ...ON, knowing: saw });
  assert.equal((await env.post('set', phone, { ...ON, knowing: saw, ...phone.auth.get({ challenge: d.json.publicKey.challenge }) })).status, 200);
  assert.equal(isOn(r), true);
  assert.notEqual(purposeOf('start', 'off', 'on', saw), purposeOf('start', 'off', 'on', []));
});

scenario('something odd in its place is refused before Face ID', async env => {
  const { r } = env, phone = await env.device('Porch phone');
  mkdirSync(r.path);
  const no = await env.post('challenge', phone, ON);
  assert.deepEqual([no.status, no.json.error], [409, START_WORDS.odd]);
  assert.equal((await env.view(phone)).json.rows.at(-1).odd, true);
});

test('without its module the row is off and can\'t be turned on', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ccr-start-'));
  folders.push(dir);
  const sw = createSwitches({ path: join(dir, SWITCHES_FILE), discordPath: join(dir, DISCORD_SWITCH_NAME), defaults: DEFAULTS, log: () => {} });
  assert.equal(sw.read().rows.start.can, false);
  assert.deepEqual(await sw.set('start', 'on', { from: 'off' }).then(r => [r.ok, r.error]), [false, SET_WORDS.unavailable]);
  assert.ok(rowOf('start'));
});

// The pinned release's own start, when it is on this machine: the same names, by the same rule.
test('his start reads these very names', () => {
  const start = join(homedir(), 'Projects/.worktrees/jarvis-release/bin/jarvis-start');
  if (!existsSync(start)) return;
  const text = readFileSync(start, 'utf8');
  for (const name of [CHANNEL_FLAG_NAME, APPROVALS_FLAG_NAME]) assert.ok(text.includes(name), name);
});
