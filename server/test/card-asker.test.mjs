// Who asked for a card, from its first second (lib/card-asker.mjs): the lead's own prompt hook
// writes it down as the card opens. A label only: these tests hold that a missing, late, odd or
// forged line leaves the card as it was, or shows a wrong name until the transcripts speak, and
// that nothing but the card's lines ever hears it. Every name, id and time is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile, symlink, link, chmod, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createCardAsker, askersIn, LOOKS_MS, LINES_MAX, ALONE_MS, PUSH_WAIT_MS, NOTES_MAX_BYTES, NOTE_BEFORE_MS, NOTE_AFTER_MS } from '../lib/card-asker.mjs';
import { createCardLines, whoNow } from '../lib/card-line.mjs';
import { cardWaits } from '../lib/approval-wait.mjs';
import { readOwnFile } from '../lib/own-file.mjs';

const T = 1794380000000;
const SID = 'aaaaaaaa-0000-4000-8000-000000000001';
const NAMES = { builder: 'Builder', reviewer: 'Reviewer' };
const nameOf = type => NAMES[type] ?? null;
// A line as the hook writes it (its keys in order, its seconds a fraction): `by` only for a subagent.
const line = (by = null, { at = T + 40, tool = 'Bash' } = {}) => `${JSON.stringify({ at: at / 1e3, ...(by === null ? {} : { by }), summary: 'Invented words', tool })}\n`;
const card = (extra = {}) => ({ requestId: 'abcde', tool: 'Bash', relayedAt: T, state: 'open', messageId: 'm1', inputPreview: '{"command":"ls"}', description: 'Invented', ...extra });

// An asker over a scratch folder, whose timers the test runs.
async function setup({ sessions = () => [SID], read } = {}) {
  const env = { t: T, timers: [], changes: 0 };
  env.dir = await mkdtemp(join(tmpdir(), 'asker-'));
  env.file = join(env.dir, `${SID}.asks`);
  env.write = text => writeFile(env.file, text, { mode: 0o600 });
  env.asker = createCardAsker({ dir: env.dir, sessions, nameOf, onChange: () => { env.changes++; }, now: () => env.t, setTimer: (fn, ms) => { env.timers.push({ fn, at: env.t + ms }); }, ...(read ? { read } : {}) });
  env.to = async ms => {
    env.t = T + ms;
    const due = env.timers.filter(x => x.at <= env.t);
    env.timers = env.timers.filter(x => x.at > env.t);
    for (const x of due) x.fn();
    // The looks read real files: wait until they are through.
    for (let i = 0; i < 50; i++) await new Promise(r => setImmediate(r));
    await new Promise(r => setTimeout(r, 5));
  };
  env.who = (p = card(), refs = null, found = null) => env.asker.whose(p, refs, found);
  env.close = () => rm(env.dir, { recursive: true, force: true });
  return env;
}

test('the asker is known at the first look: an agent by its roster name, the lead by a line that names nobody', async () => {
  for (const [by, want] of [['builder', { own: false, run: 'Builder', hook: true }], [null, { own: true, hook: true }], ['helper-not-listed', { own: false, run: null, hook: true }]]) {
    const env = await setup();
    try {
      await env.write(line('reviewer', { at: T - 60e3 }) + line(by));
      assert.equal(env.who(), null, 'nothing before a look');
      env.asker.look(card());
      await env.to(LOOKS_MS[0]);
      assert.deepEqual(env.who(), want);
      assert.equal(env.changes, 1);
      for (const ms of LOOKS_MS.slice(1)) await env.to(ms);
      assert.deepEqual(env.who(), want);
      assert.equal(env.changes, 1, 'the same answer again is no change');
      assert.equal(env.timers.length, 0, 'and no look is left');
    } finally { await env.close(); }
  }
});

test('a line counts for its own tool and its own seconds only; one that is no line of the hook\'s is passed over', () => {
  const by = (text, tool = 'Bash') => [...askersIn(text, tool, T)];
  assert.deepEqual(by(line('builder')), ['builder']);
  assert.deepEqual(by(line('builder'), 'Agent'), []);
  assert.deepEqual(by(line('builder', { at: T - NOTE_BEFORE_MS - 1 })), []);
  assert.deepEqual(by(line('builder', { at: T + NOTE_AFTER_MS + 1 })), []);
  assert.deepEqual(by(line('builder', { at: T - NOTE_BEFORE_MS + 1 })), ['builder']);
  assert.deepEqual(by(line('builder', { at: T + NOTE_AFTER_MS - 1 })), ['builder']);
  assert.deepEqual(by(`{"at": ${T / 1e3}, "tool": "Ba`), []);
  assert.deepEqual(by(`[]\nnull\n7\n"x"\n\n{"tool":"Bash"}\n{"tool":"Bash","at":"${T / 1e3}"}\n${line('builder')}`), ['builder']);
  // A subagent whose name can't be read is a subagent still, never the lead's own thread.
  assert.deepEqual(by(`{"at":${T / 1e3},"tool":"Bash","by":null}`), ['']);
  assert.deepEqual(by(`{"at":${T / 1e3},"tool":"Bash","by":7}`), ['']);
});

test('two askers near one card: none is said, and a second one that comes later takes the first name off', async () => {
  const env = await setup();
  try {
    await env.write(line('builder') + line(null, { at: T + 90 }));
    env.asker.look(card());
    await env.to(LOOKS_MS[0]);
    assert.equal(env.who(), null);
    assert.equal(env.asker.pushWait(card()), 0, 'no name will come, so nothing waits for it');
    await env.write(line('builder'));
    await env.to(LOOKS_MS[1]);
    assert.equal(env.who(), null, 'one of the two is gone again: still none');
    assert.equal(env.changes, 0);
  } finally { await env.close(); }
  // The second name beside the first, or in its place.
  for (const later of [line('builder') + line('reviewer', { at: T + 1900 }), line('reviewer'), line()]) {
    const next = await setup();
    try {
      await next.write(line('builder'));
      next.asker.look(card());
      await next.to(LOOKS_MS[0]);
      assert.deepEqual(next.who(), { own: false, run: 'Builder', hook: true });
      await next.write(later);
      for (const ms of LOOKS_MS.slice(1)) await next.to(ms);
      assert.equal(next.who(), null);
      assert.equal(next.changes, 2, 'the page hears of the name, and that it is off again');
      assert.ok(LOOKS_MS.at(-1) > NOTE_AFTER_MS, 'the last look is past the window');
    } finally { await next.close(); }
  }
});

test('a look that finds no file, or one the hook has started again, takes no name off', async () => {
  for (const later of [env => rm(env.file), env => env.write(line('reviewer', { at: T + 100, tool: 'Agent' })), env => env.write(' '.repeat(NOTES_MAX_BYTES + 1))]) {
    const env = await setup();
    try {
      await env.write(line('builder'));
      env.asker.look(card());
      await env.to(LOOKS_MS[0]);
      await later(env);
      for (const ms of LOOKS_MS.slice(1)) await env.to(ms);
      assert.deepEqual(env.who(), { own: false, run: 'Builder', hook: true });
      assert.equal(env.changes, 1);
    } finally { await env.close(); }
  }
});

test('only the last lines of a file are parsed, and a card\'s own is among them', () => {
  const by = text => [...askersIn(text, 'Bash', T)];
  assert.deepEqual(by('x\n'.repeat(5000) + line('builder')), ['builder']);
  assert.deepEqual(by(line('builder') + 'x\n'.repeat(LINES_MAX - 1)), ['builder']);
  assert.deepEqual(by(line('builder') + 'x\n'.repeat(LINES_MAX)), []);
  let parsed = 0;
  const real = JSON.parse;
  JSON.parse = (...a) => { parsed++; return real(...a); };
  try { askersIn('x\n'.repeat(30000), 'Bash', T); } finally { JSON.parse = real; }
  assert.equal(parsed, LINES_MAX);
});

test('the transcripts\' word wins once it is there, for good: over a forged name, when it can\'t tell, and after its threads are forgotten', async () => {
  const refs = [{ sessionId: SID, agent: 'k1', name: 'Bash', toolAt: T - 100 }];
  for (const found of [{ own: true }, { own: false, run: 'Builder', runKind: 'build' }, null]) {
    const env = await setup();
    try {
      await env.write(line('reviewer'));
      env.asker.look(card());
      await env.to(LOOKS_MS[0]);
      assert.deepEqual(env.who(), { own: false, run: 'Reviewer', hook: true });
      assert.deepEqual(env.who(card(), [], null), { own: false, run: 'Reviewer', hook: true }, 'a pass that found no thread says nothing yet');
      assert.deepEqual(env.who(card(), refs, found), found);
      for (const ms of LOOKS_MS.slice(1)) await env.to(ms);
      assert.equal(env.who(card(), null, null), null, 'the hook\'s name does not come back');
      assert.deepEqual(env.who(card(), refs, found), found);
    } finally { await env.close(); }
  }
});

test('with no word from the transcripts the hook\'s ends after three minutes, and is one card\'s only', async () => {
  const env = await setup();
  try {
    await env.write(line('builder'));
    env.asker.look(card());
    await env.to(LOOKS_MS[0]);
    assert.equal(env.who(card({ requestId: 'fghij' })), null);
    assert.equal(env.who(card({ relayedAt: T + 1 })), null, 'the same request id, come round again');
    env.t = T + ALONE_MS - 1;
    assert.deepEqual(env.who(), { own: false, run: 'Builder', hook: true });
    env.t = T + ALONE_MS;
    assert.equal(env.who(), null);
  } finally { await env.close(); }
});

test('a file that is missing, too long, a link, a pipe, open to others or never ends a read: the card is as it was', async t => {
  const cases = {
    missing: async () => {},
    'too long': env => env.write(line('builder') + ' '.repeat(NOTES_MAX_BYTES)),
    'a symlink': async env => { await writeFile(join(env.dir, 'x'), line('builder'), { mode: 0o600 }); await symlink(join(env.dir, 'x'), env.file); },
    'a hard link': async env => { await env.write(line('builder')); await link(env.file, join(env.dir, 'y')); },
    'a pipe': async env => { assert.equal(spawnSync('/usr/bin/mkfifo', [env.file]).status, 0); },
    'open to others': async env => { await env.write(line('builder')); await chmod(env.file, 0o666); }
  };
  for (const [name, make] of Object.entries(cases)) {
    await t.test(name, async () => {
      const env = await setup();
      try {
        await make(env);
        env.asker.look(card());
        for (const ms of LOOKS_MS) await env.to(ms);
        assert.equal(env.who(), null);
        assert.deepEqual(env.who(card(), null, { own: true }), { own: true });
        assert.equal(env.changes, 0);
      } finally { await env.close(); }
    });
  }
  for (const [name, read] of [['a read that never ends', () => new Promise(() => {})], ['a read that fails', async () => { throw new Error('invented'); }]]) {
    await t.test(name, async () => {
      const env = await setup({ read });
      try {
        env.asker.look(card());
        for (const ms of LOOKS_MS) await env.to(ms);
        assert.equal(env.who(), null);
      } finally { await env.close(); }
    });
  }
  await t.test('a session id that is no id reads no file', async () => {
    const asked = [];
    const env = await setup({ sessions: () => ['../../x', 7, SID], read: async path => { asked.push(path); return 'missing'; } });
    try {
      env.asker.look(card());
      await env.to(LOOKS_MS[0]);
      assert.deepEqual(asked, [env.file]);
    } finally { await env.close(); }
  });
});

test('a new session with no file yet does not hide the name in the one before it', async () => {
  const newer = 'aaaaaaaa-0000-4000-8000-000000000002';
  for (const read of [undefined, async (path, opts) => (path.includes(newer) ? null : readOwnFile(path, opts))]) {
    const env = await setup({ sessions: () => [newer, SID], read });
    try {
      await env.write(line('builder'));
      env.asker.look(card());
      await env.to(LOOKS_MS[0]);
      assert.deepEqual(env.who(), { own: false, run: 'Builder', hook: true });
    } finally { await env.close(); }
  }
});

test('the first notification waits half a second at most, and not at all once the asker is known or for a card put back', async () => {
  const env = await setup();
  try {
    assert.equal(env.asker.pushWait(card()), PUSH_WAIT_MS);
    env.t = T + 200;
    assert.equal(env.asker.pushWait(card()), PUSH_WAIT_MS - 200);
    env.t = T + PUSH_WAIT_MS + 1;
    assert.equal(env.asker.pushWait(card()), 0);
    env.t = T - 5000;
    assert.equal(env.asker.pushWait(card()), PUSH_WAIT_MS, 'a clock that went back adds nothing');
    env.t = T;
    assert.equal(env.asker.pushWait(card({ restored: true })), 0);
    assert.equal(env.asker.pushWait(null), 0);
    await env.write(line('builder'));
    env.asker.look(card());
    await env.to(LOOKS_MS[0]);
    assert.equal(env.asker.pushWait(card()), 0);
    env.asker.look({});
    env.asker.look(null);
    assert.equal(env.timers.length, LOOKS_MS.length - 1, 'a card with no id or time is not looked for');
  } finally { await env.close(); }
});

test('on the card and in its log line a card answered within seconds has its asker; in the day\'s count it has none', async () => {
  const env = await setup();
  try {
    await env.write(line('builder'));
    const p = card(), open = [p], drawn = [], log = [], counted = [];
    const lines = createCardLines({
      store: { openPermissions: () => open, redrawPermission: q => { drawn.push(lines.lineOf(q)); return true; }, publicPermission: () => ({}) },
      lead: 'Chief', now: () => env.t, log: l => log.push(l), counted: (key, c) => counted.push(c),
      who: q => asker.whose(q, null, whoNow(cardWaits([q], { threadsOf: () => null, leadName: 'Chief' })[0])), askerWait: q => asker.pushWait(q)
    });
    const asker = createCardAsker({ dir: env.dir, sessions: () => [SID], nameOf, onChange: () => lines.refresh(), now: () => env.t, setTimer: (fn, ms) => { env.timers.push({ fn, at: env.t + ms }); } });
    assert.equal(lines.lineOf(p).who, null);
    assert.equal(lines.pushWait(p), PUSH_WAIT_MS);
    asker.look(p);
    await env.to(LOOKS_MS[0]);
    assert.equal(drawn.length, 1, 'drawn again at once, not at the next look every five seconds');
    assert.equal(drawn[0].who, 'run');
    assert.equal(drawn[0].run, 'Builder');
    assert.ok(!('hook' in drawn[0]), 'the page is not told where the name is from');
    assert.equal(lines.pushWait(p), 0);
    assert.match(lines.pushBody(), /Only Builder waits until you answer\.$/);
    env.t = T + 4000;
    p.state = 'allowed';
    lines.ended(p);
    assert.match(log[0], /allowed after 0 min: .*, a subagent's \(Builder\)$/);
    assert.deepEqual([counted[0].who, counted[0].run], ['unknown', null], 'no transcript has said it');
  } finally { await env.close(); }
});

// The day's count, which the week's event reads: only who the transcripts named (askOf). `says` is what
// server.mjs's `who` answers, in turn: at the line, at each refresh, and as the card ends.
test('the count takes a name once the transcripts said it, and keeps it when they are read no more', () => {
  const count = (...says) => {
    let at = 0, out = null;
    const p = card();
    const lines = createCardLines({ store: { openPermissions: () => [p], redrawPermission: q => { lines.lineOf(q); return true; }, publicPermission: () => ({}) }, lead: 'Chief', now: () => T + 9e3, log: () => {}, counted: (key, c) => { out = c; }, who: () => says[at] });
    lines.lineOf(p);
    for (at = 1; at < says.length - 1; at++) lines.refresh();
    p.state = 'allowed';
    lines.ended(p);
    return [out.who, out.run];
  };
  const builder = { own: false, run: 'Builder' }, own = { own: true }, hook = v => ({ ...v, hook: true });
  assert.deepEqual(count(null, hook(builder), hook(builder)), ['unknown', null], 'the hook alone');
  assert.deepEqual(count(null, hook(own), hook(own)), ['unknown', null]);
  assert.deepEqual(count(null, hook(own), null), ['unknown', null], 'nor what the line last said');
  assert.deepEqual(count(null, hook(builder), builder), ['run', 'Builder'], 'found as it ends');
  assert.deepEqual(count(hook(builder), builder, null), ['run', 'Builder'], 'the same name, so the line was not sent again');
  assert.deepEqual(count(hook(builder), own, own), ['lead', null], 'the transcripts over the hook');
  assert.deepEqual(count(own, null, null), ['unknown', null], 'they can no longer tell');
  assert.deepEqual(count(null, { own: false, run: null }, null), ['run', null], 'an agent that is on no list');
});

// server.mjs is not run by a test. What the hook wrote may label a card and nothing else, so the
// server hands it to the card's lines only.
test('server.mjs: the asker goes to the card lines and nowhere else', async () => {
  const src = (await readFile(new URL('../server.mjs', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  const uses = src.split('\n').filter(l => /cardAsker\b/i.test(l)).map(l => l.trim());
  assert.equal(uses.length, 5, uses.join('\n'));
  assert.match(uses[0], /^import \{ createCardAsker \}/);
  assert.match(uses[1], /^const cardAsker = createCardAsker\(\{$/);
  assert.match(uses[2], /e\?\.type === 'permission' && e\.redraw !== true && .*restored !== true\) cardAsker\.look\(e\.request\); \}\);$/);
  assert.match(uses[3], /^who: p => cardAsker\.whose\(p, answeredElsewhere\?\.refsOf\(p\.requestId\) \?\? null, whoNow\(cardWaits\(/);
  assert.match(uses[4], /^askerWait: p => cardAsker\.pushWait\(p\),$/);
  const made = src.slice(src.indexOf('cardLines = createCardLines({'));
  assert.ok(made.indexOf('cardAsker.whose') > 0 && made.indexOf('cardAsker.pushWait') < made.indexOf('\n  });'), 'both inside createCardLines');
  // Nothing else of the server's reads the module.
  const { readdir } = await import('node:fs/promises');
  const lib = new URL('../lib/', import.meta.url);
  for (const f of await readdir(lib)) if (f.endsWith('.mjs') && f !== 'card-asker.mjs') {
    assert.ok(!/from '[^']*card-asker/.test(await readFile(new URL(f, lib), 'utf8')), f);
  }
});

// A subagent of a type that is called as the lead is would read "Only Jarvis waits", as his own prompt does.
test('server.mjs: a subagent whose type is the lead\'s roster name has no name, on every way a type is named', async () => {
  const src = (await readFile(new URL('../server.mjs', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  const def = /const runName = (type => \{\n {2}const name = rosterName\(type\);\n {2}return name === LEAD_NAME \? null : name;\n\});/.exec(src);
  assert.ok(def, 'runName');
  assert.match(src, /nameOf: runName, onChange:/);
  assert.equal(src.match(/typeOf: \(sid, key\) => threadsNow\.get\(sid\)\?\.types\.get\(key\) \?\? null, rosterName: runName\b/g).length, 4);
  assert.doesNotMatch(src, /rosterName\s*\}|nameOf: rosterName|rosterName, /, 'the plain one names sessions only');
  const wait = cardWaits([card()], { threadsOf: () => [{ sessionId: SID, agent: 'k1' }], leadName: 'Chief', typeOf: () => 'chief', rosterName: () => null });
  assert.deepEqual(wait.map(w => [w.own, w.run]), [[false, 'a subagent']], 'still a subagent\'s card');
});
