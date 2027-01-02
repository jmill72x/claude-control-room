// He opens the Chat, comes back to it or taps an alert, and stands at the newest message: the rules
// (goesToEnd, endMove and watchHand in src/lib/orbit/chat.js), and the thread's own hook
// (src/orbit/useThreadEnd.js) over a stand-in for React and a page that is only heights. How it looks
// on a phone is seen only there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { ARRIVE_MS, AWAY_MS, HAND_MS, HELD_MS, endMove, goesToEnd, watchHand } from '../src/lib/orbit/chat.js';
import { parseRoute } from '../src/lib/orbit/page.js';

const h = { slots: [], at: 0, due: [] };
globalThis.__newest = h;
const REACT = `const h = globalThis.__newest;
const slot = make => { const i = h.at++; if (!(i in h.slots)) h.slots[i] = make(); return h.slots[i]; };
const same = (a, b) => a !== undefined && b !== undefined && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
export const useState = first => { const s = slot(() => ({ v: first })); return [s.v, v => { s.v = typeof v === 'function' ? v(s.v) : v; h.again = true; }]; };
export const useRef = v => slot(() => ({ current: v }));
export const useCallback = (fn, deps) => { const s = slot(() => ({})); if (!same(s.deps, deps)) { s.fn = fn; s.deps = deps; } return s.fn; };
export const useEffect = (fn, deps) => { const s = slot(() => ({})); if (!same(s.deps, deps)) { s.deps = deps; h.due.push(() => { s.end?.(); s.end = fn(); }); } };`;
registerHooks({
  resolve: (name, context, next) => (name === 'react' ? { url: `data:text/javascript,${encodeURIComponent(REACT)}`, shortCircuit: true } : next(name, context))
});
const { useThreadEnd } = await import('../src/orbit/useThreadEnd.js');

const SCREEN = 700;
const old = Array.from({ length: 20 }, (_, i) => ({ seq: i + 1, from: 'jarvis', tall: 200 }));
const more = (list, ...tall) => [...list, ...tall.map((t, i) => ({ seq: list.length + i + 1, from: 'jarvis', tall: t }))];

// The Chat as it stands on the screen: `put(list)` draws it with these messages.
function chat(t, props = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  const set = (name, value) => { const was = Object.getOwnPropertyDescriptor(globalThis, name); Object.defineProperty(globalThis, name, { value, configurable: true, writable: true }); t.after(() => (was ? Object.defineProperty(globalThis, name, was) : delete globalThis[name])); };
  const clock = performance.now;
  performance.now = () => Date.now();
  t.after(() => { performance.now = clock; });
  const view = new EventTarget(), doc = new EventTarget();
  const page = { scrollTop: 0, scrollHeight: 0 };
  const c = { moves: [], props: { messages: [], caught: false, named: false, newest: false, reduced: false, ...props }, extra: 0 };
  const scroll = top => {
    const to = Math.max(0, Math.min(top, page.scrollHeight - SCREEN));
    if (to === page.scrollTop) return;
    page.scrollTop = to;
    view.dispatchEvent(new Event('scroll'));
  };
  Object.assign(view, { innerHeight: SCREEN, scrollTo: ({ top, behavior }) => { c.moves.push(behavior); scroll(top); } });
  Object.assign(doc, { visibilityState: 'visible', scrollingElement: page });
  let grew = null;
  set('window', view); set('document', doc);
  set('ResizeObserver', class { constructor(fn) { this.fn = fn; } observe() { grew = this.fn; } disconnect() { if (grew === this.fn) grew = null; } });
  Object.assign(h, { slots: [], at: 0, due: [] });
  const draw = () => {
    do {
      h.again = false; h.at = 0;
      c.hook = useThreadEnd(c.props);
      c.hook.wrap.current = {};
      const tall = c.props.messages.reduce((n, m) => n + m.tall, 0) + c.extra;
      const was = page.scrollHeight;
      page.scrollHeight = tall;
      if (was !== tall) grew?.();
      for (const fn of h.due.splice(0)) fn();
    } while (h.again);
  };
  c.put = (messages, rest = {}) => { c.props = { ...c.props, messages, ...rest }; draw(); };
  c.grow = by => { c.extra += by; draw(); };
  c.wait = ms => t.mock.timers.tick(ms);
  c.away = ms => { doc.visibilityState = 'hidden'; c.put(c.props.messages, { caught: false }); doc.dispatchEvent(new Event('visibilitychange')); c.wait(ms); doc.visibilityState = 'visible'; doc.dispatchEvent(new Event('visibilitychange')); draw(); };
  c.settle = () => { c.put(c.props.messages, { caught: true }); c.wait(ARRIVE_MS); };
  c.finger = on => { const e = new Event(on ? 'touchstart' : 'touchend'); e.touches = on ? [{}] : []; view.dispatchEvent(e); };
  // By his hand, and by the page itself.
  c.drag = top => { c.finger(true); scroll(top); c.finger(false); c.wait(HAND_MS); };
  c.scroll = scroll;
  c.top = () => page.scrollTop;
  c.below = () => page.scrollHeight - page.scrollTop - SCREEN;
  return c;
}

test('back from the background, several new messages: he stands at the newest', t => {
  const c = chat(t);
  c.put(old); c.settle();
  assert.equal(c.below(), 0);
  c.away(60e3);
  c.put(more(old, 300)); // the stream brings them one by one
  c.put(more(old, 300, 900, 500));
  assert.equal(c.below(), 0);
  // So too in one draw with the word that all of it is in.
  c.away(AWAY_MS * 20);
  c.put(more(old, 300, 900, 500, 400, 400), { caught: true });
  assert.equal(c.below(), 0);
});

test('a fresh open on the copy from before: first its end, then that of what came since', t => {
  const c = chat(t);
  c.put(old);
  assert.equal(c.below(), 0);
  c.put(more(old, 600, 600), { caught: true });
  assert.equal(c.below(), 0);
  assert.ok(c.moves.every(m => m === 'auto'), 'no glide past hours of messages');
});

test('a picture that loads, a name or a card that comes after it: still at the end, until it has arrived', t => {
  const c = chat(t);
  c.put(old, { caught: true });
  c.grow(300);
  assert.equal(c.below(), 0);
  c.wait(ARRIVE_MS);
  c.grow(300);
  assert.equal(c.below(), 300, 'later the page does not move by itself');
});

test('a slow line: it counts from when the messages are in, not from the opening', t => {
  const c = chat(t);
  c.put(old);
  c.wait(60e3);
  c.put(more(old, 600, 600), { caught: true });
  assert.equal(c.below(), 0);
});

test('he went up to read: what comes moves nothing; back soon he finds his place, after long the newest', t => {
  const c = chat(t);
  c.put(old); c.settle();
  c.drag(1000);
  c.put(more(old, 300));
  assert.equal(c.top(), 1000);
  c.away(AWAY_MS - 1);
  c.put(more(old, 300, 300), { caught: true });
  assert.equal(c.top(), 1000);
  c.away(AWAY_MS);
  assert.equal(c.below(), 0);
  c.put(more(old, 300, 300, 800), { caught: true });
  assert.equal(c.below(), 0);
});

test('he goes up while the rest arrives: it leaves him there', t => {
  const c = chat(t);
  c.put(old);
  c.drag(1000);
  c.put(more(old, 900, 900), { caught: true });
  c.grow(200);
  assert.equal(c.top(), 1000);
});

test('one tall message while he watches: the view stays at its start, as ever; a short one glides in', t => {
  const c = chat(t);
  c.put(old); c.settle();
  const at = c.top();
  c.put(more(old, 100));
  assert.deepEqual([c.below(), c.moves.at(-1)], [0, 'smooth']);
  c.put(more(old, 100, 1200));
  assert.equal(c.top(), at + 100);
  // And when he has left the app there and is back, he is at the newest.
  c.away(1000);
  assert.equal(c.below(), 0);
});

test('nothing moves under his finger, nor while the page still runs on; then it goes there', t => {
  const c = chat(t);
  c.put(old);
  const at = c.top();
  c.finger(true);
  c.put(more(old, 600, 600), { caught: true });
  c.wait(ARRIVE_MS + 1000); // he rests his finger longer than the arriving takes
  assert.equal(c.top(), at);
  c.grow(50);
  c.finger(false);
  c.wait(HAND_MS - 1);
  assert.equal(c.top(), at);
  c.wait(HAND_MS);
  assert.equal(c.below(), 0);
});

test('a finger that then goes up to read is not followed by a move', t => {
  const c = chat(t);
  c.put(old);
  c.finger(true);
  c.put(more(old, 600, 600), { caught: true });
  c.scroll(900);
  c.finger(false);
  c.wait(5000);
  assert.equal(c.top(), 900);
});

test('a link or a search result goes to its message, and nothing that comes or grows takes him away', t => {
  const c = chat(t, { named: true });
  c.put(old);
  c.hook.leaveEnd(); c.scroll(1500);
  c.put(old, { named: false });
  c.put(more(old, 600, 600), { caught: true });
  c.grow(400);
  c.wait(60e3);
  assert.equal(c.top(), 1500);
  c.away(60e3);
  c.put(more(old, 600, 600, 600), { caught: true });
  assert.equal(c.top(), 1500, 'nor when he was away for a minute');
});

test('a tapped alert: the newest from wherever he stood, also a minute after he had gone up, and only once', t => {
  let told = 0;
  const c = chat(t, { onNewest: () => { told++; } });
  c.put(old); c.settle();
  c.drag(1000);
  c.away(60e3);
  assert.equal(c.top(), 1000);
  c.put(old, { newest: true });
  assert.equal(c.below(), 0);
  c.put(more(old, 900, 900), { newest: false });
  c.put(c.props.messages, { caught: true });
  assert.deepEqual([c.below(), told], [0, 1]);
  c.wait(ARRIVE_MS);
  c.drag(1000);
  c.put(more(old, 900, 900, 300));
  assert.equal(c.top(), 1000, 'the alert of before steers nothing now');
});

test('a brief that opened at its top: what is newer takes him on, and what only grows does not', t => {
  const c = chat(t);
  c.put(old);
  c.scroll(2000); // BriefBubble.jsx, not his hand
  c.grow(200);
  assert.equal(c.top(), 2000);
  c.put(more(old, 600), { caught: true });
  assert.equal(c.below(), 0);
});

test('the rules by themselves', () => {
  assert.deepEqual(['open', 'back', 'alert'].map(why => goesToEnd({ why, following: false })), [true, false, true]);
  assert.deepEqual(['open', 'back', 'alert'].map(why => goesToEnd({ why, following: true, away: AWAY_MS, named: true })), [false, false, true]);
  const far = { arriving: true, following: true, distance: 2000 };
  assert.equal(endMove(far), 'jump');
  assert.equal(endMove({ ...far, busy: true }), 'wait');
  assert.equal(endMove({ ...far, following: false }), null);
  assert.equal(endMove({ ...far, arriving: false }), null);
  assert.equal(endMove({ ...far, arriving: false, mine: true }), 'glide');
  assert.equal(endMove({ ...far, arriving: false, first: true }), 'jump');
});

test('his hand: a finger down, a flick that runs on, and a finger whose end was never told', () => {
  let now = 0;
  const target = new EventTarget();
  const hand = watchHand({ target, clock: () => now });
  const touch = (type, n) => { const e = new Event(type); e.touches = Array(n).fill({}); target.dispatchEvent(e); };
  target.dispatchEvent(new Event('scroll'));
  assert.equal(hand.busy(), false, 'a scroll of the page\'s own');
  touch('touchstart', 1); now += HELD_MS - 1;
  assert.equal(hand.busy(), true);
  now += 1;
  assert.equal(hand.busy(), false);
  touch('touchend', 0);
  for (let i = 0; i < 5; i++) { now += HAND_MS - 1; target.dispatchEvent(new Event('scroll')); assert.equal(hand.busy(), true); }
  now += HAND_MS;
  assert.equal(hand.busy(), false);
  hand.stop(); touch('touchstart', 1);
  assert.equal(hand.busy(), false);
});

test('the alert\'s address is the Chat with no message named, and gone once it was followed', () => {
  assert.deepEqual(parseRoute('#chat/new'), { tab: 'chat', item: null, newest: true });
  const read = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');
  assert.match(read('OrbitApp.jsx'), /was\.at \|\| was\.newest \? parseRoute\('#chat'\)/);
  assert.match(read('OrbitApp.jsx'), /newest=\{route\.newest === true\} onAt=\{atMessage\}/);
  assert.match(read('pushApi.js'), /=== 'open-chat' && e\.data\.at === '#chat\/new' \? e\.data\.at : null/);
  assert.match(read('Chat.jsx'), /<div className="o-chat-wrap" ref=\{wrap\}>/);
  // The word that all is in comes with the page that brings it, or with its failure, and goes with the stream.
  assert.match(read('useChat.js'), /mergeFresh\(list, page\?\.messages\)\);\s*setCaught\(true\);/);
  assert.match(read('useChat.js'), /setStream\('closed'\);\s*setCaught\(false\);/);
});
