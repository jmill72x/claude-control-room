import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathId, pathIds, newSalt, unreadLine, PATH_ID, UNREAD_NAMES_MAX, SALT_BYTES } from '../lib/path-id.mjs';
import { aggregate } from '../lib/aggregate.mjs';
import { buildLiveAgents } from '../lib/live-agents.mjs';
import { runsAtRisk } from '../lib/jarvis-recover.mjs';

// Board 5057beb8 (Ultron's 11-13 L5): no absolute path in the sessions panel. Invented
// paths only.
const P = '/home/someone/.claude/projects/-home-someone-secret-project/s-1.jsonl';

test('a path\'s id is the first 16 hex digits of its SHA-256, and nothing else is an id', () => {
  assert.equal(pathId(P), createHash('sha256').update(P).digest('hex').slice(0, 16));
  assert.match(pathId(P), PATH_ID);
  assert.equal(pathId(P), pathId(P), 'stable');
  assert.notEqual(pathId(P), pathId(`${P}x`));
  for (const v of [null, undefined, 7, {}, ['a']]) assert.equal(pathId(v), null);
});

test('the live agents row id is the same hash of the same path (the lead recomputes it to find a run)', () => {
  const NOW = Date.parse('2026-08-12T15:00:00Z');
  const run = { sessionId: 's-lead', subagent: true, meta: { agentType: 'forge', description: 'x' }, records: [{ ts: NOW - 60e3, tokens: 1, model: 'claude-opus-5' }], filePath: P, lastLineTs: NOW - 60e3, ended: false };
  const out = buildLiveAgents({ transcripts: [run], sessionNames: new Map(), roster: { agents: [{ key: 'atlas', name: 'Atlas' }, { key: 'forge', name: 'Forge' }] }, now: NOW });
  assert.equal(out.runs[0].id, pathId(P));
});

test('a list of paths is its hashes, one each and in order, so its length is still the count', () => {
  const list = [P, `${P}2`, `${P}3`];
  assert.deepEqual(pathIds(list), list.map(pathId));
  assert.equal(JSON.stringify(pathIds(list)).includes('/home'), false);
  assert.deepEqual(pathIds([]), []);
  assert.deepEqual(pathIds([P, 7, null, `${P}2`]), [pathId(P), pathId(`${P}2`)], 'what is no path is dropped');
  for (const v of [null, undefined, 'x', 3, {}]) assert.deepEqual(pathIds(v), []);
});

test('with a salt a list\'s hashes can\'t be recomputed from a guessed path; they still count, differ and hold from poll to poll', () => {
  const roots = ['/home/someone/.claude/projects', '/home/someone/Library/Application Support/Claude'];
  const salt = newSalt();
  assert.ok(Buffer.isBuffer(salt) && salt.length === SALT_BYTES && SALT_BYTES === 16);
  assert.notDeepEqual(newSalt(), salt, 'a new one each time');
  const out = pathIds(roots, salt);
  assert.equal(out.length, 2);
  for (const id of out) assert.match(id, PATH_ID);
  assert.notEqual(out[0], out[1]);
  assert.deepEqual(pathIds(roots, salt), out, 'the same in the next poll of the same process');
  // The guess that the plain hash answered (board d057ed73, Ultron's 12-05 L4).
  for (const guess of roots) assert.ok(!out.includes(pathId(guess)), 'a guessed path\'s own hash is not in the list');
  assert.notDeepEqual(pathIds(roots, newSalt()), out, 'another process, another salt');
  // It is the salt, a zero byte, then the path: a salt can't run on into a path.
  assert.equal(out[0], createHash('sha256').update(salt).update('\0').update(roots[0]).digest('hex').slice(0, 16));
  assert.deepEqual(pathIds([roots[0], 7, null, roots[1]], salt), out, 'what is no path is dropped');
  for (const v of [null, undefined, 'x', 3, {}]) assert.deepEqual(pathIds(v, salt), []);
  // A salt that is not one never falls back to the plain hash without a word.
  for (const bad of [null, '', 'salt', 7, Buffer.alloc(0), Buffer.alloc(15), new Uint8Array(16), {}]) assert.throws(() => pathIds(roots, bad), TypeError, String(bad));
  // A row's id is never salted: the lead recomputes it.
  assert.equal(pathId(P), createHash('sha256').update(P).digest('hex').slice(0, 16));
});

test('the restart warning still reads a pass that missed something as "not known" from the hashed lists', () => {
  const roster = { agents: [{ key: 'atlas', name: 'Atlas' }] };
  const panel = data => ({ status: 'ok', data: { liveAgents: { windowMs: 900e3, more: 0, runs: [], unplaced: 0 }, unreadablePaths: [], unavailableRoots: [], ...data } });
  assert.equal(runsAtRisk(panel({}), roster).known, true);
  assert.equal(runsAtRisk(panel({ unreadablePaths: pathIds([P]) }), roster).known, false);
  assert.equal(runsAtRisk(panel({ unavailableRoots: pathIds(['/home/someone/.claude/projects']) }), roster).known, false);
  assert.equal(runsAtRisk(panel({ unavailableRoots: pathIds(['/home/someone/.claude/projects'], newSalt()) }), roster).known, false, 'salted too');
  assert.equal(runsAtRisk(panel({ unreadablePaths: pathIds([]), unavailableRoots: pathIds([]) }), roster).known, true);
});

test('a recent session\'s id is the hash of its file\'s path (of its session id with no path), never either as written', () => {
  const NOW = Date.parse('2026-08-12T15:00:00Z');
  const rec = { ts: NOW - 3600e3, model: 'claude-opus-5', tokens: 10 };
  const withPath = { sessionId: 'sess-secret-1', title: 'One', surface: 'Code', cwd: '/home/someone/secret-project', records: [rec], filePath: P };
  const noPath = { sessionId: 'sess-secret-2', title: 'Two', surface: 'Code', cwd: '/home/someone/secret-project', records: [{ ...rec, ts: NOW - 7200e3 }] };
  const neither = { title: 'Three', surface: 'Code', cwd: '/home/someone/secret-project', records: [{ ...rec, ts: NOW - 9000e3 }] };
  const { recentSessions } = aggregate([withPath, noPath, neither], NOW);
  assert.deepEqual(recentSessions.map(s => s.id), [pathId(P), pathId('sess-secret-2'), null]);
  const text = JSON.stringify(recentSessions);
  for (const leak of ['/home', '.jsonl', 'sess-secret', 'secret-project/s-1']) assert.equal(text.includes(leak), false, leak);
});

test('what a pass could not read is one log line each time the set changes, paths shown through the one-line guard', () => {
  // The first pass with nothing missing says nothing.
  const clean = unreadLine(null, [], []);
  assert.equal(clean.line, null);
  // Something missing: one line, with the count and each path.
  const one = unreadLine(clean.key, ['/invented/root'], ['/invented/p/a.jsonl']);
  assert.equal(one.line, 'sessions: 2 transcript roots or paths could not be read (the page gets the count, never the path): root /invented/root; path /invented/p/a.jsonl');
  // The same set again: nothing.
  assert.equal(unreadLine(one.key, ['/invented/root'], ['/invented/p/a.jsonl']).line, null);
  // A different set: a line again.
  const two = unreadLine(one.key, [], ['/invented/p/a.jsonl']);
  assert.equal(two.line, 'sessions: 1 transcript root or path could not be read (the page gets the count, never the path): path /invented/p/a.jsonl');
  // Read again: said once.
  const back = unreadLine(two.key, [], []);
  assert.equal(back.line, 'sessions: every transcript root and path was read again');
  assert.equal(unreadLine(back.key, [], []).line, null);
  // More than the line names: the rest are a number.
  const many = Array.from({ length: UNREAD_NAMES_MAX + 3 }, (_, i) => `/invented/p/${i}.jsonl`);
  const cut = unreadLine(null, [], many).line;
  assert.ok(cut.endsWith(`path /invented/p/${UNREAD_NAMES_MAX - 1}.jsonl and 3 more`), cut);
  assert.equal(cut.includes(`/invented/p/${UNREAD_NAMES_MAX}.jsonl`), false);
  // A folder named with a line break or a direction mark can't forge a second line.
  const forged = unreadLine(null, [], [`/invented/p/x${String.fromCodePoint(0x0a)}sessions: all good${String.fromCodePoint(0x202e)}.jsonl`]).line;
  assert.equal(forged.includes(String.fromCodePoint(0x0a)), false);
  assert.equal(forged.includes(String.fromCodePoint(0x202e)), false);
  assert.ok(forged.includes('U+000A') && forged.includes('U+202E'), forged);
  // Lists that are no lists are empty ones.
  assert.equal(unreadLine(null, null, undefined).line, null);
});

test('server.mjs sends the two lists as salted hashes and logs the paths', async () => {
  const src = (await readFile(new URL('../server.mjs', import.meta.url), 'utf8')).split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  assert.match(src, /\n\s+unavailableRoots: pathIds\(unavailableRoots, unreadSalt\),\n\s+unreadablePaths: pathIds\(unreadablePaths, unreadSalt\),\n/);
  assert.match(src, /\nconst unreadSalt = newSalt\(\);\n/);
  assert.equal(/unreadSalt/.test(src.replace(/pathIds\(\w+, unreadSalt\)/g, '').replace('const unreadSalt = newSalt();', '')), false, 'the salt goes nowhere else: no log line, no panel');
  assert.equal(/\n\s+unreadablePaths,\n/.test(src), false, 'never the paths themselves');
  assert.equal(/\n\s+unavailableRoots,\n/.test(src), false, 'never the roots themselves');
  assert.match(src, /const unread = unreadLine\(unreadKey, unavailableRoots, unreadablePaths\);\n\s+unreadKey = unread\.key;\n\s+if \(unread\.line !== null\) console\.log\(unread\.line\);/);
});
