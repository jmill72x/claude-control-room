// "Keep building until the reset" (lib/keep-building.mjs; NEXT §202): the yes file, its reader
// and writer, what is offered, and everything that ends one. Every id, device, time and percent
// here is invented; files are in a scratch folder of the test's own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSentStore } from '../lib/sent-store.mjs';
import { isLimitPush } from '../lib/limit-warnings.mjs';
import { NTFY } from '../lib/ntfy-note.mjs';
import {
  createKeepBuilding, readKeepFile, yesOf, isOn, textOf, offerFrom, sameOffer, startedBetween, runningNow, ceilingPush, isKeepPush, feedLine, checkKeep, keepText, isKeepLabel,
  END_WHY, KEEP_WORDS, KEEP_CEILING, KEEP_FROM, KEEP_MAX_MS, KEEP_LABEL_PREFIX, KEEP_FRESH_MS, KEEP_AHEAD_MS, KEEP_MAX_BYTES, KEEP_MAX_LIMITS, KEEP_FILE, KEEP_FOREIGN_GAP_MS, KEEP_STUCK, KEEP_STUCK_GAP_MS, KEEP_STUCK_AGAIN_MS, KEEP_LEDGER_MAX_BYTES, KEEP_TELL_TRIES, CLOCK_BACK_MS, KEEP_RESET_SLACK_MS
} from '../lib/keep-building.mjs';

// The one place the shared case file's hash is held. Its other copy is in the lead's repo,
// where the usage gate's test holds it to the same one: a change to either is a change to both.
const CASES_SHA256 = 'a76789c626594aa32de2e961f857bd9b76f26c517c3eadf7ea65a84f4b34cebb';
const CASES_PATH = new URL('./fixtures/keep-building-cases.json', import.meta.url);
const CASES_BYTES = readFileSync(CASES_PATH);
const CASES = JSON.parse(CASES_BYTES.toString('utf8'));

const MIN = 60e3, HOUR = 3600e3;
const NOW = CASES.now;
const ALL = 'Weekly \u00b7 all models';
const MODEL = 'Weekly \u00b7 Fable';
const DEVICE = 'dev-invented-0001';
const OTHER_ID = 'feedfacefeedface';
// Until nothing any instance made here started is still being written: by the module's own
// word (idle), never by a clock, which a busy Mac outruns.
const made = [];
const flush = async () => { for (let i = 0; i < 2; i++) { for (const k of made) await k.idle(); await new Promise(r => setImmediate(r)); } };
const iso = ms => new Date(ms).toISOString();
const reading = (t, pcts, reset = NOW + 30 * HOUR) => ({ t, limits: [{ label: 'Current session', pct: 12, resetsAt: iso(t + HOUR) }, ...Object.entries(pcts).map(([label, pct]) => ({ label, pct, resetsAt: reset === null ? null : iso(reset) }))] });
const plain = (over = {}) => ({ v: 1, id: OTHER_ID, device: DEVICE, at: NOW - HOUR, until: NOW + 5 * HOUR, ceiling: 98, limits: [{ label: ALL, from: 93 }], ended: null, ...over });

function rig({ row = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'keep-building-'));
  chmodSync(dir, 0o700);
  let n = 0;
  // `pageAnswer`: what the alert answers (sendAlert's `{ sent }`; a function is called, and may throw or wait).
  const r = { dir, path: join(dir, KEEP_FILE), t: NOW, row, approver: true, reading: reading(NOW - MIN, { [ALL]: 93 }), panel: null, logs: [], feed: [], told: [], pushed: [], paged: [], tellStatus: 'made', reached: 1, pageAnswer: undefined };
  r.ledger = createSentStore(join(dir, 'ledger.json'), { maxBytes: KEEP_LEDGER_MAX_BYTES });
  r.make = () => made[made.push(createKeepBuilding(r.opts())) - 1];
  r.opts = () => ({
    path: r.path, ledger: r.ledger, enabled: () => r.row, approver: () => r.approver, reading: () => r.reading, sessions: () => r.panel,
    feed: l => r.feed.push(l), tell: async f => { r.told.push(f); return { status: r.tellStatus }; }, push: async b => { r.pushed.push(b); return { reached: r.reached }; }, page: async p => { r.paged.push(p); return typeof r.pageAnswer === 'function' ? r.pageAnswer() : r.pageAnswer; },
    now: () => r.t, log: l => r.logs.push(l), newId: () => `00000000000000a${(n++).toString(16)}`.slice(-16)
  });
  r.keep = r.make();
  r.grant = async (over = {}) => { const o = offerFrom(r.reading, r.t); return r.keep.grant({ device: DEVICE, by: 'Kitchen iPhone', until: o.until, limits: (o.limits ?? []).map(l => ({ label: l.label, from: l.from })), ...over }); };
  r.file = () => readKeepFile(r.path);
  r.plant = (value, mode = 0o600) => { writeFileSync(r.path, typeof value === 'string' ? value : `${JSON.stringify(value)}\n`, { mode }); chmodSync(r.path, mode); };
  r.done = () => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  return r;
}
const scenario = (name, fn, opts) => test(name, async () => { const r = rig(opts); try { await fn(r); } finally { r.done(); } });

// ---- the shared case file ----

test('the case file is the shared one, byte for byte', () => {
  assert.equal(createHash('sha256').update(CASES_BYTES).digest('hex'), CASES_SHA256);
  assert.deepEqual([CASES.ceiling, CASES.max_ms], [KEEP_CEILING, KEEP_MAX_MS]);
  assert.equal(CASES.cases.length, 61);
  assert.equal(CASES.cases.filter(c => c.on).length, 14);
  assert.equal(new Set(CASES.cases.map(c => c.name)).size, CASES.cases.length);
});

test('every yes the gate takes reads as on here, and every other case as not on (but those only a text can tell apart)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keep-cases-'));
  try {
    const path = join(dir, KEEP_FILE);
    let good = 0, bad = 0, textOnly = 0;
    for (const c of CASES.cases) {
      writeFileSync(path, c.text, { mode: 0o600 });
      const f = readKeepFile(path);
      assert.deepEqual([f.state, f.why], ['read', null], c.name);
      const on = isOn(f.yes, CASES.now);
      if (c.on) { good += 1; assert.equal(on, true, `the gate takes it, so this server must see it: ${c.name}`); continue; }
      if (c.text_only) { textOnly += 1; assert.equal(on, true, `JSON.parse can't tell it from a good one, so it reads as on, the safe side: ${c.name}`); continue; }
      bad += 1;
      assert.equal(on, false, c.name);
    }
    assert.deepEqual([good, bad, textOnly], [14, 39, 8]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// What the reader must take because the gate does (Ultron's rule, 12-24): its own tests of the
// shapes, apart from the case file's.
test('the reader takes every shape of a good yes: three limits, short and long devices, any spacing, escaped keys, a model\'s own limit', () => {
  const on = text => { let v; try { v = yesOf(JSON.parse(text)); } catch { v = null; } return isOn(v, NOW); };
  const base = plain();
  assert.equal(on(JSON.stringify(base)), true);
  assert.equal(on(JSON.stringify({ ...base, limits: [{ label: ALL, from: 90 }, { label: MODEL, from: 97 }, { label: 'Weekly \u00b7 Opus', from: 95 }] })), true);
  assert.equal(on(JSON.stringify({ ...base, limits: [{ label: 'Weekly \u00b7 Opus', from: 91 }] })), true);
  assert.equal(on(JSON.stringify({ ...base, limits: [{ label: 'Weekly', from: 91 }] })), true, 'the prefix alone');
  assert.equal(on(JSON.stringify({ ...base, limits: [{ label: `Weekly ${'a'.repeat(33)}`, from: 91 }] })), true, '40 characters');
  assert.equal(on(JSON.stringify({ ...base, limits: [{ label: `Weekly ${'a'.repeat(34)}`, from: 91 }] })), false, '41');
  for (const device of ['d', '_', '-', 'A'.repeat(64), '0123456789abcdef']) assert.equal(on(JSON.stringify({ ...base, device })), true, device);
  assert.equal(on(JSON.stringify({ ...base, device: 'A'.repeat(65) })), false);
  assert.equal(on(`\r\n${JSON.stringify(base, null, '\t').replace(/\n/g, '\r\n')}\r\n`), true, 'tabs and CRLF');
  assert.equal(on(`  ${JSON.stringify(base, null, 4)}   `), true);
  assert.equal(on(JSON.stringify(base).replace('"v"', '"\\u0076"').replace('"until"', '"\\u0075ntil"').replace('"label"', '"l\\u0061bel"')), true, 'keys written with escapes');
  assert.equal(on(JSON.stringify(base).replace('\u00b7', '\\u00b7')), true, 'the dot escaped');
  assert.equal(on(JSON.stringify(Object.fromEntries(Object.entries(base).reverse()))), true, 'any key order');
  assert.equal(on(JSON.stringify({ ...base, at: NOW, until: NOW + 1 })), true);
  assert.equal(on(JSON.stringify({ ...base, at: NOW - KEEP_MAX_MS + 1, until: NOW + 1 })), true, 'exactly 24 hours');
  // And nothing of another kind.
  for (const bad of [{ at: NOW + 1 }, { until: NOW }, { ceiling: 99 }, { v: 2 }, { id: 'xyz' }, { ended: false }, { ended: { at: NOW, why: 'owner' } }, { limits: [] }, { limits: [{ label: 'Current session', from: 93 }] }, { limits: [{ label: ALL, from: 98 }] }, { limits: [{ label: ALL, from: 89 }] }, { limits: [{ label: ALL, from: 93 }, { label: ALL, from: 94 }] }, { extra: 1 }]) assert.equal(on(JSON.stringify({ ...base, ...bad })), false, JSON.stringify(bad));
});

test('an ended yes is a record with a reason of the fixed list, and never on', () => {
  for (const why of Object.keys(END_WHY)) {
    const v = yesOf(plain({ ended: { at: NOW, why } }));
    assert.deepEqual(v.ended, { at: NOW, why });
    assert.equal(isOn(v, NOW), false);
  }
  for (const ended of [{ at: NOW, why: 'because' }, { at: NOW }, { at: NOW - 2 * HOUR, why: 'owner' }, { at: '1', why: 'owner' }, { at: NOW, why: 'owner', by: 'x' }, {}, [], 'owner', 0, true]) assert.equal(yesOf(plain({ ended })), null, JSON.stringify(ended));
  assert.deepEqual(Object.keys(END_WHY), ['reset', 'day', 'refill', 'owner', 'switch', 'device', 'clock', 'file', 'foreign']);
  assert.ok(Object.isFrozen(END_WHY) && Object.isFrozen(KEEP_WORDS));
});

test("the owner's three picks are one constant each, and the gate's numbers beside them", () => {
  assert.deepEqual([KEEP_LABEL_PREFIX, KEEP_CEILING, KEEP_MAX_MS], ['Weekly', 98, 24 * HOUR]);
  assert.deepEqual([KEEP_FROM, KEEP_FRESH_MS, KEEP_AHEAD_MS, KEEP_MAX_LIMITS, KEEP_MAX_BYTES, KEEP_FILE], [90, 6 * MIN, 2 * MIN, 3, 2048, 'keep-building.json']);
  assert.equal(isKeepLabel(ALL), true);
  for (const label of ['Current session', 'weekly \u00b7 all models', ' Weekly', 'Weekly\n', 'Weekly "x"', 'Weekly \u2022 all', '', null, 7]) assert.equal(isKeepLabel(label), false, String(label));
});

// ---- the file ----

scenario('a file that is no plain file of the owner\'s alone is seen for what it is', r => {
  assert.deepEqual(r.file(), { state: 'none', why: null, yes: null });
  r.plant(plain());
  assert.deepEqual([r.file().state, r.file().why, r.file().yes.id], ['read', null, OTHER_ID]);
  for (const mode of [0o640, 0o604, 0o660, 0o666, 0o644]) { chmodSync(r.path, mode); assert.equal(r.file().why, 'others may read or write it', mode.toString(8)); }
  chmodSync(r.path, 0o600);
  linkSync(r.path, join(r.dir, 'second-name'));
  assert.equal(r.file().why, 'it has a second name');
  rmSync(join(r.dir, 'second-name'));
  assert.equal(readKeepFile(r.path, { uid: process.getuid() + 1 }).why, "another user's");
  r.plant('x'.repeat(KEEP_MAX_BYTES + 1));
  assert.deepEqual(r.file(), { state: 'odd', why: 'too long', yes: null });
  r.plant(`${JSON.stringify(plain())}${' '.repeat(KEEP_MAX_BYTES - Buffer.byteLength(JSON.stringify(plain())))}`);
  assert.equal(statSync(r.path).size, KEEP_MAX_BYTES);
  assert.equal(isOn(r.file().yes, NOW), true, 'at the limit');
  rmSync(r.path);
  writeFileSync(join(r.dir, 'real'), `${JSON.stringify(plain())}\n`, { mode: 0o600 });
  symlinkSync(join(r.dir, 'real'), r.path);
  assert.deepEqual([r.file().state, r.file().yes], ['odd', null], 'a link is never followed');
  rmSync(r.path);
  mkdirSync(r.path);
  assert.deepEqual([r.file().state, r.file().yes], ['odd', null]);
});

// ---- what is offered ----

test('an offer is the weekly limits from 90% and under 98%, from a reading at most 6 minutes old, and ends at the reset or after 24 hours', () => {
  const reset = NOW + 30 * HOUR;
  assert.deepEqual(offerFrom(reading(NOW - MIN, { [ALL]: 93 }), NOW), { ok: true, until: NOW + KEEP_MAX_MS, cap: 'day', limits: [{ label: ALL, from: 93, reset }] });
  assert.deepEqual(offerFrom(reading(NOW - MIN, { [ALL]: 93 }, NOW + 5 * HOUR), NOW), { ok: true, until: NOW + 5 * HOUR, cap: 'reset', limits: [{ label: ALL, from: 93, reset: NOW + 5 * HOUR }] });
  assert.deepEqual(offerFrom(reading(NOW - MIN, { [ALL]: 93 }, NOW + KEEP_MAX_MS), NOW).cap, 'reset', 'a reset exactly a day off is the reset');
  // Each edge by itself.
  for (const [pct, code] of [[89, 'under'], [90, null], [97, null], [98, 'ceiling'], [100, 'ceiling'], [93.5, 'under'], ['93', 'under'], [null, 'under']]) {
    const o = offerFrom(reading(NOW - MIN, { [ALL]: pct }), NOW);
    assert.deepEqual([o.ok, o.code ?? null], [code === null, code], String(pct));
  }
  assert.equal(offerFrom(reading(NOW - KEEP_FRESH_MS, { [ALL]: 93 }), NOW).ok, true);
  assert.deepEqual(offerFrom(reading(NOW - KEEP_FRESH_MS - 1, { [ALL]: 93 }), NOW), { ok: false, code: 'old' });
  assert.equal(offerFrom(reading(NOW + KEEP_AHEAD_MS, { [ALL]: 93 }), NOW).ok, true);
  assert.deepEqual(offerFrom(reading(NOW + KEEP_AHEAD_MS + 1, { [ALL]: 93 }), NOW), { ok: false, code: 'old' });
  for (const none of [null, undefined, {}, { t: NOW }, { t: 'x', limits: [] }, []]) assert.deepEqual(offerFrom(none, NOW), { ok: false, code: 'unread' });
  // The session and anything not weekly are never in it, whatever they read.
  const mixed = { t: NOW, limits: [{ label: 'Current session', pct: 95, resetsAt: iso(reset) }, { label: 'Monthly \u00b7 all models', pct: 95, resetsAt: iso(reset) }, { label: MODEL, pct: 91, resetsAt: iso(reset) }, { label: ALL, pct: 99, resetsAt: iso(reset) }] };
  assert.deepEqual(offerFrom(mixed, NOW).limits, [{ label: MODEL, from: 91, reset }]);
  // No reset known, or one that has passed: no yes may outlast it, so none.
  assert.deepEqual(offerFrom(reading(NOW, { [ALL]: 93 }, null), NOW), { ok: false, code: 'no-reset' });
  assert.deepEqual(offerFrom(reading(NOW, { [ALL]: 93 }, NOW), NOW), { ok: false, code: 'no-reset' });
  // A label twice says nothing about it.
  const twice = reading(NOW, { [ALL]: 93 }); twice.limits.push({ ...twice.limits[1], pct: 50 });
  assert.deepEqual(offerFrom(twice, NOW), { ok: false, code: 'under' });
  // The nearest reset of several, and three at most.
  const many = { t: NOW, limits: [['a', 9], ['b', 4], ['c', 7], ['d', 2]].map(([x, h]) => ({ label: `Weekly \u00b7 ${x}`, pct: 91, resetsAt: iso(NOW + h * HOUR) })) };
  const o = offerFrom(many, NOW);
  assert.deepEqual([o.limits.length, o.until, o.cap], [3, NOW + 4 * HOUR, 'reset']);
  assert.equal(sameOffer(o.limits, o.limits.map(l => ({ ...l, reset: l.reset + KEEP_RESET_SLACK_MS }))), true);
  assert.equal(sameOffer(o.limits, o.limits.map(l => ({ ...l, reset: l.reset + KEEP_RESET_SLACK_MS + 1 }))), false);
  assert.equal(sameOffer(o.limits, o.limits.map(l => ({ ...l, from: l.from + 1 }))), false);
  assert.equal(sameOffer(o.limits, o.limits.slice(0, 2)), false);
  assert.equal(sameOffer(o.limits, [...o.limits].reverse()), false);
  assert.equal(sameOffer(o.limits, null), false);
});

// ---- the yes ----

scenario('a yes is written only by grant, with every field from the server, in the one text the gate reads', async r => {
  assert.equal(r.keep.look(), 'off');
  assert.equal(existsSync(r.path), false);
  r.reading = reading(NOW - MIN, { [ALL]: 93, [MODEL]: 97 });
  const g = await r.grant();
  assert.equal(g.ok, true, JSON.stringify(g));
  const text = readFileSync(r.path, 'utf8');
  assert.equal(text, `{"v":1,"id":"00000000000000a0","device":"${DEVICE}","at":${NOW},"until":${NOW + KEEP_MAX_MS},"ceiling":98,"limits":[{"label":"${ALL}","from":93},{"label":"${MODEL}","from":97}],"ended":null}\n`);
  assert.match(text, /^\{"v":1,"id":"[0-9a-f]{16}","device":"[A-Za-z0-9_-]{1,64}","at":[1-9]\d{12},"until":[1-9]\d{12},"ceiling":98,"limits":\[\{"label":"Weekly[A-Za-z0-9 \u00b7()-]{0,34}","from":9[0-7]\}(?:,\{"label":"Weekly[A-Za-z0-9 \u00b7()-]{0,34}","from":9[0-7]\}){0,2}\],"ended":null\}\n$/);
  assert.equal(statSync(r.path).mode & 0o777, 0o600);
  assert.equal(statSync(r.path).nlink, 1);
  assert.ok(Buffer.byteLength(text) <= KEEP_MAX_BYTES);
  assert.deepEqual(readdirSync(r.dir).sort(), [KEEP_FILE, 'ledger.json'], 'no temp file left');
  assert.equal(r.keep.look(), 'on');
  assert.equal(isOn(r.file().yes, r.t), true);
  // The case file's own plain yes is this text, so what the writer makes is what the gate was tested on.
  const first = CASES.cases[0];
  assert.equal(textOf(yesOf(JSON.parse(first.text))), first.text);
  await flush();
  assert.equal(r.feed.length, 1);
  assert.match(r.feed[0], /^Keep building is on until \w{3} \d{1,2}:\d\d [AP]M, or 98% of the week: turned on with Face ID on Kitchen iPhone\. Agent starts need no usage card until then\.$/);
  assert.deepEqual(r.told, [{ kind: 'on', id: '00000000000000a0', at: NOW, until: NOW + KEEP_MAX_MS, device: DEVICE, pcts: [93, 97] }]);
  // A second one while it is on is refused.
  const twice = await r.grant();
  assert.deepEqual([twice.ok, twice.status, twice.error], [false, 409, KEEP_WORDS.on]);
});

scenario('grant takes nothing from its caller but to compare: another percent, label, count or end is refused, and nothing is written', async r => {
  const o = offerFrom(r.reading, r.t);
  const mine = [{ label: ALL, from: 93 }];
  const tries = [
    { limits: [{ label: ALL, from: 92 }] }, { limits: [{ label: ALL, from: 97 }] }, { limits: [{ label: MODEL, from: 93 }] }, { limits: [...mine, { label: MODEL, from: 93 }] }, { limits: [] }, { limits: null }, { limits: [null] },
    { until: o.until + 1 }, { until: r.t }, { until: r.t - 1 }, { until: r.t + KEEP_MAX_MS + 1 }, { until: 1.5 }, { until: String(o.until) }, { until: null },
    { device: 'has a space' }, { device: '' }, { device: 7 }
  ];
  for (const over of tries) {
    const g = await r.grant(over);
    assert.deepEqual([g.ok, g.status, g.error], [false, 409, KEEP_WORDS.stale], JSON.stringify(over));
  }
  // Past the reset as it reads now, though under 24 hours.
  r.reading = reading(NOW - MIN, { [ALL]: 93 }, NOW + 5 * HOUR);
  assert.equal((await r.grant({ until: NOW + 5 * HOUR + 1 })).error, KEEP_WORDS.stale);
  // An earlier end than the server's own is still an end the server would not outlast.
  assert.deepEqual([existsSync(r.path), r.keep.look(), r.told.length, r.feed.length], [false, 'off', 0, 0]);
  const g = await r.grant({ until: NOW + 5 * HOUR });
  assert.equal(g.ok, true);
});

scenario('the end written is the one the challenge fixed, though Face ID took a while, and the limits written are the server\'s own', async r => {
  const fixed = offerFrom(r.reading, r.t).until;
  r.t += 20e3;
  // What the caller hands over is compared and no more: its extra fields reach no file.
  const g = await r.grant({ until: fixed, limits: [{ from: 93, label: ALL, reset: 1, note: 'x' }] });
  assert.equal(g.ok, true, JSON.stringify(g));
  assert.equal(readFileSync(r.path, 'utf8'), `{"v":1,"id":"00000000000000a0","device":"${DEVICE}","at":${NOW + 20e3},"until":${NOW + KEEP_MAX_MS},"ceiling":98,"limits":[{"label":"${ALL}","from":93}],"ended":null}\n`);
  assert.ok(g.yes.until - g.yes.at < KEEP_MAX_MS, 'no yes lasts longer than the day the tap was asked for');
});

scenario('grant reads the reading at the allow: old, unread, under 90, at 98 or with no reset, and nothing is written', async r => {
  for (const [value, code] of [[reading(NOW - 7 * MIN, { [ALL]: 93 }), 'old'], [null, 'unread'], [reading(NOW, { [ALL]: 89 }), 'under'], [reading(NOW, { [ALL]: 98 }), 'ceiling'], [reading(NOW, { [ALL]: 93 }, null), 'no-reset']]) {
    r.reading = value;
    const g = await r.keep.grant({ device: DEVICE, until: NOW + HOUR, limits: [{ label: ALL, from: 93 }] });
    assert.deepEqual([g.ok, g.status, g.error], [false, 409, KEEP_WORDS[code]], code);
  }
  assert.equal(existsSync(r.path), false);
});

scenario('while its row is off nothing is offered and nothing is written', async r => {
  assert.deepEqual(r.keep.offer(NOW), { ok: false, code: 'off' });
  const g = await r.grant({ until: NOW + HOUR, limits: [{ label: ALL, from: 93 }] });
  assert.deepEqual([g.ok, g.status, g.error], [false, 409, KEEP_WORDS.off]);
  const v = r.keep.view();
  assert.deepEqual([v.row, v.offer, v.on, v.ended], ['off', null, null, null]);
  assert.deepEqual([existsSync(r.path), existsSync(join(r.dir, 'ledger.json'))], [false, false]);
}, { row: false });

scenario('a yes that can\'t be saved, or does not read back, is no yes', async r => {
  chmodSync(r.dir, 0o500);
  try {
    const g = await r.grant();
    assert.deepEqual([g.ok, g.status, g.error], [false, 507, KEEP_WORDS.unsaved]);
    assert.equal(r.keep.look(), 'off');
  } finally { chmodSync(r.dir, 0o700); }
  assert.equal(existsSync(r.path), false);
  // The ledger can't be written: nothing on disk either.
  const real = r.ledger.write;
  r.ledger.write = async () => { throw Object.assign(new Error('full'), { code: 'ENOSPC' }); };
  const g = await r.grant();
  assert.deepEqual([g.ok, g.status], [false, 507]);
  assert.equal(existsSync(r.path), false);
  r.ledger.write = real;
  assert.equal((await r.grant()).ok, true);
});

// ---- what ends it ----

const ended = r => { const f = r.file(); return f.yes?.ended ?? f.state; };

scenario('it ends at its own time: the reset as read at the tap, or 24 hours', async r => {
  r.reading = reading(NOW - MIN, { [ALL]: 93 }, NOW + 5 * HOUR);
  await r.grant();
  r.t = NOW + 5 * HOUR - 1;
  r.reading = reading(r.t, { [ALL]: 95 }, NOW + 5 * HOUR);
  assert.equal(r.keep.look(), 'on');
  r.t = NOW + 5 * HOUR;
  assert.equal(r.keep.look(), 'off');
  await flush();
  assert.deepEqual(ended(r), { at: NOW + 5 * HOUR, why: 'reset' });
  assert.match(r.feed[1], /^Keep building ended at \d{1,2}:\d\d [AP]M: the week reset\. The usage card is back\.$/);
  assert.deepEqual(r.told[1], { kind: 'ended', id: '00000000000000a0', at: NOW + 5 * HOUR, until: NOW + 5 * HOUR, why: 'reset', started: null });
  // The next one: a day, found late, ends at its own time.
  r.reading = reading(r.t, { [ALL]: 94 }, r.t + 40 * HOUR);
  const at = r.t;
  assert.equal((await r.grant()).ok, true);
  r.t = at + KEEP_MAX_MS + 3 * MIN;
  assert.equal(r.keep.look(), 'off');
  await flush();
  assert.deepEqual(ended(r), { at: at + KEEP_MAX_MS, why: 'day' });
});

scenario('a refill ends it: a covered limit read under its percent at the tap, in a reading since the tap', async r => {
  r.reading = reading(NOW - MIN, { [ALL]: 93, [MODEL]: 91 });
  await r.grant();
  // An older reading says nothing, nor the same percent, nor a limit it does not cover.
  r.t = NOW + 10 * MIN;
  r.reading = reading(NOW - 2 * MIN, { [ALL]: 50, [MODEL]: 50 });
  assert.equal(r.keep.look(), 'on');
  r.reading = reading(r.t, { [ALL]: 93, [MODEL]: 91, 'Weekly \u00b7 Opus': 3 });
  assert.equal(r.keep.look(), 'on');
  r.reading = reading(r.t, { [ALL]: 96 });
  assert.equal(r.keep.look(), 'on', 'a covered limit that is missing from a reading ends nothing');
  r.reading = reading(r.t, { [ALL]: 93, [MODEL]: 90 });
  assert.equal(r.keep.look(), 'off');
  await flush();
  assert.deepEqual(ended(r), { at: r.t, why: 'refill' });
  assert.equal(r.keep.view().ended.why, 'refill');
});

scenario('its row switched off, its device no longer approving, and a clock gone back each end it', async r => {
  await r.grant();
  r.row = false;
  assert.equal(r.keep.look(), 'off');
  await flush();
  assert.equal(ended(r).why, 'switch');
  r.row = true;
  r.t += MIN; r.reading = reading(r.t, { [ALL]: 93 });
  await r.grant();
  r.approver = null;
  assert.equal(r.keep.look(), 'on', 'not known is not no');
  r.approver = false;
  assert.equal(r.keep.look(), 'off');
  await flush();
  assert.equal(ended(r).why, 'device');
  r.approver = true;
  r.t += MIN; r.reading = reading(r.t, { [ALL]: 93 });
  await r.grant();
  const at = r.t;
  r.t = at + HOUR;
  assert.equal(r.keep.look(), 'on');
  r.t = at + HOUR - CLOCK_BACK_MS;
  assert.equal(r.keep.look(), 'on', 'a clock put right by five minutes is every Mac\'s');
  r.t = at + HOUR - CLOCK_BACK_MS - 1;
  assert.equal(r.keep.look(), 'off');
  await flush();
  assert.equal(ended(r).why, 'clock');
  // And one set before the tap itself.
  r.t = at + 2 * HOUR; r.reading = reading(r.t, { [ALL]: 93 });
  await r.grant();
  r.t -= 1;
  assert.equal(r.keep.look(), 'off');
  await flush();
  assert.equal(ended(r).why, 'clock');
});

scenario('Turn off ends it at once, by the id the page showed, and says so once', async r => {
  await r.grant();
  r.panel = { data: { agentWork: { runs: [{ direct: false, start: NOW + 1 }, { direct: false, start: NOW - 1 }, { direct: true, start: NOW + 2 }, { direct: false, start: NOW + 3 }] } } };
  assert.deepEqual(await r.keep.stop({ id: OTHER_ID }), { ok: false, status: 409, code: 'none', error: KEEP_WORDS.none });
  assert.equal(r.keep.look(), 'on');
  r.t += 10 * MIN;
  assert.deepEqual(await r.keep.stop({ id: '00000000000000a0', by: 'Old iPad' }), { ok: true });
  assert.deepEqual(ended(r), { at: r.t, why: 'owner' });
  assert.equal(r.keep.look(), 'off');
  assert.equal((await r.keep.stop({ id: '00000000000000a0' })).ok, false, 'once');
  await flush();
  assert.match(r.feed[1], /^Keep building ended at \d{1,2}:\d\d [AP]M: it was turned off on Old iPad\. The usage card is back\. 2 agents started while it was on\.$/);
  assert.equal(r.told[1].started, 2);
  assert.equal(r.keep.view().ended, null, 'his own tap needs no line');
  assert.equal(r.feed.length, 2);
});

scenario('its file gone, changed, opened to others or given a second name ends it', async r => {
  const again = async () => { r.t += MIN; r.reading = reading(r.t, { [ALL]: 93 }); const g = await r.grant(); assert.equal(g.ok, true, JSON.stringify(g)); return g.yes; };
  await again();
  rmSync(r.path);
  assert.equal(r.keep.look(), 'off');
  await flush();
  assert.equal(ended(r).why, 'file');
  for (const change of [y => ({ ...y, until: y.until + 1 }), y => ({ ...y, limits: [{ label: ALL, from: 90 }] }), y => ({ ...y, device: 'dev-invented-0002' }), y => ({ ...y, id: OTHER_ID }), y => ({ ...y, limits: [...y.limits, { label: MODEL, from: 93 }] })]) {
    const yes = await again();
    r.plant(change(yes));
    assert.equal(r.keep.look(), 'off');
    await flush();
    assert.equal(ended(r).why, 'file');
    assert.equal(r.keep.look(), 'off');
  }
  const yes = await again();
  chmodSync(r.path, 0o644);
  assert.equal(r.keep.look(), 'off');
  await flush();
  assert.equal(ended(r).why, 'file');
  assert.equal(statSync(r.path).mode & 0o777, 0o600, 'the end is a new file');
  await again();
  linkSync(r.path, join(r.dir, 'second-name'));
  assert.equal(r.keep.look(), 'off');
  await flush();
  assert.equal(ended(r).why, 'file');
  // The same yes in another spelling is still the yes this server gave.
  const kept = await again();
  r.plant(`\r\n${JSON.stringify(kept, null, '\t')}\r\n`);
  assert.equal(r.keep.look(), 'on');
  assert.ok(yes.id !== kept.id);
});

scenario('an end that can\'t be written is still an end, and is written at a later look', async r => {
  await r.grant();
  chmodSync(r.dir, 0o500);
  try {
    const off = await r.keep.stop({ id: '00000000000000a0' });
    assert.deepEqual(off, { ok: true, note: KEEP_WORDS.offUnsaved });
    assert.equal(r.keep.look(), 'off');
    assert.equal(isOn(r.file().yes, r.t), true, 'the file still says on: the gate goes by it until it can be changed');
    assert.equal((await r.keep.seen({ id: '00000000000000a0' })).status, 507);
    // That file may still count, so he is paged that the card may still be silenced (M1):
    // at once, on the page, and again each hour while it lasts, however many looks pass.
    await flush();
    const stuck = { message: KEEP_STUCK, ntfyTitle: NTFY.keepStuck };
    assert.deepEqual(r.paged, [stuck]);
    // Nobody is told "the usage card is back" while that is not so (N5).
    assert.deepEqual([r.feed.length, r.told.map(t => t.kind)], [1, ['on']]);
    assert.deepEqual(r.keep.view().stuck, { since: NOW });
    for (let i = 0; i < 5; i++) { r.t += 30e3; r.keep.look(); await flush(); }
    assert.deepEqual(r.paged, [stuck], 'once in the hour');
    r.t = NOW + KEEP_STUCK_GAP_MS - 1; r.keep.look(); await flush();
    assert.equal(r.paged.length, 1);
    r.t = NOW + KEEP_STUCK_GAP_MS; r.keep.look(); await flush();
    assert.deepEqual(r.paged, [stuck, stuck], 'again after an hour');
    assert.deepEqual(r.keep.view().stuck, { since: NOW });
    assert.equal(r.logs.filter(l => /still reads as on, so the usage card may stay silenced/.test(l)).length, 2);
    assert.deepEqual([r.feed.length, r.told.length], [1, 1], 'still not said, an hour on');
  } finally { chmodSync(r.dir, 0o700); }
  assert.equal(r.keep.look(), 'off');
  await flush();
  assert.deepEqual(ended(r), { at: NOW, why: 'owner' });
  // Said now that it is so, once, with the time it ended for this server.
  assert.match(r.feed[1], /^Keep building ended at \d{1,2}:\d\d [AP]M: it was turned off\. The usage card is back\.$/);
  assert.deepEqual(r.told[1], { kind: 'ended', id: '00000000000000a0', at: NOW, until: NOW + KEEP_MAX_MS, why: 'owner', started: null });
  // The ledger shared the folder, so it could not be written either: it was, at this look.
  assert.deepEqual([(await r.ledger.read()).given, (await r.ledger.read()).over], [null, null]);
  // Written now: nothing is stuck, the page says so no longer, and no later hour pages again.
  assert.equal(r.keep.view().stuck, null);
  assert.ok(r.logs.some(l => /is gone, reads ended or no longer counts; the usage card is back/.test(l)));
  r.t += 2 * KEEP_STUCK_GAP_MS; r.keep.look(); await flush();
  assert.equal(r.paged.length, 2, 'its own file is never paged as another\'s, and nothing after it was written');
  assert.deepEqual([r.feed.length, r.told.length], [2, 2]);
  // The words (N1): it may still count, and what this server could not remove a plain rm may
  // not either, so the alert points at the steps and stays short.
  assert.match(KEEP_STUCK, /so agent starts may still raise no usage card\./);
  assert.match(KEEP_STUCK, /remove ~\/\.local\/state\/jarvis-os\/keep-building\.json at the Mac mini; if it won't go, unlock it first \(README, "An end that can't be saved"\)\.$/);
  assert.ok(KEEP_STUCK.length < 340);
  assert.match(readFileSync(new URL('../../README.md', import.meta.url), 'utf8'), /\*\*An end that can't be saved\.\*\*[^]{0,2400}chmod 700 ~\/\.local\/state\/jarvis-os[^]{0,400}chflags nouchg[^]{0,200}chmod -N/);
});

scenario('a yes that can\'t be ended stops being told once the file is gone, or no longer counts by its own time', async r => {
  await r.grant();
  chmodSync(r.dir, 0o500);
  try {
    await r.keep.stop({ id: '00000000000000a0' });
    await flush();
    assert.equal(r.paged.length, 1);
    // Its own time runs out: the gate takes it no longer, so nothing is silenced.
    r.t = NOW + KEEP_MAX_MS; r.keep.look(); await flush();
    assert.equal(r.keep.view().stuck, null);
    r.t += KEEP_STUCK_GAP_MS; r.keep.look(); await flush();
    assert.equal(r.paged.length, 1);
  } finally { chmodSync(r.dir, 0o700); }
  // Removed by hand at the Mac mini, as the alert says.
  const again = rig();
  try {
    await again.grant();
    chmodSync(again.dir, 0o500);
    await again.keep.stop({ id: '00000000000000a0' });
    await flush();
    assert.deepEqual(again.keep.view().stuck, { since: NOW });
    chmodSync(again.dir, 0o700);
    rmSync(again.path);
    chmodSync(again.dir, 0o500);
    again.t += 30e3; again.keep.look(); await flush();
    assert.equal(again.keep.view().stuck, null);
    again.t += KEEP_STUCK_GAP_MS; again.keep.look(); await flush();
    assert.equal(again.paged.length, 1);
  } finally { chmodSync(again.dir, 0o700); again.done(); }
});

scenario('a new yes given once the folder can be written again leaves nothing stuck', async r => {
  await r.grant();
  chmodSync(r.dir, 0o500);
  try {
    await r.keep.stop({ id: '00000000000000a0' });
    await flush();
    assert.deepEqual(r.keep.current().ended, { at: NOW, why: 'owner' });
  } finally { chmodSync(r.dir, 0o700); }
  // No look in between: the tap is the first thing that happens. It gives nothing while the
  // old one's end is not on disk, and its look puts that end there; the next tap gives.
  const early = await r.grant();
  assert.deepEqual([early.ok, early.status, early.error], [false, 507, KEEP_WORDS.unsaved]);
  await flush();
  assert.deepEqual(ended(r), { at: NOW, why: 'owner' });
  const g = await r.grant();
  assert.equal(g.ok, true, JSON.stringify(g));
  await flush();
  const v = r.keep.view();
  assert.deepEqual([v.on?.id, v.stuck], ['00000000000000a1', null]);
  assert.equal(isOn(r.file().yes, r.t), true);
  // The old one's end was said once on disk, and its own file is not paged as one this
  // server did not write.
  assert.deepEqual(r.told.map(t => [t.kind, t.id]), [['on', '00000000000000a0'], ['ended', '00000000000000a0'], ['on', '00000000000000a1']]);
  assert.deepEqual(r.paged.map(p => p.ntfyTitle), [NTFY.keepStuck]);
  assert.deepEqual([(await r.ledger.read()).given.id, (await r.ledger.read()).over], ['00000000000000a1', null]);
});

// A rig whose ledger is in a folder of its own, as on the server (server/data beside the
// state folder), so that the file's folder can be closed and the ledger still written.
const apart = fn => async r => {
  const data = mkdtempSync(join(tmpdir(), 'keep-ledger-'));
  r.ledger = createSentStore(join(data, 'ledger.json'), { maxBytes: KEEP_LEDGER_MAX_BYTES });
  r.keep = r.make();
  try { await fn(r); } finally { chmodSync(r.dir, 0o700); rmSync(data, { recursive: true, force: true }); }
};
const stuckPages = r => r.paged.filter(p => p.ntfyTitle === NTFY.keepStuck).length;

scenario('a file that comes and goes has him paged once in ten minutes, not at each return (N2)', async r => {
  assert.equal(KEEP_STUCK_AGAIN_MS, 10 * MIN);
  await r.keep.load();
  // One spell: a file nobody gave that can't be ended, then removed by hand.
  const comes = async (until = r.t + HOUR) => { r.plant(plain({ at: r.t - 1, until })); chmodSync(r.dir, 0o500); r.keep.look(); await flush(); assert.deepEqual(r.keep.view().stuck, { since: r.t }); };
  const goes = async () => { chmodSync(r.dir, 0o700); rmSync(r.path); r.keep.look(); await flush(); assert.equal(r.keep.view().stuck, null); };
  try {
    await comes(); await goes();
    assert.equal(stuckPages(r), 1);
    for (const min of [1, 2, 5, 9]) { r.t = NOW + min * MIN; await comes(); await goes(); }
    r.t = NOW + KEEP_STUCK_AGAIN_MS - 1; await comes(); await goes();
    assert.equal(stuckPages(r), 1, 'six spells in ten minutes, one alert');
    r.t = NOW + KEEP_STUCK_AGAIN_MS; await comes(); await goes();
    assert.equal(stuckPages(r), 2, 'ten minutes after the last one');
    // A spell that began unsaid and stays is said as soon as the ten minutes are over, not an hour on...
    const last = r.t;
    r.t = last + MIN; await comes(r.t + 3 * HOUR);
    const began = r.t;
    for (r.t += 30e3; r.t < last + KEEP_STUCK_AGAIN_MS; r.t += 30e3) { r.keep.look(); await flush(); }
    assert.equal(stuckPages(r), 2);
    r.t = last + KEEP_STUCK_AGAIN_MS; r.keep.look(); await flush();
    assert.equal(stuckPages(r), 3);
    assert.deepEqual(r.keep.view().stuck, { since: began });
    // ...and from then hourly, as any spell that was told.
    r.t += KEEP_STUCK_AGAIN_MS; r.keep.look(); await flush();
    r.t = last + KEEP_STUCK_AGAIN_MS + KEEP_STUCK_GAP_MS - 1; r.keep.look(); await flush();
    assert.equal(stuckPages(r), 3);
    r.t += 1; r.keep.look(); await flush();
    assert.equal(stuckPages(r), 4);
  } finally { chmodSync(r.dir, 0o700); }
});

scenario('an alert that reached nothing is tried again at the next pass, then less often, and never two at a time (N4)', async r => {
  await r.grant();
  chmodSync(r.dir, 0o500);
  try {
    r.pageAnswer = { sent: false };
    await r.keep.stop({ id: '00000000000000a0' });
    await flush();
    assert.equal(r.paged.length, 1);
    // Looks of an open page in between are no tries.
    for (const s of [1, 10, 29]) { r.t = NOW + s * 1e3; r.keep.look(); await flush(); }
    assert.equal(r.paged.length, 1);
    // The tries: after 30 s, then 60, 120, 240, 480, then every 600 at most; one that throws is the same.
    const tries = [30, 90, 210, 450, 930, 1530, 2130];
    r.pageAnswer = () => { throw new Error('down'); };
    for (const s of tries) {
      const before = r.paged.length;
      r.t = NOW + s * 1e3 - 1; r.keep.look(); await flush();
      assert.equal(r.paged.length, before, `not before ${s} s`);
      r.t = NOW + s * 1e3; r.keep.look(); await flush();
      assert.equal(r.paged.length, before + 1, `at ${s} s`);
    }
    assert.equal(r.logs.filter(l => /that alert reached nothing/.test(l)).length, 1, 'said once in the log');
    assert.deepEqual(r.keep.view().stuck, { since: NOW }, 'the page shows it all the while');
    // One that goes out counts: nothing for an hour from it, then the hourly one. A plain answer counts as out.
    const out = NOW + (2130 + 600) * 1e3;
    r.pageAnswer = { sent: true };
    r.t = out; r.keep.look(); await flush();
    const sent = r.paged.length;
    assert.equal(sent, tries.length + 2);
    for (const ms of [30e3, 10 * MIN, KEEP_STUCK_GAP_MS - 1]) { r.t = out + ms; r.keep.look(); await flush(); }
    assert.equal(r.paged.length, sent);
    // While one is on its way no second is started, for as long as a send may take.
    let arrive;
    r.pageAnswer = () => new Promise(ok => { arrive = ok; });
    r.t = out + KEEP_STUCK_GAP_MS; r.keep.look(); await flush();
    assert.equal(r.paged.length, sent + 1);
    r.t += KEEP_STUCK_AGAIN_MS - 1; r.keep.look(); await flush();
    assert.equal(r.paged.length, sent + 1);
    arrive({ sent: false });
    await flush();
    // That one failed, and the first after a failure waits one pass again.
    r.t += 30e3 - 1; r.keep.look(); await flush();
    assert.equal(r.paged.length, sent + 1);
    r.pageAnswer = undefined;
    r.t += 1; r.keep.look(); await flush();
    assert.equal(r.paged.length, sent + 2);
    // A post that may have gone counts as out: a second try would double it.
    r.pageAnswer = { sent: false, maybe: true };
    r.t += KEEP_STUCK_GAP_MS; r.keep.look(); await flush();
    for (const ms of [30e3, 60e3, 10 * MIN]) { r.t += ms; r.keep.look(); await flush(); }
    assert.equal(r.paged.length, sent + 3);
  } finally { chmodSync(r.dir, 0o700); }
});

scenario('an alert that never answers counts as missed after ten minutes, and silences none after it (L2)', async r => {
  await r.grant();
  chmodSync(r.dir, 0o500);
  try {
    const answers = [];
    r.pageAnswer = () => new Promise(ok => { answers.push(ok); });
    await r.keep.stop({ id: '00000000000000a0' });
    await flush();
    assert.equal(r.paged.length, 1);
    r.t = NOW + KEEP_STUCK_AGAIN_MS - 1; r.keep.look(); await flush();
    assert.equal(r.paged.length, 1, 'it may still be on its way');
    r.t = NOW + KEEP_STUCK_AGAIN_MS; r.keep.look(); await flush();
    assert.equal(r.paged.length, 2);
    assert.equal(r.logs.filter(l => /that alert reached nothing/.test(l)).length, 1);
    r.keep.look(); await flush();
    assert.equal(r.paged.length, 2, 'the second is on its way now');
    // The first one's failure, come late, was counted already: it neither frees nor delays the second.
    answers[0]({ sent: false });
    await flush();
    r.t += KEEP_STUCK_AGAIN_MS - 1; r.keep.look(); await flush();
    assert.equal(r.paged.length, 2);
    // The second fails in its time: the third is the third try, so it waits a minute.
    answers[1]({ sent: false });
    await flush();
    const failed = r.t;
    r.t = failed + 60e3 - 1; r.keep.look(); await flush();
    assert.equal(r.paged.length, 2);
    r.t = failed + 60e3; r.keep.look(); await flush();
    assert.equal(r.paged.length, 3);
    // Given up as well, and then it went out after all: that is an alert that went out.
    r.t += KEEP_STUCK_AGAIN_MS; r.keep.look(); await flush();
    assert.equal(r.paged.length, 4);
    const third = r.t - KEEP_STUCK_AGAIN_MS;
    answers[2]({ sent: true });
    answers[3]({ sent: false });
    await flush();
    r.t = third + KEEP_STUCK_GAP_MS - 1; r.keep.look(); await flush();
    assert.equal(r.paged.length, 4, 'an hour from the one that went out');
    r.t += 1; r.keep.look(); await flush();
    assert.equal(r.paged.length, 5);
  } finally { chmodSync(r.dir, 0o700); }
});

scenario('the page of a file nobody gave is tried again until it goes out, with the same waits (L3)', async r => {
  await r.keep.load();
  const foreign = () => r.paged.filter(p => p.ntfyTitle === NTFY.keepForeign);
  r.pageAnswer = () => { throw new Error('down'); };
  r.plant(plain());
  r.keep.look(); await flush();
  assert.equal(foreign().length, 1);
  for (const s of [30, 90, 210]) {
    const before = foreign().length;
    r.t = NOW + s * 1e3 - 1; r.keep.look(); await flush();
    assert.equal(foreign().length, before, `not before ${s} s`);
    r.t = NOW + s * 1e3; r.keep.look(); await flush();
    assert.equal(foreign().length, before + 1, `at ${s} s`);
  }
  assert.equal(new Set(foreign().map(p => p.message)).size, 1, 'the same words, with the time it was found');
  assert.equal(r.logs.filter(l => /the alert of a file it did not write reached nothing/.test(l)).length, 1);
  // Another one meanwhile, inside the ten minutes: logged, and no alert more. The lead has one record.
  r.plant(plain({ at: r.t - 1, until: r.t + HOUR }));
  r.keep.look(); await flush();
  assert.deepEqual([foreign().length, r.told.length], [4, 1]);
  // One that goes out is the last, and also while a yes is on it is tried.
  assert.equal((await r.grant()).ok, true);
  r.pageAnswer = { sent: true };
  r.t = NOW + 450e3; assert.equal(r.keep.look(), 'on'); await flush();
  assert.equal(foreign().length, 5);
  for (const ms of [30e3, 5 * MIN]) { r.t = NOW + 450e3 + ms; r.keep.look(); await flush(); }
  assert.equal(foreign().length, 5);
  // The ten minutes run from the one that went out, not from the file it was about.
  await r.keep.stop({ id: '00000000000000a0' });
  for (const [ms, pages] of [[10 * MIN - 1, 5], [10 * MIN, 6]]) {
    r.t = NOW + 450e3 + ms;
    r.plant(plain({ at: r.t - 1, until: r.t + HOUR }));
    r.keep.look(); await flush();
    assert.deepEqual([ended(r).why, foreign().length], ['foreign', pages]);
  }
});

scenario('a second file nobody gave, come while the page of the first has no answer, still has its own (L3)', async r => {
  await r.keep.load();
  const answers = [];
  r.pageAnswer = () => new Promise(ok => { answers.push(ok); });
  r.plant(plain());
  r.keep.look(); await flush();
  r.t = NOW + 10 * MIN;
  r.plant(plain({ at: r.t - 1, until: r.t + HOUR }));
  r.keep.look(); await flush();
  assert.deepEqual([r.paged.length, r.paged[1].message], [2, r.paged[0].message], 'that look tried the first again, then found the second');
  answers[1]({ sent: true });
  await flush();
  r.t += 30e3; r.keep.look(); await flush();
  assert.equal(r.paged.length, 3, 'the first going out does not count for the second');
  assert.notEqual(r.paged[2].message, r.paged[0].message);
  answers[2]({ sent: true });
  await flush();
  r.t += HOUR; r.keep.look(); await flush();
  assert.equal(r.paged.length, 3);
});

// ---- an end is said once (L1) ----

const endsIn = r => [r.feed.filter(l => l.startsWith('Keep building ended')).length, r.told.filter(t => t.kind === 'ended').length];

scenario('a folder at its file\'s place silences no card, so the end is said while it can\'t be saved, and once (L1)', apart(async r => {
  await r.grant();
  rmSync(r.path);
  mkdirSync(join(r.path, 'inside'), { recursive: true });
  assert.equal(r.keep.look(), 'off');
  await flush();
  assert.deepEqual(endsIn(r), [1, 1]);
  assert.deepEqual([r.told.at(-1).why, stuckPages(r), r.keep.view().stuck], ['file', 0, null]);
  for (let i = 0; i < 3; i++) { r.t += 30e3; r.keep.look(); await flush(); }
  // A restart with the folder still there, and one after it has gone: not a word more.
  const next = r.make();
  await next.load();
  await flush();
  rmSync(r.path, { recursive: true });
  r.t += 30e3; next.look(); r.keep.look(); await flush();
  const last = r.make();
  await last.load();
  await flush();
  assert.deepEqual(endsIn(r), [1, 1]);
  assert.deepEqual(r.paged, []);
}));

scenario('a locked file whose own time is over silences no card: the end is said then, and once (L1)', apart(async r => {
  r.reading = reading(NOW - MIN, { [ALL]: 93 }, NOW + 5 * HOUR);
  await r.grant();
  chmodSync(r.dir, 0o500);
  r.t = NOW + HOUR;
  await r.keep.stop({ id: '00000000000000a0', by: 'Old iPad' });
  await flush();
  assert.deepEqual([...endsIn(r), stuckPages(r)], [0, 0, 1], 'it may still silence the card, so only the alert speaks');
  r.t = NOW + 5 * HOUR - 1; r.keep.look(); await flush();
  assert.deepEqual(endsIn(r), [0, 0]);
  r.t = NOW + 5 * HOUR; r.keep.look(); await flush();
  assert.deepEqual(endsIn(r), [1, 1]);
  assert.match(r.feed.at(-1), /it was turned off on Old iPad/);
  assert.deepEqual([r.told.at(-1).at, r.told.at(-1).why], [NOW + HOUR, 'owner'], 'the end it had, not the hour it could be said');
  // Then a restart with the file as it was, and at last the end on disk.
  const next = r.make();
  await next.load();
  await flush();
  chmodSync(r.dir, 0o700);
  r.t += 30e3; next.look(); await flush();
  assert.deepEqual(ended(r), { at: NOW + HOUR, why: 'owner' });
  assert.deepEqual([...endsIn(r), (await r.ledger.read()).unsaid], [1, 1, null]);
}));

scenario('a stuck file removed while the server is down: the next start says the end (L1)', apart(async r => {
  await r.grant();
  chmodSync(r.dir, 0o500);
  await r.keep.stop({ id: '00000000000000a0', by: 'Old iPad' });
  await flush();
  assert.deepEqual(endsIn(r), [0, 0]);
  chmodSync(r.dir, 0o700);
  rmSync(r.path);
  r.t = NOW + 10 * MIN;
  const next = r.make();
  await next.load();
  await flush();
  assert.deepEqual(endsIn(r), [1, 1]);
  assert.match(r.feed.at(-1), /^Keep building ended at \d{1,2}:\d\d [AP]M: it was turned off on Old iPad\. The usage card is back\.$/);
  assert.deepEqual([r.told.at(-1).at, r.told.at(-1).why], [NOW, 'owner']);
  const after = r.make();
  await after.load(); after.look();
  await flush();
  assert.deepEqual(endsIn(r), [1, 1], 'and the one after says nothing');
  assert.deepEqual([(await r.ledger.read()).given, (await r.ledger.read()).unsaid], [null, null]);
}));

scenario('with another file at its place at the start, that reads as on, the end waits until that one is gone (L1)', apart(async r => {
  await r.grant();
  chmodSync(r.dir, 0o500);
  await r.keep.stop({ id: '00000000000000a0' });
  await flush();
  chmodSync(r.dir, 0o700);
  r.plant(plain());
  chmodSync(r.dir, 0o500);
  const next = r.make();
  await next.load();
  await flush();
  assert.deepEqual(endsIn(r), [0, 0]);
  chmodSync(r.dir, 0o700);
  r.t += 30e3; next.look(); await flush();
  assert.deepEqual(endsIn(r), [1, 1]);
  assert.deepEqual(r.told.map(t => t.kind), ['on', 'foreign', 'ended']);
}));

scenario('an end the lead was not given yet is kept over a restart; the Feed, which had it, is not told again (L1)', async r => {
  await r.grant();
  await flush();
  r.tellStatus = 'held';
  await r.keep.stop({ id: '00000000000000a0' });
  await flush();
  assert.deepEqual((await r.ledger.read()).unsaid, { id: '00000000000000a0', at: NOW, until: NOW + KEEP_MAX_MS, why: 'owner', by: null, started: null, toFeed: false, toLead: true });
  r.tellStatus = 'made';
  const tries = r.told.length;
  const next = r.make();
  await next.load();
  await flush();
  assert.deepEqual([r.told.length, r.told.at(-1).kind, r.feed.length], [tries + 1, 'ended', 2]);
  assert.equal((await r.ledger.read()).unsaid, null);
  // A new yes owes no older end: after a restart that one would read as said of the new one.
  r.tellStatus = 'held';
  r.t += MIN; r.reading = reading(r.t, { [ALL]: 93 });
  r.keep = next;
  const second = (await r.grant()).yes.id;
  await next.stop({ id: second });
  await flush();
  r.t += MIN; r.reading = reading(r.t, { [ALL]: 93 });
  assert.equal((await r.grant()).ok, true);
  await flush();
  assert.equal((await r.ledger.read()).unsaid, null);
  r.tellStatus = 'made';
  const ends = endsIn(r)[1];
  const third = r.make();
  await third.load();
  await flush();
  assert.deepEqual([third.look(), endsIn(r)[1]], ['on', ends]);
});

scenario('what one end was told strikes nothing off a newer one, and the lead that has it is not told again (L1)', async r => {
  const lines = [];
  const slow = createKeepBuilding({ ...r.opts(), feed: l => new Promise(ok => { lines.push(ok); r.feed.push(l); }) });
  made.push(slow);
  r.keep = slow;
  await r.grant();
  await slow.stop({ id: '00000000000000a0' });
  await flush();
  const second = (await r.grant()).yes.id;
  await slow.stop({ id: second });
  await flush();
  const owes = async () => { const u = (await r.ledger.read()).unsaid; return u && [u.id, u.toFeed, u.toLead]; };
  assert.deepEqual(await owes(), [second, true, false]);
  // The Feed's lines, in order: on, over, on, over. The first end's comes through only now.
  assert.equal(lines.length, 4);
  lines[1]();
  await flush();
  assert.deepEqual(await owes(), [second, true, false], 'the second is still owed to the Feed');
  const told = r.told.length;
  const next = r.make();
  await next.load();
  await flush();
  assert.deepEqual([r.told.length, r.feed.length, await owes()], [told, 5, null]);
});

scenario('a ledger entry that is no end it could have written is never said (L1)', async r => {
  const good = { id: '00000000000000a0', at: NOW, until: NOW + HOUR, why: 'owner', by: 'Old iPad', started: 2, toFeed: true, toLead: true };
  const bad = [{ id: 'x' }, { id: 7 }, { at: '1' }, { at: 0 }, { until: null }, { until: -1 }, { why: 'because' }, { why: 'toString' }, { toFeed: 1, toLead: 'yes' }, { toFeed: false, toLead: false }];
  for (const unsaid of [...bad.map(b => ({ ...good, ...b })), 'ended', [good], 1, true]) {
    await r.ledger.write({ v: 1, given: null, ceiling: null, over: null, unsaid });
    await r.make().load();
    await flush();
    assert.deepEqual([r.feed, r.told], [[], []], JSON.stringify(unsaid));
  }
  // A name or a count that is none is left out; the end is said.
  for (const [i, odd] of [{ by: 'x'.repeat(101), started: -1 }, { by: 7, started: 1.5 }, { by: '', started: '2' }].entries()) {
    await r.ledger.write({ v: 1, given: null, ceiling: null, over: null, unsaid: { ...good, ...odd } });
    await r.make().load();
    await flush();
    assert.deepEqual([r.feed.length, r.told.length, r.told.at(-1).started], [i + 1, i + 1, null]);
    assert.match(r.feed.at(-1), /: it was turned off\. The usage card is back\.$/);
  }
});

// The server may stop at any moment. Each thing it does outside itself is two moments here,
// just before and just after; a run stops at the k-th, for every k until one runs through.
// Then the next start goes on from the ledger, the file, the Feed and the lead's events as
// that run left them. Those two answer as the real ones do: the Feed can be read, and an end
// told twice is one event (test/keep-building-routes.test.mjs has the real maker of events).
test('wherever the server stops while it ends a yes, the Feed and the lead hear of the end once (L1)', async () => {
  let ran = 0, stops = 0;
  for (const stuck of [false, true]) for (let k = 1; ; k++) {
    const r = rig();
    const data = mkdtempSync(join(tmpdir(), 'keep-ledger-'));
    const real = createSentStore(join(data, 'ledger.json'), { maxBytes: KEEP_LEDGER_MAX_BYTES });
    const world = { feed: [], lead: [] };
    let count = 0, on = false, dead = false, died;
    const death = new Promise(ok => { died = ok; });
    const forever = new Promise(() => {});
    const moment = async () => { if (dead) await forever; if (on && ++count === k) { dead = true; died(); await forever; } };
    const act = fn => async (...a) => { await moment(); const v = await fn(...a); await moment(); return v; };
    const opts = acts => ({
      ...r.opts(), ledger: { read: real.read, write: acts(real.write) },
      feed: acts(async l => { world.feed.push(l); }), inFeed: async (l, since) => since === NOW + MIN && world.feed.includes(l),
      tell: acts(async f => { if (f.kind !== 'ended' || !world.lead.some(x => x.kind === 'ended' && x.id === f.id)) world.lead.push(f); return { status: 'made' }; })
    });
    try {
      const first = createKeepBuilding(opts(act));
      const o = offerFrom(r.reading, r.t);
      const yes = (await first.grant({ device: DEVICE, until: o.until, limits: o.limits.map(l => ({ label: l.label, from: l.from })) })).yes;
      await first.idle();
      await new Promise(ok => setImmediate(ok));
      on = true;
      r.t = NOW + MIN;
      if (stuck) chmodSync(r.dir, 0o500);
      first.stop({ id: yes.id, by: 'Old iPad' }).catch(() => {});
      const through = async () => { for (let i = 0; i < 3; i++) { await first.idle(); await new Promise(ok => setImmediate(ok)); } };
      await Promise.race([death, through()]);
      if (stuck) {
        if (!dead) assert.deepEqual([world.feed.length, world.lead.length], [1, 1], 'only that it went on');
        // The server is down, or goes on, and somebody removes the file.
        chmodSync(r.dir, 0o700); rmSync(r.path, { force: true });
        if (!dead) { first.look(); await Promise.race([death, through()]); }
      }
      const stopped = dead;
      dead = true;
      ran += 1; if (stopped) stops += 1;
      for (let i = 0; i < 2; i++) {
        r.t += MIN;
        const next = createKeepBuilding(opts(fn => fn));
        made.push(next);
        await next.load();
        await flush();
        // Stopped before the ledger had the end: the yes is still on (its owner had no answer), or its file is gone.
        if (next.look() === 'on') { assert.equal(k, 1); break; }
        await flush();
      }
      const heard = [world.feed.filter(l => l.startsWith('Keep building ended')).length, world.lead.filter(f => f.kind === 'ended').length];
      assert.deepEqual(heard, k === 1 ? [0, 0] : [1, 1], `${stuck ? 'stuck, ' : ''}stopped at moment ${k}`);
      assert.deepEqual(r.paged.filter(p => p.ntfyTitle === NTFY.keepForeign), []);
      if (!stopped) break;
    } finally { chmodSync(r.dir, 0o700); r.done(); rmSync(data, { recursive: true, force: true }); }
    assert.ok(k < 60, 'a run gets through in the end');
  }
  assert.ok(stops >= 16 && ran === stops + 2, `${stops} stops in ${ran} runs`);
});

scenario('another file in its place is said as ended only once the end has written over it (N5)', async r => {
  await r.grant();
  r.plant(plain({ at: NOW - 1, until: NOW + 20 * HOUR }));
  chmodSync(r.dir, 0o500);
  try {
    assert.equal(r.keep.look(), 'off');
    await flush();
    assert.deepEqual([r.paged.map(p => p.ntfyTitle), r.told.map(t => t.kind), r.feed.length], [[NTFY.keepStuck], ['on'], 1]);
  } finally { chmodSync(r.dir, 0o700); }
  r.t += 30e3; r.keep.look(); await flush();
  assert.deepEqual([ended(r).why, r.file().yes.id], ['file', '00000000000000a0']);
  assert.deepEqual([r.paged.map(p => p.ntfyTitle), r.told.map(t => t.kind), r.feed.length], [[NTFY.keepStuck, NTFY.keepForeign], ['on', 'foreign', 'ended'], 2]);
});

scenario('the ledger hears of an end before the file does, and forgets the yes once the file has it (N3)', async r => {
  const writes = [];
  const real = r.ledger.write;
  r.ledger.write = async next => { writes.push({ given: next.given?.id ?? null, over: next.over, owes: next.unsaid === null ? null : [next.unsaid.toFeed, next.unsaid.toLead], fileOn: isOn(readKeepFile(r.path).yes, r.t) }); return real(next); };
  await r.grant();
  r.t += 5 * MIN;
  await r.keep.stop({ id: '00000000000000a0' });
  await flush();
  // What the Feed and the lead have not heard yet stays until each has (L1).
  assert.deepEqual(writes, [
    { given: '00000000000000a0', over: null, owes: null, fileOn: false },
    { given: '00000000000000a0', over: { at: r.t, why: 'owner' }, owes: [true, true], fileOn: true },
    { given: null, over: null, owes: [true, true], fileOn: false },
    { given: null, over: null, owes: [false, true], fileOn: false },
    { given: null, over: null, owes: null, fileOn: false }
  ]);
});

scenario('an end that reached the ledger and not the file before a stop is finished at the next start, as its own and unpaged (N3)', async r => {
  await r.grant();
  const text = readFileSync(r.path, 'utf8');
  const given = (await r.ledger.read()).given;
  const over = { at: NOW + 5 * MIN, why: 'switch' };
  await r.ledger.write({ v: 1, given, ceiling: null, over });
  r.t = NOW + 10 * MIN;
  const next = r.make();
  assert.deepEqual((await next.load()).ended, over);
  assert.equal(next.look(), 'off');
  await flush();
  assert.deepEqual(ended(r), over);
  assert.deepEqual(r.paged, [], 'nobody is paged of a file this server did not write');
  assert.match(r.feed.at(-1), /^Keep building ended at \d{1,2}:\d\d [AP]M: its switch was turned off\. The usage card is back\.$/);
  assert.deepEqual(r.told.at(-1), { kind: 'ended', id: '00000000000000a0', at: over.at, until: NOW + KEEP_MAX_MS, why: 'switch', started: null });
  assert.deepEqual([(await r.ledger.read()).given, (await r.ledger.read()).over], [null, null]);
  // An end the ledger can't have written (before the tap, a reason nobody has) makes its yes nothing.
  for (const odd of [{ at: NOW - 1, why: 'switch' }, { at: NOW + MIN, why: 'because' }, { at: NOW + MIN }, 'over', 1]) {
    writeFileSync(r.path, text, { mode: 0o600 });
    await r.ledger.write({ v: 1, given, ceiling: null, over: odd });
    const k = r.make();
    assert.equal((await k.load())?.ended ?? null, null, JSON.stringify(odd));
    assert.equal(k.look(), 'off');
    await flush();
    assert.equal(ended(r).why, 'foreign', JSON.stringify(odd));
  }
});

scenario('turned off while its file can\'t be ended, it is not given again by a restart (N3)', apart(async r => {
  await r.grant();
  chmodSync(r.dir, 0o500);
  // The ledger fails once too: it is written again at the next look, the file still stuck.
  const real = r.ledger.write;
  r.ledger.write = async () => { r.ledger.write = real; throw Object.assign(new Error('full'), { code: 'ENOSPC' }); };
  await r.keep.stop({ id: '00000000000000a0' });
  await flush();
  assert.deepEqual([(await r.ledger.read()).over ?? null, isOn(r.file().yes, r.t)], [null, true]);
  r.t += 30e3; r.keep.look(); await flush();
  assert.deepEqual((await r.ledger.read()).over, { at: NOW, why: 'owner' });
  assert.equal(r.logs.filter(l => /the ledger could not be written \(ENOSPC\); every look tries again/.test(l)).length, 1);
  // The restart: the file still says on and the ledger names it, as over.
  const next = r.make();
  assert.deepEqual((await next.load()).ended, { at: NOW, why: 'owner' });
  assert.equal(next.look(), 'off');
  await flush();
  const v = next.view();
  assert.deepEqual([v.on, v.stuck], [null, { since: r.t }]);
  assert.equal(stuckPages(r), 2, 'each process says it once');
  assert.deepEqual((await r.ledger.read()).over, { at: NOW, why: 'owner' }, 'and the ledger goes on saying so while the file is stuck');
  chmodSync(r.dir, 0o700);
  r.t += 30e3; next.look(); await flush();
  assert.deepEqual(ended(r), { at: NOW, why: 'owner' });
  assert.deepEqual(r.paged.map(p => p.ntfyTitle), [NTFY.keepStuck, NTFY.keepStuck], 'and never as a file not its own');
  assert.equal((await r.ledger.read()).given, null);
}));

scenario('a start forgets a ledger entry whose file is not that yes and on (N3)', async r => {
  await r.grant();
  const text = readFileSync(r.path, 'utf8');
  const given = (await r.ledger.read()).given;
  const states = [
    () => r.plant(plain({ ...JSON.parse(text), ended: { at: NOW + 1, why: 'owner' } })),   // its file is ended
    () => rmSync(r.path, { force: true }),                                                   // gone
    () => r.plant('not a yes\n'),                                                            // something else
    () => r.plant(plain({ ...JSON.parse(text), limits: [{ label: ALL, from: 90 }] }))        // another yes
  ];
  for (const [i, state] of states.entries()) {
    state();
    await r.ledger.write({ v: 1, given, ceiling: null, over: null });
    const k = r.make();
    await k.load();
    await flush();
    assert.equal((await r.ledger.read()).given, null, `state ${i}`);
    // The copy put back while the server is down is nothing at the start after.
    writeFileSync(r.path, text, { mode: 0o600 });
    const after = r.make();
    await after.load();
    assert.equal(after.look(), 'off', `state ${i}`);
    await flush();
    assert.equal(ended(r).why, 'foreign', `state ${i}`);
    await after.seen({ id: '00000000000000a0' });
    r.t += KEEP_FOREIGN_GAP_MS;
  }
  // One that is that yes and on keeps its entry.
  writeFileSync(r.path, text, { mode: 0o600 });
  await r.ledger.write({ v: 1, given, ceiling: null, over: null });
  const k = r.make();
  await k.load();
  await flush();
  assert.deepEqual([k.look(), (await r.ledger.read()).given.id], ['on', '00000000000000a0']);
});

scenario('a yes that did not reach its file is not left in the ledger; an end still under way is (N3)', apart(async r => {
  chmodSync(r.dir, 0o500);
  const g = await r.grant();
  assert.deepEqual([g.ok, g.status, g.error], [false, 507, KEEP_WORDS.unsaved]);
  assert.equal((await r.ledger.read()).given, null);
  chmodSync(r.dir, 0o700);
  assert.equal((await r.grant()).ok, true);
  // Turned off with the file stuck, then a tap: it gives nothing and writes nothing, so the
  // ledger says of the first that it is over at every moment, and no restart takes it as given.
  chmodSync(r.dir, 0o500);
  await r.keep.stop({ id: '00000000000000a1' });
  await flush();
  const named = [];
  const real = r.ledger.write;
  r.ledger.write = async next => { named.push([next.given?.id ?? null, next.over]); return real(next); };
  r.t += MIN; r.reading = reading(r.t, { [ALL]: 93 });
  const g2 = await r.grant();
  assert.deepEqual([g2.status, g2.error], [507, KEEP_WORDS.unsaved]);
  await flush();
  assert.deepEqual(named, []);
  const kept = await r.ledger.read();
  assert.deepEqual([kept.given.id, kept.over], ['00000000000000a1', { at: NOW, why: 'owner' }]);
  const next = r.make();
  await next.load();
  assert.equal(next.look(), 'off');
}));

scenario('a file nobody gave that can\'t be ended or removed is told the same way, while it reads as on', async r => {
  await r.keep.load();
  r.plant(plain());
  chmodSync(r.dir, 0o500);
  const stuck = { message: KEEP_STUCK, ntfyTitle: NTFY.keepStuck };
  try {
    assert.equal(r.keep.look(), 'off');
    await flush();
    assert.equal(isOn(r.file().yes, r.t), true, 'still there, still on');
    assert.deepEqual(r.paged, [stuck]);
    assert.deepEqual(r.keep.view().stuck, { since: NOW });
    for (let i = 0; i < 3; i++) { r.t += 30e3; r.keep.look(); await flush(); }
    assert.deepEqual(r.paged, [stuck]);
    r.t = NOW + KEEP_STUCK_GAP_MS; r.keep.look(); await flush();
    assert.deepEqual(r.paged, [stuck, stuck]);
  } finally { chmodSync(r.dir, 0o700); }
  r.t += 30e3;
  assert.equal(r.keep.look(), 'off');
  await flush();
  assert.equal(ended(r).why, 'foreign');
  assert.equal(r.keep.view().stuck, null);
  assert.deepEqual(r.paged.map(p => p.ntfyTitle), [NTFY.keepStuck, NTFY.keepStuck, NTFY.keepForeign], 'then the usual page that one was ended');
  // Text that is no yes silences nothing: logged, tried again, and no "still silenced" page.
  const other = rig();
  try {
    await other.keep.load();
    other.plant('not a yes\n');
    chmodSync(other.dir, 0o500);
    other.keep.look(); await flush();
    assert.deepEqual([other.paged, other.keep.view().stuck], [[], null]);
    assert.ok(other.logs.some(l => /could not be ended or taken away/.test(l)));
  } finally { chmodSync(other.dir, 0o700); other.done(); }
});

// ---- a file this server did not write ----

scenario('a planted yes while the row is off is ended at the next look, and the owner paged', async r => {
  await r.keep.load();
  r.plant(plain());
  assert.equal(isOn(r.file().yes, r.t), true, 'the gate would take it');
  assert.equal(r.keep.look(), 'off');
  await flush();
  assert.deepEqual(ended(r), { at: NOW, why: 'foreign' });
  assert.equal(r.paged.length, 1);
  assert.equal(r.paged[0].ntfyTitle, NTFY.keepForeign);
  assert.match(r.paged[0].message, /^A keep-building file that JarvisOS did not write was on the Mac mini, and was ended at \d{1,2}:\d\d [AP]M\. Nobody turned it on with Face ID\. What wrote it needs a look\.$/);
  assert.deepEqual(r.told, [{ kind: 'foreign', at: NOW, shaped: true }]);
  assert.deepEqual(r.feed, [], 'the page is its line');
  assert.deepEqual(r.keep.view().ended, { id: OTHER_ID, at: NOW, why: 'foreign', started: null });
  assert.deepEqual(await r.keep.seen({ id: OTHER_ID }), { ok: true });
  assert.equal(existsSync(r.path), false);
  assert.equal(r.keep.view().ended, null);
  assert.deepEqual(await r.keep.seen({ id: OTHER_ID }), { ok: false, status: 409, code: 'gone', error: KEEP_WORDS.gone });
}, { row: false });

scenario('a planted yes with another id while one is on ends both, and the owner is paged', async r => {
  await r.grant();
  r.plant(plain({ at: NOW - 1, until: NOW + 20 * HOUR, limits: [{ label: ALL, from: 90 }] }));
  assert.equal(r.keep.look(), 'off');
  await flush();
  assert.deepEqual([ended(r).why, r.file().yes.id], ['file', '00000000000000a0'], 'its place holds the end of the yes this server gave');
  assert.equal(r.paged.length, 1);
  assert.equal(r.paged[0].ntfyTitle, NTFY.keepForeign);
  assert.deepEqual(r.told.map(t => t.kind), ['on', 'foreign', 'ended']);
});

scenario('anything else at its place goes too: a yes of another day, one the gate would refuse, text that is no yes', async r => {
  await r.keep.load();
  const shaped = [plain({ at: NOW + HOUR, until: NOW + 2 * HOUR }), plain({ at: NOW - 3 * HOUR, until: NOW - HOUR })];
  for (const value of shaped) {
    r.plant(value);
    r.keep.look();
    await flush();
    assert.equal(ended(r).why, 'foreign', JSON.stringify(value));
    await r.keep.seen({ id: OTHER_ID });
  }
  for (const value of ['', 'true\n', '{', JSON.stringify(plain({ ceiling: 100 })), JSON.stringify(plain({ limits: [{ label: 'Current session', from: 93 }] })), JSON.stringify([plain()]), '\ufeff' + JSON.stringify(plain()), Buffer.from(JSON.stringify(plain()), 'utf16le').toString('latin1')]) {
    r.plant(value);
    r.keep.look();
    await flush();
    assert.equal(existsSync(r.path), false, value.slice(0, 40));
  }
  // One open to others, which the gate refuses, goes all the same.
  r.plant(plain(), 0o644);
  r.keep.look();
  await flush();
  assert.equal(ended(r).why, 'foreign');
  assert.equal(statSync(r.path).mode & 0o777, 0o600);
  // The owner was paged of the first only: the rest are in the log.
  assert.equal(r.paged.length, 1);
  assert.ok(r.logs.filter(l => /went the same way/.test(l)).length >= 8);
  // An ended record is left alone, whoever wrote it.
  r.plant(plain({ ended: { at: NOW, why: 'owner' } }));
  r.keep.look();
  await flush();
  assert.equal(ended(r).why, 'owner');
  // And after the gap, the next one pages again.
  r.t += KEEP_FOREIGN_GAP_MS;
  r.plant(plain({ at: r.t - 1, until: r.t + HOUR }));
  r.keep.look();
  await flush();
  assert.equal(r.paged.length, 2);
});

scenario('a link, a folder or a file too long at its place is logged once and left: the gate reads none of them', async r => {
  mkdirSync(r.path);
  r.keep.look(); r.keep.look();
  await flush();
  assert.equal(r.logs.filter(l => /is there but is no file/.test(l)).length, 1);
  assert.deepEqual([r.paged.length, existsSync(r.path)], [0, true]);
});

scenario('a yes found at a start counts only when the ledger names it', async r => {
  await r.grant();
  const text = readFileSync(r.path, 'utf8');
  // The same process again: the ledger names it.
  const second = r.make();
  const kept = await second.load();
  assert.deepEqual([kept.id, kept.ended, second.look()], ['00000000000000a0', null, 'on']);
  assert.ok(r.logs.some(l => /as this server gave it before this start/.test(l)));
  // A planted one, with no ledger entry: ended at the start.
  await r.ledger.write({ v: 1, given: null, ceiling: null });
  const third = r.make();
  assert.equal((await third.load())?.ended ?? null, null);
  assert.equal(third.look(), 'off');
  await flush();
  assert.equal(ended(r).why, 'foreign');
  assert.equal(r.paged.length, 1);
  // The ledger names another: the same.
  const own = { id: '00000000000000a0', at: NOW, until: NOW + KEEP_MAX_MS, device: DEVICE, limits: [{ label: ALL, from: 93 }] };
  // (A ledger written here by hand is read: with every field the file's, the yes counts.)
  writeFileSync(r.path, text, { mode: 0o600 });
  await r.ledger.write({ v: 1, given: own, ceiling: null });
  const same = r.make();
  await same.load();
  assert.equal(same.look(), 'on');
  const others = [
    { ...own, id: OTHER_ID }, { ...own, until: NOW + KEEP_MAX_MS - 1 }, { ...own, device: 'dev-invented-0002' }, { ...own, at: NOW - 1, until: NOW + KEEP_MAX_MS - 1 },
    // Its limits are part of what was given (L1): another percent, another label, one more, none kept.
    { ...own, limits: [{ label: ALL, from: 92 }] }, { ...own, limits: [{ label: MODEL, from: 93 }] }, { ...own, limits: [{ label: ALL, from: 93 }, { label: MODEL, from: 93 }] }, { id: own.id, at: own.at, until: own.until, device: own.device }
  ];
  for (const given of others) {
    writeFileSync(r.path, text, { mode: 0o600 });
    await r.ledger.write({ v: 1, given, ceiling: null });
    const k = r.make();
    await k.load();
    assert.equal(k.look(), 'off', JSON.stringify(given));
    await flush();
    assert.equal(ended(r).why, 'foreign');
  }
});

scenario('a yes rewritten in place with wider limits while the server was down is not the one it gave', async r => {
  await r.grant();
  const given = JSON.parse(readFileSync(join(r.dir, 'ledger.json'), 'utf8')).given;
  assert.deepEqual(given, { id: '00000000000000a0', at: NOW, until: NOW + KEEP_MAX_MS, device: DEVICE, limits: [{ label: ALL, from: 93 }] }, 'the ledger keeps the limits');
  // The same id, times and device: only the limits are wider. The gate would take each of these.
  for (const limits of [[{ label: ALL, from: 90 }], [{ label: ALL, from: 93 }, { label: MODEL, from: 90 }], [{ label: MODEL, from: 93 }]]) {
    const wide = plain({ id: given.id, device: given.device, at: given.at, until: given.until, limits });
    assert.equal(isOn(yesOf(wide), r.t), true);
    r.plant(wide);
    const before = r.paged.length;
    const k = r.make();
    assert.equal((await k.load())?.ended ?? null, null, JSON.stringify(limits));
    assert.equal(k.look(), 'off');
    await flush();
    assert.equal(ended(r).why, 'foreign', JSON.stringify(limits));
    assert.equal(isOn(r.file().yes, r.t), false);
    assert.ok(r.paged.length >= before, 'paged once in ten minutes');
    r.t += 11 * MIN;
    r.reading = reading(r.t - MIN, { [ALL]: 93 });
  }
  assert.ok(r.paged.length >= 2);
});

scenario('once it has ended the ledger forgets it, so a saved copy put back is nothing at the next start either', async r => {
  await r.grant();
  const text = readFileSync(r.path, 'utf8');
  await r.keep.stop({ id: '00000000000000a0' });
  await flush();
  assert.equal((await r.ledger.read()).given, null);
  writeFileSync(r.path, text, { mode: 0o600 });
  assert.equal(r.keep.look(), 'off');
  await flush();
  assert.equal(ended(r).why, 'foreign');
  writeFileSync(r.path, text, { mode: 0o600 });
  const next = r.make();
  await next.load();
  assert.equal(next.look(), 'off');
  await flush();
  assert.equal(ended(r).why, 'foreign');
});

scenario('one that ended before a start keeps its line until it is seen; one that ran out while the server was down ends at its own time', async r => {
  r.reading = reading(NOW - MIN, { [ALL]: 93 }, NOW + 5 * HOUR);
  await r.grant();
  r.t = NOW + 6 * HOUR;
  const next = r.make();
  await next.load();
  await flush();
  assert.deepEqual(ended(r), { at: NOW + 5 * HOUR, why: 'reset' });
  assert.equal(r.paged.length, 0);
  const later = r.make();
  await later.load();
  assert.deepEqual(later.view().ended, { id: '00000000000000a0', at: NOW + 5 * HOUR, why: 'reset', started: null });
  assert.equal((await later.seen({ id: '00000000000000a0' })).ok, true);
  assert.equal(existsSync(r.path), false);
});

// ---- the ceiling ----

scenario('at 98% the yes stays, the owner is told once with what still runs, and a restart does not tell it again', async r => {
  await r.grant();
  r.panel = { data: { liveAgents: { runs: [{}, {}], more: 1 } } };
  r.t += 10 * MIN;
  r.reading = reading(r.t, { [ALL]: 97 });
  assert.equal(r.keep.look(), 'on');
  await flush();
  assert.deepEqual(r.pushed, []);
  r.reading = reading(r.t, { [ALL]: 98 });
  assert.equal(r.keep.look(), 'on', 'the gate asks again by itself; the yes is not ended');
  assert.equal(r.keep.look(), 'on');
  await flush();
  assert.deepEqual(r.pushed, ['Keep building: the week is at 98%, so the usage card is back. 3 agents are still running. Stopping them is the only way to keep what is left.']);
  assert.deepEqual(r.paged, [], 'a device was reached');
  const v = r.keep.view();
  assert.deepEqual([v.on.atCeiling, v.on.running, v.on.limits[0].pct, v.offer], [true, 3, 98, null]);
  r.reading = reading(r.t + MIN, { [ALL]: 99 });
  r.keep.look();
  const again = r.make();
  await again.load();
  assert.equal(again.look(), 'on');
  await flush();
  assert.equal(r.pushed.length, 1);
});

scenario('with no device reached the ceiling goes out as an alert; a reading from before the tap tells nothing', async r => {
  r.reached = 0;
  await r.grant();
  r.reading = reading(NOW - MIN, { [ALL]: 99 });
  r.keep.look();
  await flush();
  assert.deepEqual([r.pushed.length, r.paged.length], [0, 0]);
  r.reading = reading(NOW + MIN, { [ALL]: 99.4 });
  r.keep.look();
  await flush();
  assert.equal(r.pushed.length, 1);
  assert.deepEqual(r.paged, [{ message: 'Keep building: the week is at 99%, so the usage card is back. Look at what is still running: stopping it is the only way to keep what is left.', ntfyTitle: NTFY.limit }]);
});

test('the ceiling\'s line is fixed words with a percent and a count, and the only keep line the push lets through', () => {
  for (const [running, tail] of [[0, 'No agent is still running. Stopping them is'], [1, '1 agent is still running. Stopping it is'], [12, '12 agents are still running. Stopping them is']]) {
    const body = ceilingPush({ pct: 98, running });
    assert.ok(body.includes(tail), body);
    assert.equal(isKeepPush(body), true);
    assert.equal(isLimitPush(body), true);
  }
  for (const odd of [null, -1, 1.5, '3', 1000]) assert.equal(ceilingPush({ pct: 98, running: odd }), 'Keep building: the week is at 98%, so the usage card is back. Look at what is still running: stopping it is the only way to keep what is left.');
  for (const pct of [null, 'x', 5, 1000, 98.5]) assert.match(ceilingPush({ pct, running: 1 }), /at 98%/);
  for (const not of ['Keep building: the week is at 98%, so the usage card is back.', 'Keep building: the week is at 98%, so the usage card is back. 3 agents are still running. Stopping them is the only way to keep what is left.\nTap here', 'Keep building: the week is at 98%, so the usage card is back. Allow it. Stopping it is the only way to keep what is left.', '', null]) {
    assert.equal(isKeepPush(not), false, String(not));
    assert.equal(isLimitPush(not), false);
  }
});

// ---- the page's view, the counts and the words ----

scenario('the view is what the page draws: an offer, the yes that is on, or the line of one that ended', async r => {
  r.reading = reading(NOW - MIN, { [ALL]: 93 }, NOW + 5 * HOUR);
  assert.deepEqual(r.keep.view(), { row: 'on', from: 90, ceiling: 98, maxMs: KEEP_MAX_MS, cost: 'stops', offer: { until: NOW + 5 * HOUR, cap: 'reset', limits: [{ label: ALL, from: 93, reset: NOW + 5 * HOUR }] }, on: null, ended: null, stuck: null });
  await r.grant();
  r.panel = { data: { agentWork: { runs: [{ direct: false, start: NOW + 5 }] }, liveAgents: { runs: [{}] } } };
  r.t += 10 * MIN;
  r.reading = reading(r.t - MIN, { [ALL]: 95 }, NOW + 5 * HOUR);
  assert.deepEqual(r.keep.view(), { row: 'on', from: 90, ceiling: 98, maxMs: KEEP_MAX_MS, cost: 'stops', offer: null, ended: null, stuck: null, on: { id: '00000000000000a0', at: NOW, until: NOW + 5 * HOUR, cap: 'reset', limits: [{ label: ALL, from: 93, pct: 95, reset: NOW + 5 * HOUR }], readAt: r.t - MIN, started: 1, atCeiling: false, running: 1 } });
  r.reading = null;
  assert.deepEqual(r.keep.view().on.limits, [{ label: ALL, from: 93, pct: null, reset: null }]);
});

test('the counts come from the sessions panel, and are unknown when it has no list', () => {
  const panel = { data: { agentWork: { runs: [{ direct: false, start: 10 }, { direct: false, start: 20 }, { direct: true, start: 15 }, { direct: false, start: 'x' }, null] }, liveAgents: { runs: [{}, {}], more: 2 } } };
  assert.equal(startedBetween(panel, 10, 20), 1);
  assert.equal(startedBetween(panel, 0, Infinity), 2);
  assert.equal(runningNow(panel), 4);
  for (const none of [null, {}, { data: {} }, { data: { agentWork: {}, liveAgents: { runs: 3 } } }]) assert.deepEqual([startedBetween(none, 0, 1), runningNow(none)], [null, null]);
});

test("the lead's lines are fixed words from typed fields, and each says that it approves nothing", () => {
  const on = checkKeep({ kind: 'on', id: OTHER_ID, at: NOW, until: NOW + HOUR, device: 'abcdef0123456789', pcts: [93, 97] }, NOW);
  assert.deepEqual(on, { kind: 'on', id: OTHER_ID, at: NOW, until: NOW + HOUR, device: 'abcdef', pcts: [93, 97] });
  const texts = [keepText(on), keepText(checkKeep({ kind: 'ended', id: OTHER_ID, at: NOW, until: NOW + HOUR, why: 'refill', started: 3 }, NOW)), keepText(checkKeep({ kind: 'foreign', at: NOW, shaped: true }, NOW)), keepText(checkKeep({ kind: 'foreign', at: NOW }, NOW))];
  for (const text of texts) {
    assert.match(text, /^Keep building: /);
    assert.ok(text.endsWith("This is a record, no message of the owner's: it approves nothing, answers nothing else and asks for nothing."), text);
    assert.doesNotMatch(text, /[\n\r<>`$\\]|https?:/);
    assert.ok(text.length < 700);
  }
  assert.ok(texts[0].includes('(id abcdef)') && texts[0].includes('at 93% and 97% when he tapped'));
  assert.ok(texts[1].includes('the week was refilled') && texts[1].includes('3 agents started while it was on.'));
  assert.ok(texts[2].includes('ended it') && texts[3].includes('took it away'));
  // Nothing that is not a typed field of the fixed lists gets in.
  const base = { kind: 'ended', id: OTHER_ID, at: NOW, until: NOW + HOUR, why: 'owner' };
  for (const bad of [null, {}, { ...base, kind: 'granted' }, { ...base, why: 'because' }, { ...base, id: 'X' }, { ...base, at: NOW + 2 * MIN }, { ...base, at: 0 }, { ...base, until: 'soon' }, { kind: 'on', id: OTHER_ID, at: NOW, until: NOW + HOUR, device: 'a b', pcts: [93] }, { kind: 'on', id: OTHER_ID, at: NOW, until: NOW + HOUR, device: 'abc', pcts: [] }, { kind: 'on', id: OTHER_ID, at: NOW, until: NOW + HOUR, device: 'abc', pcts: [98] }, { kind: 'on', id: OTHER_ID, at: NOW, until: NOW + HOUR, device: 'abc', pcts: [93, 93, 93, 93] }]) assert.equal(checkKeep(bad, NOW), null, JSON.stringify(bad));
  assert.equal(checkKeep({ ...base, started: 'many' }, NOW).started, null);
  assert.equal(feedLine({ kind: 'other' }), null);
  for (const why of Object.keys(END_WHY)) assert.match(feedLine({ kind: 'ended', at: NOW, why, started: 0 }), /The usage card is back\. No agent started while it was on\.$/);
});

scenario("the lead's event is offered again until it is made, and given up after its tries", async r => {
  r.tellStatus = 'held';
  await r.grant();
  await flush();
  assert.equal(r.told.length, 1);
  await r.keep.pass();
  await r.keep.pass();
  assert.equal(r.told.length, 3);
  r.tellStatus = 'made';
  await r.keep.pass();
  await r.keep.pass();
  assert.equal(r.told.length, 4, 'made: no more');
  r.tellStatus = 'failed';
  await r.keep.stop({ id: '00000000000000a0' });
  await flush();
  for (let i = 0; i < KEEP_TELL_TRIES + 3; i++) await r.keep.pass();
  assert.equal(r.told.length, 4 + KEEP_TELL_TRIES);
  assert.ok(r.logs.some(l => /the lead was not told of one change \(ended\)/.test(l)));
});
