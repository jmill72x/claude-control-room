// A message of the lead's fits one phone screen (lib/one-screen.mjs), over the channel's own routes
// (lib/chat-socket.mjs) with the real store. Every text is invented. Port: a free one on loopback.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { chmod, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { guardLivePort } from './helpers/no-live-port.mjs';
import { call, makeChatEnv } from './helpers/chat-env.mjs';
import { LISTS } from './helpers/landing-lists.mjs';
import { createSocketRouter, SESSION_HEADER } from '../lib/chat-socket.mjs';
import { killSwitch } from '../lib/kill-file.mjs';
import { createReminderFile } from '../lib/reminders.mjs';
import { localDay } from '../lib/put-off.mjs';
import {
  ASKED_MAX, ASKED_MS, DAYS_KEPT, ONE_SCREEN_KILL_FILE, ONE_SCREEN_ON, SPOOL_FILE, UNASKED_MAX,
  createKept, createOneScreen, editWords, replyWords, sizeOf
} from '../lib/one-screen.mjs';

const MIN = 60e3;
// `n` characters of invented prose, in paragraphs, with no space at either end.
const prose = n => { const s = 'The ferns by the pond got new pots and a little water today.\n\n'.repeat(Math.ceil(n / 62)).slice(0, n); return `${s.slice(0, -1).replace(/^\s/, 'T')}.`; };
const CHOICES = '\n\nWhich pot?\n\n(a) The blue one\n(b) The green one';

// A store, the rule on it and the channel's socket. `spool`, `off`, `count`: the files the rule reads or writes.
async function world(t, opts = {}) {
  const env = await makeChatEnv();
  t.after(() => env.close());
  const state = join(env.dir, 'state');
  await mkdir(state);
  const w = { env, state, logs: [], spool: join(state, SPOOL_FILE), off: join(state, ONE_SCREEN_KILL_FILE), count: join(state, 'count.json'), n: 0 };
  w.screen = createOneScreen({
    chat: env.store, now: env.now, log: l => w.logs.push(l), kept: createKept(w.spool),
    off: killSwitch(w.off, { log: () => {} }), file: createReminderFile(w.count), ...opts
  });
  const router = createSocketRouter({ store: env.store, now: env.now, log: () => {}, oneScreen: w.screen });
  const server = createServer((req, res) => router.handler(req, res));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); return new Promise(r => server.close(r)); });
  const { port } = server.address();
  const { token } = (await call({ port, method: 'POST', path: '/v1/hello', body: { pid: 1 } })).json;
  const post = (path, body) => call({ port, method: 'POST', path, headers: { [SESSION_HEADER]: token }, body });
  w.reply = (text, more = {}) => post('/v1/reply', { clientId: `r-${w.n += 1}`, text, ...more });
  w.edit = (id, text) => post('/v1/edit', { id, text });
  w.jeff = (text = 'how are the ferns?') => env.store.append({ from: 'jeff', text, device: 'a tablet', state: 'queued' });
  w.texts = () => env.store.list({ after: 0, limit: 100 }).filter(m => m.from === 'jarvis').map(m => m.text);
  w.files = async () => (await readdir(join(env.dir, 'chat', 'files'))).length;
  return w;
}
const refused = (r, n, max) => { assert.equal(r.status, 400, r.text); assert.deepEqual(r.json, { error: replyWords(n, max) }); };
const went = r => assert.equal(r.status, 200, r.text);
const file = (text, name = 'the rest.md') => ({ name, type: 'text/markdown', data: Buffer.from(text).toString('base64') });

test('the two numbers at their edge, and nothing of a refused one is stored', async t => {
  const w = await world(t);
  went(await w.reply(prose(500)));
  went(await w.reply(prose(UNASKED_MAX)));
  refused(await w.reply(prose(UNASKED_MAX + 1)), 601, 600);
  await w.jeff();
  went(await w.reply(prose(ASKED_MAX)));
  refused(await w.reply(prose(ASKED_MAX + 1), { files: [file('a whole report')] }), 1201, 1200);
  assert.deepEqual(w.texts().map(x => x.length), [500, 600, 1200]);
  assert.equal(await w.files(), 0, 'the file of a refused message is not kept');
  const month = (await readdir(join(w.env.dir, 'chat'))).find(f => f.startsWith('messages-'));
  assert.equal((await readFile(join(w.env.dir, 'chat', month), 'utf8')).trim().split('\n').length, 4, 'no line on disk for it');
});

test('his message counts for ten minutes: at nine there is room, at eleven there is not', async t => {
  const w = await world(t);
  await w.jeff();
  w.env.clock.t += 9 * MIN;
  went(await w.reply(prose(900)));
  w.env.clock.t += MIN;
  went(await w.reply(prose(901)));
  assert.equal(ASKED_MS, 10 * MIN);
  w.env.clock.t += 1;
  refused(await w.reply(prose(902)), 902, 600);
  w.env.clock.t += MIN;
  refused(await w.reply(prose(900)), 900, 600);
});

test('only a chat message of the owner\'s is him writing: not an event, a stop or a routine\'s post', async t => {
  const w = await world(t);
  await w.env.store.append({ from: 'system', kind: 'event', text: 'an invented event', meta: {} });
  await w.env.store.append({ from: 'jeff', kind: 'stop', text: 'stop', device: 'a tablet', meta: {} });
  await w.env.store.append({ from: 'jarvis', kind: 'chat', text: prose(5000), meta: { routine: 'brief' } });
  refused(await w.reply(prose(700)), 700, 600);
});

test('a reply that names one of his chat messages has the longer number, however old that is, and so has an edit of it', async t => {
  const w = await world(t);
  const asked = await w.jeff();
  const event = await w.env.store.append({ from: 'system', kind: 'event', text: 'an invented event', meta: {} });
  const own = await w.env.store.append({ from: 'jarvis', text: 'the ferns are done' });
  w.env.clock.t += 5 * 60 * MIN;
  const r = await w.reply(prose(ASKED_MAX), { replyTo: asked.id });
  went(r);
  refused(await w.reply(prose(ASKED_MAX + 1), { replyTo: asked.id }), 1201, 1200);
  went(await w.edit(r.json.id, prose(1100)));
  went(await w.edit(r.json.id, prose(1150)));
  for (const replyTo of [event.id, own.id, 'm_nosuch1', null]) refused(await w.reply(prose(700), { replyTo }), 700, 600);
});

test('the same text as a file, with two lines on top, goes at once', async t => {
  const w = await world(t);
  const all = prose(1300);
  refused(await w.reply(all), 1300, 600);
  const r = await w.reply('The ferns are done.\nThe rest is in the file.', { files: [file(all)] });
  went(r);
  const [a] = w.env.store.get(r.json.id).attachments;
  assert.equal(a.bytes, Buffer.byteLength(all), 'whole');
  went(await w.reply('', { files: [file(all)] }));
});

test('a message with choices that get buttons has the longer number, asked or not', async t => {
  const w = await world(t);
  const with_ = n => prose(n - CHOICES.length) + CHOICES;
  went(await w.reply(with_(ASKED_MAX)));
  refused(await w.reply(with_(ASKED_MAX + 1)), 1201, 1200);
  // One choice gets no button, so it is no question.
  refused(await w.reply(`${prose(700)}\n\n(a) The blue one`), 718, 600);
});

test('a sign-off sheet passes whole, however long', async t => {
  const w = await world(t);
  const row = n => `${n}. garden · ferns -> main · 3 files +10 -2 · tree 0a1b2c3d\n   ${prose(200).replaceAll('\n', ' ')}`;
  const sheet = `Sign-off sheet S1230a · 9 ready · 0 live ask\n${Array.from({ length: 9 }, (_, i) => row(i + 1)).join('\n')}\nAnswer (the whole message): C&P all = rows 1 2 · C&P 1 2 · hold 9`;
  assert.ok(sizeOf(sheet) > ASKED_MAX);
  went(await w.reply(sheet));
  assert.equal(w.texts()[0], sheet);
  // Named in a sentence it is no sheet.
  refused(await w.reply(`${prose(600)}\n\nIt ends in "Answer (the whole message): " there.`), 650, 600);
});

test('the list of builds that are ready to land goes unasked, word for word alone', async t => {
  const w = await world(t);
  const list = LISTS.nine.text.trim();
  went(await w.reply(list));
  assert.equal(w.texts()[0], list);
  const more = `${list} Tell me.`;
  refused(await w.reply(more), more.length, 600);
});

test('a block of code is not counted; the words around it are, and so is a block with no end', async t => {
  const w = await world(t);
  const block = f => `${f}sh\n${'node water-the-ferns.mjs --all \\\n'.repeat(60)}${f}`;
  went(await w.reply(`Run this:\n\n${block('```')}\n\nThen tell me.`));
  went(await w.reply(`${block('~~~')}\n${prose(590)}`));
  went(await w.reply(`${block('```')}\n${block('```')}`));
  refused(await w.reply(`${prose(598)}\n${block('```')}\n${prose(10)}`), 609, 600);
  assert.ok(sizeOf(`\`\`\`\n${prose(2000)}`) > 2000);
  assert.ok(sizeOf(`\`\`\`\n${prose(2000)}\n~~~`) > 2000, 'the other kind of fence does not end it');
  assert.ok(sizeOf(`\`\`\`\`\n${prose(2000)}\n\`\`\``) > 2000, 'nor a shorter one');
  assert.ok(sizeOf(`\`\`\`a\`\`\` in a line\n${prose(2000)}\n\`\`\``) > 2000, 'code in a line opens no block');
});

test('an edit has the room its message had, can always make one shorter, and is refused in words of its own', async t => {
  const w = await world(t);
  const unasked = (await w.reply(prose(300))).json.id;
  went(await w.edit(unasked, prose(600)));
  const r = await w.edit(unasked, prose(601));
  assert.equal(r.status, 400);
  assert.deepEqual(r.json, { error: editWords(601, 600) });
  assert.equal(w.env.store.get(unasked).text, prose(600), 'as it was');
  await w.jeff();
  const answer = (await w.reply(prose(1000))).json.id;
  went(await w.edit(unasked, prose(1100)));
  w.env.clock.t += 30 * MIN;
  went(await w.edit(answer, prose(1010)));
  assert.equal((await w.edit(answer, prose(1201))).json.error, editWords(1201, 1200));
  went(await w.edit(unasked, prose(1050)));
  assert.equal((await w.edit(unasked, prose(1051))).json.error, editWords(1051, 600));
  // A message from before all this.
  const old = await w.env.store.append({ from: 'jarvis', text: prose(3000) });
  went(await w.edit(old.id, prose(2900)));
  went(await w.edit(old.id, prose(2900).replace('ferns', 'roses')));
  assert.equal((await w.edit(old.id, prose(2901))).status, 400);
  // What the store says of an edit it doesn't take is as it was.
  assert.equal((await w.edit('m_nosuch1', prose(3000))).status, 404);
  assert.equal((await w.edit(answer, 5)).json.error, 'text must be a string of at most 32000 characters');
});

test('a repeated send of a message that is stored is answered as before, whatever has changed since', async t => {
  const w = await world(t);
  await w.jeff();
  const first = await w.reply(prose(1100), { clientId: 'same' });
  went(first);
  w.env.clock.t += 60 * MIN;
  const again = await w.reply(prose(1100), { clientId: 'same' });
  assert.deepEqual(again.json, { id: first.json.id, seq: first.json.seq, duplicate: true });
  assert.equal(w.screen.view()[localDay(w.env.now())].messages, 1);
});

test('a reply the channel kept while the server was down goes whole: he was told "queued", and a refused one is dropped', async t => {
  const w = await world(t);
  const line = clientId => `${JSON.stringify({ clientId, text: prose(1300) })}\n`;
  await writeFile(w.spool, line('c_other'), { mode: 0o600 });
  refused(await w.reply(prose(1300), { clientId: 'c_mine' }), 1300, 600);
  await writeFile(w.spool, line('c_other') + line('c_mine'), { mode: 0o600 });
  went(await w.reply(prose(1300), { clientId: 'c_mine' }));
  // An id that only stands in some text is not one that was kept.
  await writeFile(w.spool, `${JSON.stringify({ clientId: 'c_x', text: '"clientId":"c_next"' })}\n`, { mode: 0o600 });
  refused(await w.reply(prose(1300), { clientId: 'c_next' }), 1300, 600);
  await rm(w.spool);
  refused(await w.reply(prose(1300), { clientId: 'c_last' }), 1300, 600);
  assert.equal(w.logs.filter(l => l.includes('could not be measured')).length, 0);
});

test('anything that fails here lets the message through as it is', async t => {
  const w = await world(t);
  await symlink(w.off, w.spool);
  went(await w.reply(prose(1300)));
  await rm(w.spool);
  await writeFile(w.spool, '', { mode: 0o600 });
  await chmod(w.spool, 0o666);
  went(await w.reply(prose(1301)));
  await rm(w.spool);
  const no = () => { throw new Error(prose(40)); };
  for (const broken of [{ chat: { ownerSince: no, get: no } }, { off: no }, { kept: async () => no() }]) {
    const x = await world(t, broken);
    const r = await x.reply(prose(1300));
    went(r);
    assert.equal(x.logs.length, 1);
    assert.match(x.logs[0], /^one screen: a message could not be measured \(Error\); it goes as it is$/, 'no word of it');
  }
});

test('the off switch: a file, read at every message, with no restart; and the constant', async t => {
  const w = await world(t);
  assert.equal((await w.reply(prose(1300))).status, 400);
  await writeFile(w.off, '');
  const r = await w.reply(prose(1300));
  went(r);
  went(await w.edit(r.json.id, prose(1400)));
  await rm(w.off);
  assert.equal((await w.reply(prose(1300))).status, 400);
  assert.equal(ONE_SCREEN_ON, true);
  went(await (await world(t, { on: false })).reply(prose(1300)));
});

test('the words of a refusal hold numbers alone, and fit in the 120 characters the channel passes on', async t => {
  const w = await world(t);
  const r = await w.reply(`zebra ${prose(700)}`);
  assert.equal(r.json.error, 'not sent: 706 characters, the most is 600. Keep what he must read or answer, send the rest as a file with it.');
  assert.ok(!w.logs.join().includes('zebra') && !r.text.includes('zebra'));
  assert.deepEqual(w.logs, ['one screen: a message of the lead\'s was refused (706 characters, the most is 600)']);
  for (const words of [replyWords, editWords]) assert.ok(words(32000, 1200).length <= 120, String(words(32000, 1200).length));
});

test('what looked like a secret is still refused as one, first', async t => {
  const w = await world(t);
  const r = await w.reply(`${prose(1300)} sk-ant-api03-${'Q'.repeat(40)}`);
  assert.match(r.json.error, /Anthropic key/);
});

test('the count: a day\'s messages, characters and refusals, as numbers, over a restart too', async t => {
  const w = await world(t);
  await w.screen.load();
  went(await w.reply(prose(300)));
  went(await w.reply(`${prose(100)}\n\`\`\`\n${prose(900)}\n\`\`\``));
  await w.reply(prose(700));
  await w.screen.settled();
  const day = localDay(w.env.now());
  const held = JSON.parse(await readFile(w.count, 'utf8'));
  assert.deepEqual(held, { v: 1, days: { [day]: { messages: 2, characters: 300 + 100 + 900 + 9, refused: 1 } } });
  const next = createOneScreen({ chat: w.env.store, now: w.env.now, log: () => {}, file: createReminderFile(w.count) });
  await next.load();
  next.sent('ferns');
  assert.deepEqual(next.view()[day], { messages: 3, characters: 1314, refused: 1 });
  for (let i = 0; i < DAYS_KEPT + 5; i++) { w.env.clock.t += 24 * 60 * MIN; next.sent('x'); }
  assert.equal(Object.keys(next.view()).length, DAYS_KEPT);
  await next.settled();
});

test('a count that can\'t be read starts again, and one that can\'t be written costs no message', async t => {
  const w = await world(t);
  for (const bad of ['{ half', '{"v":1,"days":{"2026-01-01":{"messages":-1,"characters":0,"refused":0}}}', '{"v":2,"days":{}}']) {
    await writeFile(w.count, bad);
    w.logs.length = 0;
    await w.screen.load();
    assert.deepEqual(w.screen.view(), {}, bad);
    assert.equal(w.logs.length, 1, bad);
  }
  const x = await world(t, { file: { write: async () => { throw new Error('no'); } } });
  went(await x.reply('one'));
  went(await x.reply('two'));
  await x.screen.settled();
  assert.deepEqual(x.logs, ['one screen: the count could not be written (Error); it is kept in memory until it can be']);
});

test('a day in the shape of these: long reports sent unasked, short answers, a few asks', async t => {
  const w = await world(t);
  // [minutes since the last, his message first, characters, with choices]
  const day = [[0, 1, 240, 0], [1, 0, 850, 0], [14, 0, 1000, 0], [20, 0, 1150, 0], [3, 1, 900, 0], [5, 0, 1190, 0], [30, 0, 1150, 1], [2, 1, 1800, 0], [12, 0, 480, 0], [40, 0, 2400, 1]];
  const got = [];
  for (const [mins, his, n, ask] of day) {
    w.env.clock.t += mins * MIN;
    if (his) await w.jeff();
    const text = ask ? prose(n - CHOICES.length) + CHOICES : prose(n);
    got.push((await w.reply(text)).status === 200);
  }
  assert.deepEqual(got, [true, true, false, false, true, true, true, false, true, false]);
  assert.deepEqual(Object.values(w.screen.view()).map(d => d.refused).reduce((a, b) => a + b), 4);
  assert.ok(w.texts().every(x => x.length <= ASKED_MAX));
});

test('server.mjs: the rule has the chat\'s own store, the kill file beside the sockets, the channel\'s own file and its count', async () => {
  const src = (await readFile(new URL('../server.mjs', import.meta.url), 'utf8')).split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  assert.equal(ONE_SCREEN_KILL_FILE, 'one-screen-off');
  assert.equal(SPOOL_FILE, 'jos-spool.jsonl');
  assert.ok(src.includes('chat: chatStore, off: killSwitch(join(stateDir, ONE_SCREEN_KILL_FILE), { name: ONE_SCREEN_KILL_FILE }),'));
  assert.ok(src.includes('kept: createKept(join(homedir(), \'.local\', \'state\', \'jarvis\', SPOOL_FILE)),'));
  assert.ok(src.includes('file: createReminderFile(join(HERE, \'data\', \'one-screen.json\'), { maxBytes: ONE_SCREEN_FILE_MAX_BYTES }), log: line => console.log(oneLine(line))'));
  assert.match(src, /\n {2}await oneScreen\.load\(\);\n/);
  assert.match(src, /createSocketRouter\(\{ store: chatStore,[^\n]* oneScreen,/);
});

guardLivePort(test, assert);
