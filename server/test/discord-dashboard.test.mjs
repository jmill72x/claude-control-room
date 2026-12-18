// The Discord switch on the dashboard (board bd50bcd2, Retire Discord Phase 1): while the
// switch is on, /api/dashboard's `discordSwitch` says so, with the time this server
// first saw it (lib/discord-switch-watch.mjs, view), and the page puts up "Discord is off
// since …". Only `{ on, since }` ever leaves: no path, no reason, nothing else the view
// might carry. Every time here is invented; nothing touches :8322.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../routes.mjs';
import { createCache } from '../cache.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

const SERVE = { host: 'mini.example.ts.net', origin: 'https://mini.example.ts.net' };
const call = async (handler, url) => {
  const req = { method: 'GET', url, socket: { remoteAddress: '127.0.0.1' }, headers: { ...SERVE }, on(evt, fn) { if (evt === 'end') fn(); return req; }, unpipe() {}, pause() {} };
  const res = { statusCode: 200, headers: {}, body: '' };
  res.writeHead = (code, h) => { res.statusCode = code; Object.assign(res.headers, h ?? {}); };
  res.end = b => { res.body = b ?? ''; };
  await handler(req, res);
  return res;
};
const handlerWith = (discordSwitch, logs = []) => createHandler({
  cache: createCache(), log: l => logs.push(l),
  ...(discordSwitch === undefined ? {} : { discordSwitch }),
  todos: { readState: async () => ({ todos: [], revision: null }), save: async l => ({ todos: l, revision: null }) },
  config: { warnThreshold: 85, showAlertBanner: true, present: true, allowedHosts: ['mini.example.ts.net'] }
});
const dash = async h => JSON.parse((await call(h, '/api/dashboard')).body);
const SINCE = new Date(2026, 11, 18, 14, 5).getTime();

test('/api/dashboard sends discordSwitch as { on, since } and nothing else of the view', async () => {
  assert.deepEqual((await dash(handlerWith(() => ({ on: true, since: SINCE })))).discordSwitch, { on: true, since: SINCE });
  assert.deepEqual((await dash(handlerWith(() => ({ on: false, since: SINCE })))).discordSwitch, { on: false, since: SINCE });
  const extra = await dash(handlerWith(() => ({ on: true, since: SINCE, why: 'file', path: '/Users/someone/.local/state/jarvis-os/discord-feeds-off' })));
  assert.deepEqual(extra.discordSwitch, { on: true, since: SINCE });
  assert.equal(JSON.stringify(extra).includes('discord-feeds-off'), false);
});

test('no view, a view before the watch\'s start (null), or one not that shape: the key is left out', async () => {
  assert.equal('discordSwitch' in await dash(handlerWith(undefined)), false);
  for (const v of [null, undefined, 'on', true, [], {}, { on: 'yes', since: SINCE }, { on: true }, { on: true, since: 'x' }, { on: true, since: Infinity }, { since: SINCE }]) {
    assert.equal('discordSwitch' in await dash(handlerWith(() => v)), false, JSON.stringify(v));
  }
  assert.equal('discordSwitch' in await dash(handlerWith('not a function')), false);
});

test('a view that throws leaves the key out and the dashboard up, said once until it works again', async () => {
  const logs = [];
  let fail = true;
  const h = handlerWith(() => { if (fail) throw Object.assign(new Error('/secret/path'), { code: 'EBOOM' }); return { on: true, since: SINCE }; }, logs);
  for (let i = 0; i < 3; i++) {
    const r = await call(h, '/api/dashboard');
    assert.equal(r.statusCode, 200);
    assert.equal('discordSwitch' in JSON.parse(r.body), false);
  }
  assert.deepEqual(logs, ['discord switch: the page\'s view failed (EBOOM); the dashboard goes on without it']);
  fail = false;
  assert.deepEqual((await dash(h)).discordSwitch, { on: true, since: SINCE });
  fail = true;
  await call(h, '/api/dashboard');
  assert.equal(logs.length, 2, 'said again after it worked');
});

guardLivePort(test, assert);
