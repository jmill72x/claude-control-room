// Run B's source tests (board 2f194102; the spec's test 17 and Ultron's 12-16 rulings):
// what must hold in the code as written, since server.mjs can't run in a test. The mode
// ships as soak with no override; the bundle maker is taken once, in server.mjs, and no
// other code can reach it; the claim has no TCP route; no code writes or removes a kill
// file; and each of Run B's test files carries the guard against the live port.
// Nothing here touches :8322, data/ or ~/.local/state/jarvis-os.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { guardLivePort } from './helpers/no-live-port.mjs';
import { createHandler } from '../routes.mjs';
import { BUNDLE_MODE } from '../lib/bundle-text.mjs';

const SERVER = fileURLToPath(new URL('..', import.meta.url));
const REPO = join(SERVER, '..');
const read = p => readFile(p, 'utf8');
// A file's code with its whole-line comments taken out.
const code = text => text.split('\n').filter(l => !/^\s*(\/\/|\/\*|\*)/.test(l)).join('\n');
async function filesUnder(dir, keep) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name === 'test' || e.name === 'tests' || e.name === 'data' || e.name === 'todos-history' || e.name.startsWith('.')) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...await filesUnder(p, keep));
    else if (keep.test(e.name)) out.push(p);
  }
  return out;
}
const serverFiles = () => filesUnder(SERVER, /\.mjs$/);
const webFiles = () => filesUnder(join(REPO, 'web', 'src'), /\.(js|jsx|mjs)$/);
const short = p => p.slice(REPO.length + 1);

test('BUNDLE_MODE ships as soak: one constant, in tracked code, with no environment or config override', async () => {
  assert.equal(BUNDLE_MODE, 'soak');
  const text = code(await read(join(SERVER, 'lib', 'bundle-text.mjs')));
  assert.equal(text.match(/BUNDLE_MODE\s*=/g).length, 1, 'assigned once');
  assert.match(text, /\nexport const BUNDLE_MODE = 'soak';\n/);
  for (const f of ['bundle-text.mjs', 'bundle-due.mjs', 'bundle-ledger.mjs']) {
    const src = code(await read(join(SERVER, 'lib', f)));
    assert.ok(!/process\.env|\bconfig\b|readConfig|argv/.test(src), `${f} reads no environment, config or argument`);
  }
  // Nothing else assigns it, and the only caller that makes the check passes no mode.
  for (const p of await serverFiles()) {
    const src = code(await read(p));
    if (!p.endsWith('bundle-text.mjs')) assert.ok(!/BUNDLE_MODE\s*=[^=]/.test(src.replace(/mode = BUNDLE_MODE/g, '')), `${short(p)} does not assign the mode`);
  }
  const server = code(await read(join(SERVER, 'server.mjs')));
  assert.equal(server.match(/createBundleDue\(/g).length, 1);
  const made = server.slice(server.indexOf('bundles = createBundleDue({'), server.indexOf('\n});', server.indexOf('bundles = createBundleDue({')));
  assert.ok(made.length > 100 && !/\bmode\b/.test(made), 'server.mjs hands createBundleDue no mode');
  assert.ok(!/BUNDLE_MODE/.test(server), 'server.mjs never names the constant: it reads bundles.mode');
});

test('the bundle maker is taken once, in server.mjs, before any holder gets the events module; no other code can make a bundle event', async () => {
  const server = code(await read(join(SERVER, 'server.mjs')));
  assert.equal(server.match(/takeBundleDue/g).length, 1);
  assert.match(server, /events = createEvents\(\{[^\n]*\}\);\s*await events\.load\(\);\s*bundleMaker = events\.takeBundleDue\(\);/);
  // Taken before the first place the events module is handed to anyone else.
  const taken = server.indexOf('events.takeBundleDue()');
  for (const holder of ['createSocketRouter({', 'createShortcutRoutes({', 'createEventSocketRouter({', 'flushBoardTold(', 'const eventsFor = {']) {
    const at = server.indexOf(holder);
    assert.ok(at > taken, `${holder} comes after the maker is taken`);
  }
  for (const p of await serverFiles()) {
    const src = code(await read(p));
    if (p.endsWith(join('lib', 'events.mjs')) || p.endsWith('server.mjs')) continue;
    assert.ok(!/takeBundleDue|\bbundleDue\b/.test(src), `${short(p)} does not reach the bundle maker`);
    // No other module stores an event of its own.
    if (!p.endsWith(join('lib', 'chat-store.mjs'))) assert.ok(!/kind:\s*'event'[^\n]*\bappend\(|append\(\{[^}]*kind:\s*'event'/.test(src), `${short(p)} stores no event`);
  }
  // And each holder is handed only the call it uses (Ultron's 12-16 L3).
  assert.match(server, /const eventsFor = \{\s*channel: \{ deliverable: \(m, at\) => events\.deliverable\(m, at\) \},\s*shortcuts: \{ presence: report => events\.presence\(report\) \},\s*eventSocket: \{ post: body => events\.post\(body\) \}\s*\};/);
  assert.match(server, /createSocketRouter\(\{ store: chatStore, events: eventsFor\.channel, approvals, bundles,/);
  assert.match(server, /createShortcutRoutes\(\{ keys: shortcutKeys, devices: chatDevices, store: chatStore, events: eventsFor\.shortcuts,/);
  assert.match(server, /createEventSocketRouter\(\{ events: eventsFor\.eventSocket, sources: eventsSettings\.sources \}\)/);
  assert.ok(!/[({,]\s*events\s*[,}]/.test(server.replace(/let events = null;/, '')), 'the whole events object is passed to nobody by shorthand');
  const events = code(await read(join(SERVER, 'lib', 'events.mjs')));
  assert.equal(events.match(/store\.append\(/g).length, 1, 'one place stores an event');
  const handed = events.slice(events.lastIndexOf('\n  return {'));
  assert.ok(/takeBundleDue/.test(handed) && !/\bbundleDue\b/.test(handed), 'the object handed out carries the taker, never the maker');
});

test('the claim has no TCP route: the dashboard port answers 404, and routes.mjs names no bundle route', async () => {
  const routes = code(await read(join(SERVER, 'routes.mjs')));
  assert.ok(!/\/api\/bundle/.test(routes) && !/bundles?\./.test(routes));
  const handler = createHandler({ cache: null, todos: null, config: {}, log: () => {} });
  for (const path of ['/api/bundles/claim', '/api/bundles/redo', '/api/bundles/hold', '/v1/bundle']) {
    const res = { status: null, writeHead(s) { if (this.status !== null) throw new Error('answered twice'); this.status = s; return this; }, setHeader() {}, getHeader() {}, end() {}, headersSent: false };
    await handler({ method: 'POST', url: path, headers: { host: '127.0.0.1:1', 'content-type': 'application/json' }, socket: { remoteAddress: '127.0.0.1' }, on() {}, once() {}, resume() {}, destroy() {} }, res);
    assert.equal(res.status, 404, path);
  }
  // The one route is the holder's, on the channel's socket.
  const socket = code(await read(join(SERVER, 'lib', 'chat-socket.mjs')));
  assert.equal(socket.match(/'\/v1\/bundle'/g).length, 1);
  const rest = socket.slice(socket.indexOf('async function rest('));
  assert.ok(rest.indexOf('requireHolder(req);') < rest.indexOf("path === '/v1/bundle'"), 'behind requireHolder');
  // `sent` is the session's own record of the offer lines its streams wrote (Ultron's
  // 12-16 L1), never a seq and never a field of the body.
  assert.match(socket, /sent: client\.bundleSent\.has\(body\.event\) \}\);/);
  assert.match(socket, /send\(ev, isBundleLine\(ev\) \? \(\) => session\.bundleSent\.add\(m\.id\) : null\)/);
  for (const p of await serverFiles()) {
    if (p.endsWith(join('lib', 'chat-socket.mjs'))) continue;
    assert.ok(!/bundles?\.act\(/.test(code(await read(p))), `${short(p)} never asks the bundle module for a claim`);
  }
});

// A call that writes, removes, renames or makes a file, with its arguments to the end of
// the statement.
const WRITE_CALL = /\b(?:writeFile|writeFileSync|appendFile|appendFileSync|unlink|unlinkSync|rm|rmSync|rmdir|rmdirSync|rename|renameSync|symlink|symlinkSync|link|linkSync|copyFile|copyFileSync|truncate|truncateSync|createWriteStream|open|openSync|mkdir|mkdirSync|chmod|chmodSync|utimes)\s*\(([^;\n]*)/g;
// A kill file by name, or by a variable that holds one's path.
const KILL_NAME = /['"`][a-z-]*-off['"`]|\b\w*OffPath\b|\b\w*KILL_FILE\b|\bkillSwitchPath\b|\bkillPath\b|\bautonomyOff\b/;
const killWrites = text => [...code(text).matchAll(WRITE_CALL)].filter(m => KILL_NAME.test(m[1])).map(m => m[0]);

test('no code under server/ or web/ writes or removes a kill file; only the owner makes or removes one', async () => {
  // The scan finds what it is for.
  for (const planted of ["await writeFile(join(stateDir, 'autonomy-off'), '');", 'await unlink(eventsOffPath);', 'rmSync(join(dir, AUTONOMY_KILL_FILE));', 'fs.renameSync(tmp, idleOffPath)', "open(join(home, 'heal-off'), 'w')"]) {
    assert.equal(killWrites(planted).length, 1, planted);
  }
  assert.deepEqual(killWrites("const eventsOff = killSwitch(eventsOffPath, { name: 'events-off' });\nawait writeFile(modePath, 'x');"), []);
  const files = [...await serverFiles(), ...await webFiles()];
  assert.ok(files.length > 120, 'the scan saw the tree');
  for (const p of files) assert.deepEqual(killWrites(await read(p)), [], short(p));
  // The five that stop the bundle path are read in server.mjs, through killSwitch.
  const server = code(await read(join(SERVER, 'server.mjs')));
  for (const name of ["'events-off'", "'proactive-off'", "'idle-off'", "'heal-off'", 'AUTONOMY_KILL_FILE']) assert.ok(server.includes(`[${name}, `), `${name} is in the bundle check's stops`);
  assert.match(server, /stops: autonomyStops,/);
  // The all-stop is joined in server.mjs only, and its name lives in one place.
  for (const p of await serverFiles()) {
    const src = code(await read(p));
    if (p.endsWith('server.mjs') || p.endsWith(join('lib', 'kill-file.mjs'))) continue;
    assert.ok(!/withShared|AUTONOMY_KILL_FILE/.test(src), `${short(p)} does not read the all-stop itself`);
    // Its name as text is said in words only: the page's reason for a stopped check, and
    // the held reasons of the idle wake-up and the heal loops (Ultron's 12-16 L2).
    const says = ['proactive.mjs', 'heal.mjs'].some(f => p.endsWith(join('lib', f)));
    assert.ok(!/autonomy-off/.test(src) || says, `${short(p)} does not name the all-stop`);
  }
});

test("the breaker's file is written in one place and never removed by code", async () => {
  for (const p of await serverFiles()) {
    const src = code(await read(p));
    if (p.endsWith(join('lib', 'bundle-due.mjs'))) continue;
    assert.ok(!/trippedPath|TRIPPED_FILE/.test(src) || p.endsWith('server.mjs'), `${short(p)} does not touch the breaker's file`);
    // Its name is said in one more place, the heads-up's words, and held nowhere else.
    assert.ok(!/bundle-tripped/.test(src) || p.endsWith(join('lib', 'proactive-text.mjs')), `${short(p)} does not name the breaker's file`);
  }
  const due = code(await read(join(SERVER, 'lib', 'bundle-due.mjs')));
  assert.equal(due.match(/writeFile\(trippedPath,/g).length, 1);
  assert.match(due, /writeFile\(trippedPath, [^\n]*\{ mode: 0o600, flag: 'wx' \}\);/, '0600, and never over a file already there');
  assert.ok(![...due.matchAll(/\b(?:unlink|rm|rename)\w*\(([^;\n]*)/g)].some(m => /tripped/i.test(m[1])), 'nothing removes it');
  const server = code(await read(join(SERVER, 'server.mjs')));
  assert.equal(server.match(/trippedPath/g).length, 1, 'server.mjs only names its path');
  assert.match(server, /trippedPath: join\(stateDir, TRIPPED_FILE\)/);
});

test('the page and the mod never send the marker', async () => {
  const mod = await filesUnder(join(REPO, 'mod'), /\.(ts|tsx|js|mjs)$/);
  for (const p of [...await webFiles(), ...mod]) assert.ok(!/\bbundle\s*:\s*true|\.bundle\s*=[^=]|\[['"]bundle['"]\]\s*=[^=]/.test(code(await read(p))), `${short(p)} sets no bundle field`);
});

test("each of Run B's test files carries the guard against the live port, and names no live address", async () => {
  const dir = join(SERVER, 'test');
  const mine = (await readdir(dir)).filter(f => /^bundle-.*\.test\.mjs$/.test(f));
  assert.deepEqual(mine.sort(), ['bundle-board-dup.test.mjs', 'bundle-board.test.mjs', 'bundle-due.test.mjs', 'bundle-events.test.mjs', 'bundle-ledger.test.mjs', 'bundle-proactive.test.mjs', 'bundle-socket.test.mjs', 'bundle-source.test.mjs']);
  for (const f of mine) {
    const src = await read(join(dir, f));
    assert.match(src, /import \{ guardLivePort \} from '\.\/helpers\/no-live-port\.mjs';/, f);
    assert.match(src, /\nguardLivePort\(test, assert\);\n$/, `${f} ends with the guard`);
    assert.ok(!/(127\.0\.0\.1|localhost):8322/.test(code(src)), `${f} names no live address`);
    assert.ok(!/\.local\/state\/jarvis-os|homedir\(\)/.test(code(src)), `${f} stays out of the state folder`);
  }
});

guardLivePort(test, assert);
