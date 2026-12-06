// The app's name is JarvisOS (Jeff, 2026-12-02 and 12-06; board f9b7235a): what he sees
// on the page, on the home screen, and in the pushes, Discord posts and ntfy notes this
// server sends. "Control Room" stays only where something else depends on it: the repo,
// the launchd label, paths, routes, config keys, log prefixes (lowercase "control room
// on", which the log readers look for) and the approval card's cut marker, which the
// page, lib/approvals.mjs and the jarvis channel's e2e test all match as written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const webDir = join(serverDir, '..', 'web');
const OLD = 'Control Room';

// The cut marker and the two patterns that read it (kept on purpose, above).
const KEPT = [
  '⋯ ${n} code points cut by the Control Room ⋯',
  'cut by the (?:Control Room|channel) ⋯',
  'cut by the (?:channel|Control Room) ⋯'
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

test('no shown string in the server or the page says Control Room, except the kept cut marker', () => {
  const files = [
    ...walk(serverDir, ['.mjs']).filter(f => !f.startsWith(join(serverDir, 'test')) && !f.startsWith(join(serverDir, 'data')) && !f.includes('node_modules')),
    ...walk(join(webDir, 'src'), ['.js', '.jsx']),
    join(webDir, 'public', 'sw.js'),
    join(webDir, 'public', 'manifest.webmanifest'),
    join(webDir, 'index.html')
  ];
  assert.ok(files.length > 80, `the scan found the code (${files.length} files)`);
  const found = [];
  for (const file of files) {
    let text = code(readFileSync(file, 'utf8'));
    for (const k of KEPT) text = text.replaceAll(k, '');
    text.split('\n').forEach((line, i) => { if (line.includes(OLD)) found.push(`${relative(join(serverDir, '..'), file)}:${i + 1}: ${line.trim().slice(0, 120)}`); });
  }
  assert.deepEqual(found, []);
});

test('the kept cut marker is still the one the readers match', async () => {
  const { cutMarker } = await import('../lib/approvals.mjs');
  assert.equal(cutMarker(7), '⋯ 7 code points cut by the Control Room ⋯');
});
