// No test starts one of xcrun's /usr/bin shims (board 26f83e22, Vision 12-16). Each shim
// run writes to the per-user xcrun cache, and with xcrun_nocache=1 it adds to it on
// every run, so the full suite run outside the sandbox before each release kept growing
// it (37.7 MB on 12-16). Tests name the Command Line Tools' binaries (helpers/clt.mjs)
// instead. This reads the test trees as text: a shim's path as a whole string, a shim
// named first in a call that starts a program, or a shim in a fixture's #! line. It
// skips its own file, whose examples below name shims on purpose.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GIT, PYTHON, XCRUN_SHIMS, shimsBySize, xcrunShims } from './helpers/clt.mjs';

const SELF = fileURLToPath(import.meta.url);
const REPO = join(dirname(SELF), '..', '..');
const ROOTS = [join('server', 'test'), join('web', 'test'), join('mod', 'tests')];
const CODE = /\.(mjs|js|cjs|ts)$/;

function sources(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sources(path, out);
    else if (CODE.test(name)) out.push(path);
  }
  return out;
}

const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const NAMES = xcrunShims().map(escape).join('|');
// '/usr/bin/git' as a whole string, in any quotes.
const SHIM_PATH = new RegExp(`(['"\`])/usr/bin/(?:${NAMES})\\1`, 'g');
// execFileSync('git', …), spawn("/usr/bin/python3 …"), execSync(`make -C x`): the first
// argument of a call that starts a program begins with a shim's name or path.
const SHIM_CALL = new RegExp(`\\b(?:execFile|execFileSync|spawn|spawnSync|exec|execSync)\\(\\s*(['"\`])(?:/usr/bin/)?(?:${NAMES})(?=[\\s'"\`])`, 'g');
// '#!/usr/bin/python3' or '#!/usr/bin/env python3' at the head of a fixture script.
const SHIM_SHEBANG = new RegExp(`#!\\s*/usr/bin/(?:env\\s+)?(?:${NAMES})(?![\\w+-])`, 'g');

const lineOf = (text, index) => text.slice(0, index).split('\n').length;
// One entry a line, the first thing found on it.
const findShims = text => {
  const byLine = new Map();
  for (const re of [SHIM_PATH, SHIM_CALL, SHIM_SHEBANG]) {
    for (const m of text.matchAll(re)) {
      const line = lineOf(text, m.index);
      if (!byLine.has(line)) byLine.set(line, m[0]);
    }
  }
  return [...byLine].sort((a, b) => a[0] - b[0]).map(([line, found]) => ({ line, text: found }));
};

test('no test file starts one of xcrun\'s /usr/bin shims; the Command Line Tools\' own binaries instead', () => {
  const files = ROOTS.flatMap(root => sources(join(REPO, root))).filter(path => path !== SELF);
  const found = [];
  for (const path of files) {
    for (const hit of findShims(readFileSync(path, 'utf8'))) found.push(`${relative(REPO, path)}:${hit.line}: ${hit.text}`);
  }
  assert.deepEqual(found, [], 'use GIT or PYTHON from server/test/helpers/clt.mjs: a shim run writes to the per-user xcrun cache');
  // The scan reads the trees it is for, the files fixed for board 26f83e22 among them.
  const rels = files.map(p => relative(REPO, p));
  assert.ok(rels.length > 150, `only ${rels.length} test files read`);
  for (const known of ['server/test/heal-restart.test.mjs', 'server/test/heal-restart-paths.test.mjs', 'server/test/gitignore.test.mjs',
    'server/test/add-needs-you-matching.test.mjs', 'server/test/helpers/clt.mjs']) {
    assert.ok(rels.includes(known), `${known} was not read`);
  }
  assert.ok(rels.some(p => p.startsWith('web/test/')), 'nothing read under web/test');
});

test('the scan catches a shim by path, by name in a call, and in a #! line, and lets the rest by', () => {
  const caught = [
    "const GIT = '/usr/bin/git';",
    'execFileSync("/usr/bin/python3", ["-I", s]);',
    "spawnSync('git', ['status']);",
    'execSync(`make -C build`);',
    "exec('/usr/bin/strings -n 6 x')",
    "spawn('c++', ['-v'])",
    "writeFileSync(p, ['#!/usr/bin/python3', 'pass'].join('\\n'))",
    "'#!/usr/bin/env python3\\n'"
  ];
  for (const src of caught) assert.equal(findShims(src).length, 1, src);
  assert.deepEqual(findShims("a();\nconst PY = '/usr/bin/python3';\nb();").map(h => h.line), [2], 'the line is right');
  const passed = [
    `const GIT = '${GIT}';`,
    `spawnSync('${PYTHON}', ['-I', s]);`,
    "execFileSync('/usr/bin/env', ['python3'], { env });",
    "execFileSync('/usr/bin/jq', ['-c', f]);",
    "'Command failed: /usr/bin/python3 -I /x/job-status --json'",
    "const commands = ['git status', 'make build'];",
    "run('git-read', repo);",
    "spawn('gitk', [])",
    "'#!/usr/bin/env node'",
    "'#!/usr/bin/python3x'",
    '// /usr/bin/git is xcrun\'s shim'
  ];
  for (const src of passed) assert.deepEqual(findShims(src), [], src);
});

test('the names it looks for: git and python3 are shims, the plain programs the tests run are not, and the replacements are the Command Line Tools\'', () => {
  const names = xcrunShims();
  for (const name of ['git', 'python3', 'make', 'strings', 'pip3', 'cc']) assert.ok(names.includes(name), name);
  for (const name of ['env', 'jq', 'curl', 'mkfifo', 'security', 'plutil', 'sips', 'say', 'true', 'false', 'which']) assert.ok(!names.includes(name), `${name} is a plain program`);
  for (const name of XCRUN_SHIMS) assert.ok(names.includes(name), name);
  assert.equal(GIT, '/Library/Developer/CommandLineTools/usr/bin/git');
  assert.equal(PYTHON, '/Library/Developer/CommandLineTools/usr/bin/python3');
});

test('a shim found by size joins the list; a host with no /usr/bin/git adds none', { skip: existsSync('/usr/bin/git') ? false : 'no /usr/bin/git here' }, () => {
  const found = shimsBySize();
  assert.ok(found.includes('git') && found.includes('python3'), 'git and python3 found by size');
  assert.ok(!found.includes('env') && !found.includes('jq'), 'plain programs are another size');
  assert.deepEqual(shimsBySize(join(REPO, 'no-such-folder')), []);
});
