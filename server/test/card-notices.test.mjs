// Which approval notifications a device may clear (lib/card-notices.mjs), and the tag that each push
// about a card carries (lib/chat-push.mjs). Every card, name and login is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ASK_MAX, CARDS_MAX, CARD_TAG, NOTICES_PATH, PLAIN, PLAIN_TAG, QUIET_MS, cardHash, cardTag, createCardNotices, createCardNoticeRoutes } from '../lib/card-notices.mjs';
import { payloadFor, BODIES } from '../lib/chat-push.mjs';
import { REMINDER_TAIL, cardId } from '../lib/approval-wait.mjs';
import { makePushEnv } from './helpers/push-env.mjs';

const T0 = 1_900_000_000_000, MIN = 60e3;
const WAITED = `Inventlead has waited 10 min on an approval card. ${REMINDER_TAIL}`;
const card = (requestId, state, more = {}) => ({ requestId, relayedAt: T0, state, ...more });
const h = c => cardHash(cardId(c));

// ---- the tag ----

test('a tag names its cards by a hash each, in any order the same, and is the plain one when a card is not known', () => {
  const [a, b] = ['card:abcde:1', 'card:fghij:2'];
  assert.equal(cardTag([a]), `jos-approval-${cardHash(a)}`);
  assert.equal(cardTag([a, b]), cardTag([b, a, a]));
  assert.notEqual(cardTag([a]), cardTag([b]));
  assert.notEqual(cardTag([a]), cardTag([a, b]), 'one that tells of both is neither one\'s');
  for (const t of [cardTag([a]), cardTag([a, b])]) { assert.match(t, CARD_TAG); assert.doesNotMatch(t, /abcde|fghij/); }
  // A prompt with no card in the chat: nothing could ever say it is over, so it is not named.
  for (const odd of [undefined, null, 'card:abcde:1', [], [null], [a, null], [a, ''], [a, 7]]) assert.equal(cardTag(odd), PLAIN_TAG, JSON.stringify(odd));
  const many = n => Array.from({ length: n }, (_, i) => `card:x${i}:1`);
  assert.match(cardTag(many(CARDS_MAX)), CARD_TAG);
  assert.equal(cardTag(many(CARDS_MAX + 1)), PLAIN_TAG, 'never a part of them: it would be cleared while another waits');
});

test('the words of a push are as they were: a tag is all that is added, to these three alone, and only in its shape', () => {
  const tag = cardTag(['card:abcde:1']);
  for (const [kind, body] of [['approval', null], ['reminder', null], ['repush', { item: 'approval' }]]) {
    const was = payloadFor(kind, null, body);
    assert.equal('tag' in was.notification, false);
    assert.deepEqual(payloadFor(kind, null, body, tag), { ...was, notification: { ...was.notification, tag } }, kind);
    assert.equal(payloadFor(kind, null, body, PLAIN_TAG).notification.tag, PLAIN_TAG);
    for (const odd of ['jos-chat', `${tag}0`, 'jos-approval-abcde', 7, [tag]]) assert.equal('tag' in payloadFor(kind, null, body, odd).notification, false, String(odd));
  }
  for (const [kind, body] of [['chat', null], ['offline', null], ['repush', { item: 'chat' }], ['repush', { item: 'alert' }], ['limit', 'x'], ['alert', { title: 'x', body: 'y' }]]) assert.notEqual(payloadFor(kind, null, body, tag).notification.tag, tag, kind);
});

test('each card\'s push has its own tag, its reminder the same one, and one push for two cards names both', async () => {
  const t = await makePushEnv();
  try {
    const phone = await t.device('phone');
    const last = () => phone.opened().at(-1).notification;
    const ids = () => t.env.store.openPermissions().map(cardId);
    await t.card('abcde');
    await t.svc.idle();
    const [a] = ids();
    assert.deepEqual([last().body, last().tag], [BODIES.approval, cardTag([a])]);
    await t.svc.approvalReminder(WAITED, { cards: [a] });
    assert.deepEqual([last().body, last().tag], [WAITED, cardTag([a])]);
    await t.svc.approvalReminder(WAITED, { cards: [a, null] });
    assert.equal(last().tag, PLAIN_TAG, 'it tells of a prompt that has no card');
    await t.svc.approvalReminder(WAITED);
    assert.equal(last().tag, PLAIN_TAG);
    // The next one comes inside the 15 s and is told of at their end, with the first.
    await t.advance(5e3);
    await t.card('fghij');
    await t.svc.idle();
    await t.advance(15e3);
    assert.equal(ids().length, 2);
    assert.equal(last().tag, cardTag(ids()));
    await t.svc.resend('approval');
    assert.equal(last().tag, cardTag(ids()));
    await t.svc.resend('chat');
    assert.equal(last().tag, undefined);
    // Answered, the first is told of no more.
    await t.env.store.answerPermission('abcde', 'deny', 'phone');
    await t.advance(20e3);
    await t.svc.resend('approval');
    assert.equal(last().tag, cardTag(ids()));
    assert.notEqual(last().tag, cardTag([a]));
  } finally { await t.close(); }
});

// ---- which are over ----

function judge({ states = [], waits = [], session = T0 - MIN, online = true, since = T0 - MIN, chat = true } = {}) {
  const n = createCardNotices({ store: () => (chat ? { permissionSessionAt: session, requestStates: () => states } : null), waits: () => waits, line: () => (online === null ? null : { connected: online, since }), now: () => T0 + MIN });
  return asked => n.over(asked);
}

test('over: its answer was taken, it refused itself and its call ended, or its thread moved on, also while another waits', () => {
  const done = [card('aaaaa', 'taken', { how: 'allow', here: true }), card('bbbbb', 'taken', { how: 'refused', here: true }), card('ccccc', 'over')];
  const open = card('ddddd', 'open');
  const ask = [...done, open].map(h);
  assert.deepEqual(judge({ states: [...done, open], waits: [{}] })(ask), done.map(h));
  assert.deepEqual(judge({ states: [...done, open], online: false, session: null })(done.map(h)), done.map(h), 'a proof needs no channel');
});

test('one that still waits is never over: open, timed out on the page, an answer on its way or one that may not have arrived', () => {
  for (const c of [card('aaaaa', 'open'), card('aaaaa', 'sent', { here: true }), card('aaaaa', 'unsure', { here: true, missed: true }), card('aaaaa', 'stray')]) {
    assert.deepEqual(judge({ states: [c] })([h(c), PLAIN]), [], c.state);
    // The same card listed twice: what says it waits wins.
    assert.deepEqual(judge({ states: [{ ...c, state: 'taken' }, c] })([h(c)]), [], c.state);
    // And while it does, nothing without a proof of its own is over.
    assert.deepEqual(judge({ states: [c] })([cardHash('card:zzzzz:1')]), []);
  }
});

test('no proof: over only while the channel is connected and no approval waits anywhere', () => {
  const lost = [cardHash('card:zzzzz:1'), PLAIN];
  assert.deepEqual(judge()(lost), [PLAIN], 'one that named no card; a named one nobody here knows, since a restart say, may still wait');
  assert.deepEqual(judge({ since: T0 + MIN - QUIET_MS })(lost), [PLAIN]);
  assert.deepEqual(judge({ since: T0 + MIN - QUIET_MS + 1 })(lost), [], 'the channel only just came back, and sends what waits anew');
  assert.deepEqual(judge({ waits: [{ key: 'hooks' }] })(lost), [], 'a prompt at the terminal waits');
  for (const online of [false, null]) assert.deepEqual(judge({ online })(lost), []);
  assert.deepEqual(judge({ session: null })(lost), [], 'no hello since the start: a card may still come back');
  assert.deepEqual(judge({ chat: false })(lost), []);
  // A card of a session that ended is gone with it, on the same terms.
  const old = [card('aaaaa', 'open'), card('bbbbb', 'stray'), card('ccccc', 'unsure', { here: false })];
  assert.deepEqual(judge({ states: old, session: T0 + 1 })(old.map(h)), old.map(h));
  assert.deepEqual(judge({ states: old, session: T0 + 1, waits: [{}] })(old.map(h)), []);
  assert.deepEqual(judge({ states: old })(old.map(h)), []);
  const mine = card('ddddd', 'unsure', { here: true });
  assert.deepEqual(judge({ states: [mine], session: T0 + 1 })([h(mine)]), [], 'the channel that has it still runs');
});

test('with the real store: a card is over once its answer was taken, and not before', async () => {
  const t = await makePushEnv();
  try {
    let waits = [];
    const n = createCardNotices({ store: () => t.env.store, waits: () => waits, line: () => ({ connected: true, since: 0 }), now: t.env.now });
    await t.card('abcde'); await t.card('fghij');
    const [a, b] = t.env.store.openPermissions().map(p => cardHash(cardId(p)));
    assert.deepEqual(n.over([a, b, PLAIN]), []);
    waits = [{}];
    await t.env.store.answerPermission('abcde', 'allow', 'phone');
    assert.deepEqual(n.over([a, b, PLAIN]), [], 'its answer is on its way');
    t.env.store.closePermissionsElsewhere({ upTo: t.env.clock.t + 1, ids: new Set(['fghij']) });
    assert.deepEqual(n.over([a, b, PLAIN]), [b]);
  } finally { await t.close(); }
});

// ---- the route ----

const boom = () => { throw Object.assign(new Error('x'), { code: 'EIO' }); };
async function call(query, { method = 'GET', cookie = 'ok', headers = {}, login = null, over = asked => asked } = {}) {
  const lines = [];
  const routes = createCardNoticeRoutes({ notices: { over }, devices: { authenticate: c => (c === 'ok' ? { id: 'd1' } : null) }, login, log: (...a) => lines.push(a.join(' ')) });
  const res = { headersSent: false, writeHead(status, hs) { this.status = status; this.headers = hs; this.headersSent = true; return this; }, end(b) { this.body = b; } };
  await routes.handler({ method, url: `${NOTICES_PATH}${query}`, headers: { cookie, ...headers } }, res);
  return { status: res.status, json: JSON.parse(res.body), store: new Headers(res.headers).get('cache-control'), lines };
}

test('only a paired device asks, as the owner when a login is set, and only of notifications in their shape', async () => {
  const A = '0123456789abcdef';
  assert.deepEqual(await call(`?of=${A},plain,${A}`), { status: 200, json: { over: [A, 'plain'] }, store: 'no-store', lines: [] });
  assert.equal((await call(`?of=${A}`, { cookie: 'no' })).status, 401);
  assert.equal((await call(`?of=${A}`, { login: 'me@example.test' })).status, 403);
  assert.equal((await call(`?of=${A}`, { login: 'me@example.test', headers: { 'tailscale-user-login': 'me@example.test' } })).status, 200);
  for (const method of ['POST', 'PUT', 'DELETE']) assert.equal((await call(`?of=${A}`, { method })).status, 405);
  for (const odd of ['', '?of=', '?of=abcde', `?of=${A}0`, `?of=${A},x`, `?of=${A.toUpperCase()}`]) assert.equal((await call(odd)).status, 400, odd);
  const many = n => `?of=${Array.from({ length: n }, (_, i) => String(i).padStart(16, '0')).join(',')}`;
  assert.equal((await call(many(ASK_MAX))).status, 200);
  assert.equal((await call(many(ASK_MAX + 1))).status, 400);
  const failed = await call(`?of=${A}`, { over: boom });
  assert.deepEqual([failed.status, failed.json, failed.lines], [500, { error: 'internal error' }, ['card notices: could not be judged EIO']]);
});

test('server.mjs: the Feed\'s guard, the store, every wait and the channel; and nothing here answers a card or writes', async () => {
  const src = (await readFile(new URL('../server.mjs', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  assert.ok(src.includes('createCardNoticeRoutes({ notices: createCardNotices({ store: () => chatStoreForFind, waits: approvalWaitsNow, line: () => channelLine?.() ?? null }), devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });'));
  assert.ok(src.includes("  if (cardNoticeRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return cardNoticeRoutes.handler(req, res);\n"));
  assert.ok(src.indexOf('cardNoticeRoutes.owns') < src.indexOf("if (req.url.startsWith('/api/')) return api("));
  const code = (await readFile(new URL('../lib/card-notices.mjs', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(code, /answerPermission|closePermissions|\.append\(|writeFile|readBody|refusePermission/);
});
