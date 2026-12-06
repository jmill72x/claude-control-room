// A transcript line dated ahead of the clock is no time (board d057ed73, Ultron's 12-05
// L7). The live list has had the rule since board 5057beb8 (lib/live-agents.mjs,
// FUTURE_MAX_MS); here it reaches the three other readers of a transcript's times in the
// sessions pass: threadTimes (a thread's newest request, which closes cards and ends
// waits), endedThreads (a subagent's stop) and runIds (which file of a thread wrote
// last). Every name, id and time is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { threadTimes, threadPast, cardThreads } from '../lib/approval-wait.mjs';
import { endedThreads, runIds, FUTURE_MAX_MS } from '../lib/live-agents.mjs';
import { agentKey, confirmWaits } from '../lib/needs-you.mjs';
import { pathId } from '../lib/path-id.mjs';

const MIN = 60e3;
const NOW = new Date(2026, 11, 6, 9, 0).getTime(); // local
const NEXT_YEAR = NOW + 365 * 24 * 60 * MIN;
const SID = 'a1b2c3d4-0000-4000-8000-0000000000aa';
const AGENT = 'a00000000000000c1';
const KEY = agentKey(AGENT);
const own = (records, extra = {}) => ({ sessionId: SID, subagent: false, filePath: `/home/someone/.claude/projects/-x/${SID}.jsonl`, records, ...extra });
const sub = (records, extra = {}) => ({ sessionId: SID, subagent: true, filePath: `/home/someone/.claude/projects/-x/${SID}/subagents/agent-${AGENT}.jsonl`, records, ...extra });

test('threadTimes: a request dated more than five minutes ahead is passed over; the thread\'s time is its newest that is not', () => {
  const t = threadTimes([own([{ ts: NOW - 10 * MIN }, { ts: NEXT_YEAR }]), sub([{ ts: NOW - 3 * MIN }, { ts: NOW + FUTURE_MAX_MS + 1 }])], NOW).get(SID);
  assert.equal(t.main, NOW - 10 * MIN);
  assert.equal(t.agents.get(KEY), NOW - 3 * MIN);
  // The edge: exactly five minutes ahead is a clock a little off, and still a time.
  assert.equal(threadTimes([own([{ ts: NOW + FUTURE_MAX_MS }])], NOW).get(SID).main, NOW + FUTURE_MAX_MS);
  assert.equal(threadTimes([own([{ ts: NOW + FUTURE_MAX_MS + 1 }])], NOW).get(SID).main, -Infinity, 'read, with no request that counts');
  assert.equal(threadTimes([sub([{ ts: NEXT_YEAR }])], NOW).get(SID).agents.get(KEY), -Infinity);
  // With no clock given it is the machine's: a line dated next year is still passed over.
  assert.equal(threadTimes([own([{ ts: Date.now() - MIN }, { ts: Date.now() + 365 * 24 * 60 * MIN }])]).get(SID).main < Date.now(), true);
  // Two files of one thread: the forged one does not become the thread's newest, nor its open calls the thread's.
  const real = sub([{ ts: NOW - 2 * MIN }], { openTools: [{ name: 'Bash', at: NOW - 2 * MIN }] });
  const forged = sub([{ ts: NEXT_YEAR }], { filePath: real.filePath.replace('/subagents/', '/subagents/old/'), openTools: [] });
  for (const order of [[real, forged], [forged, real]]) {
    const both = threadTimes(order, NOW).get(SID);
    assert.equal(both.agents.get(KEY), NOW - 2 * MIN);
    assert.deepEqual(both.agentsOpen.get(KEY), [{ name: 'Bash', at: NOW - 2 * MIN }]);
  }
});

test('a forged line dated next year no longer puts a thread past its card, or ends a permission wait', () => {
  // The lead's thread waits at a Bash prompt written at NOW - 2 min; a line dated next year sits after it.
  const waiting = own([{ ts: NOW - 2 * MIN }, { ts: NEXT_YEAR }], { openTools: [{ name: 'Bash', at: NOW - 2 * MIN }] });
  const relayedAt = NOW - 2 * MIN + 1000;
  const threads = threadTimes([waiting], NOW);
  const refs = cardThreads(threads, [SID], 'Bash', relayedAt);
  assert.deepEqual(refs, [{ sessionId: SID, agent: null, name: 'Bash', toolAt: NOW - 2 * MIN }], 'the card finds its thread');
  assert.equal(threadPast(threads, refs[0]), false, 'still at its prompt');
  // Read with no cut (a clock a year on), the same transcript is what it was before: no thread found at all.
  const uncut = threadTimes([waiting], NEXT_YEAR);
  assert.deepEqual(cardThreads(uncut, [SID], 'Bash', relayedAt), []);
  assert.equal(threadPast(uncut, refs[0]), true, 'and a card already on it read as answered');
  // The hooks' wait: confirmed held by the cut reading, ended by the uncut one.
  const wait = [{ sessionId: SID, kind: 'permission', since: NOW - 2 * MIN + 2000 }];
  assert.equal(confirmWaits(wait, new Map(), threads, NOW).list.length, 1);
  assert.equal(confirmWaits(wait, new Map(), uncut, NOW).list.length, 0);
});

test('endedThreads: a stop dated more than five minutes ahead ends no ask and puts no thread past its card', () => {
  const stopped = at => sub([{ ts: NOW - 10 * MIN }], { stoppedAt: at });
  assert.deepEqual([...(endedThreads([stopped(NOW - MIN)], NOW).get(SID) ?? [])], [[KEY, NOW - MIN]]);
  assert.deepEqual([...(endedThreads([stopped(NOW + FUTURE_MAX_MS)], NOW).get(SID) ?? [])], [[KEY, NOW + FUTURE_MAX_MS]], 'the edge is kept');
  assert.equal(endedThreads([stopped(NOW + FUTURE_MAX_MS + 1)], NOW).size, 0);
  assert.equal(endedThreads([stopped(NEXT_YEAR)], NOW).size, 0);
  // Which is what kept a card open: a stop at or after the card's call reads as past it.
  const threads = threadTimes([sub([{ ts: NOW - 2 * MIN }], { openTools: [{ name: 'Bash', at: NOW - 2 * MIN }] })], NOW);
  const ref = { sessionId: SID, agent: KEY, name: 'Bash', toolAt: NOW - 2 * MIN };
  assert.equal(threadPast(threads, ref, endedThreads([stopped(NEXT_YEAR)], NOW).get(SID) ?? null), false);
  assert.equal(threadPast(threads, ref, new Map([[KEY, NEXT_YEAR]])), true, 'what the forged stop did before');
});

test('runIds: of a thread\'s two files, the one that wrote last by a time that is not ahead', () => {
  const real = sub([{ ts: NOW - 2 * MIN }]);
  const forged = sub([{ ts: NOW - 60 * MIN }, { ts: NEXT_YEAR }], { filePath: real.filePath.replace('/subagents/', '/subagents/old/') });
  for (const order of [[real, forged], [forged, real]]) assert.equal(runIds(order, NOW).get(SID).get(KEY), pathId(real.filePath));
  // Read a year on, the other file did write last.
  assert.equal(runIds([real, forged], NEXT_YEAR).get(SID).get(KEY), pathId(forged.filePath));
  // The edge, and a file with nothing but lines ahead: it is still a file of the thread.
  const edge = sub([{ ts: NOW + FUTURE_MAX_MS }], { filePath: forged.filePath });
  assert.equal(runIds([real, edge], NOW).get(SID).get(KEY), pathId(edge.filePath));
  const past = sub([{ ts: NOW + FUTURE_MAX_MS + 1 }], { filePath: forged.filePath });
  assert.equal(runIds([real, past], NOW).get(SID).get(KEY), pathId(real.filePath));
  assert.equal(runIds([past], NOW).get(SID).get(KEY), pathId(past.filePath));
});

test('server.mjs reads all three by the sessions pass\'s own clock', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  const pass = src.slice(src.indexOf("registry.register('sessions'"), src.indexOf("registry.register('board'"));
  assert.match(pass, /\n {2}const now = Date\.now\(\);\n/);
  assert.match(pass, /const ended = endedThreads\(transcripts, now\);/);
  assert.match(pass, /\n {2}threadsNow = threadTimes\(transcripts, now\);\n {2}runIdsNow = runIds\(transcripts, now\);\n/);
});
