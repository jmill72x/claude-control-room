// The app's name is JarvisOS (Jeff, 2026-12-02 and 12-06; board f9b7235a): what he sees
// on the page, on the home screen, and in the pushes, Discord posts and ntfy notes this
// server sends. "Control Room" stays only where something else depends on it: the repo,
// the launchd label, paths, routes, config keys, log prefixes (lowercase "control room
// on", which the log readers look for) and the approval card's cut marker, which the
// page, lib/approvals.mjs and the jarvis channel's e2e test all match as written.
// Board a2c3dba9 carried it to the Claude Code mod (pane title, unreachable line, plugin
// names; its id, plugin name and /control-room command stay), the two admin tools in
// bin/, and the two-word "Jarvis OS" in the Shortcut answers, approval-card reasons,
// the approval reminder and the passkey's name. The mod's "work on this to-do" prompt
// keeps "my Control Room board": Claude reads it, and the agent files name the board so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const repoDir = join(serverDir, '..');
const webDir = join(repoDir, 'web');
const modDir = join(repoDir, 'mod');
const OLD = 'Control Room';
const TWO_WORDS = 'Jarvis OS';

// The cut marker and the two patterns that read it, and the mod's work prompt (kept on
// purpose, above).
const KEPT = [
  '⋯ ${n} code points cut by the Control Room ⋯',
  'cut by the (?:Control Room|channel) ⋯',
  'cut by the (?:channel|Control Room) ⋯',
  'from my Control Room board: '
];

// The code with its comments taken out: block comments (JSX's `{/* … */}` among them)
// and a `//` comment that starts a line or follows a space, so `https://` in a string
// stays. Good enough for this tree, which keeps no `//` inside a string after a space.
const code = text => text
  .replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ''))
  .split('\n')
  .map(line => line.replace(/(^|\s)\/\/.*$/, '$1'))
  .join('\n');

const walk = (dir, exts) => readdirSync(dir, { withFileTypes: true }).flatMap(e => {
  const p = join(dir, e.name);
  if (e.isDirectory()) return walk(p, exts);
  return exts.some(x => e.name.endsWith(x)) ? [p] : [];
});

test('the page and the home-screen icon are named JarvisOS', () => {
  const manifest = JSON.parse(readFileSync(join(webDir, 'public', 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.name, 'JarvisOS');
  assert.equal(manifest.short_name, 'JarvisOS');
  assert.equal(manifest.id, '/', 'the id stays, so an installed copy is the same app');
  const html = readFileSync(join(webDir, 'index.html'), 'utf8');
  assert.match(html, /<title>JarvisOS<\/title>/);
  assert.match(html, /<meta name="apple-mobile-web-app-title" content="JarvisOS" \/>/);
});

// Every file whose strings Jeff can see: the server, the page, the mod and the two
// admin tools.
const shownFiles = () => [
  ...walk(serverDir, ['.mjs']).filter(f => !f.startsWith(join(serverDir, 'test')) && !f.startsWith(join(serverDir, 'data')) && !f.includes('node_modules')),
  ...walk(join(webDir, 'src'), ['.js', '.jsx']),
  ...['sw.js', 'offline.html', 'offline.js', 'offline.css'].map(f => join(webDir, 'public', f)),
  join(webDir, 'public', 'manifest.webmanifest'),
  join(webDir, 'index.html'),
  ...walk(join(modDir, 'hooks'), ['.js']),
  join(modDir, '.claude-plugin', 'plugin.json'),
  join(repoDir, 'bin', 'chat-pair'),
  join(repoDir, 'bin', 'vapid-keygen')
];
const linesSaying = (files, word) => {
  const found = [];
  for (const file of files) {
    let text = code(readFileSync(file, 'utf8'));
    for (const k of KEPT) text = text.replaceAll(k, '');
    text.split('\n').forEach((line, i) => { if (line.includes(word)) found.push(`${relative(repoDir, file)}:${i + 1}: ${line.trim().slice(0, 120)}`); });
  }
  return found;
};

test('no shown string in the server, the page, the mod or bin/ says Control Room, except the kept ones', () => {
  const files = shownFiles();
  assert.ok(files.length > 80, `the scan found the code (${files.length} files)`);
  for (const f of [join(modDir, 'hooks', 'register.js'), join(modDir, 'hooks', 'model.js'), join(modDir, 'hooks', 'view.js')]) assert.ok(files.includes(f), `the scan reads ${relative(repoDir, f)}`);
  assert.deepEqual(linesSaying(files, OLD), []);
});

test('no shown string says the two-word "Jarvis OS"', () => {
  assert.deepEqual(linesSaying(shownFiles(), TWO_WORDS), []);
});

test('the mod names itself JarvisOS and keeps its id, plugin name and command', () => {
  const plugin = JSON.parse(readFileSync(join(modDir, '.claude-plugin', 'plugin.json'), 'utf8'));
  assert.equal(plugin.displayName, 'JarvisOS');
  assert.equal(plugin.name, 'control-room', 'the installed plugin keeps its name');
  const register = readFileSync(join(modDir, 'hooks', 'register.js'), 'utf8');
  assert.match(register, /^const PANE = 'control-room'$/m);
  assert.match(register, /^const TITLE = 'JarvisOS'$/m);
  assert.match(register, /name: 'control-room',/);
});

test('the mod\'s unreachable lines say JarvisOS', async () => {
  const { summaryText } = await import('../../mod/hooks/model.js');
  const none = summaryText({ payload: null, todos: null, now: 0, url: 'http://127.0.0.1:1', error: 'timed out after 5s' });
  assert.equal(none, '**JarvisOS unreachable** at http://127.0.0.1:1: timed out after 5s');
  // The pane's status line, drawn with plain constructors (as server/test/mod-lows.test.mjs).
  const { paneTree } = await import('../../mod/hooks/view.js');
  const make = type => props => ({ type, props: props ?? {} });
  const el = { Box: make('Box'), Text: make('Text'), Button: make('Button'), Input: make('Input'), Select: make('Select'), Spacer: make('Spacer') };
  const strings = node => {
    if (typeof node === 'string') return [node];
    if (node === null || typeof node !== 'object') return [];
    const c = node.props?.children;
    return (Array.isArray(c) ? c : c === undefined ? [] : [c]).flatMap(strings);
  };
  const st = { tab: 'usage', groupBy: 'stage', selected: null, confirmDelete: null, editing: null, editingDue: null, dueDraft: null, newTag: '__none__', newText: '', newDue: '', showDone: false, payload: null, fetchedAt: null, payloadError: 'timed out after 5s', todos: null, todosError: null, todosLocked: false, saving: false };
  const tree = paneTree(el, st, new Proxy({}, { get: () => () => {} }), { now: 0, columns: 60, surface: 'terminal', url: 'http://127.0.0.1:1' });
  assert.ok(strings(tree).includes('JarvisOS unreachable at http://127.0.0.1:1: timed out after 5s'), strings(tree).join(' | ').slice(0, 300));
});

test('the passkey\'s shown name and the approval reminder say JarvisOS', async () => {
  const { REMINDER_TAIL, reminderBody, isReminderPush } = await import('../lib/approval-wait.mjs');
  assert.equal(REMINDER_TAIL, 'Answer it in Needs you in JarvisOS.');
  const body = reminderBody([{ who: 'Jarvis', since: 0 }], 10 * 60_000, { card: true });
  assert.equal(body, `Jarvis has waited 10 min on an approval card. ${REMINDER_TAIL}`);
  assert.ok(isReminderPush(body));
  const stepup = readFileSync(join(serverDir, 'lib', 'stepup.mjs'), 'utf8');
  assert.match(stepup, /rpName = 'JarvisOS' \}/);
});

test('the kept cut marker is still the one the readers match', async () => {
  const { cutMarker } = await import('../lib/approvals.mjs');
  assert.equal(cutMarker(7), '⋯ 7 code points cut by the Control Room ⋯');
});
