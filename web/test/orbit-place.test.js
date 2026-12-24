// An approval card's buttons take no tap for a moment after they moved on the screen
// (src/lib/orbit/place.js; NEXT §195). The watcher runs here over a small stand-in for the page
// with a clock of its own: its places are measured, not read out of the source.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeStep, watchPlace, MOVED_PX, HIS_SCROLL_MS } from '../src/lib/orbit/place.js';

const at = (y, s = 0, x = 10, w = 300) => ({ x, y, w, s });

test('a place: any change on the screen is a move, his own scrolling is none, a line that comes meanwhile is', () => {
  const moved = (a, b, his = false) => placeStep(a, b, his).moved;
  assert.equal(moved(null, at(100)), false, 'the first look');
  assert.equal(moved(at(100), at(100)), false);
  assert.equal(moved(at(100), at(160)), true, 'a line above it');
  assert.equal(moved(at(100), at(60)), true);
  assert.equal(moved(at(100), at(100, 0, 40)), true, 'sideways');
  assert.equal(moved(at(100), at(100, 0, 10, 200)), true, 'narrower: Deny is where Allow was');
  assert.equal(moved(at(100, 500), at(60, 540)), true, 'the page scrolled by itself');
  assert.equal(moved(at(100, 500), at(60, 540), true), false, 'he scrolled');
  assert.equal(moved(at(100, 500), at(120, 540), true), true, 'he scrolled, and 60 px came above it');
  assert.equal(moved(at(100, 500), at(100, 560)), false, 'the browser kept it in its place');
});

test('steps too small to be a move add up to one', () => {
  let known = at(100);
  let step = placeStep(known, at(100 + MOVED_PX), false);
  assert.equal(step.moved, false);
  known = step.known;
  step = placeStep(known, at(100 + 2 * MOVED_PX), false);
  assert.equal(step.moved, true);
  assert.deepEqual(step.known, at(100 + 2 * MOVED_PX));
  // A scroll that moved nothing on the screen (a row that sticks) is taken as known, so the next look is not wrong.
  assert.deepEqual(placeStep(at(100, 0), at(100, 40), true).known, at(100, 40));
});

// ---- the watcher over a page ----

function page() {
  const h = { t: 1000, y: 100, s: 0, vv: 0, timers: new Map(), on: [], seen: [], observers: [], visible: 'visible' };
  let id = 0;
  const target = name => ({
    addEventListener: (type, fn) => h.on.push({ name, type, fn }),
    removeEventListener: (type, fn) => { h.on = h.on.filter(o => !(o.name === name && o.type === type && o.fn === fn)); }
  });
  class Observer { constructor(fn) { this.fn = fn; this.of = []; h.observers.push(this); } observe(el, opts) { this.of.push([el, opts]); } disconnect() { h.observers = h.observers.filter(o => o !== this); } }
  const root = { get scrollTop() { return h.s; }, parentElement: null };
  const body = { scrollTop: 0, parentElement: root };
  h.el = { parentElement: body, getBoundingClientRect: () => ({ left: 10, top: h.y, width: 300 }) };
  h.view = {
    ...target('view'), document: { ...target('doc'), body, get visibilityState() { return h.visible; } },
    performance: { now: () => h.t }, MutationObserver: class extends Observer {}, ResizeObserver: class extends Observer {},
    visualViewport: { ...target('vv'), get offsetTop() { return h.vv; } },
    setTimeout: (fn, ms) => { h.timers.set(++id, { fn, at: h.t + ms }); return id; }, clearTimeout: x => h.timers.delete(x)
  };
  h.fire = (name, type, e = {}) => h.on.filter(o => o.name === name && o.type === type).forEach(o => o.fn({ type, ...e }));
  h.changed = i => h.observers[i].fn();
  h.go = ms => { h.t += ms; for (const [k, x] of [...h.timers]) if (x.at <= h.t) { h.timers.delete(k); x.fn(); } };
  h.watch = watchPlace(h.el, { ms: 1000, onHeld: v => h.seen.push(v), view: h.view });
  return h;
}

test('a line comes above the card: held from that moment for a second, and anew at each move', () => {
  const h = page();
  assert.equal(h.watch.free(), true);
  h.y = 160; h.changed(0);
  assert.deepEqual([h.seen, h.watch.free()], [[true], false]);
  h.go(700); h.y = 200; h.changed(1);
  h.go(700);
  assert.equal(h.watch.free(), false, 'a second from the last move');
  h.go(300);
  assert.deepEqual([h.watch.free(), h.seen], [true, [true, false]]);
  h.changed(0); h.changed(1);
  assert.deepEqual(h.seen, [true, false], 'changes that move nothing hold nothing');
});

test('at the tap itself the place is measured once more: a move nothing told of answers nothing', () => {
  const h = page();
  h.y = 130;
  assert.equal(h.watch.free(), false);
  h.go(1000);
  assert.equal(h.watch.free(), true);
});

test('his scroll holds nothing, a flick that runs on included; a scroll with nobody behind it does', () => {
  for (const [type, e] of [['touchmove', {}], ['wheel', {}], ['keydown', { key: 'PageDown' }], ['pointermove', { buttons: 1, pointerType: 'mouse' }]]) {
    const h = page();
    h.fire('view', type, e);
    for (let i = 0; i < 10; i++) { h.go(100); h.y -= 40; h.s += 40; h.fire('view', 'scroll'); }
    assert.deepEqual([h.watch.free(), h.seen], [true, []], type);
    // And then the page by itself.
    h.go(HIS_SCROLL_MS); h.y -= 40; h.s += 40; h.fire('view', 'scroll');
    assert.equal(h.watch.free(), false, type);
  }
  for (const [type, e] of [['keydown', { key: 'a' }], ['pointermove', { buttons: 0, pointerType: 'mouse' }], ['pointermove', { buttons: 1, pointerType: 'touch' }]]) {
    const h = page();
    h.fire('view', type, e); h.y -= 40; h.s += 40; h.fire('view', 'scroll');
    assert.equal(h.watch.free(), false, `${type} is no scroll`);
  }
});

test('the keyboard moves what is on the screen; coming back to the page holds the buttons anew, going away does not', () => {
  const h = page();
  h.vv = 80; h.fire('vv', 'resize');
  assert.equal(h.watch.free(), false);
  h.go(1000);
  h.visible = 'hidden'; h.fire('doc', 'visibilitychange');
  assert.equal(h.watch.free(), true);
  h.visible = 'visible'; h.fire('doc', 'visibilitychange');
  assert.equal(h.watch.free(), false);
  h.go(1000); assert.equal(h.watch.free(), true);
  h.fire('view', 'pageshow');
  assert.equal(h.watch.free(), false);
});

test('all of the page is watched, and stop() lets go of everything', () => {
  const h = page();
  const [changes, sizes] = h.observers;
  assert.equal(changes.of[0][0], h.view.document.body);
  assert.deepEqual([changes.of[0][1].subtree, changes.of[0][1].childList, changes.of[0][1].characterData, changes.of[0][1].attributes], [true, true, true, true]);
  assert.equal(sizes.of.length, 3, 'the row and all around it');
  h.y = 160; h.changed(0);
  h.watch.stop();
  assert.deepEqual([h.on.length, h.observers.length, h.timers.size], [0, 0, 0]);
});
