// The alert for a request the Host guard takes for a tunnel's or Funnel's (board d057ed73,
// Ultron's 12-05 L1 and L2; lib/tunnel-alert.mjs): at most one a day for each kind, in
// fixed words. No real send: `send` is a fake throughout.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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
// day. Each header has its own day now (and, since Ultron's 12-15 low 4 on §105, three
// loopback headers a day in all: the next test). Fails on 30e3779.
test('12-06 low 3: each proxy header has a day of its own, so a harmless one never silences another; at most one a day for each', async () => {
  const { clock, sent, alert } = harness();
  assert.deepEqual(await alert({ kind: 'loopback', header: 'x-forwarded-for', enforce: true }), { sent: true });
  clock.t += 60e3;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'cf-ray', enforce: true }), { sent: true }, 'the tunnel\'s own header is told the same day');
  assert.match(sent[1], /\(cf-ray\)/);
  for (const header of ['x-forwarded-for', 'cf-ray']) assert.deepEqual(await alert({ kind: 'loopback', header, enforce: true }), { sent: false, reason: 'held' }, header);
  assert.equal(sent.length, 2);
});

// Ultron's 12-15 low 4 on §105: with a day per header, any process on this machine could
// make 26 loopback alerts a day (and the docs said 28: there are 27 keys, the list's 26
// loopback headers and Funnel's one). Now three loopback headers a day in all; the rest
// are counted into the next loopback alert, and each is told on its own once the limit
// frees. Funnel's alert is outside the limit. Fails on 5c7ab1b.
test('12-15 low 4: three loopback headers a day in all; the rest are counted into the next one; Funnel\'s is outside the limit', async () => {
  const { clock, sent, alert } = harness();
  const loop = PROXY_HEADERS.filter(h => h !== FUNNEL_HEADER);
  assert.equal(loop.length, 26);
  assert.equal(tunnel.TUNNEL_HEADERS_PER_DAY, 3);
  for (const header of loop.slice(0, 3)) { clock.t += 1000; assert.deepEqual(await alert({ kind: 'loopback', header, enforce: true }), { sent: true }, header); }
  for (const header of loop.slice(3)) { clock.t += 1000; assert.deepEqual(await alert({ kind: 'loopback', header, enforce: true }), { sent: false, reason: 'capped' }, header); }
  // The same held header again is still one header.
  assert.deepEqual(await alert({ kind: 'loopback', header: loop[3], enforce: true }), { sent: false, reason: 'capped' });
  assert.deepEqual(await alert({ kind: 'funnel', header: FUNNEL_HEADER, enforce: true }), { sent: true }, 'Funnel is told whatever the loopback limit');
  assert.equal(sent.length, 4);
  // A loopback request with Funnel's header is never a loopback key: Funnel's own alert tells it.
  assert.deepEqual(await alert({ kind: 'loopback', header: FUNNEL_HEADER, enforce: true }), { sent: false, reason: 'not a proxy header' });
  // A day after the first, one slot frees: the next header told carries the count of the
  // other held ones (22 of the 23 held; it is one of them itself).
  clock.t = T0 + DAY + 1000;
  assert.deepEqual(await alert({ kind: 'loopback', header: loop[10], enforce: true }), { sent: true });
  // (Since board 69d185bd low 3 they are named, first seen first: loop[3] again kept its
  // place; since board e6ab1867 low 1, every one of them, not the first three.)
  const counted = loop.slice(3).filter(h => h !== loop[10]);
  assert.equal(sent[4], tunnelAlertWords('loopback', loop[10], true, counted));
  assert.ok(sent[4].includes(`. It also saw 22 other proxy headers on such requests (${counted.slice(0, -1).join(', ')} and ${counted.at(-1)}), held by its limit of 3 headers a day. The service log`), sent[4]);
  assert.equal(tunnelAlertWords('loopback', 'via', true, 1).includes('It also saw 1 other proxy header on such requests'), true);
  // The count was said: the next one carries only what was held since.
  clock.t = T0 + DAY + 2000;
  assert.deepEqual(await alert({ kind: 'loopback', header: loop[11], enforce: true }), { sent: true });
  assert.equal(sent[5], tunnelAlertWords('loopback', loop[11], true, 0));
  // Over a day, never more than three loopback alerts in any 24 hours, however it is driven.
  const times = [];
  const at = { t: T0 };
  const spy = createTunnelAlert({ clock: () => at.t, log: () => {}, send: async () => { times.push(at.t); } });
  for (let i = 0; i < 26 * 8; i++) {
    at.t += 15 * 60e3;
    await spy({ kind: 'loopback', header: loop[i % 26], enforce: true });
  }
  for (const t of times) assert.ok(times.filter(u => u >= t && u - t < DAY).length <= 3, String(t));
  assert.ok(times.length >= 3);
});

// The send is given the kind and header, which server.mjs makes the "not sent" line's key
// (Ultron's 12-15 low 3 on §105). Fails on 5c7ab1b.
test('12-15 low 3: the send gets the kind and header as its key', async () => {
  const keys = [];
  const alert = createTunnelAlert({ clock: () => T0, log: () => {}, send: async (words, key) => { keys.push(key); } });
  await alert({ kind: 'loopback', header: 'cf-ray', enforce: true });
  await alert({ kind: 'funnel', header: FUNNEL_HEADER, enforce: false });
  assert.deepEqual(keys, ['loopback:cf-ray', `funnel:${FUNNEL_HEADER}`]);
});

test('12-15 low 4: a send that failed does not use up the day\'s limit, and a held count is kept until an alert goes', async () => {
  const clock = { t: T0 };
  const sent = [];
  let fail = false;
  const alert = createTunnelAlert({ clock: () => clock.t, log: () => {}, send: async words => { if (fail) throw Object.assign(new Error('x'), { code: 'ENOTSENT' }); sent.push(words); } });
  fail = true;
  for (const header of ['via', 'forwarded', 'cf-ray']) assert.deepEqual(await alert({ kind: 'loopback', header, enforce: true }), { sent: false, reason: 'failed' }, header);
  fail = false;
  for (const header of ['x-forwarded-for', 'x-real-ip', 'true-client-ip']) assert.deepEqual(await alert({ kind: 'loopback', header, enforce: true }), { sent: true }, header);
  assert.deepEqual(await alert({ kind: 'loopback', header: 'x-forwarded-host', enforce: true }), { sent: false, reason: 'capped' });
  // A failed one counts nothing it held as said.
  clock.t = T0 + DAY;
  fail = true;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'x-forwarded-proto', enforce: true }), { sent: false, reason: 'failed' });
  fail = false;
  clock.t += 1;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'x-forwarded-port', enforce: true }), { sent: true });
  assert.match(sent.at(-1), /It also saw 1 other proxy header/);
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

// Ultron's 12-15 low 3 on §105: a failed send was tried again every 15 minutes with no cap,
// up to 96 times a day while ntfy and #pepper were down. Now the first try and four
// retries, then a day on. Fails on 5c7ab1b.
test('12-15 low 3: a header whose send keeps failing is tried five times 15 minutes apart, then a day on', async () => {
  const clock = { t: T0 };
  const tries = [];
  const alert = createTunnelAlert({ clock: () => clock.t, log: () => {}, send: async () => { tries.push(clock.t - T0); throw Object.assign(new Error('x'), { code: 'ENOTSENT' }); } });
  for (let m = 0; m <= 24 * 60 + 90; m++) {
    clock.t = T0 + m * 60e3;
    await alert({ kind: 'loopback', header: 'cf-ray', enforce: true });
  }
  const MIN = 60e3;
  assert.deepEqual(tries, [0, 15, 30, 45, 60, 60 + 24 * 60, 60 + 24 * 60 + 15, 60 + 24 * 60 + 30].map(m => m * MIN));
});

// Ultron's L4 on §106: a send that fails after the window has already let its slot go
// must not give back another alert's slot (splice(-1) took the newest). Fails on 5c7ab1b
// (no limit there).
test('L4 (§106): a failed send whose slot the day already let go gives back no other slot', async () => {
  const clock = { t: T0 };
  const held = [];
  const alert = createTunnelAlert({ clock: () => clock.t, log: () => {}, send: (words, key) => (key === 'loopback:via' ? new Promise((_, reject) => held.push(reject)) : Promise.resolve()) });
  const slow = alert({ kind: 'loopback', header: 'via', enforce: true });
  clock.t = T0 + DAY + 1;
  for (const header of ['cf-ray', 'forwarded', 'x-real-ip']) assert.deepEqual(await alert({ kind: 'loopback', header, enforce: true }), { sent: true }, header);
  held[0](Object.assign(new Error('x'), { code: 'ENOTSENT' }));
  assert.deepEqual(await slow, { sent: false, reason: 'failed' });
  assert.deepEqual(await alert({ kind: 'loopback', header: 'cf-visitor', enforce: true }), { sent: false, reason: 'capped' }, 'the three of this day still hold the limit');
  // Funnel takes no slot, so a Funnel send that fails in the same millisecond gives none back.
  const same = createTunnelAlert({ clock: () => T0, log: () => {}, send: async (words, key) => { if (key.startsWith('funnel')) throw Object.assign(new Error('x'), { code: 'ENOTSENT' }); } });
  for (const header of ['cf-ray', 'forwarded', 'x-real-ip']) await same({ kind: 'loopback', header, enforce: true });
  assert.deepEqual(await same({ kind: 'funnel', header: FUNNEL_HEADER, enforce: true }), { sent: false, reason: 'failed' });
  assert.deepEqual(await same({ kind: 'loopback', header: 'cf-visitor', enforce: true }), { sent: false, reason: 'capped' });
});

// Ultron's 12-15 L1 on §106 (board 12141eef): the guard names the first proxy header in
// the list's order, and with the generic ones first a Cloudflare tunnel's request (which
// also carries X-Forwarded-For) was filed as x-forwarded-for, the same key as a local
// request or the go-live check: that one used up the day, and the tunnel was held. The
// most specific come first now. Fails on 8de9ca3.
test('12-15 L1 (§106): a tunnel\'s request is filed under its own header, so a local X-Forwarded-For the same day never holds it', async () => {
  const specific = ['cf-connecting-ip', 'cf-ray', 'cf-visitor', 'cf-ipcountry', 'cdn-loop', 'fly-client-ip', 'fastly-client-ip', 'x-envoy-external-address', 'tailscale-user-login', 'tailscale-user-name', 'tailscale-user-profile-pic', 'tailscale-headers-info', FUNNEL_HEADER];
  const generic = ['via', 'forwarded', 'x-forwarded-host', 'x-forwarded-proto', 'x-forwarded-port', 'x-forwarded-server', 'x-forwarded-scheme', 'x-forwarded-ssl', 'x-forwarded-for'];
  const at = h => PROXY_HEADERS.indexOf(h);
  for (const s of specific) for (const g of generic) assert.ok(at(s) >= 0 && at(s) < at(g), `${s} before ${g}`);
  assert.equal(PROXY_HEADERS.at(-1), 'x-forwarded-for', 'the one set by hand most often is last');
  const { sent, alert } = harness();
  const told = [];
  const guarded = withHostGuard((rq, rs) => { rs.writeHead(200, {}); rs.end('ok'); }, allowedHostSet(8322, ['mini.example.ts.net']), { mode: 'enforce', log: () => {}, loopback: loopbackHostSet(8322), onProxied: async what => { told.push(what.header); return alert(what); } });
  const ask = headers => { const res = { writeHead() {}, end() {} }; guarded({ method: 'GET', url: '/', headers: { host: '127.0.0.1:8322', ...headers } }, res); };
  const settle = () => new Promise(r => setImmediate(r));
  // The go-live check, or a local tool: X-Forwarded-For alone.
  ask({ 'x-forwarded-for': '127.0.0.1' });
  await settle();
  // A Cloudflare tunnel aimed at the port: its own headers and the generic ones.
  ask({ 'x-forwarded-for': '203.0.113.9', 'x-forwarded-proto': 'https', 'cf-connecting-ip': '203.0.113.9', 'cf-ray': '8f00-LAX', 'cf-visitor': '{"scheme":"https"}', 'cdn-loop': 'cloudflare', 'cf-ipcountry': 'US' });
  await settle();
  // A Fly front end, and Serve's own header on a loopback Host.
  ask({ 'x-forwarded-for': '203.0.113.9', via: '1.1 fly.io', 'fly-client-ip': '203.0.113.9' });
  await settle();
  assert.deepEqual(told, ['x-forwarded-for', 'cf-connecting-ip', 'fly-client-ip']);
  assert.deepEqual(sent, [tunnelAlertWords('loopback', 'x-forwarded-for', true), tunnelAlertWords('loopback', 'cf-connecting-ip', true), tunnelAlertWords('loopback', 'fly-client-ip', true)], 'the tunnel is told the same day');
});

// Ultron's 12-15 L2 on §106 (board 12141eef): a header held by the 3-a-day limit was told
// only when a later loopback alert went, so with no later proxied request it never was.
// Now a wake-up is armed when one is held, for when the oldest of the day's alerts is a
// day old, and the first header still held goes then, its words saying it was held, with
// the others' count. Fails on 8de9ca3 (no wake-up).
const fakeTimers = () => {
  const armed = [];
  return { armed, set(fn, ms) { armed.push({ fn, ms }); return armed.length; } };
};
const settled = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r)); };

test('12-15 L2 (§106): a held header is told when the limit frees, with no later request; one wake-up at a time', async () => {
  const timers = fakeTimers();
  const { clock, sent, alert } = harness({ timers });
  for (const header of ['via', 'forwarded', 'x-real-ip']) { assert.deepEqual(await alert({ kind: 'loopback', header, enforce: true }), { sent: true }); clock.t += 1000; }
  assert.deepEqual(timers.armed, [], 'nothing held, nothing armed');
  clock.t = T0 + 10 * 60e3;
  const heldAt = clock.t;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'cf-ray', enforce: true }), { sent: false, reason: 'capped' });
  clock.t += 1000;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'fly-client-ip', enforce: false }), { sent: false, reason: 'capped' });
  for (let i = 0; i < 5; i++) await alert({ kind: 'loopback', header: 'cf-ray', enforce: true });
  assert.equal(timers.armed.length, 1, 'one wake-up, however many are held');
  // It wakes when the first of the day's three is a day old.
  assert.equal(timers.armed[0].ms, T0 + DAY - heldAt);
  clock.t = T0 + DAY;
  timers.armed.shift().fn();
  await settled();
  assert.equal(sent.length, 4);
  assert.equal(sent[3], tunnelAlertWords('loopback', 'cf-ray', true, ['fly-client-ip'], true));
  assert.match(sent[3], /\(cf-ray\)\. That is what a tunnel .* sends one\. This was held by its limit of 3 headers a day and is told now that the limit has freed\. It also saw 1 other proxy header on such requests \(fly-client-ip\), held by its limit of 3 headers a day\. The service log/);
  assert.deepEqual(timers.armed, [], 'nothing held now: the other was counted');
  // Its day is used: the same header again is held for the day.
  assert.deepEqual(await alert({ kind: 'loopback', header: 'cf-ray', enforce: true }), { sent: false, reason: 'held' });
  // The counted one was not told on its own, so its own day is free: once the limit frees it goes.
  clock.t = T0 + DAY + 1000;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'fly-client-ip', enforce: true }), { sent: true });
  assert.equal(sent[4], tunnelAlertWords('loopback', 'fly-client-ip', true, 0));
  // Not held words when it was not held, and log mode keeps its own words when late.
  assert.ok(!sent[4].includes('This was held'));
  assert.match(tunnelAlertWords('loopback', 'via', false, 0, true), /^JarvisOS saw .*\(via\), let through \(hostCheck is "log"\)\. .* This was held by its limit/);
});

test('12-15 L2 (§106): a held header whose request comes again once the limit frees is told then, and the wake-up finds nothing', async () => {
  const timers = fakeTimers();
  const { clock, sent, alert } = harness({ timers });
  for (const header of ['via', 'forwarded', 'x-real-ip']) await alert({ kind: 'loopback', header, enforce: true });
  await alert({ kind: 'loopback', header: 'cdn-loop', enforce: true });
  assert.equal(timers.armed.length, 1);
  clock.t = T0 + DAY;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'cdn-loop', enforce: true }), { sent: true });
  assert.equal(sent.at(-1), tunnelAlertWords('loopback', 'cdn-loop', true, 0));
  timers.armed.shift().fn();
  await settled();
  assert.equal(sent.length, 4, 'nothing left to tell');
  assert.deepEqual(timers.armed, []);
  // A wake-up that comes while the limit is still full tells nothing and waits again.
  for (const header of ['cf-ray', 'cf-visitor']) await alert({ kind: 'loopback', header, enforce: true });
  clock.t += 1000;
  await alert({ kind: 'loopback', header: 'cf-ipcountry', enforce: true });
  assert.equal(timers.armed.length, 1);
  const early = timers.armed.shift();
  early.fn();
  await settled();
  assert.equal(sent.length, 6, 'no slot: nothing sent');
  assert.equal(timers.armed.length, 1, 'armed again');
  assert.ok(timers.armed[0].ms > 0);
});

test('12-15 L2 (§106): a held header whose late alert fails stays held and goes at its retry, not in a burst', async () => {
  const timers = fakeTimers();
  const clock = { t: T0 };
  const sent = [];
  let fail = false;
  const alert = createTunnelAlert({ clock: () => clock.t, log: () => {}, timers, send: async words => { if (fail) throw Object.assign(new Error('x'), { code: 'ENOTSENT' }); sent.push(words); } });
  for (const header of ['via', 'forwarded', 'x-real-ip']) await alert({ kind: 'loopback', header, enforce: true });
  for (const header of ['cf-ray', 'cf-visitor', 'cdn-loop']) await alert({ kind: 'loopback', header, enforce: true });
  clock.t = T0 + DAY;
  fail = true;
  timers.armed.shift().fn();
  await settled();
  assert.equal(sent.length, 3);
  assert.equal(timers.armed.length, 1, 'armed again');
  assert.ok(timers.armed[0].ms >= tunnel.TUNNEL_RETRY_MS, `not before the retry: ${timers.armed[0].ms}`);
  fail = false;
  clock.t = T0 + DAY + tunnel.TUNNEL_RETRY_MS;
  timers.armed.shift().fn();
  await settled();
  assert.equal(sent.length, 4);
  assert.equal(sent[3], tunnelAlertWords('loopback', 'cf-ray', true, ['cf-visitor', 'cdn-loop'], true), 'the first held, still first, with the other two counted');
  assert.deepEqual(timers.armed, []);
  assert.equal(tunnel.TUNNEL_DRAIN_MIN_MS, 1000);
});

test('12-15 L2 (§106): a held header whose late alert keeps failing wakes no sooner than a retry apart, and is tried as often as any other', async () => {
  const MIN = 60e3;
  // Drives the wake-ups for up to three days: [tries of cf-ray, other sends, waits].
  const drive = async also => {
    const timers = fakeTimers();
    const clock = { t: T0 };
    const tries = [];
    const sent = [];
    const alert = createTunnelAlert({ clock: () => clock.t, log: () => {}, timers, send: async (words, key) => { if (key !== 'loopback:cf-ray') { sent.push([clock.t, words]); return; } tries.push(clock.t); throw Object.assign(new Error('x'), { code: 'ENOTSENT' }); } });
    for (const header of ['via', 'forwarded', 'x-real-ip']) await alert({ kind: 'loopback', header, enforce: true });
    sent.length = 0;
    await alert({ kind: 'loopback', header: 'cf-ray', enforce: true });
    for (const header of also) await alert({ kind: 'loopback', header, enforce: false });
    const waits = [];
    for (let i = 0; i < 300 && clock.t < T0 + 3 * DAY && timers.armed.length > 0; i++) {
      const { fn, ms } = timers.armed.shift();
      waits.push(ms);
      clock.t += ms;
      fn();
      await settled();
    }
    assert.ok(waits.slice(1).every(ms => ms >= tunnel.TUNNEL_RETRY_MS), `no wake-up sooner than a retry: ${waits.slice(0, 12)}`);
    return { tries, sent, timers };
  };
  // Alone: the first try and four retries 15 minutes apart, then a day on (lib/alert-retry.mjs),
  // with no wake-up sooner than a retry while it waits out the day.
  const alone = await drive([]);
  // Since board 96a87bdb low 5 the day's wait is one wake-up, not 96, so the drive's last
  // wake-up lands past the third day and starts a third series there: its first try, a day
  // and an hour after the second series' first (Ultron's 12-15 low 4 on §109: pinned, not
  // cut off by a filter).
  assert.deepEqual(alone.tries.map(t => (t - T0 - DAY) / MIN), [0, 15, 30, 45, 60, ...[60, 75, 90, 105, 120].map(m => DAY / MIN + m), 2 * DAY / MIN + 120]);
  assert.deepEqual(alone.sent, []);
  // A second held one, from a request let through in log mode.
  const { tries, sent, timers } = await drive(['cf-visitor']);
  assert.deepEqual(tries.filter(t => t < T0 + 2 * DAY).map(t => (t - T0 - DAY) / MIN), [0, 15, 30, 45, 60]);
  // Once cf-ray waits out its day, the other held one goes at the next wake-up, with its
  // own log-mode words and cf-ray counted in them (so said, and no longer held).
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], T0 + DAY + 75 * MIN);
  assert.equal(sent[0][1], tunnelAlertWords('loopback', 'cf-visitor', false, ['cf-ray'], true));
  assert.equal(tries.length, 5);
  assert.deepEqual(timers.armed, [], 'nothing held: no wake-up');
});

// Ultron's 12-15 low 1 on §107 (board 8481d564): a loopback alert sent at its request whose
// send failed was not held, so with no later request for that header it was never tried
// again. Now it waits, first, and the wake-up sends it at its retry, in its own words
// (not "held by its limit"), and it is never counted as a held header. Fails on 7bca294.
test('8481d564 low 1: an alert told at its request whose send fails waits first and goes at its retry with no later request, in its own words', async () => {
  const timers = fakeTimers();
  const clock = { t: T0 };
  const sent = [];
  let fail = false;
  const alert = createTunnelAlert({ clock: () => clock.t, log: () => {}, timers, send: async words => { if (fail) throw Object.assign(new Error('x'), { code: 'ENOTSENT' }); sent.push(words); } });
  fail = true;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'cf-ray', enforce: false }), { sent: false, reason: 'failed' });
  fail = false;
  assert.equal(timers.armed.length, 1, 'a wake-up for its retry');
  assert.equal(timers.armed[0].ms, tunnel.TUNNEL_RETRY_MS);
  // Another header the same minute is told, and the failed one is not counted as held.
  clock.t += 60e3;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'via', enforce: true }), { sent: true });
  assert.equal(sent[0], tunnelAlertWords('loopback', 'via', true, 0));
  clock.t = T0 + tunnel.TUNNEL_RETRY_MS;
  timers.armed.shift().fn();
  await settled();
  assert.deepEqual(sent.slice(1), [tunnelAlertWords('loopback', 'cf-ray', false, 0, false)], 'its own log-mode words, not late');
  assert.deepEqual(timers.armed, [], 'nothing waits');
  assert.deepEqual(await alert({ kind: 'loopback', header: 'cf-ray', enforce: false }), { sent: false, reason: 'held' }, 'its day is used');

  // Beside a held header: its retry finds the limit full, so it is held then (board
  // 96a87bdb low 1), goes first when the limit frees in held words, counting the other.
  const t2 = fakeTimers();
  const c2 = { t: T0 };
  const s2 = [];
  let f2 = false;
  const a2 = createTunnelAlert({ clock: () => c2.t, log: () => {}, timers: t2, send: async words => { if (f2) throw Object.assign(new Error('x'), { code: 'ENOTSENT' }); s2.push(words); } });
  await a2({ kind: 'loopback', header: 'via', enforce: true });
  await a2({ kind: 'loopback', header: 'forwarded', enforce: true });
  f2 = true;
  c2.t += 1000;
  assert.equal((await a2({ kind: 'loopback', header: 'cf-ray', enforce: true })).reason, 'failed');
  f2 = false;
  assert.equal((await a2({ kind: 'loopback', header: 'x-real-ip', enforce: true })).sent, true, 'its slot was given back');
  assert.equal((await a2({ kind: 'loopback', header: 'cdn-loop', enforce: true })).reason, 'capped');
  assert.equal(t2.armed.length, 1, 'the retry\'s wake-up stays: it is the sooner');
  c2.t = T0 + 1000 + tunnel.TUNNEL_RETRY_MS;
  t2.armed.shift().fn();
  await settled();
  assert.equal(s2.length, 3, 'the limit is full: nothing goes at the retry');
  assert.equal(t2.armed.length, 1);
  assert.equal(t2.armed[0].ms, T0 + DAY - c2.t, 'armed again for when the limit frees');
  c2.t = T0 + DAY;
  t2.armed.shift().fn();
  await settled();
  assert.deepEqual(s2.slice(3), [tunnelAlertWords('loopback', 'cf-ray', true, ['cdn-loop'], true)], 'the failed one first, held since its retry, the other counted');
  assert.deepEqual(t2.armed, []);
});

// Funnel's alert, sent at its request and failed, likewise waits for its retry; and while
// held headers wait for the limit's day its sooner wake-up replaces theirs (cleared when the
// timers can, else passed over when the old one fires). Fails on 7bca294.
test('8481d564 low 1: a Funnel alert that failed goes at its retry even while held headers wait for the day', async () => {
  const armed = [], cleared = [];
  const timers = { set(fn, ms) { armed.push({ fn, ms, id: armed.length + 1 }); return armed.length; }, clear(id) { cleared.push(id); } };
  const clock = { t: T0 };
  const sent = [];
  let fail = false;
  const alert = createTunnelAlert({ clock: () => clock.t, log: () => {}, timers, send: async words => { if (fail) throw Object.assign(new Error('x'), { code: 'ENOTSENT' }); sent.push(words); } });
  for (const header of ['via', 'forwarded', 'x-real-ip']) await alert({ kind: 'loopback', header, enforce: true });
  await alert({ kind: 'loopback', header: 'cf-ray', enforce: true });
  assert.deepEqual(armed.map(a => a.ms), [DAY]);
  clock.t += 60e3;
  fail = true;
  assert.equal((await alert({ kind: 'funnel', header: FUNNEL_HEADER, enforce: true })).reason, 'failed');
  fail = false;
  assert.deepEqual(armed.map(a => a.ms), [DAY, tunnel.TUNNEL_RETRY_MS], 'a sooner wake-up');
  assert.deepEqual(cleared, [1], 'the later one dropped');
  // The old one, had it fired, does nothing.
  armed[0].fn();
  await settled();
  assert.equal(sent.length, 3);
  assert.equal(armed.length, 2);
  clock.t += tunnel.TUNNEL_RETRY_MS;
  armed[1].fn();
  await settled();
  assert.deepEqual(sent.slice(3), [tunnelAlertWords('funnel', FUNNEL_HEADER, true)]);
  assert.equal(armed.length, 3);
  assert.equal(armed[2].ms, T0 + DAY - clock.t, 'then the held header\'s wake-up at the day');
  clock.t = T0 + DAY;
  armed[2].fn();
  await settled();
  assert.deepEqual(sent.slice(4), [tunnelAlertWords('loopback', 'cf-ray', true, 0, true)]);
  // Timers that can't clear: the replaced one, when it fires, is passed over.
  const plain = fakeTimers();
  const c3 = { t: T0 };
  let f3 = false, n3 = 0;
  const a3 = createTunnelAlert({ clock: () => c3.t, log: () => {}, timers: plain, send: async () => { n3++; if (f3) throw Object.assign(new Error('x'), { code: 'ENOTSENT' }); } });
  for (const header of ['via', 'forwarded', 'x-real-ip', 'cf-ray']) await a3({ kind: 'loopback', header, enforce: true });
  f3 = true;
  await a3({ kind: 'funnel', header: FUNNEL_HEADER, enforce: true });
  assert.equal(plain.armed.length, 2);
  plain.armed[0].fn();
  await settled();
  assert.equal(n3, 4, 'the replaced wake-up sends nothing');
  assert.equal(plain.armed.length, 2, 'and arms nothing');
});

// Ultron's 12-15 low 5 on §107: Node fires a setTimeout of more than 2^31-1 ms after 1 ms, so
// a far wake-up (a long `everyMs`) would have been a 1 ms poll. Now cut to that, and a
// wake-up that finds nothing arms again. Fails on 7bca294.
test('8481d564 low 5: the wake-up\'s delay is never more than 2^31-1 ms', async () => {
  const timers = fakeTimers();
  const clock = { t: T0 };
  const sent = [];
  const LONG = 40 * DAY;
  const alert = createTunnelAlert({ clock: () => clock.t, everyMs: LONG, log: () => {}, timers, send: async w => { sent.push(w); } });
  for (const header of ['via', 'forwarded', 'x-real-ip']) await alert({ kind: 'loopback', header, enforce: true });
  await alert({ kind: 'loopback', header: 'cf-ray', enforce: true });
  assert.equal(tunnel.TUNNEL_DRAIN_MAX_MS, 2 ** 31 - 1);
  assert.deepEqual(timers.armed.map(a => a.ms), [2 ** 31 - 1]);
  clock.t += 2 ** 31 - 1;
  timers.armed.shift().fn();
  await settled();
  assert.equal(sent.length, 3, 'nothing yet');
  assert.deepEqual(timers.armed.map(a => a.ms), [T0 + LONG - clock.t], 'armed again for the rest');
  clock.t = T0 + LONG;
  timers.armed.shift().fn();
  await settled();
  assert.deepEqual(sent.slice(3), [tunnelAlertWords('loopback', 'cf-ray', true, 0, true)]);
});

// ---- Ultron's five lows on §108 (board 96a87bdb) ----
const MIN = 60e3;
const failing = () => Object.assign(new Error('x'), { code: 'ENOTSENT' });
// Fires every armed wake-up in turn (a replaced one does nothing), moving the clock to each,
// until none is armed or `until` is passed. Answers the delays it waited.
const driveTimers = async (timers, clock, until, max = 400) => {
  const waits = [];
  for (let i = 0; i < max && timers.armed.length > 0; i++) {
    const { fn, ms } = timers.armed.shift();
    if (clock.t + ms > until) { timers.armed.unshift({ fn, ms }); break; }
    waits.push(ms);
    clock.t += ms;
    fn();
    await settled();
  }
  return waits;
};

// Low 1: a loopback alert sent at its request whose send failed was not held, so when its
// retry found the 3-a-day limit full it waited for the limit's day and then went in its own
// words, a day late and never counted. During an outage the limit never fills (a failed
// send gives its slot back), so a local flood of headers queued one alert each, told three
// a day for days. Now one whose retry finds no room is held: counted into the next loopback
// alert and told late in held words. Fails on 19f20ce (six alerts over three days).
test('96a87bdb low 1: a failed loopback alert whose retry finds the limit full is held, so a flood during an outage ends as three alerts and one count', async () => {
  const timers = fakeTimers();
  const clock = { t: T0 };
  const sent = [];
  let fail = true;
  const alert = createTunnelAlert({ clock: () => clock.t, log: () => {}, timers, send: async words => { if (fail) throw failing(); sent.push([clock.t, words]); } });
  const flood = ['via', 'forwarded', 'x-real-ip', 'cf-ray', 'cf-visitor', 'cdn-loop'];
  for (const header of flood) { assert.equal((await alert({ kind: 'loopback', header, enforce: true })).reason, 'failed', header); clock.t += 1000; }
  fail = false;
  await driveTimers(timers, clock, T0 + 4 * DAY);
  assert.equal(sent.length, 4, sent.map(([t, w]) => `${(t - T0) / MIN} ${w.slice(70, 140)}`).join('\n'));
  // The last three to fail go at their retry, in their own words, each counting nothing.
  const firstRetry = T0 + 5000 + tunnel.TUNNEL_RETRY_MS;
  assert.deepEqual(sent.slice(0, 3).map(([, w]) => w), ['cdn-loop', 'cf-visitor', 'cf-ray'].map(h => tunnelAlertWords('loopback', h, true, 0, false)));
  assert.ok(sent[0][0] >= firstRetry && sent[2][0] < firstRetry + 10e3, 'at the retry');
  // The other three were held at their retry: one goes when the limit frees, in held
  // words, with the other two counted; nothing is left waiting.
  assert.equal(sent[3][1], tunnelAlertWords('loopback', 'x-real-ip', true, ['via', 'forwarded'], true));
  assert.equal(sent[3][0], sent[0][0] + DAY);
  assert.deepEqual(timers.armed, []);
});

// Timers that keep each wake-up's due time on the test's clock, and a driver that fires
// them in due order, moving the clock to each (never back), until `until`.
const clockTimers = clock => {
  const armed = [];
  return { armed, set(fn, ms) { armed.push({ fn, due: clock.t + ms }); return armed.length; } };
};
const driveDue = async (timers, clock, until, max = 400) => {
  for (let i = 0; i < max && timers.armed.length > 0; i++) {
    timers.armed.sort((a, b) => a.due - b.due);
    if (timers.armed[0].due > until) break;
    const { fn, due } = timers.armed.shift();
    clock.t = Math.max(clock.t, due);
    fn();
    await settled();
  }
};

// The hold at the retry is the limit's, so loopback only: a Funnel alert held there would
// be counted into the next loopback alert as one of its headers and dropped. And a failed
// alert's retry is woken for even when another wake-up came first and the limit has filled
// since, or it would wait for the limit's day and go then in its own words.
test('96a87bdb low 1: a Funnel alert is never held, so a loopback alert never counts it; a failed one is woken for at its retry after another wake-up', async () => {
  const clock = { t: T0 };
  const timers = clockTimers(clock);
  const sent = [];
  let fail = false;
  const alert = createTunnelAlert({ clock: () => clock.t, log: () => {}, timers, send: async words => { if (fail) throw failing(); sent.push([clock.t, words]); } });
  for (const header of ['via', 'forwarded', 'x-real-ip']) await alert({ kind: 'loopback', header, enforce: true });
  // Funnel fails twice with the limit full: at its request and at its retry.
  clock.t = T0 + DAY - 20 * MIN;
  fail = true;
  assert.equal((await alert({ kind: 'funnel', header: FUNNEL_HEADER, enforce: true })).reason, 'failed');
  await driveDue(timers, clock, T0 + DAY - 1);
  assert.equal(clock.t, T0 + DAY - 5 * MIN, 'its retry came');
  fail = false;
  // The limit frees: a loopback alert goes, counting nothing; Funnel's goes at its retry.
  clock.t = T0 + DAY;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'cf-ray', enforce: true }), { sent: true });
  assert.equal(sent.at(-1)[1], tunnelAlertWords('loopback', 'cf-ray', true, 0));
  await driveDue(timers, clock, T0 + DAY + 30 * MIN);
  assert.deepEqual(sent.filter(([, w]) => w.includes('Funnel')).map(([t]) => t), [T0 + DAY + 10 * MIN], 'Funnel\'s at its retry');

  // Funnel fails, then a loopback alert fails five minutes on; the limit fills; Funnel's
  // wake-up comes first and sends it. The loopback one is still woken for at its retry,
  // found the limit full and held, and goes late when the limit frees.
  const c2 = { t: T0 };
  const t2 = clockTimers(c2);
  const s2 = [];
  let f2 = false;
  const a2 = createTunnelAlert({ clock: () => c2.t, log: () => {}, timers: t2, send: async words => { if (f2) throw failing(); s2.push([c2.t, words]); } });
  await a2({ kind: 'loopback', header: 'via', enforce: true });
  await a2({ kind: 'loopback', header: 'forwarded', enforce: true });
  f2 = true;
  assert.equal((await a2({ kind: 'funnel', header: FUNNEL_HEADER, enforce: true })).reason, 'failed');
  c2.t = T0 + 5 * MIN;
  assert.equal((await a2({ kind: 'loopback', header: 'cf-ray', enforce: true })).reason, 'failed');
  f2 = false;
  assert.equal((await a2({ kind: 'loopback', header: 'x-real-ip', enforce: true })).sent, true, 'the limit is full now');
  await driveDue(t2, c2, T0 + 2 * DAY);
  assert.deepEqual(s2.slice(3).map(([t, w]) => [(t - T0) / MIN, w]), [
    [15, tunnelAlertWords('funnel', FUNNEL_HEADER, true)],
    [DAY / MIN, tunnelAlertWords('loopback', 'cf-ray', true, 0, true)]
  ]);
});

// Low 2: a header counted into an alert whose send is in flight could be told on its own
// meanwhile (the limit freed a slot), fail, and wait again for its retry, not held; the
// first alert's send then deleted it as counted, so its retry never came. Now only entries
// still held are deleted. Fails on 19f20ce (cf-ray is never told).
test('96a87bdb low 2: an alert that failed during another alert\'s send stays waiting; that send deletes only what is still held', async () => {
  const timers = fakeTimers();
  const clock = { t: T0 };
  const sent = [];
  let gate = null;
  let failKey = null;
  const alert = createTunnelAlert({ clock: () => clock.t, log: () => {}, timers, send: async (words, key) => { if (gate !== null && key === 'loopback:x-forwarded-for') await gate.promise; if (key === failKey) throw failing(); sent.push(words); } });
  for (const [i, header] of ['via', 'forwarded', 'x-real-ip'].entries()) { clock.t = T0 + i * 1000; await alert({ kind: 'loopback', header, enforce: true }); }
  clock.t = T0 + 10 * MIN;
  assert.equal((await alert({ kind: 'loopback', header: 'cf-ray', enforce: true })).reason, 'capped');
  // via's slot frees: a new header goes, counting cf-ray, and its send is slow.
  clock.t = T0 + DAY;
  let open;
  gate = { promise: new Promise(r => { open = r; }) };
  const slow = alert({ kind: 'loopback', header: 'x-forwarded-for', enforce: true });
  await settled();
  // Meanwhile forwarded's slot frees and cf-ray's own request comes; its send fails.
  clock.t = T0 + DAY + 1000;
  failKey = 'loopback:cf-ray';
  assert.equal((await alert({ kind: 'loopback', header: 'cf-ray', enforce: true })).reason, 'failed');
  failKey = null;
  open();
  assert.deepEqual(await slow, { sent: true });
  assert.equal(sent.at(-1), tunnelAlertWords('loopback', 'x-forwarded-for', true, ['cf-ray']), 'cf-ray was held when it began');
  // cf-ray still waits for its retry, and goes then in its own words. (The wake-up armed
  // for the limit's day is due now: it finds cf-ray waiting for its retry and arms for it.)
  const before = sent.length;
  timers.armed.shift().fn();
  await settled();
  assert.deepEqual(timers.armed.map(a => a.ms), [tunnel.TUNNEL_RETRY_MS]);
  await driveTimers(timers, clock, T0 + DAY + 1000 + tunnel.TUNNEL_RETRY_MS + 5000);
  assert.deepEqual(sent.slice(before), [tunnelAlertWords('loopback', 'cf-ray', true, 0, false)]);
});

// Low 4: a clock stepped back kept the day's alert times that now lay ahead, and the
// limit stayed full until the clock caught up (days, for a big step). Times later than now
// are dropped. The schedule's day for a key and the wake-up's "not before" are cut the same
// way, to no more than they were set for. Fails on 19f20ce (capped).
test('96a87bdb low 4: a clock stepped back frees the limit; a key\'s day and the retry wait are kept to what they were set for', async () => {
  const { clock, sent, alert } = harness();
  for (const header of ['via', 'forwarded', 'x-real-ip']) await alert({ kind: 'loopback', header, enforce: true });
  clock.t = T0 - 2 * DAY;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'cf-ray', enforce: true }), { sent: true }, 'alert times ahead of now are dropped');
  // via went at T0 (now two days ahead): held for a day from when the step is seen, not three.
  assert.deepEqual(await alert({ kind: 'loopback', header: 'via', enforce: true }), { sent: false, reason: 'held' });
  clock.t = T0 - DAY - 1;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'via', enforce: true }), { sent: false, reason: 'held' });
  clock.t = T0 - DAY;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'via', enforce: true }), { sent: true });
  assert.equal(sent.length, 5);

  // A failed send's wake-up, armed before the step, comes no later than a retry after it.
  const timers = fakeTimers();
  const c2 = { t: T0 };
  let fail = true;
  const s2 = [];
  const a2 = createTunnelAlert({ clock: () => c2.t, log: () => {}, timers, send: async w => { if (fail) throw failing(); s2.push(w); } });
  assert.equal((await a2({ kind: 'funnel', header: FUNNEL_HEADER, enforce: true })).reason, 'failed');
  c2.t = T0 - 2 * DAY;
  timers.armed.shift().fn();
  await settled();
  assert.deepEqual(timers.armed.map(a => a.ms), [tunnel.TUNNEL_RETRY_MS], 'armed again a retry on, not two days and a retry');
  fail = false;
  c2.t += tunnel.TUNNEL_RETRY_MS;
  timers.armed.shift().fn();
  await settled();
  assert.deepEqual(s2, [tunnelAlertWords('funnel', FUNNEL_HEADER, true)]);
});

// Low 5: while an alert's retries were used up (it waits a day, lib/alert-retry.mjs), the
// wake-up came every 15 minutes, found it still waiting, and armed again: 90-odd empty
// wake-ups a day. Now it is armed for the key's own next time (the schedule's nextAt).
// Fails on 19f20ce.
test('96a87bdb low 5: an alert whose retries are used up is woken for at its next try, not every 15 minutes', async () => {
  const timers = fakeTimers();
  const clock = { t: T0 };
  const tries = [];
  const alert = createTunnelAlert({ clock: () => clock.t, log: () => {}, timers, send: async () => { tries.push(clock.t); throw failing(); } });
  await alert({ kind: 'funnel', header: FUNNEL_HEADER, enforce: true });
  const waits = await driveTimers(timers, clock, T0 + DAY + 60 * MIN);
  assert.deepEqual(waits.map(ms => ms / MIN), [15, 15, 15, 15, DAY / MIN]);
  assert.deepEqual(tries.map(t => (t - T0) / MIN), [0, 15, 30, 45, 60, DAY / MIN + 60]);
});

// ---- Ultron's four lows on §109 (board 69d185bd) ----
// Timers that count in their own time (`now`), apart from the wall clock the alert reads, as
// Node's setTimeout does (it runs on a monotonic clock, so a step of the wall clock moves no
// timer). The driver fires them in due order and moves both clocks by the same amount.
const monoTimers = () => {
  const mono = { t: 1e6 };
  const armed = [];
  let ids = 0;
  return {
    mono, armed,
    now: () => mono.t,
    set(fn, ms) { const id = ++ids; armed.push({ id, fn, due: mono.t + ms }); return id; },
    clear(id) { const i = armed.findIndex(a => a.id === id); if (i >= 0) armed.splice(i, 1); }
  };
};
const driveMono = async (timers, clock, until, max = 400) => {
  for (let i = 0; i < max && timers.armed.length > 0; i++) {
    timers.armed.sort((a, b) => a.due - b.due);
    if (timers.armed[0].due > until) break;
    const { fn, due } = timers.armed.shift();
    const step = Math.max(0, due - timers.mono.t);
    timers.mono.t += step;
    clock.t += step;
    fn();
    await settled();
  }
};

// Low 1: the armed wake-up's due time was kept on the wall clock, and a sooner one replaced
// it only when that time lay further ahead. After the wall clock stepped forward past it, a
// wake-up still a day off in real time looked overdue, so it was kept: an alert whose send
// failed then, and the held header the step had freed, waited that day. The due time is now
// kept on the timers' own clock (performance.now() for the real ones). Fails on 0bee6d9.
test('69d185bd low 1: after the wall clock steps forward, a wake-up armed before the step is replaced by a sooner one, by the timers\' own time', async () => {
  const clock = { t: T0 };
  const timers = monoTimers();
  const sent = [];
  let fail = false;
  const alert = createTunnelAlert({ clock: () => clock.t, log: () => {}, timers, send: async words => { if (fail) throw failing(); sent.push([clock.t, words]); } });
  for (const header of ['via', 'forwarded', 'x-real-ip']) await alert({ kind: 'loopback', header, enforce: true });
  clock.t += 10 * MIN;
  timers.mono.t += 10 * MIN;
  assert.equal((await alert({ kind: 'loopback', header: 'cf-ray', enforce: true })).reason, 'capped');
  assert.deepEqual(timers.armed.map(a => a.due - timers.mono.t), [DAY - 10 * MIN], 'a wake-up for the limit\'s day');
  // The wall clock steps two days forward; a second passes on the timers' own clock.
  clock.t += 2 * DAY;
  timers.mono.t += 1000;
  const step = clock.t;
  fail = true;
  assert.equal((await alert({ kind: 'funnel', header: FUNNEL_HEADER, enforce: true })).reason, 'failed');
  fail = false;
  assert.deepEqual(timers.armed.map(a => a.due - timers.mono.t), [tunnel.TUNNEL_RETRY_MS], 'the day-long one dropped for the retry');
  await driveMono(timers, clock, timers.mono.t + 2 * DAY);
  assert.deepEqual(sent.slice(3).map(([t, w]) => [t - step, w]), [
    [tunnel.TUNNEL_RETRY_MS, tunnelAlertWords('funnel', FUNNEL_HEADER, true)],
    [tunnel.TUNNEL_RETRY_MS + 1000, tunnelAlertWords('loopback', 'cf-ray', true, [], true)]
  ]);
  assert.deepEqual(timers.armed, []);
  // The real timers count on performance.now(), which a step of the wall clock leaves alone.
  // (Board e6ab1867 low 3: a stub of Date.now alone could not fail here, since performance.now
  // never reads it; performance.now is stubbed too, so a `now` on any other clock fails. That
  // createTunnelAlert uses these timers, and arm their `now`, is the source test below.)
  const realNow = Date.now;
  try {
    Date.now = () => realNow() + 2 * DAY;
    performance.now = () => 1234.5;
    assert.equal(tunnel.TUNNEL_TIMERS.now(), 1234.5);
  } finally { Date.now = realNow; delete performance.now; }
  assert.ok(Math.abs(tunnel.TUNNEL_TIMERS.now() - performance.now()) < 1000);
});

// Low 2: a held header counted into an alert whose send was out could be told late by the
// wake-up meanwhile (a slot freed), fail, and wait again, still held; the first send's
// success then deleted it as counted (it was still held), so its retry never came. Now a
// send deletes only the very entries it counted, unchanged since; a header only seen again
// meanwhile keeps its entry, so it is one of those counted. Fails on 0bee6d9 (cf-ray is
// never told).
test('69d185bd low 2: a late alert from the wake-up that fails during a counting send stays waiting and goes at its retry; a header only seen again meanwhile is counted', async () => {
  const timers = fakeTimers();
  const clock = { t: T0 };
  const sent = [];
  let gate = null;
  let failKey = null;
  const alert = createTunnelAlert({ clock: () => clock.t, log: () => {}, timers, send: async (words, key) => { if (gate !== null && key === 'loopback:x-forwarded-for') await gate.promise; if (key === failKey) throw failing(); sent.push([clock.t, words]); } });
  for (const [i, header] of ['via', 'forwarded', 'x-real-ip'].entries()) { clock.t = T0 + i * 1000; await alert({ kind: 'loopback', header, enforce: true }); }
  clock.t = T0 + 10 * MIN;
  for (const header of ['cf-ray', 'cf-visitor']) assert.equal((await alert({ kind: 'loopback', header, enforce: true })).reason, 'capped', header);
  assert.equal(timers.armed.length, 1);
  // via's slot frees: a new header goes, counting both held ones, and its send is slow.
  clock.t = T0 + DAY;
  let open;
  gate = { promise: new Promise(r => { open = r; }) };
  const slow = alert({ kind: 'loopback', header: 'x-forwarded-for', enforce: true });
  await settled();
  // cf-visitor's request comes again while the limit is full: still the one held header.
  clock.t = T0 + DAY + 500;
  assert.equal((await alert({ kind: 'loopback', header: 'cf-visitor', enforce: true })).reason, 'capped');
  // forwarded's slot frees, and the wake-up tells cf-ray late; its send fails.
  clock.t = T0 + DAY + 1000;
  failKey = 'loopback:cf-ray';
  timers.armed.shift().fn();
  await settled();
  failKey = null;
  assert.equal(sent.length, 3, 'nothing sent yet');
  open();
  assert.deepEqual(await slow, { sent: true });
  assert.equal(sent.at(-1)[1], tunnelAlertWords('loopback', 'x-forwarded-for', true, ['cf-ray', 'cf-visitor']), 'both were held when it began');
  // cf-ray still waits, held, and goes at its retry in held words; cf-visitor was counted.
  const before = sent.length;
  await driveTimers(timers, clock, T0 + 2 * DAY + 10 * MIN);
  assert.deepEqual(sent.slice(before), [[T0 + DAY + 1000 + tunnel.TUNNEL_RETRY_MS, tunnelAlertWords('loopback', 'cf-ray', true, [], true)]]);
  assert.deepEqual(timers.armed, []);
});

// Low 3: a header counted into another alert was only a number in its words, so a local
// process could turn a real tunnel's header into "1 other": its send fails, its retry finds
// the limit full and holds it, and a junk request when the limit frees counts it. Now up to
// three counted headers are named, the first seen first (a junk flood that comes later is
// never named before it), and only names on the fixed PROXY_HEADERS list. Fails on 0bee6d9.
// Since board e6ab1867 low 1 (Ultron's 12-15 lows on §110) every counted name on the list
// is said, not three: a flood sent before the real header made it "and N more" (below).
test('69d185bd low 3: a loopback alert names every header it counts, in the order given, from the fixed list only', () => {
  const also = (others, enforce = true) => tunnelAlertWords('loopback', 'via', enforce, others).replace(/^.* no program on this machine sends one\./, '');
  assert.equal(also(['cf-ray']), ' It also saw 1 other proxy header on such requests (cf-ray), held by its limit of 3 headers a day. The service log has the host: lines; this is said at most once a day.');
  assert.equal(also(['cf-ray', 'cdn-loop']), ' It also saw 2 other proxy headers on such requests (cf-ray and cdn-loop), held by its limit of 3 headers a day. The service log has the host: lines; this is said at most once a day.');
  assert.equal(also(['cf-ray', 'cdn-loop', 'fly-client-ip']), ' It also saw 3 other proxy headers on such requests (cf-ray, cdn-loop and fly-client-ip), held by its limit of 3 headers a day. The service log has the host: lines; this is said at most once a day.');
  assert.equal(also(['cf-ray', 'cdn-loop', 'fly-client-ip', 'x-real-ip', 'forwarded']), ' It also saw 5 other proxy headers on such requests (cf-ray, cdn-loop, fly-client-ip, x-real-ip and forwarded), held by its limit of 3 headers a day. The service log has the host: lines; this is said at most once a day.');
  // A name not on the list, or Funnel's, is counted and never named.
  const odd = also(['Host: evil.example', 'cf-ray', FUNNEL_HEADER, 'CF-RAY', 'x-forwarded-for']);
  assert.ok(odd.startsWith(' It also saw 5 other proxy headers on such requests (cf-ray, x-forwarded-for and 3 more), held'), odd);
  assert.equal(also(['nope']), ' It also saw 1 other proxy header on such requests, held by its limit of 3 headers a day. The service log has the host: lines; this is said at most once a day.');
  // A number is a bare count, as before; none is nothing.
  assert.ok(also(2).startsWith(' It also saw 2 other proxy headers on such requests, held'));
  assert.ok(also([]).startsWith(' The service log'));
});

test('69d185bd low 3: a real header whose retry is held is named first when a later junk request counts it, whatever the later failures did to the order', async () => {
  const clock = { t: T0 };
  const timers = clockTimers(clock);
  const sent = [];
  let fail = false;
  const alert = createTunnelAlert({ clock: () => clock.t, log: () => {}, timers, send: async words => { if (fail) throw failing(); sent.push([clock.t, words]); } });
  for (const header of ['via', 'forwarded']) await alert({ kind: 'loopback', header, enforce: true });
  // The network goes down: a tunnel's cf-ray fails, then four junk headers fail after it
  // (each failed one waits first, so cf-ray ends last in line).
  fail = true;
  clock.t = T0 + MIN;
  assert.equal((await alert({ kind: 'loopback', header: 'cf-ray', enforce: true })).reason, 'failed');
  const junk = ['true-client-ip', 'x-client-ip', 'x-original-host', 'x-forwarded-host'];
  for (const header of junk) { clock.t += MIN; assert.equal((await alert({ kind: 'loopback', header, enforce: true })).reason, 'failed', header); }
  // It comes back, and a junk request fills the limit; every retry then finds it full.
  fail = false;
  clock.t += MIN;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'x-real-ip', enforce: true }), { sent: true });
  await driveDue(timers, clock, T0 + DAY - 1);
  assert.equal(sent.length, 3, 'all five held at their retry');
  // The limit frees, and a junk request gets there before the wake-up: it counts all five.
  clock.t = T0 + DAY;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'x-forwarded-proto', enforce: true }), { sent: true });
  assert.match(sent.at(-1)[1], /\(x-forwarded-proto\)\. .* It also saw 5 other proxy headers on such requests \(cf-ray, true-client-ip, x-client-ip, x-original-host and x-forwarded-host\), held by its limit of 3 headers a day\. /);
  assert.equal(sent.at(-1)[1], tunnelAlertWords('loopback', 'x-forwarded-proto', true, ['cf-ray', ...junk]));
  await driveDue(timers, clock, T0 + 2 * DAY);
  assert.equal(sent.length, 4, 'nothing left: all five were counted');
});

// "First seen" is when a header first came to wait, and a send of it that fails keeps
// that: two held headers whose own requests fail in the other order are still named in the
// order they were first seen. And one seen again while held takes the latest request's mode.
test('69d185bd low 3: a held header keeps its first sighting through a failed send, and takes the latest request\'s mode', async () => {
  const clock = { t: T0 };
  const timers = clockTimers(clock);
  const sent = [];
  let fail = false;
  const alert = createTunnelAlert({ clock: () => clock.t, log: () => {}, timers, send: async words => { if (fail) throw failing(); sent.push([clock.t, words]); } });
  for (const [i, header] of ['via', 'forwarded', 'x-real-ip'].entries()) { clock.t = T0 + i * 1000; await alert({ kind: 'loopback', header, enforce: true }); }
  clock.t = T0 + MIN;
  assert.equal((await alert({ kind: 'loopback', header: 'cf-ray', enforce: true })).reason, 'capped');
  clock.t = T0 + 2 * MIN;
  assert.equal((await alert({ kind: 'loopback', header: 'x-client-ip', enforce: true })).reason, 'capped');
  // The limit frees while the network is down: x-client-ip's request comes, then cf-ray's.
  fail = true;
  clock.t = T0 + DAY + 3000;
  assert.equal((await alert({ kind: 'loopback', header: 'x-client-ip', enforce: true })).reason, 'failed');
  clock.t += 1000;
  assert.equal((await alert({ kind: 'loopback', header: 'cf-ray', enforce: true })).reason, 'failed');
  // It comes back, the limit fills, and both are held at their retry.
  fail = false;
  for (const header of ['true-client-ip', 'x-original-host', 'x-forwarded-host']) { clock.t += 1000; assert.deepEqual(await alert({ kind: 'loopback', header, enforce: true }), { sent: true }, header); }
  const freeAt = clock.t - 2000 + DAY;
  await driveDue(timers, clock, freeAt - 1);
  assert.equal(sent.length, 6);
  clock.t = freeAt;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'x-forwarded-proto', enforce: true }), { sent: true });
  assert.equal(sent.at(-1)[1], tunnelAlertWords('loopback', 'x-forwarded-proto', true, ['cf-ray', 'x-client-ip']), 'first seen first, not failed last first');

  // The mode: held under "enforce", seen again in log mode, told late in log mode.
  const c2 = { t: T0 };
  const t2 = clockTimers(c2);
  const s2 = [];
  const a2 = createTunnelAlert({ clock: () => c2.t, log: () => {}, timers: t2, send: async words => { s2.push(words); } });
  for (const header of ['via', 'forwarded', 'x-real-ip', 'cf-ray']) await a2({ kind: 'loopback', header, enforce: true });
  c2.t += MIN;
  assert.equal((await a2({ kind: 'loopback', header: 'cf-ray', enforce: false })).reason, 'capped');
  await driveDue(t2, c2, T0 + 2 * DAY);
  assert.deepEqual(s2.slice(3), [tunnelAlertWords('loopback', 'cf-ray', false, [], true)]);
});

// Board e6ab1867, Ultron's 12-15 lows on §110. Low 1: only the first three counted headers
// were named, so a burst of junk headers held before a real tunnel's header made it "and 2
// more": first seen first kept a later flood out of the names, not an earlier one. Now every
// counted name on the list is said (25 at most, the longest words well under Discord's
// 2,000 characters). Fails on 4ffe3c2 ("x-original-host and 2 more").
test('e6ab1867 low 1: a real header held after a burst of junk headers is still named when they are counted', async () => {
  const { clock, sent, alert } = harness({ timers: fakeTimers() });
  for (const [i, header] of ['via', 'forwarded', 'x-real-ip'].entries()) { clock.t = T0 + i * 1000; assert.deepEqual(await alert({ kind: 'loopback', header, enforce: true }), { sent: true }); }
  const junk = ['true-client-ip', 'x-client-ip', 'x-original-host', 'x-forwarded-host'];
  for (const header of junk) { clock.t += MIN; assert.equal((await alert({ kind: 'loopback', header, enforce: true })).reason, 'capped', header); }
  clock.t += MIN;
  assert.equal((await alert({ kind: 'loopback', header: 'cf-ray', enforce: true })).reason, 'capped');
  // The limit frees, and a junk request gets there before the wake-up: it counts all five.
  clock.t = T0 + DAY;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'x-forwarded-proto', enforce: true }), { sent: true });
  assert.equal(sent.at(-1), tunnelAlertWords('loopback', 'x-forwarded-proto', true, [...junk, 'cf-ray']));
  assert.ok(sent.at(-1).includes(' (true-client-ip, x-client-ip, x-original-host, x-forwarded-host and cf-ray), held by'), sent.at(-1));
});

test('e6ab1867 low 1: the most an alert can count is named in full, under Discord\'s 2,000 characters; a name is said once', () => {
  const loop = PROXY_HEADERS.filter(h => h !== FUNNEL_HEADER);
  // The longest words: log mode, told late, the other 25 counted.
  const words = tunnelAlertWords('loopback', loop[0], false, loop.slice(1), true);
  assert.ok(words.includes(` It also saw 25 other proxy headers on such requests (${loop.slice(1, -1).join(', ')} and ${loop.at(-1)}), held`), words);
  assert.ok(!/ more\)/.test(words), words);
  assert.ok(words.length < 2000, String(words.length));
  assert.ok(!('TUNNEL_NAMED_OTHERS' in tunnel), 'no cap on the names');
  // Whatever a caller passes, each name is said once, so the words stay this short.
  const twice = tunnelAlertWords('loopback', 'via', true, Array(1000).fill('cf-ray'));
  assert.ok(twice.length < 2000, String(twice.length));
});

// Board 435efb8e, Ultron's 12-15 low 2 on §111: the names were deduplicated but the count was
// not, so one header passed 1,000 times read "1000 other proxy headers (cf-ray and 999
// more)", a header counted as 999 others. Now the count is of distinct values: each name on
// the list once, and each name off it once (still never said). Fails on 89d5289.
test('435efb8e low 2: a header passed many times is counted once, on the list or off it', () => {
  const also = others => tunnelAlertWords('loopback', 'via', true, others).replace(/^.* no program on this machine sends one\./, '').replace(/, held by .*$/, '');
  assert.equal(also(Array(1000).fill('cf-ray')), ' It also saw 1 other proxy header on such requests (cf-ray)');
  assert.equal(also(['cf-ray', 'x-real-ip', 'cf-ray', 'x-real-ip']), ' It also saw 2 other proxy headers on such requests (cf-ray and x-real-ip)');
  // Off the list: counted once each, never said; 'CF-RAY' is not the list's 'cf-ray'.
  assert.equal(also(['x-junk', 'cf-ray', 'x-junk', 'CF-RAY', 'x-junk', 'CF-RAY']), ' It also saw 3 other proxy headers on such requests (cf-ray and 2 more)');
  assert.equal(also(Array(1000).fill('x-junk')), ' It also saw 1 other proxy header on such requests');
  // Funnel's header, off the loopback list, is counted once however often it comes.
  assert.equal(also([FUNNEL_HEADER, 'via', FUNNEL_HEADER]), ' It also saw 2 other proxy headers on such requests (via and 1 more)');
});

// Low 2: "first seen" was the wall clock, so a header held after a step back of the clock
// was named before one held earlier. Now it is a count that only goes up. Fails on 4ffe3c2
// (x-client-ip named first).
test('e6ab1867 low 2: first seen is the order headers came to wait, whatever the wall clock did', async () => {
  const { clock, sent, alert } = harness({ timers: fakeTimers() });
  for (const [i, header] of ['via', 'forwarded', 'x-real-ip'].entries()) { clock.t = T0 + i * 1000; await alert({ kind: 'loopback', header, enforce: true }); }
  clock.t = T0 + 10 * MIN;
  assert.equal((await alert({ kind: 'loopback', header: 'cf-ray', enforce: true })).reason, 'capped');
  // The wall clock steps back five minutes (the limit's times are all still behind it).
  clock.t = T0 + 5 * MIN;
  assert.equal((await alert({ kind: 'loopback', header: 'x-client-ip', enforce: true })).reason, 'capped');
  clock.t = T0 + DAY + 1000;
  assert.deepEqual(await alert({ kind: 'loopback', header: 'x-forwarded-proto', enforce: true }), { sent: true });
  assert.equal(sent.at(-1), tunnelAlertWords('loopback', 'x-forwarded-proto', true, ['cf-ray', 'x-client-ip']));
});

// Low 3: the low-1 test of §110 drove fake timers with their own `now`, and its check of
// TUNNEL_TIMERS stubbed only Date.now, which performance.now never reads; nothing failed if
// createTunnelAlert stopped defaulting to TUNNEL_TIMERS or arm stopped reading the timers'
// clock for the real ones. The real timers can't be driven in a test, so the source says it
// (comments left out), as host-guard.test does for server.mjs.
test('e6ab1867 low 3: createTunnelAlert defaults to TUNNEL_TIMERS, and arm keeps the due time on their clock', async () => {
  const src = await readFile(new URL('../lib/tunnel-alert.mjs', import.meta.url), 'utf8');
  const code = src.split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n');
  assert.match(code, /\nexport function createTunnelAlert\(\{ [^}]*\btimers = TUNNEL_TIMERS \}\) \{\n/);
  assert.match(code, /\n {2}const timersNow = now => \(typeof timers\.now === 'function' \? timers\.now\(\) : now\);\n/);
  const arm = code.match(/\n {2}function arm\(\) \{\n([\s\S]*?)\n {2}\}\n/);
  assert.ok(arm, 'arm is there');
  assert.match(arm[1], /\n {4}const due = timersNow\(now\) \+ ms;\n {4}if \(timer !== null && timer\.due <= due\) return;\n/);
  assert.match(arm[1], /\n {4}const mine = \{ handle: null, due \};\n/);
  assert.equal(arm[1].match(/\bdue\b/g).length, 4, 'due is only the one kept on the timers\' clock');
  // And server.mjs passes no timers of its own (host-guard.test pins its whole call too).
  const server = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.equal(/\btimers\b/.test(tunnelAlertCall(server)), false);
});

// The text of server.mjs's one createTunnelAlert({ … }) call, comments left out, from its
// name to the `})` that closes it, brackets counted (board 435efb8e, Ultron's 12-15 low 1 on
// §111: a `[^)]*` match stopped at the `)` of `(words, key)`, so `timers:` after `send` went
// unseen).
function tunnelAlertCall(src) {
  const code = src.split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n');
  const calls = [...code.matchAll(/\bcreateTunnelAlert\(\{/g)];
  assert.equal(calls.length, 1, 'one createTunnelAlert({ call in server.mjs');
  const start = calls[0].index;
  let depth = 0;
  for (let i = start + 'createTunnelAlert'.length; i < code.length; i++) {
    if ('([{'.includes(code[i])) depth++;
    else if (')]}'.includes(code[i]) && --depth === 0) return code.slice(start, i + 1);
  }
  assert.fail('the call is never closed');
}

test('435efb8e low 1: the server.mjs check sees the whole createTunnelAlert call, so a timers key anywhere in it fails', async () => {
  const server = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  const call = tunnelAlertCall(server);
  assert.match(call, /^createTunnelAlert\(\{\s*send: async \(words, key\) => sendAlertOrThrow\(\{[^]*logKey: `tunnel:\$\{key\}` \}\)\s*\}\)$/, call);
  // A timers key put after send (where the old `[^)]*` match never reached), before it, or
  // on a line of its own is in the slice; the call's own text without one is not.
  const after = server.replace(/(logKey: `tunnel:\$\{key\}` \}\))\n/, '$1,\n    timers: TUNNEL_TIMERS\n');
  const before = server.replace(/createTunnelAlert\(\{\n/, 'createTunnelAlert({\n    timers: TUNNEL_TIMERS,\n');
  for (const [name, src] of [['after send', after], ['before send', before]]) {
    assert.notEqual(src, server, name);
    assert.equal(/\btimers\b/.test(tunnelAlertCall(src)), true, name);
  }
  assert.equal(/createTunnelAlert\(\{[^)]*\btimers\b/.test(after), false, 'the old match missed a timers key after send');
  // Text after the call is not in it.
  assert.equal(/\btimers\b/.test(tunnelAlertCall(`${server}\nconst timers = 1;\n`)), false);
});
