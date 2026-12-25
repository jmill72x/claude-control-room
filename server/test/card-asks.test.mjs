// The day's approval cards by who asked and for what (README "The day's cards, by who and what"):
// the family of a step (lib/card-family.mjs), who asked, how it ended and how long it stood
// (lib/card-line.mjs, askOf), and what is kept of it (lib/card-count.mjs). Every command, name
// and time here is invented; the files are in a temp folder, and nothing touches :8322 or data/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FAMILIES, lineFamily, cardFamily } from '../lib/card-family.mjs';
import { createCardCount, ASKERS, ENDS, ROWS_MAX, STOOD_MAX, DAY_MAX, COUNT_DAYS, CARD_COUNT_FILE_MAX_BYTES } from '../lib/card-count.mjs';
import { createCardLines, askOf } from '../lib/card-line.mjs';
import { createChatStore } from '../lib/chat-store.mjs';
import { createReminderFile } from '../lib/reminders.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

const MIN = 60e3;
const NAMES = ['Chief', 'Builder', 'The Reviewer'];

test('a line\'s family is read off its commands\' first words, whatever else is on it', () => {
  const lines = {
    land: ['~/Projects/jarvis/bin/commit-check-card app --commit "Invented words" --land main', 'cd /srv/app && /srv/bin/commit-check app --merge x', 'git status; commit-check-card app --commit x \u2014 --land y'],
    restart: ['launchctl kickstart -k gui/501/com.example.dash', 'git log -1 && launchctl bootout gui/501/x', '/srv/bin/jarvis-recover', 'jarvis-start --restart'],
    'git-change': ['git commit -m x', 'cd /srv/app && git -C /srv/app push', 'git status && git add notes.md', 'git branch -D old', 'git stash', 'git worktree add ../x', 'git -c a.b=c rebase main', 'git tag v1', 'for f in a b; do git checkout $f; done'],
    'git-read': ['git status', '/usr/bin/git -C /srv/app diff --stat', 'cd /srv/app && git log -3 | head', 'H=$(git rev-parse HEAD); echo $H', 'git --no-pager show HEAD:notes.md > /tmp/x', 'git branch', 'git branch --show-current', 'git worktree list', 'git stash list', 'git --version', 'D=$TMPDIR/x; git diff "$D"'],
    tests: ['node --test test/kite.test.mjs', 'cd /srv/app && npm test', 'npm run test:unit', 'python3 -m unittest discover', 'python3 -m pytest -q', 'npx vitest run', 'timeout 60 pytest'],
    write: ['cp a b', 'mkdir -p /srv/app/x && cat /srv/app/y', 'rm -f /srv/x', 'cat > /srv/app/kite.txt <<\'EOF\'\na kite \u2013 red\nEOF', 'echo hello > /srv/x', 'printf x >> /srv/x', 'sed -i "" s/a/b/ /srv/x'],
    read: ['cat /srv/app/notes.txt', 'cd /srv/app; ls -la', 'sed -n 1,20p /srv/x', 'grep -rn kite /srv/app', 'cat /srv/a > /srv/b', 'launchctl list', 'export A=1; sleep 2; head -3 /srv/x', 'wc -l /srv/caf\u00e9.txt', 'if [ -f /srv/x ]; then cat /srv/x; fi'],
    // A path as the first word: somebody's own program, whatever it is called.
    script: ['/srv/app/bin/kite-report --all', '/srv/bin/jarvis-start --help', '~/bin/kite', './kite.sh', 'node /srv/app/kite.mjs', 'python3 - <<\'EOF\'\nprint(1)\nEOF', 'commit-check-card --help', 'env A=b bash x.sh', 'npm run build'],
    other: ['', 'kite --up', '$KITE up', 'cd /srv/app', 'echo hello', '"', 'git', 'git $SUB', 'curl -s http://127.0.0.1:9/x']
  };
  assert.deepEqual([...Object.keys(lines), 'agent'].sort(), [...FAMILIES].sort());
  for (const [family, all] of Object.entries(lines)) for (const line of all) assert.equal(lineFamily(line), family, JSON.stringify(line));
  for (const none of [null, undefined, 7, {}, []]) assert.equal(lineFamily(none), 'other');
});

test('a card\'s family: by its tool, and a Bash card\'s by its exact text or else its preview', () => {
  const tools = { Agent: 'agent', Read: 'read', Glob: 'read', Grep: 'read', Edit: 'write', Write: 'write', NotebookEdit: 'write', WebFetch: 'other', mcp__kite__fly: 'other', toString: 'other', constructor: 'other' };
  for (const [tool, family] of Object.entries(tools)) assert.equal(cardFamily({ tool, inputPreview: '{"file_path":"/srv/x"}' }), family, tool);
  assert.equal(cardFamily({ tool: 'Bash', exact: 'git log', inputPreview: '{"command":"cat x"}' }), 'git-read');
  // The exact text is dropped as a card closes, and a restart never has it.
  assert.equal(cardFamily({ tool: 'Bash', exact: null, inputPreview: '{"command":"git log"}' }), 'git-read');
  for (const p of [{ tool: 'Bash', exact: null, inputPreview: null }, { tool: 'Bash', inputPreview: 'git log' }, { tool: 'Bash', inputPreview: '{"command":7}' }, {}, null, 'x']) assert.equal(cardFamily(p), 'other');
});

test('a long or odd line is read in a moment', () => {
  for (const line of ['git log; '.repeat(440), '$('.repeat(1900), `cat > /srv/x <<'EOF'\n${'\u2014 a\n'.repeat(5000)}`, '"'.repeat(3999), 'env '.repeat(990), '\u00e9'.repeat(4000)]) {
    const t0 = process.hrtime.bigint();
    assert.ok(FAMILIES.includes(lineFamily(line)));
    assert.ok(Number(process.hrtime.bigint() - t0) / 1e6 < 200, line.slice(0, 20));
  }
});

// ---- who asked, how it ended, how long it stood ----

const T0 = new Date(2031, 2, 5, 12).getTime();
const HOLD = 15 * MIN;

// A real chat store with the lines and the count over it, as server.mjs joins them. `who` is what
// the sessions pass would say. `again()` is this server started anew on the same files.
async function world(t, { who = () => null, clock = { t: T0 }, dir = null } = {}) {
  dir ??= await mkdtemp(join(tmpdir(), 'card-asks-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const said = [];
  const w = { dir, clock, said, who };
  const now = () => clock.t;
  w.store = createChatStore({ dir: join(dir, 'chat'), now, log: () => {} });
  await w.store.load();
  w.path = join(dir, 'card-count.json');
  w.count = createCardCount({ store: createReminderFile(w.path, { maxBytes: CARD_COUNT_FILE_MAX_BYTES }), now, log: l => said.push(l) });
  await w.count.load();
  w.lines = createCardLines({ store: w.store, lead: 'Chief', who: p => w.who(p), names: () => true, agentName: k => (k === 'builder' ? 'Builder' : null), counted: (key, card) => { w.wrote = w.count.note(key, card, NAMES); }, now, log: l => said.push(l) });
  w.store.subscribe(e => { if (e?.type === 'permission-closed') w.lines.ended(e.request); });
  w.hello = () => { w.store.channelHello({ pid: 4101, startedAt: T0 - 60 * MIN }); w.store.setPermissionHold(HOLD, { refuses: HOLD }); w.store.noteChannelAlive(clock.t); };
  w.hello();
  w.open = async (requestId, command, tool = 'Bash') => {
    await w.store.openPermission({ requestId, tool, description: 'DESCRIPTION-WORD', inputPreview: JSON.stringify({ command }), relayedAt: clock.t }, { assess: () => ({ denyOnly: [], why: null, exact: tool === 'Bash' ? command : null }) });
    // (A page gets it.)
    w.lines.lineOf(w.store.permission(requestId));
  };
  w.rows = () => w.count.view().days.at(-1)?.asks ?? null;
  w.again = async () => { await w.store.flushPermissions(); await w.wrote; return world(t, { who: w.who, clock, dir }); };
  return w;
}
const row = (who, family, more) => ({ ...(who.name ? { who: 'run', name: who.name } : { who }), family, allowed: 0, denied: 0, ranOut: 0, elsewhere: 0, closed: 0, minutes: 0, ...more });

test('each card is counted once under who asked and what for, by how it ended and for how long it stood', async t => {
  const w = await world(t);
  const by = { aaaaa: { own: true }, bbbbb: { own: false, run: 'Builder' }, ccccc: { own: false, run: 'Builder' }, ddddd: { own: false, run: null }, eeeee: { own: false, run: 'Somebody Else' } };
  w.who = p => by[p.requestId] ?? null;
  await w.open('aaaaa', 'launchctl kickstart -k gui/501/com.example.dash');
  w.clock.t += 3 * MIN;
  await w.store.answerPermission('aaaaa', 'allow', 'phone');
  await w.open('bbbbb', 'git log -3');
  w.clock.t += 2 * MIN;
  await w.store.answerPermission('bbbbb', 'deny', 'phone');
  await w.open('ccccc', 'cd /srv/app && git status');
  w.clock.t += 4 * MIN;
  await w.store.answerPermission('ccccc', 'allow', 'phone');
  assert.deepEqual(w.rows(), [row('lead', 'restart', { allowed: 1, minutes: 3 }), row({ name: 'Builder' }, 'git-read', { allowed: 1, denied: 1, minutes: 6 })]);
  // A subagent with no roster name, and a name the roster doesn't have: a subagent, and no name.
  await w.open('ddddd', 'cat /srv/x');
  await w.store.answerPermission('ddddd', 'allow', 'phone');
  await w.open('eeeee', 'cat /srv/x');
  await w.store.answerPermission('eeeee', 'allow', 'phone');
  assert.deepEqual(w.rows().at(-1), row('run', 'read', { allowed: 2 }));
  // The two counts say the same number of cards.
  const [day] = w.count.view().days;
  assert.equal(Object.values(day.counts).reduce((a, b) => a + b, 0), 5);
  assert.equal(day.asks.flatMap(r => ENDS.map(e => r[e])).reduce((a, b) => a + b, 0), 5);
});

test('a card answered before its asker is known is counted as not known, and never by what it asks', async t => {
  const w = await world(t);
  await w.open('aaaaa', 'git log -3');
  await w.store.answerPermission('aaaaa', 'allow', 'phone');
  // Not even an agent's start, which only the lead makes today.
  await w.open('bbbbb', '', 'Agent');
  await w.store.answerPermission('bbbbb', 'allow', 'phone');
  assert.deepEqual(w.rows(), [row('unknown', 'git-read', { allowed: 1 }), row('unknown', 'agent', { allowed: 1 })]);
  // Found after a page last got the card: what is known as it ends counts.
  await w.open('ccccc', 'cat /srv/x');
  w.who = () => ({ own: false, run: 'Builder' });
  await w.store.answerPermission('ccccc', 'allow', 'phone');
  assert.deepEqual(w.rows().at(-1), row({ name: 'Builder' }, 'read', { allowed: 1 }));
  // Known once, and gone as it ends: what its line said.
  await w.open('ddddd', 'cat /srv/x');
  w.who = () => null;
  await w.store.answerPermission('ddddd', 'allow', 'phone');
  assert.deepEqual(w.rows().at(-1), row({ name: 'Builder' }, 'read', { allowed: 2 }));
});

test('one that runs out stood until the channel refuses it; the channel\'s word after it counts nothing more', async t => {
  const w = await world(t, { who: () => ({ own: true }) });
  await w.open('aaaaa', 'cat /srv/x');
  const relayedAt = w.clock.t;
  w.clock.t += 14 * MIN + 5e3; // the page's own time for it, a minute short of the channel's
  w.store.noteChannelAlive(w.clock.t);
  w.store.openPermissions();
  assert.equal(w.store.permission('aaaaa').state, 'expired');
  const p = w.store.permission('aaaaa');
  assert.deepEqual(w.rows(), [row('lead', 'read', { ranOut: 1, minutes: 15 })]);
  w.lines.ended({ ...p, state: 'refused' });
  assert.equal(w.rows()[0].ranOut, 1);
  // By its own numbers: refused while it was still open here, and with no limit of the channel's.
  const lead = { who: 'lead' }, base = { tool: 'Read', relayedAt };
  assert.deepEqual(askOf({ ...base, state: 'refused', refuses: 15 * MIN }, lead, null, 'Chief', relayedAt + 15 * MIN + 20e3), { who: 'lead', run: null, family: 'read', end: 'ranOut', minutes: 15 });
  assert.equal(askOf({ ...base, state: 'expired', timedOut: true, refuses: 15 * MIN }, lead, null, 'Chief', relayedAt + 14 * MIN).minutes, 15);
  assert.equal(askOf({ ...base, state: 'expired', timedOut: true, refuses: null }, lead, null, 'Chief', relayedAt + 40 * MIN).minutes, 40);
  // One whose channel went away ran out of nothing, and a clock set back takes no minutes off.
  assert.deepEqual(askOf({ ...base, state: 'expired', ended: 'channel' }, lead, null, 'Chief', relayedAt + 9 * MIN), { who: 'lead', run: null, family: 'read', end: 'closed', minutes: 0 });
  assert.equal(askOf({ ...base, state: 'allowed' }, lead, null, 'Chief', relayedAt - 9 * MIN).minutes, 0);
  assert.equal(askOf({ tool: 'Read', state: 'allowed' }, null, null, 'Chief', relayedAt).minutes, 0);
});

test('one closed as answered elsewhere says so, and no time: when it was answered is not known', async t => {
  const w = await world(t, { who: () => ({ own: false, run: 'Builder' }) });
  await w.open('aaaaa', 'node /srv/app/kite.mjs');
  w.clock.t += 9 * MIN;
  w.store.closePermissionsElsewhere({ upTo: w.clock.t, event: 'its own thread', ids: new Set(['aaaaa']) });
  assert.deepEqual(w.rows(), [row({ name: 'Builder' }, 'script', { elsewhere: 1 })]);
});

test('a restart between the card and its end: counted once, by its preview, from when it was asked', async t => {
  const first = await world(t, { who: () => ({ own: false, run: 'Builder' }) });
  await first.open('aaaaa', 'git status');
  await first.open('bbbbb', 'cat /srv/x');
  await first.store.answerPermission('bbbbb', 'allow', 'phone');
  first.clock.t += 2 * MIN;
  const w = await first.again();
  assert.deepEqual(w.rows(), [row({ name: 'Builder' }, 'read', { allowed: 1 })], 'what was counted is kept');
  w.clock.t += 1 * MIN;
  w.store.settleRestored(new Map([['aaaaa', true]]));
  const p = w.store.permission('aaaaa');
  assert.equal(p.state, 'open');
  assert.equal(p.exact, null, 'no exact text comes back');
  w.clock.t += 1 * MIN;
  await w.store.answerPermission('aaaaa', 'allow', 'phone');
  assert.deepEqual(w.rows(), [row({ name: 'Builder' }, 'read', { allowed: 1 }), row({ name: 'Builder' }, 'git-read', { allowed: 1, minutes: 4 })]);
});

// ---- what is kept ----

const at = (d, h = 12) => new Date(2031, 0, d, h).getTime();
async function counter(t, now = at(5)) {
  const dir = await mkdtemp(join(tmpdir(), 'card-asks-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const path = join(dir, 'card-count.json'), clock = { t: now }, lines = [];
  const start = async () => { const c = createCardCount({ store: createReminderFile(path, { maxBytes: CARD_COUNT_FILE_MAX_BYTES }), now: () => clock.t, log: l => lines.push(l) }); await c.load(); return c; };
  return { dir, path, clock, lines, start, c: await start() };
}
const CARD = { who: 'run', run: 'Builder', family: 'git-read', end: 'allowed', minutes: 3 };

test('no word of a command can reach the file, the log or a page, whatever the count is handed', async t => {
  const w = await world(t, { who: () => ({ own: false, run: 'Builder' }) });
  const secret = ['KITEWORD', 'BRIEFWORD', 'DESCRIPTION-WORD', '/srv', 'zebra'];
  const lines = ['cd /srv/KITEWORD && git log zebra', '/srv/KITEWORD/zebra', 'KITEWORD', 'git KITEWORD', 'KITEWORD=1 zebra', 'echo KITEWORD > /srv/zebra', '"KITEWORD'];
  for (const [i, line] of lines.entries()) { const id = `aaaa${'abcdefghij'[i]}`; await w.open(id, line); await w.store.answerPermission(id, i % 2 ? 'allow' : 'deny', 'phone'); }
  // And straight into the count: every field that is no fixed word, in every place.
  for (const x of ['KITEWORD zebra', 'KITEWORD', 'toString', '__proto__', 'lead|KITEWORD', 'run:KITEWORD', '', null, undefined, 7, {}, ['KITEWORD']]) {
    w.count.note(x, { who: x, run: x, family: x, end: x, minutes: x }, NAMES);
    w.count.note('reads', { who: 'run', run: x, family: x, end: x, minutes: 1, command: 'KITEWORD' }, NAMES);
    w.count.note('reads', x, NAMES);
    w.count.note('reads', { ...CARD, run: 'KITEWORD' }, Array.isArray(x) ? undefined : x);
  }
  w.clock.t = at(400);
  await w.count.note('reads', CARD, NAMES);
  const file = await readFile(w.path, 'utf8');
  for (const text of [file, JSON.stringify(w.count.view()), w.said.join('\n')]) for (const word of secret) assert.ok(!text.includes(word), `${word} in ${text.slice(0, 200)}`);
  // Every key of the file is off a list.
  for (const rows of Object.values(JSON.parse(file).asks)) for (const [key, r] of Object.entries(rows)) {
    const [who, family] = key.split('|');
    assert.ok(ASKERS.includes(who) || who === 'run:Builder', key);
    assert.ok(FAMILIES.includes(family), key);
    assert.ok(r.every(n => Number.isInteger(n)), key);
  }
});

test('sixty days are kept and a page gets seven; the sixty-first takes the first day\'s rows along', async t => {
  const m = await counter(t, at(1));
  for (let d = 1; d <= COUNT_DAYS + 1; d++) { m.clock.t = at(d); await m.c.note('reads', CARD, NAMES); }
  const file = JSON.parse(await readFile(m.path, 'utf8'));
  assert.equal(Object.keys(file.asks).length, COUNT_DAYS);
  assert.deepEqual(Object.keys(file.asks), Object.keys(file.days));
  assert.ok(!Object.hasOwn(file.asks, '2031-01-01'));
  assert.equal(m.c.view().days.length, 7);
  // A restart reads it back as it was, and it goes on from there.
  const again = await m.start();
  assert.deepEqual(again.view(), m.c.view());
  await again.note('reads', CARD, NAMES);
  assert.deepEqual(again.view().days.at(-1).asks, [row({ name: 'Builder' }, 'git-read', { allowed: 2, minutes: 6 })]);
  assert.ok(!m.lines.some(l => l.includes('Builder')), 'the log\'s line stays the one by kind');
});

test('a day, a row and a card each have a most, and the fullest file is still read', async t => {
  const m = await counter(t);
  const names = Array.from({ length: 20 }, (_, i) => `Agent ${'abcdefghijklmnopqrst'[i]}${'x'.repeat(33)}`);
  for (const run of names) for (const family of FAMILIES) await m.c.note('reads', { ...CARD, run, family, minutes: 9e9 }, names);
  const rows = m.c.view().days[0].asks;
  assert.equal(rows.length, ROWS_MAX + 1);
  assert.deepEqual(rows.at(-1), row('unknown', 'other', { allowed: 200 - ROWS_MAX, minutes: (200 - ROWS_MAX) * STOOD_MAX }));
  assert.equal(rows[0].minutes, STOOD_MAX);
  assert.equal(rows.reduce((n, r) => n + r.allowed, 0), m.c.view().days[0].counts.reads);
  const file = JSON.parse(await readFile(m.path, 'utf8'));
  const [rowsOfDay] = Object.values(file.asks);
  const full = Object.fromEntries(Object.keys(rowsOfDay).map(k => [k, [DAY_MAX, DAY_MAX, DAY_MAX, DAY_MAX, DAY_MAX, DAY_MAX * STOOD_MAX]]));
  const days = Array.from({ length: COUNT_DAYS }, (_, i) => { const d = new Date(2030, 10, 7 + i, 12); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  const text = JSON.stringify({ v: 1, logged: days[0], days: Object.fromEntries(days.map(d => [d, { land: DAY_MAX, agent: DAY_MAX, changes: DAY_MAX, reads: DAY_MAX, unknown: DAY_MAX }])), asks: Object.fromEntries(days.map(d => [d, full])) });
  assert.ok(text.length < CARD_COUNT_FILE_MAX_BYTES, String(text.length));
  await writeFile(m.path, text);
  const c = await m.start();
  assert.deepEqual(m.lines, []);
  assert.equal(c.view().days.length, 7);
  m.clock.t = new Date(2031, 0, 5, 12).getTime();
  await c.note('reads', { ...CARD, run: names[0], family: 'land' }, names);
  const top = c.view().days.at(-1).asks[0];
  assert.deepEqual([top.allowed, top.minutes], [DAY_MAX, DAY_MAX * STOOD_MAX]);
});

test('a file from before the rows is read, a server from before them reads this one, and a damaged one is set aside', async t => {
  const old = { v: 1, logged: null, days: { '2031-01-05': { land: 2 } } };
  const m = await counter(t);
  await writeFile(m.path, JSON.stringify(old));
  const c = await m.start();
  assert.deepEqual(c.view(), { days: [{ day: '2031-01-05', counts: { land: 2 } }] });
  await c.note('land', { ...CARD, family: 'land' }, NAMES);
  const file = JSON.parse(await readFile(m.path, 'utf8'));
  assert.deepEqual(file, { v: 1, logged: null, days: { '2031-01-05': { land: 3 } }, asks: { '2031-01-05': { 'run:Builder|land': [1, 0, 0, 0, 0, 3] } } });
  assert.deepEqual(m.lines, []);
  // An ending that is on no list is one that just closed: no card goes missing from the rows.
  await c.note('land', { ...CARD, family: 'land', end: 'KITEWORD', minutes: 0 }, NAMES);
  assert.deepEqual(c.view().days[0].asks, [row({ name: 'Builder' }, 'land', { allowed: 1, closed: 1, minutes: 3 })]);
  // An agent that has left the roster keeps its name in the days it asked.
  assert.equal((await m.start()).view().days[0].asks[0].name, 'Builder');
  const good = [1, 0, 0, 0, 0, 3];
  const bad = [[], 'x', null, { '2031-01-04': { 'lead|read': good } }, { '2031-01-05': [] }, ...[['lead', good], ['lead|KITEWORD', good], ['KITEWORD|read', good], ['run:<b>|read', good], ['run:|read', good], ['lead|read|x', good], ['lead|read', [1, 0, 0, 0, 0]], ['lead|read', [0, 0, 0, 0, 0, 3]], ['lead|read', [1.5, 0, 0, 0, 0, 3]], ['lead|read', [-1, 1, 0, 0, 0, 3]], ['lead|read', [DAY_MAX + 1, 0, 0, 0, 0, 3]], ['lead|read', ['1', 0, 0, 0, 0, 3]], ['lead|read', [1, 0, 0, 0, 0, 1e12]], ['lead|read', { 0: 1 }]].map(([k, r]) => ({ '2031-01-05': { [k]: r } })), { '2031-01-05': Object.fromEntries(Array.from({ length: ROWS_MAX + 2 }, (_, i) => [`run:A${i}|read`, good])) }];
  for (const [i, asks] of bad.entries()) {
    const b = await counter(t);
    await writeFile(b.path, JSON.stringify({ ...old, asks }));
    assert.deepEqual((await b.start()).view(), { days: [] }, `bad ${i}`);
    assert.equal(b.lines.length, 1, `bad ${i}`);
    assert.ok((await readdir(b.dir)).includes('card-count.json.damaged'), `bad ${i}`);
  }
});

guardLivePort(test, assert);
