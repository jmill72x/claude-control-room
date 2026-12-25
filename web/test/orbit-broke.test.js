// The page says when it broke (src/lib/orbit/broke.js; docs/readme/the-page-says-when-it-broke.md): what a
// report can hold, when one goes, when Jarvis is said to have been told, and the line under Heads up.
// Every word, time and build here is invented; times are local, so the file passes in any zone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { brokeRow, createReporter, HOWS, PAGE_HOURLY, partOf, reportOf, toldKey, toldWords } from '../src/lib/orbit/broke.js';
import { CLASSES, classOf, createFaults, KINDS } from '../src/lib/orbit/net.js';
import { headsUpView } from '../src/lib/orbit/headsup.js';
import { watchErrors } from '../src/orbit/checkPage.js';

const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const SECRET = 'a word nobody may read';
const at = (d, h, min = 0) => new Date(2027, 0, d, h, min).getTime();
const NOW = at(6, 10);
const BUILD = `${at(6, 6, 55).toString(36)}-0a1b2c3d`;
const settle = () => new Promise(ok => setImmediate(ok));

function make({ answer = { told: true }, ...more } = {}) {
  const w = { sent: [], heard: 0, clock: NOW, answer };
  w.r = createReporter({ build: BUILD, now: () => w.clock, send: async report => { w.sent.push(report); if (w.answer instanceof Error) throw w.answer; return w.answer; }, ...more });
  w.r.hear(() => { w.heard++; });
  return w;
}

// ---- what a report can hold ----

test('a report is names of fixed lists, this build and a number: no field can hold a text', () => {
  const odd = new Error(SECRET); odd.name = SECRET; odd.stack = SECRET;
  for (const error of [odd, SECRET, { name: SECRET, message: SECRET }, null, undefined, { get name() { throw new Error(SECRET); } }]) for (const kind of Object.keys(KINDS)) for (const n of [SECRET, 12, '12', null, {}, 1.5, -1, 1e12]) {
    const r = reportOf({ kind, how: 'drawing', build: BUILD, error, n });
    assert.deepEqual(Object.keys(r).filter(k => !['part', 'how', 'build', 'error', 'n'].includes(k)), []);
    assert.ok(Object.hasOwn(KINDS, r.part) && HOWS.includes(r.how) && r.build === BUILD && r.error === 'Error', JSON.stringify(r));
    assert.ok(r.n === undefined || r.n === 12);
  }
  for (const bad of [{ kind: SECRET }, { kind: 'toString' }, { kind: null }, { how: SECRET }, { how: undefined }, { build: SECRET }, { build: null }, { build: `${BUILD}x` }]) assert.equal(reportOf({ kind: 'message', how: 'drawing', build: BUILD, error: null, ...bad }), null, JSON.stringify(bad));
});

test('the class is one of the list, a made-up one is Error, the browser\'s own is known', () => {
  for (const [e, as] of [[new TypeError(SECRET), 'TypeError'], [new RangeError(SECRET), 'RangeError'], [new DOMException(SECRET, 'NotFoundError'), 'DOMException'], [new AggregateError([], SECRET), 'Error'], [Object.assign(new Error(SECRET), { name: 'DeployNow' }), 'Error'], [{ name: 'toString' }, 'Error']]) {
    assert.equal(classOf(e), as);
    assert.ok(CLASSES.includes(classOf(e)));
  }
});

test('a number goes with a message alone, and an approval card says only that it could not be drawn', () => {
  const of = (kind, n = 7) => reportOf({ kind, how: 'drawing', build: BUILD, error: new TypeError(SECRET), n });
  for (const kind of ['message', 'brief', 'choices']) assert.equal(of(kind).n, 7, kind);
  for (const kind of ['post', 'card', 'name', 'words', 'chat', 'page']) assert.ok(!('n' in of(kind)), kind);
  for (const kind of ['approval', 'approvaltext', 'approvalline', 'approvalcard']) assert.deepEqual(of(kind), { part: 'approvalcard', how: 'drawing', build: BUILD, error: 'Error' }, kind);
  assert.deepEqual(of('ask'), { part: 'ask', how: 'drawing', build: BUILD, error: 'Error' });
  for (const kind of ['approval', 'approvalcard', 'ask', 'nothing', null]) assert.equal(toldKey(kind, 7), null, 'and nothing is said on it');
  assert.notEqual(toldKey('message', 7), toldKey('message', 8));
  assert.equal(partOf('constructor'), null);
});

test('the words say no more than he was told: a message by its number, a tab by its name, of the rest that it happens', () => {
  for (const [kind, n] of [['message', 7], ['brief', 7], ['choices', 7], ['page'], ['chat'], ['feed'], ['board'], ['overview'], ['stand']]) assert.equal(toldWords(kind, n), 'Jarvis has been told.', kind);
  for (const [kind, n] of [['post'], ['post', 7], ['card'], ['name'], ['words'], ['strip'], ['desk'], ['sheet'], ['message', null], ['message', '7']]) assert.equal(toldWords(kind, n), 'Jarvis has been told that this happens.', kind);
});

// ---- when one goes ----

test('the same fault goes once, another message by itself, and six an hour at most', async () => {
  const w = make();
  for (let i = 0; i < 4; i++) w.r.tell('message', 'drawing', new TypeError(SECRET), 5);
  assert.equal(w.sent.length, 1);
  for (let n = 6; n < 20; n++) w.r.tell('message', 'drawing', new TypeError(SECRET), n);
  assert.equal(w.sent.length, PAGE_HOURLY);
  assert.equal(PAGE_HOURLY, 6);
  await settle();
  assert.equal(w.r.isTold(toldKey('message', 6)), true);
  assert.equal(w.r.isTold(toldKey('message', 19)), false, 'one that never went is not said to have been');
  w.clock += 61 * 60e3;
  w.r.tell('message', 'drawing', new TypeError(SECRET), 19);
  assert.equal(w.sent.length, PAGE_HOURLY + 1);
  assert.ok(!JSON.stringify(w.sent).includes(SECRET));
});

test('"Jarvis has been told" only after the server said so', async () => {
  for (const [answer, told] of [[{ told: true }, true], [{ told: false }, false], [{}, false], [null, false], [{ told: 'yes' }, false], [new Error(SECRET), false], [Object.assign(new Error('x'), { status: 429 }), false]]) {
    const w = make({ answer });
    w.r.tell('post', 'drawing', new Error());
    assert.equal(w.r.isTold(toldKey('post')), false, 'not while it is on its way');
    await settle();
    assert.equal(w.r.isTold(toldKey('post')), told, JSON.stringify(answer));
    assert.equal(w.heard, told ? 1 : 0);
    assert.equal(w.r.isTold(toldKey('brief')), false);
  }
});

test('one that could not be sent is dropped, and a server without it is not asked again', async () => {
  const w = make({ answer: new Error('offline') });
  w.r.tell('post', 'drawing', new Error());
  await settle();
  w.r.tell('post', 'drawing', new Error());
  assert.equal(w.sent.length, 1, 'not tried again');
  w.r.tell('brief', 'drawing', new Error());
  assert.equal(w.sent.length, 2, 'another one goes');
  for (const status of [404, 405]) {
    const old = make({ answer: Object.assign(new Error('x'), { status }) });
    old.r.tell('post', 'drawing', new Error());
    await settle();
    old.r.tell('brief', 'drawing', new Error());
    assert.equal(old.sent.length, 1, String(status));
  }
  const dev = make({ build: null });
  dev.r.tell('post', 'drawing', new Error());
  const check = make({ quiet: () => true });
  check.r.tell('post', 'drawing', new Error());
  assert.deepEqual([dev.sent.length, check.sent.length], [0, 0], 'not from the dev server, nor while this device is checked');
});

test('the reporter has a net of its own: whatever throws in it, nothing comes out', async () => {
  const uncaught = [];
  const on = e => uncaught.push(e);
  process.on('unhandledRejection', on);
  const boom = () => { throw new Error(SECRET); };
  for (const more of [{ send: boom }, { send: () => Promise.reject(null) }, { quiet: boom }, { now: boom }]) {
    const w = make(more);
    assert.doesNotThrow(() => w.r.tell('post', 'drawing', new Error()));
  }
  const w = make();
  w.r.hear(boom);
  assert.doesNotThrow(() => w.r.tell('post', 'drawing', new Error()));
  await settle(); await settle();
  process.off('unhandledRejection', on);
  assert.deepEqual(uncaught, []);
});

// ---- where they come from ----

test('a harmless error is neither counted nor reported; the others are, by class alone', () => {
  const on = {}, told = [];
  watchErrors((...a) => told.push(a), { location: { origin: 'https://jos.example.test' }, addEventListener: (name, fn) => { on[name] = fn; } });
  on.error({ message: 'ResizeObserver loop completed with undelivered notifications.', error: null });
  assert.deepEqual(told, []);
  const e = new TypeError(SECRET);
  on.error({ message: SECRET, error: e });
  on.unhandledrejection({ reason: e });
  on.error({ message: SECRET, error: e, filename: 'https://jos.example.test/assets/a.js' });
  on.unhandledrejection({ reason: undefined });
  on.unhandledrejection({ reason: { get name() { throw e; } } });
  assert.deepEqual(told.map(x => x.slice(0, 2).join()), ['script,error', 'script,promise', 'script,error', 'script,promise', 'script,promise']);
  assert.deepEqual([told[0][2], told[1][2]], [e, e]);
  told.length = 0;
  // Cut off or not allowed, and a script from elsewhere: no part of the page failed.
  for (const name of ['AbortError', 'NotAllowedError']) { on.unhandledrejection({ reason: new DOMException(SECRET, name) }); on.unhandledrejection({ reason: Object.assign(new Error(SECRET), { name }) }); }
  for (const filename of ['https://cdn.example/x.js', 'chrome-extension://abc/x.js', 'safari-web-extension://abc/x.js', 'webkit-masked-url://hidden/']) on.error({ message: SECRET, error: e, filename });
  on.error({ message: 'Script error.', filename: '', error: null });
  assert.deepEqual(told, []);
  // Another refusal by the browser is still one.
  on.unhandledrejection({ reason: new DOMException(SECRET, 'NotFoundError') });
  assert.equal(told.length, 1);
  assert.deepEqual(reportOf({ kind: 'script', how: 'promise', build: BUILD, error: e }), { part: 'script', how: 'promise', build: BUILD, error: 'TypeError' });
});

test('every net tells, with a message\'s number, and what is worked out each second tells once', () => {
  const told = [];
  const f = createFaults({ say: () => {}, count: () => {}, tell: (...a) => told.push(a) });
  const e = new Error(SECRET);
  f.noted('message', e, 7); f.noted('message', e, 8);
  for (let i = 0; i < 3; i++) f.tried('strip', () => { throw e; }, null);
  assert.deepEqual(told, [['message', 'drawing', e, 7], ['message', 'drawing', e, 8], ['strip', 'drawing', e, null]]);
  const net = src('orbit/Net.jsx');
  assert.match(net, /noted\(this\.kind\(\), error, this\.number\(\)\);/);
  assert.match(net, /number\(\) \{ return this\.props\.n \?\? this\.context\.n; \}/);
  assert.match(net, /<Inside kind=\{tab \? 'words' : this\.kind\(\)\} n=\{this\.number\(\)\} onFall/);
  assert.match(src('orbit/ErrorBoundary.jsx'), /componentDidCatch\(error, info\) \{\n[^\n]*\n\s*tell\('page', 'drawing', error\);/);
  assert.match(src('orbit/main.jsx'), /import \{ tell \} from '\.\/broke\.js';/);
});

test('the page\'s own post: this build, the fixed route, not while a check runs, and no storage', () => {
  const glue = src('orbit/broke.js');
  assert.match(glue, /fetch\('\/api\/page-broke', \{ method: 'POST', cache: 'no-store', keepalive: true, headers: \{ 'Content-Type': 'application\/json' \}, body: JSON\.stringify\(report\),/);
  assert.match(glue, /if \(!res\.ok\) throw Object\.assign\(new Error\(`HTTP \$\{res\.status\}`\), \{ status: res\.status \}\);/);
  assert.match(glue, /createReporter\(\{ send, build: pageBuild, quiet: checking \}\)/);
  assert.match(src('orbit/checkPage.js'), /let guard = null;[^\n]*\nexport const checking = \(\) => guard !== null;/);
  assert.doesNotMatch(`${glue}${src('lib/orbit/broke.js')}`, /localStorage|sessionStorage|\.stack|\.message\b|location\b|document\.title|setTimeout|setInterval/);
});

test('the words keep their room from the start and show only once he has been told; never on an approval card', () => {
  const told = src('orbit/Told.jsx');
  assert.match(told, /const told = useSyncExternalStore\(hear, \(\) => key !== null && isTold\(key\)\);/);
  assert.doesNotMatch(told, /Jarvis has been told/, 'the words are toldWords, by what he was told of');
  assert.match(told, /return key === null \? null : <span className=\{`o-net-told\$\{told \? ' o-net-told-yes' : ''\}`\} aria-hidden=\{told \? undefined : true\}> \{toldWords\(kind, n\)\}<\/span>;/);
  const css = src('orbit/net.css');
  assert.match(css, /\.o-net-told \{ visibility: hidden; \}\n\.o-net-told-yes \{ visibility: visible; \}/);
  const net = src('orbit/Net.jsx');
  assert.match(net, /const \{ kind, n \} = use\(Around\);\n\s*return <p className="o-net-line">\{AS_WRITTEN\}<ToldOf kind=\{kind\} n=\{n\} \/><\/p>;/);
  // The parts of an approval card have none, and neither has the one fixed line that must never fail.
  const cards = net.slice(net.indexOf('// ---- an approval card ----'), net.indexOf('// ---- a tab, a sheet ----'));
  assert.doesNotMatch(cards, /ToldOf|<Line/);
  for (const f of ['orbit/SpareCards.jsx', 'orbit/Chat.jsx', 'orbit/HomeCard.jsx']) assert.doesNotMatch(src(f), /ToldOf/, f);
});

// ---- the line under Heads up ----

const part = more => ({ part: 'message', built: at(6, 6, 55), n: 3, first: at(6, 7, 10), last: at(6, 9), on: ['iphone'], told: at(6, 7, 11), owed: false, ...more });

test('one line: what broke last, where, how often, and whether Jarvis was told', () => {
  const row = brokeRow([part()], NOW);
  assert.deepEqual([row.name, row.line, row.state], ['A message in Chat', "couldn't be drawn on the iPhone, 3 times since 7:10 AM, in the page built 6:55 AM", 'Jarvis was told at 7:11 AM']);
  assert.deepEqual([row.itemId, row.mark, row.tone], [null, '!', 'bad']);
  const line = more => brokeRow([part(more)], NOW).line;
  assert.equal(line({ n: 1, on: ['iphone', 'ipad'] }), "couldn't be drawn on the iPhone and iPad, at 9:00 AM, in the page built 6:55 AM");
  assert.equal(line({ part: 'script', on: ['ipad', 'other'], first: at(5, 23), built: at(5, 22) }), 'failed on the iPad and another device, 3 times since Jan 5, 11:00 PM, in the page built Jan 5, 10:00 PM');
  assert.equal(brokeRow([part({ told: null, owed: true })], NOW).state, 'Jarvis is not told yet');
  assert.equal(brokeRow([part({ owed: true })], NOW).state, 'Jarvis was told of some');
  assert.match(brokeRow([part(), part({ part: 'post' })], NOW).line, / · and 1 other$/);
  assert.match(brokeRow([part(), part({ part: 'post' }), part({ part: 'feed' })], NOW).line, / · and 2 others$/);
});

test('an answer that is none is no line, whatever is in it', () => {
  for (const bad of [null, undefined, [], {}, SECRET, [null], [part({ part: SECRET })], [part({ part: 'approval' })], [part({ n: 0 })], [part({ n: '3' })], [part({ first: null })], [part({ on: [] })], [part({ on: [SECRET] })], [part({ on: ['toString'] })], [part({ built: SECRET })]]) assert.equal(brokeRow(bad, NOW), null, JSON.stringify(bad));
  assert.match(brokeRow([part({ part: SECRET }), part()], NOW).line, /6:55 AM$/, 'one bad part leaves the others');
});

test('under Heads up: over the check\'s rows, counted with them, and alone when the check is off', () => {
  const hit = { id: 'h1', rule: 'session', pct: 80, toldAt: NOW, heldAt: null };
  const on = { status: 'on', hits: [hit], checkedAt: NOW - 120e3 };
  const v = headsUpView({ ...on, broke: [part()] }, { now: NOW });
  assert.deepEqual(v.rows.map(r => r.rule), ['broke', 'session']);
  assert.equal(v.sub, '2 heads-ups · checked 2 min ago');
  assert.deepEqual(headsUpView({ ...on, hits: [], broke: [part()] }, { now: NOW }).rows.map(r => r.rule), ['broke']);
  for (const status of ['off', 'unset', 'killed']) {
    const alone = headsUpView({ status, broke: [part()] }, { now: NOW });
    assert.deepEqual([alone.rows.length, alone.sub, alone.note], [1, '1 heads-up', null], status);
    assert.equal(headsUpView({ status }, { now: NOW }), null, 'a server without it: as before');
  }
  assert.equal(headsUpView({ ...on }, { now: NOW }).sub, '1 heads-up · checked 2 min ago');
});
