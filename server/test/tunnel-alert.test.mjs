// The alert for a request the Host guard takes for a tunnel's or Funnel's (board d057ed73,
// Ultron's 12-05 L1 and L2; lib/tunnel-alert.mjs): at most one a day for each kind, in
// fixed words. No real send: `send` is a fake throughout.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTunnelAlert, tunnelAlertWords, TUNNEL_ALERT_EVERY_MS, TUNNEL_KINDS } from '../lib/tunnel-alert.mjs';
import * as tunnel from '../lib/tunnel-alert.mjs';
import { withHostGuard, allowedHostSet, loopbackHostSet } from '../lib/host-guard.mjs';
import { PROXY_HEADERS, FUNNEL_HEADER } from '../lib/proxy-headers.mjs';
import { NTFY, isNtfyTitle } from '../lib/ntfy-note.mjs';

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.parse('2026-12-06T09:00:00Z');
const harness = (opts = {}) => {
  const clock = { t: T0 };
  const sent = [], logged = [];
  const alert = createTunnelAlert({ clock: () => clock.t, send: async words => { sent.push(words); }, log: l => logged.push(l), ...opts });
  return { clock, sent, logged, alert };
};

test('the first proxied loopback request is told at once, in fixed words that name the header and claim no more than was seen', async () => {
  const { sent, alert } = harness();
  assert.deepEqual(await alert({ kind: 'loopback', header: 'x-forwarded-for', enforce: true }), { sent: true });
  assert.deepEqual(sent, [tunnelAlertWords('loopback', 'x-forwarded-for', true)]);
  assert.equal(sent[0], "JarvisOS refused a request for its loopback Host that carried a proxy's header (x-forwarded-for). That is what a tunnel aimed at its port looks like, or a proxy that rewrites Host, or a client that set the header itself; no program on this machine sends one. The service log has the host: lines; this is said at most once a day.");
  // Log mode says it was served, and only `true` is enforce.
  assert.match(tunnelAlertWords('loopback', 'via', false), /^JarvisOS saw a request for its loopback Host that carried a proxy's header \(via\), let through \(hostCheck is "log"\)\. /);
  const other = harness();
  await other.alert({ kind: 'loopback', header: 'via', enforce: 'yes' });
  assert.deepEqual(other.sent, [tunnelAlertWords('loopback', 'via', false)]);
});

test('a Funnel request has words of its own, and a day of its own', async () => {
  const { clock, sent, alert } = harness();
  assert.deepEqual(await alert({ kind: 'loopback', header: 'cf-ray', enforce: true }), { sent: true });
  assert.deepEqual(await alert({ kind: 'funnel', header: FUNNEL_HEADER, enforce: true }), { sent: true }, 'the tunnel\'s alert does not use up Funnel\'s day');
  assert.equal(sent[1], 'JarvisOS refused a request that came through Tailscale Funnel (the header tailscale-funnel-request). Funnel opens a Serve name to the whole internet, and this server is for the tailnet only: either Funnel is on for a name that reaches its port, or a client set the header itself. The service log has the host: lines; this is said at most once a day.');
  assert.match(tunnelAlertWords('funnel', FUNNEL_HEADER, false), /^JarvisOS saw a request that came through Tailscale Funnel \(the header tailscale-funnel-request\), let through \(hostCheck is "log"\)\. /);
  clock.t += 1000;
  assert.deepEqual(await alert({ kind: 'funnel', header: FUNNEL_HEADER, enforce: true }), { sent: false, reason: 'held' });
  assert.deepEqual(await alert({ kind: 'loopback', header: 'cf-ray', enforce: true }), { sent: false, reason: 'held' }, 'the same header again');
  assert.equal(sent.length, 2);
});

test('then nothing for that kind and header until a day has passed, however many requests', async () => {
  const { clock, sent, alert } = harness();
  await alert({ kind: 'loopback', header: 'forwarded', enforce: true });
  for (let i = 0; i < 30; i++) {
    clock.t += 60e3;
    assert.deepEqual(await alert({ kind: 'loopback', header: 'forwarded', enforce: true }), { sent: false, reason: 'held' });
  }
  clock.t = T0 + DAY - 1;
  assert.equal((await alert({ kind: 'loopback', header: 'forwarded', enforce: true })).sent, false, 'one millisecond short of the day');
  clock.t += 1;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'forwarded', enforce: true }), { sent: true });
  assert.equal(sent.length, 2);
  assert.equal(TUNNEL_ALERT_EVERY_MS, DAY);
  assert.deepEqual([...TUNNEL_KINDS], ['loopback', 'funnel']);
});

// Ultron's 12-06 low 3 on §79: the day was keyed by kind alone, so a harmless
// X-Forwarded-For (the go-live check, a local tool) silenced a real tunnel's CF-Ray that
// day. Each header has its own day now: at most 28 alerts a day. Fails on 30e3779.
test('12-06 low 3: each proxy header has a day of its own, so a harmless one never silences another; at most one a day for each', async () => {
  const { clock, sent, alert } = harness();
  assert.deepEqual(await alert({ kind: 'loopback', header: 'x-forwarded-for', enforce: true }), { sent: true });
  clock.t += 60e3;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'cf-ray', enforce: true }), { sent: true }, 'the tunnel\'s own header is told the same day');
  assert.match(sent[1], /\(cf-ray\)/);
  for (const header of PROXY_HEADERS) { clock.t += 1000; await alert({ kind: 'loopback', header, enforce: true }); }
  await alert({ kind: 'funnel', header: FUNNEL_HEADER, enforce: true });
  assert.equal(sent.length, PROXY_HEADERS.length + 1, 'one for each header and Funnel, no more');
  for (const header of PROXY_HEADERS) assert.deepEqual(await alert({ kind: 'loopback', header, enforce: true }), { sent: false, reason: 'held' }, header);
});

// Ultron's 12-06 low 2 on §79: sendAlert answers sent:false rather than throwing when
// ntfy and #pepper both fail, and server.mjs now sends through sendAlertOrThrow; a failed
// send is tried again 15 minutes on, not a day. Fails on 30e3779.
test('12-06 low 2: a failed send is tried again for its header after 15 minutes, not a day', async () => {
  const clock = { t: T0 };
  let tries = 0, fail = true;
  const alert = createTunnelAlert({ clock: () => clock.t, log: () => {}, send: async () => { tries++; if (fail) throw Object.assign(new Error('x'), { code: 'ENOTSENT' }); } });
  assert.deepEqual(await alert({ kind: 'loopback', header: 'cf-ray', enforce: true }), { sent: false, reason: 'failed' });
  clock.t = T0 + 15 * 60e3 - 1;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'cf-ray', enforce: true }), { sent: false, reason: 'held' });
  clock.t += 1;
  fail = false;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'cf-ray', enforce: true }), { sent: true });
  clock.t += 15 * 60e3;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'cf-ray', enforce: true }), { sent: false, reason: 'held' }, 'a sent one holds the day');
  assert.equal(tries, 2);
  assert.equal(tunnel.TUNNEL_RETRY_MS, 15 * 60e3);
});

test('a kind or a header that is not the guard\'s own is never put in the words, and does not use up the day', async () => {
  const { sent, alert } = harness();
  for (const kind of ['tunnel', 'Loopback', '', null, undefined, 7, { toString: () => 'loopback' }]) {
    assert.deepEqual(await alert({ kind, header: 'via', enforce: true }), { sent: false, reason: 'not a kind' });
  }
  for (const header of ['x-made-up', 'Via', 'via\nhost: forged', 'x'.repeat(5000), '', null, undefined, 7, { toString: () => 'via' }]) {
    assert.deepEqual(await alert({ kind: 'loopback', header, enforce: true }), { sent: false, reason: 'not a proxy header' });
  }
  // Funnel's kind takes Funnel's header alone.
  assert.deepEqual(await alert({ kind: 'funnel', header: 'via', enforce: true }), { sent: false, reason: 'not a proxy header' });
  assert.deepEqual(await alert(), { sent: false, reason: 'not a kind' });
  assert.deepEqual(sent, []);
  assert.equal((await alert({ kind: 'loopback', header: 'via', enforce: true })).sent, true, 'the day was not used up');
  assert.equal((await alert({ kind: 'funnel', header: FUNNEL_HEADER, enforce: true })).sent, true);
});

test('a send that fails is not tried on every request, is said in the log once until one works, and never rejects', async () => {
  const clock = { t: T0 };
  const logged = [];
  let tries = 0, fail = true;
  const alert = createTunnelAlert({ clock: () => clock.t, log: l => logged.push(l), send: async () => { tries++; if (fail) throw Object.assign(new Error('poster down /Users/someone/x'), { code: 'EPIPE' }); } });
  assert.deepEqual(await alert({ kind: 'loopback', header: 'via', enforce: true }), { sent: false, reason: 'failed' });
  clock.t += 1000;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'via', enforce: true }), { sent: false, reason: 'held' });
  assert.equal(tries, 1, 'a failing poster is not tried on every request');
  assert.deepEqual(await alert({ kind: 'funnel', header: FUNNEL_HEADER, enforce: true }), { sent: false, reason: 'failed' });
  assert.deepEqual(logged, ["host: a proxied request's alert failed (EPIPE); the host: lines are still logged"], 'once, by the error\'s code, never its message');
  // A send that works ends the spell: the next failure is said again.
  fail = false;
  clock.t += DAY;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'via', enforce: true }), { sent: true });
  fail = true;
  clock.t += DAY;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'via', enforce: true }), { sent: false, reason: 'failed' });
  assert.equal(logged.length, 2);
});

test('the words hold nothing from a request, whatever the header, and ntfy gets a fixed title of its own', () => {
  for (const header of PROXY_HEADERS) {
    for (const enforce of [true, false]) {
      for (const kind of TUNNEL_KINDS) {
        const words = tunnelAlertWords(kind, kind === 'funnel' ? FUNNEL_HEADER : header, enforce);
        assert.ok(!/[<>`$]|https?:|@|\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/.test(words), words);
        assert.ok(words.length < 450, words);
      }
    }
  }
  assert.equal(NTFY.tunnel, 'Proxied request on the local port');
  assert.ok(isNtfyTitle(NTFY.tunnel));
});

test('end to end: the guard\'s refusals reach the alert, one a day a kind, and a request is never held for it', async () => {
  const { sent, alert } = harness({ send: async words => { await new Promise(r => setTimeout(r, 20)); sent.push(words); } });
  const guarded = withHostGuard((rq, rs) => { rs.writeHead(200, {}); rs.end('ok'); }, allowedHostSet(8322, ['mini.example.ts.net']), { mode: 'enforce', log: () => {}, loopback: loopbackHostSet(8322), onProxied: alert });
  const ask = headers => {
    const res = { statusCode: null };
    res.writeHead = code => { res.statusCode = code; };
    res.end = () => {};
    guarded({ method: 'GET', url: '/', headers }, res);
    return res.statusCode;
  };
  for (let i = 0; i < 5; i++) assert.equal(ask({ host: '127.0.0.1:8322', 'x-forwarded-for': '203.0.113.9' }), 421);
  assert.equal(ask({ host: 'mini.example.ts.net', [FUNNEL_HEADER]: '?1' }), 421);
  assert.deepEqual(sent, [], 'answered before the send ended');
  await new Promise(r => setTimeout(r, 60));
  assert.deepEqual(sent, [tunnelAlertWords('loopback', 'x-forwarded-for', true), tunnelAlertWords('funnel', FUNNEL_HEADER, true)]);
  assert.ok(sent.every(w => !w.includes('203.0.113.9')));
});
