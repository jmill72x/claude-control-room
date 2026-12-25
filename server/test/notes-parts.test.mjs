// The notes in parts (tools/notes-parts.mjs, notes-whole.mjs, notes-links.mjs): no notes file
// may grow towards the size the machine's git guard refuses, nothing that points into the
// notes may lead nowhere, and the script that moves the sections loses no byte. The script is
// tried on small invented files in a scratch folder, never on this repo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO, noteFiles, readmeSection, readmeText, sectionOf } from './helpers/notes.mjs';
import { findLinks, sources } from '../../tools/notes-links.mjs';
import { anchorOf, check, fileWords, LONG, plan, rebuild, SENTENCES, split } from '../../tools/notes-parts.mjs';
import { headings } from '../../tools/notes-whole.mjs';

const SCRIPT = fileURLToPath(new URL('../../tools/notes-parts.mjs', import.meta.url));

// ---- this repo's notes ----

const MOST = 300_000;
// Closed on 2026-12-18 with §1 to §100: it may shrink, and nothing is added to it.
const CLOSED = { 'docs/NEXT-archive-1.md': 808_422 };

test('no notes file passes 300 KB, and the closed archive does not grow', () => {
  const notes = sources(REPO).filter(p => p.endsWith('.md'));
  assert.ok(notes.length > 150 && notes.includes('README.md') && notes.includes('NEXT.md'), 'the notes were found');
  for (const path of Object.keys(CLOSED)) assert.ok(notes.includes(path), path);
  const over = notes.map(p => [p, statSync(join(REPO, p)).size]).filter(([p, n]) => n > (CLOSED[p] ?? MOST));
  assert.deepEqual(over, [], `${over.map(([p, n]) => `${p} is ${n} bytes, over the ${CLOSED[p] ?? MOST} it may have`).join('; ')}. `
    + 'The git guard refuses a file over 1 MiB, and then nothing lands. Do this: write a build\'s notes in a new file, docs/next/<date>-<a few words>.md, '
    + 'and a new feature\'s section in a new file in docs/readme/. If README.md or NEXT.md is the one, run node tools/notes-parts.mjs. '
    + 'If it is one of the parts, move a section of it to a file of its own.');
});

test('no build\'s notes are left in README.md or NEXT.md: the script finds nothing to move', () => {
  const old = Object.fromEntries(['README.md', 'NEXT.md'].map(n => [n, readFileSync(join(REPO, n), 'latin1')]));
  const left = plan(old).flatMap(f => f.moved.map(p => `${f.name}: ${p.title.slice(0, 70)}`));
  assert.deepEqual(left, [], 'these sections belong in files of their own: run node tools/notes-parts.mjs, and see the top of NEXT.md');
});

test('every Markdown link in the docs, and every NEXT section a file names, leads somewhere', () => {
  const found = findLinks(REPO);
  const bad = kind => found[kind].filter(l => !l.ok).map(l => `${l.path}:${l.line} ${l.what}`);
  assert.deepEqual(bad('links'), []);
  assert.deepEqual(bad('numbers'), []);
  assert.ok(found.links.length > 10 && found.numbers.length > 900 && found.names.length > 250, 'and they were found');
});

test('the helper finds a word that stands in a part, a section by its heading, and every file', () => {
  const head = readFileSync(join(REPO, 'README.md'), 'utf8');
  assert.ok(!head.includes('\n### Approvals as buttons'), 'it is not in README.md itself');
  // Two tests outside this repo read this table out of README.md (STAYS, tools/notes-parts.mjs).
  assert.match(head, /\*\*The settings Claude Code needs\*\*[^]+?\n\| `OTEL_LOGS_EXPORTER` \| `none` \|[^]+?Left unset on purpose/);
  assert.ok(readmeText().includes('\n### Approvals as buttons'));
  assert.ok(readmeText().startsWith(head.slice(0, 500)));
  const one = readmeSection('### Try it once');
  assert.ok(one.startsWith('### Try it once') && !/\n#{1,3} /.test(one), 'one section and no other');
  assert.throws(() => readmeSection('### No such section'), /no section starts with/);
  const paths = noteFiles().map(f => f.path);
  assert.deepEqual(paths.filter(p => !p.includes('/')), ['README.md', 'NEXT.md']);
  for (const dir of ['docs/readme', 'docs/next']) assert.equal(paths.filter(p => p.startsWith(`${dir}/`)).length, readdirSync(join(REPO, dir)).filter(f => f.endsWith('.md')).length, dir);
});

// ---- the script, on invented files ----

const README = `# Garden

**The open items are in \`NEXT.md\`.** Its \u00a71\u2013\u00a7100 moved to [a page](https://example.com/old).

About the beds. See [the pond](#the-pond-built-in-may), [the tools](#tools) and [the plan](docs/plan.md).

## What it shows

Beds. Code is left alone: \`[a](#the-pond-built-in-may)\`.

\`\`\`sh
### not a heading
[b](docs/plan.md)
\`\`\`

## Architecture

The chapter's own words.

### The pond (built in May)

Deep: caf\u00e9. Back to [tools](#tools), to [itself](#the-pond-built-in-may), [the gate's hinge](#hinge), [the plan](docs/plan.md#beds), [a page](https://example.com/x) and [nowhere](#gone).

~~~
[d](docs/plan.md)
~~~

### Usage by agent from OpenTelemetry (read by others)

A table.

### The gate: open, shut and in between (June)

#### Hinge

Oil it. \`\`[c](docs/plan.md)\`\`

## Tools

A spade.

### The long shed

${'Shelf after shelf.\n'.repeat(1200)}
### The short shed

One shelf.

## Push notifications

### Bells

Ring.
`;
const NEXT = `# Next

What's unfinished on this dashboard, written so a fresh session can pick it up cold.
The README covers setup and architecture; this file is only the open items.

## 101. Four lows on \u00a7100: a stale latch, again (June)

Shut it.

### Part 1

Words.
## 103. No blank line before this one

\`\`\`
## 104. not a section
\`\`\`

## 102. Out of order

Last, with no line end`;

function garden(t, files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'notes-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (path, text) => { mkdirSync(join(root, dirname(path)), { recursive: true }); writeFileSync(join(root, path), text); };
  for (const [path, text] of Object.entries({ 'README.md': README, 'NEXT.md': NEXT, 'docs/plan.md': '# Plan\n\n## Beds\n', ...files })) put(path, text);
  const said = [];
  const tree = () => Object.fromEntries(readdirSync(root, { recursive: true }).filter(p => statSync(join(root, p)).isFile()).sort().map(p => [p, readFileSync(join(root, p), 'utf8')]));
  return { root, put, tree, said, run: () => split(root, { say: l => said.push(l) }), read: p => readFileSync(join(root, p), 'utf8') };
}
const PARTS = ['docs/next/four-lows-on-a-stale-latch-again.md', 'docs/next/no-blank-line-before-this-one.md', 'docs/next/out-of-order.md',
  'docs/readme/bells.md', 'docs/readme/the-gate-open-shut-and-in-between.md', 'docs/readme/the-long-shed.md', 'docs/readme/the-pond.md'];

test('it moves each section to its own file, bytes unchanged, and leaves the rest with one paragraph', t => {
  const g = garden(t);
  assert.equal(g.run().moved, 7);
  assert.deepEqual(Object.keys(g.tree()), [...PARTS, 'NEXT.md', 'README.md', 'docs/plan.md'].sort());
  assert.equal(g.read('docs/next/no-blank-line-before-this-one.md'), NEXT.slice(NEXT.indexOf('## 103.'), NEXT.indexOf('## 102.')));
  assert.equal(g.read('docs/next/out-of-order.md'), NEXT.slice(NEXT.indexOf('## 102.')), 'and no line end is added');
  assert.equal(g.read('docs/readme/bells.md'), '### Bells\n\nRing.\n');
  const readme = g.read('README.md'), next = g.read('NEXT.md');
  assert.deepEqual(headings(readme).map(h => h.title), ['Garden', 'What it shows', 'Architecture', 'Usage by agent from OpenTelemetry (read by others)', 'Tools', 'The short shed', 'Push notifications']);
  assert.ok(readme.indexOf('**Where the rest is.**') < readme.indexOf('## What it shows') && readme.includes('](docs/readme/)'));
  assert.ok(next.startsWith(`# Next\n\n${SENTENCES['NEXT.md'][1]}\n\n**\u00a7101 and later are in [docs/next/](docs/next/)**`));
  assert.ok(next.includes("`grep -rn '^## 207\\. ' docs/`") && next.includes('A new build writes its notes in one new file there'));
  assert.ok(g.said.some(l => /3 sections moved to docs\/next\/, the first 101 and the last 102/.test(l)) && g.said.some(l => l.startsWith('  Put back together')));
});

test('a link that would lead nowhere from its new place gets the path in front, and no other text changes', t => {
  const g = garden(t);
  g.run();
  const pond = g.read('docs/readme/the-pond.md');
  assert.equal(pond, README.slice(README.indexOf('### The pond'), README.indexOf('### Usage by agent'))
    .replace('](#tools)', '](../../README.md#tools)').replace('](#hinge)', '](the-gate-open-shut-and-in-between.md#hinge)').replace('](docs/plan.md#beds)', '](../../docs/plan.md#beds)'));
  const readme = g.read('README.md');
  assert.ok(readme.includes('[the pond](docs/readme/the-pond.md#the-pond-built-in-may), [the tools](#tools) and [the plan](docs/plan.md)'));
  assert.ok(readme.includes('`[a](#the-pond-built-in-may)`') && readme.includes('\n[b](docs/plan.md)\n'), 'code is no link');
  assert.ok(g.read('docs/readme/the-gate-open-shut-and-in-between.md').includes('``[c](docs/plan.md)``'));
  // The one that led nowhere before is the only one that does now.
  assert.deepEqual(findLinks(g.root).links.filter(l => !l.ok).map(l => l.what), ['#gone']);
});

test('the sentence in each head on where the open items are is made true, and this repo\'s heads say it', t => {
  const g = garden(t);
  g.run();
  for (const [name, [was, is]] of Object.entries(SENTENCES)) {
    for (const text of [g.read(name), readFileSync(join(REPO, name), 'utf8')]) assert.ok(text.includes(is) && !text.includes(was), name);
    assert.ok(is.includes('docs/next/') && is.includes('on the board'));
    assert.ok(g.said.includes(`  a sentence in ${name}, on where the open items are`));
  }
  assert.ok(g.read('README.md').includes('of `NEXT.md` moved to [a page](https://example.com/old).'));
  // A head that says something else is left as it is.
  const other = garden(t, { 'NEXT.md': '# Next\n\nMy own words.\n\n## 101. The latch\n\nOne.\n' });
  other.run();
  assert.ok(other.read('NEXT.md').startsWith('# Next\n\nMy own words.\n\n**'));
});

test('a folder of the parts that is a link stops it before any write, here and where it leads', t => {
  for (const dir of ['docs', 'docs/readme', 'docs/next']) {
    const g = garden(t), away = mkdtempSync(join(tmpdir(), 'notes-away-'));
    t.after(() => rmSync(away, { recursive: true, force: true }));
    if (dir === 'docs') rmSync(join(g.root, 'docs'), { recursive: true });
    symlinkSync(away, join(g.root, dir));
    assert.throws(g.run, new RegExp(`nothing was written: ${dir} is a link`), dir);
    assert.deepEqual(readdirSync(away), [], dir);
    assert.deepEqual([g.read('README.md'), g.read('NEXT.md')], [README, NEXT], dir);
    assert.deepEqual(['docs/readme', 'docs/next'].filter(d => d !== dir && existsSync(join(g.root, d))), [], dir);
  }
});

test('run again it writes nothing; a section staged earlier and arriving later moves then', t => {
  const g = garden(t);
  g.run();
  const first = g.tree();
  assert.deepEqual(g.run(), { moved: 0, written: [] });
  assert.match(g.said.at(-1), /^Nothing to move, and nothing was written/);
  assert.deepEqual(g.tree(), first);
  g.put('NEXT.md', `${g.read('NEXT.md')}## 105. A late one\n\nWords.\n`);
  assert.deepEqual(g.run().written, ['docs/next/a-late-one.md', 'NEXT.md']);
  assert.deepEqual(g.tree(), { ...first, 'docs/next/a-late-one.md': '## 105. A late one\n\nWords.\n' });
});

test('the same input gives the same files, with a section more or less too', t => {
  const a = garden(t), b = garden(t), less = garden(t, { 'NEXT.md': NEXT.slice(0, NEXT.indexOf('## 102.')) });
  for (const g of [a, b, less]) g.run();
  assert.deepEqual(a.tree(), b.tree());
  const { 'docs/next/out-of-order.md': gone, ...rest } = a.tree();
  assert.deepEqual(less.tree(), rest);
  assert.ok(gone);
});

test('a part that is there with other bytes stops it before any write; one that is right already is kept', t => {
  const g = garden(t, { 'docs/next/out-of-order.md': 'Another build\'s.\n' });
  const before = g.tree();
  assert.throws(g.run, /nothing was written: 1 of the files are there already and hold something else: docs\/next\/out-of-order\.md/);
  assert.deepEqual(g.tree(), before);
  // As after a run cut off in the middle: some parts written, both files still whole.
  const cut = garden(t, { 'docs/readme/bells.md': '### Bells\n\nRing.\n' });
  assert.ok(!cut.run().written.includes('docs/readme/bells.md'));
  const whole = garden(t);
  whole.run();
  assert.deepEqual(cut.tree(), whole.tree());
});

test('two headings with the same words get two files', t => {
  const g = garden(t, { 'NEXT.md': '# Next\n\n## 101. The latch\n\nOne.\n\n## 102. The latch\n\nTwo.\n' });
  g.run();
  assert.equal(g.read('docs/next/the-latch.md'), '## 101. The latch\n\nOne.\n\n');
  assert.equal(g.read('docs/next/the-latch-2.md'), '## 102. The latch\n\nTwo.\n');
});

test('put back together, a changed byte anywhere shows', t => {
  const old = { 'README.md': Buffer.from(README).toString('latin1'), 'NEXT.md': Buffer.from(NEXT).toString('latin1') };
  const files = plan(old, { exists: p => p === 'docs/plan.md' });
  const out = new Map(files.flatMap(f => [[f.name, f.text], ...f.moved.map(p => [p.path, p.now])]));
  for (const f of files) assert.equal(rebuild(f, p => out.get(p)), old[f.name]);
  for (const [path, text] of out) {
    const bent = new Map(out).set(path, `${text.slice(0, -2)}~${text.slice(-1)}`);
    const same = files.filter(f => { try { return rebuild(f, p => bent.get(p)) === old[f.name]; } catch { return false; } });
    assert.equal(same.length, 1, `a changed byte in ${path}`);
  }
});

test('--check reads only: right after a move it agrees, and it names a part that was changed or is missing', t => {
  const g = garden(t);
  g.put('old/README.md', README);
  g.put('old/NEXT.md', NEXT);
  g.run();
  g.put('docs/next/2026-05-04-a-new-gate.md', '# A new gate\n');
  const args = [join(g.root, 'old/README.md'), join(g.root, 'old/NEXT.md')];
  const before = g.tree(), said = [];
  check(g.root, ...args, { say: l => said.push(l) });
  assert.equal(said.filter(l => /give the old file's/.test(l)).length, 2);
  assert.ok(said.includes('Not from the old files: docs/next/2026-05-04-a-new-gate.md.'));
  assert.deepEqual(g.tree(), before);
  g.put('docs/readme/bells.md', '### Bells\n\nRang.\n');
  rmSync(join(g.root, 'docs/readme/the-pond.md'));
  assert.throws(() => check(g.root, ...args), /the-pond\.md is missing\ndocs\/readme\/bells\.md is not what the old file gives/);
});

test('by its path: the folder as an argument, plain words, 1 when it stops and 2 for a call it does not know', t => {
  const g = garden(t);
  const run = (...a) => spawnSync(process.execPath, [SCRIPT, ...a], { encoding: 'utf8' });
  const one = run(g.root);
  assert.equal(one.status, 0, one.stderr);
  assert.match(one.stdout, /README\.md: [\d,]+ bytes, now [\d,]+\. 4 sections moved to docs\/readme\/; 6 stay\./);
  assert.match(one.stdout, /To stage them: git add README\.md NEXT\.md docs\/readme docs\/next/);
  assert.match(run(g.root).stdout, /^Nothing to move/);
  assert.equal(run('--help').status, 2);
  g.put('NEXT.md', NEXT);
  g.put('docs/next/out-of-order.md', 'x');
  const stopped = run(g.root);
  assert.equal(stopped.status, 1);
  assert.match(stopped.stderr, /^notes-parts: nothing was written/);
});

test('a file\'s name: the heading\'s words, no long number, no section number, never empty', () => {
  for (const [title, want] of [
    ['207. Always something ready: the builds that can start (built 2026-05-04)', 'always-something-ready'],
    ['101. Ultron\'s four lows on \u00a7100: a stale latch', 'ultrons-four-lows-on-a-stale-latch'],
    ['Find: one search', 'find-one-search'], ['A spade of 1500 grams', 'a-spade-of-grams'], ['It is 97% full', 'it-is-97-full'], ['\u00a7100', 'section'],
    ['One two three four five six seven eight nine ten', 'one-two-three-four-five-six-seven-eight-nine']
  ]) assert.equal(fileWords(title), want);
  assert.ok(fileWords(`${'unreasonably '.repeat(9)}`).length <= 60);
  for (const { path } of noteFiles()) if (!/\/\d{4}-\d\d-\d\d-/.test(path)) assert.doesNotMatch(path, /\d{3}/, 'the top of NEXT.md: no long number in a file name');
  assert.equal(anchorOf('The Orbit page (the page at `/` since Phase 5)'), 'the-orbit-page-the-page-at--since-phase-5');
  assert.equal(LONG, 20_000);
});

test('the link check sees one that leads nowhere, of each kind', t => {
  const g = garden(t, { 'server/lib/a.mjs': '// NEXT \u00a7102 and NEXT.md section 101, \u00a7250; README, "The\n// pond"; README, "The moat"; docs/plan.md, docs/none.md\n', 'server/config.json': '"NEXT \u00a7999"' });
  g.run();
  const of = kind => findLinks(g.root)[kind].filter(l => l.path === 'server/lib/a.mjs').map(l => [l.what, l.ok]);
  assert.deepEqual(of('numbers'), [['\u00a7102', true], ['\u00a7101', true], ['\u00a7250', false]]);
  assert.deepEqual(of('names'), [['The // pond', true], ['The moat', false]]);
  assert.deepEqual(of('paths'), [['docs/plan.md', true], ['docs/none.md', false]]);
  assert.ok(!sources(g.root).includes('server/config.json'), 'and the settings are never read');
  assert.ok(existsSync(join(g.root, 'server/config.json')));
});

test('a section ends at the next heading of its level, and a heading in a code block is none', () => {
  assert.equal(sectionOf(README, '#### Hinge'), README.slice(README.indexOf('#### Hinge'), README.indexOf('## Tools')));
  assert.ok(!headings(README).some(h => h.title === 'not a heading'));
  assert.ok(sectionOf(NEXT, '## 103.').includes('## 104. not a section'));
});
