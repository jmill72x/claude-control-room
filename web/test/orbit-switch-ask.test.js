// The two asks of Switches: when one may stand open, what a failed reading does to it, and what its button
// says meanwhile (src/lib/orbit/switch-ask.js); and the reading itself, which gives up (orbit/switchesApi.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { asksFaceId, closesAsk, LIST_UNCHECKED, openAsk, stillAt } from '../src/lib/orbit/switch-ask.js';
import { switchesView } from '../src/lib/orbit/switches.js';
import { latestReads } from '../src/lib/orbit/latest.js';
import { STATUS_TIMEOUT_MS, switchesStatus } from '../src/orbit/switchesApi.js';

const CARDS = [{ id: 'backup', state: 'done', at: 1 }];
const row = (id, value, over) => ({ id, value, from: 'config', at: null, by: null, odd: false, can: true, ...over });
const view = ({ stops = [], discord = {}, start = {}, ...over } = {}) => switchesView({
  store: 'none', approver: true, passkey: true, notReady: [],
  rows: [row('night', 'hold'), row('discord', 'both', discord), row('start', 'off', start)], start: { stand: 'with', stops, cards: CARDS }, ...over
});

test('an ask stands open only while its row still offers the choice it is about', () => {
  assert.equal(openAsk(view(), 'start'), 'start');
  assert.equal(openAsk(view(), 'discord'), 'discord');
  // Jarvis dropped off between the tap and the answer: no ask over a row that can't be turned on.
  assert.equal(openAsk(view({ stops: ['away'] }), 'start'), null);
  // Another device did it first: the row now offers the way back, which is not what the ask is about.
  assert.equal(openAsk(view({ discord: { value: 'jarvisos' } }), 'discord'), null);
  assert.equal(openAsk(view({ start: { value: 'on' } }), 'start'), null);
  assert.equal(openAsk(view({ discord: { odd: true } }), 'discord'), null);
  // This device may not change them any more.
  assert.equal(openAsk(view({ approver: false }), 'discord'), null);
  // None opened, nothing read yet, a row that isn't drawn, and a row that has no ask.
  assert.equal(openAsk(view(), null), null);
  assert.equal(openAsk(null, 'start'), null);
  assert.equal(openAsk(view({ rows: [] }), 'start'), null);
  assert.equal(openAsk(view(), 'night'), null);
});

test('a reading that failed closes the open ask, and leaves one alone that is ending by itself', () => {
  assert.equal(closesAsk({ asking: 'discord', busy: null }), 'discord');
  assert.equal(closesAsk({ asking: null, busy: null }), null);
  assert.equal(closesAsk({ asking: 'discord', busy: 'discord:jarvisos' }), null);
  assert.equal(closesAsk({ asking: 'start', busy: 'discord:look' }), null);
  assert.match(LIST_UNCHECKED, /could not be checked.*closed.*Nothing changed/);
});

test('Face ID is named only for the ask\'s own change', () => {
  assert.equal(asksFaceId('start:on', 'start'), true);
  assert.equal(asksFaceId('discord:jarvisos', 'discord'), true);
  for (const busy of [null, 'discord:look', 'start:look', 'discord:jarvisos', 'night:always', 'start:off']) assert.equal(asksFaceId(busy, 'start'), false, String(busy));
  assert.equal(asksFaceId('night:undefined', 'night'), false);
});

test('he is still at a row while a part of it is on the screen', () => {
  const at = (top, bottom) => stillAt({ top, bottom }, 60, 800);
  assert.deepEqual([at(300, 420), at(-100, 90), at(790, 950), at(-50, 900)], [true, true, true, true]);
  assert.deepEqual([at(-300, -20), at(-40, 55), at(800, 950)], [false, false, false], 'above, behind the bar of tabs, below');
  assert.equal(stillAt({ top: 0, bottom: 0 }, 0, 800), false, 'on a page that is hidden');
});

test('a reading that a newer answer or a change has overtaken has not failed for anyone', () => {
  const reads = latestReads();
  const old = reads.take(), fresh = reads.take();
  assert.deepEqual([reads.past(old), reads.past(fresh)], [false, false]);
  assert.equal(reads.claim(fresh), true);
  assert.equal(reads.past(old), true);
  const during = reads.take();
  assert.equal(reads.past(during), false);
  reads.reset();
  assert.equal(reads.past(during), true);
  assert.equal(reads.past(reads.take()), false);
});

test('the reading gives up by itself, and an answer cut off on its way is no empty list', async t => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  assert.ok(STATUS_TIMEOUT_MS >= 8_000 && STATUS_TIMEOUT_MS <= 12_000);
  // One that never answers. (The timer of a signal doesn't keep Node awake by itself.)
  const awake = setTimeout(() => {}, 5_000);
  globalThis.fetch = (_, { signal }) => new Promise((_ok, no) => { signal.addEventListener('abort', () => no(signal.reason)); });
  await assert.rejects(switchesStatus(20), err => err.name === 'TimeoutError' && err.status === undefined);
  clearTimeout(awake);
  globalThis.fetch = async () => new Response('{"rows":[{"id":"ni', { status: 200 });
  await assert.rejects(switchesStatus());
  globalThis.fetch = async () => new Response('{"rows":[]}', { status: 200 });
  assert.deepEqual(await switchesStatus(), { rows: [] });
  // The server's own words for a refusal are kept.
  globalThis.fetch = async () => new Response('{"error":"not paired"}', { status: 401 });
  await assert.rejects(switchesStatus(), err => err.status === 401 && err.message === 'not paired');
});

test('Switches.jsx draws by these', async () => {
  const code = await readFile(new URL('../src/orbit/Switches.jsx', import.meta.url), 'utf8');
  // Only what is drawn has a list, so the button's hold begins as the ask comes up; and one that can't be drawn is forgotten.
  assert.match(code, /const drawn = openAsk\(view, asking\);\n\s*useEffect\(\(\) => \{ if \(asking !== null && drawn === null\) setAsking\(null\); \}, \[asking, drawn\]\);\n\s*const ask = drawn === DISCORD_ROW \? /);
  assert.match(code, /: drawn === START_ROW \? startAsk\(/);
  assert.match(code, /row\.id === START_ROW && drawn === START_ROW \? \(/);
  // Every reading that fails goes past an open ask first, the silent ones too.
  assert.match(code, /const again = \(\) => \{ read\(\)\.catch\(missed\); \};/);
  assert.match(code, /if \(!missed\(\)\) setError\(was => was \?\? /);
  assert.match(code, /const bring = atRow\(row\); [^\n]*\n\s*setAsking\(null\);\n\s*setError\(\{ row, words: LIST_UNCHECKED, bring \}\);/);
  assert.match(code, /if \(settled && bring\) line\.current\?\.scrollIntoView/);
  assert.equal(code.match(/'Waiting for Face ID…'/g).length, 2);
  assert.match(code, /\{asksFaceId\(busy, DISCORD_ROW\) \? 'Waiting for Face ID…' : ask\.go\}/);
  assert.match(code, /faceId=\{asksFaceId\(busy, START_ROW\)\}/);
});
