// A collector's error as the page gets it (lib/page-error.mjs; board d057ed73, Ultron's
// 12-05 L3): no path, one line, cut short; the whole text is the service log's. Every
// path and name here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import * as pe from '../lib/page-error.mjs';
import { withoutPaths, pageErrorText, logErrorText, createHeldErrors, PATH_WORDS, PAGE_ERROR_MAX, HELD_SAME_MS, HELD_PER_HOUR, HELD_LINE_MAX } from '../lib/page-error.mjs';
// Added on pepper/lows-1215, read through the namespace so the file loads (and fails by
// test) on a server without them.
const homeRules = h => pe.homeRules(h);
const headOf = t => pe.headOf(t);
const CLEAN_MAX = pe.CLEAN_MAX ?? 4000;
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
  const long = pageErrorText(new Error('x'.repeat(3999) + ' ' + 'x'.repeat(1000)));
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

// ---- Ultron's 12-06 lows on §79 (board d057ed73) ----

// Low 1: a path glued to what is before it passed whole. `:` left the bare rule's
// lookbehind; the rest are caught by value (the home folder, its `-` spelling, `~name`).
// Fails on 30e3779.
test('12-06 low 1: a path glued to a colon, a flag, a slash, dots or a word goes; the home folder goes by value wherever it stands; URLs stay', () => {
  const cases = [
    [`host:${HOME}/x`, `host:${P}`],
    [`file:${HOME}/x`, `file:${P}`],
    [`could not open directory:${HOME}/x/y`, `could not open directory:${P}`],
    ['could not open directory:/private/var/x', `could not open directory:${P}`], // no home in it: the bare rule's own
    [`git -C${HOME}/Projects/x status`, `git -C${P} status`],
    [`/${HOME}/x`, `/${P}`],
    [`...${HOME}/x`, `...${P}`],
    ['~someone/x/y', P],
    ['under ~someone', `under ${P}`],
    [`/Volumes/Macintosh HD${HOME}/x`, `${P} HD${P}`],
    ['read -Users-someone-Projects/abc.jsonl', `read ${P}`],
    [`a word${HOME}/x`, `a word${P}`],
    [`-C${HOME.toUpperCase()}/X`, `-C${P}`] // the disk is not case-sensitive, so the rule isn't
  ];
  for (const [text, want] of cases) {
    assert.equal(withoutPaths(text, HOME), want, text);
    assert.ok(!withoutPaths(text, HOME).toLowerCase().includes('someone'), text);
  }
  // What names no one stays: URLs (a `/` after `/` or a digit), a port and a path, another
  // account's `~name`, and the colon cases that are no path.
  for (const text of ['GET https://api.example.com/v1/usage answered 503', 'ws://h.example/x/y', 'host:8322/a/b', 'http://127.0.0.1:8322/api/todos', '~someoneelse/x', 'node:internal/modules/cjs/loader threw', 'ratio 3:4/5'])
    assert.equal(withoutPaths(text, HOME), text, text);
  // The page's text uses this account's own home by default.
  const real = homedir();
  const page = pageErrorText(new Error(`spawn failed: -C${real}/Projects/x and ${real.replace(/[^A-Za-z0-9]/g, '-')}-Projects`));
  assert.ok(!page.includes(real) && !page.includes(real.replace(/[^A-Za-z0-9]/g, '-')), 'no home in the page\'s text');
  assert.equal(page, `spawn failed: -C${P} and ${P}`);
});

test('12-06 low 1: a home too short to name an account adds no rule; the - spelling needs two parts', () => {
  for (const h of ['', '/', '/x', 'relative/home', null, 7]) assert.deepEqual(homeRules(h), [], String(h));
  assert.equal(homeRules('/root').length, 2, 'the folder and ~root, no -root');
  assert.equal(withoutPaths('chroot-root --root /root/x -C/root/y', '/root'), `chroot-root --root ${P} -C${P}`);
  assert.equal(withoutPaths('a/b c', '/'), 'a/b c');
});

// Low 6: the whole error was cleaned, and spread into code points, before the cut, three
// times a failure (the page, the compare, the log line), about 1 MB once a minute for a
// failed command. Now only CLEAN_MAX units are; a 1 MB error costs about what an 8 KB one
// does (best of several samples), and the cut still says how many characters went.
// Fails on 30e3779 (about 80 times).
test('12-06 low 6: only the head of a huge error is cleaned and cut; the count still covers the whole', () => {
  // Words of four letters, so the head's end falls on a space (the 12-15 low 1 test below
  // has a run across it).
  const big = `Command failed: /usr/bin/python3 ${HOME}/x ${'yyy '.repeat(250_000)}`;
  const small = `Command failed: /usr/bin/python3 ${HOME}/x ${'yyy '.repeat(2000)}`;
  const page = pageErrorText(new Error(big));
  assert.ok(page.startsWith(`Command failed: ${P} ${P} yyy`), page.slice(0, 60));
  const kept = [...page.split(' ⋯ ')[0]].length;
  // The cut counts what the page did not show: the cleaned head past the cap, and the rest as thrown.
  const { head } = headOf(big);
  const cleanedHead = withoutPaths(head);
  assert.match(page, new RegExp(` ⋯ ${[...cleanedHead].length - kept + big.length - head.length} more cut$`));
  assert.equal(kept, PAGE_ERROR_MAX);
  // A surrogate pair across the head's end is never split (it goes with its run).
  const pair = String.fromCodePoint(0x1f600);
  const split = 'a'.repeat(CLEAN_MAX - 2) + ' ' + pair + 'b';
  assert.deepEqual(headOf(split), { head: 'a'.repeat(CLEAN_MAX - 2) + ' ', rest: 3 });
  assert.deepEqual(headOf('short'), { head: 'short', rest: 0 });
  // A short text over the cap: as before (300 shown, the rest counted).
  assert.match(pageErrorText(new Error('x '.repeat(2500))), / 4700 more cut$/);
  // A head that cleans to under the cap (long paths) still says the rest was cut.
  const pathy = `/a/${'b'.repeat(CLEAN_MAX / 2)} /c/${'d'.repeat(CLEAN_MAX)} ${'z'.repeat(5000)}`;
  assert.equal(pageErrorText(new Error(pathy)), `${P}  ⋯ ${pathy.length - CLEAN_MAX / 2 - 4} more cut`);
  // The log line is cut from the head too, and says the whole was longer.
  const line = createHeldErrors()('crons', new Error(big), Date.parse('2026-12-15T12:00:00Z'));
  assert.ok([...line].length < HELD_LINE_MAX + 200, String(line.length));
  assert.match(line, new RegExp(` ⋯ ${CLEAN_MAX - HELD_LINE_MAX + big.length - CLEAN_MAX} more cut$`));
  // Bounded work, for the page's text and for the log's line (a fresh memory each time, so
  // every call builds its line): best of several samples, the two sizes alternating.
  const timed = fn => { const t0 = performance.now(); fn(); return performance.now() - t0; };
  const reps = 20;
  for (const [what, run] of [['page', t => pageErrorText(new Error(t))], ['log', t => createHeldErrors()('crons', new Error(t), 0)]]) {
    let bestBig = Infinity, bestSmall = Infinity;
    for (let s = 0; s < 30; s++) {
      bestSmall = Math.min(bestSmall, timed(() => { for (let r = 0; r < reps; r++) run(small); }));
      bestBig = Math.min(bestBig, timed(() => { for (let r = 0; r < reps; r++) run(big); }));
      if (s >= 3 && bestBig < bestSmall * 10) break;
    }
    assert.ok(bestBig < bestSmall * 10, `${what}: ${(bestBig / reps).toFixed(3)} ms for 1 MB vs ${(bestSmall / reps).toFixed(3)} ms for 8 KB`);
  }
});

// Ultron's 12-15 low 1 on §105: a path across the head's end left its first part in the
// head (`HD/Users/someo`), which no rule matched, since each needs the whole home name. The
// head now ends at its last space or closing mark when anything is cut, and the unfinished
// run is counted with the rest. Fails on 5c7ab1b.
test('12-15 low 1: a path across the head\'s end goes whole into the cut, so no part of a home name is shown', () => {
  const home = HOME; // invented: /Users/someone
  for (const shape of [p => `/Volumes/Macintosh HD${p}/Projects/x`, p => `-C${p}/x`, p => p.replace(/\//g, '-') + '-Projects', p => `~${p.split('/').pop()}/x`]) {
    const path = shape(home);
    for (let into = 1; into < path.length; into++) {
      // The cut falls `into` characters into the path.
      const text = `${'x '.repeat(Math.ceil(CLEAN_MAX / 2))}`.slice(0, CLEAN_MAX - into) + path + ` ${'tail '.repeat(10)}`;
      const { head, rest } = headOf(text);
      assert.equal(head.length + rest, text.length);
      const clean = withoutPaths(head, home);
      assert.ok(!/so/.test(clean), `${path} cut ${into} in`);
    }
  }
  // The head ends right after its last space or closing mark; a run is never split.
  assert.deepEqual(headOf(`${'a'.repeat(CLEAN_MAX - 5)} /Us${'e'.repeat(10)}`), { head: `${'a'.repeat(CLEAN_MAX - 5)} `, rest: 13 });
  assert.deepEqual(headOf(`${'a'.repeat(CLEAN_MAX - 5)}'/Us${'e'.repeat(10)}`), { head: `${'a'.repeat(CLEAN_MAX - 5)}'`, rest: 13 });
  assert.deepEqual(headOf(`${'a'.repeat(CLEAN_MAX - 1)}) b`), { head: `${'a'.repeat(CLEAN_MAX - 1)})`, rest: 2 }, 'a closing mark at the end stays');
  // One run longer than the head: nothing of it is cleaned or shown, all of it is counted.
  assert.deepEqual(headOf('q'.repeat(CLEAN_MAX + 1)), { head: '', rest: CLEAN_MAX + 1 });
  assert.equal(pageErrorText(new Error('q'.repeat(CLEAN_MAX + 1))), `⋯ ${CLEAN_MAX + 1} more cut`);
  assert.equal(pageErrorText(''), '');
  // This account's own home (built at run time: no name in the repo), through the page's text.
  const own = homedir();
  const name = own.split('/').filter(Boolean).pop() ?? '';
  if (name.length >= 3) {
    const text = 'x '.repeat(CLEAN_MAX).slice(0, CLEAN_MAX - (own.length - 1)) + `HD${own}/Projects ok`;
    const page = pageErrorText(new Error(text));
    assert.ok(!page.includes(name.slice(0, 2) + name.slice(2, name.length - 1)), 'the home name\'s first part is not on the page');
    assert.match(page, / more cut$/);
  }
});

// Ultron's L4 on §106: the service log is the owner's file and gets paths and all, so its
// cut is a plain one at CLEAN_MAX (sliceOf), not headOf's run drop, which made an error of
// one long run log as the count alone. Fails on 5c7ab1b (no sliceOf).
test('L4 (§106): the log line is cut plainly at the head\'s length, never half a surrogate pair; a one-run error still logs its words', () => {
  const sliceOf = t => pe.sliceOf(t);
  const one = 'q'.repeat(CLEAN_MAX + 1000);
  assert.deepEqual(sliceOf(one), { head: 'q'.repeat(CLEAN_MAX), rest: 1000 });
  assert.deepEqual(sliceOf('short'), { head: 'short', rest: 0 });
  // Exactly CLEAN_MAX is not cut, whatever its last unit.
  const exact = 'a'.repeat(CLEAN_MAX - 1) + String.fromCharCode(0xd83d);
  assert.deepEqual(sliceOf(exact), { head: exact, rest: 0 });
  const pair = String.fromCodePoint(0x1f600);
  assert.deepEqual(sliceOf('a'.repeat(CLEAN_MAX - 1) + pair + 'b'), { head: 'a'.repeat(CLEAN_MAX - 1), rest: 3 });
  assert.deepEqual(sliceOf('a'.repeat(CLEAN_MAX - 2) + pair + 'b'), { head: 'a'.repeat(CLEAN_MAX - 2) + pair, rest: 1 });
  const line = createHeldErrors()('crons', new Error(`${HOME}/x ${one}`), Date.parse('2026-12-15T12:00:00Z'));
  assert.ok(line.includes('q'.repeat(100)), 'the run is in the log line');
  assert.match(line, new RegExp(` ⋯ ${CLEAN_MAX - HELD_LINE_MAX + (HOME.length + 3 + one.length) - CLEAN_MAX} more cut$`));
});
