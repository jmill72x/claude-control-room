// "Check this iPhone" (src/lib/orbit/device-check.js, src/orbit/checkPage.js; NEXT §186): what it
// may send, what counts as a pass, what its words say, and what leaves the page. The run itself
// is orbit-check-run.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as d from '../src/lib/orbit/device-check.js';
import { begin, end, quiet, KEPT_CACHES, KEPT_FILES } from '../src/orbit/checkPage.js';
import { sendFailure } from '../src/lib/orbit/chat.js';
import { checkHash, checkRef, parseRoute } from '../src/lib/orbit/page.js';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const read = p => readFile(join(SRC, p), 'utf8');
const ORIGIN = 'https://jos.example.test';
const all = (r, more = {}) => ({ ...Object.fromEntries(d.CHECKS.map(id => [id, r])), ...more });

// ---- it is harmless ----

// Every request that writes, wherever it stands in the page: its method and an address it uses.
// A new one is refused like these, and belongs in this list.
const WRITES = [
  ['PUT', '/api/todos'], ['POST', '/api/todos'], ['POST', '/api/todos/archive'], ['POST', '/api/loops/x/approve'], ['POST', '/api/loops/x/decline'], ['POST', '/api/recover'], ['POST', '/api/recover/challenge'],
  ['POST', '/api/answers'], ['POST', '/api/put-off'], ['POST', '/api/agents/x/stop'], ['POST', '/api/agents/x/stop/challenge'], ['POST', '/api/chat/messages'], ['POST', '/api/chat/permission/x'],
  ['POST', '/api/chat/attachments?name=x'], ['DELETE', '/api/devices/x'], ['DELETE', '/api/shortcut/keys/x'], ['POST', '/api/acks'], ['DELETE', '/api/acks/x'], ['POST', '/api/story'],
  ['POST', '/api/push/subscription'], ['DELETE', '/api/push/subscription'], ['POST', '/api/backup-alerts/test'], ['POST', '/api/backup-alerts/count'], ['POST', '/api/backup-alerts/make'],
  ['POST', '/api/machine-ask/x/confirm'], ['POST', '/api/reminders'], ['POST', '/api/tell-when'], ['POST', '/api/tried'], ['POST', '/api/front'], ['POST', '/api/pair/start'], ['POST', '/api/pair/approve'], ['POST', '/api/findings'], ['POST', '/api/refs'], ['PATCH', '/api/todos']
];

test('a check may send two things: its own test notification and its own report', () => {
  assert.deepEqual(d.MAY_SEND, [['POST', '/api/device-check/push'], ['POST', '/api/device-check/report']]);
  assert.ok(Object.isFrozen(d.MAY_SEND));
  for (const [how, path] of d.MAY_SEND) assert.equal(d.mayAsk(how, path, ORIGIN), true);
  for (const [how, path] of WRITES) for (const m of [how, how.toLowerCase()]) assert.equal(d.mayAsk(m, path, ORIGIN), false, `${m} ${path}`);
  for (const [how, path] of [['POST', '/api/device-check/push/'], ['POST', '/api/device-check/push?to=all'], ['PUT', '/api/device-check/push'], ['POST', '/api/device-check/redirect'], ['POST', 'https://ntfy.example/x'], ['GET', 'https://evil.example/?q=words'], ['POST', '//evil.example/api/device-check/push'], ['', '/api/todos'], ['POST', 'http://[']]) assert.equal(d.mayAsk(how, path, ORIGIN), false, `${how} ${path}`);
  for (const how of [undefined, null, 'GET', 'get', 'HEAD']) assert.equal(d.mayAsk(how, '/api/dashboard', ORIGIN), true);
});

test('while it runs the page itself can send nothing else, and afterwards it can again', async () => {
  const asked = [];
  const real = async (url, init) => { asked.push(`${init?.method ?? 'GET'} ${url}`); return { status: 200 }; };
  const was = globalThis.window;
  globalThis.window = { fetch: real, location: { origin: ORIGIN, hash: '#chat', replace() {} } };
  try {
    begin();
    begin(); // a second start puts no guard on the guard
    for (const [method, path] of WRITES) await assert.rejects(window.fetch(path, { method }), TypeError, `${method} ${path}`);
    await assert.rejects(window.fetch({ url: `${ORIGIN}/api/todos`, method: 'PUT' }), TypeError, 'a Request');
    assert.deepEqual(asked, [], 'not one of them left');
    assert.deepEqual(quiet(), d.bad(WRITES.length + 1), 'and each is counted');
    await window.fetch('/api/dashboard');
    await window.fetch('/api/device-check/report', { method: 'POST' });
    assert.deepEqual(asked, ['GET /api/dashboard', 'POST /api/device-check/report']);
    end();
    assert.equal(window.fetch, real);
    await window.fetch('/api/todos', { method: 'PUT' });
    assert.equal(asked.length, 3);
  } finally { end(); globalThis.window = was; }
});

test('and nothing on the page sends in a way the guard would not see', async () => {
  const files = (await readdir(SRC, { recursive: true })).filter(f => /\.jsx?$/.test(f));
  assert.ok(files.length > 100);
  const found = [];
  for (const f of files) {
    const src = (await read(f)).replace(/^\s*\/\/.*$/gm, '');
    for (const m of src.matchAll(/XMLHttpRequest|sendBeacon|WebSocket|new EventSource|new (?:Shared)?Worker|\.submit\(|requestSubmit/g)) found.push(`${f}: ${m[0]}`);
    // One kept from before the guard would go round it.
    for (const m of src.matchAll(/^(?:export )?(?:const|let|var)\s[^\n]*=\s*(?:window\.|globalThis\.)?fetch(?:\.bind[^\n]*)?;?$/gm)) found.push(`${f}: ${m[0]}`);
  }
  assert.deepEqual(found, ['orbit/useChat.js: new EventSource'], 'the chat reads its live line that way, and sends nothing on it');
});

test('it taps nothing, writes nothing down of what it saw, and its own box is not the draft', async () => {
  const src = (await read('orbit/checkPage.js')).replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(src, /\.click\(|dispatchEvent|\.value\s*=|localStorage|sessionStorage|setText|\.submit/);
  // What it reads of a page's words goes through isRaw or a fixed comparison, never into a result.
  assert.doesNotMatch(src, /(?:bad|not|skip|none)\([^)]*(?:textContent|innerText|title|ariaLabel)/);
  const chat = await read('orbit/Chat.jsx');
  const box = /\{checking && <textarea[^\n]*o-check-box[^\n]*\/>\}/.exec(chat)?.[0];
  assert.ok(box, 'the box while he types for the check');
  assert.doesNotMatch(box, /areaRef|onChange|setText|value=/);
  assert.match(chat, /disabled=\{!canSend \|\| checking \|\| okAsked\} onClick=\{send\}/);
});

// ---- a pass is a pass ----

test('only a measurement that was right is fine; one left over is never', () => {
  assert.equal(d.CHECKS.length, d.SCREENS.length * d.EACH.length + d.ALONE.length);
  assert.equal(new Set(d.CHECKS).size, d.CHECKS.length);
  const t = d.totals(all(d.ok(), { push: d.skip('off') }));
  assert.deepEqual([t.fine, t.asked, t.finished], [d.CHECKS.length - 1, d.CHECKS.length - 1, true]);
  assert.deepEqual(d.headline(all(d.ok())), { tone: 'ok', title: `${d.CHECKS.length} of ${d.CHECKS.length} fine`, line: 'Measured on this device just now.' });
  assert.equal(d.headline(all(d.ok(), { say: d.bad() })).tone, 'bad');
  for (const w of Object.keys(d.NOT)) {
    const h = d.headline(all(d.ok(), { 'board.width': d.not(w) }));
    assert.equal(h.title, 'Not finished', w);
    assert.doesNotMatch(`${h.title} ${h.line}`, /fine/);
  }
  // Nothing measured, or something that is no result, is not finished.
  const none = d.completed({ 'board.width': { s: 'great' }, 'feed.width': { s: 'not', w: 'x' }, say: null }, 'closed');
  assert.ok(Object.values(none).every(r => r.s === 'not' && r.w === 'closed'));
});

test('every check has a name and words, with no gap in them', () => {
  for (const id of d.CHECKS) {
    assert.match(d.nameOf(id), /^[A-Z]/);
    for (const r of [d.bad(1), d.bad(7, 'tabs')]) assert.doesNotMatch(d.badLine(id, r), /undefined|null|NaN|\[object/, id);
  }
  assert.equal(d.badLine('chat.covered', d.bad(1, 'box')), "Chat: 1 button can't be tapped, with the message box over it");
  assert.equal(d.badLine('board.width', d.bad(37)), 'Board: something is 37 px wider than the screen');
  for (const [sel, key] of d.PLACES) { assert.match(sel, /^\.o-/); assert.ok(Object.hasOwn(d.WHERE, key), key); }
});

test('the places it names are on the page', async () => {
  const files = (await readdir(SRC, { recursive: true })).filter(f => /\.jsx$/.test(f));
  const page = (await Promise.all(files.map(read))).join('\n');
  for (const [sel] of d.PLACES) assert.match(page, new RegExp(`\\b${sel.slice(1)}(?![\\w-])`), sel);
  for (const c of ['o-chat-composer-row', 'o-chat-list', 'o-chat-bottom', 'o-chat-banner-sub', 'o-lanes', 'o-crash', 'o-chat-sheet']) assert.ok(page.includes(c), c);
  assert.match(page, /id="o-wait"/);
});

test("the browser's own words are known as such, and the page's are not", () => {
  for (const t of ['Load failed', 'Not sent: Load failed', 'Failed to fetch', 'NetworkError when attempting to fetch resource.', 'The network connection was lost.', "undefined is not an object (evaluating 'a.b')", 'The string did not match the expected pattern.', "Unexpected token '<'", 'JSON Parse error: Unrecognized token', 'Updated Invalid Date', 'NaN px', '[object Object]', 'x: undefined']) assert.equal(d.isRaw(t), true, t);
  for (const t of ["Not sent: can't reach Jarvis", 'Updated 5 s ago', 'Could not load the feeds', 'An undefinedness', '', null, 'Jarvis is offline']) assert.equal(d.isRaw(t), false, String(t));
  // The 12-22 fault, and its fix, with Safari's error for a request that got nothing.
  assert.equal(d.isRaw(sendFailure(new TypeError('Load failed'), true)), false);
});

test('what sticks out, and where a finger must get through', () => {
  assert.equal(d.overBy({ left: 0, right: 390 }, 390), 0);
  assert.equal(d.overBy({ left: 0, right: 390.9 }, 390), 0, 'rounding');
  assert.equal(d.overBy({ left: 0, right: 402.2 }, 390), 13);
  assert.equal(d.overBy({ left: -8, right: 100 }, 390), 8);
  assert.deepEqual(d.points({ left: 10, top: 100, width: 40, height: 44 }, 800), [[30, 122], [30, 111], [30, 133]]);
  assert.equal(d.points({ left: 0, top: 0, width: 40, height: 500 }, 800).length, 1);
});

test('typing: the box over the keyboard, no zoom, and the page back in place', () => {
  const before = { height: 800, offsetTop: 0, scale: 1 };
  const keys = { height: 470, offsetTop: 330, scale: 1 };
  const box = { top: 740, bottom: 784 };
  assert.deepEqual(d.typing({ box, seen: keys, before }), { type: d.ok(), keyboard: d.ok(), zoom: d.ok() });
  assert.deepEqual(d.typing({ box, seen: { ...keys, offsetTop: 0 }, before }).keyboard, d.bad(314));
  assert.deepEqual(d.typing({ box, seen: { ...keys, offsetTop: 790 }, before }).keyboard.s, 'bad', 'scrolled away over the top');
  assert.deepEqual(d.typing({ box, seen: { ...keys, scale: 1.2 }, before }).zoom, d.bad(120));
  // A keyboard of its own, or none: not asked, never a pass.
  assert.deepEqual(d.typing({ box, seen: before, before }).keyboard, d.skip('keys'));
  assert.deepEqual(d.settled({ seen: before, before, keyboard: d.ok() }), d.ok());
  assert.deepEqual(d.settled({ seen: { ...before, offsetTop: 46 }, before, keyboard: d.ok() }), d.bad(46));
  assert.deepEqual(d.settled({ seen: { ...before, height: 500 }, before, keyboard: d.ok() }), d.bad(300));
  for (const k of [d.skip('keys'), d.not('unseen')]) assert.deepEqual(d.settled({ seen: before, before, keyboard: k }), k);
});

test('a request that failed: refused by the Mac mini is wrong, no answer is not finished', () => {
  assert.deepEqual([200, 204, 304, 404].map(s => d.readEnd(s)), ['ok', 'ok', 'ok', 'ok']);
  assert.deepEqual([400, 401, 403, 409, 500].map(s => d.readEnd(s)), Array(5).fill('bad'));
  assert.deepEqual([502, 503, 504].map(s => d.readEnd(s)), ['net', 'net', 'net']);
  assert.equal(d.readEnd(503, '/api/push/key'), 'ok', 'that one says notifications are not set up');
});

// ---- what leaves the page ----

test('the report holds ids, whole numbers and keys of the lists, whatever a result held', () => {
  const words = 'Water the ferns';
  const dirty = all({ s: 'ok', text: words }, { 'board.width': { s: 'bad', n: 12.4, w: words, text: words }, push: { s: 'not', w: words }, say: { s: 'skip', w: words, title: words } });
  const r = d.report({ run: 'ab'.repeat(8), kind: 'iphone', app: true, width: 390.4, height: NaN, results: d.completed(dirty, 'slow') });
  assert.doesNotMatch(JSON.stringify(r), /ferns/);
  assert.deepEqual(Object.keys(r), ['v', 'run', 'device', 'app', 'width', 'height', 'checks']);
  assert.deepEqual([r.width, r.height], [390, 0]);
  const at = id => r.checks[d.CHECKS.indexOf(id)];
  assert.deepEqual([at('board.width'), at('push'), at('say'), at('chat.opens')], [['board.width', 'bad', 12, null], ['push', 'not', 0, 'slow'], ['say', 'not', 0, 'slow'], ['chat.opens', 'ok']]);
  assert.deepEqual(d.bad(1e9, 'constructor'), { s: 'bad', n: d.N_MAX, w: null });
});

test('what is kept on the device is the same, and a broken copy is nothing', () => {
  const run = { run: 'ab'.repeat(8), stage: 'sent', at: 5, ref: 'cd'.repeat(8), until: 9, results: { push: d.ok(), 'board.width': { s: 'bad', n: 3, w: 'lanes', note: 'x' }, more: d.ok() } };
  assert.deepEqual(d.parseRun(JSON.stringify(run)), { ...run, results: { 'board.width': d.bad(3, 'lanes'), push: d.ok() } });
  for (const raw of [null, '', '{', '7', '[]', JSON.stringify({ ...run, run: 'x' }), JSON.stringify({ ...run, stage: 'done' }), JSON.stringify({ ...run, ref: null }), JSON.stringify({ ...run, at: 'now' })]) assert.equal(d.parseRun(raw), null, String(raw));
  const last = d.parseLast(JSON.stringify({ at: 5, results: { push: d.ok() }, told: 'yes' }));
  assert.equal(last.told, false);
  assert.equal(d.totals(last.results).fine, 1);
  assert.equal(d.parseLast('{'), null);
  const when = () => 'Dec 23 4:00 PM';
  assert.equal(d.lastLine(null, when), null);
  assert.equal(d.lastLine({ at: 5, results: all(d.ok()), told: true }, when), `Last check, Dec 23 4:00 PM: ${d.CHECKS.length} of ${d.CHECKS.length} fine.`);
  assert.equal(d.lastLine({ at: 5, results: all(d.not('hidden'), { say: d.bad() }), told: false }, when), 'Last check, Dec 23 4:00 PM: Not finished, 1 not right. Jarvis did not get that result.');
});

test('a whole screen is one name in what is not finished, and the reason comes first', () => {
  const r = all(d.ok(), { ...Object.fromEntries(d.EACH.map(c => [`feed.${c}`, d.not('slow')])), 'files.width': d.not('slow'), push: d.not('skipped') });
  assert.deepEqual(d.reasonLines(r, 'not'), [{ why: 'It took too long', names: ['Feed', 'Files: fits the screen'] }, { why: 'It was passed over', names: ['The test notification'] }]);
});

test('the device by its own word: an iPad says it is a Mac, and a Mac has no touch screen', () => {
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15';
  assert.deepEqual([d.deviceKind({ userAgent: mac, maxTouchPoints: 5 }), d.deviceKind({ userAgent: mac, maxTouchPoints: 0 }), d.deviceKind({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1)', maxTouchPoints: 5 }), d.deviceKind({ userAgent: 'x' })], ['ipad', 'mac', 'iphone', 'other']);
});

// ---- the notification's address ----

test("a test notification's address opens the Chat, and only its own shape is one", () => {
  const ref = 'ab'.repeat(8);
  assert.equal(checkHash(ref), `#check/${ref}`);
  assert.equal(checkRef(`#check/${ref}`), ref);
  assert.deepEqual(parseRoute(`#check/${ref}`), { tab: 'chat', item: null });
  for (const h of [null, '', '#check', '#check/', `#check/${ref}0`, `#check/${ref.toUpperCase()}`, `#reminder/${ref}`, `#x#check/${ref}`]) assert.equal(checkRef(h), null, String(h));
  assert.equal(checkHash('x'), null);
});

test("the kept screen it looks for is the worker's own", async () => {
  const sw = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
  assert.ok(sw.includes(`const SCREEN_CACHES = '${KEPT_CACHES}';`));
  assert.deepEqual([.../const SCREEN_FILES = \{([^}]*)\}/.exec(sw)[1].matchAll(/'(\/[^']+)':/g)].map(m => m[1]), [...KEPT_FILES]);
});

test('the check stands beside the page, not in it, and counts script errors from the start', async () => {
  const main = await read('orbit/main.jsx');
  assert.match(main, /<\/ErrorBoundary>\s*<DeviceCheck \/>/);
  assert.ok(main.includes('\nwatchErrors(tell);') && main.indexOf('watchErrors(tell);') < main.indexOf('createRoot(document'), 'before anything is drawn');
  assert.match(await read('orbit/device-check.css'), /\.o-check\.o-check-through, \.o-check\.o-check-through \* \{ pointer-events: none !important; \}/);
});

test('a keyboard an iPhone page could not see was not measured, and the run is never fine for it', () => {
  const before = { height: 800, offsetTop: 0, scale: 1 }, box = { top: 740, bottom: 784 };
  for (const height of [800, 790, 761]) {
    const got = d.typing({ box, seen: { ...before, height }, before, must: true });
    const back = d.settled({ seen: before, before, keyboard: got.keyboard });
    assert.deepEqual([got.type, got.keyboard, back], [d.ok(), d.not('unseen'), d.not('unseen')], String(height));
    const r = all(d.ok(), { ...got, back });
    assert.equal(d.headline(r).title, 'Not finished');
    assert.deepEqual(d.reasonLines(r, 'not'), [{ why: 'The page could not measure the keyboard', names: ['The message box over the keyboard', 'The page after the keyboard closes'] }]);
  }
  assert.deepEqual(d.typing({ box, seen: { ...before, height: 470, offsetTop: 330 }, before, must: true }).keyboard, d.ok());
});

test('only an iPhone must show one, and a tab takes and lets go of the run', async () => {
  const js = await read('orbit/deviceCheck.js');
  assert.match(js, /typed: \(over, ms\) => page\.typed\(over, ms, kind === 'iphone'\)/);
  assert.match(await read('orbit/checkPage.js'), /typing\(\{ box: row, seen: seen\(\), before, must \}\)/);
  // Nothing goes on with a kept run but by this, and only after the claim.
  assert.equal(js.match(/run\.resume\(/g).length, 1);
  assert.match(js, /if \(!await claim\.take\(GONE_MS\)\) \{[^\n]*return; \}\n\s*run\.resume\(ref\);/);
  assert.match(js, /if \(!await claim\.take\(\)\) \{ run\.refuse\(BLOCKED\.elsewhere\); return; \}\n\s*run\.start\(\);/);
  assert.equal(js.match(/run\.start\(/g).length, 1);
  assert.doesNotMatch(await read('orbit/DeviceCheck.jsx'), /run\.start/);
  // The address in the bar goes only when it is a check's.
  assert.equal(js.match(/location\.replace/g).length, 1);
  assert.match(js, /if \(ref !== null && checkRef\(window\.location\.hash\) === ref\) window\.location\.replace\('#chat'\);/);
  assert.match(js, /holdReload\(HOLD, run\.get\(\)\.phase !== 'idle' \|\| run\.get\(\)\.reporting\)/);
});

test('the cover: new buttons wait a moment, Done never does, and one that breaks takes the check with it', async () => {
  const jsx = await read('orbit/DeviceCheck.jsx');
  assert.match(jsx, /ref=\{box\} onClickCapture=\{held\}/);
  assert.match(jsx, /useLayoutEffect\(\(\) => \{ stepAt\.current = performance\.now\(\); \}, \[up, step\]\);/);
  assert.match(jsx, /const held = e => \{ if \(performance\.now\(\) - stepAt\.current < SHIELD_MS\) \{ e\.preventDefault\(\); e\.stopPropagation\(\); \} \};/);
  assert.match(jsx, /const SHIELD_MS = 700;/);
  assert.match(jsx, /<Button main onClick=\{onDone\}>Done<\/Button>/);
  assert.match(jsx, /componentDidCatch\(error\) \{[^}]*run\.stop\(\);\n\s*run\.close\(\);/);
});
