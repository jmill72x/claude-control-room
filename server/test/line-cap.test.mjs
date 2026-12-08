// lib/line-cap.mjs: at most `max` lines a window, the rest counted into one line at its end.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLineCap, LINE_CAP_WINDOW_MS } from '../lib/line-cap.mjs';

const harness = (opts = {}) => {
  const h = { logged: [], timers: [], t: 1_000_000 };
  h.cap = createLineCap({
    log: l => h.logged.push(l),
    clock: () => h.t,
    setTimer: (fn, ms) => { h.timers.push({ fn, at: h.t + ms }); },
    summary: (counts, windowMs) => `held ${JSON.stringify(counts)} in ${windowMs}`,
    max: 3,
    ...opts
  });
  // Runs the timers that are due, as the event loop would.
  h.tick = ms => { h.t += ms; for (const x of h.timers.splice(0)) { if (x.at <= h.t) x.fn(); else h.timers.push(x); } };
  return h;
};

test('the first `max` lines of a window are written; the rest are counted by outcome and said in one line at the window\'s end', () => {
  const h = harness();
  assert.equal(h.cap('a', 'kept'), true);
  assert.equal(h.cap('b', 'kept'), true);
  assert.equal(h.cap('c', 'other'), true);
  assert.equal(h.cap('d', 'kept'), false);
  assert.equal(h.cap('e', 'off'), false);
  assert.equal(h.cap('f', 'kept'), false);
  assert.deepEqual(h.logged, ['a', 'b', 'c']);
  assert.deepEqual(h.cap.held(), { kept: 2, off: 1 });
  assert.equal(h.timers.length, 1, 'one timer per window');
  h.tick(LINE_CAP_WINDOW_MS - 1);
  assert.deepEqual(h.logged, ['a', 'b', 'c'], 'not before the window ends');
  h.tick(1);
  assert.deepEqual(h.logged, ['a', 'b', 'c', `held {"kept":2,"off":1} in ${LINE_CAP_WINDOW_MS}`]);
  // A new window: written again from the first line.
  assert.equal(h.cap('g', 'kept'), true);
  assert.equal(h.logged.at(-1), 'g');
});

test('a window that held nothing ends with no line; a line after a window\'s end opens a new one even before its timer ran', () => {
  const h = harness();
  h.cap('a', 'kept');
  h.tick(LINE_CAP_WINDOW_MS);
  assert.deepEqual(h.logged, ['a'], 'nothing held: no summary line');
  // Timer late (a busy loop): the next line still finds the window over, closes it first.
  const late = harness();
  for (const l of ['a', 'b', 'c', 'd']) late.cap(l, 'kept');
  late.t += LINE_CAP_WINDOW_MS;
  assert.equal(late.cap('e', 'kept'), true);
  assert.deepEqual(late.logged, ['a', 'b', 'c', `held {"kept":1} in ${LINE_CAP_WINDOW_MS}`, 'e']);
  // The old window's timer, run late, finds a newer window and says nothing more.
  late.tick(0);
  assert.equal(late.logged.length, 5);
  late.cap.closeNow();
  assert.equal(late.logged.length, 5, 'the new window holds nothing yet');
});
