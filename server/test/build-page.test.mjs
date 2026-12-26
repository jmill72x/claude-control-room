// bin/build-page.mjs: the page that is served, built from a landed commit alone. Each test has a small
// checkout of its own in a temp folder, real git and the real swap, and an npm and a vite that are
// stand-ins, so nothing here reads the network, this repo's web/dist or its web/node_modules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { execFile } from '../lib/child-process.mjs';
import { buildPage, PLACE } from '../../bin/build-page.mjs';
import { LEFT_MS } from '../../bin/closed-folder.mjs';

const run = promisify(execFile);
const GIT = '/Library/Developer/CommandLineTools/usr/bin/git';
const SCRIPT = fileURLToPath(new URL('../../bin/build-page.mjs', import.meta.url));

// The stand-ins. npm puts a vite there; vite writes a page that holds web/src/page.txt, and does what
// `web/how.txt` says.
const NPM = `#!/bin/sh
printf '%s\\n' "$PWD" "$HOME" "$@" > "$RECORD/npm"
/usr/bin/env > "$RECORD/env"
[ -f how-npm ] && { echo "the registry is down" >&2; exit 1; }
[ -d node_modules ] && { echo "not fresh" >&2; exit 1; }
mkdir -p node_modules/vite/bin && cp vite.stand-in node_modules/vite/bin/vite.js
`;
const VITE = `import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
const out = process.argv[process.argv.indexOf('--outDir') + 1], how = readFileSync('how.txt', 'utf8').trim();
const git = (...a) => execFileSync('${GIT}', a, { encoding: 'utf8' }).trim();
let top = process.cwd();
while (top !== '/' && !existsSync(top + '/lerna.json')) top = dirname(top);
writeFileSync(process.env.RECORD + '/top', top + '/lerna.json');
mkdirSync(out + '/assets', { recursive: true });
writeFileSync(out + '/assets/a.js', readFileSync('src/page.txt'));
if (how === 'fails') { console.error('half way through'); process.exit(1); }
writeFileSync(out + '/index.html', '<script type="module" src="/assets/a.js"></script><link href="/' + (how === 'missing file' ? 'gone' : 'assets/a') + '.js">');
if (how === 'no page') writeFileSync(out + '/index.html', '');
if (how === 'a link') symlinkSync('/etc/hosts', out + '/hosts');
if (how !== 'no stamp') writeFileSync(out + '/build.json', JSON.stringify({ build: 'x', commit: how === 'another commit' ? 'a'.repeat(40) : git('rev-parse', 'HEAD'), clean: how !== 'changed' && git('status', '--porcelain') === '' }));
`;

async function world(t, { how = 'well', dist = true } = {}) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'build-page-')));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const repo = join(dir, 'a checkout'), web = join(repo, 'web'), place = join(dir, 'state', 'page-builds'), record = join(dir, 'record');
  await mkdir(join(web, 'src'), { recursive: true });
  await mkdir(join(dir, 'state'), { mode: 0o700 });
  await mkdir(record);
  const npm = join(dir, 'npm');
  await writeFile(npm, NPM, { mode: 0o755 });
  const git = async (...args) => (await run(GIT, ['-C', repo, '-c', 'user.name=x', '-c', 'user.email=x@example.test', ...args])).stdout.trim();
  await git('init', '-q', '--initial-branch=main');
  await writeFile(join(repo, '.gitignore'), 'node_modules/\ndist/\n');
  await writeFile(join(web, 'vite.stand-in'), VITE);
  await writeFile(join(web, 'package.json'), '{"type":"module"}');
  const w = { dir, repo, web, place, record, git, dist: join(web, 'dist'), logs: [] };
  w.land = async (page, as = how) => {
    await writeFile(join(web, 'src', 'page.txt'), page);
    await writeFile(join(web, 'how.txt'), as);
    await git('add', '.');
    await git('commit', '-q', '-m', page);
    return git('rev-parse', 'HEAD');
  };
  w.commit = await w.land('new page');
  if (dist) {
    await mkdir(w.dist);
    await writeFile(join(w.dist, 'index.html'), 'old page');
  }
  w.build = more => buildPage({ commit: w.commit, repo, place, npm, env: { RECORD: record }, log: l => w.logs.push(l), ...more });
  // The page served, and that nothing is left over.
  w.served = async () => { try { return await readFile(join(w.dist, 'assets', 'a.js'), 'utf8'); } catch { return readFile(join(w.dist, 'index.html'), 'utf8').catch(() => null); } };
  w.left = () => readdir(place).catch(() => []);
  return w;
}

test('builds the commit and nothing else of the checkout, and trades the folders in one step', async t => {
  const w = await world(t);
  // What no commit holds: a tool, a changed source, a setting.
  await mkdir(join(w.web, 'node_modules', 'vite', 'bin'), { recursive: true });
  await writeFile(join(w.web, 'node_modules', 'vite', 'bin', 'vite.js'), 'process.exit(9)');
  await writeFile(join(w.web, 'src', 'page.txt'), 'changed, not landed');
  await writeFile(join(w.web, '.npmrc'), 'registry=https://registry.example.test/');
  const before = (await stat(w.dist)).ino;
  const seen = [];
  const r = await w.build({ step: async () => { seen.push(await w.served(), (await stat(w.dist)).ino); } });
  assert.deepEqual([r, seen], [{ commit: w.commit, files: 3 }, ['old page', before]], 'the old page stands until all is built and checked');
  assert.equal(await w.served(), 'new page');
  assert.deepEqual((await readdir(w.dist)).sort(), ['assets', 'build.json', 'index.html'], 'nothing of the old one is left in it');
  assert.equal((await lstat(w.dist)).mode & 0o777, 0o755);
  assert.deepEqual(await w.left(), [], 'the folder is gone, and the old page with it');
  assert.equal((await stat(w.place)).mode & 0o777, 0o700);
  const [cwd, home, ...args] = (await readFile(join(w.record, 'npm'), 'utf8')).trim().split('\n');
  assert.ok(cwd.startsWith(`${w.place}/build-`) && cwd.endsWith('/src/web') && home.startsWith(`${w.place}/build-`), cwd);
  assert.deepEqual([args[0], ...['--ignore-scripts', `--prefix=${cwd}`, '--registry=https://registry.npmjs.org/', `--userconfig=${home}/user-npmrc`, `--globalconfig=${home}/global-npmrc`].map(a => args.includes(a))], ['ci', true, true, true, true, true]); // npm refuses one name for both
  assert.equal(await readFile(join(w.record, 'top'), 'utf8'), `${home.replace(/\/home$/, '')}/lerna.json`, 'vite\'s climb for a workspace ends inside its own folder');
  assert.ok(args.find(a => a.startsWith('--cache=')).startsWith(`--cache=${w.place}/build-`), 'a cache of its own');
  // Again, and with none there yet.
  assert.equal((await w.build()).files, 3);
  await rm(w.dist, { recursive: true });
  await w.build();
  assert.equal(await w.served(), 'new page');
});

test('nothing of the caller\'s environment reaches a tool', async t => {
  const w = await world(t);
  const mine = { NODE_OPTIONS: '--no-warnings', npm_config_registry: 'https://registry.example.test/', GIT_DIR: '/nowhere', CCR_BUILD_TEST: 'x' };
  const was = Object.fromEntries(Object.keys(mine).map(k => [k, process.env[k]]));
  Object.assign(process.env, mine);
  try { await w.build(); } finally { for (const [k, v] of Object.entries(was)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
  const env = await readFile(join(w.record, 'env'), 'utf8');
  for (const k of Object.keys(mine)) assert.ok(!new RegExp(`^${k}=`, 'm').test(env), k);
  assert.equal(await w.served(), 'new page');
});

test('a step that fails leaves the old page, says which, and leaves nothing behind', async t => {
  const cases = {
    fails: /^the build failed:\nhalf way through$/, 'no page': /names no script/, 'missing file': /names gone\.js, which was not built/, 'a link': /no plain file/,
    'no stamp': /a look at what was built failed/, 'another commit': /does not say that it is that commit/, changed: /does not say that it is that commit/
  };
  for (const [how, says] of Object.entries(cases)) {
    const w = await world(t, { how });
    await assert.rejects(w.build(), err => says.test(err.message) && err.said === true, how);
    assert.deepEqual([await w.served(), await readdir(w.dist), await w.left()], ['old page', ['index.html'], []], how);
  }
  const n = await world(t);
  await writeFile(join(n.web, 'how-npm'), '');
  n.commit = await n.land('one more');
  await assert.rejects(n.build(), /^Error: npm ci failed:\nthe registry is down$/);
  assert.deepEqual([await n.served(), await n.left()], ['old page', []]);
  await assert.rejects(n.build({ npm: join(n.dir, 'no npm') }), /npm ci failed/);
});

test('only the commit main is at: named in full, asked again right before the swap', async t => {
  const w = await world(t);
  for (const commit of [undefined, '', 'main', w.commit.slice(0, 7), `${w.commit}\n`, w.commit.toUpperCase().replace(/^\d/, 'A'), '--upload-pack=x']) await assert.rejects(w.build({ commit }), /all its 40 digits/, String(commit));
  assert.deepEqual(await readdir(join(w.dir, 'state')), [], 'nothing was begun');
  await assert.rejects(w.build({ commit: 'a'.repeat(40) }), /main is not at that commit/);
  const old = w.commit;
  await w.git('checkout', '-q', '-b', 'side');
  const side = await w.land('a side branch');
  await assert.rejects(w.build({ commit: side }), /main is not at that commit/, 'the checkout is on it, main is not');
  await w.build({ commit: old });
  assert.equal(await w.served(), 'new page');
  await assert.rejects(w.build({ commit: old, step: async () => { await w.git('branch', '-q', '-f', 'main', side); } }), /main is not at that commit/);
  assert.deepEqual([await w.served(), await w.left()], ['new page', []], 'a landing in between: the next build is that one\'s');
});

test('an object forged in the checkout\'s store does not come along', async t => {
  const w = await world(t);
  // The page's own source, under its true name with other content.
  const blob = await w.git('rev-parse', `${w.commit}:web/src/page.txt`);
  const file = join(w.repo, '.git', 'objects', blob.slice(0, 2), blob.slice(2));
  const forged = Buffer.from('bad page');
  await chmod(file, 0o600);
  await writeFile(file, deflateSync(Buffer.concat([Buffer.from(`blob ${forged.length}\0`), forged])));
  await assert.rejects(w.build(), /a fresh export of the commit failed/);
  assert.deepEqual([await w.served(), await w.left()], ['old page', []]);
});

test('a place others can read, one that is a link, a dist or a web that is one: refused, with nothing built', async t => {
  const open = await world(t);
  await mkdir(open.place, { mode: 0o755 });
  await chmod(open.place, 0o755);
  await assert.rejects(open.build(), /a folder of yours alone/);
  const linked = await world(t);
  await mkdir(join(linked.dir, 'elsewhere'), { mode: 0o700 });
  await symlink(join(linked.dir, 'elsewhere'), linked.place);
  await assert.rejects(linked.build(), /a folder of yours alone/);
  const dist = await world(t, { dist: false });
  await symlink(join(dist.dir, 'record'), dist.dist);
  await assert.rejects(dist.build(), /web\/dist is not a folder/);
  const web = await world(t);
  await rename(web.web, join(web.dir, 'moved'));
  await symlink(join(web.dir, 'moved'), web.web);
  await assert.rejects(web.build(), /web is not a folder of the checkout itself/);
  for (const w of [open, linked, dist, web]) await assert.rejects(readFile(join(w.record, 'npm')), { code: 'ENOENT' });
});

test('what a killed build left goes a day later, and nothing else there', async t => {
  const w = await world(t);
  await mkdir(join(w.place), { mode: 0o700 });
  for (const n of ['build-old', 'build-new', 'other']) await mkdir(join(w.place, n));
  const old = new Date(Date.now() - LEFT_MS - 60e3);
  for (const n of ['build-old', 'other']) await utimes(join(w.place, n), old, old);
  await w.build();
  assert.deepEqual((await w.left()).sort(), ['build-new', 'other']);
});

test('run by itself: one full commit or the usage; its folder is beside the sockets', async () => {
  for (const args of [[], ['main'], ['a'.repeat(40), 'more']]) await assert.rejects(run(process.execPath, [SCRIPT, ...args]), err => err.code === 2 && /^usage:/.test(err.stderr));
  assert.match(PLACE, /\/\.local\/state\/jarvis-os\/page-builds$/);
});
