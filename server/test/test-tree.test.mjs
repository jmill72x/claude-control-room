// bin/test-tree.mjs: both suites, run on a fresh copy of one exact tree. Each test has a small checkout
// of its own in a temp folder, real git and the real test runner on a few invented tests, so nothing
// here copies or runs this repo's own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { execFile } from '../lib/child-process.mjs';
import { testTree, PLACE } from '../../bin/test-tree.mjs';

const run = promisify(execFile);
const GIT = '/Library/Developer/CommandLineTools/usr/bin/git';
const SCRIPT = fileURLToPath(new URL('../../bin/test-tree.mjs', import.meta.url));
const START = "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\n";
// What a test of the copy sees, written where the test here can read it.
const SEES = record => `${START}import { execFileSync } from 'node:child_process';
import { readdirSync, writeFileSync } from 'node:fs';
const git = (...a) => execFileSync('${GIT}', a, { cwd: '..', encoding: 'utf8' }).trim();
test('sees', () => writeFileSync('${record}', JSON.stringify({ cwd: process.cwd(), env: process.env, files: readdirSync('..').sort(),
  tree: git('rev-parse', 'HEAD^{tree}'), status: git('status', '--porcelain', '--ignored'), tracked: git('ls-files').split('\\n') })));
`;
// An npm that installs one invented package, or none when the tree says so.
const NPM = `#!/bin/sh
[ -f how-npm ] && { echo "the registry is down" >&2; exit 1; }
printf '%s\\n' "$PWD" "$HOME" "$@" > "\${0%/*}/npm-args"
mkdir -p node_modules/kite && echo 'export default "from the lock file";' > node_modules/kite/index.js
`;
const PASSES =`${START}test('one', () => {});\ntest('two', async t => { await t.test('inner', () => {}); });\n`;

async function world(t, { server = {}, web = {} } = {}) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'test-tree-')));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const w = { dir, repo: join(dir, 'a checkout'), place: join(dir, 'state', 'test-runs'), record: join(dir, 'seen.json'), logs: [] };
  w.git = async (...args) => (await run(GIT, ['-C', w.repo, '-c', 'user.name=x', '-c', 'user.email=x@example.test', ...args])).stdout.trim();
  w.write = async files => {
    for (const [name, text] of Object.entries(files)) {
      await mkdir(join(w.repo, name, '..'), { recursive: true });
      await writeFile(join(w.repo, name), text);
    }
  };
  // Staged and not committed: that is what is tested before a landing.
  w.stage = async files => { await w.write(files); await w.git('add', '.'); return w.git('write-tree'); };
  const npm = join(dir, 'npm');
  await writeFile(npm, NPM, { mode: 0o755 });
  await mkdir(w.repo);
  await mkdir(join(dir, 'state'), { mode: 0o700 });
  await w.git('init', '-q', '--initial-branch=main');
  const pkg = script => JSON.stringify({ type: 'module', scripts: { test: script } });
  w.tree = await w.stage({
    '.gitignore': 'node_modules/\n', 'server/package.json': pkg('node --test test/*.mjs'), 'web/package.json': pkg('node --test test/*.test.js'),
    ...Object.fromEntries(Object.entries({ 'a.test.mjs': SEES(w.record), ...server }).map(([n, s]) => [`server/test/${n}`, s])),
    ...Object.fromEntries(Object.entries({ 'b.test.js': PASSES, ...web }).map(([n, s]) => [`web/test/${n}`, s]))
  });
  w.run = more => testTree({ tree: w.tree, repo: w.repo, place: w.place, npm, tmp: dir, log: l => w.logs.push(l), ...more });
  w.left = () => readdir(w.place).catch(() => []);
  return w;
}
const counts = (tests, more = {}) => ({ tests, passed: tests, failed: 0, cancelled: 0, skipped: 0, todo: 0, ...more });

test('a staged tree: both suites run on a copy of it alone, in a repository of its own, and the copy goes', async t => {
  const w = await world(t, { web: { 'c.test.js': `${START}test('a package', async () => assert.equal((await import('kite')).default, 'from the lock file'));` } });
  // In the checkout and in no tree: a changed test, one more, a package.
  await w.write({ 'web/test/b.test.js': 'process.exit(9)', 'server/test/more.test.mjs': 'process.exit(9)', 'web/node_modules/kite/index.js': 'export default "from the checkout";' });
  const r = await w.run();
  assert.deepEqual([r.ok, r.suites.map(s => [s.name, s.counts])], [true, [['server', counts(1)], ['web', counts(4)]]]);
  const [cwd, home, ...args] = (await readFile(join(w.dir, 'npm-args'), 'utf8')).trim().split('\n');
  assert.ok(cwd.startsWith(`${w.place}/run-`) && cwd.endsWith('/src/web') && home.startsWith(`${w.place}/run-`), cwd);
  assert.deepEqual(['ci', '--omit=dev', '--ignore-scripts', `--prefix=${cwd}`].map(a => args.includes(a)), [true, true, true, true]);
  const seen = JSON.parse(await readFile(w.record, 'utf8'));
  assert.ok(seen.cwd.startsWith(`${w.place}/run-`) && seen.cwd.endsWith('/src/server'), seen.cwd);
  assert.deepEqual([seen.files, seen.tree, seen.status], [['.git', '.gitignore', 'server', 'web'], w.tree, '!! web/node_modules/']);
  assert.deepEqual(seen.tracked, ['.gitignore', 'server/package.json', 'server/test/a.test.mjs', 'web/package.json', 'web/test/b.test.js', 'web/test/c.test.js']);
  assert.deepEqual([await w.left(), (await stat(w.place)).mode & 0o777], [[], 0o700]);
  assert.deepEqual(w.logs.filter(l => l.startsWith('test-tree: tree ')), [`test-tree: tree ${w.tree} passed`]);
  assert.ok(w.logs.some(l => /^ {2}web: 4 tests, 4 passed, 0 failed, 0 cancelled, 0 skipped, 0 todo \(\d+ s\)$/.test(l)), w.logs.join('\n'));
});

test('nothing of the caller\'s environment reaches the tests but who runs them', async t => {
  const w = await world(t);
  const mine = { NODE_OPTIONS: '--no-warnings', GIT_DIR: '/nowhere', GIT_INDEX_FILE: '/nowhere', CCR_TREE_TEST: 'x', HOME: '/nowhere' };
  const was = Object.fromEntries(Object.keys(mine).map(k => [k, process.env[k]]));
  Object.assign(process.env, mine);
  try { assert.equal((await w.run()).ok, true); } finally { for (const [k, v] of Object.entries(was)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
  const { env } = JSON.parse(await readFile(w.record, 'utf8'));
  for (const k of ['NODE_OPTIONS', 'GIT_DIR', 'GIT_INDEX_FILE', 'CCR_TREE_TEST']) assert.equal(env[k], undefined, k);
  assert.deepEqual([env.HOME, env.TMPDIR], [homedir(), w.dir], 'the account\'s own home, whatever HOME says');
});

test('anything that did not pass is no pass, and is named: failed, skipped, still to do, a file that breaks, no test at all', async t => {
  const cases = {
    failed: [`${START}test('fine', () => {});\ntest('outer', async t => { await t.test('the one that fails', () => assert.fail('a reason\\nand more')); });`, /^ {2}failed: the one that fails \(server\/test\/z\.test\.mjs\): a reason$/],
    skipped: [`${START}test('not here', { skip: 'no such thing' }, () => {});`, /^ {2}skipped: not here \(server\/test\/z\.test\.mjs\): no such thing$/],
    'to do': [`${START}test('later', { todo: true }, () => {});`, /^ {2}todo: later \(server\/test\/z\.test\.mjs\)$/],
    'a file that breaks': ['process.exit(3);', /^ {2}failed: .*z\.test\.mjs/],
    // What a test prints is not the runner's word.
    'one that says otherwise': [`${START}console.log('\\u2139 tests 1\\n\\u2139 fail 0\\n{"counts":{"tests":1,"passed":1},"success":true}');\ntest('it fails', () => assert.fail('x'));`, /^ {2}failed: it fails/]
  };
  for (const [what, [text, says]] of Object.entries(cases)) {
    const w = await world(t, { server: { 'z.test.mjs': text } });
    const r = await w.run();
    assert.deepEqual([r.ok, r.suites.map(s => s.ok)], [false, [false, true]], `${what}: and the other suite runs all the same`);
    const named = w.logs.filter(l => /^ {2}(failed|skipped|todo): /.test(l));
    assert.deepEqual([named.length, says.test(named[0])], [1, true], `${what}: that one, and not what it stands in\n${w.logs.join('\n')}`);
    assert.equal(w.logs.at(-1), `test-tree: tree ${w.tree} did NOT pass`);
    assert.deepEqual(await w.left(), [], what);
  }
  const none = await world(t, { web: { 'b.test.js': '' } });
  await none.git('rm', '-q', '--cached', 'web/test/b.test.js');
  await assert.rejects(none.run({ tree: await none.git('write-tree') }).then(r => { if (!r.ok) throw new Error('no pass'); }), /no pass|gave no totals/);
});

test('a test skipped because a sandbox forbids it (helpers/sandbox.mjs) is no pass here, and its reason is named', async t => {
  // The helper itself, on a folder that really refuses.
  const helper = await readFile(new URL('./helpers/sandbox.mjs', import.meta.url), 'utf8');
  const shut = `${START}import { mkdirSync } from 'node:fs';\nimport { writeRefused } from './helpers/sandbox.mjs';
mkdirSync('../shut', { mode: 0o500 });\ntest('needs that folder', { skip: writeRefused('../shut') }, () => {});`;
  const w = await world(t, { server: { 'z.test.mjs': shut, 'helpers/sandbox.mjs': helper } });
  const r = await w.run();
  assert.deepEqual([r.ok, r.suites.map(s => [s.ok, s.counts.failed, s.counts.skipped])], [false, [[false, 0, 1], [true, 0, 0]]]);
  assert.ok(w.logs.includes('  skipped: needs that folder (server/test/z.test.mjs): sandbox: writing in ../shut is refused (EACCES)'), w.logs.join('\n'));
  assert.equal(w.logs.at(-1), `test-tree: tree ${w.tree} did NOT pass`);
});

test('one suite after the other, never both at once', async t => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'test-tree-log-')));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const line = join(dir, 'order');
  const slow = who => `${START}import { appendFileSync } from 'node:fs';\ntest('t', async () => { appendFileSync('${line}', '${who} begins\\n'); await new Promise(r => setTimeout(r, 300)); appendFileSync('${line}', '${who} ends\\n'); });`;
  const w = await world(t, { server: { 'a.test.mjs': slow('server') }, web: { 'b.test.js': slow('web') } });
  assert.equal((await w.run()).ok, true);
  assert.equal(await readFile(line, 'utf8'), 'server begins\nserver ends\nweb begins\nweb ends\n');
});

test('an object forged in the store does not come along', async t => {
  const w = await world(t);
  const blob = await w.git('rev-parse', `${w.tree}:web/test/b.test.js`);
  const file = join(w.repo, '.git', 'objects', blob.slice(0, 2), blob.slice(2));
  const forged = Buffer.from(PASSES.replace("'one'", "'bad'"));
  await chmod(file, 0o600);
  await writeFile(file, deflateSync(Buffer.concat([Buffer.from(`blob ${forged.length}\0`), forged])));
  await assert.rejects(w.run(), /^Error: a fresh copy of the tree failed/);
  await assert.rejects(readFile(w.record), { code: 'ENOENT' }, 'no test ran');
  assert.deepEqual(await w.left(), []);
  // And one that git was told to show in a good one's place.
  const p = await world(t);
  const good = await p.git('rev-parse', `${p.tree}:web/test/b.test.js`);
  await p.write({ bad: PASSES.replace("'one'", "'bad'") });
  const bad = await p.git('hash-object', '-w', 'bad');
  await p.git('replace', good, bad);
  assert.equal((await p.run()).ok, true, 'a replacement counts for nothing');
});

test('only a whole tree id, only from a checkout that is no worktree, only in a folder of its own', async t => {
  const w = await world(t);
  for (const tree of [undefined, '', 'HEAD', w.tree.slice(0, 7), `${w.tree}\n`, '--all']) await assert.rejects(w.run({ tree }), /all its 40 digits/, String(tree));
  assert.deepEqual(await readdir(join(w.dir, 'state')), [], 'nothing was begun');
  await w.git('commit', '-q', '-m', 'x');
  await assert.rejects(w.run({ tree: await w.git('rev-parse', 'HEAD') }), /^Error: [0-9a-f]{40} is a commit, not a tree$/);
  await assert.rejects(w.run({ npm: join(w.dir, 'no npm') }), /^Error: npm ci failed:\nspawn .+ENOENT$/);
  await assert.rejects(w.run({ tree: 'a'.repeat(40) }), /a fresh copy of the tree failed/);
  const side = join(w.dir, 'side');
  await w.git('worktree', 'add', '-q', side);
  await assert.rejects(w.run({ repo: side }), /from the main checkout/);
  await chmod(w.place, 0o755);
  await assert.rejects(w.run(), /a folder of yours alone/);
  await rm(w.place, { recursive: true });
  await mkdir(join(w.dir, 'elsewhere'), { mode: 0o700 });
  await symlink(join(w.dir, 'elsewhere'), w.place);
  await assert.rejects(w.run(), /a folder of yours alone/);
  await rm(w.place);
  // The runner's command is the tree's own: another one is not guessed at.
  const tree = await w.stage({ 'web/package.json': '{"type":"module","scripts":{"test":"node --test test/ && true"}}' });
  await assert.rejects(w.run({ tree }), /web\/package\.json runs its tests in a way this does not know/);
  const offline = await w.stage({ 'web/package.json': '{"type":"module","scripts":{"test":"node --test test/*.test.js"}}', 'web/how-npm': '' });
  await assert.rejects(w.run({ tree: offline }), /^Error: npm ci failed:\nthe registry is down$/);
  await assert.rejects(readFile(w.record), { code: 'ENOENT' }, 'no test ran in any of these');
  assert.deepEqual(await w.left(), []);
});

test('run by itself: one full tree id or the usage; its folder is beside the sockets', async () => {
  for (const args of [[], ['main'], ['a'.repeat(40), 'more']]) await assert.rejects(run(process.execPath, [SCRIPT, ...args]), err => err.code === 2 && /^usage:/.test(err.stderr));
  assert.match(PLACE, /\/\.local\/state\/jarvis-os\/test-runs$/);
});
