// An approval card's buttons take no tap for a moment after they moved on the screen
// (src/lib/orbit/place.js; NEXT §195). The watcher runs here over a small stand-in for the page
// with a clock of its own: its places are measured, not read out of the source.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeStep, laidBare, watchPlace, MOVED_PX, HIS_SCROLL_MS } from '../src/lib/orbit/place.js';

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

test('under his scroll small drifts add up to a move too', () => {
  let known = at(100, 0);
  const steps = [1, 2, 3].map(n => {
    const step = placeStep(known, at(100 - 40 * n + 1.5 * n, 40 * n), true); // 1.5 px of something else at each step
    known = step.known;
    return step.moved;
  });
  assert.deepEqual(steps, [false, true, false]);
  assert.deepEqual(known, at(-17, 120), 'known from the move on, along with the scroll');
});

// ---- the watcher over a page ----

function page() {
  const h = { t: 1000, y: 100, s: 0, vv: 0, over: () => null, timers: new Map(), on: [], seen: [], observers: [], visible: 'visible' };
  let id = 0;
  const target = name => ({
    addEventListener: (type, fn) => h.on.push({ name, type, fn }),
    removeEventListener: (type, fn) => { h.on = h.on.filter(o => !(o.name === name && o.type === type && o.fn === fn)); }
  });
  class Observer { constructor(fn) { this.fn = fn; this.of = []; h.observers.push(this); } observe(el, opts) { this.of.push([el, opts]); } disconnect() { h.observers = h.observers.filter(o => o !== this); } }
  const root = { get scrollTop() { return h.s; }, parentElement: null };
  const body = { scrollTop: 0, parentElement: root };
  // The row, with Deny on its left half and Allow on its right. `h.over(x, y)` is what lies over a
  // place on the screen, or null for the row itself.
  const part = (name, left, width) => ({ name, getBoundingClientRect: () => ({ left, top: h.y, width, height: 48 }), contains(e) { return e === this; } });
  h.deny = part('deny', 10, 145); h.allow = part('allow', 165, 145);
  h.el = { ...part('row', 10, 300), parentElement: body, children: [h.deny, h.allow], contains: e => e === h.el || h.el.children.includes(e) };
  const hit = (x, y) => (y < 0 || y > 800 ? null : h.over(x, y) ?? h.el.children.find(b => { const r = b.getBoundingClientRect(); return x >= r.left && x < r.left + r.width; }) ?? h.el);
  h.view = {
    ...target('view'), document: { ...target('doc'), body, elementFromPoint: hit, get visibilityState() { return h.visible; } },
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

// Something that lies over the page: `here` until it is taken away.
const layer = () => ({ here: true, get isConnected() { return this.here; }, getClientRects() { return this.here ? [{}] : []; } });

test('what lay over the buttons goes (a photo, a sheet), and they have not moved: held for a second', () => {
  for (const how of ['the page changes', 'nothing tells of it']) {
    const h = page();
    const photo = layer();
    h.over = () => photo; h.changed(0);
    assert.deepEqual([h.watch.free(), h.seen], [true, []], 'its coming holds nothing: no tap gets through it');
    h.go(5000);
    // The first tap of two closes it; the second comes 150 ms later, on Allow.
    h.fire('view', 'pointerdown', { pointerType: 'touch' });
    photo.here = false; h.over = () => null;
    if (how === 'the page changes') h.changed(0);
    h.go(150);
    assert.equal(h.watch.free(), false, how);
    h.go(1000);
    assert.deepEqual([h.watch.free(), h.seen], [true, [true, false]], how);
  }
});

test('one that slid over the buttons with no word of it is seen at the tap or the key that closes it', () => {
  for (const [type, e] of [['pointerdown', { pointerType: 'touch' }], ['keydown', { key: 'Escape' }]]) {
    const h = page();
    const sheet = layer();
    h.over = () => sheet;
    h.fire('view', type, e);
    sheet.here = false; h.over = () => null;
    assert.equal(h.watch.free(), false, type);
  }
});

test('a layer over one button only counts, and one that lay there from the start', () => {
  const h = page();
  const note = layer();
  h.over = x => (x > 200 ? note : null); h.changed(0);
  h.over = () => null; h.changed(0);
  assert.equal(h.watch.free(), false, 'over Allow alone');
  const sheet = layer();
  const later = page();
  later.over = () => sheet;
  later.watch.stop();
  const again = watchPlace(later.el, { ms: 1000, onHeld: () => {}, view: later.view });
  assert.equal(again.free(), true);
  later.over = () => null;
  assert.equal(again.free(), false, 'the card came while the sheet was open');
});

test('buttons that are not the row\'s own children are looked at when they are named, though the row\'s middle is off the screen', () => {
  const h = page();
  const child = { ...h.el, children: [] };
  h.el.children = [child]; // the buttons one level deeper, as in an answer box
  const letter = { getBoundingClientRect: () => ({ left: 10, top: 700, width: 300, height: 48 }), contains(e) { return e === this; } };
  h.y = 900; // (the row and its child: below the screen's edge)
  const sheet = layer();
  h.over = () => sheet;
  const plain = watchPlace(h.el, { ms: 1000, onHeld: () => {}, view: h.view });
  const named = watchPlace(h.el, { ms: 1000, onHeld: () => {}, view: h.view, parts: () => [letter] });
  sheet.here = false; h.over = () => null; h.el.contains = e => e === h.el || e === child;
  assert.deepEqual([plain.free(), named.free()], [true, false]);
});

test('a sheet that slid in is known where it came to rest, before the first tap', () => {
  const h = page();
  h.y = 88; h.fire('view', 'animationend');
  h.go(1000);
  assert.equal(h.watch.free(), true);
});

test('his scroll brings the buttons out from under the edge of their list: not held; a photo closed while his finger still moves is', () => {
  const h = page();
  const box = layer();
  h.over = (x, y) => (y > 90 ? box : null); h.changed(0);
  h.fire('view', 'touchmove'); h.y -= 40; h.s += 40; h.fire('view', 'scroll');
  assert.deepEqual([h.watch.free(), h.seen], [true, []]);
  // The same with the page's own scroll, and with a layer that goes in the very step he scrolls.
  const p = page();
  p.over = (x, y) => (y > 90 ? box : null); p.changed(0);
  p.y -= 40; p.s += 40; p.fire('view', 'scroll');
  assert.equal(p.watch.free(), false);
  for (const scrolls of [0, 40]) {
    const q = page();
    const photo = layer();
    q.over = () => photo; q.changed(0);
    q.fire('view', 'touchmove');
    photo.here = false; q.over = () => null; q.y -= scrolls; q.s += scrolls; q.fire('view', 'scroll');
    assert.equal(q.watch.free(), false, `${scrolls} px`);
  }
  // Something of the page's own that is still there, but no longer over them, and nothing scrolled.
  const bar = layer();
  const r = page();
  r.over = () => bar; r.changed(0); r.fire('view', 'touchmove'); r.over = () => null; r.changed(0);
  assert.equal(r.watch.free(), false);
});

test('what was over a button that is there no more counts as gone', () => {
  const by = layer();
  assert.deepEqual([laidBare([null, by], [null], false), laidBare([null], [null, by], false), laidBare([by], [by], false), laidBare([], [null, null], false)], [true, false, false, false]);
});

test('keys typed in a box are no scroll of his, and a list beside the card that scrolls on does not make one last', () => {
  for (const key of [' ', 'ArrowDown', 'End']) {
    const h = page();
    h.fire('view', 'keydown', { key, target: { closest: s => (/textarea/.test(s) && /input/.test(s) && /contenteditable/.test(s) ? {} : null) } });
    h.y -= 40; h.s += 40; h.fire('view', 'scroll');
    assert.equal(h.watch.free(), false, `"${key}" in the message box`);
    const out = page();
    out.fire('view', 'keydown', { key, target: { closest: () => null } });
    out.y -= 40; out.s += 40; out.fire('view', 'scroll');
    assert.equal(out.watch.free(), true, `"${key}" on the page`);
  }
  for (const [holds, free] of [[true, true], [false, false]]) {
    const h = page();
    h.fire('view', 'touchmove');
    for (let i = 0; i < 4; i++) { h.go(200); h.fire('view', 'scroll', { target: { contains: e => holds && e === h.el } }); }
    h.y -= 40; h.s += 40; h.changed(0);
    assert.equal(h.watch.free(), free, holds ? 'what the row is in' : 'the thread');
  }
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
