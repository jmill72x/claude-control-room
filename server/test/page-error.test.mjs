// A collector's error as the page gets it (lib/page-error.mjs; board d057ed73, Ultron's
// 12-05 L3): no path, one line, cut short; the whole text is the service log's. Every
// path and name here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { withoutPaths, pageErrorText, logErrorText, createHeldErrors, PATH_WORDS, PAGE_ERROR_MAX, HELD_SAME_MS, HELD_PER_HOUR, HELD_LINE_MAX } from '../lib/page-error.mjs';
import { createCache } from '../cache.mjs';
import { createRegistry } from '../collectors/registry.mjs';
import { collectSessions } from '../collectors/sessions.mjs';

const HOME = '/Users/someone';
const P = PATH_WORDS;

test('anything that reads as a path goes, and the words around it stay', () => {
  const cases = [
    // Node's file errors quote the path, spaces and all.
    [`ENOENT: no such file or directory, open '${HOME}/Library/Application Support/Claude/x.json'`, `ENOENT: no such file or directory, open ${P}`],
    [`EACCES: permission denied, scandir "${HOME}/.claude/projects"`, `EACCES: permission denied, scandir ${P}`],
    // A failed program names itself and its arguments.
    [`Command failed: /usr/bin/python3 -I ${HOME}/Projects/lead/bin/job-status --json`, `Command failed: ${P} -I ${P} --json`],
    // What the sessions collector used to throw.
    [`no transcript root is readable: ${HOME}/.claude/projects, ${HOME}/Library/x`, `no transcript root is readable: ${P}, ${P}`],
    [`spawn ${HOME}/.local/bin/tool ENOENT`, `spawn ${P} ENOENT`],
    // The home folder written short, and paths from here.
    ['could not read ~/.claude.json', `could not read ${P}`],
    ['could not read ~/x and ./data/usage.json or ../server/config.json', `could not read ${P} and ${P} or ${P}`],
    [`${HOME}/a.jsonl is not a regular file`, `${P} is not a regular file`],
    [`(${HOME}/a) [${HOME}/b] <${HOME}/c>; ${HOME}/d, ${HOME}/e/`, `(${P}) [${P}] <${P}>; ${P}, ${P}`],
    [`imported from file://${HOME}/Projects/x/server.mjs`, `imported from ${P}`],
    ['FILE:///private/tmp/x', P],
    ['a quoted \'./rel path/x\' and `../y z`', `a quoted ${P} and ${P}`]
  ];
  for (const [text, want] of cases) assert.equal(withoutPaths(text), want, text);
  for (const [text] of cases) assert.ok(!withoutPaths(text).includes('someone'), text);
});

test('what is no path stays as written: a URL, a date, a fraction, a slash command, a lone slash', () => {
  for (const text of [
    'GET https://api.example.com/v1/usage answered 503',
    'http://127.0.0.1:8322/api/todos refused the write',
    'claude -p "/usage" timed out after 60 s',
    'claude /usage printed nothing',
    "the CLI's '/usage' gave no table",
    'read 3/4 of the records on 12/05/2026, and/or none',
    'expected a / b',
    'exit code 1 (signal null)',
    'node:internal/modules/cjs/loader threw',
    'the cache is 31 min old (limit 30)',
    'a.b/c and x-y/z',
    ''
  ]) assert.equal(withoutPaths(text), text, text);
  for (const v of [undefined, null, 7, {}, ['/Users/someone/x']]) assert.equal(withoutPaths(v), '', String(v));
});

test('the page\'s text: the message with no path, on one line, cut at the cap', () => {
  assert.equal(pageErrorText(new Error(`open '${HOME}/x' failed`)), `open ${P} failed`);
  assert.equal(pageErrorText('parse blew up'), 'parse blew up');
  assert.equal(pageErrorText({ message: `x ${HOME}/y` }), `x ${P}`);
  assert.equal(pageErrorText(null), '');
  assert.equal(pageErrorText(undefined), '');
  // A line break or a hidden character can't forge a second line on the page.
  const broken = pageErrorText(new Error(`first\nsecond${String.fromCodePoint(0x202e)}third`));
  assert.ok(!broken.includes('\n') && !broken.includes(String.fromCodePoint(0x202e)), broken);
  assert.match(broken, /^first.U\+000A.second.U\+202E.third$/);
  const long = pageErrorText(new Error('x'.repeat(5000)));
  assert.ok(long.startsWith('x'.repeat(PAGE_ERROR_MAX)) && !long.startsWith('x'.repeat(PAGE_ERROR_MAX + 1)), 'cut at the cap');
  assert.match(long, / 4700 more cut$/);
  // A path that begins inside the cap and ends past it is gone before the cut, never half shown.
  const edge = pageErrorText(new Error(`${'y'.repeat(PAGE_ERROR_MAX - 10)} ${HOME}/${'z'.repeat(400)}`));
  assert.ok(!edge.includes('Users') && !edge.includes('someone'), edge);
});

test('the log\'s text is the whole message, with the thrower\'s detail when it gave one', () => {
  assert.equal(logErrorText(new Error(`open '${HOME}/x'`)), `open '${HOME}/x'`);
  assert.equal(logErrorText(Object.assign(new Error('no root'), { logDetail: `${HOME}/a, ${HOME}/b` })), `no root: ${HOME}/a, ${HOME}/b`);
  for (const logDetail of ['', null, 7, ['x']]) assert.equal(logErrorText(Object.assign(new Error('no root'), { logDetail })), 'no root');
  assert.equal(logErrorText('plain'), 'plain');
});

test('held errors: a line only when the page did not get the whole text; the same text once an hour; a few lines an hour', () => {
  const note = createHeldErrors();
  const T = Date.parse('2026-12-06T09:00:00Z');
  // The page got all of it: nothing to add.
  assert.equal(note('usage', new Error('claude -p "/usage" timed out'), T), null);
  // A path was taken out: the whole text, once.
  const err = new Error(`open '${HOME}/x' failed`);
  assert.equal(note('sessions', err, T), `collector: sessions failed, and the page got its error without the paths; the whole of it: open '${HOME}/x' failed`);
  assert.equal(note('sessions', err, T + 60e3), null, 'the same text a minute later');
  assert.equal(note('sessions', err, T + HELD_SAME_MS - 1), null);
  assert.match(note('sessions', err, T + HELD_SAME_MS), /^collector: sessions failed/, 'again after the hour');
  // Another collector has its own memory; another text is said at once.
  assert.match(note('crons', err, T + 1), /^collector: crons failed/);
  assert.match(note('sessions', new Error(`open '${HOME}/y' failed`), T + HELD_SAME_MS + 1), /y' failed$/);
  // The thrower's detail counts as held back, and is in the line.
  const fixed = Object.assign(new Error('no transcript root is readable (2 tried; the service log names them)'), { logDetail: `${HOME}/a, ${HOME}/b` });
  assert.equal(note('other', fixed, T), `collector: other failed, and the page got its error without the paths; the whole of it: no transcript root is readable (2 tried; the service log names them): ${HOME}/a, ${HOME}/b`);
  // A text that differs every run: HELD_PER_HOUR lines in an hour, the rest counted into the next.
  const many = createHeldErrors();
  const lines = [];
  for (let i = 0; i < 20; i++) lines.push(many('health', new Error(`pid ${i} could not open ${HOME}/x`), T + i * 60e3));
  assert.equal(lines.filter(l => l !== null).length, HELD_PER_HOUR);
  assert.deepEqual(lines.slice(HELD_PER_HOUR), Array(20 - HELD_PER_HOUR).fill(null));
  const next = many('health', new Error(`pid 99 could not open ${HOME}/x`), T + 61 * 60e3);
  assert.match(next, new RegExp(`pid 99 could not open ${HOME}/x \\(${20 - HELD_PER_HOUR} more not shown in the last hour\\)$`));
  // Said once: the line after it counts afresh.
  assert.match(many('health', new Error(`pid 100 could not open ${HOME}/x`), T + 62 * 60e3), /pid 100 could not open \S+$/);
  // One line, whatever the text holds, and bounded.
  const forged = createHeldErrors()('x\ny', new Error(`a\nb ${HOME}/${'q'.repeat(5000)}`), T);
  assert.ok(!forged.includes('\n'));
  assert.ok([...forged].length < HELD_LINE_MAX + 200, String(forged.length));
  assert.equal(HELD_SAME_MS, 60 * 60 * 1000);
});

test('the cache keeps a failure\'s text with no path in it, for a stale panel and an unavailable one', () => {
  const c = createCache();
  const now = Date.now();
  c.set('crons', [{ name: 'a' }], now);
  c.fail('crons', new Error(`Command failed: /usr/bin/python3 -I ${HOME}/Projects/lead/bin/job-status --json`), now);
  c.fail('sessions', new Error(`EACCES: permission denied, scandir '${HOME}/.claude/projects'`), now);
  c.fail('plan', `spawn ${HOME}/.local/bin/tool ENOENT`, now);
  assert.deepEqual(c.get('crons', now), { data: [{ name: 'a' }], fetchedAt: now, status: 'stale', error: `Command failed: ${P} -I ${P} --json` });
  assert.equal(c.get('sessions', now).error, `EACCES: permission denied, scandir ${P}`);
  assert.equal(c.get('plan', now).error, `spawn ${P} ENOENT`);
  assert.ok(!JSON.stringify(c.snapshot(now)).includes('someone'));
});

test('the registry says the whole text in the log when the page did not get it, and nothing when it did', async () => {
  const cache = createCache();
  const logged = [];
  const clock = { t: Date.parse('2026-12-06T09:00:00Z') };
  const r = createRegistry(cache, { setInterval: () => 0, clearInterval: () => {} }, { log: l => logged.push(l), clock: () => clock.t });
  let n = 0;
  r.register('sessions', async () => { n++; throw new Error(`open '${HOME}/x' failed`); }, 60e3);
  r.register('usage', async () => { throw new Error('cli missing'); }, 60e3);
  await r.runOnce('sessions');
  await r.runOnce('usage');
  assert.equal(cache.get('sessions').error, `open ${P} failed`);
  assert.equal(cache.get('usage').error, 'cli missing');
  assert.deepEqual(logged, [`collector: sessions failed, and the page got its error without the paths; the whole of it: open '${HOME}/x' failed`]);
  clock.t += 60e3;
  await r.runOnce('sessions');
  assert.equal(logged.length, 1, 'the same failure a minute later is not said again');
  assert.equal(n, 2);
});

test('the sessions collector with no readable root: fixed words for the page, the roots for the log', async () => {
  const roots = [0, 1].map(() => ({ root: join(tmpdir(), `ccr-missing-${Math.random().toString(36).slice(2)}`), surface: 'Code' }));
  const err = await collectSessions({ roots }).then(() => null, e => e);
  assert.equal(err.message, 'no transcript root is readable (2 tried; the service log names them)');
  assert.equal(err.logDetail, roots.map(r => r.root).join(', '));
  const one = await collectSessions({ roots: roots.slice(0, 1) }).then(() => null, e => e);
  assert.equal(one.message, 'no transcript root is readable (1 tried; the service log names it)');
  // Through the registry: the panel's error names no root, the log names both.
  const cache = createCache();
  const logged = [];
  const r = createRegistry(cache, { setInterval: () => 0, clearInterval: () => {} }, { log: l => logged.push(l) });
  r.register('sessions', () => collectSessions({ roots }), 60e3);
  await r.runOnce('sessions');
  const env = cache.get('sessions');
  assert.deepEqual([env.status, env.error], ['unavailable', 'no transcript root is readable (2 tried; the service log names them)']);
  assert.equal(logged.length, 1);
  for (const { root } of roots) {
    assert.ok(logged[0].includes(root), 'the log names the root');
    assert.ok(!JSON.stringify(env).includes(root));
  }
});

test('server.mjs makes its registry and its cache the plain way, so every collector\'s failure passes both', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(src, /^const registry = createRegistry\(cache\);$/m);
  const reg = await readFile(new URL('../collectors/registry.mjs', import.meta.url), 'utf8');
  assert.match(reg, /cache\.fail\(name, err\);\s*const line = held\(name, err, clock\(\)\);\s*if \(line !== null\) log\(line\);/);
});
