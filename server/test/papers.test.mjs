// The papers (lib/papers.mjs, lib/papers-routes.mjs; board 7584596d) and the one rule for a
// file another program writes (lib/own-file.mjs): the plans, reports and notes read in the
// Feed tab's Files. Every folder, file and word here is invented; nothing reads the real ones
// or touches :8322.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, appendFile, chmod, symlink, link, rm, rename, realpath, utimes, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPapers, readPapersConfig, nameTitle, headingOf, FILE_MAX, PER_FOLDER, FOLDERS_MAX, TITLE_MAX, PAPER_ID } from '../lib/papers.mjs';
import { createPapersRoutes, PAPERS_PATH } from '../lib/papers-routes.mjs';
import { openOwnFile, readOwnFile } from '../lib/own-file.mjs';
import { secretShapes, fileSecretShapes } from '../lib/secret-shape.mjs';
import { pageConfig } from '../routes.mjs';
import { makeChatEnv } from './helpers/chat-env.mjs';

// Shaped like a key, made up here.
const KEYISH = `ghp_${'aB3d'.repeat(9)}`;
const T0 = Date.parse('2026-05-04T12:00:00Z');
// The folder rule for a temp folder: some machines' own temp folder fails the real one.
const anyFolder = async path => ({ real: await realpath(path), problem: null });

async function make(t, { names = ['Plans', 'Reports'], check = anyFolder, minReadMs = 0, ...over } = {}) {
  const top = await mkdtemp(join(tmpdir(), 'papers-'));
  t.after(() => rm(top, { recursive: true, force: true }));
  const folders = names.map(name => ({ name, dir: join(top, name.toLowerCase()) }));
  for (const f of folders) await mkdir(f.dir, { mode: 0o755 });
  const clock = { t: T0 };
  const log = [];
  const papers = createPapers({ folders, check, minReadMs, now: () => clock.t, log: l => log.push(l), ...over });
  // `ago` is minutes before T0.
  const put = async (path, text, ago = 60) => {
    const p = join(top, path);
    await writeFile(p, text, { mode: 0o644 });
    await utimes(p, (T0 - ago * 60e3) / 1000, (T0 - ago * 60e3) / 1000);
    return p;
  };
  return { top, folders, papers, clock, log, put };
}

test('config: no block is off and quiet; each folder is its own; a bad entry costs only itself and is never quoted', () => {
  for (const config of [{}, { papers: null }, null]) assert.deepEqual(readPapersConfig(config), { folders: [], problems: [] });
  const good = [{ name: 'Plans', dir: '/x/plans' }, { name: 'Reports', dir: '/x/reports/' }];
  assert.deepEqual(readPapersConfig({ papers: { folders: good } }), { folders: [{ name: 'Plans', dir: '/x/plans' }, { name: 'Reports', dir: '/x/reports/' }], problems: [] });
  assert.equal(readPapersConfig({ papers: { folders: good.slice(0, 1) } }).folders.length, 1, 'leave one out and it is not read');
  assert.deepEqual(readPapersConfig({ papers: { folders: [] } }), { folders: [], problems: [] });
  for (const papers of ['MARKER', [], { folders: 'MARKER' }, {}]) { const r = readPapersConfig({ papers }); assert.deepEqual([r.folders, r.problems.length], [[], 1]); }
  const bad = ['MARKER', null, { name: 'MARKER' }, { name: 'MARKER', dir: 'MARKER/rel' }, { name: 'MARKER', dir: '~/x' }, { name: '', dir: '/MARKER' }, { name: '<b>', dir: '/MARKER' }, { name: 'M'.repeat(25), dir: '/MARKER' }, { name: 'A\nB', dir: '/MARKER' }, { name: 'plans', dir: '/MARKER' }, { name: 'Again', dir: '/x/./plans' }];
  const r = readPapersConfig({ papers: { folders: [good[0], ...bad, good[1]] } });
  assert.deepEqual(r.folders.map(f => f.name), ['Plans', 'Reports']);
  assert.equal(r.problems.length, bad.length);
  assert.ok(!r.problems.join().includes('MARKER') && !r.problems.join().includes('/x'));
  const many = readPapersConfig({ papers: { folders: Array.from({ length: FOLDERS_MAX + 2 }, (_, i) => ({ name: `F${i}`, dir: `/x/${i}` })) } });
  assert.deepEqual([many.folders.length, many.problems.length], [FOLDERS_MAX, 2]);
});

test('the title is the heading a paper opens with, else its file name in words', () => {
  assert.equal(nameTitle('2026-05-04-garden_plan-two.md'), 'Garden plan two');
  assert.equal(nameTitle('notes.md'), 'Notes');
  assert.equal(nameTitle('2026-05-04.md'), '2026-05-04');
  assert.equal(nameTitle('---.md'), '---');
  // A routine's file, named for its day.
  for (const [name, title] of [
    ['brief-2026-05-04.md', 'Morning brief, Mon May 4'], ['digest-2026-12-21.md', 'Weekly digest, Mon Dec 21'], ['soil_scout-2026-01-31.md', 'Soil scout, Sat Jan 31'],
    ['2026-05-04-two-days-2026-05-05.md', 'Two days, Tue May 5'], ['constructor-2026-05-04.md', 'Constructor, Mon May 4'],
    ['brief-2026-02-30.md', 'Brief 2026 02 30'], ['brief-2026-13-01.md', 'Brief 2026 13 01'], ['brief-2026-05-04-late.md', 'Brief 2026 05 04 late'], ['brief-12026-05-04.md', 'Brief 12026 05 04'], ['brief.md', 'Brief']
  ]) assert.equal(nameTitle(name), title);
  assert.equal(headingOf('# The **plan** ##\n\nWords'), 'The **plan**');
  assert.equal(headingOf('\uFEFF\n\n## Second level\n'), 'Second level');
  assert.equal(headingOf('---\ntitle: x\n---\n\n# After front matter'), 'After front matter');
  for (const text of ['', 'Words first\n\n# Later', '#tag', '# ', '#', '```\n# not one\n```']) assert.equal(headingOf(text), null, text);
  assert.ok([...headingOf(`# ${'t'.repeat(5000)}`)].length < TITLE_MAX + 40);
  assert.equal(headingOf(`# A ${String.fromCodePoint(0x202e)}title`), 'A ⟦U+202E⟧title');
});

test('newest first across the folders, .md at the top only, with no text and no path', async t => {
  const m = await make(t);
  await m.put('plans/2026-05-01-old.md', '# An old plan\n\nPRIVATE words', 500);
  await m.put('reports/new.md', 'No heading, PRIVATE words', 5);
  await m.put('plans/mid.md', '# A middle plan', 50);
  for (const other of ['plans/x.txt', 'plans/x.MD', 'plans/.hidden.md', 'plans/x.md.bak', 'plans/md']) await m.put(other, '# Not listed', 1);
  await mkdir(join(m.top, 'plans', 'inner'));
  await m.put('plans/inner/deep.md', '# Not listed', 1);
  const got = await m.papers.list();
  assert.deepEqual(got.papers.map(p => [p.title, p.folder, p.name, p.state, (T0 - p.at) / 60e3]), [['New', 'Reports', 'new.md', 'ok', 5], ['A middle plan', 'Plans', 'mid.md', 'ok', 50], ['An old plan', 'Plans', '2026-05-01-old.md', 'ok', 500]]);
  assert.deepEqual(got.folders, [{ name: 'Plans', last: 'plans', status: 'ok', unreadable: 0, more: 0 }, { name: 'Reports', last: 'reports', status: 'ok', unreadable: 0, more: 0 }]);
  assert.deepEqual(Object.keys(got.papers[0]).sort(), ['at', 'folder', 'id', 'name', 'size', 'state', 'title']);
  const sent = JSON.stringify(got);
  assert.ok(!sent.includes('PRIVATE') && !sent.includes(m.top) && !sent.includes('Not listed'));
  assert.deepEqual(await createPapers().list(), { status: 'off', folders: [], papers: [] });
});

test('a folder says the last part of its path and nothing above it; one shaped like a key says none', async () => {
  const lasts = async (...dirs) => (await createPapers({ folders: dirs.map((dir, i) => ({ name: `F${i}`, dir })), log: () => {} }).list());
  const got = await lasts('/PRIVATE/state/designs', '/PRIVATE/notes/', '/PRIVATE/other/designs', `/PRIVATE/${KEYISH}`, '/PRIVATE/a\u202Eb');
  assert.deepEqual(got.folders.map(f => f.last), ['designs', 'notes', 'designs', null, 'a⟦U+202E⟧b']);
  assert.ok(!/PRIVATE|state|other|ghp_|\//.test(JSON.stringify(got)));
});

test('one is read by its id alone; no path, name or old id opens anything', async t => {
  const m = await make(t);
  const path = await m.put('plans/a.md', '# A plan\n\nWords.');
  await m.put('outside.md', 'OUTSIDE');
  const [{ id }] = (await m.papers.list()).papers;
  assert.match(id, PAPER_ID);
  assert.deepEqual([(await m.papers.get(id)).text, (await m.papers.get(id)).title], ['# A plan\n\nWords.', 'A plan']);
  for (const bad of ['', 'a.md', 'plans/a.md', '../outside.md', '..%2foutside.md', path, id.toUpperCase(), `${id}\n`, `${id}/`, 'f'.repeat(16), null, 7, {}, [id]]) assert.equal(await m.papers.get(bad), null, String(bad));
  await appendFile(path, '\nMore.');
  assert.equal((await m.papers.list()).papers[0].id, id, 'the same id after an edit');
  assert.match((await m.papers.get(id)).text, /More\.$/);
  await rm(path);
  assert.equal(await m.papers.get(id), null);
  // Listed a moment ago and gone since, inside the shared answer.
  const c = await make(t, { minReadMs: 5000 });
  const gone = await c.put('plans/b.md', 'x');
  const listed = (await c.papers.list()).papers[0].id;
  await rm(gone);
  assert.equal(await c.papers.get(listed), null);
});

test('text shaped like a key: listed by its file name, never opened, and nothing of it sent', async t => {
  const m = await make(t, { minReadMs: 5000 });
  await m.put('reports/2026-05-02-access-notes.md', `# About ${KEYISH}\n\nWords`);
  await m.put(`reports/${KEYISH}.md`, 'Plain words', 70);
  await m.put('plans/topic.md', `# Pushes\n\n${FAKES['an ntfy topic address'][0]}`, 90);
  const turns = await m.put('plans/later.md', '# Later\n\nPlain', 80);
  const { papers } = await m.papers.list();
  assert.deepEqual(papers.map(p => [p.title, p.name, p.state]), [['Access notes', '2026-05-02-access-notes.md', 'withheld'], ['A file whose name looks like a key', null, 'withheld'], ['Later', 'later.md', 'ok'], ['Topic', 'topic.md', 'withheld']]);
  const opened = await Promise.all(papers.slice(0, 2).map(p => m.papers.get(p.id)));
  assert.deepEqual(opened.map(p => [p.state, p.text]), [['withheld', null], ['withheld', null]]);
  assert.ok(!JSON.stringify([papers, opened]).includes('ghp_'));
  // A key written into it after the list was made is seen as it is opened.
  await writeFile(turns, `# Now ${KEYISH}`);
  const now = await m.papers.get(papers[2].id);
  assert.deepEqual([now.state, now.text, now.title], ['withheld', null, 'Later']);
});

// Keys made up here, each put together as the test runs so that no line of this file is one.
const run = (n, of = 'aB3dE5gH') => of.repeat(Math.ceil(n / of.length)).slice(0, n);
const FAKES = {
  'a Cloudflare token': ['cfut_', 'cfat_', 'cfk_', 'cfoat_', 'cfast_'].map(p => p + run(45, 'aB3-d_5')),
  'a Discord bot token': [23, 24, 26].map(n => `${'MNO'[n % 3]}${run(n - 1, 'TIzNDU2')}.${run(6, 'Ga-b_9')}.${run(27, 'x-Y_z9')}`),
  'a Discord webhook': ['discord.com/api/v10/webhooks/', 'discordapp.com/api/webhooks/'].map(p => `https://${p}123456789012345678/${run(60)}`),
  'an ntfy topic address': ['https://ntfy.sh/', 'http://ntfy.sh/', 'curl -d hi ntfy.sh/', 'NTFY.sh/'].map(p => `${p}garden-${run(6)}`),
  'a signed web token': [`eyJ${run(30)}.eyJ${run(80)}.${run(43, 'a_B-3')}`, `eyJ${run(200)}.eyJ${run(30_000)}.${run(683)}`],
  'a Google key': [`AIza${run(35, 'aB3-d_5')}`, `ya29.${run(60, 'a0-A_')}`],
  'an npm token': [`npm_${run(36)}`],
  'a GitLab token': [`glpat-${run(20, 'a-B_3')}`],
  'a Stripe key': [`sk_live_${run(24)}`, `rk_live_${run(99)}`],
  'an OpenAI-style key': [`sk-proj-${run(40)}`, `sk-or-v1-${run(64, '0a1b2c')}`, `sk-svcacct-${run(20, 'a-B_3')}`, `sk-${run(48)}`],
  'a GitHub token': ['ghp_', 'gho_', 'ghs_', 'github_pat_'].map(p => `x_${p}${run(36)}`),
  'a Tailscale key': [`tskey-auth-${run(8)}-${run(24)}`, `tskey-client-${run(14)}-${run(24)}`],
  'a Slack token': [`xoxb-${run(24)}`],
  'a bearer token': [`Authorization: Bearer ${run(40)}`],
  'an AWS access key': [`xAKIA${run(16, 'A2B3')}x`],
  'a private key block': ['', 'OPENSSH ', 'EC '].map(k => `-----BEGIN ${k}PRIVATE ${'KEY'}-----`).concat(`-----BEGIN PGP PRIVATE ${'KEY'} BLOCK-----`)
};

test('the shapes a file is checked for: each kind alone, in a sentence, a link or a line of code', () => {
  for (const [name, keys] of Object.entries(FAKES)) for (const key of keys) {
    for (const text of [key, `The key is ${key}, turned off since.`, `\`KEY=${key}\``, `"${key}"`, `| a | ${key} |`, `(${key})`]) assert.deepEqual(fileSecretShapes(text).filter(n => n !== name), [], name);
    assert.deepEqual(fileSecretShapes(`Words "${key}" words`), [name]);
  }
  // The chat's check is shorter: these kinds are the files' alone (Cloudflare's: tunnel-secret.test.mjs).
  for (const name of ['an ntfy topic address', 'a signed web token', 'a Google key']) assert.deepEqual(secretShapes(FAKES[name][0]), []);
  assert.deepEqual(secretShapes(`sk-proj-${run(40, 'aB-3')}`), []);
});

test('what a plan or a report is full of is no key: hashes, ids, file names, addresses, a key\'s name alone', () => {
  const hex = n => run(n, '0a1b2c3d4e5f6789');
  for (const text of [
    hex(40), hex(64), `sha256:${hex(64)}`, `sha512-${run(86, 'aB3+/dE')}==`, `tree ${hex(40)}`, '7584596d', '123e4567-e89b-42d3-a456-426614174000',
    'toolu_01AbCdEfGhIjKlMnOpQrStUv', 'https://claude.ai/code/session_01AbCdEfGhIjKlMnOpQrStUv', '2026-05-04-the-north-garden-plan-and-its-beds.md',
    `${run(30)}.report.${run(30)}`, ['one-long-file-name-for-the-beds', 'backup', 'another-long-name-for-the-beds'].join('.'), 'Module.object.a-long-name-with-many-parts-in-it', 'My.secret.notes',
    'risk-based-review-of-the-garden-plan', 'task-0123456789-0123456789-0123456789', 'sk-short', 'a sk-… key', 'cfut_ (a user token)', 'glpat-', 'npm_config_cache', 'npm_package_version_of_the_garden_page',
    'https://docs.ntfy.sh/subscribe/phone/', 'https://ntfy.sh/docs/', 'ntfy.sh/<topic>', 'https://ntfy.sh', 'eyJ is how one starts', `eyJ${run(40)}`, 'sk_live_', 'sk_test_garden',
    'AIza', 'ya29.', 'BEGIN [A-Z ]{0,40}PRIVATE KEY', `the "BEGIN PRIVATE ${'KEY'}" line`, 'discord.com/api/webhooks/<id>/<token>', 'https://discord.com/channels/123456789012345678/123456789012345678', 'xoxb', 'tskey-auth-…', 'AKIA…'
  ]) assert.deepEqual(fileSecretShapes(text), [], text);
});

test('no text of a paper\'s size is slow to check', () => {
  const fill = s => s.repeat(Math.ceil(FILE_MAX / s.length)).slice(0, FILE_MAX);
  for (const s of ['a', '-', 'A', 'M', ' ', '-M', '.M', 'eyJ', '-eyJ', '-eyJaaaaaaaaaa.', `-eyJaaaaaaaaaa.eyJ${'-eyJa'.repeat(4000)}`, `${'-eyJ'.repeat(60)}.`, 'sk-', ' sk-a', 'cfk_', ' cfut_a', 'AIza', 'ya29.', 'npm_', 'ntfy.sh/', '-----BEGIN ', '-----BEGIN A', 'BEGIN ', 'PRIVATE KEY ', 'tskey-a-', 'tskey-', 'discord.com/api/webhooks/1', 'gh', 'ghp_', 'xoxb-', 'Bearer ', 'glpat-', 'MTIzNDU2MTIzNDU2MTIzNDU2.aaaaaa.']) {
    const text = fill(s);
    const t = performance.now();
    fileSecretShapes(text);
    assert.ok(performance.now() - t < 1000, `${s.slice(0, 20)} took ${Math.round(performance.now() - t)} ms`);
  }
});

test('an opened file says how many of its characters show as nothing, and its text goes out as it is', async t => {
  const m = await make(t);
  const c = String.fromCodePoint;
  const text = `# Seeds\r\n\tOne${c(0x200b)} two${c(0x202e)} ${c(0x1f468, 0x200d, 0x1f33e)} ${c(0x2764, 0xfe0f)}\n`;
  await m.put('plans/hidden.md', `\uFEFF${text}`, 1);
  await m.put('plans/plain.md', '# Plain\n\nWords', 2);
  await m.put('plans/key.md', `${KEYISH}${c(0x200b)}`, 3);
  const { papers } = await m.papers.list();
  assert.ok(papers.every(p => !('hidden' in p)));
  const [hidden, plain, key] = await Promise.all(papers.map(p => m.papers.get(p.id)));
  assert.deepEqual([hidden.hidden, hidden.text], [2, text], 'line ends, tabs, an emoji\'s own parts and the mark a file may open with are none');
  assert.equal(plain.hidden, 0);
  assert.ok(key.state === 'withheld' && !('hidden' in key), 'nothing is said of a text not opened');
});

test('one over the limit is listed and not opened, also when it grew after the list', async t => {
  const m = await make(t, { minReadMs: 5000 });
  await m.put('plans/big.md', 'x'.repeat(FILE_MAX + 1), 10);
  const grows = await m.put('plans/full.md', 'x'.repeat(FILE_MAX), 20);
  const { papers } = await m.papers.list();
  assert.deepEqual(papers.map(p => [p.title, p.state]), [['Big', 'long'], ['Full', 'ok']]);
  assert.deepEqual([(await m.papers.get(papers[0].id)).text, (await m.papers.get(papers[1].id)).text.length], [null, FILE_MAX]);
  await appendFile(grows, 'x');
  assert.deepEqual([(await m.papers.get(papers[1].id)).state, (await m.papers.get(papers[1].id)).text], ['long', null]);
});

test('a link, a hard link, a pipe, a folder or a file others can write is counted and never read; nothing hangs', async t => {
  const m = await make(t);
  const real = await m.put('secret.md', '# OUTSIDE');
  await m.put('plans/good.md', '# Good');
  await symlink(real, join(m.top, 'plans/a-link.md'));
  await symlink(join(m.top, 'nowhere'), join(m.top, 'plans/b-dangling.md'));
  await link(real, join(m.top, 'plans/c-hard.md'));
  execFileSync('/usr/bin/mkfifo', [join(m.top, 'plans/d-pipe.md')]);
  await mkdir(join(m.top, 'plans/e-folder.md'));
  await chmod(await m.put('plans/f-loose.md', '# Loose'), 0o666);
  const got = await m.papers.list();
  assert.deepEqual(got.papers.map(p => p.title), ['Good']);
  assert.equal(got.folders[0].unreadable, 6);
  // Swapped for a link after the list was made: the id opens nothing.
  const s = await make(t, { minReadMs: 5000 });
  const p = await s.put('plans/x.md', '# X');
  const [{ id }] = (await s.papers.list()).papers;
  await rename(p, `${p}.old`);
  await symlink(real, p);
  assert.equal(await s.papers.get(id), null);
});

test('own-file: what fails is closed again and named; a file is read whole or not at all', async t => {
  const m = await make(t);
  const p = await m.put('plans/a.md', 'word');
  assert.equal((await readOwnFile(p, { max: 4 })).raw, 'word');
  assert.equal(await readOwnFile(p, { max: 3 }), 'long');
  assert.equal(await readOwnFile(`${p}x`, { max: 4 }), 'missing');
  assert.equal(await readOwnFile(p, { uid: process.getuid() + 1, max: 4 }), 'unreadable');
  await chmod(p, 0o000);
  assert.equal(await openOwnFile(p), 'unreadable');
  await chmod(p, 0o644);
  execFileSync('/usr/bin/mkfifo', ['-m', '644', join(m.top, 'pipe')]);
  assert.equal(await openOwnFile(join(m.top, 'pipe')), 'unreadable');
  // Far more failures than a process may have files open: none is left open.
  for (let i = 0; i < 3000; i++) assert.equal(await openOwnFile(m.top), 'unreadable');
  const { fh, st } = await openOwnFile(p);
  assert.equal(st.size, 4);
  await fh.close();
});

test('a folder that is missing or fails the rule lists nothing, says so once, and leaves the others', async t => {
  let bad = 'is writable by others';
  const m = await make(t, { check: async p => (p.endsWith('reports') && bad ? { real: null, problem: bad } : anyFolder(p)) });
  await m.put('plans/a.md', '# A');
  await m.put('reports/b.md', '# B');
  for (let i = 0; i < 3; i++) assert.deepEqual((await m.papers.list()).folders.map(f => f.status), ['ok', 'refused']);
  assert.deepEqual((await m.papers.list()).papers.map(p => p.title), ['A']);
  assert.deepEqual(m.log, ['papers: the Reports folder is writable by others; none of its files are listed']);
  bad = null;
  assert.equal((await m.papers.list()).papers.length, 2);
  bad = 'is writable by others';
  await m.papers.list();
  assert.equal(m.log.length, 2, 'the same problem come back is said again');
  bad = null;
  await rm(join(m.top, 'reports'), { recursive: true });
  assert.deepEqual((await m.papers.list()).folders[1], { name: 'Reports', last: 'reports', status: 'missing', unreadable: 0, more: 0 });
  assert.equal(m.log.length, 3);
  assert.ok(!m.log.join().includes(m.top));
});

test('only the newest of a full folder are listed, the rest counted; a time ahead of the clock is now', async t => {
  const m = await make(t, { names: ['Plans'] });
  for (let i = 0; i < PER_FOLDER + 3; i++) await m.put(`plans/n${i}.md`, 'x', i - 1);
  const got = await m.papers.list();
  assert.equal(got.papers.length, PER_FOLDER);
  assert.equal(got.folders[0].more, 3);
  assert.deepEqual([got.papers[0].title, got.papers[0].at], ['N0', T0]);
  assert.ok(!got.papers.some(p => p.title === `N${PER_FOLDER + 2}`));
});

test('one list serves a burst, a file is read again only when it changed, and a clock set back asks again', async t => {
  let lists = 0;
  const { readdir } = await import('node:fs/promises');
  const m = await make(t, { names: ['Plans'], minReadMs: 5000, list: d => { lists++; return readdir(d); } });
  const p = await m.put('plans/a.md', '# One');
  await Promise.all([m.papers.list(), m.papers.list(), m.papers.list()]);
  await m.papers.list();
  assert.equal(lists, 1);
  await writeFile(p, '# Two');
  assert.equal((await m.papers.list()).papers[0].title, 'One');
  m.clock.t += 5000;
  assert.equal((await m.papers.list()).papers[0].title, 'Two');
  m.clock.t -= 3600e3;
  await m.papers.list();
  assert.equal(lists, 3);
});

// ---- the route ----

const VIEW = { status: 'ok', folders: [], papers: [] };
const ONE = { id: 'a'.repeat(16), text: 'A <b>bold</b> claim' };
async function env(t, { devices = true, login = null, papers = { list: async () => VIEW, get: async id => (id === ONE.id ? ONE : null) }, log = () => {} } = {}) {
  const e = await makeChatEnv();
  const routes = createPapersRoutes({ papers, devices: devices ? e.devices : null, login, log });
  e.extra.push(async (req, res) => (routes.owns(new URL(req.url, 'http://x').pathname) ? (await routes.handler(req, res), true) : false));
  t.after(() => e.close());
  return e;
}

test('the route: a paired device reads the list and one paper, uncached, as JSON; an unknown id is 404', async t => {
  const e = await env(t);
  const { cookie } = await e.pair('Test phone');
  for (const [path, body] of [[PAPERS_PATH, VIEW], [`${PAPERS_PATH}/${ONE.id}`, ONE]]) {
    const r = await e.call({ path, headers: { cookie } });
    assert.deepEqual([r.status, r.json, r.headers['cache-control'], r.headers['x-content-type-options']], [200, body, 'no-store', 'nosniff']);
    assert.match(r.headers['content-type'], /^application\/json/);
  }
  for (const rest of ['/', '/x', `/${ONE.id}/`, `/${ONE.id}/text`, '/..%2f..%2fetc%2fpasswd', '/%00']) {
    const r = await e.call({ path: `${PAPERS_PATH}${rest}`, headers: { cookie } });
    assert.deepEqual([r.status, r.json.error, r.headers['cache-control']], [404, 'no such file', 'no-store'], rest);
  }
});

test('the route: anyone else is refused before anything is read, for the list and for one paper; GET only', async t => {
  let reads = 0;
  const count = async () => { reads++; return VIEW; };
  const e = await env(t, { login: 'owner@example.com', papers: { list: count, get: count } });
  const { cookie } = await e.pair('Test phone');
  const owner = { 'x-forwarded-for': '100.64.0.9', 'tailscale-user-login': 'owner@example.com' };
  for (const path of [PAPERS_PATH, `${PAPERS_PATH}/${ONE.id}`]) {
    for (const [headers, status] of [[owner, 401], [{ ...owner, cookie: '__Host-jos=forged' }, 401], [{ ...owner, 'tailscale-user-login': 'someone@example.com', cookie }, 403], [{ cookie }, 403]]) assert.equal((await e.call({ path, headers })).status, status);
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) assert.equal((await e.call({ method, path, headers: { ...owner, cookie }, body: {} })).status, 405, method);
  }
  assert.equal(reads, 0);
  assert.equal((await e.call({ path: PAPERS_PATH, headers: { ...owner, cookie } })).status, 200);
  const off = await env(t, { devices: false });
  assert.equal((await off.call({ path: PAPERS_PATH })).status, 401, 'with the chat off there are no devices');
  const routes = createPapersRoutes({ papers: {} });
  assert.deepEqual(['/api/papers', '/api/papers/x', '/api/papersx', '/api/paper'].map(routes.owns), [true, true, false, false]);
});

test('the route: a read that throws is a 500 with fixed words, in the answer and the log', async t => {
  const said = [];
  const boom = async () => { throw new Error('/private/reports boom'); };
  const e = await env(t, { papers: { list: boom, get: boom }, log: (...a) => said.push(a.join(' ')) });
  const { cookie } = await e.pair('Test phone');
  for (const path of [PAPERS_PATH, `${PAPERS_PATH}/${ONE.id}`]) {
    const r = await e.call({ path, headers: { cookie } });
    assert.equal(r.status, 500);
    assert.ok(!/private|boom/.test(r.text + said.join()));
  }
  assert.equal(said.length, 2);
});

test('server.mjs: made from config beside the Feed, with its devices and login, and never in the dashboard', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  const from = src.indexOf('const papersSettings = readPapersConfig(config);');
  assert.ok(from > src.indexOf('  chatDevicesForFeed = chatDevices;') && src.includes('  chatDevicesForFeed = chatDevices;'), 'after the chat has its devices');
  const made = src.slice(from, src.indexOf('boardPageWriter = deviceReadGuard(', from));
  assert.match(made, /const papers = createPapers\(\{ folders: papersSettings\.folders \}\);\nconst papersRoutes = createPapersRoutes\(\{\n {2}papers,\n {2}devices: chatDevicesForFeed,\n {2}login: chatSettings\.on \? chatSettings\.login : null\n\}\);/);
  const routed = src.indexOf("if (papersRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return papersRoutes.handler(req, res);");
  assert.ok(routed > 0 && routed < src.indexOf("if (req.url.startsWith('/api/')) return api(req, res);"), 'before the open routes');
  assert.ok(!/papers/i.test(JSON.stringify(pageConfig({ papers: { folders: [{ name: 'Reports', dir: '/x' }] } }, null))));
  assert.ok(!/papers/i.test(await readFile(new URL('../routes.mjs', import.meta.url), 'utf8')));
  // The three readers of other programs' files share one rule.
  for (const f of ['feed', 'review-queue', 'papers']) {
    const lib = await readFile(new URL(`../lib/${f}.mjs`, import.meta.url), 'utf8');
    assert.ok(/from '\.\/own-file\.mjs'/.test(lib) && !/O_NOFOLLOW/.test(lib), f);
  }
  assert.ok(existsSync(new URL('../lib/own-file.mjs', import.meta.url)));
});
