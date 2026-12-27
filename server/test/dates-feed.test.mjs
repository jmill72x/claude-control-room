// "Your dates in Calendar" (lib/dates-feed.mjs, lib/dates-routes.mjs; docs/readme/your-dates-in-calendar.md):
// the board's dated questions as a calendar the owner's devices subscribe to. Every item is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DATES_MAX, DATES_ON, TITLE_MAX, NO_TITLE, datesFeed, PLACE_WORDS } from '../lib/dates-feed.mjs';
import { createDatesRoutes, DATES_PATH } from '../lib/dates-routes.mjs';
import { ASK_PLACES } from '../todos.mjs';
import { isHiddenCodePoint } from '../lib/hidden-chars.mjs';

const ID = n => `bb11bb11-0000-4000-8000-${String(n).padStart(12, '0')}`;
const item = (n, more = {}) => ({ id: ID(n), text: `PRIVATE-NOTE ${n}`, title: `Water the ferns ${n}`, lane: 'idea', tag: 'PRIVATE-TAG', priority: 'P2', owner: 'moss', due: '2027-03-09', createdAt: '2026-11-02T10:00:00.000Z', ask: { what: `Which fern goes first, ${n}?`, why: 'PRIVATE-WHY', kind: 'decide', where: 'mini', time: '09:30' }, ...more });
const feed = list => datesFeed(JSON.stringify(list));

// A reader of its own, by RFC 5545 and nothing of the writer's: the lines are checked, then unfolded, then taken apart.
function parse(text) {
  assert.ok(text.endsWith('\r\n'), 'the last line ends too');
  assert.doesNotMatch(text.replaceAll('\r\n', ''), /[\r\n]/, 'no bare CR or LF');
  const raw = text.slice(0, -2).split('\r\n');
  for (const l of raw) {
    assert.ok(Buffer.byteLength(l) <= 75, `at most 75 octets: ${Buffer.byteLength(l)}`);
    assert.ok(l.length > 0 && l !== ' ', 'no empty line');
    assert.equal(l.isWellFormed(), true, 'no character cut in two');
    assert.doesNotMatch(l, /[\u0000-\u0008\u000a-\u001f\u007f-\u009f\u2028\u2029]/);
  }
  const lines = text.replaceAll('\r\n ', '').slice(0, -2).split('\r\n').map(l => {
    const m = /^([A-Z][A-Z0-9-]*)((?:;[A-Z-]+=[^:;,"]+)*):(.*)$/s.exec(l);
    assert.ok(m, `a property: ${l}`);
    return { name: m[1], params: m[2], value: m[3] };
  });
  const words = v => {
    assert.doesNotMatch(v.replace(/\\[\\;,nN]/g, ''), /[\\;,]/, `escaped: ${v}`);
    return v.replace(/\\([\\;,nN])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c));
  };
  assert.deepEqual([lines[0], lines.at(-1)].map(l => `${l.name}:${l.value}`), ['BEGIN:VCALENDAR', 'END:VCALENDAR']);
  const head = [], events = [];
  let at = null;
  for (const l of lines.slice(1, -1)) {
    if (l.name === 'BEGIN') { assert.deepEqual([l.value, at], ['VEVENT', null]); at = {}; continue; }
    if (l.name === 'END') { assert.equal(l.value, 'VEVENT'); assert.ok(at); events.push(at); at = null; continue; }
    if (at === null) { head.push(l); continue; }
    assert.equal(Object.hasOwn(at, l.name), false, `${l.name} once in an entry`);
    at[l.name] = l.name === 'SUMMARY' ? words(l.value) : l.value;
    if (l.name === 'DTSTART') { assert.equal(l.params, ';VALUE=DATE'); assert.match(l.value, /^\d{8}$/); } else assert.equal(l.params, '');
  }
  assert.equal(at, null);
  assert.equal(new Set(events.map(e => e.UID)).size, events.length, 'a UID of its own each');
  for (const e of events) for (const need of ['UID', 'DTSTAMP', 'DTSTART', 'SUMMARY']) assert.ok(e[need], need);
  return { head: Object.fromEntries(head.map(l => [l.name, l.value])), events };
}

test('one entry as it stands: a whole day, the title and the place, and nothing else of the item', () => {
  const text = feed([item(1)]);
  assert.equal(text, [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//JarvisOS//Your dates//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Jarvis',
    'BEGIN:VEVENT', parseUid(text), 'DTSTAMP:20260101T000000Z', 'DTSTART;VALUE=DATE:20270309', 'SUMMARY:Water the ferns 1 (at the mini)',
    'TRANSP:TRANSPARENT', 'END:VEVENT', 'END:VCALENDAR', ''
  ].join('\r\n'));
  assert.match(parseUid(text), /^UID:[0-9a-f]{32}@jarvisos$/);
  assert.deepEqual(Object.keys(parse(text).events[0]), ['UID', 'DTSTAMP', 'DTSTART', 'SUMMARY', 'TRANSP']);
  assert.doesNotMatch(text, /PRIVATE|Which|bb11bb11|moss|P2|09:?30|20261102|VALARM|ATTENDEE|URL/);
});
const parseUid = text => /^UID:.*$/m.exec(text)[0].trimEnd();

test('in: open, dated and asking. A done one, one with no date and one that asks nothing are not', () => {
  const list = [
    item(1), item(2, { lane: 'doing' }), item(3, { lane: 'done' }), item(4, { due: null }), item(5, { due: '' }), item(6, { due: undefined }),
    item(7, { ask: null }), item(8, { ask: undefined }), item(9, { ask: { what: 'Say the word', kind: 'word' } })
  ];
  assert.deepEqual(parse(feed(list)).events.map(e => e.SUMMARY), ['Water the ferns 1 (at the mini)', 'Water the ferns 2 (at the mini)', 'Water the ferns 9'].sort((a, b) => order(feed(list), a) - order(feed(list), b)));
  assert.equal(parse(feed(list)).events.length, 3);
  assert.equal(parse(feed([...list.slice(1), item(1, { lane: 'done' })])).events.length, 2, 'finished: gone from the next answer');
  const none = parse(feed([item(3, { lane: 'done' })]));
  assert.deepEqual([none.events, none.head['X-WR-CALNAME']], [[], 'Jarvis'], 'a board that is read and has none is a whole calendar with none');
});
const order = (text, s) => text.replaceAll('\r\n ', '').indexOf(`SUMMARY:${s}`);

test('the same board gives the same bytes, in any order of its items and on any day; a UID stays with its item', () => {
  const list = [item(1), item(2), item(3, { due: '2027-01-15' }), item(4, { due: '2025-02-01' })];
  const text = feed(list);
  assert.equal(feed(list), text);
  assert.equal(feed([...list].reverse()), text);
  assert.equal(datesFeed(JSON.stringify(list, null, 2)), text, 'written with indents');
  assert.deepEqual(parse(text).events.map(e => e.DTSTART), ['20250201', '20270115', '20270309', '20270309'], 'by day, one that is past still on its own');
  const moved = feed([{ ...item(1), due: '2027-04-01', title: 'Another name', ask: { what: 'New?', kind: 'do' }, text: 'x' }]);
  assert.equal(parseUid(moved), parseUid(feed([item(1)])));
  assert.equal(parseUid(feed([item(7, { id: 7 })])), parseUid(feed([item(7, { id: '7' })])), '7 and "7" are one id on the board');
});

test('board words are data: no title or question starts a line, a property or an entry', () => {
  const evil = ['a\r\nEND:VEVENT\r\nBEGIN:VALARM', 'a\nATTENDEE:mailto:x@example.test', 'a\rURL:https://x.example/', 'a\u0085b', 'a\u2028BEGIN:VEVENT', 'a\u2029b', 'a\u0000b\u001b[31m', '\\nEND:VEVENT', 'a;b,c\\d', 'tab\there', '"x":y'];
  for (const s of evil) {
    const { events } = parse(feed([item(1, { title: s, ask: { what: s, kind: 'do' } })]));
    assert.equal(events.length, 1, JSON.stringify(s));
    assert.deepEqual(Object.keys(events[0]), ['UID', 'DTSTAMP', 'DTSTART', 'SUMMARY', 'TRANSP']);
    assert.doesNotMatch(events[0].SUMMARY, /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/);
  }
  const at = s => { const [e] = parse(feed([item(1, { title: s, ask: { what: s, kind: 'do' } })])).events; return e.SUMMARY; };
  assert.equal(at('a;b,c\\d: "e"'), 'a;b,c\\d: "e"', 'read back as written');
  assert.equal(at('  two\r\n\tlines  '), 'two lines');
  assert.equal(at('a\u202eb\u200bc\ufeffd'), 'abcd', 'what turns or hides words is taken out');
  assert.equal(at('one \ud800 half'), 'one \ufffd half');
  assert.equal(at('\\n'), '\\n', 'a backslash and an n are those two characters');
});

test('no word of a question, or of the item around it, reaches the feed, with a title or without', () => {
  const words = ['quince', 'marigold', 'trellis', 'compost', 'lantern', 'gravel', 'thimble'];
  const [what, why, text, tag, owner, extra, asked] = words;
  const list = [...ASK_PLACES, null].flatMap((where, i) => ['Oil the gate', undefined, '', '\u200b'].map((title, j) => item(10 * i + j, { title, text, tag, owner, note: extra, ask: { what: `${what} ${i}${j}`, why, kind: 'word', where, time: '09:30', asked } })));
  const whole = feed([...list, ...Array.from({ length: 60 }, (_, i) => item(100 + i, { title: 'Oil the gate', text, tag, owner, ask: { what, why, kind: 'do' } }))]).replaceAll('\r\n ', '');
  for (const w of words) assert.equal(whole.toLowerCase().includes(w), false, w);
  assert.deepEqual([...new Set(parse(feed(list)).events.map(e => e.SUMMARY.replace(/ \(.*\)$/, '')))].sort(), [NO_TITLE, 'Oil the gate'].sort());
});

test('hidden characters are taken out, all that lib/hidden-chars.mjs lists; an emoji keeps its joiner and its selector', () => {
  const at = title => parse(feed([item(1, { title, ask: { what: 'z', kind: 'do' } })])).events[0].SUMMARY;
  const KEPT = c => c === 0x200d || (c >= 0xfe00 && c <= 0xfe0f);
  const SPACE = c => (c >= 9 && c <= 13) || c === 0x85 || c === 0x2028 || c === 0x2029;
  let seen = 0;
  for (let c = 0; c <= 0x10ffff; c++) {
    if (!isHiddenCodePoint(c) || (c >= 0xd800 && c <= 0xdfff) || (c > 0xe0200 && c < 0xe0fff)) continue;
    seen++;
    const want = KEPT(c) ? `a${String.fromCodePoint(c)}b` : SPACE(c) ? 'a b' : 'ab';
    assert.equal(at(`a${String.fromCodePoint(c)}b`), want, c.toString(16));
  }
  assert.ok(seen > 400, String(seen));
  for (const s of ['\u{1f469}\u200d\u{1f33e} beds', '\u2602\ufe0f day', '\u2602\ufe0e day']) assert.equal(at(s), s);
  assert.equal(at(`Oil it${[...'secret'].map(ch => String.fromCodePoint(0xe0000 + ch.charCodeAt(0))).join('')}`), 'Oil it', 'words written in tags');
  assert.equal(at('one \u200b two'), 'one two', 'and leaves no gap');
});

test('cut to size at whole characters, with a mark; folded at whole characters too', () => {
  const crew = '\u{1f469}\u200d\u{1f33e}';
  assert.equal(TITLE_MAX, 80);
  const [e] = parse(feed([item(1, { title: 'x'.repeat(120), ask: { what: 'y'.repeat(500), kind: 'do' } })])).events;
  assert.equal(e.SUMMARY, `${'x'.repeat(79)}\u2026`);
  const [f] = parse(feed([item(1, { title: 'x'.repeat(80), ask: { what: 'y'.repeat(300), kind: 'do' } })])).events;
  assert.equal(f.SUMMARY, 'x'.repeat(80), 'one that fits is whole');
  const [g] = parse(feed([item(1, { title: `${'x'.repeat(78)}${crew}${crew}`, ask: { what: 'z', kind: 'do' } })])).events;
  assert.equal(g.SUMMARY, `${'x'.repeat(78)}\u2026`);
  assert.equal(parse(feed([item(1, { title: crew.repeat(24), ask: { what: 'z', kind: 'do' } })])).events[0].SUMMARY, `${crew.repeat(15)}\u2026`);
  // Every length around a fold, in one, two, three and four octets a character.
  for (const ch of ['a', '\u00e9', '\u20ac', '\u{1f33f}', ',']) for (let n = 1; n <= 80; n++) assert.equal(parse(feed([item(1, { title: ch.repeat(n), ask: { what: 'z', kind: 'do' } })])).events[0].SUMMARY, ch.repeat(n).length && cutLike(ch.repeat(n)), `${n} of ${ch}`);
});
const cutLike = s => ([...s].length * [...s][0].length <= 80 ? s : `${[...s].slice(0, Math.floor(79 / [...s][0].length)).join('')}\u2026`);

test('the place stands after the title, for every place an ask can have; an item with no title has fixed words', () => {
  assert.deepEqual(Object.keys(PLACE_WORDS), ASK_PLACES);
  for (const where of ASK_PLACES) assert.equal(parse(feed([item(1, { ask: { what: 'Which?', kind: 'do', where } })])).events[0].SUMMARY, `Water the ferns 1 (${PLACE_WORDS[where]})`);
  for (const where of [null, '', undefined, 'constructor']) assert.equal(parse(feed([item(1, { ask: { what: 'Which?', kind: 'do', where } })])).events[0].SUMMARY, 'Water the ferns 1');
  for (const title of [undefined, null, '', '   ', '\u200d', '\ufe0f\u200b', '\u3164']) assert.equal(parse(feed([item(1, { title })])).events[0].SUMMARY, `${NO_TITLE} (at the mini)`, JSON.stringify(title));
});

test('sixty at the most, the nearest first, then one line that says how many more, on the first day left out', () => {
  assert.equal(DATES_MAX, 60);
  const many = n => Array.from({ length: n }, (_, i) => item(i, { due: `2027-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}` }));
  assert.equal(parse(feed(many(60))).events.length, 60);
  const { events } = parse(feed(many(64)));
  assert.equal(events.length, 61);
  assert.deepEqual([events[59].DTSTART, events[60].DTSTART, events[60].SUMMARY], ['20270304', '20270305', 'and 4 more, in JarvisOS']);
  assert.deepEqual(Object.keys(events[60]), ['UID', 'DTSTAMP', 'DTSTART', 'SUMMARY', 'TRANSP']);
  assert.equal(events[60].UID, parse(feed(many(70))).events[60].UID, 'its UID stays');
  assert.equal(feed(many(64).reverse()), feed(many(64)));
});

test('a board that can\'t be read whole is an error, never a calendar', () => {
  const whole = JSON.stringify([item(1), item(2)]);
  for (const raw of ['', ' ', '[]', 'null', '{}', '{"todos":[]}', '7', '"x"', 'not json', whole.slice(0, -1), whole.slice(0, 200), whole.slice(1), '\u0000'.repeat(40)]) assert.throws(() => datesFeed(raw), undefined, JSON.stringify(raw.slice(0, 20)));
  for (let i = 0; i < whole.length; i += 7) assert.throws(() => datesFeed(whole.slice(0, i)), undefined, `read up to ${i}`);
  for (const bad of [null, 'x', 7, [], {}, { ...item(3), id: undefined }, { ...item(3), id: '' }, { ...item(3), lane: undefined }, { ...item(3), lane: 'soon' }, item(3, { due: '2027-02-30' }), item(3, { due: 'Friday' }), item(3, { due: 20270309 }), item(3, { ask: 'Which?' }), item(3, { ask: { kind: 'do' } }), item(3, { ask: { what: ' ' } }), item(1)]) assert.throws(() => feed([item(1), bad]), undefined, JSON.stringify(bad));
  assert.throws(() => feed([item(1), item(2, { id: 7 }), item(3, { id: '7' })]), 'one id twice');
});

test('an error says nothing of what the board holds', () => {
  for (const raw of [`[{"text":"PRIVATE`, `PRIVATE-NOTE`, JSON.stringify([item(1, { due: 'PRIVATE' })])]) {
    try { datesFeed(raw); assert.fail('read'); } catch (err) { assert.doesNotMatch(`${err.message} ${err.code}`, /PRIVATE/); }
  }
});

// ---- the route ----

async function serve(t, opts) {
  const log = [];
  const routes = createDatesRoutes({ log: l => log.push(l), ...opts });
  const srv = createServer((q, s) => (routes.owns(new URL(q.url, 'http://x').pathname) ? routes.handler(q, s) : (s.writeHead(418), s.end())));
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  t.after(() => { srv.closeAllConnections(); srv.close(); });
  const ask = (path = DATES_PATH, { method = 'GET', headers = {} } = {}) => new Promise((ok, no) => {
    const q = request({ host: '127.0.0.1', port: srv.address().port, path, method, headers }, s => { let text = ''; s.setEncoding('utf8'); s.on('data', c => { text += c; }); s.on('end', () => ok({ status: s.statusCode, headers: s.headers, text })); });
    q.on('error', no); q.end();
  });
  return { ask, log };
}

test('GET answers the calendar, as one, with nothing to keep it by; anything else is refused', async t => {
  const { ask } = await serve(t, { readBoard: async () => JSON.stringify([item(1)]) });
  assert.equal(DATES_PATH, '/api/dates.ics');
  const got = await ask();
  assert.deepEqual([got.status, got.headers['content-type'], got.headers['cache-control'], got.headers['x-content-type-options']], [200, 'text/calendar; charset=utf-8', 'no-store', 'nosniff']);
  assert.equal(got.headers['access-control-allow-origin'], undefined, 'another site\'s page can\'t read it');
  assert.equal(got.headers['content-length'], String(Buffer.byteLength(got.text)), 'a cut answer shows');
  assert.equal(got.text, feed([item(1)]));
  for (const method of ['POST', 'PUT', 'DELETE']) assert.equal((await ask(DATES_PATH, { method })).status, 405, method);
  for (const path of ['/api/dates', '/api/dates.ics/', '/api/dates.icsx', '/api/todos']) assert.equal((await ask(path)).status, 418, path);
});

test('the board gone, damaged, half read or not to be read: 503 with no calendar in it, the board\'s folder left as it was', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dates-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const path = join(dir, 'todos.json');
  const { ask, log } = await serve(t, { readBoard: () => readFile(path, 'utf8') });
  const refused = async why => {
    const got = await ask();
    assert.deepEqual([got.status, got.headers['content-type'], JSON.parse(got.text)], [503, 'application/json', { error: 'the board can\'t be read now, so there is no calendar to give' }], why);
    assert.doesNotMatch(got.text, /VCALENDAR/);
  };
  await refused('gone');
  assert.deepEqual(await readdir(dir), [], 'no first board is made, as the board\'s own read would');
  const whole = JSON.stringify([item(1), item(2)]);
  for (const raw of ['', whole.slice(0, 300), 'PRIVATE-NOTE', '[]']) { await writeFile(path, raw); await refused(raw.slice(0, 9)); }
  assert.deepEqual([await readdir(dir), await readFile(path, 'utf8')], [['todos.json'], '[]'], 'nothing is moved aside');
  assert.ok(log.length > 0);
  assert.doesNotMatch(log.join('\n'), /PRIVATE|bb11/);
  await writeFile(path, whole);
  assert.deepEqual([(await ask()).status, parse((await ask()).text).events.length], [200, 2], 'back with the board');
});

test('a board that stays unreadable is one line in the log, and one more when it is read again', async t => {
  let raw = 'x';
  const { ask, log } = await serve(t, { readBoard: async () => raw });
  await ask(); await ask(); await ask();
  assert.deepEqual(log, ['dates: the board can\'t be read (BOARD_UNREADABLE), so no calendar is given']);
  raw = JSON.stringify([item(1)]);
  await ask(); await ask();
  assert.equal(log.length, 2);
  raw = 'x'; await ask();
  assert.equal(log.length, 3);
});

test('switched off, the address answers 404', async t => {
  assert.equal(DATES_ON, true);
  let read = 0;
  const { ask } = await serve(t, { on: false, readBoard: async () => { read++; return JSON.stringify([item(1)]); } });
  assert.deepEqual([(await ask()).status, read], [404, 0]);
});

// ---- the wiring ----

test('server.mjs: behind the same checks as the board\'s own GET, from the file alone; no push, no timer, no write', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.ok(src.includes("const datesRoutes = createDatesRoutes({ readBoard: () => readFile(TODOS_PATH, 'utf8') });"));
  const guard = src.indexOf('const routes = withHostGuard(async (req, res) => {'), token = src.indexOf('if (await tokenOnTcp(req, res)) return;', guard);
  const routed = src.indexOf("if (datesRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return datesRoutes.handler(req, res);");
  const api = src.indexOf("if (req.url.startsWith('/api/')) return api(req, res);");
  assert.ok(guard > 0 && guard < token && token < routed && routed < api);
  assert.equal(src.match(/\bdatesRoutes\b/g).length, 3, 'and nowhere else, the ingest\'s socket included');
  for (const f of ['dates-feed.mjs', 'dates-routes.mjs']) {
    const own = await readFile(new URL(`../lib/${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(own, /setInterval|setTimeout|sendAlert|notify\(|node:fs|child-process|writeFile|fetch\(|Date\.now|new Date/, f);
  }
});
