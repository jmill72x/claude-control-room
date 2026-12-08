// Ultron's 12-07 L1 (board e62e89af): a path the sessions read can never read held the
// idle wake-up for days (sessions-partial). The collector now says which of its misses
// could hide a run live now (`unreadableRecentPaths`, collectors/sessions.mjs): every
// folder it could not list and every transcript it could not stat, and a transcript or
// .meta.json it could not read (or read in part) only while the transcript was written
// within MISSED_RECENT_MS; never a Cowork session file. The idle check reads the count
// (lib/live-agents.mjs, sessionsMayHideRun). Invented files in temp folders only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectSessions, readSubagentMeta } from '../collectors/sessions.mjs';
import { parseTranscriptFile } from '../lib/parse-transcript.mjs';
import { MISSED_RECENT_MS, LIVE_WINDOW_MS, BACKGROUND_MAX_MS, FUTURE_MAX_MS, sessionsMayHideRun, sessionsMissedSome } from '../lib/live-agents.mjs';

const MIN = 60e3, HOUR = 60 * MIN;

async function scratch(t) {
  const dir = await mkdtemp(join(tmpdir(), 'recent-missed-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  return dir;
}

const line = (id, at) => JSON.stringify({
  type: 'assistant', timestamp: new Date(at).toISOString(), sessionId: 'sess-r', requestId: `req_${id}`,
  message: { id: `msg_${id}`, model: 'claude-opus-5', role: 'assistant', content: [{ type: 'text' }], usage: { input_tokens: 3, output_tokens: 2 } }
}) + '\n';

// A file written at `at` (its mtime), holding one request of that time.
async function transcript(path, at) {
  await writeFile(path, line(path.split('/').pop(), at));
  await utimes(path, new Date(at), new Date(at));
}

test('the window: a run can be live that long after its transcript was last written, and no longer', () => {
  assert.equal(MISSED_RECENT_MS, Math.max(LIVE_WINDOW_MS, BACKGROUND_MAX_MS) + FUTURE_MAX_MS);
  assert.equal(MISSED_RECENT_MS, 2 * HOUR + 5 * MIN);
});

test('an unreadable transcript or meta file counts only while the transcript is recent; a Cowork session file never', async t => {
  const now = Date.now();
  const root = await scratch(t);
  const project = join(root, 'proj');
  const subagents = join(project, 'sess-r', 'subagents');
  await mkdir(subagents, { recursive: true });
  const oldBad = join(project, 'old-bad.jsonl');
  const newBad = join(project, 'new-bad.jsonl');
  const edgeBad = join(project, 'edge-bad.jsonl');
  const pastEdge = join(project, 'past-edge.jsonl');
  const good = join(project, 'good.jsonl');
  await transcript(oldBad, now - 3 * 24 * HOUR);
  await transcript(newBad, now - 10 * MIN);
  // The window's edge, exact to the millisecond: utimes keeps it on APFS.
  await transcript(edgeBad, now - MISSED_RECENT_MS);
  await transcript(pastEdge, now - MISSED_RECENT_MS - 1000);
  await transcript(good, now - 5 * MIN);
  // Two subagents with broken meta files: one old, one recent.
  const oldAgent = join(subagents, 'agent-old.jsonl');
  const newAgent = join(subagents, 'agent-new.jsonl');
  await transcript(oldAgent, now - 5 * HOUR);
  await transcript(newAgent, now - 1 * MIN);
  await writeFile(join(subagents, 'agent-old.meta.json'), '{"agentType": ');
  await writeFile(join(subagents, 'agent-new.meta.json'), '{"agentType": ');
  // A malformed Cowork session file, in a Cowork root.
  const cowork = join(root, 'cowork');
  await mkdir(cowork);
  const coworkFile = join(cowork, 'local_broken.json');
  await writeFile(coworkFile, '{"sessionId": ');

  const failing = new Set([oldBad, newBad, edgeBad, pastEdge]);
  const readTranscript = async (file, surface) => {
    if (failing.has(file)) throw Object.assign(new Error('read failed'), { code: 'EIO' });
    return parseTranscriptFile(file, surface);
  };
  const out = await collectSessions({ roots: [{ root: project, surface: 'Code' }, { root: cowork, surface: 'Cowork' }], readTranscript, now });
  const oldMeta = join(subagents, 'agent-old.meta.json');
  const newMeta = join(subagents, 'agent-new.meta.json');
  for (const p of [oldBad, newBad, edgeBad, pastEdge, oldMeta, newMeta, coworkFile]) assert.ok(out.unreadablePaths.includes(p), `${p.split('/').pop()} is still reported`);
  assert.deepEqual([...out.unreadableRecentPaths].sort(), [edgeBad, newBad, newMeta].sort());
  // The good one is read as before.
  assert.ok(out.transcripts.some(x => x.filePath === good));
});

test('a folder that could not be listed, or a tree cut at its depth, always counts, in either walk; a stat that failed counts', async t => {
  const now = Date.now();
  const root = await scratch(t);
  let deep = root;
  for (let i = 1; i <= 13; i++) deep = join(deep, `lvl${i}`);
  await mkdir(deep, { recursive: true });
  const code = await collectSessions({ roots: [{ root, surface: 'Code' }], now });
  assert.deepEqual(code.unreadableRecentPaths, [deep], 'the jsonl walk');
  const cowork = await collectSessions({ roots: [{ root, surface: 'Cowork' }], now });
  assert.deepEqual(cowork.unreadableRecentPaths, [deep], 'both walks: once');
  assert.deepEqual(cowork.unreadablePaths, [deep]);

  // A transcript whose stat fails: its age is unknown, so it counts.
  let n = 0;
  const file = join(root, 'gone.jsonl');
  await transcript(file, now - 9 * 24 * HOUR);
  const statFile = async p => {
    if (p === file) { n++; throw Object.assign(new Error('no'), { code: 'EACCES' }); }
    return stat(p);
  };
  const out = await collectSessions({ roots: [{ root, surface: 'Code' }], statFile, now });
  assert.equal(n, 1);
  assert.ok(out.unreadableRecentPaths.includes(file), 'a failed stat counts, however old the file');
});

test('a transcript read only in part (a line too long) counts while recent, not when old', async t => {
  const now = Date.now();
  const root = await scratch(t);
  const recent = join(root, 'recent.jsonl');
  const old = join(root, 'old.jsonl');
  for (const [file, at] of [[recent, now - 20 * MIN], [old, now - 6 * HOUR]]) {
    await writeFile(file, line(file, at) + 'x'.repeat(3000) + '\n');
    await utimes(file, new Date(at), new Date(at));
  }
  const readTranscript = (f, surface) => parseTranscriptFile(f, surface, { maxLineBytes: 1000 });
  const cache = new Map();
  for (const pass of ['first', 'cached']) {
    const out = await collectSessions({ roots: [{ root, surface: 'Code' }], readTranscript, cache, now });
    assert.deepEqual([...out.unreadablePaths].sort(), [old, recent].sort(), pass);
    assert.deepEqual(out.unreadableRecentPaths, [recent], pass);
  }
});

test('a broken meta file stops counting once its transcript ages past the window (same file, later pass)', async t => {
  const root = await scratch(t);
  const subagents = join(root, 's', 'subagents');
  await mkdir(subagents, { recursive: true });
  const at = Date.now() - 30 * MIN;
  const file = join(subagents, 'agent-x.jsonl');
  await transcript(file, at);
  await writeFile(join(subagents, 'agent-x.meta.json'), '[]');
  const cache = new Map();
  const roots = [{ root, surface: 'Code' }];
  const first = await collectSessions({ roots, cache, readMeta: readSubagentMeta, now: at + 30 * MIN });
  assert.equal(first.unreadableRecentPaths.length, 1);
  const later = await collectSessions({ roots, cache, readMeta: readSubagentMeta, now: at + MISSED_RECENT_MS + 1 });
  assert.equal(later.unreadablePaths.length, 1, 'still reported');
  assert.deepEqual(later.unreadableRecentPaths, [], 'but it can hide no live run');
});

test('the age cutoff and the window both run on the `now` given', async t => {
  const root = await scratch(t);
  const at = Date.now() - HOUR;
  await transcript(join(root, 'a.jsonl'), at);
  const roots = [{ root, surface: 'Code' }];
  assert.equal((await collectSessions({ roots, now: at + HOUR })).transcripts.length, 1);
  assert.equal((await collectSessions({ roots, now: at + 8 * 24 * HOUR })).transcripts.length, 0, 'a week on, the file is past the cutoff');
});

// server.mjs can't run in a test: its sessions panel must carry the count.
test('server.mjs: the sessions panel sends the count of recent misses, never their paths', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(src, /const \{ transcripts, coworkSessions, unavailableRoots, unreadablePaths, unreadableRecentPaths, sessionNames, closedSessions \} = await collectSessions\(\{ cache: transcriptCache \}\);/);
  assert.match(src, /\n {4}unreadableRecent: unreadableRecentPaths\.length,\n/);
  assert.equal(src.split('unreadableRecentPaths').length - 1, 2, 'read once, sent as a count');
});

test('sessionsMayHideRun: a root, or any count but exactly 0, may hide a run; the restart warning keeps the wider rule', () => {
  const whole = { unavailableRoots: [], unreadablePaths: ['a'], unreadableRecent: 0 };
  assert.equal(sessionsMayHideRun(whole), false);
  assert.equal(sessionsMissedSome(whole), true, 'the restart warning still says "not known"');
  assert.equal(sessionsMayHideRun({ ...whole, unavailableRoots: ['r'] }), true);
  assert.equal(sessionsMayHideRun({ ...whole, unavailableRoots: undefined }), true);
  assert.equal(sessionsMayHideRun({ ...whole, unreadableRecent: 1 }), true);
  for (const bad of [undefined, null, '0', -1, 0.5, false, []]) assert.equal(sessionsMayHideRun({ ...whole, unreadableRecent: bad }), true, String(bad));
  assert.equal(sessionsMayHideRun(null), true);
});
