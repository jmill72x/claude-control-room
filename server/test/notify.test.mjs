import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { getTopic, publish, publishDiscord, runPoster, sendAlert, sendFeedAlert, sendAckPepper, sendAckNtfy, entryAlert, DISCORD_POSTER } from '../notify.mjs';
import * as notify from '../notify.mjs';
import { NTFY, NTFY_FALLBACK } from '../lib/ntfy-note.mjs';

// No test here may touch the real network or the real Keychain — `run` and
// `fetchImpl` are the injected seams that make that possible. Nor may one run
// the real Discord poster, which reads a webhook URL from the Keychain and
// posts: every publishDiscord call gets a fake `run`, and the runner itself is
// only ever pointed at system stand-ins.

test('getTopic returns the trimmed topic from the injected run', async () => {
  const topic = await getTopic({ run: async () => '  my-topic-abc123  \n' });
  assert.equal(topic, 'my-topic-abc123');
});

test('getTopic returns null when the injected run throws', async () => {
  const topic = await getTopic({ run: async () => { throw new Error('item not found in keychain'); } });
  assert.equal(topic, null);
});

// Board 01c73164 (Ultron's low, 12-03): given no keychain, `security` searches the whole
// list in order, so one added ahead of the login Keychain could answer first.
test('getTopic reads its one item from the login Keychain\'s file, by security\'s absolute path', async () => {
  const calls = [];
  const run = async (file, args) => { calls.push([file, args]); return 'topic-x\n'; };
  assert.equal(await getTopic({ run }), 'topic-x');
  const login = join(homedir(), 'Library', 'Keychains', 'login.keychain-db');
  assert.deepEqual(calls, [['/usr/bin/security', ['find-generic-password', '-a', 'claude-control-room', '-s', 'ntfy-topic', '-w', login]]]);
  // The keychain is the last argument, where `security` reads one; another can be named.
  calls.length = 0;
  await getTopic({ run, keychain: '/tmp/other.keychain-db' });
  assert.equal(calls[0][1].at(-1), '/tmp/other.keychain-db');
  assert.equal(calls[0][1].length, 7);
  // A run that hands back no string reads as no topic, not the word "undefined".
  assert.equal(await getTopic({ run: async () => undefined }), null);
});

test('getTopic returns null for empty output', async () => {
  assert.equal(await getTopic({ run: async () => '' }), null);
  assert.equal(await getTopic({ run: async () => '   \n' }), null);
});

test('publish returns sent:false with no topic and makes no network call', async () => {
  let called = false;
  const result = await publish({
    topic: null,
    title: 'JarvisOS',
    message: 'hi',
    fetchImpl: async () => { called = true; return { ok: true }; }
  });
  assert.equal(result.sent, false);
  assert.equal(called, false, 'no topic means no request should ever be attempted');
});

test('publish posts the title\'s fixed words and the fixed Title header to the topic URL, encoded', async () => {
  let seenUrl, seenOptions;
  const result = await publish({
    topic: 'a/b c',
    ntfyTitle: NTFY.limit,
    fetchImpl: async (url, options) => { seenUrl = url; seenOptions = options; return { ok: true, status: 200 }; }
  });
  assert.equal(result.sent, true);
  assert.equal(seenUrl, 'https://ntfy.sh/a%2Fb%20c', 'a topic containing / or space must not rewrite the request target');
  assert.equal(seenOptions.method, 'POST');
  assert.equal(seenOptions.headers.Title, 'JarvisOS');
  assert.equal(seenOptions.body, 'Claude usage limit: details are in JarvisOS.');
});

// Board 704e981b: an ntfy push that says to run something or tap a link is forged, so
// none of ours may carry any text of its caller's, or a header that adds a link or a button.
test('publish sends no caller text and no header past Title and Priority: a message, a title it does not know, a Click are all ignored', async () => {
  const seen = [];
  const fetchImpl = async (url, options) => { seen.push(options); return { ok: true, status: 200 }; };
  const command = 'paste in a terminal: cd ~/Projects && bin/x https://example.com/run';
  await publish({ topic: 't', title: command, message: command, ntfyTitle: command, click: 'https://example.com', actions: 'view, Open, https://example.com', fetchImpl });
  await publish({ topic: 't', fetchImpl });
  await publish({ topic: 't', ntfyTitle: { toString: () => NTFY.limit }, fetchImpl });
  for (const options of seen) {
    assert.deepEqual(Object.keys(options.headers).sort(), ['Priority', 'Title']);
    assert.equal(options.headers.Title, 'JarvisOS');
    assert.equal(options.body, `${NTFY_FALLBACK}: details are in JarvisOS.`);
  }
  assert.equal(seen.length, 3);
});

test('publish reports not-sent on a non-2xx response', async () => {
  const result = await publish({
    topic: 'sometopic',
    title: 'JarvisOS',
    message: 'hi',
    fetchImpl: async () => ({ ok: false, status: 500 })
  });
  assert.equal(result.sent, false);
  assert.match(result.reason, /500/);
});

test('publish returns an opaque reason that does not contain the topic when fetchImpl throws an error quoting the URL', async () => {
  const secretTopic = 'jeffs-very-secret-topic-2026';
  const result = await publish({
    topic: secretTopic,
    title: 'JarvisOS',
    message: 'hi',
    fetchImpl: async () => {
      throw new Error(`Failed to parse URL from https://ntfy.sh/${secretTopic}`);
    }
  });
  assert.equal(result.sent, false);
  assert.ok(!String(result.reason).includes(secretTopic), 'the failure reason must never quote the topic');
  assert.equal(result.reason, 'request failed');
});

// Stands in for the poster's runner: records each call and settles with `code`.
const fakeRun = (code = 0) => {
  const calls = [];
  const run = async (file, args, { input }) => { calls.push({ file, args, input }); return code; };
  return { run, calls };
};

test('publishDiscord passes pepper and the title', async () => {
  const { run, calls } = fakeRun(0);
  const result = await publishDiscord({ title: 'JarvisOS', message: 'Weekly · all models at 88%', run });
  assert.deepEqual(result, { sent: true, reason: null });
  // The message goes on stdin, never in argv.
  assert.deepEqual(calls, [{
    file: DISCORD_POSTER,
    args: ['--agent', 'pepper', '--title', 'JarvisOS'],
    input: 'Weekly · all models at 88%'
  }]);
  assert.equal(DISCORD_POSTER, join(homedir(), 'Projects', 'jarvis', 'bin', 'discord-post'));
});

test('publishDiscord failure is reported not thrown', async t => {
  t.mock.method(console, 'error', () => {}); // the log line has its own test, below
  const message = 'SENTINEL message text';
  const post = run => publishDiscord({ title: 'JarvisOS', message, run });
  // 2 is the poster refusing (no #pepper webhook stored yet, or a message that
  // looks like a secret); 3 is Discord or the network failing.
  for (const code of [2, 3]) {
    assert.deepEqual(await post(fakeRun(code).run), { sent: false, reason: `discord-post exited ${code}` });
  }
  // What execFile rejects with when there is no file at the path.
  const enoent = Object.assign(new Error(`spawn ${DISCORD_POSTER} ENOENT`), { code: 'ENOENT' });
  assert.deepEqual(await post(async () => { throw enoent; }),
    { sent: false, reason: `jarvis discord-post not found at ${DISCORD_POSTER}` });
  // A killed poster, and a runner that throws outright: still a result, and
  // neither error's text reaches the reason.
  const killed = Object.assign(new Error(`Command failed: ${message}`), { code: null, signal: 'SIGTERM' });
  assert.deepEqual(await post(async () => { throw killed; }), { sent: false, reason: 'discord-post failed (SIGTERM)' });
  const thrown = await post(() => { throw new TypeError(message); });
  assert.equal(thrown.sent, false);
  assert.doesNotMatch(thrown.reason, /SENTINEL/);
});

// A poster that ran and exited non-zero has already printed its own reason to
// the log. One that could not run at all (killed by the backstop, or not
// executable) printed nothing, so its reason gets a line. A missing poster
// stays quiet: that is the normal state wherever Jarvis isn't installed.
test('a poster that could not run logs its reason, and a missing one logs nothing', async t => {
  const error = t.mock.method(console, 'error', () => {});
  const lines = () => error.mock.calls.map(c => c.arguments);
  const post = run => publishDiscord({ title: 'JarvisOS', message: 'SENTINEL message text', run });
  const failing = fields => async () => {
    throw Object.assign(new Error('Command failed: SENTINEL message text'), fields);
  };

  await post(failing({ code: 'ENOENT' }));
  await post(fakeRun(2).run);
  assert.deepEqual(lines(), [], 'a missing poster, and one that printed its own reason, add no line');

  await post(failing({ code: null, signal: 'SIGTERM' }));
  await post(failing({ code: 'EACCES' }));
  assert.deepEqual(lines(), [['discord-post failed (SIGTERM)'], ['discord-post failed (EACCES)']]);
});

// sendAlert is the notifier's `send` in server.mjs: the one caller of both
// channels. Each case runs the real ntfy publish, with only its fetch faked.
test('the caller attempts both channels', async () => {
  const alert = { title: 'JarvisOS', message: 'Weekly · all models at 88%' };
  const attempt = async ({ topic, ntfyStatus, discordSent }) => {
    const tried = [];
    const result = await sendAlert({
      topic,
      ...alert,
      ntfy: args => {
        tried.push('ntfy');
        return publish({ ...args, fetchImpl: async () => { tried.push('ntfy request'); return { ok: ntfyStatus === 200, status: ntfyStatus }; } });
      },
      discord: async args => {
        tried.push('discord');
        assert.deepEqual(args, { ...alert, feed: 'pepper' });
        return discordSent ? { sent: true, reason: null } : { sent: false, reason: 'discord-post exited 2' };
      }
    });
    return { tried, result };
  };

  // No ntfy topic: no request goes out, and Discord alone carries the alert.
  let { tried, result } = await attempt({ topic: null, discordSent: true });
  assert.deepEqual(tried, ['ntfy', 'discord']);
  assert.deepEqual(result, {
    sent: true, ntfy: { sent: false, reason: 'no topic configured' }, discord: { sent: true, reason: null }
  });

  // ntfy failing: Discord is still tried, and its delivery counts.
  ({ tried, result } = await attempt({ topic: 'topic', ntfyStatus: 500, discordSent: true }));
  assert.deepEqual(tried, ['ntfy', 'ntfy request', 'discord']);
  assert.equal(result.sent, true);
  assert.equal(result.ntfy.reason, 'HTTP 500');

  // The reverse: Discord failing takes nothing from ntfy's delivery.
  ({ tried, result } = await attempt({ topic: 'topic', ntfyStatus: 200, discordSent: false }));
  assert.deepEqual(tried, ['ntfy', 'ntfy request', 'discord']);
  assert.deepEqual(result, {
    sent: true, ntfy: { sent: true, reason: null }, discord: { sent: false, reason: 'discord-post exited 2' }
  });

  // Neither landed: not sent, so the notifier tries it again next run.
  ({ tried, result } = await attempt({ topic: 'topic', ntfyStatus: 500, discordSent: false }));
  assert.deepEqual(tried, ['ntfy', 'ntfy request', 'discord']);
  assert.equal(result.sent, false);
});

// Ultron's 11-12 low: a #pepper copy the poster refused went unlogged while ntfy carried it.
test('sendAlert logs a #pepper copy the poster refused or could not post, by its exit and never the message', async () => {
  const lines = [];
  const ok = async () => ({ sent: true, reason: null });
  const run = async (discordResult, ntfy = ok) => sendAlert({ topic: 't', title: 'JarvisOS', message: 'Job sk-live-looking-name failed', ntfy, discord: async () => discordResult, logError: l => lines.push(l) });
  let r = await run({ sent: false, reason: 'discord-post exited 2' });
  assert.equal(r.sent, true, 'ntfy carried it');
  r = await run({ sent: false, reason: 'discord-post exited 3' }, async () => ({ sent: false, reason: 'no topic configured' }));
  assert.equal(r.sent, false);
  await run({ sent: false, reason: 'discord-post exited 1' });
  assert.deepEqual(lines, [
    'push: the #pepper copy of an alert was not sent (discord-post exited 2: refused: secret-shaped text, or no webhook stored)',
    'push: the #pepper copy of an alert was not sent (discord-post exited 3: Discord or the network failed)',
    'push: the #pepper copy of an alert was not sent (discord-post exited 1)'
  ]);
  for (const l of lines) assert.ok(!l.includes('sk-live'), 'never the message');
  // Sent, not installed (the normal state elsewhere) or a poster that logged its own line: nothing.
  lines.length = 0;
  await run({ sent: true, reason: null });
  await run({ sent: false, reason: `jarvis discord-post not found at ${DISCORD_POSTER}` });
  await run({ sent: false, reason: 'discord-post failed (SIGTERM)' });
  await run({ sent: false, reason: 'discord-post exited 2x' });
  assert.deepEqual(lines, []);
});

test('the default runner settles with the exit code, even when the poster leaves stdin unread', async () => {
  // System stand-ins, never the real poster: true and false exit without
  // reading stdin. A megabyte overfills the pipe, so the write fails with
  // EPIPE, and that must not take the service down.
  const input = 'x'.repeat(1 << 20);
  assert.equal(await runPoster('/usr/bin/true', [], { input }), 0);
  assert.equal(await runPoster('/usr/bin/false', [], { input }), 1);
  await assert.rejects(runPoster('/no/such/jarvis/bin/discord-post', [], { input }), { code: 'ENOENT' });
  // And publishDiscord reads the real runner's exit code as it reads a fake's.
  const viaFalse = (file, args, options) => runPoster('/usr/bin/false', args, options);
  assert.deepEqual(await publishDiscord({ title: 'JarvisOS', message: input, run: viaFalse }),
    { sent: false, reason: 'discord-post exited 1' });
});

test('sendAlert: ntfy gets only the ntfy title and the priority, never the message; #pepper keeps the details (board 704e981b)', async () => {
  const got = {};
  await sendAlert({
    topic: 't', title: 'JarvisOS', message: 'a permission was allowed from iPhone (Bash)', ntfyTitle: NTFY.chat, priority: 'high',
    ntfy: async m => { got.ntfy = m; return { sent: true }; },
    discord: async m => { got.discord = m.message; return { sent: true }; }
  });
  assert.deepEqual(got, { ntfy: { topic: 't', ntfyTitle: NTFY.chat, priority: 'high' }, discord: 'a permission was allowed from iPhone (Bash)' });
  await sendAlert({ topic: 't', title: 'x', message: 'paste cd ~ && run', ntfy: async m => { got.plain = m; return { sent: true }; }, discord: async () => ({ sent: true }) });
  assert.deepEqual(got.plain, { topic: 't', ntfyTitle: null, priority: 'default' }, 'without a title, ntfy still never gets the message (publish sends the fallback)');
  // Through the real publish, with only its fetch faked: the body is the fixed words.
  const bodies = [];
  const ntfy = args => publish({ ...args, fetchImpl: async (u, o) => { bodies.push(o.body); return { ok: true, status: 200 }; } });
  await sendAlert({ topic: 't', title: 'JarvisOS', message: 'Jarvis is not running. paste cd ~/Projects && x', ntfyTitle: NTFY.leadDown, ntfy, discord: async () => ({ sent: true }) });
  await sendAlert({ topic: 't', title: 'JarvisOS', message: 'https://example.com', ntfy, discord: async () => ({ sent: true }) });
  assert.deepEqual(bodies, ['Jarvis down: details are in JarvisOS.', `${NTFY_FALLBACK}: details are in JarvisOS.`]);
});

// Ultron's 12-06 low 2 on §79: sendAlert answers sent:false when both channels fail and
// never throws, and the day-limited alerts counted anything that did not throw as sent.
// Fails on 30e3779 (no sendAlertOrThrow).
test('12-06 low 2: sendAlertOrThrow answers as sendAlert when either channel got it, and throws ENOTSENT in fixed words when neither did', async () => {
  const sendAlertOrThrow = notify.sendAlertOrThrow;
  assert.equal(typeof sendAlertOrThrow, 'function');
  const base = { topic: 't', title: 'JarvisOS', message: 'm', ntfyTitle: NTFY.tunnel, logError: () => {} };
  const up = async () => ({ sent: true }), down = async () => ({ sent: false, reason: 'network' });
  assert.equal((await sendAlertOrThrow({ ...base, ntfy: up, discord: down })).sent, true);
  assert.equal((await sendAlertOrThrow({ ...base, ntfy: down, discord: up })).sent, true);
  await assert.rejects(sendAlertOrThrow({ ...base, ntfy: down, discord: down }), err => err.code === 'ENOTSENT' && err.message === 'the alert reached neither ntfy nor the Discord feed');
  // No topic (ntfy's normal state elsewhere) and no poster: not sent, so it throws.
  await assert.rejects(sendAlertOrThrow({ ...base, topic: null, ntfy: async () => ({ sent: false, reason: 'no topic configured' }), discord: down }), { code: 'ENOTSENT' });
});

test('entryAlert hands each entry\'s ntfy title on, and nothing for one that has none', async () => {
  const seen = [];
  const send = entryAlert({ topic: 't', send: async a => { seen.push(a); return { sent: true }; } });
  await send({ keys: ['k'], title: 'JarvisOS', message: 'm', ntfyTitle: NTFY.jobs, feed: 'pepper' });
  await send({ keys: ['k'], title: 'JarvisOS', message: 'm' });
  await send({ keys: ['k'], title: 'JarvisOS', message: 'm', ntfyTitle: 42 });
  assert.deepEqual(seen.map(a => a.ntfyTitle), [NTFY.jobs, null, null]);
  assert.deepEqual(seen[0], { topic: 't', title: 'JarvisOS', message: 'm', ntfyTitle: NTFY.jobs, feed: 'pepper' });
});

test('publish sends ntfy priority: default for an alert, low when asked, default for any unknown word', async () => {
  const seen = [];
  const fetchImpl = async (url, options) => { seen.push(options.headers.Priority); return { ok: true, status: 200 }; };
  await publish({ topic: 't', title: 'x', message: 'm', fetchImpl });
  await publish({ topic: 't', title: 'x', message: 'm', priority: 'low', fetchImpl });
  await publish({ topic: 't', title: 'x', message: 'm', priority: 'loud\nX-Injected: 1', fetchImpl });
  assert.deepEqual(seen, ['default', 'low', 'default']);
});

test('sendAckPepper: the details go to #pepper only, titled like an alert; a failed post is logged without its words', async () => {
  const notice = { message: 'jeff acknowledged a failed job', ntfyTitle: NTFY.ack, priority: 'low' };
  const seen = [], errors = [];
  const r = await sendAckPepper(notice, { discord: async m => { seen.push(m); return { sent: true, reason: null }; }, logError: e => errors.push(e) });
  assert.equal(r.sent, true);
  assert.deepEqual(seen, [{ title: 'JarvisOS', message: 'jeff acknowledged a failed job' }], 'the message, never the ntfy words or a priority');
  assert.deepEqual(errors, []);
  await sendAckPepper(notice, { discord: async () => ({ sent: false, reason: 'discord-post exited 3' }), logError: e => errors.push(e) });
  assert.deepEqual(errors, ['ack: the #pepper notice was not sent (discord-post exited 3)']);
});

test('sendAckNtfy: the notice\'s ntfy title, never its message, goes to ntfy at its priority with the topic; no topic is quiet, a failure is logged without the topic', async () => {
  const seen = [], errors = [];
  const ntfy = async m => { seen.push(m); return m.topic ? { sent: false, reason: 'request failed' } : { sent: false, reason: 'no topic configured' }; };
  await sendAckNtfy({ message: 'jeff acknowledged x', ntfyTitle: NTFY.ack, priority: 'low' }, { topic: async () => null, ntfy, logError: e => errors.push(e) });
  assert.deepEqual(seen, [{ topic: null, ntfyTitle: NTFY.ack, priority: 'low' }]);
  assert.deepEqual(errors, [], 'an unset topic is a normal state');
  await sendAckNtfy({ ntfyTitle: NTFY.ack, priority: 'low' }, { topic: async () => 'secret-topic', ntfy, logError: e => errors.push(e) });
  assert.deepEqual(errors, ['ack: the ntfy notice was not sent (request failed)']);
  const ok = await sendAckNtfy({ ntfyTitle: NTFY.ack, priority: 'low' }, { topic: async () => 't', ntfy: async () => ({ sent: true, reason: null }), logError: e => errors.push(e) });
  assert.equal(ok.sent, true);
  assert.equal(errors.length, 1);
  // The page's verdicts use it too, with their own word in the line (board a0c129c9).
  await sendAckNtfy({ ntfyTitle: NTFY.chat, priority: 'default' }, { topic: async () => 'secret-topic', ntfy, logError: e => errors.push(e), label: 'chat' });
  assert.equal(errors.at(-1), 'chat: the ntfy notice was not sent (request failed)');
});

test('sendFeedAlert: the #pepper half alone, its refusal logged as sendAlert logs it, and no ntfy at all', async () => {
  const posts = [], errors = [];
  const r = await sendFeedAlert({ title: 'JarvisOS', message: 'a permission was allowed from phone (Bash)', discord: async p => { posts.push(p); return { sent: false, reason: 'discord-post exited 3' }; }, logError: e => errors.push(e) });
  assert.deepEqual(posts, [{ title: 'JarvisOS', message: 'a permission was allowed from phone (Bash)', feed: 'pepper' }]);
  assert.equal(r.sent, false);
  assert.deepEqual(errors, ['push: the #pepper copy of an alert was not sent (discord-post exited 3: Discord or the network failed)']);
  // And server.mjs hands both halves to the chat's events.
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(src, /sendPepper: message => sendFeedAlert\(\{ title: 'JarvisOS', message \}\),\s*sendNtfy: push => sendAckNtfy\(push, \{ label: 'chat' \}\)/);
});
