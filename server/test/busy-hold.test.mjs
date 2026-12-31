// A message sent while the lead is in the middle of a step waits for the turn's end (lib/busy-hold.mjs):
// what a session file says of a turn, when a message waits and when it goes, what never waits, and the
// same over the real socket with an invented session file. Every word and id here is invented; nothing
// touches :8322, data/ or a real session.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer, request } from 'node:http';
import { appendFile, mkdtemp, open, readdir, readFile, rename, rm, symlink, truncate, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createBusyHold, createTurnReader, handedRow, isTypedStop, tapThatApprovesNothing, turnRow,
  beganByOther, BUSY_HOLD_KILL_FILE, HANDED_MS, HOLD_MAX_MS, HOLD_ON, HOOK_SLACK_MS, LATELY_MS, LOOK_LIMIT_MS, LOOK_MS, OLD_PAGE_MAX_MS, SETTLE_MS, SHOW_MS, STEP_LATELY_MS, TAILS, UNKNOWN_SAY_MS
} from '../lib/busy-hold.mjs';
import { asksAnything, asksFor, isPlainOk, limitsMore, mayBeOk, mayChangeOne, mayChangeStep, PLAIN_OK_MAX, setsLimit, STEP_NAME_MAX, stepOf } from '../lib/ok-words.mjs';
import { ASK_AGAIN_SAY, askAgainRef } from '../lib/refused-note.mjs';
import { HOUR_SAY, UNDO_SAY, hourRef, undoRef } from '../lib/coming-note.mjs';
import { PLAN_SAY, noRef, noSay, planRef, yesRef, yesSay } from '../lib/ready-note.mjs';
import { PLAIN_SAY } from '../lib/ref-note.mjs';
import { SWAP_SAY } from '../lib/story-note.mjs';
import { choiceRef, choiceSay } from '../lib/choice-note.mjs';
import { allowedNote, deniedNote } from '../lib/waited-note.mjs';
import { createChatStore, lineOf } from '../lib/chat-store.mjs';
import { createSocketRouter, SESSION_HEADER } from '../lib/chat-socket.mjs';
import { STALE_SEND_MS } from '../lib/chat-late.mjs';
import { createLeadTurn } from '../lib/lead-turn.mjs';
import { createDeviceStore, COOKIE_NAME, PAIR_COOKIE_NAME } from '../lib/chat-devices.mjs';
import { chatState, createChatRoutes } from '../lib/chat-routes.mjs';

const T0 = Date.UTC(2026, 11, 30, 15, 0, 0);
const iso = t => new Date(t).toISOString();
// The rows of a session file, in the shapes Claude Code 2.1.354 writes them.
const base = t => ({ isSidechain: false, sessionId: 'lead-1', timestamp: iso(t) });
const prompt = t => ({ ...base(t), type: 'user', message: { role: 'user', content: 'water the ferns' }, origin: { kind: 'task-notification' } });
const channelTurn = (t, id) => ({ ...base(t), type: 'user', isMeta: true, message: { role: 'user', content: `<channel source="x" chat_id="jos" message_id="${id}">hello</channel>` }, origin: { kind: 'channel', server: 'x' } });
const midStep = (t, id) => ({ ...base(t), type: 'attachment', attachment: { type: 'queued_command', prompt: `<channel source="x" chat_id="jos" message_id="${id}">hello</channel>`, origin: { kind: 'channel', server: 'x' } } });
const uses = t => ({ ...base(t), type: 'assistant', message: { id: `m${t}`, stop_reason: 'tool_use', content: [{ type: 'tool_use', id: `u${t}`, name: 'Bash', input: {} }] } });
const result = t => ({ ...base(t), type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'u', content: 'ok' }] }, toolUseResult: {} });
const answer = t => ({ ...base(t), type: 'assistant', message: { id: `m${t}`, stop_reason: 'end_turn', content: [{ type: 'text', text: 'done' }] } });
const turnOver = t => ({ ...base(t), type: 'system', subtype: 'turn_duration', durationMs: 5 });
const jsonl = rows => rows.map(r => `${JSON.stringify(r)}\n`).join('');

// ---- what a row says ----

test('a prompt and a tool\'s result open a turn, a last answer and the turn\'s own closing row end it, and the rest say nothing', () => {
  assert.deepEqual(turnRow(prompt(T0)), { open: true, at: T0, prompt: true });
  assert.deepEqual(turnRow(channelTurn(T0, 'a')), { open: true, at: T0, prompt: true });
  assert.deepEqual(turnRow(result(T0)), { open: true, at: T0, prompt: true });
  assert.deepEqual(turnRow(uses(T0)), { open: true, at: T0, prompt: false });
  assert.equal(turnRow({ ...uses(T0), message: { stop_reason: null, content: [] } }).open, true, 'an answer still being written');
  assert.deepEqual(turnRow(answer(T0)), { open: false, at: T0, prompt: false });
  assert.equal(turnRow({ ...answer(T0), isApiErrorMessage: true, message: { stop_reason: 'stop_sequence', content: [] } }).open, false, 'the API refused');
  assert.deepEqual(turnRow(turnOver(T0)), { open: false, at: T0, prompt: false });
  assert.equal(turnRow({ ...prompt(T0), message: { content: [{ type: 'text', text: '[Request interrupted by user]' }] } }).open, false);
  const nothing = [
    { ...prompt(T0), isSidechain: true }, { ...answer(T0), isSidechain: true }, midStep(T0, 'a'),
    { ...prompt(T0), isCompactSummary: true }, { ...base(T0), type: 'system', subtype: 'compact_boundary' }, { ...base(T0), type: 'queue-operation', operation: 'enqueue', content: 'x' },
    { ...prompt(T0), message: { content: '<local-command-stdout>ok</local-command-stdout>' } }, { ...prompt(T0), message: { content: '<command-name>/model</command-name>' } },
    { ...prompt(T0), timestamp: 'soon' }, { type: 'user' }, null, 7, [], 'x'
  ];
  for (const row of nothing) assert.equal(turnRow(row), null, JSON.stringify(row));
});

test('how a message arrived is read from the kind of row that names it', () => {
  assert.equal(handedRow(channelTurn(T0, 'a')), 'own');
  assert.equal(handedRow(midStep(T0, 'a')), 'midStep');
  for (const row of [prompt(T0), result(T0), uses(T0), { ...midStep(T0, 'a'), attachment: { type: 'mcp_instructions_delta' } }, { ...base(T0), type: 'queue-operation', operation: 'remove' }, null]) assert.equal(handedRow(row), null);
});

test('a typed stop is known by its first word, whatever its case and what stands before it', () => {
  for (const text of ['stop', 'STOP', 'Stop.', '  wait, not yet', 'Wait\u2014the other one', '"stop" that', '\u2026 stop it', 'Stop!', 'WAIT', '- wait']) assert.equal(isTypedStop({ text }), true, text);
  for (const text of ['stopping by later', 'waiting for you', 'waiter', 'don\'t stop', 'please wait', 'nonstop', 'stop2', '', '   ']) assert.equal(isTypedStop({ text }), false, text);
  assert.equal(isTypedStop({}), false);
});

// ---- reading the file ----

async function files() {
  const dir = await mkdtemp(join(tmpdir(), 'busy-read-'));
  const path = join(dir, 'lead-1.jsonl');
  const env = { dir, path, leads: [{ sessionId: 'lead-1', mains: [path] }], ended: null, seen: [], ids: [] };
  env.reader = (more = {}) => createTurnReader({ leads: () => env.leads, endedAt: () => env.ended, watch: { ids: () => env.ids, saw: (id, how) => env.seen.push([id, how]) }, ...more });
  env.done = () => rm(dir, { recursive: true, force: true });
  return env;
}
const SINCE = 1;

test('the file\'s last word on the turn is the answer, read on from look to look', async () => {
  const env = await files();
  try {
    await writeFile(env.path, jsonl([prompt(T0), uses(T0 + 1), result(T0 + 2)]));
    const reader = env.reader();
    assert.deepEqual(await reader.look(SINCE), { is: 'open', at: T0 + 2, other: true });
    await appendFile(env.path, jsonl([{ ...base(T0 + 3), type: 'queue-operation', operation: 'enqueue', content: 'x' }]));
    assert.deepEqual(await reader.look(SINCE), { is: 'open', at: T0 + 2, other: true }, 'a row that says nothing changes nothing');
    await appendFile(env.path, jsonl([answer(T0 + 9), turnOver(T0 + 10)]));
    assert.deepEqual(await reader.look(SINCE), { is: 'over', at: T0 + 10 });
    await appendFile(env.path, jsonl([prompt(T0 + 20)]));
    assert.deepEqual(await reader.look(SINCE), { is: 'open', at: T0 + 20, other: true });
    assert.deepEqual(await env.reader().look(SINCE), { is: 'open', at: T0 + 20, other: true }, 'the same from a first look');
  } finally { await env.done(); }
});

const began = (t, kind, chat) => ({ ...base(t), type: 'user', message: { content: chat ? `<channel source="x" chat_id="${chat}" message_id="a">hello</channel>` : 'hello' }, ...(kind ? { origin: { kind } } : {}) });

test('H2: what began a turn: a report, an event or a card\'s notice is something else\'s; his own, and all that is not known, is his', () => {
  for (const row of [began(T0, 'task-notification'), began(T0, 'peer'), began(T0, 'channel', 'jos-events'), began(T0, 'channel', 'jos-cards')]) assert.equal(beganByOther(row), true, JSON.stringify(row));
  for (const row of [began(T0, 'channel', 'jos'), began(T0, 'channel', 'jos-stop'), began(T0, 'channel', '123'), began(T0, 'channel'), began(T0, 'human'), began(T0, 'new'), began(T0), result(T0), uses(T0), null]) assert.equal(beganByOther(row), false, JSON.stringify(row));
  // His own words can't pass for an event's.
  const quoting = channelTurn(T0, 'a');
  quoting.message.content = '<channel source="x" chat_id="jos" message_id="a">see <channel chat_id="jos-events"></channel>';
  assert.equal(beganByOther(quoting), false);
});

// A tag as the channel (0.4.18) writes it for a reply that did not reach him, its fields in its order.
const unsent = t => ({ ...channelTurn(t, 'a'), message: { role: 'user', content: '<channel source="x" chat_id="jos-unsent" user="system" why="long" reply_id="r1" reply_to="a" queued="2026-12-30T14:00:00.000Z" ts="2026-12-30T15:00:00.000Z">\n[unsent] A reply of yours did not reach him.\n</channel>' } });

test('a turn that the channel\'s word of an unsent reply began is not his; his own message that quotes one is', async () => {
  assert.equal(beganByOther(unsent(T0)), true);
  const quoting = channelTurn(T0, 'a');
  quoting.message.content = '<channel source="x" chat_id="jos" message_id="a" user="jeff">what is chat_id="jos-unsent"? <channel chat_id="jos-unsent" user="system"></channel>';
  assert.equal(beganByOther(quoting), false);
  const env = await files();
  try {
    const rows = [channelTurn(T0, 'a'), answer(T0 + 1), unsent(T0 + 2), uses(T0 + 3), result(T0 + 4)];
    await writeFile(env.path, jsonl(rows));
    assert.deepEqual(await env.reader().look(SINCE), { is: 'open', at: T0 + 4, other: true }, 'on a first look');
    await writeFile(env.path, jsonl(rows.slice(0, 2)));
    const reader = env.reader();
    assert.equal((await reader.look(SINCE)).is, 'over');
    await appendFile(env.path, jsonl(rows.slice(2)));
    assert.deepEqual(await reader.look(SINCE), { is: 'open', at: T0 + 4, other: true }, 'read on');
  } finally { await env.done(); }
});

test('H2: whose turn is open is read back to its first row, on a first look and while reading on', async () => {
  const env = await files();
  const wide = { ...result(T0 + 3), toolUseResult: { stdout: 'x'.repeat(5000) } };
  const mine = t => began(t, 'channel', 'jos');
  try {
    for (const [name, rows, other] of [
      ['a report', [mine(T0), answer(T0 + 1), prompt(T0 + 2), wide, uses(T0 + 4)], true],
      ['his own', [prompt(T0), answer(T0 + 1), mine(T0 + 2), wide, uses(T0 + 4)], false],
      ['no origin after an end', [prompt(T0), answer(T0 + 1), began(T0 + 2), uses(T0 + 4)], false],
      ['a new one while the last looked open', [prompt(T0), uses(T0 + 1), mine(T0 + 2), uses(T0 + 3)], false],
      ['the other way round', [mine(T0), uses(T0 + 1), prompt(T0 + 2), uses(T0 + 3)], true],
      ['one of his mid-step changes nothing', [prompt(T0), uses(T0 + 1), midStep(T0 + 2, 'a'), result(T0 + 3)], true]
    ]) {
      await writeFile(env.path, jsonl(rows));
      assert.equal((await env.reader({ tails: [400, 1200, 64 * 1024] }).look(SINCE)).other, other, `${name}, at first`);
      await writeFile(env.path, jsonl(rows.slice(0, 1)));
      const reader = env.reader();
      await reader.look(SINCE);
      for (const row of rows.slice(1)) { await appendFile(env.path, jsonl([row])); await reader.look(SINCE); }
      assert.equal((await reader.look(SINCE)).other, other, `${name}, read on`);
    }
    // Further back than it reads: his, so what is no plain OK goes at once.
    await writeFile(env.path, jsonl([prompt(T0), wide, uses(T0 + 4)]));
    assert.deepEqual(await env.reader({ tails: [400] }).look(SINCE), { is: 'open', at: T0 + 4, other: false });
  } finally { await env.done(); }
});

// Messages with an OK in them, all invented: whether each may wait with no other OK of his lately, and
// whether it may behind one.
const PHOTO = [{ id: 'x', type: 'image/png' }], SOUND = [{ id: 'x', type: 'audio/mp4' }];
const WAITS = [
  ['C&P'], ['C&P all'], ['C&P everything'], ['C&P, thanks'], ['Looks good, C&P'], ['Sorry it took so long.\nC&P', false],
  ['The ferns are back in their pots\nC&P'],
  ['I have asked for this like 6 times today. C&P all'], ['Asked like 6 times today C&P all'], ['The H200 pump still drips\n\nC&P all'],
  ['It still hasn\'t landed. C&P'],
  ['C&P\n\nHow do I water the ferns when I travel? There is no way I can carry the big can, and I don\'t really need the hose for that. It is not on my way.'],
  ['Is the gate painted?\n\nC&P\n\nAnd what about the hedge?'], ['Did it go?\r\nC and P\r\nthanks'],
  ['C&P, and yes to Fernwood'], ['C&P all and fix this issue'],
  ['C&P everything\nHave you seen https://example.test/a?b=1&c=not?'], ['C&P everything https://example.test/a?only=2'],
  [`${'The ferns are fine. '.repeat(400)}\nC&P`],
  ['C&P', true, SOUND], ['The ferns, as asked.\nC&P', false, PHOTO],
  // It says which.
  ['C&P 1 3', false], ['C&P #2', false], ['C&P one and three', false], ['1. C&P\n2. no', false], ['1. C&P\n2. fine', false],['C&P the ferns', false], ['C&P - ferns', false], ['C&P (ferns)', false], ['The ferns one, C&P', false], ['ferns: C&P', false],
  // It speaks of one.
  ['you broke the C&P', false], ['why did you C&P that', false], ['how did Fern C&P that', false], ['I didn\'t C&P that', false], ['C&P is wrong', false],
  // Another line takes something back.
  ['C&P\nJust the ferns', false], ['C&P. No hedge', false], ['Actually, C&P all', false], ['C&P\n- oh and please don\u2019t land the hedge', false], ['C&P. The first should not land', false],
  ['C&P\nThe hedge looks odd, please undo it', false], ['C&P\nThat was great, leave the hedge', false], ['C&P\nthe ferns \u2014 skip the hedge', false], ['C&P\nI changed my mind on the hedge', false], ['never mind the hedge\nC&P', false], ['C&P\n2) hold the hedge', false], ['C&P\nOh and please not the hedge', false], ['C&P\nCan you undo the hedge', false],
  // Without a C&P.
  ['Yes'], ['yes to both'], ['Yes, both please'], ['yep to both'], ['ok both', false], ['Okay, both', false], ['both ok', false], ['ok, yes to both', false], ['do both', false], ['Go ahead'], ['go ahead please'], ['approved'], ['yes 2', false], ['B', false], ['(b)', false]
].map(([text, behind = true, attachments = []]) => ({ text, behind, attachments }));
const GO = [
  'C&P?', 'Can you C&P all?', 'C&P but not 2', 'C&P. C&P all?', 'C&P 1. Don\'t C&P 2', 'C&P all, not the ferns\nthanks', 'C&P - no wait', 'C&P... no', 'C&P \u{1F44E}', 'don\u2019t C&P', 'I C&P\'d it', 'the CNPs', 'C/P', 'cp',
  'yes\nthe ferns are fine', 'yes, the ferns', 'yes?', 'approved, all of it', `yes${' '.repeat(60)}1`, 'go', 'ahead', '1 3', 'all', 'ok then', 'g', 'a b', 'yesno', '', 'how are the ferns'
];

test('H2: what may wait: a C&P whose own sentence has no limit and no question, whatever stands beside it; a yes or a letter only by itself', () => {
  for (const m of WAITS) { assert.equal(isPlainOk(m), true, m.text.slice(0, 80)); assert.equal(mayChangeOne(m), !m.behind, `behind another: ${m.text.slice(0, 80)}`); assert.equal(mayBeOk(m), true); }
  for (const text of GO) assert.equal(isPlainOk({ text }), false, text);
  for (const text of ['c&p', 'C & P', 'C and P', 'CNP', 'cnp.', 'C&p', 'C&P!!', 'C&P\n', 'yes!', 'b)', '\uFF23&\uFF30']) assert.equal(isPlainOk({ text }), true, text);
  for (const limit of ['no', 'not 2', 'don\'t', 'don\u2019t', 'dont', 'stop', 'wait', 'hold', 'cancel', 'except 2', 'but', 'only 1', 'just 1', 'skip 2', 'leave 2', 'later', 'until noon', 'after lunch', 'if it rains', 'unless it rains', 'instead', 'when?']) {
    for (const text of [`C&P ${limit}`, `C&P all, ${limit}`, `The ferns are fine\n${limit.replace('?', '')} C&P${limit === 'when?' ? '?' : ''}\nthanks`]) assert.equal(isPlainOk({ text }), false, text);
    // In another line of the same message it is read with it; behind another OK it may take that one back.
    if (limit !== 'when?') { const m = { text: `C&P\n${limit}` }; assert.deepEqual([isPlainOk(m), mayChangeOne(m)], [true, true], m.text); }
  }
  for (const text of ['yes', 'B']) assert.equal(isPlainOk({ text, attachments: PHOTO }), false, 'with a photo');
  for (const m of [null, {}, { text: 7 }]) { assert.equal(isPlainOk(m), false); assert.equal(mayBeOk(m), false); }
  // The wider one, for what he may be acting on.
  for (const text of ['C&P the ferns', 'ok', 'sure, the gate', 'yes undo it', 'b', '2 and 3', '\u{1F44D}', 'please land it']) assert.equal(mayBeOk({ text }), true, text);
  for (const text of ['how are the ferns', 'no', 'thanks', 'bring the gate']) assert.equal(mayBeOk({ text }), false, text);
});

test('H2: the longest message he can send is read in a moment', () => {
  const pump = stepOf({ text: 'and restart the pump' });
  const from = performance.now();
  for (const text of ['c ', 'C&P ', '1', '? ', '. ', 'please ', 'x', ', don\'t ', '1. ', 'https://?', 'C&P whatever is ready ', 'C&P whatever you have and ', 'whatever is ', 'C&P whatever, and now, ', 'and now ', 'first ', 'at once ', 'restart the ', 'take ', 'take       ', '"', '\'a ', '> a\n', '`', 'ok to restart '].map(s => s.repeat(Math.floor(31990 / s.length)))) for (const m of [{ text: `${text}\nC&P` }, { text: `C&P ${text}` }, { text: `${text} C&P` }]) { isPlainOk(m); mayChangeOne(m); mayBeOk(m); stepOf(m); mayChangeStep(pump, { kind: 'chat', ...m }); asksFor(`${m.text}?`, pump); }
  assert.ok(performance.now() - from < 1500, `${Math.round(performance.now() - from)} ms for all of them`);
});
test('H2: the words decide only when a message goes: nothing but the hold and its count\'s flag reads them', async () => {
  const lib = new URL('../lib/', import.meta.url);
  const users = [];
  for (const name of await readdir(lib)) if (name.endsWith('.mjs') && (await readFile(new URL(name, lib), 'utf8')).includes('ok-words.mjs\'')) users.push(name);
  assert.deepEqual(users, ['busy-hold.mjs']);
});

test('a line still being written waits for its end, and a broken one is passed over', async () => {
  const env = await files();
  try {
    await writeFile(env.path, jsonl([prompt(T0)]));
    const reader = env.reader();
    await reader.look(SINCE);
    const last = JSON.stringify(answer(T0 + 5));
    await appendFile(env.path, last.slice(0, 60));
    assert.equal((await reader.look(SINCE)).is, 'open');
    assert.equal((await env.reader().look(SINCE)).is, 'open', 'on a first look too');
    await appendFile(env.path, `${last.slice(60)}\n`);
    assert.deepEqual(await reader.look(SINCE), { is: 'over', at: T0 + 5 });
    await appendFile(env.path, '{"type":"user", oh\n');
    assert.deepEqual(await reader.look(SINCE), { is: 'over', at: T0 + 5 });
  } finally { await env.done(); }
});

test('no file, a link, a pipe, two files, an old session, an empty one: not known, and no look hangs', async () => {
  const env = await files();
  const is = async (reader = env.reader(), since = SINCE) => (await reader.look(since)).is;
  try {
    assert.equal(await is(), 'unknown', 'missing');
    await writeFile(env.path, '');
    assert.equal(await is(), 'unknown', 'empty');
    await writeFile(env.path, jsonl([prompt(T0)]));
    assert.equal(await is(), 'open', 'the file itself is good');
    for (const since of [null, NaN, 'x']) assert.equal(await is(env.reader(), since), 'unknown', 'a channel whose start is not known');
    await utimes(env.path, 1000, 1000);
    assert.equal(await is(env.reader(), 2000 * 1000), 'unknown', 'last written before his channel started');
    assert.equal(await is(env.reader(), 500 * 1000), 'open');

    const other = join(env.dir, 'lead-2.jsonl');
    await writeFile(other, jsonl([prompt(T0)]));
    env.leads = [...env.leads, { sessionId: 'lead-2', mains: [other] }];
    assert.equal(await is(), 'unknown', 'two sessions that could be his');
    env.leads = [{ sessionId: 'lead-2', mains: [other, env.path] }];
    assert.equal(await is(), 'unknown', 'two files of one session');

    const linked = join(env.dir, 'linked.jsonl'), pipe = join(env.dir, 'pipe.jsonl');
    await symlink(other, linked);
    execFileSync('/usr/bin/mkfifo', [pipe]);
    for (const path of [linked, pipe, env.dir]) {
      env.leads = [{ sessionId: 'lead-1', mains: [path] }];
      assert.equal(await is(), 'unknown', path);
    }
    env.leads = [{ sessionId: 'lead-2', mains: [other] }];
    assert.equal(await is(env.reader({ uid: process.getuid() + 1 })), 'unknown', 'somebody else\'s file');
    env.leads = null;
    assert.equal(await is(), 'unknown');
    env.leads = [null, { sessionId: 3 }, { sessionId: 'x' }];
    assert.equal(await is(), 'unknown');
    assert.equal(await is(createTurnReader({ leads: () => { throw new Error('no'); } })), 'unknown');
  } finally { await env.done(); }
});

test('a file swapped for a link between the look and the open is not followed', async () => {
  const env = await files();
  try {
    await writeFile(env.path, jsonl([prompt(T0)]));
    const real = join(env.dir, 'real.jsonl');
    const st = await (async () => { const fh = await open(env.path); const s = await fh.stat(); await fh.close(); return s; })();
    await rename(env.path, real);
    await symlink(real, env.path);
    const fs = { open, lstat: async () => st };
    assert.equal((await env.reader({ fs }).look(SINCE)).is, 'unknown');
  } finally { await env.done(); }
});

test('a huge file is read from its end only, further back while the end says nothing, and never past the last step', async () => {
  const env = await files();
  try {
    // 3 GB, most of it never written: reading it whole would take the server's memory.
    await writeFile(env.path, '');
    await truncate(env.path, 3 * 1024 ** 3);
    await appendFile(env.path, `\n${jsonl([prompt(T0)])}`);
    let got = 0;
    const counting = { lstat: (await import('node:fs/promises')).lstat, open: async (...a) => { const fh = await open(...a); return { stat: () => fh.stat(), close: () => fh.close(), read: async (...r) => { const x = await fh.read(...r); got += x.bytesRead; return x; } }; } };
    const reader = env.reader({ fs: counting });
    assert.equal((await reader.look(SINCE)).is, 'open');
    assert.equal(got, TAILS[0]);
    got = 0;
    const more = `${JSON.stringify({ ...base(T0 + 1), type: 'api-request-blob', blob: 'x'.repeat(200 * 1024) })}\n`;
    await appendFile(env.path, more);
    assert.equal((await reader.look(SINCE)).is, 'open');
    assert.equal(got, more.length, 'read on: the new bytes alone');
    got = 0;
    assert.equal((await env.reader({ fs: counting }).look(SINCE)).is, 'open', 'found behind a long row that says nothing');
    assert.equal(got, TAILS[0] + TAILS[1]);
    // One row longer than the last step: what it says is not known, and it is not read for.
    got = 0;
    await appendFile(env.path, `${JSON.stringify({ ...result(T0 + 2), blob: 'y'.repeat(TAILS[2]) })}\n`);
    assert.equal((await reader.look(SINCE)).is, 'unknown');
    assert.ok(got <= TAILS[0] + TAILS[1] + TAILS[2]);
  } finally { await env.done(); }
});

test('a file cut short or replaced is read anew', async () => {
  const env = await files();
  try {
    await writeFile(env.path, jsonl([prompt(T0), answer(T0 + 1)]));
    const reader = env.reader();
    assert.equal((await reader.look(SINCE)).is, 'over');
    await truncate(env.path, jsonl([prompt(T0)]).length);
    assert.equal((await reader.look(SINCE)).is, 'open', 'shorter');
    const next = join(env.dir, 'next');
    await writeFile(next, jsonl([answer(T0 + 2), { ...base(T0 + 3), type: 'queue-operation', operation: 'enqueue', content: 'x'.repeat(2000) }]));
    await rename(next, env.path);
    assert.equal((await reader.look(SINCE)).is, 'over', 'another file, and longer');
    await rm(env.path);
    assert.equal((await reader.look(SINCE)).is, 'unknown', 'gone');
  } finally { await env.done(); }
});

test('the hooks\' Stop ends a turn the file still shows open, and the Stop of the turn before does not', async () => {
  const env = await files();
  try {
    await writeFile(env.path, jsonl([prompt(T0), uses(T0 + 5000)]));
    const reader = env.reader();
    for (const [ended, is] of [[null, 'open'], [NaN, 'open'], [T0 + 4999, 'open'], [T0 + 5000, 'over']]) {
      env.ended = ended;
      assert.equal((await reader.look(SINCE)).is, is, String(ended));
    }
    // The hook takes its time as it runs: up to a second after a prompt it may be the turn before's.
    await appendFile(env.path, jsonl([answer(T0 + 6000), prompt(T0 + 6030)]));
    for (const [ended, is] of [[T0 + 6100, 'open'], [T0 + 6030 + HOOK_SLACK_MS - 1, 'open'], [T0 + 6030 + HOOK_SLACK_MS, 'over']]) {
      env.ended = ended;
      assert.equal((await reader.look(SINCE)).is, is, String(ended - T0));
    }
    assert.equal((await env.reader({ endedAt: () => { throw new Error('no'); } }).look(SINCE)).is, 'open');
  } finally { await env.done(); }
});

test('the hooks\' last end of a session is asked by its id', () => {
  let t = T0;
  const turn = createLeadTurn({ isLead: () => true, now: () => t });
  assert.equal(turn.endedAt('lead-1'), null);
  turn.note({ event: 'UserPromptSubmit', sessionId: 'lead-1', at: T0, agent: null });
  assert.equal(turn.endedAt('lead-1'), null);
  t = T0 + 9;
  turn.note({ event: 'Stop', sessionId: 'lead-1', at: T0 + 9, agent: 'a-helper' });
  assert.equal(turn.endedAt('lead-1'), null, 'a helper\'s end is none of his');
  turn.note({ event: 'Stop', sessionId: 'lead-1', at: T0 + 9, agent: null });
  assert.equal(turn.endedAt('lead-1'), T0 + 9);
  assert.equal(turn.endedAt('other'), null);
});

test('the count is told how each message it looks for arrived, on a first look and while reading on', async () => {
  const env = await files();
  try {
    env.ids = ['m-one', 'm-two', 'm-three'];
    await writeFile(env.path, jsonl([channelTurn(T0, 'm-one'), uses(T0 + 1), midStep(T0 + 2, 'm-two'), result(T0 + 3)]));
    const reader = env.reader();
    await reader.look(SINCE);
    assert.deepEqual(env.seen, [['m-one', 'own'], ['m-two', 'midStep']]);
    env.seen.length = 0;
    await appendFile(env.path, jsonl([{ ...uses(T0 + 4), note: 'm-three' }, channelTurn(T0 + 5, 'm-three'), channelTurn(T0 + 6, 'm-four')]));
    await reader.look(SINCE);
    assert.deepEqual(env.seen, [['m-three', 'own']]);
  } finally { await env.done(); }
});

// ---- the wait, on a clock of its own ----

// `other`: the turn that is open was begun by something else than him. `out`: [id, waited]; `more`: how
// many of his each line said come right behind it.
function rig({ is = 'open', at = T0 - 60e3, other = true, hold = {}, since = T0 - 3600e3 } = {}) {
  const c = { t: T0, k: 5000, timers: new Set(), out: [], more: {}, why: [], how: {}, shown: [], reading: { is, at, other }, looks: 0, off: false, logs: [], seq: 0, limit: HOLD_MAX_MS, all: [] };
  c.setTimer = (fn, ms) => { const x = { fn, at: c.k + ms }; c.timers.add(x); return x; };
  c.reader = { look: async asked => { c.looks += 1; c.asked = asked; return typeof c.reading === 'function' ? c.reading() : c.reading; } };
  c.hold = createBusyHold({
    reader: c.reader, off: () => c.off, now: () => c.t, mono: () => c.k, setTimer: c.setTimer, clearTimer: x => c.timers.delete(x), log: l => c.logs.push(l),
    limit: () => c.limit, lately: t => c.all.filter(m => m.from === 'jeff' && m.at >= t), leadSaid: t => c.all.filter(m => m.from === 'jarvis' && m.at >= t),
    onChange: () => c.shown.push(c.hold.held()), sent: (m, how) => { c.why.push([m.id, how.why]); c.how[m.id] = how; }, ...hold
  });
  c.line = c.hold.open({ since, goes: m => m.kind === 'verdict' || m.kind === 'stop' || (m.kind === 'event' && m.dead !== true) || (m.kind === 'chat' && m.from === 'jeff'), deliver: (m, { waited, more }) => { c.out.push([m.id, waited]); if (more > 0) c.more[m.id] = more; } });
  c.msg = (id, more = {}) => { const m = { seq: ++c.seq, id, at: c.t, from: 'jeff', kind: 'chat', text: `about ${id}`, meta: { tappedAt: c.t }, ...more }; c.all.push(m); return m; };
  c.ok = (id, text = 'C&P') => c.say(id, { text });
  c.say = async (id, more) => { c.line.push(c.msg(id, more)); await c.settle(); };
  c.settle = async () => { for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r)); };
  c.pass = async ms => {
    const end = c.k + ms;
    for (;;) {
      const next = [...c.timers].filter(x => x.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      c.timers.delete(next);
      c.t += next.at - c.k; c.k = next.at;
      next.fn();
      await c.settle();
    }
    c.t += end - c.k; c.k = end;
  };
  c.ids = () => c.out.map(([id]) => id);
  c.over = (when = c.t) => { c.reading = { is: 'over', at: when }; };
  c.opens = (by = false) => { c.reading = { is: 'open', at: c.t, other: by }; };   // his, unless said
  return c;
}

test('with no turn open a message goes at once', async () => {
  const c = rig({ is: 'over' });
  await c.say('a');
  assert.deepEqual(c.out, [['a', false]]);
  assert.deepEqual(c.why, [['a', 'atOnce']]);
  assert.equal(c.asked, T0 - 3600e3, 'read for the session his channel belongs to');
  assert.equal(c.timers.size, 0, 'nothing is left running');
});

test('with a turn open it waits, and goes once the turn is over, marked as one that waited', async () => {
  const c = rig();
  await c.say('a');
  assert.deepEqual(c.out, []);
  await c.pass(60e3);
  assert.deepEqual(c.out, []);
  c.over();
  await c.pass(SETTLE_MS + LOOK_MS);
  assert.deepEqual(c.out, [['a', true]]);
  assert.deepEqual(c.why, [['a', 'turnEnd']]);
  assert.equal(c.timers.size, 0);
});

test('an end is waited out for a quarter of a second, since a turn that was queued begins right behind it', async () => {
  const c = rig();
  await c.say('a');
  await c.pass(1000);
  const end = c.k;
  c.over();
  await c.pass(SETTLE_MS - 1);
  assert.deepEqual(c.out, []);
  c.opens(true);
  await c.pass(5000);
  assert.deepEqual(c.out, [], 'the next turn had begun');
  c.over();
  await c.pass(SETTLE_MS + LOOK_MS);
  assert.deepEqual(c.ids(), ['a']);
  assert.ok(c.k - end > 5000);
  // One that comes just behind an end waits the same.
  const d = rig({ is: 'over', at: T0 - 50 });
  await d.say('b');
  assert.deepEqual(d.out, []);
  await d.pass(SETTLE_MS);
  assert.deepEqual(d.ids(), ['b']);
});

test('it goes four minutes after his tap, to the moment, with the turn still open', async () => {
  const c = rig();
  await c.say('a', { meta: { tappedAt: T0 - 30e3 } });
  await c.pass(HOLD_MAX_MS - 30e3 - 1);
  assert.deepEqual(c.out, []);
  await c.pass(1);
  assert.deepEqual(c.out, [['a', true]]);
  assert.deepEqual(c.why, [['a', 'limit']]);
  assert.ok(HOLD_MAX_MS + 30e3 < STALE_SEND_MS, 'well inside the late line');
});

test('no reading that hangs or fails keeps one past its time', async () => {
  const c = rig();
  await c.say('a');
  await c.pass(HOLD_MAX_MS - LOOK_MS - 50);
  c.reading = () => new Promise(() => {});
  await c.pass(LOOK_MS + 50);
  assert.deepEqual(c.why, [['a', 'limit']]);
  // Hanging from the start: a second, no more.
  const d = rig();
  d.reading = () => new Promise(() => {});
  await d.say('b');
  assert.deepEqual(d.out, []);
  await d.pass(LOOK_LIMIT_MS);
  assert.deepEqual(d.why, [['b', 'atOnce']]);
  const e = rig();
  e.reading = () => { throw new Error('no'); };
  await e.say('c');
  assert.deepEqual(e.ids(), ['c']);
});

test('one tapped four minutes ago or more, or late already, is not held at all', async () => {
  for (const ago of [HOLD_MAX_MS, HOLD_MAX_MS + 1, STALE_SEND_MS + 1, 3 * 3600e3]) {
    const c = rig();
    c.line.push(c.msg('a', { meta: { tappedAt: T0 - ago } }));
    assert.deepEqual(c.why, [['a', 'atOnce']], `${ago} ms`);
    assert.equal(c.looks, 0);
  }
  // No tap known: from when it reached the server. A tap said to be ahead of that counts as none.
  for (const meta of [null, { tappedAt: T0 + 3600e3 }]) {
    const c = rig();
    await c.say('a', { meta });
    await c.pass(HOLD_MAX_MS - 1);
    assert.deepEqual(c.out, []);
    await c.pass(1);
    assert.deepEqual(c.ids(), ['a']);
  }
});

test('a clock set back or on never makes it longer', async () => {
  const back = rig();
  await back.say('a');
  back.t -= 3600e3;
  await back.pass(LOOK_MS);
  assert.deepEqual(back.why, [['a', 'unread']]);
  const on = rig();
  await on.say('a');
  on.t += HOLD_MAX_MS;
  await on.pass(LOOK_MS);
  assert.deepEqual(on.why, [['a', 'limit']]);
  // Back by less than it has waited: the other clock ends it in time.
  const little = rig();
  await little.say('a');
  await little.pass(100e3);
  little.t -= 90e3;
  await little.pass(HOLD_MAX_MS - 100e3);
  assert.deepEqual(little.why, [['a', 'limit']]);
});

test('a reading that is lost lets it go at once', async () => {
  const c = rig();
  await c.say('a');
  await c.pass(1000);
  c.reading = { is: 'unknown', at: null };
  await c.pass(LOOK_MS);
  assert.deepEqual(c.why, [['a', 'unread']]);
});

test('two OKs that wait keep their order and go one turn at a time, so each begins its own', async () => {
  const c = rig();
  await c.ok('a');
  await c.pass(1000);
  await c.ok('b', 'yes');
  await c.pass(1000);
  c.over();
  await c.pass(SETTLE_MS + LOOK_MS);
  assert.deepEqual(c.ids(), ['a'], 'the second would land in the turn the first begins');
  c.opens();
  await c.pass(20e3);
  assert.deepEqual(c.ids(), ['a']);
  c.over();
  await c.pass(SETTLE_MS + LOOK_MS);
  assert.deepEqual(c.why, [['a', 'turnEnd'], ['b', 'turnEnd']]);
  assert.deepEqual(c.more, {}, 'neither line speaks of the other');
});

test('the second goes too when no turn begins, or when the first one\'s was over in a moment', async () => {
  const c = rig();
  await c.ok('a');
  await c.ok('b');
  c.over(T0 - 1000);
  await c.pass(LOOK_MS);
  assert.deepEqual(c.ids(), ['a']);
  await c.pass(HANDED_MS - LOOK_MS);
  assert.deepEqual(c.ids(), ['a']);
  await c.pass(2 * LOOK_MS);
  assert.deepEqual(c.ids(), ['a', 'b']);
  const d = rig({ is: 'over', at: T0 - 5000 });
  await d.say('a');
  assert.deepEqual(d.ids(), ['a']);
  await d.pass(30);
  await d.ok('b');
  assert.deepEqual(d.ids(), ['a'], 'sent right behind one that has just gone');
  d.over(d.t + 10);
  await d.pass(SETTLE_MS + 2 * LOOK_MS);
  assert.deepEqual(d.ids(), ['a', 'b']);
  assert.ok(d.t - T0 < HANDED_MS);
});

test('each OK has its own four minutes: the first one\'s end does not let the second go', async () => {
  const c = rig();
  await c.ok('a');
  await c.pass(50e3);
  await c.ok('b');
  await c.pass(HOLD_MAX_MS - 50e3);
  assert.deepEqual(c.ids(), ['a']);
  await c.pass(50e3 - 1);
  assert.deepEqual(c.ids(), ['a']);
  await c.pass(1);
  assert.deepEqual(c.why, [['a', 'limit'], ['b', 'limit']]);
  // Nor does a look the first one's end cuts short.
  const d = rig();
  await d.ok('a');
  await d.pass(100);
  await d.ok('b');
  await d.pass(HOLD_MAX_MS - 250);
  d.reading = () => new Promise(r => d.setTimer(() => r({ is: 'open', at: d.t, other: true }), 300));
  await d.pass(150);
  assert.deepEqual(d.ids(), ['a']);
});

test('L1: one whose time is over goes to the moment, also behind one with longer to go', async () => {
  // The second tapped earlier than the first (it was longer on the network).
  const c = rig();
  await c.ok('a');
  await c.ok('b', 'yes');
  const d = rig();
  await d.ok('a');
  await d.say('b', { text: 'yes', meta: { tappedAt: T0 - 90e3 } });
  await d.pass(HOLD_MAX_MS - 90e3 - 1);
  assert.deepEqual(d.ids(), []);
  await d.pass(1);
  assert.deepEqual(d.ids(), ['a', 'b'], 'and the one in front of it goes too, first');
  assert.deepEqual(d.more, { a: 1 });
  await c.pass(HOLD_MAX_MS - 90e3);
  assert.deepEqual(c.ids(), []);
});

// ---- H2: whose turn it is, and an OK that may be taken back ----

test('H2: in a turn that his own message began, a plain OK waits and counts, and all else goes at once', async () => {
  const c = rig({ other: false });
  await c.say('a');
  assert.deepEqual(c.why, [['a', 'hisTurn']]);
  assert.deepEqual(c.out, [['a', false]]);
  await c.pass(40e3);
  await c.ok('b', 'C&P, thanks');
  await c.pass(60e3);
  assert.deepEqual(c.ids(), ['a'], 'the OK waits');
  c.over();
  await c.pass(SETTLE_MS + LOOK_MS);
  assert.deepEqual(c.why.at(-1), ['b', 'turnEnd']);
  assert.deepEqual(c.how.b, { why: 'turnEnd', waited: true, ok: true });
  assert.deepEqual(c.more, {});
  // In a turn he did not begin, with none of his handed over lately: held, OK or not.
  const d = rig({ other: true });
  await d.say('a');
  await d.pass(60e3);
  assert.deepEqual(d.ids(), []);
});

test('H2: a take-back behind an OK that waits goes with it at once in his own turn, the OK first and saying so', async () => {
  for (const text of ['no, not that one', 'actually leave the ferns', 'C&P but not 2', 'and what of the gate?']) {
    const c = rig({ other: false });
    await c.ok('ok');
    await c.pass(5000);
    c.line.push(c.msg('back', { text }));
    await c.settle();
    assert.deepEqual(c.ids(), ['ok', 'back'], text);
    assert.deepEqual(c.more, { ok: 1 }, text);
    assert.equal(c.k, 10000, 'with no time passing');
    assert.deepEqual(c.why, [['ok', 'hisTurn'], ['back', 'hisTurn']]);
  }
});

test('H2: in a turn he did not begin the two wait, and go in one go at its end, at the limit, for a stop, or when the reading is lost', async () => {
  const ends = {
    turnEnd: async c => { c.over(); await c.pass(SETTLE_MS + LOOK_MS); },
    limit: async c => { await c.pass(HOLD_MAX_MS); },
    passed: async c => { c.line.push(c.msg('x', { kind: 'event', from: 'system' })); },
    typed: async c => { c.line.push(c.msg('halt', { text: 'stop' })); },
    unread: async c => { c.reading = { is: 'unknown', at: null }; await c.pass(LOOK_MS); },
    off: async c => { c.off = true; await c.pass(LOOK_MS); },
    his: async c => { c.over(c.t - 5000); c.opens(); await c.pass(LOOK_MS); }
  };
  for (const [name, end] of Object.entries(ends)) {
    const c = rig();
    await c.ok('ok');
    await c.pass(5000);
    await c.say('back', { text: 'no, leave it' });
    await c.pass(5000);
    assert.deepEqual(c.ids(), [], name);
    await end(c);
    assert.deepEqual(c.ids().slice(0, 2), ['ok', 'back'], name);
    assert.equal(c.more.ok, name === 'typed' ? 2 : 1, name);
    assert.equal(c.more.back, name === 'typed' ? 1 : undefined, name);
  }
});

test('H2: once he was handed any message of his, a take-back waits nowhere for twenty minutes, also in the turn after; a plain OK still does', async () => {
  // Handed a moment ago, and the file does not show its turn yet.
  const a = rig({ is: 'over', at: T0 - 5000 });
  await a.ok('ok');
  assert.deepEqual(a.ids(), ['ok']);
  await a.pass(30);
  await a.say('back', { text: 'no, leave it' });
  assert.deepEqual(a.ids(), ['ok', 'back']);
  const plain = rig({ is: 'over', at: T0 - 5000 });
  await plain.say('ask');
  await plain.pass(30);
  await plain.say('more');
  assert.deepEqual(plain.ids(), ['ask', 'more'], 'nothing like an OK: the turn that begins is his all the same');
  // Its own turn.
  a.opens();
  await a.pass(2000);
  await a.say('again', { text: 'really, leave it' });
  assert.equal(a.ids().length, 3);
  // The turn after, which a run's report began. No word of the first one is asked, and a stop counts.
  for (const text of ['C&P', 'yes do 2 and 3 please, the gate first', 'B', 'ok', '2', 'Publish the ferns page', 'send it', 'Sounds good', 'how are the ferns', 'Stop', 'wait, the gate first', '']) {
    const c = rig({ is: 'over', at: T0 - 5000 });
    await c.say('ok', { text });
    c.opens(true);
    await c.pass(60e3);
    await c.say('back', { text: 'no, leave it' });
    assert.deepEqual(c.why.at(-1), ['back', 'lately'], text);
    await c.ok('second');
    await c.pass(60e3);
    assert.equal(c.ids().length, 2, 'another OK waits for its own turn all the same');
  }
  // To the moment, and held after it.
  for (const [ms, ids] of [[0, ['ok', 'later']], [1, ['ok']]]) {
    const d = rig({ is: 'over', at: T0 - 5000 });
    await d.ok('ok', 'send it');
    d.opens(true);
    await d.pass(LATELY_MS + ms);
    await d.say('later');
    assert.deepEqual(d.ids(), ids);
  }
  // Only what he was handed counts: two that wait here wait on. So does an OK that says which behind words
  // that are no OK: it answers a question, and has nothing to change.
  const e = rig();
  await e.say('ask', { text: 'how are the ferns' });
  await e.pass(1000);
  await e.say('more', { text: 'and the gate' });
  await e.pass(1000);
  assert.deepEqual(e.ids(), []);
  for (const text of ['b', 'C&P 2']) {
    const g = rig({ is: 'over', at: T0 - 5000 });
    await g.say('ask', { text: 'how are the ferns' });
    g.opens(true);
    await g.pass(60e3);
    await g.ok('which', text);
    await g.pass(60e3);
    assert.deepEqual(g.ids(), ['ask'], text);
  }
  // His last messages can't be read: taken as if there had been one.
  const f = rig({ hold: { lately: () => { throw new Error('no'); } } });
  await f.say('a');
  assert.deepEqual(f.ids(), ['a']);
  assert.equal(f.logs.length, 1);
});

test('M1: his answer to a card, allow or deny, and his stop by Face ID count like a message of his for twenty minutes', async () => {
  const did = { allow: { kind: 'verdict', text: 'allow' }, deny: { kind: 'verdict', text: 'deny' }, stop: { kind: 'stop', text: 'Stop the run: ship the ferns' } };
  for (const [name, m] of Object.entries(did)) for (const [ms, ids] of [[LATELY_MS, ['did', 'back']], [LATELY_MS + 1, ['did']]]) {
    const c = rig();
    await c.say('did', m);
    await c.pass(ms);
    await c.say('back', { text: 'no, leave it' });
    assert.deepEqual(c.ids(), ids, `${name}, ${ms}`);
    if (ids.length === 2) assert.deepEqual(c.how.back, { why: 'lately', waited: false, ok: false });
  }
  // The stop's own words are the server's: no OK that says which has anything to change there.
  assert.equal(mayBeOk(did.stop), true);
  const d = rig();
  await d.say('did', did.stop);
  await d.pass(60e3);
  await d.ok('which', 'b');
  await d.pass(60e3);
  assert.deepEqual(d.ids(), ['did'], 'it waits for a turn of its own');
});

test('M1: the store gives what he did since a time: messages, answers to cards and stops, and nobody else\'s', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'busy-did-'));
  let t = T0;
  const store = createChatStore({ dir, now: () => t });
  try {
    await store.load();
    await store.append({ from: 'jeff', text: 'too early' });
    t += 1000;
    for (const id of ['abcde', 'fghij']) await store.openPermission({ requestId: id, tool: 'Bash', description: 'water the ferns', inputPreview: '{}', relayedAt: t });
    assert.equal((await store.answerPermission('abcde', 'allow', 'a tablet')).ok, true);
    assert.equal((await store.answerPermission('fghij', 'deny', 'a tablet')).ok, true);
    await store.append({ from: 'jeff', kind: 'stop', text: 'stop', device: 'a tablet' });
    await store.append({ from: 'jeff', text: 'no, leave it' });
    await store.append({ from: 'jarvis', text: 'done' });
    await store.append({ from: 'system', kind: 'event', text: 'a run ended' });
    assert.deepEqual(store.ownerDidSince(T0 + 1000).map(m => [m.kind, m.text]), [['verdict', 'allow'], ['verdict', 'deny'], ['stop', 'stop'], ['chat', 'no, leave it']]);
    assert.deepEqual(store.ownerSince(T0 + 1000).map(m => m.text), ['no, leave it'], 'the chat alone, for the one-screen rule');
    // The lead's own chat messages: no card, no routine's message, none of before.
    await store.append({ from: 'jarvis', text: 'a good morning', meta: { routine: 'brief' } });
    t += 1000;
    await store.append({ from: 'jarvis', text: 'OK to restart the fern pump?' });
    assert.deepEqual(store.leadSaidSince(T0 + 1000).map(m => m.text), ['done', 'OK to restart the fern pump?']);
    assert.deepEqual(store.leadSaidSince(t).map(m => m.text), ['OK to restart the fern pump?']);
    assert.deepEqual(store.leadSaidSince(t + 1), []);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('H2: a take-back behind two OKs, one of them handed over, takes the other with it', async () => {
  const c = rig();
  await c.ok('one');
  await c.ok('two');
  c.over(T0 - 1000);
  await c.pass(LOOK_MS);
  assert.deepEqual(c.ids(), ['one']);
  await c.say('back', { text: 'not the second' });
  assert.deepEqual(c.ids(), ['one', 'two', 'back']);
  assert.deepEqual(c.more, { two: 1 });
  // And one between two OKs: the first two go together, the last keeps its own turn.
  const d = rig();
  await d.ok('one');
  await d.say('mid', { text: 'not the ferns' });
  await d.ok('two');
  d.over();
  await d.pass(SETTLE_MS + LOOK_MS);
  assert.deepEqual(d.ids(), ['one', 'mid']);
  assert.deepEqual(d.more, { one: 1 });
  d.opens();
  await d.pass(5000);
  assert.deepEqual(d.ids(), ['one', 'mid']);
  d.over();
  await d.pass(SETTLE_MS + LOOK_MS);
  assert.deepEqual(d.ids(), ['one', 'mid', 'two']);
});

test('H2: an OK that says which waits by itself, and behind another OK goes at once, since it may change that one', async () => {
  for (const text of ['b', '(b)', 'C&P 1']) {
    const alone = rig({ other: false });
    await alone.say('ask');
    await alone.ok('one', text);
    await alone.pass(5000);
    assert.deepEqual(alone.ids(), ['ask'], `${text} by itself`);
    for (const first of ['a', 'C&P all', 'yes, the ferns']) for (const other of [false, true]) {
      const c = rig({ is: 'over', at: T0 - 5000 });
      await c.ok('one', first);
      c.opens(other);
      await c.pass(30e3);
      await c.ok('two', text);
      assert.deepEqual(c.ids(), ['one', 'two'], `${first}, then ${text}, ${other ? 'in a report\'s turn' : 'in its own turn'}`);
      assert.deepEqual(c.how.two, { why: other ? 'lately' : 'hisTurn', waited: false, ok: true });
    }
    // Behind one that waits itself: both together.
    const both = rig();
    await both.ok('one', 'a');
    await both.pass(1000);
    await both.ok('two', text);
    both.over();
    await both.pass(SETTLE_MS + LOOK_MS);
    assert.deepEqual(both.ids(), ['one', 'two']);
    assert.deepEqual(both.more, { one: 1 });
  }
});

// ---- a tap that approves nothing, and words for all of it (12-31) ----

// Each tap as the server stores it: its own text, and the record that says what it is.
const ENTRY = { id: '1763452800000-fern01', repo: 'garden', worktree: 'ferns-1', design: 'ferns.md' };
const LINE = { kind: 'land', at: T0 - 60e3, count: 1 }, CARD = { id: 'abcde', relayedAt: T0 - 3600e3, refusedAt: T0 - 1800e3 };
const itemRef = { type: 'item', id: '1763452800000-fern01', place: 'open', asks: null, question: null, changed: false };
const NO_YES_TAPS = {
  askAgain: { text: ASK_AGAIN_SAY, ref: askAgainRef([CARD]) },
  hour: { text: HOUR_SAY, ref: hourRef(LINE, T0 + 3600e3) },
  undo: { text: UNDO_SAY, ref: undoRef(LINE, T0 + 3600e3) },
  notNow: { text: noSay(ENTRY.id), ref: noRef(ENTRY) },
  planFive: { text: PLAN_SAY, ref: planRef(1, 2) },
  plainWords: { text: PLAIN_SAY, ref: itemRef, plain: { shown: 'a'.repeat(64), made: null } },
  swap: { text: SWAP_SAY, ref: { type: 'story', id: 'first-garden', no: 3, swap: true, state: 'open' } }
};
const YES_TAPS = {
  buildYes: { text: yesSay(ENTRY.id), ref: yesRef(ENTRY) },
  choice: { text: choiceSay('b'), ref: choiceRef({ message: 'm_abcdef12', sentAt: T0 - 60e3, letter: 'b', shown: 'a'.repeat(64) }) }
};
const tapMeta = ({ ref, plain }) => ({ tappedAt: T0, ref, ...(plain ? { plain } : {}) });
// What happens to an OK sent half a minute into the turn that `first` began.
async function behind(first, text, other = false) {
  const c = rig({ is: 'over', at: T0 - 5000 });
  await c.say('first', first);
  assert.deepEqual(c.ids(), ['first']);
  c.opens(other);
  await c.pass(30e3);
  await c.ok('ok', text);
  await c.pass(30e3);
  return c;
}

test('a tap whose text is the server\'s own and approves nothing is no earlier OK: a C&P behind it waits, however it is worded', async () => {
  for (const [name, tap] of Object.entries(NO_YES_TAPS)) {
    const first = { text: tap.text, meta: tapMeta(tap) };
    assert.equal(tapThatApprovesNothing({ from: 'jeff', kind: 'chat', ...first }), true, name);
    for (const other of [false, true]) for (const text of ['C&P', 'Also C&P whatever is ready', 'C&P 2', 'C&P the first', 'C&P the ferns', 'C&P all eight', 'b']) {
      const c = await behind(first, text, other);
      assert.deepEqual(c.ids(), ['first'], `${name}, then ${text}`);
      c.over();
      await c.pass(SETTLE_MS + LOOK_MS);
      assert.deepEqual([c.ids(), c.why.at(-1), c.more], [['first', 'ok'], ['ok', 'turnEnd'], {}], `${name}, then ${text}`);
    }
  }
});

test('behind such a tap a take-back or a limit goes at once, as before', async () => {
  for (const [name, tap] of Object.entries(NO_YES_TAPS)) for (const text of ['stop', 'wait, the gate first', 'no, leave it', 'C&P but not 2', 'C&P?']) {
    assert.deepEqual((await behind({ text: tap.text, meta: tapMeta(tap) }, text)).ids(), ['first', 'ok'], `${name}, then ${text}`);
  }
  // These read as an OK before, so an OK with a limit beside its C&P went at once behind them too.
  for (const name of ['askAgain', 'hour', 'undo', 'notNow']) for (const text of ['C&P. Don\'t publish the ferns', 'C&P\nActually, leave the hedge', 'C&P 2\nthe gate can\'t go yet', 'C&P 2 and undo the hedge', 'C&P 2, the hedge shouldn\'t land', 'C&P 2, drop the hedge',
    'C&P 2, the hedge can\'t go yet', 'C&P 2, keep the hedge back', 'C&P the first, excluding the hedge', 'C&P 2 \u{1F6AB} the hedge']) {
    const tap = NO_YES_TAPS[name];
    assert.deepEqual((await behind({ text: tap.text, meta: tapMeta(tap) }, text)).ids(), ['first', 'ok'], `${name}, then ${text}`);
  }
  assert.equal(limitsMore({ text: 'C&P 2' }), false);
  assert.equal(limitsMore({ text: 'C&P 2', attachments: PHOTO }), true, 'a photo may show one');
});

test('it is known by the server\'s record, never by its words: the same words typed by him, or beside a record that is not whole, are an OK as before', async () => {
  for (const name of ['askAgain', 'hour', 'undo', 'notNow']) {
    const { text, ref } = NO_YES_TAPS[name];
    for (const [how, m] of Object.entries({
      typed: { text, meta: { tappedAt: T0 } }, none: { text, meta: null }, broken: { text, meta: { ref: { type: ref.type } } }, other: { text: `${text} C&P`, meta: { ref } }
    })) {
      assert.equal(tapThatApprovesNothing({ from: 'jeff', kind: 'chat', ...m }), false, `${name}, ${how}`);
      assert.deepEqual((await behind(m, 'C&P 2')).ids(), ['first', 'ok'], `${name}, ${how}`);
    }
  }
  // A tap that can be a yes stays one.
  for (const [name, tap] of Object.entries(YES_TAPS)) {
    const first = { text: tap.text, meta: tapMeta(tap) };
    assert.equal(tapThatApprovesNothing({ from: 'jeff', kind: 'chat', ...first }), false, name);
    assert.deepEqual((await behind(first, 'C&P 2')).ids(), ['first', 'ok'], name);
    assert.deepEqual((await behind(first, 'C&P whatever is ready')).ids(), ['first'], `${name}: all of it changes nothing`);
  }
  // Nor does a tap hide the OK in front of it.
  const c = rig({ is: 'over', at: T0 - 5000 });
  await c.ok('one', 'C&P 1');
  await c.say('tap', { text: ASK_AGAIN_SAY, meta: tapMeta(NO_YES_TAPS.askAgain) });
  c.opens();
  await c.pass(30e3);
  await c.ok('two', 'C&P 2');
  assert.deepEqual(c.ids(), ['one', 'tap', 'two']);
  for (const m of [null, {}, { from: 'jeff', kind: 'chat', text: 'C&P', meta: { ref: 7 } }, { from: 'jarvis', kind: 'chat', text: ASK_AGAIN_SAY, meta: tapMeta(NO_YES_TAPS.askAgain) }]) assert.equal(tapThatApprovesNothing(m), false);
});

test('words for all of it behind a C&P change no earlier one; words for some of it, or with more behind them, do', async () => {
  const all = [
    'whatever', 'whatever is ready', 'whatever\'s ready', 'whatever\u2019s ready to go', 'whatever is ready to land', 'whatever is waiting', 'whatever is waiting for me', 'whatever is staged', 'whatever you have', 'whatever you\'ve got', 'whatever you have ready', 'whatever there is',
    'what you have', 'what you\'ve got', 'what you got', 'what\'s ready', 'what is there', 'anything that\'s ready', 'anything that is ready', 'anything you have ready',
    'everything', 'everything that\'s ready', 'everything that is ready', 'everything you have', 'all', 'all of them', 'all of it', 'all of these', 'all that is ready', 'them all', '\'em all', 'em all',
    'the lot', 'the whole lot', 'the whole batch', 'the whole list', 'every one', 'every single one', 'every one of them', 'each one', 'each of them', 'all the ready ones', 'all of the ones that are ready'
  ];
  for (const words of all) for (const [before, after] of [['', ''], ['Also ', ''], ['The pump runs.\n\n', '!'], ['', ', thanks'], ['', ' now please'], ['', ' and keep digging'], ['', '. How are the ferns?'], ['', '\nThe gate looks good']]) {
    const m = { text: `${before}C&P ${words}${after}` };
    assert.deepEqual([isPlainOk(m), mayChangeOne(m)], [true, false], m.text);
  }
  // In capitals, and as he dictates it.
  for (const text of ['C AND P WHATEVER IS READY', 'cnp  whatever  is ready', 'C&P The Lot']) assert.equal(mayChangeOne({ text }), false, text);
  const some = [
    '2', '#2', 'the first', 'the last one', 'the rest', 'the other', 'the ferns', 'one and three', 'both ferns and 2', 'half of them',
    // A count may be fewer than an earlier "all" let go.
    'all eight', 'all 8', 'all three of them',
    // The words for all of it, and then which.
    'whatever is ready for the ferns', 'whatever is ready in the garden', 'whatever is ready and tested', 'whatever is ready and is green', 'whatever is ready, the first at least', 'whatever is ready and 2', 'whatever you have for the ferns', 'whatever you like', 'what you think is best', 'whatever fern is ready', 'what', 'what is small',
    'anything', 'anything small', 'the lot of ferns', 'the whole garden', 'every fern', 'each fern', 'every one of the ferns', 'all the small ones', 'all the ones in the garden', 'the ready ferns'
  ];
  for (const words of some) {
    const m = { text: `C&P ${words}` };
    assert.deepEqual([isPlainOk(m), mayChangeOne(m)], [true, true], m.text);
  }
  for (const words of ['all but 3', 'all but three', 'whatever is ready except 2', 'whatever is ready, not the ferns', 'only what is ready', 'just what you have', 'whatever is ready?', 'whatever is ready later', 'the lot if it is green']) assert.equal(isPlainOk({ text: `C&P ${words}` }), false, words);
  // A limit in another line still counts.
  for (const text of ['C&P whatever is ready. Don\'t publish the ferns', 'C&P the lot\nActually, leave the hedge']) assert.deepEqual([mayChangeOne({ text }), setsLimit({ text })], [true, true], text);
  // And in the hold: behind an OK that is acted on.
  for (const first of ['C&P 1', 'yes']) {
    assert.deepEqual((await behind({ text: first }, 'Also C&P whatever is ready')).ids(), ['first'], first);
    for (const text of ['C&P 2', 'C&P the first', 'C&P all but 3', 'C&P all eight', 'C&P whatever is ready. Don\'t publish the ferns']) assert.deepEqual((await behind({ text: first }, text)).ids(), ['first', 'ok'], `${first}, then ${text}`);
  }
});

test('a limit in the C&P\'s own sentence goes at once behind an OK, whatever words for all of it stand in front', async () => {
  const limits = [', the ferns can\'t go yet', ', excluding the ferns', ', keep the ferns back', ' minus the ferns', ', apart from the ferns', ' other than the ferns', ' - the ferns aren\'t green', ', the ferns tomorrow', ' and pause the ferns', ' \u26D4 ferns', ', I mean the ferns', ' I mean the ferns'];
  for (const words of ['', ' all', ' everything', ' whatever is ready', ' the lot', ' what you have', ' every one of them']) for (const limit of limits) {
    const m = { text: `C&P${words}${limit}` };
    assert.deepEqual([isPlainOk(m), mayChangeOne(m)], [true, true], m.text);
  }
  for (const first of ['C&P all', 'yes']) for (const other of [false, true]) for (const text of ['C&P whatever is ready, the ferns can\'t go yet', 'C&P whatever is ready, excluding the ferns', 'C&P the lot, keep the ferns back', 'C&P all, excluding the ferns', 'C&P all minus the ferns']) {
    assert.deepEqual((await behind({ text: first }, text, other)).ids(), ['first', 'ok'], `${first}, then ${text}`);
  }
  // On a line of its own: one that leaves something out by its first words, and beside "whatever is ready" any.
  for (const text of ['C&P all\nExcluding the ferns', 'C&P all. Minus the ferns', 'C&P all\n- apart from the ferns', 'C&P all. Other than the ferns', 'C&P all. I mean the ferns', 'C&P whatever is ready\nThe ferns can\'t go yet', 'Keep the ferns back.\nC&P the lot']) assert.equal(mayChangeOne({ text }), true, text);
  // By itself each waits, as any OK does: it is read as one.
  const alone = rig();
  await alone.ok('ok', 'C&P whatever is ready, excluding the ferns');
  await alone.pass(30e3);
  assert.deepEqual(alone.ids(), []);
  // And these have no limit.
  for (const text of ['C&P all and mend this pump', 'C&P, and yes to Fernwood', 'C&P and keep digging', 'The pump runs\nC&P all', 'Also C&P whatever is ready', 'I can\'t carry the big can.\nC&P all', 'C&P all at once']) assert.equal(mayChangeOne({ text }), false, text);
  assert.equal(mayChangeOne({ text: 'C&P all, once the ferns are in' }), true);
});

test('words for all of it, then "in", "for", "from", "about" or "on" behind an "and" or a "now", name a part', () => {
  for (const words of ['whatever is ready', 'the lot', 'what you have']) {
    for (const link of ['and', 'now', 'too', 'again', 'please', 'now and', 'and also', ',']) for (const part of ['in the garden', 'for the ferns', 'from the shed', 'about the gate', 'on the wall']) {
      const text = `C&P ${words}${link === ',' ? '' : ' '}${link} ${part}`;
      assert.equal(mayChangeOne({ text }), true, text);
    }
    for (const rest of ['and information helps', 'now and keep digging', ', then water the gate', 'please and thanks']) {
      const text = `C&P ${words} ${rest}`;
      assert.equal(mayChangeOne({ text }), false, text);
    }
  }
});

test('"that once" sets a limit and "at once" does not; what leaves something out does, in more words', () => {
  for (const text of ['C&P that once the tests pass', 'C&P the lot, push that once the ferns are in', 'C&P whatever is ready, do that once the tests pass', 'C&P all, great once the ferns are in']) assert.deepEqual([isPlainOk({ text }), mayChangeOne({ text }), setsLimit({ text })], [true, true, true], text);
  for (const text of ['C&P all at once', 'At once, C&P', 'C&P all.\nAt once please']) assert.deepEqual([isPlainOk({ text }), mayChangeOne({ text }), setsLimit({ text })], [true, false, false], text);
  for (const words of ['aside from the ferns', 'besides the ferns', 'ignore the ferns', 'ignoring the ferns', 'omit the ferns', 'omitting the ferns']) for (const text of [`C&P whatever is ready, ${words}`, `C&P all, ${words}`, `C&P all\n${words}`]) {
    assert.deepEqual([isPlainOk({ text }), mayChangeOne({ text }), setsLimit({ text })], [true, true, true], text);
  }
});

// ---- one step in plain words (12-31) ----

// [text, verb, the thing's name, whether he says that it comes on top, whether it begins as a yes]
const STEPS = [
  ['And restart the fern pump page', 'restart', 'fern pump page', true, false], ['also send the weekly list', 'send', 'weekly list', true, false], ['restart the pump too', 'restart', 'pump', true, false], ['restart the pump as well', 'restart', 'pump', true, false],
  ['Yes, and install the new-year update', 'install', 'new-year update', true, true], ['restart it also please', 'restart', '', true, false], ['plus restart my pump!', 'restart', 'pump', true, false],
  ['restart it', 'restart', '', false, false], ['Restart', 'restart', '', false, false], ['install it', 'install', '', false, false], ['land it', 'land', '', false, false], ['Send it, thank you', 'send', '', false, false], ['run it now', 'run', '', false, false],
  ['Watering and restart', 'restart', '', false, false], ['Updated and restart the pump', 'restart', 'pump', false, false], ['Done, restart it', 'restart', '', false, false],
  ['Updated, and restart the pump', 'restart', 'pump', false, false], ['Go ahead, and restart the pump', 'restart', 'pump', false, true], ['Done, , and restart the pump', 'restart', 'pump', false, false], ['Updated, and restart the pump too', 'restart', 'pump', true, false], ['Ok, and restart the pump', 'restart', 'pump', true, false],
  ['restart the pump again', 'restart', 'pump', false, false],
  ['Great, restart the pump', 'restart', 'pump', false, false], ['Ok, restart that pump', 'restart', 'pump', false, false], ['restart it. Thanks!', 'restart', '', false, false],
  ['Yes restart', 'restart', '', false, true], ['yes, restart it please', 'restart', '', false, true], ['Go ahead and restart it', 'restart', '', false, true], ['Yep. Restart the pump.', 'restart', 'pump', false, true], ['please do restart it', 'restart', '', false, true], ['Sounds good, send the list', 'send', 'list', false, true]
];
const NO_STEP = [
  // It changes one, sets a limit, or says no.
  'restart it instead', 'and restart it instead', 'no, restart the other one', 'and restart the other one', 'restart the right pump', 'and send the new list', 'and send the wrong list', 'just restart it', 'and only restart the pump', 'restart the pump but not the gate', 'don\'t restart it', 'and don\u2019t restart the pump',
  'restart the pump first', 'and restart the pump once the ferns are in', 'and restart the pump after', 'send the list minus ferns', 'and send the list aside from ferns', 'and send the list, ferns omitted', 'actually restart the pump', 'I mean restart the pump', 'restart the pump \u{1F44E}', 'restart the pump - no',
  // Where, when, how, to whom.
  'send it to Fern', 'and send it to Fern', 'and send the list to Fern', 'and send the list from the shed', 'send it back', 'push it to Friday', 'and restart the pump Friday', 'and restart it tomorrow', 'and restart the pump at noon', 'and restart the pump in the garden', 'and restart that quietly', 'and restart the pump slowly', 'start again', 'and start the pump again', 'start it again please',
  // Dictated, with no comma, or with a slip.
  'and restart the pump ferns stay', 'and restart the pump ferns look bad', 'and restart the page tests fail', 'and restart the page tests failed', 'and restart the pump skipping ferns',
  ...['alone', 'solo', 'beforehand', 'prior', 'ahead', 'next', 'ferns stays', 'hedge waits', 'holding ferns', 'leaving ferns', 'pending', 'gate fails', 'gate broke', 'gate broken', 'insted', 'tmr', 'tmrw'].map(w => `and restart the pump ${w}`),
  // A word of no list in front of the step.
  'Skipping and restart', 'Moving and restart', 'start over', 'and start it over', 'and restart the pump at 5', 'and land the second',
  // More than one thing, or something else beside it.
  'restart the pump and the gate', 'restart it and send it', 'restart it. Send it', 'and restart the pump, smaller pots', 'And restart the pump. Smaller pots', 'The gate is painted. And restart the pump', 'and restart ferns', 'and restart the big old red garden gate pump',
  // No step of the list, a question, a stop, nothing.
  'remove the ferns', 'and use the big can', 'change it', 'undo it', 'stop it', 'wait and restart it', 'and restart the pump?', 'can you restart it', 'or restart the pump', 'and', 'thanks', 'constructor', '', 'the restart', 'and restart the pump, C&P'
];

test('one step in plain words: a known verb, then nothing, "it", or "the" and a few words that name a thing; whatever else stands beside it, it is none', () => {
  for (const [text, verb, names, adds, answers] of STEPS) {
    const s = stepOf({ text });
    assert.deepEqual(s && [s.verb, s.names.join(' '), s.adds, s.answers], [verb, names, adds, answers], text);
    assert.deepEqual([isPlainOk({ text }), setsLimit({ text })], [false, false], text);
  }
  for (const text of NO_STEP) assert.equal(stepOf({ text }), null, text);
  for (const m of [null, {}, { text: 7 }, { text: 'restart it', attachments: PHOTO }, { text: 'restart it', attachments: SOUND }]) assert.equal(stepOf(m), null);
  assert.notEqual(stepOf({ text: `restart the${' '.repeat(PLAIN_OK_MAX - 15)}pump` }), null);
  assert.equal(stepOf({ text: `restart the${' '.repeat(PLAIN_OK_MAX - 14)}pump` }), null);
  assert.notEqual(stepOf({ text: `restart the ${'fern '.repeat(STEP_NAME_MAX)}` }), null);
  assert.equal(stepOf({ text: `restart the ${'fern '.repeat(STEP_NAME_MAX + 1)}` }), null);
});

// What becomes of `text`, sent `after` ms into the turn that `first` began.
const then = async (first, text, { other = false, after = 13e3 } = {}) => {
  const c = rig({ is: 'over', at: T0 - 5000 });
  await c.say('first', typeof first === 'string' ? { text: first } : first);
  c.opens(other);
  await c.pass(after);
  await c.ok('next', text);
  await c.pass(30e3);
  return c;
};
const HIS_WORDS = 'The gate is mended. C&P, I build the trellis next.';

test('as on 12-31: a step he asks for on top, thirteen seconds behind a message with a C&P in it, waits and begins a turn of its own', async () => {
  for (const other of [false, true]) {
    const c = await then(HIS_WORDS, 'And restart the fern pump page', { other });
    assert.deepEqual(c.ids(), ['first']);
    assert.deepEqual(c.hold.held(), ['next'], 'the page says that it waits');
    c.over();
    await c.pass(SETTLE_MS + LOOK_MS);
    assert.deepEqual([c.ids(), c.how.next, c.more], [['first', 'next'], { why: 'turnEnd', waited: true, ok: true }, {}]);
  }
  // Four minutes from his tap at the most, as any OK.
  const d = await then(HIS_WORDS, 'And restart the fern pump page');
  await d.pass(HOLD_MAX_MS - 30e3 - 1);
  assert.deepEqual(d.ids(), ['first']);
  await d.pass(1);
  assert.deepEqual(d.why.at(-1), ['next', 'limit']);
});

test('a take-back, a limit, a correction, a stop or a wait in the same shape goes at once', async () => {
  for (const first of [HIS_WORDS, 'C&P', 'yes', 'Restart the pump', 'Get the fern pump going again']) for (const other of [false, true]) for (const text of [
    'And don\'t restart the fern pump page', 'And not the hedge', 'And leave the hedge', 'And undo the hedge', 'And hold the hedge', 'And only restart the fern pump page', 'And restart the fern pump page first', 'And restart the fern pump page once the tests pass', 'And restart the fern pump page tomorrow',
    'restart the pump instead', 'no, restart the other one', 'And restart the other one', 'And restart the right pump', 'And send the list aside from ferns', 'And send it to Fern', 'stop', 'And stop the pump', 'wait', 'Wait, restart the pump', 'And wait with the pump', 'And remove the hedge', 'And restart the pump?'
  ]) {
    const c = await then(first, text, { other });
    assert.deepEqual(c.ids(), ['first', 'next'], `${first}, then ${text}`);
    assert.equal(c.how.next.waited, false);
  }
});

test('a step goes at once behind one of the same kind, since it may correct it, also when he says "and"', async () => {
  for (const [first, text] of [
    ['Restart the fern pump', 'restart the gate pump'], ['Restart the fern pump', 'And restart the gate pump'], ['Can you reboot the shed box?', 'And restart the gate pump'], ['I am restarting the shed myself', 'And restart the gate pump'], ['Bounce the fern pump', 'yes restart the gate pump'],
    ['C&P', 'land it'], ['C&P', 'And land the hedge'], [HIS_WORDS, 'And commit the hedge'], [HIS_WORDS, 'And push the hedge'], ['C&P', 'publish it'], ['C&P', 'And ship the hedge'], ['C&P', 'And deploy the hedge'],
    ['Email the fern list', 'And send the gate list'], ['Post the fern list', 'And send the gate list'], ['Sent you the list', 'And submit the gate list'], ['Reinstall the pump', 'And install the gate update'],
    // Other words for a sending, and what the step would turn round.
    ['Reply to Fern with the short list', 'yes send the long list'], ['Respond to Fern', 'And send the long list'], ['Text Fern the list', 'And send the long list'], ['Message Fern', 'yes send the list'], ['Tell Fern', 'And post the list'],
    ['Uninstall the app', 'yes install the app'], ['Kill the shed server', 'And start the shed server'], ['Shut the pump down', 'And restart the pump'], ['Take the old fern pump down', 'yes restart the pump'], ['Stop the pump', 'And restart the pump'],
    // Work may be wanted as a part of what runs.
    ['C&P', 'run the tests'], ['C&P', 'And run the tests'], ['C&P', 'And update the notes'], ['Shoot the list over', 'And build the page']
  ]) assert.deepEqual((await then(first, text)).ids(), ['first', 'next'], `${first}, then ${text}`);
  // Another kind of step is none of these.
  for (const [first, text] of [['C&P', 'And send the list'], ['C&P', 'And install the update'], ['Install the update', 'And restart the pump'], ['Send the list', 'And restart the pump'], ['Run the tests', 'And restart the pump'], ['Update the notes', 'And land the hedge']]) assert.deepEqual((await then(first, text)).ids(), ['first'], `${first}, then ${text}`);
  // Behind two, the same kind may be the older one.
  const c = rig({ is: 'over', at: T0 - 5000 });
  await c.ok('one', 'Restart the fern pump');
  await c.ok('two', 'C&P');
  c.opens();
  await c.pass(60e3);
  assert.deepEqual(c.ids(), ['one']);
  await c.ok('three', 'And restart the gate pump');
  assert.deepEqual(c.ids(), ['one', 'two', 'three']);
});

test('one that does not say that it comes on top waits behind a bare C&P alone, and a yes behind all that is no yes', async () => {
  for (const [first, text, waits] of [
    ['C&P', 'restart the pump', true], ['C&P 1 2, thanks', 'restart it', true], ['C&P 2', 'restart it', true], ['C and P all', 'send the list', true], ['C&P the ferns', 'restart it', false], [HIS_WORDS, 'restart the pump', false], ['C&P but not 2', 'restart it', false], ['C&P?', 'restart it', false],
    ['How are the ferns?', 'restart it', false], ['Get the fern pump going again', 'restart the gate pump', false], ['Shoot the fern list over', 'send it', false],
    ['How are the ferns?', 'yes restart it', true], [HIS_WORDS, 'Yes, restart the pump', true], ['Get the shed warm', 'go ahead and restart the pump', true],
    // To what he said yes is not known here.
    ...['yes', 'b', 'ok', 'sure, the gate', '2', 'Looks good to me', '\u{1F44D}', 'Yes. C&P', ''].flatMap(first => [[first, 'yes restart it', false], [first, 'restart it', false], [first, 'And restart it', false], [first, 'And restart the pump', true]])
  ]) for (const other of [false, true]) assert.deepEqual((await then(first, text, { other })).ids(), waits ? ['first'] : ['first', 'next'], `${first}, then ${text}`);
  // His answer to a card and a stop by Face ID: what they let start is not in their text.
  for (const first of [{ kind: 'verdict', text: 'allow' }, { kind: 'verdict', text: 'deny' }, { kind: 'stop', text: 'Stop the run: restart the ferns' }]) for (const [text, waits] of [['restart it', false], ['yes restart it', false], ['And restart the pump', true]]) {
    assert.deepEqual((await then(first, text)).ids(), waits ? ['first'] : ['first', 'next'], `${first.text}, then ${text}`);
  }
  // A tap that approves nothing has nothing to change.
  for (const [name, tap] of Object.entries(NO_YES_TAPS)) assert.deepEqual((await then({ text: tap.text, meta: tapMeta(tap) }, 'restart it')).ids(), ['first'], name);
});

test('how far back is looked: twenty minutes for one that comes on top, an hour for any other', async () => {
  for (const [text, ms] of [['And restart the gate pump', LATELY_MS], ['restart the gate pump', STEP_LATELY_MS], ['And restart it', STEP_LATELY_MS]]) for (const [more, ids] of [[0, ['first', 'next']], [1, ['first']]]) {
    assert.deepEqual((await then('Restart the fern pump', text, { after: ms + more })).ids(), ids, `${text}, ${more}`);
  }
});

// The lead's own message, at this moment.
const asks = (c, text, more = {}) => c.msg(`ask${c.seq}`, { from: 'jarvis', text, ...more });

test('the answer to the lead\'s last question waits, whatever came before that question', async () => {
  const run = async (ask, text, { before = 'Get the fern pump going again', since = null, more = {}, wait = 1000 } = {}) => {
    const c = rig({ is: 'over', at: T0 - 5000 });
    await c.say('first', { text: before });
    c.opens();
    await c.pass(1000);
    for (const a of [].concat(ask)) { asks(c, a, more); await c.pass(wait); }
    if (since !== null) { await c.say('since', { text: since }); await c.pass(1000); }
    await c.ok('next', text);
    await c.pass(5000);
    return !c.ids().includes('next');
  };
  for (const [ask, text] of [
    ['OK to restart the fern pump?', 'restart it'], ['The gate pump has new parts. OK to restart it?', 'Restart the gate pump'], ['Shall I run the hose test?', 'run it'], ['C&P for the hedge?', 'land it'], ['C&P for the hedge?', 'merge the hedge'], ['**Want me to send the list?** It is short.', 'send it'], ['Should I be restarting the pump now?', 'restart'],
    [['OK to restart the fern pump?', 'The ferns are fine.'], 'restart it'], ['OK to restart the fern pump?', 'Watering and restart'], ['OK to restart the fern pump?', 'Updated and restart the fern pump'],
    ['The gate and the hedge are clean. Shall I land them now?', 'land the hedge'], ['The moss is in. OK to land the moss when it is ready?', 'land the moss'],
    ['May I restart the pump?', 'restart it'], ['Do you want me to restart the pump?', 'restart it'], ['Done. Is it OK to go ahead and restart it?', 'restart it'], ['OK to C&P the hedge?', 'land it'], ['> the gate leaks\n\nIt isn\'t the pump\'s fault. OK to restart the pump?', 'restart the pump']
  ]) assert.equal(await run(ask, text), true, `${ask} ${text}`);
  // Even one of the same kind: it was there before he was asked.
  assert.equal(await run('Landed. OK to land the hedge too?', 'land it', { before: 'C&P' }), true);
  for (const [ask, text, more] of [
    ['I restart the fern pump.', 'restart it'], ['Did you see the ferns? I restart the pump.', 'restart it'], ['OK to restart the fern pump?', 'send it'], ['OK to restart the fern pump?', 'restart the gate pump'],
    ['Restart the fern pump or the gate pump?', 'restart the gate pump'], ['Which one, restart the pump?', 'restart the pump'], ['Should I restart the gate pump instead?', 'restart the gate pump'],
    // No offer: he asks what was meant, or when it was, or asks in words that offer nothing.
    ['Landing all three now. Did you want me to land only the ferns?', 'land the ferns', { before: 'C&P all' }], ['Landing all three now. Did you want me to land the ferns?', 'land the ferns', { before: 'C&P all' }],
    ['Restarting the fern pump now. When did you last restart the gate pump?', 'restart the gate pump', { before: 'Restart the fern pump' }], ['Is that your C&P for the hedge?', 'land the hedge', { before: 'C&P all' }],
    ['When should I restart the pump?', 'restart it'], ['You said OK to restart the pump, right?', 'restart it'], ['Fern asks: should I restart the pump?', 'restart it'], ['Should I water the ferns while they restart the pump?', 'restart it'], ['OK to stop the pump?', 'start the pump'],
    ['How are the ferns? OK to restart the pump, as you said.', 'restart the pump'], ['OK to restart the fern pump or the gate pump?', 'restart the gate pump'],
    // An offer with a limit in it.
    ['OK to restart the pump once the ferns are in?', 'restart the pump'], ['Shall I land only the ferns?', 'land the ferns', { before: 'C&P all' }],
    // The thing stands elsewhere in his message, not in the offer.
    ['Landing the ferns, the hedge and the gate. OK to land the moss too?', 'land the ferns', { before: 'C&P all' }],
    // (Also with an "it" that is not the thing to land, or a "that" or "this" behind the verb.)
    ...['OK to land the moss when it is ready?', 'OK to land the moss with them?', 'OK to land that moss?', 'OK to land this?', 'OK to land it\'s moss?'].map(q => [`Landing the ferns, the hedge and the gate. ${q}`, 'land the ferns', { before: 'C&P all' }]),
    // Somebody else's words.
    ['Fern wrote: "Can you send the gate list?" I am sending the fern list, as you said.', 'send the gate list', { before: 'Send the fern list' }],
    ...['"Should I send the gate list?"', '\u201CShould I send the gate list?\u201D', '\u2018Should I send the gate list?\u2019', '\'Shouldn\'t we? Should I send the gate list?\'', '`Should I send the gate list?`', '> Should I send the gate list?', '- > Fern:\nShould I send the gate list?', 'Fern wrote: "It leaks.\nShould I send the gate list?'].map(q => [`I am sending the fern list.\n${q}`, 'send the gate list', { before: 'Send the fern list' }]),
    // A later question took its place.
    [['OK to restart the fern pump?', 'How are the ferns?'], 'restart it'],
    // Not what he had before him as he tapped.
    ['OK to restart the fern pump?', 'restart it', { more: { editedAt: T0 + 2000 } }],
    // What he said since may have been the answer already.
    ['OK to restart the fern pump?', 'restart it', { since: 'the fern one' }], ['OK to restart the fern pump?', 'restart it', { since: 'yes' }], ['OK to restart the fern pump?', 'restart the pump', { since: 'Restart the gate' }],
    ['OK to restart the fern pump?', 'restart it', { wait: STEP_LATELY_MS - 1000 }]
  ]) assert.equal(await run(ask, text, more), more?.wait !== undefined, `${[ask].flat().join(' ')} ${more?.since ?? ''} ${text}`);
  // With a C&P since, which says what it is for.
  assert.equal(await run('OK to restart the fern pump?', 'restart it', { since: 'C&P' }), true);
  // Tapped before the question was there: no answer to it.
  const c = rig({ is: 'over', at: T0 - 5000 });
  await c.say('first', { text: 'Get the fern pump going again' });
  c.opens();
  await c.pass(5000);
  asks(c, 'OK to restart the fern pump?');
  await c.pass(1000);
  await c.say('next', { text: 'restart it', meta: { tappedAt: c.t - 1000 } });
  assert.deepEqual(c.ids(), ['first', 'next']);
  // The lead's messages can't be read: as if he had asked nothing, and one line that says so.
  const d = rig({ is: 'over', at: T0 - 5000, hold: { leadSaid: () => { throw new Error('about ferns'); } } });
  await d.say('first');
  d.opens();
  await d.ok('next', 'restart it');
  assert.deepEqual(d.ids(), ['first', 'next']);
  assert.equal(d.logs.length, 1);
  assert.doesNotMatch(d.logs[0], /ferns|restart/);
  assert.equal(asksAnything(null), false);
});

test('a step that waits is an OK in all else: it keeps its own turn, a take-back takes it along, an Allow leaves it, and a short yes in other words waits too', async () => {
  const c = rig({ other: false });
  await c.ok('one');
  await c.ok('two', 'And restart the pump');
  await c.pass(1000);
  assert.deepEqual(c.ids(), []);
  c.over();
  await c.pass(SETTLE_MS + LOOK_MS);
  assert.deepEqual(c.ids(), ['one']);
  c.opens();
  await c.pass(2000);
  answers(c, 'allow', 'allow');
  assert.deepEqual([c.ids(), c.hold.held()], [['one', 'allow'], ['two']]);
  await c.say('back', { text: 'the gate can stay' });
  assert.deepEqual([c.ids(), c.more], [['one', 'allow', 'two', 'back'], { two: 1 }]);
  for (const text of ['ok', 'Okay thanks', 'yep', 'Sure', 'yeah do it', 'do it', 'go for it', 'Sounds good', 'Looks good!', 'please do', 'Perfect, yes']) {
    assert.deepEqual([isPlainOk({ text }), mayChangeOne({ text }), mayBeOk({ text })], [true, false, true], text);
    assert.deepEqual((await then('How are the ferns?', text)).ids(), ['first'], text);
    assert.deepEqual((await then('yes', text)).ids(), ['first'], text);
  }
  // Which one is meant may be another than the OK before it was for.
  for (const first of ['yes', 'C&P', 'ok']) assert.deepEqual((await then(first, 'yes to both')).ids(), ['first'], first);
  for (const text of ['do that', 'ok both', 'yes, do both', 'do all']) { assert.deepEqual((await then('How are the ferns?', text)).ids(), ['first'], text); assert.deepEqual((await then('yes', text)).ids(), ['first', 'next'], text); }
  for (const text of ['ok but leave the ferns', 'sure?', 'I\'m not sure', 'ok wait', 'looks good except the ferns', 'don\'t do it', 'sounds good, the ferns']) assert.equal(isPlainOk({ text }), false, text);
});

test('H2: at every moment of an OK\'s way, a take-back is never left waiting once the OK has gone', async () => {
  // Every order of: the turn's end, the next turn (his, or something else's), the take-back; at every
  // tenth of a second round them.
  for (const own of [true, false]) for (const next of [null, false, true]) for (let when = 0; when <= 2000; when += 50) {
    const c = rig({ other: !own });
    await c.ok('ok');
    let took = null;
    for (let t = 0; t < 4000; t += 10) {
      if (t === 500) c.over();
      if (t === 700 && next !== null) c.opens(next);
      if (c.ids().includes('ok') && c.reading.is === 'over' && next === null && t > 1000 && t % 1000 === 0) c.opens();
      if (t === when) await c.say('back', { text: 'no, leave it' });
      await c.pass(10);
      const [gone, back] = [c.ids().includes('ok'), c.ids().includes('back')];
      if (gone && t >= when && !back) took = (took ?? 0) + 10;
    }
    const label = `${own ? 'his' : 'another'} turn, then ${next}, take-back at ${when}`;
    assert.ok((took ?? 0) <= SETTLE_MS + LOOK_MS, `${label}: ${took} ms`);
    if (c.ids()[1] === 'back' && when <= 400) assert.equal(c.more.ok, 1, label);
  }
});

test('H2: the same with every shape: one that may wait does in his own turn, and gets its own; behind an OK that has gone, one that may change it never waits', async () => {
  for (const m of WAITS) {
    const c = rig({ other: false });
    await c.say('ask');
    await c.say('ok', m);
    await c.pass(30e3);
    assert.deepEqual(c.ids(), ['ask'], m.text.slice(0, 80));
    c.over();
    await c.pass(SETTLE_MS + LOOK_MS);
    assert.deepEqual([c.why.at(-1), c.more], [['ok', 'turnEnd'], {}], m.text.slice(0, 80));
  }
  for (const text of GO.filter(t => t !== '')) {
    const c = rig({ other: false });
    await c.say('one', { text });
    assert.deepEqual(c.ids(), ['one'], text);
  }
  // Each as the second message, at moments round the first one's hand-over (half a second in).
  const ok = WAITS.filter(m => m.behind && m.attachments.length === 0)[6];
  for (const m of [...WAITS, ...GO.filter(t => t !== '').map(text => ({ text, behind: false }))]) for (const next of [false, true]) for (const when of [0, 300, 700, 800, 860, 900, 1500, 3000]) {
    const c = rig();
    await c.say('ok', { text: ok.text });
    let late = 0;
    for (let t = 0; t < 4000; t += 20) {
      if (t === 500) c.over();
      if (t === 900) c.opens(next);
      if (t === when) await c.say('back', { text: m.text, attachments: m.attachments ?? [] });
      await c.pass(20);
      if (t >= when && c.ids().includes('ok') && !c.ids().includes('back')) late += 20;
    }
    const label = `${m.text.slice(0, 60)} at ${when}, then ${next ? 'a report\'s' : 'his'} turn`;
    if (m.behind) assert.deepEqual(c.ids(), ['ok'], `${label}: waits for a turn of its own`);
    else { assert.ok(late <= SETTLE_MS + LOOK_MS, `${label}: ${late} ms`); if (when <= 300) assert.equal(c.more.ok, 1, label); }
  }
});

// ---- M1 and the log ----

test('M1: while an older page is open one waits a hundred seconds at the most, and a change counts for one that waits already', async () => {
  assert.ok(OLD_PAGE_MAX_MS + LOOK_LIMIT_MS + LOOK_MS < 2 * 60e3 - 10e3, 'well before that page calls it stuck');
  const c = rig();
  c.limit = OLD_PAGE_MAX_MS;
  await c.say('a');
  await c.pass(OLD_PAGE_MAX_MS - 1);
  assert.deepEqual(c.out, []);
  await c.pass(1);
  assert.deepEqual(c.why, [['a', 'limit']]);
  // Opened when one has waited longer than that already.
  const d = rig();
  await d.say('a');
  await d.pass(OLD_PAGE_MAX_MS + 30e3);
  assert.deepEqual(d.out, []);
  d.limit = OLD_PAGE_MAX_MS;
  await d.pass(LOOK_MS);
  assert.deepEqual(d.why, [['a', 'limit']]);
  // Never more than four minutes, and the shorter time when it can't be told.
  const e = rig();
  e.limit = 3600e3;
  await e.say('a');
  await e.pass(HOLD_MAX_MS);
  assert.deepEqual(e.ids(), ['a']);
  for (const limit of [() => { throw new Error('no'); }, () => undefined]) {
    const f = rig({ hold: { limit } });
    await f.say('a');
    await f.pass(OLD_PAGE_MAX_MS);
    assert.deepEqual(f.ids(), ['a']);
  }
});

test('L3: a hand-over that throws stops nothing, on the timer or off it, and is said once without a word of it', async () => {
  const c = rig();
  c.line = c.hold.open({ since: 1, goes: () => true, deliver: m => { c.out.push([m.id]); throw new TypeError('about a'); } });
  await c.say('a');
  await c.pass(HOLD_MAX_MS);
  assert.deepEqual(c.ids(), ['a']);
  c.line.push(c.msg('x', { kind: 'event', from: 'system' }));
  assert.deepEqual(c.ids(), ['a', 'x']);
  assert.deepEqual(c.logs, ['chat: handing a message to the lead failed (TypeError)']);
});

test('L4: the log says whether the hold is on, when that changes, and when the reading has been lost for five minutes', async () => {
  const c = rig();
  await c.hold.check();
  await c.hold.check();
  assert.equal(c.logs.length, 1);
  assert.match(c.logs[0], /^busy hold: on;/);
  c.off = true;
  await c.hold.check();
  assert.equal(c.logs[1], 'busy hold: off (the file busy-hold-off is there); each message goes to the lead at once');
  c.off = false;
  await c.hold.check();
  assert.match(c.logs[2], /^busy hold: on;/);
  c.logs.length = 0;
  c.reading = { is: 'unknown', at: null };
  await c.hold.check();
  c.t += UNKNOWN_SAY_MS - 1;
  await c.hold.check();
  assert.deepEqual(c.logs, []);
  c.t += 1;
  await c.hold.check();
  await c.hold.check();
  assert.equal(c.logs.length, 1);
  assert.match(c.logs[0], /not been known whether a turn of the lead's is open/);
  c.over();
  await c.hold.check();
  await c.hold.check();
  assert.deepEqual(c.logs.slice(1), ['busy hold: whether a turn of the lead\'s is open is known again']);
  // No channel is there: nothing is read, and nothing said.
  c.line.stop();
  const looks = c.looks;
  c.t += 3600e3;
  await c.hold.check();
  assert.equal(c.looks, looks);
  const none = rig({ hold: { on: false } });
  await none.hold.check();
  assert.deepEqual(none.logs, ['busy hold: off (HOLD_ON is false); each message goes to the lead at once']);
});

test('a typed stop goes at once, and what waits in front of it goes first', async () => {
  const c = rig();
  await c.say('a');
  await c.pass(1000);
  await c.say('b');
  c.line.push(c.msg('halt', { text: 'Stop. Not that one' }));
  assert.deepEqual(c.ids(), ['a', 'b', 'halt'], 'in that very moment, and in his order');
  assert.deepEqual(c.why.at(-1), ['halt', 'atOnce']);
  assert.deepEqual(c.why[0], ['a', 'passed']);
  await c.pass(HANDED_MS);
  await c.say('d');
  assert.deepEqual(c.ids(), ['a', 'b', 'halt', 'd'], 'so does what he says next, in the turn that goes on');
  await c.ok('e');
  await c.pass(5000);
  assert.deepEqual(c.ids(), ['a', 'b', 'halt', 'd'], 'an OK after it waits again');
});

test('a card\'s answer, a stop by Face ID and an event never wait, and nothing overtakes', async () => {
  for (const [kind, from] of [['verdict', 'jeff'], ['stop', 'jeff'], ['event', 'system']]) {
    const free = rig();
    free.line.push(free.msg('x', { kind, from }));
    assert.deepEqual(free.ids(), ['x'], `${kind}: with nothing waiting, no look is made`);
    assert.equal(free.looks, 0);
    const c = rig();
    await c.say('a');
    await c.pass(2000);
    c.line.push(c.msg('x', { kind, from }));
    assert.deepEqual(c.ids(), ['a', 'x'], kind);
    assert.deepEqual(c.why, [['a', 'passed']]);
    assert.deepEqual(c.hold.held(), []);
  }
});

// What the store does with the answer to a card (lib/chat-store.mjs, append), for the rig: the numbers of
// the ones that stay behind it are handed round, so that its line has the lowest.
const answers = (c, id, behavior) => {
  const m = c.msg(id, { kind: 'verdict', meta: { behavior } });
  const order = [m, ...c.hold.staysBehind(m)], numbers = order.map(lineOf).sort((a, b) => a - b);
  order.forEach((x, i) => { x.line = numbers[i]; });
  c.line.push(m);
};

test('an Allow leaves the plain OKs waiting, each for a turn of its own; a Deny is a no and takes them along', async () => {
  const c = rig({ other: false });
  await c.ok('one');
  c.line.push(c.msg('reply', { from: 'jarvis' }));
  await c.ok('two', 'C&P');
  await c.pass(2000);
  answers(c, 'allow', 'allow');
  assert.deepEqual(c.ids(), ['allow', 'reply'], 'in that very moment');
  assert.deepEqual(c.hold.held(), ['one', 'two']);
  answers(c, 'again', 'allow');
  assert.deepEqual(c.ids(), ['allow', 'reply', 'again'], 'a second card in the same step');
  c.over();
  await c.pass(SETTLE_MS + LOOK_MS);
  assert.deepEqual(c.ids(), ['allow', 'reply', 'again', 'one']);
  c.over();
  await c.pass(HANDED_MS + LOOK_MS);
  assert.deepEqual(c.why, [['one', 'turnEnd'], ['two', 'turnEnd']]);

  const d = rig({ other: false });
  await d.ok('one');
  await d.pass(2000);
  answers(d, 'deny', 'deny');
  assert.deepEqual(d.ids(), ['one', 'deny']);
  assert.deepEqual(d.why, [['one', 'passed']]);
});

test('an Allow keeps no take-back and nothing past its time: what is no plain OK goes in front of it with all before it, and the four minutes run from the tap', async () => {
  const c = rig();
  await c.ok('one');
  await c.say('back', { text: 'the garden gate' });
  await c.ok('two');
  await c.pass(1000);
  assert.deepEqual(c.ids(), []);
  answers(c, 'allow', 'allow');
  assert.deepEqual(c.ids(), ['one', 'back', 'allow']);
  assert.deepEqual(c.hold.held(), ['two']);
  await c.say('no', { text: 'no, leave it' });
  assert.deepEqual(c.ids(), ['one', 'back', 'allow', 'two', 'no'], 'a take-back after it goes at once, the OK first');
  assert.equal(c.more.two, 1, 'and the OK says that more follows');

  const d = rig({ other: false });
  await d.ok('one');
  await d.pass(HOLD_MAX_MS - 1000);
  answers(d, 'allow', 'allow');
  await d.pass(999);
  assert.deepEqual(d.ids(), ['allow']);
  await d.pass(1);
  assert.deepEqual(d.ids(), ['allow', 'one']);
  assert.deepEqual(d.why, [['one', 'limit']]);
});

test('M1: an OK with a limit or a take-back in any line or sentence goes with the Allow, as before; one that only says which stays', async () => {
  const goes = [
    'C&P. Don\'t publish the ferns', 'C&P\nleave the ferns', 'Not the ferns.\nC&P', 'No ferns today. C&P', 'C&P. Don\u2019t publish the ferns', 'C&P\n\nThe gate is fine. Only that one', 'C&P. The ferns shouldn\'t go out',
    'C&P\nI changed my mind on the ferns', 'C&P. We can drop the ferns', 'C&P\nEverything before the ferns', 'C&P. Please avoid the ferns', 'C&P\nthe ferns \u{1F44E}', 'The ferns can\'t land yet\nC&P', 'C&P\nThat was great, undo the ferns', 'C&P\nCan you undo the ferns', 'There is no way I can carry it. C&P',
    'C&P\nthe ferns tomorrow', 'C&P. The ferns tonight', 'C&P\nask me first', 'C&P\nonce I have looked', 'C&P. Pause the ferns', 'Please delay the ferns.\nC&P', 'C&P\nplease remove the ferns', 'C&P. Keep the ferns back', 'C&P\nHang on', 'c and p the gate and the ferns tomorrow',
    ...['doesnt', 'isnt', 'arent', 'didnt', 'wouldnt', 'havent'].map(w => `C&P\nthe gate ${w} squeak`), ...['\u{1F6AB}', '\u26D4', '\u26D4\uFE0F', '\u23F8', '\u23F8\uFE0F', '\u2717', '\u2716', '\u2716\uFE0F'].map(s => `C&P\nthe ferns ${s}`)
  ];
  const stays = ['C&P thanks', 'C&P, thank you!', 'C&P\nThanks \u{1F44D}', 'C&P\nKeep watering the ferns', 'C&P\nThe gate is back up','C&P', 'C&P all', 'C&P 2', 'C and P', 'C&P everything, thanks', 'The gate is painted.\nC&P', 'C&P\nHow are the ferns?', 'C&P everything\nHave you seen https://example.test/a?b=not', 'yes', 'b', 'go ahead'];
  for (const [list, limits] of [[goes, true], [stays, false]]) for (const text of list) {
    assert.deepEqual([isPlainOk({ text }), setsLimit({ text })], [true, limits], text);
    const c = rig({ other: false });
    await c.ok('one', text);
    await c.pass(2000);
    assert.deepEqual(c.ids(), [], 'it waits, as before');
    answers(c, 'allow', 'allow');
    assert.deepEqual(c.ids(), limits ? ['one', 'allow'] : ['allow'], text);
  }
  // A photo or a file may hold a limit, whatever the words say; a voice note's sound is its words.
  for (const [type, limits] of [['image/jpeg', true], ['application/pdf', true], ['text/plain', true], [undefined, true], ['audio/mp4', false]]) {
    const m = { text: 'C&P', attachments: [{ type }] };
    assert.deepEqual([isPlainOk(m), setsLimit(m)], [true, limits], String(type));
  }
  assert.equal(setsLimit({ text: 'C&P', attachments: [] }), false);
  // It takes a clean one in front of it along; one behind it stays.
  const c = rig({ other: false });
  await c.ok('one');
  await c.ok('limit', 'C&P. We can drop the ferns');
  await c.ok('two');
  await c.pass(2000);
  assert.deepEqual(c.ids(), []);
  answers(c, 'allow', 'allow');
  assert.deepEqual(c.ids(), ['one', 'limit', 'allow']);
  assert.deepEqual(c.hold.held(), ['two']);
});

test('nothing stays behind an Allow with the hold off, no stream, or no OK waiting; nor behind anything else', async () => {
  const allow = { kind: 'verdict', meta: { behavior: 'allow' } };
  const c = rig();
  assert.deepEqual(c.hold.staysBehind(allow), []);
  await c.ok('one');
  assert.deepEqual(c.hold.staysBehind(allow).map(m => m.id), ['one']);
  for (const m of [{ kind: 'verdict', meta: { behavior: 'deny' } }, { kind: 'verdict', meta: null }, { kind: 'stop' }, { kind: 'event' }, { kind: 'chat', meta: { behavior: 'allow' } }, null]) assert.deepEqual(c.hold.staysBehind(m), [], JSON.stringify(m));
  c.off = true;
  assert.deepEqual(c.hold.staysBehind(allow), []);
  c.off = false;
  c.line.stop();
  assert.deepEqual(c.hold.staysBehind(allow), []);
});

test('what has no line of its own moves nobody, and keeps its place', async () => {
  const c = rig();
  await c.say('a');
  c.line.push(c.msg('reply', { from: 'jarvis' }));
  c.line.push(c.msg('note', { from: 'system', kind: 'notice' }));
  c.line.push(c.msg('gone', { from: 'system', kind: 'event', dead: true }));
  await c.ok('b');
  await c.pass(5000);
  assert.deepEqual(c.out, []);
  c.over();
  await c.pass(SETTLE_MS + LOOK_MS);
  assert.deepEqual(c.ids(), ['a', 'reply', 'note', 'gone']);
  c.over();
  await c.pass(HANDED_MS + LOOK_MS);
  assert.deepEqual(c.ids(), ['a', 'reply', 'note', 'gone', 'b']);
  const alone = rig();
  alone.line.push(alone.msg('reply', { from: 'jarvis' }));
  assert.deepEqual(alone.ids(), ['reply']);
});

test('switched off, by the constant or the kill file, each goes at once; so does one that waits already', async () => {
  assert.equal(HOLD_ON, true);
  assert.equal(BUSY_HOLD_KILL_FILE, 'busy-hold-off');
  const c = rig({ hold: { on: false } });
  c.line.push(c.msg('a'));
  assert.deepEqual(c.ids(), ['a']);
  assert.equal(c.looks, 0);
  const d = rig();
  await d.say('a');
  await d.pass(1000);
  d.off = true;
  await d.pass(LOOK_MS);
  assert.deepEqual(d.ids(), ['a']);
  d.line.push(d.msg('b'));
  assert.deepEqual(d.ids(), ['a', 'b']);
  const e = rig({ hold: { off: () => { throw new Error('no'); } } });
  e.line.push(e.msg('a'));
  assert.deepEqual(e.ids(), ['a'], 'a switch that can\'t be read is off');
});

test('the page is told which ones wait, once they have for a moment, and that they went', async () => {
  const c = rig();
  await c.say('a');
  await c.pass(SHOW_MS - 50);
  assert.deepEqual(c.shown, []);
  await c.pass(LOOK_MS);
  assert.deepEqual(c.shown, [['a']]);
  await c.ok('b');
  await c.pass(SHOW_MS + LOOK_MS);
  assert.deepEqual(c.hold.held(), ['a', 'b']);
  c.over(c.t - 1000);
  await c.pass(LOOK_MS);
  assert.deepEqual(c.hold.held(), ['b']);
  c.line.stop();
  assert.deepEqual(c.shown, [['a'], ['a', 'b'], ['b'], []]);
  // A listener that throws costs nobody else.
  const d = rig();
  d.hold.subscribe(() => { throw new Error('no'); });
  let heard = 0;
  const leave = d.hold.subscribe(() => { heard += 1; });
  await d.say('a');
  await d.pass(1000);
  assert.equal(heard, 1);
  leave();
  d.line.stop();
  assert.equal(heard, 1);
});

test('a stream that ends drops what waits, unsent, and a stream of before ends nothing of the new one', async () => {
  const c = rig();
  await c.say('a');
  const old = c.line;
  c.line = c.hold.open({ since: 1, goes: () => true, deliver: (m, { waited }) => c.out.push([`new-${m.id}`, waited]) });
  old.stop();
  await c.ok('b');
  await c.pass(SHOW_MS + LOOK_MS);
  assert.deepEqual(c.hold.held(), ['b'], 'the page still hears of the new one');
  c.over(T0 - 1);
  await c.pass(5000);
  assert.deepEqual(c.ids(), ['new-b']);
  old.push(c.msg('z'));
  assert.deepEqual(c.ids(), ['new-b']);
  assert.equal(c.asked, 1);
});

test('should the wait itself fail, all that waits goes, and one line says so without a word of it', async () => {
  const c = rig();
  await c.say('a');
  await c.say('b');
  c.reading = { get is() { throw new Error('about a'); } };
  await c.pass(LOOK_MS);
  assert.deepEqual(c.ids(), ['a', 'b']);
  assert.equal(c.logs.length, 1);
  assert.doesNotMatch(c.logs[0], /about/);
  const d = rig();
  d.reading = null;
  await d.say('a');
  assert.deepEqual(d.ids(), ['a'], 'no answer at all');
});

// ---- over the socket, with the real store and a file ----

const call = ({ socketPath, method = 'GET', path, headers = {}, body }) => new Promise((resolve, reject) => {
  const raw = body === undefined ? null : Buffer.from(JSON.stringify(body));
  const req = request({ socketPath, method, path, headers: { ...(raw ? { 'Content-Type': 'application/json', 'Content-Length': raw.length } : {}), ...headers } }, res => {
    const chunks = [];
    res.on('data', c => chunks.push(c));
    res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
  });
  req.on('error', reject);
  if (raw) req.write(raw);
  req.end();
});
const until = async (fn, what, ms = 2000) => {
  const from = Date.now();
  while (!fn()) {
    if (Date.now() - from > ms) throw new Error(`timed out waiting for ${what}`);
    await new Promise(r => setTimeout(r, 5));
  }
  return Date.now() - from;
};
const rest = ms => new Promise(r => setTimeout(r, ms));

async function world({ rows = [prompt(Date.now())] } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'busy-'));
  const file = join(dir, 'lead-1.jsonl');
  await writeFile(file, jsonl(rows));
  const w = { dir, file, ahead: 0, streams: [], sent: [], token: null };
  const now = () => Date.now() + w.ahead;
  w.store = createChatStore({ dir: join(dir, 'chat'), now });
  await w.store.load();
  w.make = () => {
    w.hold = createBusyHold({ reader: createTurnReader({ leads: () => [{ sessionId: 'lead-1', mains: [file] }] }), now, mono: () => performance.now() + w.ahead, lately: t => w.store.ownerDidSince(t), leadSaid: t => w.store.leadSaidSince(t), sent: (m, how) => w.sent.push([m.text, how.why]), log: () => {} });
    w.router = createSocketRouter({ store: w.store, now, log: () => {}, pingMs: 60e3, busy: w.hold, verifyRestart: async () => ({ ok: true }) });
  };
  w.make();
  w.srv = createServer((req, res) => w.router.handler(req, res));
  const socketPath = join(dir, 's.sock');
  await new Promise(r => w.srv.listen(socketPath, r));
  w.call = opts => call({ socketPath, ...opts, headers: w.token ? { [SESSION_HEADER]: w.token } : {} });
  w.hello = async (pid = 100, more = {}) => { const h = await w.call({ method: 'POST', path: '/v1/hello', body: { pid, startedAt: Date.now() - 60e3, capabilities: ['events', 'stop'], ...more } }); w.token = h.json.token; return h.json; };
  // As the released channel does: a line at or below the last number it had is dropped.
  w.listen = async after => {
    const s = { lines: [], taken: [], last: after };
    {
      s.req = request({ socketPath, path: `/v1/inbound?after=${after}`, headers: { [SESSION_HEADER]: w.token } }, res => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', c => { text += c; const cut = text.lastIndexOf('\n') + 1; for (const l of text.slice(0, cut).split('\n').filter(Boolean)) { const line = JSON.parse(l); s.lines.push(line); if (line.seq > s.last) { s.last = line.seq; s.taken.push(line); } } text = text.slice(cut); });
      });
      s.req.on('error', () => {});
      s.req.end();
    }
    // (The headers come with the first line, so there is nothing to wait for but the request itself.)
    await rest(80);
    w.streams.push(s);
    return s;
  };
  w.ack = seq => w.call({ method: 'POST', path: '/v1/ack', body: { seq, epoch: w.store.epoch } });
  w.jeff = (text, more = {}) => w.store.append({ from: 'jeff', text, device: 'a tablet', state: 'queued', meta: { tappedAt: now() }, ...more });
  w.write = rowsNow => appendFile(file, jsonl(rowsNow));
  w.done = async () => { for (const s of w.streams) s.req.destroy(); await new Promise(r => { w.srv.close(r); w.srv.closeAllConnections?.(); }); await rm(dir, { recursive: true, force: true }); };
  return w;
}

test('over the socket: not streamed while the file shows a turn open, and streamed as an ordinary line within two seconds of its end', async () => {
  const w = await world();
  try {
    await w.hello();
    const s = await w.listen(0);
    const m = await w.jeff('the garden gate is fine');
    await until(() => w.router.held().length === 1, 'the page to be told');
    assert.deepEqual(w.router.held(), [m.id]);
    await rest(300);
    assert.deepEqual(s.lines, []);
    assert.equal(w.store.get(m.id).state, 'queued');
    await w.write([answer(Date.now()), turnOver(Date.now())]);
    const took = await until(() => s.lines.length === 1, 'the line');
    assert.ok(took < 2000, `${took} ms`);
    assert.deepEqual(s.lines[0], { type: 'message', seq: m.seq, id: m.id, at: m.at, deviceTappedAt: m.meta.tappedAt, serverArrivedAt: m.at, serverNotes: [], text: 'the garden gate is fine', replyTo: null, device: 'a tablet', attachments: [] }, 'his words, device and times, and no late mark');
    assert.deepEqual(w.router.held(), []);
    assert.equal((await w.ack(m.seq)).json.deliveredSeq, m.seq);
    assert.equal(w.store.get(m.id).state, 'delivered');
    assert.deepEqual(w.sent, [['the garden gate is fine', 'turnEnd']]);
  } finally { await w.done(); }
});

test('over the socket: with the turn left open it goes at four minutes, and still not marked late', async () => {
  const w = await world();
  try {
    await w.hello();
    const s = await w.listen(0);
    const m = await w.jeff('the garden gate');
    await rest(150);
    w.ahead = HOLD_MAX_MS - 5000;
    await rest(300);
    assert.deepEqual(s.lines, []);
    w.ahead = HOLD_MAX_MS;
    await until(() => s.lines.length === 1, 'the line');
    assert.equal(s.lines[0].at, m.at);
    assert.equal(s.lines[0].composedAt, undefined);
    assert.match(s.lines[0].text, /^\[Sent [^\]]{5,40}, 24\d s before it reached you\.\]\n\nthe garden gate$/);
  } finally { await w.done(); }
});

test('over the socket: after "publish it", in the turn that a report began, a take-back is with him at once; the C&P before it waited', async () => {
  const w = await world({ rows: [answer(Date.now() - 5000), turnOver(Date.now() - 5000)] });
  try {
    await w.hello();
    const s = await w.listen(0);
    await w.jeff('publish it');
    await until(() => s.taken.length === 1, 'the go');
    await w.write([channelTurn(Date.now(), 'm_go'), answer(Date.now()), turnOver(Date.now()), prompt(Date.now())]);
    await rest(400);
    await w.jeff('C&P');
    await until(() => w.router.held().length === 1, 'an OK still waits');
    assert.equal(s.taken.length, 1);
    const from = Date.now();
    await w.jeff('no, not the pond page');
    await until(() => s.taken.length === 3, 'the take-back');
    assert.ok(Date.now() - from < 1000);
    assert.match(s.taken[1].text, /^\[1 more message of Jeff's follows this one\..*\]\n\nC&P$/);
    assert.equal(s.taken[2].text, 'no, not the pond page');
  } finally { await w.done(); }
});

test('over the socket, as on 12-31: the lead asks, a C&P with more beside it begins a turn, and the step asked for right behind it begins the next one', async () => {
  const w = await world({ rows: [answer(Date.now() - 5000), turnOver(Date.now() - 5000)] });
  try {
    await w.hello();
    const s = await w.listen(0);
    await w.store.append({ from: 'jarvis', text: 'The page of the fern pump has new parts. OK to restart it?' });
    await w.jeff(HIS_WORDS);
    await until(() => s.taken.length === 1, 'the C&P');
    await w.write([channelTurn(Date.now(), 'm_go'), uses(Date.now())]);
    await rest(300);
    await w.jeff('And restart the fern pump page');
    await until(() => w.router.held().length === 1, 'the step to wait');
    await rest(300);
    assert.equal(s.taken.length, 1);
    await w.write([result(Date.now()), answer(Date.now()), turnOver(Date.now())]);
    await until(() => s.taken.length === 2, 'the step');
    assert.equal(s.taken[1].text, 'And restart the fern pump page', 'as he wrote it, with no line in front');
    assert.deepEqual(w.sent.at(-1), ['And restart the fern pump page', 'turnEnd']);
    // The answer to the lead's question, in a turn that another message of his began.
    await w.write([channelTurn(Date.now(), 'm_step'), answer(Date.now()), turnOver(Date.now())]);
    await rest(400);
    await w.jeff('How are the ferns?');
    await until(() => s.taken.length === 3, 'the question');
    await w.write([channelTurn(Date.now(), 'm_ask'), uses(Date.now())]);
    await rest(300);
    await w.store.append({ from: 'jarvis', text: 'Fine. OK to send the list?' });
    await rest(20);
    await w.jeff('send it');
    await until(() => w.router.held().length === 1, 'the answer to wait');
    await w.jeff('no, not the list');
    await until(() => s.taken.length === 5, 'the take-back');
    assert.match(s.taken[3].text, /^\[1 more message of Jeff's follows this one\..*\]\n\nsend it$/);
    assert.equal(s.taken[4].text, 'no, not the list');
  } finally { await w.done(); }
});

test('over the socket: no ack passes a message that waits, and a card\'s answer behind it comes after it, so the channel drops neither', async () => {
  const w = await world();
  try {
    await w.hello();
    const s = await w.listen(0);
    const m = await w.jeff('the garden gate');
    const reply = await w.store.append({ from: 'jarvis', text: 'the ferns are done' });
    await rest(200);
    assert.equal((await w.ack(reply.seq)).json.deliveredSeq, 0, 'the lead\'s own words behind it move no cursor past it');
    assert.equal(w.store.get(m.id).state, 'queued');
    await w.store.append({ from: 'jeff', kind: 'verdict', text: 'allow', device: 'a tablet', meta: { requestId: 'abcde', behavior: 'allow', answeredAt: Date.now() } });
    await until(() => s.taken.length === 2, 'both');
    assert.deepEqual(s.taken.map(l => l.type), ['message', 'verdict']);
    assert.deepEqual(w.sent, [['the garden gate', 'passed']]);
  } finally { await w.done(); }
});

// A card of the step's, answered on a device.
const opens = (w, requestId) => w.store.openPermission({ requestId, tool: 'Bash', description: 'water the ferns', inputPreview: '{}', relayedAt: Date.now() });
const card = async (w, requestId, behavior, open = false) => {
  if (!open) await opens(w, requestId);
  assert.equal((await w.store.answerPermission(requestId, behavior, 'a tablet')).ok, true);
  return w.store.list({ after: w.store.seq - 1 })[0];
};

test('over the socket, as on 12-30: a C&P right behind the message that began the step, then a card allowed in it. The Allow is there at once, the C&P begins the next turn', async () => {
  const w = await world({ rows: [channelTurn(Date.now(), 'm_first'), uses(Date.now())] });
  try {
    await w.hello();
    const s = await w.listen(0);
    const m = await w.jeff('C&P');
    await until(() => w.router.held().length === 1, 'it waits');
    const allow = await card(w, 'abcde', 'allow');
    await until(() => s.taken.length === 1, 'the answer to the card');
    assert.deepEqual([s.taken[0].type, s.taken[0].behavior, s.taken[0].requestId], ['verdict', 'allow', 'abcde']);
    await w.ack(s.taken[0].seq);
    assert.equal(w.store.get(m.id).state, 'queued', 'the ack of the answer does not stand for the message');
    assert.equal(w.store.requestStates().find(r => r.requestId === 'abcde').missed, true, 'the answer is known to be acked (this channel said no relay mode)');
    await w.write([result(Date.now())]);
    await rest(400);
    assert.equal(s.lines.length, 1);
    assert.deepEqual(w.router.held(), [m.id]);
    await w.write([answer(Date.now()), turnOver(Date.now())]);
    await until(() => s.taken.length === 2, 'the C&P');
    assert.deepEqual([s.taken[1].id, s.taken[1].text], [m.id, `${allowedNote(1)}\n\nC&P`]);
    assert.ok(s.taken[1].seq > s.taken[0].seq, 'or the channel would drop it');
    assert.deepEqual(w.sent, [['C&P', 'turnEnd']]);
    await w.ack(s.taken[1].seq);
    assert.equal(w.store.get(m.id).state, 'delivered');
    assert.equal(w.store.deliveredSeq, w.store.seq);
    // The thread and the page know nothing of it: the numbers there are as they were, with no gap.
    assert.ok(m.seq < allow.seq);
    assert.deepEqual(w.store.list({ limit: 100 }).map(x => x.seq), [1, 2, 3]);
    const next = await w.jeff('and the pond');
    await until(() => s.taken.length === 3, 'the next one');
    assert.equal(s.taken[2].seq, next.seq);
  } finally { await w.done(); }
});

test('L3, over the socket: what the lead writes between the Allow and the OK is named in front of the OK, and so is the Allow', async () => {
  const w = await world({ rows: [channelTurn(Date.now(), 'm_first'), uses(Date.now())] });
  try {
    await w.hello();
    const s = await w.listen(0);
    const m = await w.jeff('C&P');
    await until(() => w.router.held().length === 1, 'it waits');
    await card(w, 'abcde', 'allow');
    const reply = await w.store.append({ from: 'jarvis', text: 'the ferns are in. Shall I land the gate?' });
    await w.write([answer(Date.now()), turnOver(Date.now())]);
    await until(() => s.taken.length === 2, 'the C&P');
    const [sent, allowed, words] = s.taken[1].text.split('\n\n');
    assert.ok(sent.startsWith('[Sent ') && sent.includes(`before 1 of your messages to Jeff (${reply.id}) was written`), sent);
    assert.deepEqual([allowed, words], [allowedNote(1), 'C&P']);
    assert.equal((await w.call({ path: '/v1/history' })).json.messages.find(x => x.id === m.id).text, 'C&P', 'the history has his words alone');
  } finally { await w.done(); }
});

test('over the socket: a Deny takes the C&P that waits along, in front of it, as before', async () => {
  const w = await world({ rows: [channelTurn(Date.now(), 'm_first'), uses(Date.now())] });
  try {
    await w.hello();
    const s = await w.listen(0);
    await w.jeff('C&P');
    await until(() => w.router.held().length === 1, 'it waits');
    await card(w, 'abcde', 'deny');
    await until(() => s.taken.length === 2, 'both');
    assert.deepEqual(s.taken.map(l => l.type), ['message', 'verdict']);
    assert.deepEqual(w.sent, [['C&P', 'passed']]);
  } finally { await w.done(); }
});

test('an OK that an Allow went past is not lost: not by a stream that opens again, nor by a server that starts again, nor by a new channel\'s catch-up', async () => {
  for (const how of ['stream', 'server', 'channel']) for (const acked of [true, false]) {
    const w = await world({ rows: [channelTurn(Date.now(), 'm_first'), uses(Date.now())] });
    const name = `${how}, ${acked ? 'acked' : 'not acked'}`;
    try {
      await w.hello();
      const s = await w.listen(0);
      // The card is open already as he sends it, so nothing of the lead's comes behind it.
      await opens(w, 'abcde');
      const m = await w.jeff('C&P');
      await until(() => w.router.held().length === 1, 'it waits');
      await card(w, 'abcde', 'allow', true);
      await until(() => s.taken.length === 1, 'the answer');
      if (acked) await w.ack(s.taken[0].seq);
      let last = s.last;
      if (how !== 'stream') {
        const store = createChatStore({ dir: join(w.dir, 'chat') });
        await store.load();
        assert.deepEqual(store.list({ limit: 100 }).map(x => [x.seq, x.kind]), [[1, 'permission'], [2, 'chat'], [3, 'verdict']], name);
        w.store = store;
        w.token = null;
        w.make();
        const hello = await w.hello(how === 'channel' ? 200 : 100);
        if (how === 'channel') last = hello.cursor;
        assert.equal(hello.cursor, acked ? s.last : 0, name);
        // The channel leaves out of the catch-up what lies behind its cursor, by this number.
        const { json } = await w.call({ path: '/v1/unanswered' });
        assert.deepEqual(json.messages.filter(x => x.seq <= hello.cursor), [], name);
      }
      const again = await w.listen(Math.max(last, w.store.deliveredSeq));
      await until(() => again.taken.some(l => l.id === m.id), `${name}: the C&P`);
      assert.equal(again.taken.filter(l => l.id === m.id).length, 1, name);
      // A new channel that had no ack of either gets both, the answer first.
      assert.deepEqual(again.taken.map(l => l.type), how === 'channel' && !acked ? ['verdict', 'message'] : ['message'], name);
      await w.ack(again.last);
      assert.equal(w.store.get(m.id).state, 'delivered', name);
    } finally { await w.done(); }
  }
});

test('an OK that goes while an Allow is being written keeps its number, and the Allow comes after it, also for a server that starts then', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'busy-race-'));
  const store = createChatStore({ dir });
  try {
    await store.load();
    const m = await store.append({ from: 'jeff', text: 'C&P', state: 'queued' });
    let asked = 0;
    store.setStaysBehind(() => (asked++ === 0 ? [m] : []));
    const allow = await store.append({ from: 'jeff', kind: 'verdict', text: 'allow', device: 'a tablet', meta: { requestId: 'abcde', behavior: 'allow', answeredAt: Date.now() } });
    const again = createChatStore({ dir });
    await again.load();
    for (const s of [store, again]) assert.deepEqual(s.afterLine(0, 10).map(x => [x.id, lineOf(x)]), [[m.id, 1], [allow.id, 2]]);
    // One that can't be asked keeps nothing.
    store.setStaysBehind(() => { throw new Error('no'); });
    assert.equal(lineOf(await store.append({ from: 'jeff', kind: 'verdict', text: 'allow', device: 'a tablet', meta: { requestId: 'fghij', behavior: 'allow', answeredAt: Date.now() } })), 3);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('a stream that opens again, and a server that starts again, send what waited at once: nothing is lost', async () => {
  const w = await world();
  try {
    await w.hello();
    const first = await w.listen(0);
    const m = await w.jeff('the garden gate');
    await until(() => w.router.held().length === 1, 'it waits');
    const again = await w.listen(0);
    await until(() => again.taken.length === 1, 'the replay');
    assert.equal(again.taken[0].id, m.id);
    assert.deepEqual(w.router.held(), []);
    assert.deepEqual(first.taken, []);
    assert.deepEqual(w.sent, [['the garden gate', 'catchUp']]);
    await w.ack(m.seq);
    // The server goes with one waiting; the channel's process lives on and says hello to the next.
    const n = await w.jeff('yes');
    await until(() => w.router.held().length === 1, 'it waits');
    w.hold = null;
    w.token = null;
    w.make();
    const hello = await w.hello();
    assert.equal(hello.cursor, m.seq);
    const after = await w.listen(Math.max(hello.cursor, again.last));
    await until(() => after.taken.length === 1, 'the one that waited');
    assert.equal(after.taken[0].id, n.id);
  } finally { await w.done(); }
});

test('sent while the channel is away it waits in the store as before, and goes as it is back', async () => {
  const w = await world();
  try {
    const m = await w.jeff('the garden gate');
    assert.deepEqual(w.router.held(), []);
    await w.hello();
    const s = await w.listen(0);
    await until(() => s.taken.length === 1, 'the line');
    assert.equal(s.taken[0].id, m.id);
  } finally { await w.done(); }
});

test('a channel that does not say when it started gets each message at once', async () => {
  const w = await world();
  try {
    await w.hello(100, { startedAt: undefined });
    const s = await w.listen(0);
    await w.jeff('the garden gate');
    await until(() => s.taken.length === 1, 'the line', 500);
    assert.deepEqual(w.sent, [['the garden gate', 'atOnce']]);
  } finally { await w.done(); }
});

test('what the lead wrote while one waited is no answer to it: the catch-up after a restart still has it, and a new server knows', async () => {
  const w = await world();
  try {
    await w.hello();
    const s = await w.listen(0);
    const m = await w.jeff('the garden gate');
    const reply = await w.store.append({ from: 'jarvis', text: 'the ferns are done' });
    await w.write([answer(Date.now()), turnOver(Date.now())]);
    await until(() => s.taken.length === 1, 'the line');
    await w.ack(m.seq);
    const { json } = await w.call({ path: '/v1/unanswered' });
    assert.deepEqual(json.messages.map(x => x.id), [m.id]);
    assert.equal('readAfter' in json.messages[0], false, 'the page\'s field stays the page\'s');
    // H1: on the stream and in the catch-up, what he wrote meanwhile is named; the history has his words.
    for (const text of [s.taken[0].text, json.messages[0].text]) {
      assert.ok(text.includes(`before 1 of your messages to Jeff (${reply.id}) was written`), text);
      assert.ok(text.endsWith('the garden gate'));
    }
    assert.equal((await w.call({ path: '/v1/history' })).json.messages[0].text, 'the garden gate');
    assert.equal(w.store.get(m.id).readAfter, reply.seq);
    const next = createChatStore({ dir: join(w.dir, 'chat') });
    await next.load();
    assert.deepEqual(next.unanswered().map(x => x.id), [m.id]);
    await w.store.append({ from: 'jarvis', text: 'the gate too' });
    assert.deepEqual(w.store.unanswered(), [], 'an answer after it is one');
    // One that never waited has no such field, on file or off.
    const plain = await w.jeff('thanks');
    await until(() => s.taken.length === 2, 'the next one');
    assert.equal(w.store.get(plain.id).readAfter, undefined);
  } finally { await w.done(); }
});

test('a request whose card he denied, and then Jarvis starts again before he answers: the catch-up says that he said no', async () => {
  const w = await world();
  try {
    await w.hello();
    const s = await w.listen(0);
    const before = await w.jeff('Water the ferns');
    await card(w, 'abcde', 'deny');
    const after = await w.jeff('And the pond?');
    await until(() => s.taken.length === 3, 'all three');
    assert.ok(s.taken.every(l => !(l.text ?? '').includes('denied')), 'the session that hears the no itself is told nothing of it');
    await w.ack(after.seq);
    w.token = null;
    w.make();
    await w.hello(200);
    const { json } = await w.call({ path: '/v1/unanswered' });
    assert.deepEqual(json.messages.map(x => [x.id, x.text]), [[before.id, `${deniedNote(1)}\n\nWater the ferns`], [after.id, 'And the pond?']]);
    assert.equal((await w.call({ path: '/v1/history' })).json.messages.find(x => x.id === before.id).text, 'Water the ferns');
  } finally { await w.done(); }
});

test('H2, over the socket: an OK and its take-back, from two devices, reach him in one go, the OK first, saying what follows; the history shows it at once', async () => {
  // In a turn of his own: the take-back lets both go. In a report's: its end does.
  for (const [who, end] of [[t => channelTurn(t, 'm_ask'), null], [prompt, w => w.write([answer(Date.now()), turnOver(Date.now())])]]) {
    const w = await world({ rows: [who(Date.now())] });
    try {
      await w.hello();
      const s = await w.listen(0);
      const ok = await w.jeff('C&P');
      await until(() => w.router.held().length === 1, 'the OK to wait');
      const back = await w.jeff('no, leave the ferns', { device: 'a phone' });
      if (end) { await rest(250); assert.deepEqual(s.lines, []); await end(w); }
      await until(() => s.taken.length === 2, 'both');
      assert.deepEqual(s.taken.map(l => l.id), [ok.id, back.id]);
      assert.match(s.taken[0].text, /^\[1 more message of Jeff's follows this one\..*\]\n\nC&P$/);
      assert.equal(s.taken[1].text, 'no, leave the ferns');
      assert.ok((await w.call({ path: '/v1/history' })).json.messages.some(m => m.id === back.id));
    } finally { await w.done(); }
  }
});

test('H1, H2 and L2, over the socket: a replay says the same, and marks what was read by then, before any ack', async () => {
  const w = await world();
  try {
    const ok = await w.jeff('C&P');
    const reply = await w.store.append({ from: 'jarvis', text: 'the ferns are done' });
    const back = await w.jeff('no, leave the ferns');
    const states = [];
    w.store.subscribe(e => { if (e.type === 'state') states.push([e.message.id, e.message.state, e.message.readAfter]); });
    await w.hello();
    const s = await w.listen(0);
    await until(() => s.taken.length === 2, 'both');
    assert.match(s.taken[0].text, new RegExp(`^\\[Sent [^\\]]* \\(${reply.id}\\) was written[^\\]]*\\]\\n\\n\\[1 more message of Jeff's follows[^\\]]*\\]\\n\\nC&P$`));
    assert.equal(s.taken[1].text, 'no, leave the ferns');
    assert.deepEqual(states, [[ok.id, 'queued', back.seq]], 'the page hears it now, and only of the one he wrote behind');
    await w.ack(back.seq);
    assert.deepEqual(w.store.unanswered().map(m => m.id), [ok.id, back.id]);
  } finally { await w.done(); }
});

test('the chat\'s status names what waits, and says nothing of it otherwise', async () => {
  // (`held` is added by the routes, beside the state itself.)
  const src = await readFile(new URL('../lib/chat-routes.mjs', import.meta.url), 'utf8');
  assert.match(src, /const heldNow = \(\) => \{ const ids = socket\.held\?\.\(\) \?\? \[\]; return ids\.length > 0 \? \{ held: ids \} : \{\}; \};/);
  assert.match(src, /socket\.onHeld\?\.\(\(\) => \{ const s = state\(\); for \(const entry of streams\) sendStatus\(entry, s\); \}\);/);
  const store = { openPermissions: () => [], lastJarvisAt: () => null, lastJeffAt: () => null };
  assert.equal('held' in chatState({ socket: { channelConnected: true }, store, now: T0 }), false);
});

test('server.mjs reads the lead\'s own files, hears his hooks\' end, and has the kill file', async () => {
  const src = (await readFile(new URL('../server.mjs', import.meta.url), 'utf8')).split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  assert.ok(src.includes('reader: createTurnReader({ leads: () => leadFilesNow, endedAt: id => leadTurn.endedAt(id), watch: handedCount }),'));
  assert.ok(src.includes('off: killSwitch(join(stateDir, BUSY_HOLD_KILL_FILE), { name: BUSY_HOLD_KILL_FILE }),'));
  assert.match(src, /createSocketRouter\(\{ store: chatStore,[^\n]* busy: busyHold,/);
  assert.ok(src.includes('limit: () => (chat?.oldPageOpen() === false ? HOLD_MAX_MS : OLD_PAGE_MAX_MS),'), 'M1');
  assert.ok(src.includes('lately: t => chatStore.ownerDidSince(t), leadSaid: t => chatStore.leadSaidSince(t),'), 'M1');
  assert.match(src, /\n {2}void busyHold\.check\(\);\n {2}setInterval\(\(\) => void busyHold\.check\(\), 60e3\)\.unref\(\);/, 'L4');
});


test('two devices, through the real routes: both pages hear that it waits and that it went, whoever sent it', async t => {
  const LOGIN = 'owner@example.test';
  const dir = await mkdtemp(join(tmpdir(), 'busy-two-'));
  const store = createChatStore({ dir: join(dir, 'chat') });
  await store.load();
  const devices = createDeviceStore({ path: join(dir, 'devices.json') });
  await devices.load();
  const cookies = [];
  for (const name of ['ipad', 'iphone']) {
    const paired = await devices.start(name);
    await devices.approve(paired.code);
    cookies.push(`${COOKIE_NAME}=${(await devices.status(`${PAIR_COOKIE_NAME}=${paired.pairToken}`)).token}`);
  }
  let ids = [], changed = () => {};
  const socket = { status: () => ({ channelConnected: true, lastHeartbeatAt: Date.now(), helloAt: 1 }), held: () => ids, onHeld: fn => { changed = fn; } };
  const chat = createChatRoutes({ store, devices, socket, config: { chat: { login: LOGIN } }, log: () => {} });
  const server = createServer((req, res) => chat.handler(req, res));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const stop = new AbortController();
  t.after(async () => { stop.abort(); server.closeAllConnections(); await new Promise(r => server.close(r)); await rm(dir, { recursive: true, force: true }); });
  const pages = [];
  assert.equal(chat.oldPageOpen(), false, 'M1: no page is no older one');
  const asks = ['?holds=1', ''];
  for (const cookie of cookies) {
    const page = { text: '' }, ask = asks[pages.length], signal = ask === '' ? AbortSignal.any([stop.signal, (page.gone = new AbortController()).signal]) : stop.signal;
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/chat/stream${ask}`, { headers: { cookie, 'Tailscale-User-Login': LOGIN }, signal });
    assert.equal(chat.oldPageOpen(), ask === '', 'M1: one that does not say that it knows of the wait');
    (async () => { for await (const b of res.body) page.text += Buffer.from(b).toString(); })().catch(() => {});
    page.last = () => [...page.text.matchAll(/event: status\ndata: (.*)\n/g)].map(m => JSON.parse(m[1])).at(-1);
    pages.push(page);
  }
  await until(() => pages.every(p => p.last()), 'both pages');
  for (const p of pages) assert.equal('held' in p.last(), false);
  const m = await store.append({ from: 'jeff', text: 'the garden gate', device: 'a tablet', state: 'queued' });
  ids = [m.id];
  changed();
  await until(() => pages.every(p => p.last().held?.[0] === m.id), 'both to hear that it waits');
  await store.append({ from: 'jarvis', text: 'the ferns are done' });
  store.noteHanded(m.id);
  await store.ack(2);
  ids = [];
  changed();
  await until(() => pages.every(p => !('held' in p.last())), 'both to hear that it went');
  // L2: as it is handed over, and again with the ack.
  for (const p of pages) for (const state of ['queued', 'delivered']) assert.match(p.text, new RegExp(`event: state\\ndata: \\{"id":"${m.id}","state":"${state}","readAfter":2\\}`));
  pages[1].gone.abort();
  await until(() => chat.oldPageOpen() === false, 'the older page to be gone');
});
