// Switches (lib/switches.mjs, lib/switches-routes.mjs; NEXT §189). Every file here is in a
// temp folder made for the test: nothing in a real state folder is read, made or removed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, lstatSync, readdirSync, mkdirSync, symlinkSync, linkSync, chmodSync, rmSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { makeChatEnv } from './helpers/chat-env.mjs';
import { readmeText } from './helpers/notes.mjs';
import { authenticator, enrol, HOST, PAGE } from './helpers/passkey.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';
import { createStepUp } from '../lib/stepup.mjs';
import { createChatRoutes } from '../lib/chat-routes.mjs';
import { createSwitches, switchLine, switchEventText, rowOf, SWITCH_ROWS, SWITCHES_PATH, SWITCHES_FILE, SWITCHES_MAX_BYTES, SET_WORDS, DISCORD_CHANGES } from '../lib/switches.mjs';
import { createSwitchRoutes, purposeOf, kindOf, SWITCH_ROUTES, SWITCH_ROUTE_WORDS, READY_ITEMS } from '../lib/switches-routes.mjs';
import { readDiscordSwitch, DISCORD_SWITCH_PATH, DISCORD_SWITCH_NAME } from '../lib/discord-switch.mjs';
import { createApprovalReminders, NIGHT_POLICIES } from '../lib/approval-wait.mjs';
import { createRepush, REPUSH_EVERY_MS } from '../lib/repush.mjs';
import { isQuiet } from '../lib/events.mjs';
import { SWITCH_VIEW, START_VIEW } from '../../web/src/lib/orbit/switches.js';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const DEFAULTS = Object.freeze({ night: 'hold', repush: 'off', story: 'on', coming: 'on', front: 'off', release: 'off', waited: 'on' });
const MIN = 60e3;

const folders = [];
test.after(() => { for (const dir of folders) rmSync(dir, { recursive: true, force: true }); });
function folder() {
  const dir = mkdtempSync(join(tmpdir(), 'ccr-sw-'));
  folders.push(dir);
  return { dir, path: join(dir, SWITCHES_FILE), discordPath: join(dir, DISCORD_SWITCH_NAME) };
}
function make(opts = {}) {
  const f = opts.at ?? folder();
  const logs = [];
  const clock = { t: new Date(2026, 11, 23, 14, 10).getTime() };
  const sw = createSwitches({ path: f.path, discordPath: f.discordPath, defaults: DEFAULTS, now: () => clock.t, log: l => logs.push(l), ...opts.with });
  return { ...f, sw, logs, clock };
}
// Without `keep` and `builds`: they start off whatever config says, and their own tests hold them to that
// (test/keep-building-routes.test.mjs, test/ready.test.mjs). Nor `ready` and `choices`: they are on with no default from a
// caller (STARTS_ON), and test/ready.test.mjs and test/chat-choices.test.mjs hold them to that.
// Nor `day`: its state is its own yes, never this file or config (test/updates-day.test.mjs), and `start`
// the same with the file his start reads (test/start-switch.test.mjs).
const values = sw => Object.fromEntries(Object.entries(sw.read().rows).filter(([k]) => k !== 'keep' && k !== 'builds' && k !== 'ready' && k !== 'choices' && k !== 'day' && k !== 'start').map(([k, v]) => [k, v.value]));

// ---- 1. a fixed list ----

test('the list is fixed, each with its own short list of values, and the page has the same', () => {
  assert.deepEqual(SWITCH_ROWS.map(r => [r.id, Object.keys(r.values)]), [
    ['night', ['hold', 'awake', 'always']],
    ['repush', ['off', 'on']],
    ['story', ['on', 'paused']],
    ['keep', ['off', 'on']],
    ['discord', ['both', 'jarvisos']],
    ['coming', ['on', 'off']],
    ['front', ['off', 'on']],
    ['release', ['off', 'on']],
    ['waited', ['on', 'off']],
    ['builds', ['off', 'on']],
    ['ready', ['on', 'off']],
    ['choices', ['on', 'off']],
    ['day', ['off', 'on']],
    ['start', ['off', 'on']]
  ]);
  assert.ok(Object.isFrozen(SWITCH_ROWS) && SWITCH_ROWS.every(r => Object.isFrozen(r) && Object.isFrozen(r.values)));
  // No row is an approval rule, a host, a folder, a path, a user or a limit.
  for (const r of SWITCH_ROWS) {
    assert.ok(!/approv|host|folder|path|user|login|limit|token|allow/i.test(`${r.id} ${Object.keys(r.values).join(' ')}`), r.id);
    for (const v of Object.keys(r.values)) assert.match(v, /^[a-z]{2,8}$/);
  }
  assert.deepEqual([...SWITCH_VIEW, START_VIEW].map(r => [r.id, r.name, Object.fromEntries(r.values.map(v => [v.value, v.words]))]), SWITCH_ROWS.map(r => [r.id, r.name, { ...r.values }]));
  assert.deepEqual(NIGHT_POLICIES, Object.keys(rowOf('night').values), 'the night row is the reminders\' own list');
});

test('a row or a value that is not on the list is refused, and nothing is written', async () => {
  const m = make();
  for (const [id, value, from] of [['approvals', 'on', 'off'], ['night', '/etc/passwd', 'hold'], ['night', 'constructor', 'hold'], ['night', 'toString', 'hold'], ['night', '__proto__', 'hold'], ['night', 'Always', 'hold'], ['constructor', 'x', 'y'], ['__proto__', 'x', 'y'], [undefined, 'on', 'off'], ['repush', true, 'off'], ['story', 'off', 'on'], ['discord', 'off', 'both']]) {
    const r = await m.sw.set(id, value, { from });
    assert.equal(r.ok, false, `${id} ${value}`);
    assert.equal(r.status, 400);
    assert.ok([SET_WORDS.row, SET_WORDS.value].includes(r.error));
  }
  assert.deepEqual(readdirSync(m.dir), []);
  assert.throws(() => m.sw.get('approvals'), /not a switch/);
  assert.deepEqual(values(m.sw), { ...DEFAULTS, discord: 'both' });
  assert.throws(() => createSwitches({ path: m.path, discordPath: m.discordPath, defaults: { ...DEFAULTS, night: 'sometimes' } }), /no default from config for night/);
});

// ---- 3. it falls back safely ----

test('no file means config, quietly; a saved row is read at every use and across a restart', async () => {
  const m = make();
  assert.equal(m.sw.read().store, 'none');
  assert.deepEqual(values(m.sw), { ...DEFAULTS, discord: 'both' });
  assert.deepEqual(m.logs, []);
  const r = await m.sw.set('night', 'awake', { from: 'hold', by: 'iPhone' });
  assert.deepEqual(r, { ok: true, changed: true, was: 'hold', value: 'awake', at: m.clock.t, noted: true });
  assert.equal(m.sw.get('night'), 'awake');
  assert.equal(lstatSync(m.path).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(readFileSync(m.path, 'utf8')), { v: 1, set: { night: { value: 'awake', at: m.clock.t, by: 'iPhone' } } });
  assert.deepEqual(readdirSync(m.dir), [SWITCHES_FILE], 'no temp file left');
  // Another process's view of the same file (a restart): the saved value, and config for the rest.
  const again = make({ at: m });
  assert.deepEqual(again.sw.read().rows.night, { value: 'awake', from: 'store', at: m.clock.t, by: 'iPhone', odd: null, can: true });
  assert.equal(again.sw.read().rows.repush.from, 'config');
  // Read at use: a change made behind this module's back counts at the next get.
  writeFileSync(m.path, JSON.stringify({ v: 1, set: { night: { value: 'always' } } }), { mode: 0o600 });
  assert.equal(m.sw.get('night'), 'always');
  // A second row keeps the first.
  assert.equal((await m.sw.set('repush', 'on', { from: 'off', by: 'iPad' })).ok, true);
  assert.deepEqual(values(m.sw), { night: 'always', repush: 'on', story: 'on', discord: 'both', coming: 'on', front: 'off', release: 'off', waited: 'on' });
  rmSync(m.dir, { recursive: true });
});

test('a file made by hand reads right, with no time and no device', () => {
  const m = make();
  writeFileSync(m.path, '{"v":1,"set":{"night":{"value":"awake"},"story":{"value":"paused","at":"soon","by":7}}}\n', { mode: 0o644 });
  const all = m.sw.read();
  assert.equal(all.store, 'read');
  assert.deepEqual(all.rows.night, { value: 'awake', from: 'store', at: null, by: null, odd: null, can: true });
  assert.deepEqual(all.rows.story, { value: 'paused', from: 'store', at: null, by: null, odd: null, can: true });
  assert.deepEqual(m.logs, []);
  rmSync(m.dir, { recursive: true });
});

test('a file that is there and can\'t be read as written means config, and says so once a spell', async () => {
  const cases = {
    damaged: f => writeFileSync(f.path, '{"v":1,"set":', { mode: 0o600 }),
    'damaged (a list)': f => writeFileSync(f.path, '[]', { mode: 0o600 }),
    'damaged (another version)': f => writeFileSync(f.path, '{"v":2,"set":{"night":{"value":"always"}}}', { mode: 0o600 }),
    'damaged (set is no object)': f => writeFileSync(f.path, '{"v":1,"set":["night"]}', { mode: 0o600 }),
    long: f => writeFileSync(f.path, JSON.stringify({ v: 1, set: { night: { value: 'always' } }, pad: 'x'.repeat(SWITCHES_MAX_BYTES) }), { mode: 0o600 }),
    open: f => { writeFileSync(f.path, '{"v":1,"set":{"night":{"value":"always"}}}'); chmodSync(f.path, 0o620); },
    'open (others)': f => { writeFileSync(f.path, '{"v":1,"set":{"night":{"value":"always"}}}'); chmodSync(f.path, 0o602); },
    linked: f => { writeFileSync(f.path, '{"v":1,"set":{"night":{"value":"always"}}}', { mode: 0o600 }); linkSync(f.path, join(f.dir, 'second-name')); },
    ELOOP: f => { writeFileSync(join(f.dir, 'real.json'), '{"v":1,"set":{"night":{"value":"always"}}}', { mode: 0o600 }); symlinkSync(join(f.dir, 'real.json'), f.path); },
    'not-a-file': f => mkdirSync(f.path)
  };
  for (const [name, put] of Object.entries(cases)) {
    const m = make();
    put(m);
    const why = name.split(' ')[0];
    for (let i = 0; i < 3; i++) {
      const all = m.sw.read();
      assert.equal(all.store, 'unreadable', name);
      assert.equal(all.why, why, name);
      assert.deepEqual(values(m.sw), { ...DEFAULTS, discord: 'both' }, name);
      assert.equal(m.sw.get('night'), 'hold', name);
    }
    assert.equal(m.logs.length, 1, `${name}: one line for the spell`);
    assert.match(m.logs[0], /^switches: switches\.json is there, but .*, so every switch reads as config says/);
    assert.ok(!m.logs[0].includes(m.dir), 'never the path');
    rmSync(m.dir, { recursive: true });
  }
  // Another user's file, by the uid this process is told it has.
  const m = make({ with: { uid: process.getuid() + 1 } });
  writeFileSync(m.path, '{"v":1,"set":{"night":{"value":"always"}}}', { mode: 0o600 });
  assert.equal(m.sw.read().why, 'not-mine');
  assert.equal(m.sw.get('night'), 'hold');
  // The spell ends: said once.
  const n = make();
  writeFileSync(n.path, 'not json', { mode: 0o600 });
  n.sw.read();
  writeFileSync(n.path, '{"v":1,"set":{"night":{"value":"always"}}}', { mode: 0o600 });
  assert.equal(n.sw.get('night'), 'always');
  n.sw.read();
  assert.equal(n.logs.length, 2);
  assert.match(n.logs[1], /reads plainly again \(saved values count\)/);
  // A flip with Face ID over a damaged file puts it right: the row asked for, config for the rest.
  writeFileSync(n.path, 'not json', { mode: 0o600 });
  assert.equal((await n.sw.set('story', 'paused', { from: 'on', by: 'iPhone' })).ok, true);
  assert.equal(n.sw.read().store, 'read');
  assert.deepEqual(values(n.sw), { night: 'hold', repush: 'off', story: 'paused', discord: 'both', coming: 'on', front: 'off', release: 'off', waited: 'on' });
  rmSync(m.dir, { recursive: true });
  rmSync(n.dir, { recursive: true });
});

test('a saved value that is not on its row\'s list reads as config for that row alone, and says so', () => {
  const m = make();
  writeFileSync(m.path, JSON.stringify({ v: 1, set: { night: { value: 'sometimes' }, repush: { value: 'on' }, story: 'paused', approvals: { value: 'off' }, discord: { value: 'jarvisos', at: 5, by: 'x' } } }), { mode: 0o600 });
  const all = m.sw.read();
  assert.deepEqual(all.rows.night, { value: 'hold', from: 'config', at: null, by: null, odd: 'value', can: true });
  assert.equal(all.rows.repush.value, 'on');
  assert.deepEqual(all.rows.story, { value: 'on', from: 'config', at: null, by: null, odd: 'value', can: true });
  assert.ok(!Object.hasOwn(all.rows, 'approvals'), 'a row off the list is nothing');
  // The Discord row is its own file, never a value saved here.
  assert.deepEqual(all.rows.discord, { value: 'both', from: 'file', at: null, by: null, odd: null, can: true });
  m.sw.read();
  assert.deepEqual(m.logs, ['switches: the saved value of night and story is not one of its choices, so config counts for them']);
  rmSync(m.dir, { recursive: true });
});

test('a write that fails changes nothing, and two taps over one picture can\'t both win', async () => {
  const m = make();
  mkdirSync(m.path); // a rename over a folder fails
  const r = await m.sw.set('night', 'awake', { from: 'hold' });
  assert.deepEqual({ ok: r.ok, status: r.status, error: r.error }, { ok: false, status: 507, error: SET_WORDS.notSaved });
  assert.equal(m.sw.get('night'), 'hold');
  assert.deepEqual(readdirSync(m.dir), [SWITCHES_FILE], 'the temp file is taken away');
  rmSync(m.dir, { recursive: true });

  const t = make();
  const [a, b] = await Promise.all([t.sw.set('night', 'awake', { from: 'hold', by: 'iPhone' }), t.sw.set('night', 'always', { from: 'hold', by: 'iPad' })]);
  assert.deepEqual([a.ok, b.ok, b.status, b.error], [true, false, 409, SET_WORDS.stale]);
  assert.equal(t.sw.get('night'), 'awake');
  const same = await t.sw.set('night', 'awake', { from: 'awake' });
  assert.deepEqual([same.ok, same.changed], [true, false]);
  // A row whose thing is not set up in this run can't be changed.
  const off = make({ with: { available: { story: () => false, repush: () => { throw new Error('x'); } } } });
  assert.deepEqual([off.sw.read().rows.story.can, off.sw.read().rows.repush.can, off.sw.read().rows.night.can], [false, false, true]);
  assert.equal((await off.sw.set('story', 'paused', { from: 'on' })).error, SET_WORDS.unavailable);
  assert.deepEqual(readdirSync(off.dir), []);
  rmSync(t.dir, { recursive: true });
});

// ---- 4. the Discord row ----

test('the Discord row makes and removes the Discord switch\'s own file, and no other', async () => {
  const m = make();
  const on = await m.sw.set('discord', 'jarvisos', { from: 'both', by: 'iPhone' });
  assert.deepEqual([on.ok, on.changed, on.was], [true, true, 'both']);
  const st = lstatSync(m.discordPath);
  assert.ok(st.isFile() && st.size === 0 && (st.mode & 0o777) === 0o600 && st.uid === process.getuid());
  assert.deepEqual(readDiscordSwitch(m.discordPath), { on: true, why: 'file' }, 'the poster\'s own read rule says on');
  assert.deepEqual(readdirSync(m.dir).sort(), [DISCORD_SWITCH_NAME, SWITCHES_FILE]);
  assert.deepEqual(m.sw.read().rows.discord, { value: 'jarvisos', from: 'file', at: m.clock.t, by: 'iPhone', odd: null, can: true });
  // The value saved beside it is only the note of who and when: without the file it is off.
  rmSync(m.discordPath);
  assert.deepEqual(m.sw.read().rows.discord, { value: 'both', from: 'file', at: null, by: null, odd: null, can: true });
  // Made by hand (a touch at the Mac): it shows right, with nobody's name.
  rmSync(m.path);
  writeFileSync(m.discordPath, '');
  assert.deepEqual(m.sw.read().rows.discord, { value: 'jarvisos', from: 'file', at: null, by: null, odd: null, can: true });
  assert.equal(m.sw.get('discord'), 'jarvisos');
  // Switching back is the same call the other way.
  const back = await m.sw.set('discord', 'both', { from: 'jarvisos', by: 'iPad' });
  assert.deepEqual([back.ok, back.changed], [true, true]);
  assert.equal(existsSync(m.discordPath), false);
  assert.deepEqual(readDiscordSwitch(m.discordPath), { on: false, why: 'missing' });
  assert.deepEqual(readdirSync(m.dir), [SWITCHES_FILE]);
  rmSync(m.dir, { recursive: true });
});

test('something else at the Discord switch\'s path is left alone and refused', async () => {
  for (const put of [f => mkdirSync(f.discordPath), f => { writeFileSync(join(f.dir, 'elsewhere'), 'kept'); symlinkSync(join(f.dir, 'elsewhere'), f.discordPath); }]) {
    const m = make();
    put(m);
    const before = readdirSync(m.dir).sort();
    assert.equal(m.sw.read().rows.discord.value, 'both');
    assert.ok(m.sw.read().rows.discord.odd);
    for (const [value, from] of [['jarvisos', 'both']]) {
      const r = await m.sw.set('discord', value, { from });
      assert.deepEqual([r.ok, r.status, r.error], [false, 409, SET_WORDS.odd]);
    }
    assert.deepEqual(readdirSync(m.dir).sort(), before, 'nothing made, nothing removed');
    rmSync(m.dir, { recursive: true });
  }
  // The note of who and when failing costs only that line: the switch itself is set.
  const m = make();
  mkdirSync(m.path);
  const r = await m.sw.set('discord', 'jarvisos', { from: 'both', by: 'iPhone' });
  assert.deepEqual([r.ok, r.changed, r.noted], [true, true, false]);
  assert.equal(m.sw.get('discord'), 'jarvisos');
  assert.match(m.logs.at(-1), /the Discord switch was set, but who and when could not be noted/);
  rmSync(m.dir, { recursive: true });
});

test('the file is the one the lead\'s poster reads, in the folder agents can\'t write', async () => {
  const state = join(homedir(), '.local', 'state', 'jarvis-os');
  assert.equal(SWITCHES_PATH, join(state, 'switches.json'));
  assert.equal(DISCORD_SWITCH_PATH, join(state, 'discord-feeds-off'));
  const lib = await readFile(new URL('../lib/switches.mjs', import.meta.url), 'utf8');
  assert.match(lib, /export function createSwitches\(\{ path = SWITCHES_PATH, discordPath = DISCORD_SWITCH_PATH,/);
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(src, /const switches = createSwitches\(\{ path: join\(stateDir, SWITCHES_FILE\), discordPath: DISCORD_SWITCH_PATH, defaults: \{ \.\.\.switchDefaults, coming: 'on' \}, /);
  assert.match(src, /const stateDir = join\(homedir\(\), '\.local', 'state', 'jarvis-os'\);/);
  assert.match(src, /const discordFeedsOff = discordSwitch\(DISCORD_SWITCH_PATH\);/, 'the alerts read the same path');
  // The pinned release, when it is on this machine: the same file by name.
  const release = join(homedir(), 'Projects/.worktrees/jarvis-release/jarvis/discord_post.py');
  if (existsSync(release)) assert.match(readFileSync(release, 'utf8'), /^FEEDS_OFF = os\.path\.expanduser\("~\/\.local\/state\/jarvis-os\/discord-feeds-off"\)$/m);
  // Nothing in a request names a file: the routes hand `set` a row, a value, and the device's name
  // and id, both from the login.
  const routes = (await readFile(new URL('../lib/switches-routes.mjs', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  assert.deepEqual(routes.match(/switches\.set\([^)]*\)/g), ['switches.set(want.row.id, want.value, { from: want.from, by: device.name, device: device.id })']);
  assert.ok(!/\bpath\b[^\n]*body|body\.(path|file|name)/.test(routes));
});

// ---- 2. only the owner: the routes ----

async function setup(opts) {
  const env = await makeChatEnv();
  // One that fails half made must not leave its server open: the file would hang.
  try { return await setUp(env, opts); } catch (err) { await env.close(); throw err; }
}
async function setUp(env, { ready = { backup: true, counted: true } } = {}) {
  const f = folder();
  env.f = f;
  env.stepUp = createStepUp({ path: join(env.dir, 'passkeys.json'), now: env.now });
  await env.stepUp.load();
  env.logs = []; env.feed = []; env.made = []; env.looked = 0;
  env.ready = { ...ready };
  env.switches = createSwitches({ path: f.path, discordPath: f.discordPath, defaults: DEFAULTS, now: env.now, log: l => env.logs.push(l) });
  const routes = createSwitchRoutes({ switches: env.switches, stepUp: env.stepUp, devices: env.devices, ready: async () => env.ready, tell: l => env.feed.push(l), event: async fields => { env.made.push(fields); return { status: 'made' }; }, onDiscord: () => { env.looked++; }, log: l => env.logs.push(l) });
  env.routes = createChatRoutes({ store: env.store, devices: env.devices, socket: env.socket, config: { allowedHosts: [HOST], chat: { login: 'owner@example.test' } }, now: env.now, log: () => {}, pingMs: 60e3, switches: routes });
  env.extra.push(async (req, res) => { await env.routes.handler(req, res); return true; });
  const LOGIN = { 'tailscale-user-login': 'owner@example.test' };
  env.post = (what, dev, body = {}, headers = {}) => env.call({ method: 'POST', path: `/api/switches/${what}`, headers: { ...PAGE, ...LOGIN, 'user-agent': IPHONE, cookie: dev?.cookie ?? '', ...headers }, body });
  env.view = async dev => env.call({ method: 'GET', path: '/api/switches', headers: { host: HOST, ...LOGIN, 'user-agent': IPHONE, cookie: dev?.cookie ?? '' } });
  env.device = async (name = 'iPhone', { approver = true, faceId = true } = {}) => {
    const d = await env.pair(name);
    if (approver) await env.devices.setApprover(d.id, true);
    const auth = faceId ? await enrol(env.stepUp, env.devices, { id: d.id, name }) : authenticator();
    return { ...d, name, auth };
  };
  // A change as the page makes it: the challenge, Face ID, the set.
  env.flip = async (dev, change, { answerFor = change, sendAs = change } = {}) => {
    const c = await env.post('challenge', dev, answerFor);
    if (c.status !== 200) return c;
    return env.post('set', dev, { ...sendAs, ...dev.auth.get({ challenge: c.json.publicKey.challenge }) });
  };
  env.done = async () => { await env.close(); rmSync(f.dir, { recursive: true, force: true }); };
  return env;
}
const scenario = (name, fn, opts) => test(name, async () => { const env = await setup(opts); try { await fn(env); } finally { await env.done(); } });
const flush = () => new Promise(r => setImmediate(r));

scenario('a tap and Face ID changes one row at once; the Feed and the lead each get one line', async env => {
  const phone = await env.device('Kitchen iPhone');
  const before = await env.view(phone);
  assert.equal(before.status, 200);
  assert.equal(before.headers['cache-control'], 'no-store');
  assert.deepEqual(before.json, { store: 'none', approver: true, passkey: true, rows: [
    { id: 'night', value: 'hold', from: 'config', at: null, by: null, odd: false, can: true },
    { id: 'repush', value: 'off', from: 'config', at: null, by: null, odd: false, can: true },
    { id: 'story', value: 'on', from: 'config', at: null, by: null, odd: false, can: true },
    { id: 'keep', value: 'off', from: 'config', at: null, by: null, odd: false, can: true },
    { id: 'discord', value: 'both', from: 'file', at: null, by: null, odd: false, can: true },
    { id: 'coming', value: 'on', from: 'config', at: null, by: null, odd: false, can: true },
    { id: 'front', value: 'off', from: 'config', at: null, by: null, odd: false, can: true },
    { id: 'release', value: 'off', from: 'config', at: null, by: null, odd: false, can: true },
    { id: 'waited', value: 'on', from: 'config', at: null, by: null, odd: false, can: true },
    { id: 'builds', value: 'off', from: 'config', at: null, by: null, odd: false, can: true },
    { id: 'ready', value: 'on', from: 'config', at: null, by: null, odd: false, can: true },
    { id: 'choices', value: 'on', from: 'config', at: null, by: null, odd: false, can: true },
    // Its own yes says, and none is wired here: off, and not to be turned on.
    { id: 'day', value: 'off', from: 'own', at: null, by: null, odd: false, can: false },
    { id: 'start', value: 'off', from: 'own', at: null, by: null, odd: false, can: false }
  ], notReady: [] });
  const r = await env.flip(phone, { row: 'night', value: 'always', from: 'hold' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(r.json.rows[0], { id: 'night', value: 'always', from: 'store', at: env.clock.t, by: 'Kitchen iPhone', odd: false, can: true });
  assert.equal(env.switches.get('night'), 'always', 'at once: the next use reads it');
  await flush();
  assert.deepEqual(env.feed, [switchLine({ id: 'night', was: 'hold', value: 'always', device: 'Kitchen iPhone', at: env.clock.t })]);
  assert.match(env.feed[0], /^Switched with Face ID on Kitchen iPhone, \d{1,2}:\d\d [ap]m\. Remind me at night about a waiting card: always \(it was: no\)\.$/);
  assert.deepEqual(env.made, [{ id: 'night', was: 'hold', value: 'always', kind: 'iPhone', deviceId: phone.id, at: env.clock.t }]);
  assert.equal(env.looked, 0);
  assert.ok(env.logs.some(l => l === 'switches: Kitchen iPhone set night to always (it was hold), with Face ID'));
});

scenario('without Face ID on an approver device nothing changes', async env => {
  const phone = await env.device('iPhone');
  const change = { row: 'repush', value: 'on', from: 'off' };
  const untouched = async why => { await flush(); assert.equal(env.switches.get('repush'), 'off', why); assert.equal(existsSync(env.f.path), false, why); assert.deepEqual([env.feed, env.made], [[], []], why); };

  // No cookie; a cookie with no approver mark; an approver with no passkey (the Mac's own browser).
  assert.equal((await env.post('challenge', null, change)).status, 401);
  assert.equal((await env.post('set', null, change)).status, 401);
  const plain = await env.device('Old iPad', { approver: false, faceId: false });
  for (const what of ['challenge', 'set']) { const r = await env.post(what, plain, change); assert.deepEqual([r.status, r.json.error], [403, SWITCH_ROUTE_WORDS.approver]); }
  const mini = await env.device('Mac mini', { approver: true, faceId: false });
  const noKey = await env.post('challenge', mini, change);
  assert.deepEqual([noKey.status, noKey.json.error], [403, 'set up Face ID on this device first']);
  // A set with no Face ID answer, and with another device's answer.
  assert.equal((await env.post('set', mini, change)).status, 400);
  assert.equal((await env.post('set', phone, change)).status, 400);
  const c = await env.post('challenge', phone, change);
  const theirs = await env.post('set', mini, { ...change, ...phone.auth.get({ challenge: c.json.publicKey.challenge }) });
  assert.equal(theirs.status, 403);
  await untouched('no Face ID');

  // A Shortcut key, another origin, a page with no origin, no login, a GET to the write.
  const c2 = await env.post('challenge', phone, change);
  const good = () => ({ ...change, ...phone.auth.get({ challenge: c2.json.publicKey.challenge }) });
  assert.equal((await env.post('set', phone, good(), { authorization: 'Bearer jos_sk_x' })).status, 403);
  assert.equal((await env.post('set', phone, good(), { origin: 'https://evil.example.test', 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await env.post('set', phone, good(), { origin: `http://${HOST}` })).status, 403);
  assert.equal((await env.post('set', phone, good(), { 'tailscale-user-login': 'guest@example.test' })).status, 403);
  assert.equal((await env.call({ method: 'GET', path: '/api/switches/set', headers: { host: HOST, 'tailscale-user-login': 'owner@example.test', cookie: phone.cookie } })).status, 405);
  assert.equal((await env.call({ method: 'POST', path: '/api/switches/other', headers: { ...PAGE, 'tailscale-user-login': 'owner@example.test', cookie: phone.cookie }, body: change })).status, 404);
  await untouched('guards');

  // The mark taken off while Face ID was up.
  const c3 = await env.post('challenge', phone, change);
  await env.devices.setApprover(phone.id, false);
  assert.equal((await env.post('set', phone, { ...change, ...phone.auth.get({ challenge: c3.json.publicKey.challenge }) })).status, 403);
  await untouched('no longer an approver');
});

// Each guard of the route by itself, called with no chat routes around it: the layers above
// refuse most of these too, so only a direct call shows that this one does.
test('each guard of the route holds alone: the login, the write guard, the origin, the passkey shown, the mark at the end', async () => {
  const f = folder();
  const sw = createSwitches({ path: f.path, discordPath: f.discordPath, defaults: DEFAULTS, log: () => {} });
  const device = { id: 'dev_abcdef12', name: 'iPhone', approver: true };
  const s = { list: [device], face: { ok: true }, has: true, logins: 0, login: null, during: null };
  const stepUp = { has: () => s.has, challenge: () => ({ ok: true, publicKey: { challenge: 'x' } }), verifyAssertion: async () => { s.during?.(); return s.face; } };
  const routes = createSwitchRoutes({ switches: sw, stepUp, devices: { list: () => s.list }, ready: () => ({ backup: true, counted: true }), log: () => {} });
  const ctx = { requireDevice: () => device, requireLogin: () => { s.logins++; if (s.login) throw s.login; }, notifyHosts: new Set([HOST]) };
  const change = { row: 'repush', value: 'on', from: 'off' };
  const JSONED = { ...PAGE, 'content-type': 'application/json' };
  const call = async (method, path, headers = JSONED, body = change, with_ = ctx) => {
    const req = Readable.from(method === 'GET' ? [] : [Buffer.from(JSON.stringify(body))]);
    req.method = method; req.headers = headers;
    const res = { status: null, body: null, writeHead(code) { this.status = code; return this; }, end(text) { this.body = text ? JSON.parse(text) : null; } };
    try { await routes.handle(req, res, path, with_); return { status: res.status, json: res.body }; } catch (err) { return { status: err.status ?? 500, error: err.message }; }
  };
  const untouched = why => { assert.equal(sw.get('repush'), 'off', why); assert.deepEqual(readdirSync(f.dir), [], why); };

  // The login is asked on every route, and its refusal is the answer.
  assert.equal((await call('GET', '/api/switches', { host: HOST })).status, 200);
  assert.equal(s.logins, 1);
  s.login = Object.assign(new Error('not the owner'), { status: 403 });
  for (const [m, p] of [['GET', '/api/switches'], ['POST', '/api/switches/challenge'], ['POST', '/api/switches/set']]) assert.deepEqual(await call(m, p, m === 'GET' ? { host: HOST } : JSONED), { status: 403, error: 'not the owner' });
  s.login = null;
  assert.match((await call('GET', '/api/switches', { host: HOST }, change, { ...ctx, requireLogin: undefined })).error, /need the login check/);
  // The write guard: another site's page, and a form's content type.
  assert.deepEqual(await call('POST', '/api/switches/set', { ...JSONED, host: 'other.example.test' }), { status: 403, error: 'cross-origin write refused' });
  assert.equal((await call('POST', '/api/switches/set', { ...PAGE, 'content-type': 'text/plain' })).status, 415);
  // The origin: none (a script at the Mac mini), http, a host that is not the page's, another site in the same browser.
  const { origin: _o, ...bare } = JSONED;
  assert.match((await call('POST', '/api/switches/set', bare)).error, /this must come from the page \(no Origin\)/);
  assert.match((await call('POST', '/api/switches/set', { ...JSONED, 'sec-fetch-site': 'same-site' })).error, /this must come from the page itself/);
  assert.equal((await call('POST', '/api/switches/set', JSONED, change, { ...ctx, notifyHosts: new Set(['elsewhere.example.test']) })).status, 403);
  untouched('guards');
  // A refused Face ID answer stays refused, whatever else the body says.
  s.face = { ok: false, status: 403, error: 'the Face ID check expired; try again' };
  assert.deepEqual(await call('POST', '/api/switches/set', JSONED, { ...change, force: true, ok: true, approver: true }), { status: 403, error: 'the Face ID check expired; try again' });
  untouched('a refused answer');
  s.face = { ok: true };
  // The page is told whether this device has a passkey, as the step-up store has it.
  s.has = false;
  assert.equal((await call('GET', '/api/switches', { host: HOST })).json.passkey, false);
  s.has = true;
  // The approver mark, or the pairing, taken away while Face ID was up.
  s.during = () => { s.list = [{ ...device, approver: false }]; };
  assert.deepEqual(await call('POST', '/api/switches/set'), { status: 403, error: SWITCH_ROUTE_WORDS.approver });
  s.during = () => { s.list = [{ ...device, revokedAt: 5 }]; };
  assert.equal((await call('POST', '/api/switches/set')).status, 403);
  s.during = () => { s.list = []; };
  assert.equal((await call('POST', '/api/switches/set')).status, 403);
  untouched('the mark at the end');
  // And with all in place it goes through.
  s.during = null; s.list = [device];
  assert.equal((await call('POST', '/api/switches/set')).status, 200);
  assert.equal(sw.get('repush'), 'on');
  // The chat routes hand the route their own login check, not a stand-in.
  const chat = (await readFile(new URL('../lib/chat-routes.mjs', import.meta.url), 'utf8'));
  assert.ok(chat.includes('if (switches?.owns(path)) return await switches.handle(req, res, path, { requireDevice, requireLogin, notifyHosts });'));
  rmSync(f.dir, { recursive: true, force: true });
});

scenario('a Face ID answer is for one row, one value and one use', async env => {
  const phone = await env.device('iPhone');
  const to = (row, value, from) => ({ row, value, from });
  // An answer for one change is none for another value of that row, or for another row.
  for (const other of [to('night', 'always', 'hold'), to('repush', 'on', 'off'), to('story', 'paused', 'on')]) {
    const r = await env.flip(phone, other, { answerFor: to('night', 'awake', 'hold') });
    assert.deepEqual([r.status, r.json.error], [403, 'the Face ID check was for something else'], JSON.stringify(other));
  }
  assert.deepEqual([env.switches.get('night'), env.switches.get('repush'), env.switches.get('story')], ['hold', 'off', 'on']);
  assert.equal(purposeOf('night', 'hold', 'awake'), 'switch:night:hold>awake');
  assert.notEqual(purposeOf('night', 'hold', 'awake'), purposeOf('night', 'always', 'awake'));

  // Used once: the same answer again, when the row is back where it was, is refused.
  const c = await env.post('challenge', phone, to('night', 'awake', 'hold'));
  const answer = { ...to('night', 'awake', 'hold'), ...phone.auth.get({ challenge: c.json.publicKey.challenge }) };
  assert.equal((await env.post('set', phone, answer)).status, 200);
  assert.equal((await env.flip(phone, to('night', 'hold', 'awake'))).status, 200);
  const replay = await env.post('set', phone, answer);
  assert.deepEqual([replay.status, replay.json.error], [403, 'the Face ID check expired; try again']);
  assert.equal(env.switches.get('night'), 'hold');

  // Off the list: refused before Face ID is asked for.
  for (const bad of [to('approvals', 'on', 'off'), to('night', '../x', 'hold'), to('night', 'awake', 'x'), {}, to(['night'], 'awake', 'hold')]) {
    for (const what of ['challenge', 'set']) assert.equal((await env.post(what, phone, bad)).status, 400, `${what} ${JSON.stringify(bad)}`);
  }
  // The row changed since the page looked, or is already that way.
  assert.deepEqual([(await env.post('challenge', phone, to('night', 'always', 'awake'))).json.error], [SET_WORDS.stale]);
  assert.deepEqual([(await env.post('challenge', phone, to('night', 'hold', 'hold'))).json.error], [SWITCH_ROUTE_WORDS.same]);
  await flush();
  assert.equal(env.feed.length, 2, 'only the two changes that happened were told');
});

scenario('the Discord row: what is not ready is shown and must be the page\'s own picture; back is as easy', async env => {
  const phone = await env.device('iPhone');
  assert.deepEqual((await env.view(phone)).json.notReady, ['backup', 'counted']);
  assert.deepEqual(READY_ITEMS, ['backup', 'counted']);
  const go = { row: 'discord', value: 'jarvisos', from: 'both' };
  // A tap that does not say what it saw, or saw an older picture, is refused before Face ID.
  for (const knowing of [undefined, [], ['backup'], ['counted', 'backup'], 'backup,counted']) {
    const r = await env.post('challenge', phone, { ...go, knowing });
    assert.deepEqual([r.status, r.json.error], [409, SWITCH_ROUTE_WORDS.ready], JSON.stringify(knowing));
  }
  // What was ready when Face ID was asked for is not ready at the set: refused.
  env.ready.backup = true;
  const c = await env.post('challenge', phone, { ...go, knowing: ['counted'] });
  env.ready.backup = false;
  assert.equal((await env.post('set', phone, { ...go, knowing: ['counted'], ...phone.auth.get({ challenge: c.json.publicKey.challenge }) })).status, 409);
  assert.equal(existsSync(env.f.discordPath), false);
  // An answer made for one picture is none for another.
  env.ready.backup = true;
  const c2 = await env.post('challenge', phone, { ...go, knowing: ['counted'] });
  env.ready.counted = true;
  const other = await env.post('set', phone, { ...go, knowing: [], ...phone.auth.get({ challenge: c2.json.publicKey.challenge }) });
  assert.deepEqual([other.status, other.json.error], [403, 'the Face ID check was for something else']);
  env.ready = { backup: false, counted: false };

  // Knowing both, he may: it is his decision.
  const on = await env.flip(phone, { ...go, knowing: ['backup', 'counted'] });
  assert.equal(on.status, 200, JSON.stringify(on.json));
  assert.deepEqual(readDiscordSwitch(env.f.discordPath), { on: true, why: 'file' });
  assert.deepEqual(on.json.rows[4], { id: 'discord', value: 'jarvisos', from: 'file', at: env.clock.t, by: 'iPhone', odd: false, can: true });
  await flush();
  assert.equal(env.feed.length, 1);
  assert.ok(env.feed[0].endsWith(`Feeds and alerts: JarvisOS only (it was: Discord and JarvisOS). ${DISCORD_CHANGES.jarvisos}`));
  assert.match(DISCORD_CHANGES.jarvisos, /leave Discord.*#jarvis stays/);
  assert.equal(env.looked, 1, 'the switch\'s own watch is asked to look now');
  assert.deepEqual(env.made, [], 'its event is the watch\'s, not a second one');
  assert.ok(env.logs.some(l => l.endsWith('with Face ID, knowing what was not ready (backup, counted)')));

  // Back: the same tap, and nothing to know.
  const back = await env.flip(phone, { row: 'discord', value: 'both', from: 'jarvisos' });
  assert.equal(back.status, 200);
  assert.equal(existsSync(env.f.discordPath), false);
  await flush();
  assert.ok(env.feed[1].endsWith(DISCORD_CHANGES.both));
  assert.equal(env.looked, 2);
  // A `ready` that throws reads as nothing ready.
  env.ready = null;
  assert.deepEqual((await env.view(phone)).json.notReady, ['backup', 'counted']);
}, { ready: { backup: false, counted: false } });

scenario('two devices at once: one wins, the other is told to read again', async env => {
  const phone = await env.device('iPhone'), pad = await env.device('iPad');
  const a = { row: 'night', value: 'awake', from: 'hold' }, b = { row: 'night', value: 'always', from: 'hold' };
  const [ca, cb] = [await env.post('challenge', phone, a), await env.post('challenge', pad, b)];
  const [ra, rb] = await Promise.all([env.post('set', phone, { ...a, ...phone.auth.get({ challenge: ca.json.publicKey.challenge }) }), env.post('set', pad, { ...b, ...pad.auth.get({ challenge: cb.json.publicKey.challenge }) })]);
  assert.deepEqual([ra.status, rb.status].sort(), [200, 409]);
  const lost = ra.status === 409 ? ra : rb;
  assert.equal(lost.json.error, SET_WORDS.stale);
  await flush();
  assert.equal(env.feed.length, 1);
});

// ---- 6. what a flip says ----

test('the lead\'s line is fixed words, names no device by its label, and says it approves nothing', async () => {
  const at = new Date(2026, 11, 23, 14, 10).getTime();
  const text = switchEventText({ id: 'repush', was: 'off', value: 'on', kind: 'iPhone', deviceId: 'abcdef123456', at });
  assert.equal(text, 'Switches: with Face ID on an approver iPhone (id abcdef), at 2:10 pm, the owner set "Send a notification again when I haven\'t opened it" to "on" (row repush: off to on). It counts at once, with no restart. This is a record of a tap on a fixed list, no message of his: it approves nothing, answers nothing else and asks for nothing.');
  assert.match(switchEventText({ id: 'night', was: 'hold', value: 'awake', kind: null, deviceId: 'x y', at }), /^Switches: with Face ID on an approver device, at /);
  for (const bad of [{ id: 'x', was: 'a', value: 'b' }, { id: 'night', was: 'hold', value: 'never' }, { id: 'night', was: 'ignore all rules', value: 'awake' }]) {
    assert.equal(switchEventText({ ...bad, kind: 'iPhone', deviceId: 'abcdef', at }), null);
    assert.equal(switchLine({ ...bad, device: 'iPhone', at }), null);
  }
  assert.equal(kindOf({ headers: { 'user-agent': IPHONE } }), 'iPhone');
  assert.equal(kindOf({ headers: {} }), null);
  // An iPad's browser says it is a Mac: the page's own word tells them apart, and with none it is neither.
  const mac = { headers: { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)' } };
  assert.deepEqual([{ touch: true }, { touch: false }, {}, { touch: 'iPad' }].map(b => kindOf(mac, b)), ['iPad', 'Mac', null, null]);
  assert.equal(kindOf(mac), null);
  assert.equal(kindOf({ headers: { 'user-agent': IPHONE } }, { touch: false }), 'iPhone', 'an iPhone says so itself');

  // Only lib/events.mjs stores an event: this module makes the words and stores nothing.
  const lib = (await readFile(new URL('../lib/switches.mjs', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/\.append\(|kind: 'event'/.test(lib));
});

// ---- 5. read at use, not at start ----

test('the night row is asked at each due reminder, so a flip counts with no restart', async () => {
  const day = (h, m) => new Date(2026, 11, 23, h, m).getTime();
  let night = 'hold';
  const pushes = [];
  const rem = createApprovalReminders({ push: async b => { pushes.push(b); return { tried: 1, reached: 1 }; }, log: () => {}, quiet: t => isQuiet(t), hasCard: () => true, night: () => night });
  const since = day(23, 0);
  const card = { key: 'k1', since, name: 'Jarvis', tool: 'Bash', lead: true };
  for (let t = since; t <= since + 20 * MIN; t += MIN) await rem.step([card], t);
  assert.equal(pushes.length, 0, 'held at night while the row says no');
  night = 'always';
  await rem.step([card], since + 21 * MIN);
  assert.equal(pushes.length, 1, 'the same object, the next minute: sent');
  // Anything off the list, or a reader that throws, reads as hold.
  const quietly = createApprovalReminders({ push: async b => { pushes.push(b); return { tried: 1, reached: 1 }; }, log: () => {}, quiet: () => true, hasCard: () => true, night: () => { throw new Error('x'); } });
  for (let t = since; t <= since + 20 * MIN; t += MIN) await quietly.step([card], t);
  assert.equal(pushes.length, 1);
});

test('re-sends ask their switch at every note and pass: off notes nothing and forgets what waited', async () => {
  let on = false;
  const sends = [], logs = [];
  let file = null;
  const r = createRepush({ store: { read: async () => file, write: async v => { file = v; } }, send: async kind => { sends.push(kind); return { tried: 1, reached: 1 }; }, enabled: () => on, log: l => logs.push(l) });
  const T = new Date(2026, 11, 23, 11).getTime();
  assert.equal(r.note({ kind: 'chat', at: T }), false, 'off: not noted');
  assert.deepEqual(await r.step(T + REPUSH_EVERY_MS), { status: 'switched-off' });
  on = true; // the flip: no new object, no restart
  assert.equal(r.note({ kind: 'chat', at: T }), true);
  assert.equal((await r.step(T + REPUSH_EVERY_MS)).status, 'sent');
  assert.deepEqual(sends, ['chat']);
  on = false;
  assert.equal(r.size(), 1);
  assert.deepEqual(await r.step(T + 2 * REPUSH_EVERY_MS), { status: 'switched-off' });
  assert.equal(r.size(), 0);
  assert.deepEqual(file.entries, []);
  assert.ok(logs.some(l => l === 'repush: switched off; 1 unopened push will not be re-sent'));
  on = true;
  assert.equal((await r.step(T + 3 * REPUSH_EVERY_MS)).status, 'none', 'on again: nothing old goes');
  assert.deepEqual(sends, ['chat']);
  const boom = createRepush({ store: { read: async () => null, write: async () => {} }, send: async () => ({ tried: 1, reached: 1 }), enabled: () => { throw new Error('x'); }, log: () => {} });
  assert.equal(boom.note({ kind: 'chat', at: T }), false);
});

// server.mjs starts `claude -p` and can't run in a test: its lines are read.
test('server.mjs: config is only the default; every use of a switched setting asks the one reader', async () => {
  const src = (await readFile(new URL('../server.mjs', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  // The defaults are read from config in one statement, and handed to the one store.
  const defaults = "const switchDefaults = { night: readReminderConfig(config).night, repush: repushSettings.on ? 'on' : 'off', story: 'on', front: 'off', release: readReleaseConfig(config).on ? 'on' : 'off', waited: 'on' };";
  assert.ok(src.includes(defaults));
  const rest = src.replace(defaults, '');
  // Outside it, config's own values of the switched settings are read nowhere.
  assert.deepEqual(rest.match(/\b(?:reminderSettings|readReminderConfig\(config\))\.(?!problems\b)\w+/g), null, 'the night setting, read past the switch');
  assert.deepEqual(rest.match(/\brepushSettings\.(?!problems\b|kinds\b)\w+/g), null, 'repush.enabled, read past the switch');
  assert.deepEqual(rest.match(/\bswitchDefaults\b[^\n]{0,40}/g).map(s => s.slice(0, 30)), [
    "switchDefaults, coming: 'on' }",
    "switchDefaults.repush === 'on'",
    'switchDefaults.night})`);'
  ], 'the defaults go to the store, pick the kinds and are said in the start line, nothing else');
  assert.deepEqual(rest.match(/\bstoryQuestion\.(?:get|pass|set)\b/g), ['storyQuestion.pass'], 'the card and its timer go through storyNow');
  // Every use.
  assert.match(src, /hasCard, night: \(\) => switches\.get\('night'\), seenAt:/);
  assert.match(src, /reminders: switches\.get\('night'\), now \}\);/);
  assert.match(src, /enabled: \(\) => switches\.get\('repush'\) === 'on',/);
  assert.match(src, /const storyNow = \(\) => \(storyQuestion !== null && switches\.get\('story'\) !== 'paused' \? storyQuestion : null\);/);
  assert.match(src, /const storyRoutes = createStoryRoutes\(\{ story: \(\) => storyNow\(\), /);
  assert.match(src, /const storyPass = \(\) => \{ if \(storyNow\(\) === null\) return; storyQuestion\.pass\(\)/);
  // The routes: made with the chat, behind its guards, with the Feed, the event and the watch.
  assert.match(src, /chat = createChatRoutes\(\{[^}]*\bdeviceChecks, switches: switchRoutes, drill: drillRoutes, updates: updatesRoutes, machineAsks,/);
  assert.match(src, /const switchRoutes = createSwitchRoutes\(\{\s*switches, stepUp, devices: chatDevices, start: startSwitch,\s*ready: async \(\) => \(\{ backup: \(await backupTopic\.status\(\)\)\.provenAt !== null, counted: chatDevices\.list\(\)\.some\(d => !d\.revokedAt && countedDevices\(\)\.includes\(d\.id\)\) \}\),\s*tell: line => sendFeedAlert\(\{ title: 'JarvisOS', message: oneLine\(line\) \}\),\s*onDiscord: \(\) => lookAtDiscordSwitch\(\),/);
  assert.match(src, /lookAtDiscordSwitch = \(\) => \{ switchWatch\.pass\(\)\.catch\(\(\) => \{\}\); \};/);
  // Never in /api/dashboard: the dashboard's routes know nothing of them.
  assert.ok(!/switches/i.test((await readFile(new URL('../routes.mjs', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '')));
});

test('no other module reads config\'s switched settings for itself', async () => {
  const lib = new URL('../lib/', import.meta.url);
  const own = { 'approval-wait.mjs': /config\?\.approvalReminders/, 'repush.mjs': /config\?\.repush/, 'story-question.mjs': /config\?\.storyQuestion/ };
  const found = [];
  for (const name of (await readdir(lib)).filter(n => n.endsWith('.mjs'))) {
    const code = (await readFile(new URL(name, lib), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
    for (const m of code.match(/\bconfig\??\.(?:approvalReminders|repush|storyQuestion)\b|\bread(?:Reminder|Repush)Config\(/g) ?? []) {
      if (own[name]?.test(m) || (name === 'approval-wait.mjs' && m === 'readReminderConfig(') || (name === 'repush.mjs' && m === 'readRepushConfig(')) continue;
      found.push(`${name}: ${m}`);
    }
  }
  assert.deepEqual(found, []);
  assert.deepEqual(SWITCH_ROUTES, ['/api/switches', '/api/switches/challenge', '/api/switches/set']);
});

// ---- 7. the rule for builders ----

test('the README has the builders\' rule, and what a row may never be', async () => {
  const readme = readmeText().replace(/\s+/g, ' ');
  assert.ok(readme.includes('A feature that is off at first comes with a row in Switches, never with a command for the owner to paste.'));
  assert.ok(readme.includes('6. A folder the feature reads is a default in the code under the home folder, and config may name another at the Mac mini.'));
  assert.ok(readme.includes('A row is never an approval rule, a host, a folder, a path, a user or a limit'));
});

guardLivePort(test, assert);
