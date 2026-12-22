// What is live (lib/whats-live.mjs, web/scripts/build-source.mjs, the reader's `main` and
// `within` in lib/heal-programs.mjs; board c151649b): this process and the served build
// against main. Scratch git repos with invented commits; nothing here reads the live checkout,
// starts a server or runs a build.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { mkdtemp, mkdir, rm, symlink, writeFile, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWhatsLive, readBuildStamp, LOOK_EVERY_MS, FIRST_LOOK_MS } from '../lib/whats-live.mjs';
import { createCheckoutReader, SERVER_PATHS, PAGE_PATHS, mainArgs, filesArgs, mergesArgs } from '../lib/heal-programs.mjs';
import { buildSource, BUILD_PATHS } from '../../web/scripts/build-source.mjs';
import { createHandler } from '../routes.mjs';
import { createCache } from '../cache.mjs';
import { GIT } from './helpers/clt.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const H1 = 'a'.repeat(40), H2 = 'b'.repeat(40), H3 = 'c'.repeat(40);
const noGit = { skip: existsSync(GIT) ? false : 'needs the Command Line Tools\' git' };

async function scratchRepo(t) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'whats-live-git-')));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const env = { PATH: '/usr/bin:/bin', HOME: dir, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'Example', GIT_AUTHOR_EMAIL: 'example@example.test', GIT_COMMITTER_NAME: 'Example', GIT_COMMITTER_EMAIL: 'example@example.test' };
  const git = (...args) => execFileSync(GIT, ['-C', dir, ...args], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const put = async (path, text) => { await mkdir(join(dir, dirname(path)), { recursive: true }); await writeFile(join(dir, path), text); };
  const commit = async (path, text) => { await put(path, text); git('add', path); git('commit', '-q', '-m', `change ${path}`); return git('rev-parse', 'HEAD').trim(); };
  git('init', '-q', '-b', 'main');
  for (const f of ['server/server.mjs', 'web/index.html', 'web/src/a.js', 'web/test/a.test.js', 'web/README.md', 'docs/a.md', '.gitignore']) await put(f, f === '.gitignore' ? 'web/dist\n' : 'one\n');
  git('add', '.'); git('commit', '-q', '-m', 'start');
  let runs = 0;
  const reader = createCheckoutReader({ gitRead: 'git-read', repo: dir, run: async (_, repo, { args }) => { runs++; return execFileSync(GIT, ['-C', repo, ...args], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } });
  const stampPath = join(dir, 'web', 'dist', 'build.json');
  let n = 0;
  // A build as vite.config.js writes it down.
  const build = async () => { await put('web/dist/build.json', `${JSON.stringify({ build: `mxz6yppu-0000000${++n}`, ...buildSource(dir) })}\n`); };
  return { dir, git, put, commit, reader, build, stampPath, head: () => git('rev-parse', 'HEAD').trim(), runs: () => runs };
}
const live = (r, started, extra = {}) => createWhatsLive({ git: r.reader, started: () => started, readBuild: () => readBuildStamp(r.stampPath), log: () => {}, ...extra });
const states = v => [v.server.state, v.server.behind, v.page.state, v.page.behind];

test('a land that touches only web/, and the build that clears it; then one that touches only the server', noGit, async t => {
  const r = await scratchRepo(t);
  await r.build();
  const w = live(r, r.head());
  assert.deepEqual(states(w.view()), ['unknown', null, 'unknown', null], 'nothing said before the first look');
  assert.equal(w.view().at, null);
  await w.look();
  assert.deepEqual(states(w.view()), ['current', 0, 'current', 0]);
  await r.commit('web/src/a.js', 'two\n');
  await w.look();
  assert.deepEqual(states(w.view()), ['current', 0, 'behind', 1], 'no restart for a page change');
  await r.commit('web/index.html', 'two\n');
  await w.look();
  assert.deepEqual(states(w.view()), ['current', 0, 'behind', 2]);
  await r.build();
  await w.look();
  assert.deepEqual(states(w.view()), ['current', 0, 'current', 0], 'the build clears it');
  assert.equal(w.view().page.build, 'mxz6yppu-00000002');
  await r.commit('server/server.mjs', 'two\n');
  await w.look();
  assert.deepEqual(states(w.view()), ['behind', 1, 'current', 0]);
  assert.doesNotMatch(JSON.stringify(w.view()), /[0-9a-f]{40}/, 'no commit in what the page gets');
  // The restarted process.
  const after = live(r, r.head());
  await after.look();
  assert.deepEqual(states(after.view()), ['current', 0, 'current', 0]);
});

test('what no build and no restart is due for: notes, the page\'s tests, a change taken back', noGit, async t => {
  const r = await scratchRepo(t);
  await r.build();
  const w = live(r, r.head());
  await r.commit('docs/a.md', 'two\n');
  await r.commit('web/test/a.test.js', 'two\n');
  await r.commit('web/README.md', 'two\n');
  await w.look();
  assert.deepEqual(states(w.view()), ['current', 0, 'current', 0]);
  await r.commit('web/src/a.js', 'two\n');
  await r.commit('web/src/a.js', 'one\n');
  await w.look();
  assert.deepEqual(states(w.view()), ['current', 0, 'current', 0], 'the same files as main\'s');
});

test('main is what counts, whatever branch the checkout is on', noGit, async t => {
  const r = await scratchRepo(t);
  await r.build();
  const start = r.head();
  const w = live(r, start);
  r.git('checkout', '-q', '-b', 'pepper/other');
  await r.commit('web/src/a.js', 'branch\n');
  await r.commit('server/server.mjs', 'branch\n');
  await w.look();
  assert.deepEqual(states(w.view()), ['current', 0, 'current', 0], 'a branch\'s own commits are on no one\'s way');
  // Built and started on the branch: neither is from main.
  await r.build();
  const b = live(r, r.head());
  await b.look();
  assert.deepEqual(states(b.view()), ['elsewhere', null, 'elsewhere', null]);
  // Main moves on while the checkout stays on the branch.
  r.git('checkout', '-q', 'main');
  const moved = await r.commit('server/server.mjs', 'two\n');
  r.git('checkout', '-q', 'pepper/other');
  await w.look();
  assert.deepEqual([w.view().server.state, w.view().server.behind], ['behind', 1]);
  // Landed as another commit with the same files: that is what main holds.
  r.git('checkout', '-q', 'main');
  await r.commit('web/src/a.js', 'branch\n');
  await r.commit('server/server.mjs', 'branch\n');
  assert.notEqual(moved, r.head());
  await b.look();
  assert.deepEqual(states(b.view()), ['current', 0, 'current', 0]);
});

test('a build from changed files is never "up to date", and one that names no commit is not known', noGit, async t => {
  const r = await scratchRepo(t);
  const w = live(r, r.head());
  await w.look();
  assert.deepEqual([w.view().page.state, w.view().page.build], ['unknown', null], 'no build');
  await r.put('web/src/a.js', 'edited\n');
  await r.build();
  await w.look();
  assert.deepEqual(states(w.view()), ['current', 0, 'elsewhere', null]);
  for (const stamp of [{ build: 'x-1' }, { build: 'x-1', commit: 'main', clean: true }, { build: 'x-1', commit: r.head() }, { build: 'x-1', commit: H3, clean: true }]) {
    await r.put('web/dist/build.json', JSON.stringify(stamp));
    await w.look();
    assert.deepEqual([w.view().page.state, w.view().page.build], ['unknown', 'x-1'], JSON.stringify(stamp));
    assert.equal(w.view().server.state, 'current', 'one unread part leaves the other');
  }
});

test('buildSource: the commit, and whether the build\'s inputs are that commit\'s', noGit, async t => {
  const r = await scratchRepo(t);
  const commit = r.head();
  assert.deepEqual(buildSource(r.dir), { commit, clean: true });
  await r.put('docs/a.md', 'edited\n');
  await r.put('server/server.mjs', 'edited\n');
  await r.put('web/test/a.test.js', 'edited\n');
  assert.deepEqual(buildSource(r.dir), { commit, clean: true }, 'only what the build reads counts');
  await r.put('web/src/new.js', 'new\n');
  assert.deepEqual(buildSource(r.dir), { commit, clean: false }, 'a file git doesn\'t know');
  r.git('add', 'web/src/new.js');
  assert.deepEqual(buildSource(r.dir), { commit, clean: false }, 'staged, not committed');
  // A copy inside another repository, or in none: null, never that one's commit.
  await mkdir(join(r.dir, 'copy', 'web', 'src'), { recursive: true });
  assert.equal(buildSource(join(r.dir, 'copy')), null);
  const bare = await mkdtemp(join(tmpdir(), 'whats-live-none-'));
  t.after(() => rm(bare, { recursive: true, force: true }));
  assert.equal(buildSource(bare), null);
  assert.equal(buildSource('/x', { run: () => { throw new Error('no git'); } }), null);
  assert.equal(buildSource('/x', { run: () => '\nHEAD\n' }), null);
});

const fakeGit = (over = {}) => ({ calls: [], main: async () => H2, within: async () => true, changed: async () => ({ files: 1, merges: 3 }), ...over });
const stamp = { build: 'b-1', commit: H1, clean: true };

test('a look that fails says "unknown" in place of the last answer, dated, and logs it once', async () => {
  let at = 1000, main = async () => H1;
  const lines = [];
  const w = createWhatsLive({ git: fakeGit({ main: () => main() }), started: () => H1, readBuild: async () => stamp, now: () => at, log: l => lines.push(l) });
  await w.look();
  assert.deepEqual(w.view(), { at: 1000, server: { state: 'current', behind: 0 }, page: { state: 'current', behind: 0, build: 'b-1' } });
  main = async () => { throw Object.assign(new Error('git-read timed out in /Users/x'), { timedOut: true }); };
  at = 2000;
  await w.look(); await w.look();
  assert.deepEqual(w.view(), { at: 2000, server: { state: 'unknown', behind: null }, page: { state: 'unknown', behind: null, build: 'b-1' } });
  assert.deepEqual(lines, ['what is live: main could not be read (timed out)'], 'once, with no path');
  main = async () => H1;
  await w.look();
  assert.equal(w.view().server.state, 'current');
  main = async () => { throw Object.assign(new Error('again'), { timedOut: true }); };
  await w.look();
  assert.equal(lines.length, 2, 'the same failure is said again after it worked');
});

test('each part fails by itself; no commit read at start, no git-read and no build are "unknown"', async () => {
  const one = async over => { const w = createWhatsLive({ git: fakeGit(), started: () => H1, readBuild: async () => stamp, log: () => {}, ...over }); await w.look(); return states(w.view()); };
  assert.deepEqual(await one(), ['behind', 3, 'behind', 3]);
  assert.deepEqual(await one({ started: () => null }), ['unknown', null, 'behind', 3]);
  assert.deepEqual(await one({ readBuild: async () => { throw new Error('x'); } }), ['behind', 3, 'unknown', null]);
  assert.deepEqual(await one({ readBuild: async () => null }), ['behind', 3, 'unknown', null]);
  assert.deepEqual(await one({ git: fakeGit({ changed: async (f, to, paths) => { if (paths === PAGE_PATHS) throw new Error('x'); return { files: 1, merges: 1 }; } }) }), ['behind', 1, 'unknown', null]);
  assert.deepEqual(await one({ git: fakeGit({ within: async () => { throw new Error('x'); } }) }), ['unknown', null, 'unknown', null]);
  assert.deepEqual(await one({ git: fakeGit({ changed: async () => ({ files: 2, merges: 0 }) }) }), ['behind', 1, 'behind', 1], 'files differ, so never "0 behind"');
  // One part that fails after a good look: its last answer goes too.
  let broken = false;
  const w = createWhatsLive({ git: fakeGit({ main: async () => (broken ? H3 : H1), changed: async () => { if (broken) throw new Error('x'); return { files: 0, merges: 0 }; } }), started: () => H1, readBuild: async () => stamp, log: () => {} });
  await w.look();
  assert.deepEqual(states(w.view()), ['current', 0, 'current', 0]);
  broken = true;
  await w.look();
  assert.deepEqual(states(w.view()), ['unknown', null, 'unknown', null]);
  const none = createWhatsLive({ git: null, started: () => H1, readBuild: async () => stamp });
  await none.look();
  assert.equal(none.view().at, null);
});

test('the view waits on nothing: a look that hangs leaves the last answer and its time, and no second look starts', async () => {
  let at = 1000, mains = 0, hang = null;
  const w = createWhatsLive({ git: fakeGit({ main: () => { mains++; return hang ?? Promise.resolve(H1); } }), started: () => H1, readBuild: async () => stamp, now: () => at });
  await w.look();
  let go; hang = new Promise(ok => { go = ok; });
  at = 9000;
  const slow = w.look();
  await w.look();
  assert.equal(w.view().at, 1000, 'dated when it was true');
  assert.equal(mains, 2);
  at = 12_000;
  go(H2); await slow;
  assert.equal(w.view().at, 9000, 'dated from its beginning');
  assert.equal(w.view().server.state, 'behind');
});

test('two commits already compared are not read again: a look with nothing moved is one git read', noGit, async t => {
  const r = await scratchRepo(t);
  await r.build();
  const w = live(r, r.head());
  await r.commit('web/src/a.js', 'two\n');
  await w.look();
  const before = r.runs();
  await w.look();
  assert.equal(r.runs() - before, 1);
  assert.deepEqual(states(w.view()), ['current', 0, 'behind', 1]);
  assert.ok(LOOK_EVERY_MS >= 30e3 && LOOK_EVERY_MS <= 2 * 60e3 && FIRST_LOOK_MS < LOOK_EVERY_MS);
});

test('readBuildStamp: a small file of this user\'s, by its shape; anything else is null', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'whats-live-stamp-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const p = join(dir, 'build.json');
  assert.equal(await readBuildStamp(p), null, 'no build');
  const read = async v => { await writeFile(p, typeof v === 'string' ? v : JSON.stringify(v)); return readBuildStamp(p); };
  assert.deepEqual(await read({ build: 'a-1', commit: H1, clean: true }), { build: 'a-1', commit: H1, clean: true });
  assert.deepEqual(await read({ build: 'a-1' }), { build: 'a-1', commit: null, clean: null }, 'a build from before this');
  assert.deepEqual(await read({ build: 'a-1', commit: `${H1}\n`, clean: 'yes' }), { build: 'a-1', commit: null, clean: null });
  for (const bad of ['', '<!doctype html>', 'null', '[]', '{"build":null}', '{"build":"a b"}', JSON.stringify({ build: 'a-1', x: 'x'.repeat(5000) })]) assert.equal(await read(bad), null, bad.slice(0, 20));
  await rm(p);
  await symlink(join(dir, 'other'), p);
  await writeFile(join(dir, 'other'), '{"build":"a-1"}');
  assert.equal(await readBuildStamp(p), null, 'a link is not followed');
});

test('the reader: main by its full name, and only full hashes and this file\'s own paths reach git-read', async () => {
  const asked = [], answers = [];
  const c = createCheckoutReader({ gitRead: 'g', repo: '/r', run: async (_, __, { args }) => { asked.push(args); return answers.shift(); } });
  answers.push(`${H2}\n`, '0\n', '4\n', 'web/src/a.js\n', '2\n');
  assert.equal(await c.main(), H2);
  assert.equal(await c.within(H1, H2), true);
  assert.equal(await c.within(H1, H2), false);
  assert.deepEqual(await c.changed(H1, H2, PAGE_PATHS), { files: 1, merges: 2 });
  assert.deepEqual(asked, [['rev-list', '--max-count=1', 'refs/heads/main', '--'], ['rev-list', '--count', `${H2}..${H1}`], ['rev-list', '--count', `${H2}..${H1}`], filesArgs(H1, H2, PAGE_PATHS), mergesArgs(H1, H2, PAGE_PATHS)]);
  assert.deepEqual(mainArgs(), asked[0]);
  for (const out of ['', 'main\n', `${H2.slice(1)}\n`]) { answers.push(out); await assert.rejects(c.main(), e => e.code === 'not-a-commit'); }
  await assert.rejects(c.within('main', H2), e => e.code === 'not-a-commit');
  await assert.rejects(c.within(H1, '--all'), e => e.code === 'not-a-commit');
  answers.push('many\n');
  await assert.rejects(c.within(H1, H2), e => e.code === 'not-a-count');
});

test('the build\'s inputs: one list on both sides, all here, and the page imports nothing outside them', () => {
  assert.deepEqual(PAGE_PATHS, BUILD_PATHS);
  assert.ok(Object.isFrozen(PAGE_PATHS));
  for (const p of PAGE_PATHS) { assert.match(p, /^web\/[a-z][a-z0-9/._-]*$/); assert.ok(existsSync(join(REPO, p)), p); }
  const src = join(REPO, 'web', 'src');
  let seen = 0;
  const walk = dir => { for (const f of readdirSync(dir)) { const p = join(dir, f); if (statSync(p).isDirectory()) walk(p); else if (/\.jsx?$/.test(f)) for (const m of readFileSync(p, 'utf8').matchAll(/(?:from|import|import\()\s*'(\.[^']+)'/g)) { seen++; assert.ok(!relative(src, resolve(dir, m[1])).startsWith('..'), `${f} imports ${m[1]}`); } } };
  walk(src);
  assert.ok(seen > 100, `only ${seen} imports read`);
  const config = readFileSync(join(REPO, 'web', 'vite.config.js'), 'utf8');
  assert.match(config, /JSON\.stringify\(\{ build: id, \.\.\.source \}\)/, 'build.json carries it');
});

const ask = async whatsLive => {
  const lines = [];
  const h = createHandler({ cache: createCache(), todos: { read: async () => [] }, config: { present: true }, log: l => lines.push(l), ...(whatsLive ? { whatsLive } : {}) });
  const get = async () => { let body = ''; await h({ method: 'GET', url: '/api/dashboard', headers: { host: '127.0.0.1' } }, { writeHead() {}, end(t) { body = String(t); } }); return JSON.parse(body); };
  return { get, lines };
};

test('/api/dashboard carries the last look; a view that throws is left out, logged once', async () => {
  const v = { at: 5, server: { state: 'current', behind: 0 }, page: { state: 'behind', behind: 1, build: 'b-1' } };
  assert.deepEqual((await (await ask(() => v)).get()).whatsLive, v);
  assert.ok(!('whatsLive' in await (await ask(null)).get()));
  const bad = await ask(() => { throw new Error('/Users/x'); });
  assert.ok(!('whatsLive' in await bad.get()));
  await bad.get();
  assert.deepEqual(bad.lines.filter(l => l.startsWith('what is live')), ['what is live: the view failed (Error); the dashboard goes on without it']);
});

test('server.mjs: the vetted git-read, loop 3\'s start commit, the served build, two unref\'d timers and the view alone', () => {
  const src = readFileSync(join(REPO, 'server', 'server.mjs'), 'utf8');
  const call = src.slice(src.indexOf('const whatsLive = createWhatsLive({'), src.indexOf('}, LOOK_EVERY_MS).unref();') + 30);
  assert.match(call, /git: toPushSettings\.gitRead \? createCheckoutReader\(\{ gitRead: toPushSettings\.gitRead, repo: join\(HERE, '\.\.'\) \}\) : null,/);
  assert.match(call, /started: \(\) => restartLoop\.commit\(\),/);
  assert.match(call, /readBuild: \(\) => readBuildStamp\(join\(WEB_DIR, 'build\.json'\)\)/);
  assert.match(call, /setTimeout\(\(\) => \{ whatsLive\.look\(\); \}, FIRST_LOOK_MS\)\.unref\(\);/);
  assert.match(call, /setInterval\(\(\) => \{ whatsLive\.look\(\); \}, LOOK_EVERY_MS\)\.unref\(\);/);
  assert.match(src, /^ {2}whatsLive: \(\) => whatsLive\.view\(\)$/m);
  assert.deepEqual(SERVER_PATHS.filter(p => PAGE_PATHS.includes(p)), []);
});
