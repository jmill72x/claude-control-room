// "Tell the device in my hand first", the page's half (src/lib/orbit/front.js, src/orbit/inHand.js;
// NEXT §193): when a page says that it is in use, when it is silent, and what Switches says.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHand, handLine, readFront, FRONT_ABOUT, EVERY_MS, TOUCH_MS, REST_MS } from '../src/lib/orbit/front.js';
import * as server from '../../server/lib/front.mjs';

const src = p => readFile(new URL(`../src/${p}`, import.meta.url), 'utf8');
const ON = { on: true, first: true, waits: ['iPhone'] };
const flush = () => new Promise(r => setImmediate(r));

function rig({ answer = () => ON } = {}) {
  const s = { t: 1e12, shown: true, quiet: false, sent: [], timers: [], answer, news: 0 };
  s.hand = createHand({
    send: async (body, how) => { s.sent.push({ ...body, ...(how.last ? { last: true } : {}) }); return s.answer(); },
    shown: () => s.shown, quiet: () => s.quiet, now: () => s.t,
    setTimer: (fn, ms) => { const t = { fn, at: s.t + ms }; s.timers.push(t); return t; },
    clearTimer: t => { s.timers = s.timers.filter(x => x !== t); }
  });
  s.hand.subscribe(() => { s.news++; });
  s.advance = async ms => {
    const end = s.t + ms;
    for (;;) {
      await flush();
      const next = s.timers.filter(t => t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      s.timers = s.timers.filter(t => t !== next);
      s.t = Math.max(s.t, next.at);
      next.fn();
    }
    s.t = end;
    await flush();
  };
  return s;
}

test('no touch, no mark: a page left open says nothing', async () => {
  const s = rig();
  s.hand.seen();
  await s.advance(3600e3);
  assert.deepEqual([s.sent, s.timers], [[], []]);
});

test('the first touch says so at once, then one mark in 20 s while the last touch is under two minutes old', async () => {
  const s = rig();
  s.hand.touched();
  await flush();
  assert.deepEqual(s.sent, [{ sent: 1e12, ago: 0 }]);
  assert.deepEqual(s.hand.get(), { on: true, first: true, night: false, waits: ['iPhone'] });
  for (let i = 0; i < 19; i++) { await s.advance(1000); s.hand.touched(); }
  assert.equal(s.sent.length, 1, 'however often he taps');
  await s.advance(1000);
  assert.deepEqual(s.sent[1], { sent: 1e12 + EVERY_MS, ago: 1000 });
  await s.advance(3600e3);
  assert.equal(s.sent.length, 1 + Math.floor((TOUCH_MS + 19e3) / EVERY_MS), 'then it stops by itself');
  assert.ok(s.sent.every(m => m.ago < TOUCH_MS));
  assert.deepEqual([s.hand.get(), s.timers], [null, []], 'and claims nothing any more');
  s.hand.touched();
  await flush();
  assert.equal(s.sent.at(-1).ago, 0, 'the next touch begins again');
});

test('the marks fit the server\'s own times', () => {
  assert.deepEqual([EVERY_MS, TOUCH_MS], [server.MARK_EVERY_MS, server.TOUCH_MS]);
  assert.ok(2 * EVERY_MS < server.FRESH_MS, 'one mark lost is not a device put down');
});

test('put away: said at once, once, and only by a page that had said it was in use; back again it says so while the touch is fresh', async () => {
  const s = rig();
  s.hand.away();
  assert.deepEqual(s.sent, []);
  s.hand.touched();
  await s.advance(5000);
  s.shown = false;
  s.hand.away();
  s.hand.away(); // hidden, then closed
  assert.deepEqual(s.sent.slice(1), [{ sent: 1e12 + 5000, down: true, last: true }]);
  assert.equal(s.hand.get(), null);
  await s.advance(30e3);
  assert.equal(s.sent.length, 2, 'nothing while it is away');
  s.shown = true;
  s.hand.seen();
  await flush();
  assert.deepEqual(s.sent[2], { sent: 1e12 + 35e3, ago: 35e3 });
  s.shown = false;
  s.hand.away();
  await s.advance(TOUCH_MS);
  s.shown = true;
  s.hand.seen();
  await flush();
  assert.equal(s.sent.length, 4, 'a page opened again much later says nothing until it is touched');
});

test('off the screen nothing counts, and back after a moment it says so at once, not at the next twenty seconds', async () => {
  const s = rig();
  s.shown = false;
  s.hand.touched();
  await s.advance(EVERY_MS);
  assert.deepEqual(s.sent, []);
  s.shown = true;
  s.hand.touched();
  await s.advance(3000);
  s.shown = false;
  s.hand.away();
  await s.advance(2000);
  s.shown = true;
  s.hand.seen();
  await flush();
  assert.deepEqual(s.sent.map(m => m.down === true), [false, true, false]);
});

test('an answer that comes after it was put away claims nothing', async () => {
  let give = null;
  const s = rig({ answer: () => new Promise(r => { give = r; }) });
  s.hand.touched();
  await flush();
  const first = give;
  s.shown = false;
  s.hand.away();
  first(ON);
  await flush();
  assert.equal(s.hand.get(), null);
});

test('off, or refused: it asks for nothing for ten minutes, and a switch changed here ends that', async () => {
  const no = status => () => { throw Object.assign(new Error('x'), { status }); };
  for (const answer of [() => ({ on: false }), no(401), no(403), no(404), () => null, () => ({ on: 'yes' })]) {
    const s = rig({ answer });
    for (let i = 0; i < REST_MS / 10e3 - 1; i++) { s.hand.touched(); await s.advance(10e3); }
    assert.equal(s.sent.length, 1);
    s.shown = false;
    s.hand.away();
    assert.equal(s.sent.length, 1, 'and it never said it was in use');
    s.shown = true;
    s.hand.touched();
    await s.advance(EVERY_MS);
    assert.equal(s.sent.length, 2, 'after ten minutes it asks again');
    s.answer = () => ON;
    s.hand.again();
    await flush();
    assert.equal(s.sent.length, 3);
    assert.equal(s.hand.get().first, true);
  }
});

test('a mark that got no answer is tried again at the usual time', async () => {
  for (const err of [new TypeError('Load failed'), Object.assign(new Error('x'), { status: 502 })]) {
    const s = rig({ answer: () => { throw err; } });
    s.hand.touched();
    await s.advance(EVERY_MS);
    assert.equal(s.sent.length, 2);
    assert.equal(s.hand.get(), null);
  }
});

test('silent while a check runs, down word and all, and heard again after it', async () => {
  const s = rig();
  s.hand.touched();
  await flush();
  s.quiet = true;
  s.hand.touched();
  await s.advance(60e3);
  s.shown = false;
  s.hand.away();
  s.shown = true;
  s.hand.seen();
  s.hand.touched();
  await s.advance(EVERY_MS);
  assert.equal(s.sent.length, 1);
  s.quiet = false;
  await s.advance(EVERY_MS);
  assert.equal(s.sent.length, 2);
});

test('a clock set back neither silences the page nor keeps it in use', async () => {
  const s = rig();
  s.hand.touched();
  await flush();
  s.t -= 3600e3;
  await s.advance(0);
  s.hand.seen();
  assert.equal(s.hand.get(), null, 'the old touch counts for nothing');
  s.hand.touched();
  await flush();
  assert.equal(s.sent.length, 2);
  assert.equal(s.sent[1].ago, 0);
});

test('what the row says: the device in hand, who waits, the night, and nothing it does not know', () => {
  const say = (more, value = 'on') => handLine(value, { on: true, first: true, night: false, waits: [], ...more }, 'iPad');
  assert.equal(say({ waits: ['iPhone'] }), 'In your hand now: this iPad. Your iPhone waits one minute for a card.');
  assert.equal(say({ waits: ['iPhone', 'Mac'] }), 'In your hand now: this iPad. Your iPhone and Mac wait one minute for a card.');
  assert.equal(say({}), 'In your hand now: this iPad. No other device has to wait for a card.');
  assert.match(say({ night: true }), /At night nothing waits/);
  assert.match(say({ first: false }), /^This iPad doesn't count as in your hand now/);
  assert.deepEqual([say({}, 'off'), handLine('on', null, 'iPad'), handLine('on', { on: false }, 'iPad')], [null, null, null]);
  assert.match(FRONT_ABOUT, /a minute later if it is still open\. Everything else, and everything at night, goes to all of them at once\.$/);
  assert.deepEqual(readFront({ on: true, first: 1, waits: ['iPhone', '', 5] }), { on: true, first: false, night: false, waits: ['iPhone'] });
  for (const bad of [null, [], 'x', {}, { on: 1 }]) assert.equal(readFront(bad), null);
});

test('inHand.js: only his own touch, nothing of what was touched, silent in a check, and the last word outlives the page', async () => {
  const code = await src('orbit/inHand.js');
  assert.match(code, /const touch = e => \{ if \(e\.isTrusted\) hand\.touched\(\); \};/);
  assert.match(code, /for \(const type of \['pointerdown', 'keydown', 'input'\]\) window\.addEventListener\(type, touch, \{ capture: true, passive: true \}\);/);
  assert.match(code, /body: JSON\.stringify\(body\), \.\.\.\(last \? \{ keepalive: true \} : /);
  assert.match(code, /quiet: \(\) => !\['idle', 'done'\]\.includes\(run\.get\(\)\.phase\)/);
  assert.match(code, /if \(shown\(\)\) hand\.seen\(\); else hand\.away\(\);/);
  assert.match(code, /'pagehide', \(\) => hand\.away\(\)/);
  assert.ok(!/localStorage|sessionStorage|e\.target|e\.key\b/.test(code));
  assert.match(await src('orbit/main.jsx'), /^watchHand\(\);$/m);
  const box = await src('orbit/Switches.jsx');
  assert.match(box, /if \(row\.id === FRONT_ROW \|\| row\.id === COMING_ROW\) hand\.again\(\);/);
  assert.match(box, /handLine\(row\.value, said, deviceWord\)/);
});
