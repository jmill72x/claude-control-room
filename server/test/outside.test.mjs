// "Outside the setup" (lib/outside.mjs; docs/readme/outside-the-setup.md): the folder and the files
// other projects leave there. Every folder is this test's own, and every project is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, symlink, link, chmod, stat, rename, readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOutside, prepareOutside, outsideOf, jobsGone, FILES_MAX, FILE_MAX, LINES_MAX, TEXT_MAX, HOURS_MAX, SILENT_MS, AHEAD_MS } from '../lib/outside.mjs';
import { readOwnFile } from '../lib/own-file.mjs';

const NOW = 1_780_000_000_000;
const HOUR = 3600e3;
const OWNERS = { Garden: 'fern', Shed: 'moss', Pond: 'fern' };
const file = (more = {}) => ({ v: 1, area: 'Garden', at: NOW - HOUR, goodForHours: 48, lines: [{ text: 'Twelve beds are dug.' }], ...more });

async function place(t, opts = {}) {
  const top = await mkdtemp(join(tmpdir(), 'outside-'));
  t.after(() => rm(top, { recursive: true, force: true }));
  const dir = join(top, 'outside');
  assert.equal(await prepareOutside(dir), null);
  const said = [];
  const w = { top, dir, said, now: NOW };
  w.outside = createOutside({ dir, tagOwners: OWNERS, now: () => w.now, log: l => said.push(l), ...opts });
  w.put = async (name, value, mode = 0o600) => { await writeFile(join(dir, name), typeof value === 'string' ? value : JSON.stringify(value), { mode }); await chmod(join(dir, name), mode); };
  w.areas = async () => (await w.outside.read()).rows.map(r => r.area);
  return w;
}

// ---- the folder ----

test('the folder is made 0700, and one that is there is left as it is', async t => {
  const w = await place(t);
  assert.equal((await stat(w.dir)).mode & 0o777, 0o700);
  await w.put('garden.json', file());
  assert.equal(await prepareOutside(w.dir), null);
  assert.deepEqual(await readdir(w.dir), ['garden.json']);
});

test('a folder that is a link, a file, another user\'s or open to others is refused, and never put right', async t => {
  const w = await place(t);
  await w.put('garden.json', file());
  const real = join(w.top, 'elsewhere');
  await mkdir(real, { mode: 0o700 });
  await symlink(w.dir, join(w.top, 'linked'));
  await symlink(join(w.top, 'nowhere'), join(w.top, 'dangling'));
  await writeFile(join(w.top, 'plain'), '');
  const at = (dir, more = {}) => createOutside({ dir, tagOwners: OWNERS, now: () => NOW, log: l => w.said.push(l), ...more });
  for (const [name, why] of [['linked', 'is a link'], ['dangling', 'is a link'], ['plain', 'is not a folder']]) {
    assert.equal(await prepareOutside(join(w.top, name)), why);
    assert.deepEqual(await at(join(w.top, name)).read(), { status: 'refused', rows: [] }, name);
  }
  assert.deepEqual((await readdir(w.top)).includes('nowhere'), false, 'nothing is made through a link');
  assert.equal(await prepareOutside(w.dir, { uid: process.getuid() + 1 }), 'is not owned by the user this server runs as');
  assert.deepEqual(await at(w.dir, { uid: process.getuid() + 1 }).read(), { status: 'refused', rows: [] });
  for (const mode of [0o750, 0o701, 0o720, 0o777]) {
    await chmod(w.dir, mode);
    assert.equal(await prepareOutside(w.dir), 'can be opened by other users', mode.toString(8));
    assert.equal((await stat(w.dir)).mode & 0o777, mode, 'left as it was');
    assert.deepEqual(await w.outside.read(), { status: 'refused', rows: [] });
  }
  await chmod(w.dir, 0o700);
  assert.deepEqual(await w.areas(), ['Garden'], 'judged at each read');
  assert.equal(await prepareOutside(join(w.top, 'no', 'parent')), 'could not be made (ENOENT)');
});

test('a folder that passes and can\'t be listed is refused, said once, and read again once it can', async t => {
  const w = await place(t);
  await w.put('garden.json', file());
  for (const mode of [0o300, 0o000]) {
    w.said.length = 0;
    await chmod(w.dir, mode);
    for (let i = 0; i < 3; i++) assert.deepEqual(await w.outside.read(), { status: 'refused', rows: [] });
    assert.deepEqual(w.said, ['outside: the folder could not be listed (EACCES); no project\'s own words on the page']);
    await chmod(w.dir, 0o700);
    assert.deepEqual(await w.areas(), ['Garden']);
  }
});

test('no folder is no words, said once', async t => {
  const w = await place(t);
  await rm(w.dir, { recursive: true });
  for (let i = 0; i < 3; i++) assert.deepEqual(await w.outside.read(), { status: 'missing', rows: [] });
  assert.equal(w.said.length, 1);
});

// ---- the files ----

test('a whole file is its area, its owner, its time and its lines, and nothing more', async t => {
  const w = await place(t);
  await w.put('g.json', file({ secret: 'not sent', lines: [{ text: ' Twelve beds are dug. ', to: 'posts', note: 'nor this' }, { text: 'Tell me what to plant.', to: 'chat' }, { text: 'Rain on Friday.' }] }));
  assert.deepEqual(await w.outside.read(), {
    status: 'ok',
    rows: [{ area: 'Garden', owner: 'fern', at: NOW - HOUR, state: 'ok', lines: [{ text: 'Twelve beds are dug.', to: 'posts' }, { text: 'Tell me what to plant.', to: 'chat' }, { text: 'Rain on Friday.', to: null }] }]
  });
  assert.deepEqual(w.said, []);
});

test('markup is only characters: it is sent as it stands', async t => {
  const w = await place(t);
  const text = '<b>Dug</b> [here](https://x.example.com) & **done**';
  await w.put('g.json', file({ lines: [{ text }] }));
  assert.equal((await w.outside.read()).rows[0].lines[0].text, text);
});

test('a file wrong in any one field is left out whole, with one line that quotes nothing', async t => {
  const line = { text: 'Zebra words.' };
  const bad = {
    'not JSON': '{"v":1,', 'a list': '[]', 'null': 'null', 'no version': file({ v: undefined }), 'another version': file({ v: 2 }), 'a version in words': file({ v: '1' }),
    'nobody\'s area': file({ area: 'Zebra' }), 'an area in other letters': file({ area: 'garden' }), 'a name every object has': file({ area: 'constructor' }), 'no area': file({ area: undefined }), 'an area that is a list': file({ area: ['Garden'] }),
    'no time': file({ at: undefined }), 'a time in words': file({ at: '2026-05-13' }), 'a time of nothing': file({ at: 0 }), 'a time in the future': file({ at: NOW + AHEAD_MS + 1 }),
    'no hours': file({ goodForHours: undefined }), 'hours of nothing': file({ goodForHours: 0 }), 'hours below nothing': file({ goodForHours: -1 }), 'hours in words': file({ goodForHours: '48' }), 'too many hours': file({ goodForHours: HOURS_MAX + 1 }),
    'no lines': file({ lines: undefined }), 'an empty list': file({ lines: [] }), 'four lines': file({ lines: [line, line, line, line] }), 'one line that is text': file({ lines: ['Zebra words.'] }),
    'a second line that is wrong': file({ lines: [line, { text: 7 }] }), 'an empty line': file({ lines: [{ text: '  ' }] }), '101 characters': file({ lines: [{ text: 'z'.repeat(TEXT_MAX + 1) }] }),
    'a hidden character': file({ lines: [{ text: 'Zeb\u200bra' }] }), 'a turned direction': file({ lines: [{ text: 'Zeb\u202era' }] }), 'a line break': file({ lines: [{ text: 'Zebra\nwords' }] }), 'a space that is not one': file({ lines: [{ text: 'Zebra\u00a0words' }] }),
    'a place nobody knows': file({ lines: [{ text: 'Zebra words.', to: 'https://x.example.com' }] }), 'a place that is null': file({ lines: [{ text: 'Zebra words.', to: null }] }),
    'too long a file': JSON.stringify(file()) + ' '.repeat(FILE_MAX)
  };
  for (const [name, value] of Object.entries(bad)) {
    const w = await place(t);
    await w.put('zebra.json', value);
    await w.put('ok.json', file({ area: 'Shed' }));
    for (let i = 0; i < 2; i++) assert.deepEqual(await w.areas(), ['Shed'], name);
    assert.equal(w.said.length, 1, `${name}: said once`);
    assert.match(w.said[0], /^outside: a project's file is left out: /, name);
    assert.doesNotMatch(w.said[0], /zebra|zzz|garden|constructor|x\.example|outside-/i, name);
  }
});

test('a stack of accent marks is refused, and accented names pass, whichever way they are written', async t => {
  const w = await place(t);
  const text = async s => { await w.put('g.json', file({ lines: [{ text: s }] })); return (await w.outside.read()).rows[0]?.lines[0].text ?? null; };
  for (const s of ['a\u0301\u0301\u0301', `Zebra ${'e' + '\u0300'.repeat(99 - 6)}`, 'o\u0302\u0301\u0323 and more']) assert.equal(await text(s), null);
  for (const name of ['José Núñez', 'Zoë Müller', 'Łukasz Żółć', 'Nguyễn Thị Hằng', 'Ångström', 'Ελένη Παπαδοπούλου', 'नमस्ते', 'שָׁלוֹם']) {
    for (const form of ['NFC', 'NFD']) assert.equal(await text(name.normalize(form)), name.normalize(form), `${name} ${form}`);
  }
});

test('the limits themselves are allowed: 100 characters, three lines, 4 KB, a moment ahead', async t => {
  const w = await place(t);
  const wide = '\u{1F331}'.repeat(TEXT_MAX); // one character each, two in UTF-16
  const o = file({ at: NOW + AHEAD_MS, goodForHours: HOURS_MAX, lines: Array.from({ length: LINES_MAX }, () => ({ text: wide })) });
  const raw = JSON.stringify(o);
  await w.put('g.json', raw + ' '.repeat(FILE_MAX - Buffer.byteLength(raw)));
  assert.equal((await stat(join(w.dir, 'g.json'))).size, FILE_MAX);
  assert.deepEqual(await w.areas(), ['Garden']);
});

test('only a plain file of this user\'s alone is read: no link, no second name, no FIFO, no folder, nothing others may write', async t => {
  const w = await place(t);
  await writeFile(join(w.top, 'out.json'), JSON.stringify(file()), { mode: 0o600 });
  await symlink(join(w.top, 'out.json'), join(w.dir, 'link.json'));
  await link(join(w.top, 'out.json'), join(w.dir, 'second.json'));
  execFileSync('/usr/bin/mkfifo', [join(w.dir, 'fifo.json')]);
  await mkdir(join(w.dir, 'folder.json'));
  await w.put('loose.json', file(), 0o620);
  await w.put('looser.json', file(), 0o602);
  assert.deepEqual(await w.areas(), []);
  assert.equal(w.said.length, 6);
  // 0644 is what a writer with no care for modes leaves: the folder is what keeps others out.
  await w.put('plain.json', file(), 0o644);
  assert.deepEqual(await w.areas(), ['Garden']);
});

test('a file of another user\'s is left out', async t => {
  const asked = [];
  const w = await place(t, { readFile: (path, o) => { asked.push(o); return readOwnFile(path, { ...o, uid: o.uid + 1 }); } });
  await w.put('g.json', file());
  assert.deepEqual(await w.areas(), []);
  assert.deepEqual(asked, [{ uid: process.getuid(), max: FILE_MAX }]);
});

test('eight files at most, and a file still being written is no file', async t => {
  const owners = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`Bed ${i}`, 'fern']));
  const w = await place(t, { tagOwners: owners });
  for (let i = 0; i < 9; i++) await w.put(`bed-${i}.json`, file({ area: `Bed ${i}` }));
  for (const name of ['.bed.json', 'a-bed.json.tmp', 'bed.json.tmp', 'bed.txt', '.bed.json.swp']) await w.put(name, 'half a fi');
  assert.deepEqual(await w.areas(), Object.keys(owners).slice(0, FILES_MAX));
  assert.deepEqual(w.said, [`outside: there are more than ${FILES_MAX} files; the rest are not read`]);
  await rm(join(w.dir, 'bed-0.json'));
  assert.equal((await w.areas()).length, FILES_MAX);
  assert.equal(w.said.length, 1);
});

test('a file that is replaced or gone between the list and the read is no fault', async t => {
  const w = await place(t, { readFile: async path => { await rm(path); return readOwnFile(path, { max: FILE_MAX }); } });
  await w.put('g.json', file());
  assert.deepEqual(await w.outside.read(), { status: 'ok', rows: [] });
  assert.deepEqual(w.said, []);
});

test('two files for one area: the newer speaks, whatever their names, and a wrong one takes no place', async t => {
  const w = await place(t);
  const at = (h, text) => file({ at: NOW - h * HOUR, lines: [{ text }] });
  await w.put('a.json', at(1, 'Newer.'));
  await w.put('b.json', at(2, 'Older.'));
  assert.deepEqual((await w.outside.read()).rows.map(r => r.lines[0].text), ['Newer.']);
  await w.put('c.json', at(0.5, 'Newest.'));
  assert.deepEqual((await w.outside.read()).rows.map(r => r.lines[0].text), ['Newest.']);
  await w.put('c.json', { ...at(0.1, 'Wrong.'), v: 2 });
  assert.deepEqual((await w.outside.read()).rows.map(r => r.lines[0].text), ['Newer.']);
});

test('the order is config\'s, not the files\'', async t => {
  const w = await place(t);
  await w.put('1.json', file({ area: 'Pond' }));
  await w.put('2.json', file({ area: 'Shed' }));
  await w.put('3.json', file({ area: 'Garden' }));
  assert.deepEqual(await w.areas(), ['Garden', 'Shed', 'Pond']);
});

test('a file mended is read again, and wrong anew is said anew', async t => {
  const w = await place(t);
  await w.put('g.json', '{');
  await w.outside.read(); await w.outside.read();
  await w.put('g.json', file());
  assert.deepEqual(await w.areas(), ['Garden']);
  await w.put('g.json', '{');
  await w.outside.read();
  assert.equal(w.said.length, 2);
  // The usual way a writer replaces it: a new file under a name of its own, then a rename.
  await w.put('.g.json.tmp', file({ lines: [{ text: 'All of it.' }] }));
  await rename(join(w.dir, '.g.json.tmp'), join(w.dir, 'g.json'));
  assert.equal((await w.outside.read()).rows[0].lines[0].text, 'All of it.');
});

// ---- old, and silent ----

test('past its hours it is old; at 14 days its words go, and only since when is known', () => {
  const at = (age, hours = 48) => outsideOf(JSON.stringify(file({ at: NOW - age, goodForHours: hours })), { tagOwners: OWNERS, now: NOW }).row;
  assert.equal(at(48 * HOUR).state, 'ok');
  assert.equal(at(48 * HOUR + 1).state, 'old');
  assert.equal(at(48 * HOUR + 1).lines.length, 1);
  assert.equal(at(SILENT_MS - 1).state, 'old');
  assert.deepEqual(at(SILENT_MS), { area: 'Garden', owner: 'fern', at: NOW - SILENT_MS, state: 'silent', lines: [] });
  assert.equal(at(SILENT_MS, HOURS_MAX).state, 'silent', 'however long it called itself good');
  assert.equal(SILENT_MS, 14 * 24 * HOUR);
});

// ---- a project with no job left ----

test('a project whose jobs are all taken out says nothing once its words are old: not those, and not that it is silent', async t => {
  let labels = ['com.example.garden.water', 'org.example.other'];
  const jobs = { 'com.example.garden.water': { name: 'Water', owner: 'fern' }, 'com.example.garden.weed': { name: 'Weed', owner: 'fern' } };
  const w = await place(t, { jobs, labels: () => labels });
  await w.put('g.json', file());
  await w.put('s.json', file({ area: 'Shed' })); // its owner has no job in config, so nothing to go by
  assert.deepEqual(await w.areas(), ['Garden', 'Shed']);
  labels = ['com.example.garden.gate']; // one config does not list, of the same family
  assert.deepEqual(await w.areas(), ['Garden', 'Shed']);
  labels = ['org.example.other']; // fresh words speak whoever wrote them: a service that always runs is no job here
  assert.deepEqual(await w.areas(), ['Garden', 'Shed']);
  w.now = NOW + 47 * HOUR;
  assert.deepEqual(await w.areas(), ['Garden', 'Shed'], 'to the end of the hours it named');
  w.now += 1;
  assert.deepEqual((await w.outside.read()).rows.map(r => [r.area, r.state]), [['Shed', 'old']]);
  labels = ['com.example.garden.water'];
  assert.deepEqual(await w.areas(), ['Garden', 'Shed']);
  labels = ['org.example.other'];
  w.now = NOW + 20 * 24 * HOUR;
  assert.deepEqual((await w.outside.read()).rows.map(r => [r.area, r.state]), [['Shed', 'silent']]);
  labels = null; // not read yet: its words may show, but that it is silent is not known
  assert.deepEqual(await w.areas(), ['Shed']);
  w.now = NOW;
  assert.deepEqual(await w.areas(), ['Garden', 'Shed']);
  assert.deepEqual(w.said, []);
});

test('whose jobs they are: another owner\'s label of the same family is not this one\'s', () => {
  const jobs = { 'com.example.a': { name: 'A', owner: 'fern' }, 'com.example.b': { name: 'B', owner: 'moss' }, 'com.example.c': { name: 'C' } };
  assert.equal(jobsGone('fern', { jobs, labels: ['com.example.b', 'com.example.c'] }), true);
  assert.equal(jobsGone('fern', { jobs, labels: ['com.example.a'] }), false);
  assert.equal(jobsGone('fern', { jobs, labels: ['com.example.new'] }), false);
  assert.equal(jobsGone('fern', { jobs, labels: ['com.examples.new'] }), true);
  assert.equal(jobsGone('fern', { jobs, labels: [] }), true);
  assert.equal(jobsGone('fern', { jobs, labels: null }), null);
  assert.equal(jobsGone('reed', { jobs, labels: null }), false);
});

test('reads asked for together are one', async t => {
  let reads = 0;
  const w = await place(t, { readFile: (...a) => { reads++; return readOwnFile(...a); } });
  await w.put('g.json', file());
  const [a, b] = await Promise.all([w.outside.read(), w.outside.read()]);
  assert.equal(a, b);
  assert.equal(reads, 1);
  await w.outside.read();
  assert.equal(reads, 2);
});
