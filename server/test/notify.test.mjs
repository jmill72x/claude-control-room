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

// Stands in for the poster's runner: records each call, reports what a poster would have
// written (a posted line for exit 0, as the poster prints), and settles with `code`.
const fakeRun = (code = 0, { stdout = code === 0 ? '[discord] posted 1 message(s) to #pepper\n' : '', stderr = '' } = {}) => {
  const calls = [];
  const run = async (file, args, { input, report }) => { calls.push({ file, args, input }); report?.(stderr, stdout); return code; };
  return { run, calls };
};

test('publishDiscord passes pepper and the title, to the pinned release copy of the poster (Ultron\'s 12-15 M9)', async () => {
  const { run, calls } = fakeRun(0);
  const result = await publishDiscord({ title: 'JarvisOS', message: 'Weekly · all models at 88%', run });
  assert.deepEqual(result, { sent: true, reason: null });
  // The message goes on stdin, never in argv.
  assert.deepEqual(calls, [{
    file: DISCORD_POSTER,
    args: ['--agent', 'pepper', '--title', 'JarvisOS'],
    input: 'Weekly · all models at 88%'
  }]);
  assert.equal(DISCORD_POSTER, join(homedir(), 'Projects', '.worktrees', 'jarvis-release', 'bin', 'discord-post'));
});

// Ultron's 12-15 M1 (board e5157761): exit 0 is read from the poster's words, failing closed.
test('M1: exit 0 is sent only with the poster\'s posted line; its switched-off line is kept-not-sent and wins; neither is not sent, said in the log', async t => {
  const error = t.mock.method(console, 'error', () => {});
  const post = (out, err) => publishDiscord({ title: 'JarvisOS', message: 'm', run: fakeRun(0, { stdout: out, stderr: err }).run });
  assert.deepEqual(await post('[discord] posted 1 message(s) to #pepper\n', ''), { sent: true, reason: null });
  assert.deepEqual(await post('[discord] posted 10 message(s) to #jarvis\n', '[discord] posted, but not kept in the feed log (OSError)\n'), { sent: true, reason: null });
  assert.equal(error.mock.callCount(), 0);
  const kept = { sent: false, skipped: true, kept: true, reason: null };
  assert.deepEqual(await post('', `${notify.SWITCHED_OFF_LINE}\n`), kept);
  assert.deepEqual(await post('', `warning: something\n${notify.SWITCHED_OFF_LINE}\n`), kept, 'a line among others');
  assert.deepEqual(await post('[discord] posted 1 message(s) to #pepper\n', `${notify.SWITCHED_OFF_LINE}\n`), kept, 'the switched-off line wins: fail closed');
  assert.equal(error.mock.callCount(), 0, 'a kept post is the switch working, not a fault');
  const unsaid = { sent: false, reason: notify.UNSAID_REASON };
  // Nothing said; a dry run's line; a posted line on stderr instead of stdout; a count of
  // none; a posted line inside other text on its line; the switched-off words inside a line.
  for (const [out, err] of [['', ''], ['[discord] dry run: 1 message(s)\n', ''], ['', '[discord] posted 1 message(s) to #pepper\n'], ['[discord] posted 0 message(s) to #pepper\n', ''],
    ['x [discord] posted 1 message(s) to #pepper\n', ''], ['', `x ${notify.SWITCHED_OFF_LINE}\n`]]) {
    assert.deepEqual(await post(out, err), unsaid, JSON.stringify([out, err]));
  }
  assert.equal(error.mock.callCount(), 6);
  assert.deepEqual(error.mock.calls[0].arguments, ['discord-post exited 0 without saying it posted; counted as not sent']);
  // A runner that reports nothing at all (the old one-argument report): not sent.
  assert.deepEqual(await publishDiscord({ title: 'JarvisOS', message: 'm', run: async () => 0 }), unsaid);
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
  const { logError, notSent, covered, ...rest } = seen[0];
  assert.deepEqual(rest, { topic: 't', title: 'JarvisOS', message: 'm', ntfyTitle: NTFY.jobs, feed: 'pepper', logKey: 'notifier:k' });
  assert.equal(typeof logError, 'function');
  assert.ok(notSent instanceof Set);
  assert.equal(covered(), false, 'nothing is covered unless something says so (test/alert-covered.test.mjs)');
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
  // Discord switched off (board e5157761): said as kept, not as a fault with no reason.
  await sendAckPepper(notice, { discord: async () => ({ sent: false, skipped: true, kept: true, reason: null }), logError: e => errors.push(e) });
  assert.equal(errors[1], 'ack: the #pepper notice was not sent (Discord is switched off; it is kept in the feed)');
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

// Ultron's 12-15 low 3 on §105: the alerts retried every 15 minutes said "not sent" at
// every try. With a logKey the line is said once for that key until a send of it works;
// without one (the verdicts, the notifier), every time, as before. Fails on 5c7ab1b.
test('12-15 low 3: the "not sent" line is said once per alert key until a send of it works', async () => {
  const lines = [];
  const notSent = new Set();
  const down = async () => ({ sent: false, reason: 'discord-post exited 3' });
  const up = async () => ({ sent: true, reason: null });
  const off = async () => ({ sent: false, reason: 'no topic configured' });
  const base = { topic: null, title: 'JarvisOS', message: 'm', ntfy: off, logError: l => lines.push(l), notSent };
  const LINE = 'push: the #pepper copy of an alert was not sent (discord-post exited 3: Discord or the network failed)';
  for (let i = 0; i < 4; i++) await notify.sendAlert({ ...base, discord: down, logKey: 'tunnel:loopback:cf-ray' });
  assert.deepEqual(lines, [LINE], 'once for the key');
  await notify.sendAlert({ ...base, discord: down, logKey: 'card-watch-hold' });
  assert.equal(lines.length, 2, 'another key has its own line');
  // A send that works (either channel) ends it: the next failure is said again.
  await notify.sendAlert({ ...base, ntfy: up, discord: down, logKey: 'tunnel:loopback:cf-ray' });
  assert.equal(lines.length, 2, 'ntfy carried it; #pepper\'s miss was said already');
  await notify.sendAlert({ ...base, discord: down, logKey: 'tunnel:loopback:cf-ray' });
  assert.equal(lines.length, 3, 'said again after the send that worked');
  await notify.sendAlert({ ...base, discord: up, logKey: 'card-watch-hold' });
  await notify.sendAlert({ ...base, discord: down, logKey: 'card-watch-hold' });
  assert.equal(lines.length, 4);
  // sendFeedAlert alone: a #pepper post that works ends it too.
  await sendFeedAlert({ title: 'x', message: 'm', discord: down, logError: l => lines.push(l), logKey: 'k', notSent });
  await sendFeedAlert({ title: 'x', message: 'm', discord: down, logError: l => lines.push(l), logKey: 'k', notSent });
  await sendFeedAlert({ title: 'x', message: 'm', discord: up, logError: l => lines.push(l), logKey: 'k', notSent });
  await sendFeedAlert({ title: 'x', message: 'm', discord: down, logError: l => lines.push(l), logKey: 'k', notSent });
  assert.equal(lines.length, 6);
  // No key: every time, as before.
  lines.length = 0;
  for (let i = 0; i < 3; i++) await notify.sendAlert({ ...base, discord: down });
  assert.equal(lines.length, 3);
  // Bounded: past NOT_SENT_MAX keys a new key is said every time, and the set never grows past it.
  const many = new Set();
  lines.length = 0;
  for (let i = 0; i < notify.NOT_SENT_MAX + 5; i++) await sendFeedAlert({ title: 'x', message: 'm', discord: down, logError: l => lines.push(l), logKey: `k${i}`, notSent: many });
  assert.equal(many.size, notify.NOT_SENT_MAX);
  await sendFeedAlert({ title: 'x', message: 'm', discord: down, logError: l => lines.push(l), logKey: `k${notify.NOT_SENT_MAX + 1}`, notSent: many });
  assert.equal(lines.length, notify.NOT_SENT_MAX + 6);
  assert.equal(notify.NOT_SENT_MAX, 64);
});

// Ultron's 12-15 low 3 on §105: with ntfy down, a #pepper post that Discord took but whose
// answer never came (the poster's exit 3) threw ENOTSENT, so the alert was posted again
// every 15 minutes. The poster's failure line says which case it was (mayHavePosted). Fails
// on 5c7ab1b.
test('12-15 low 3: a post that may have reached Discord counts as sent for the retried alerts, said in the log; one that surely did not still throws', async () => {
  const line = (n, of, note) => `[discord] post to #pepper failed on message ${n} of ${of}: ${note}\n`;
  const mayHavePosted = s => notify.mayHavePosted(s);
  // The request was out and the answer never came: Discord may have it. Only these, by
  // their exact names (Ultron's M1 on §106: the rule lists the maybe cases, not the others).
  // `timeout` is what the mini's Python 3.9 names socket.timeout.
  const reply = ['timeout', 'TimeoutError', 'ConnectionResetError', 'RemoteDisconnected', 'IncompleteRead', 'BadStatusLine', 'LineTooLong', 'SSLError'];
  assert.deepEqual([...notify.REPLY_STAGE_ERRORS], reply);
  for (const name of reply) assert.equal(mayHavePosted(line(1, 1, `network failure (${name})`)), true, name);
  // A later message failing: the first ones went.
  assert.equal(mayHavePosted(line(2, 3, 'network failure (URLError: gaierror)')), true);
  assert.equal(mayHavePosted(line(10, 10, 'HTTP 400')), true);
  // Everything else is retried: Discord refused it or failed (a 5xx usually posted
  // nothing), the request never got out, a URLError note however it is worded, and
  // http.client errors that come through bare before the request is out.
  for (const note of ['HTTP 400', 'HTTP 401', 'HTTP 404', 'HTTP 429', 'HTTP 500', 'HTTP 502', 'HTTP 503', 'HTTP 302', 'network failure (URLError: gaierror)', 'network failure (URLError: timeout)', 'network failure (URLError: ConnectionRefusedError)', 'network failure (URLError)',
    'connect failure (URLError: gaierror)', 'network failure (InvalidURL)', 'network failure (CannotSendRequest)', 'network failure (ValueError)', 'network failure (OSError)', 'network failure (HTTPException)', 'network failure (timeouts)', 'network failure (Timeout)', 'network failure (timeout) after a URLError', 'network failure (URLError: timeout) timeout', 'after a retry, network failure (timeout)']) assert.equal(mayHavePosted(line(1, 1, note)), false, note);
  // A line not in that shape says nothing: read as nothing went (the retry, never a lost alert).
  for (const s of ['', '[discord] not posted: x', 'Traceback (most recent call last):', null, undefined, 'failed on message one of 1: network failure (timeout)']) assert.equal(mayHavePosted(s), false, String(s));
  // Other text around the line (a warning before it) does not hide it.
  assert.equal(mayHavePosted(`warning: feed log not kept\n${line(1, 1, 'network failure (timeout)')}`), true);

  // publishDiscord reads the poster's stderr through the runner's report, on exit 3 only.
  const fakeRun = (code, stderr) => async (file, args, opts) => { opts.report?.(stderr); return code; };
  assert.deepEqual(await publishDiscord({ title: 'JarvisOS', message: 'm', run: fakeRun(3, line(1, 1, 'network failure (timeout)')) }), { sent: false, reason: 'discord-post exited 3', maybe: true });
  assert.deepEqual(await publishDiscord({ title: 'JarvisOS', message: 'm', run: fakeRun(3, line(1, 1, 'HTTP 503')) }), { sent: false, reason: 'discord-post exited 3' }, 'a 5xx is retried');
  assert.deepEqual(await publishDiscord({ title: 'JarvisOS', message: 'm', run: fakeRun(3, line(1, 1, 'network failure (URLError: gaierror)')) }), { sent: false, reason: 'discord-post exited 3' });
  assert.deepEqual(await publishDiscord({ title: 'JarvisOS', message: 'm', run: fakeRun(2, line(1, 1, 'network failure (timeout)')) }), { sent: false, reason: 'discord-post exited 2' }, 'exit 2 never posted');
  assert.deepEqual(await publishDiscord({ title: 'JarvisOS', message: 'm', run: async (file, args, opts) => { opts.report?.('', '[discord] posted 1 message(s) to #pepper\n'); return 0; } }), { sent: true, reason: null });
  assert.deepEqual(await publishDiscord({ title: 'JarvisOS', message: 'm', run: async () => 3 }), { sent: false, reason: 'discord-post exited 3' }, 'a runner that reports nothing');

  // sendAlertOrThrow: a maybe counts as sent, once said; a sure failure throws as before.
  const lines = [];
  const base = { topic: null, title: 'JarvisOS', message: 'm', ntfy: async () => ({ sent: false, reason: 'no topic configured' }), logError: l => lines.push(l), notSent: new Set(), logKey: 'tunnel:loopback:cf-ray' };
  const maybe = await notify.sendAlertOrThrow({ ...base, discord: async () => ({ sent: false, reason: 'discord-post exited 3', maybe: true }) });
  assert.equal(maybe.maybe, true);
  assert.equal(maybe.sent, false);
  assert.ok(lines.includes('push: an alert\'s #pepper copy may have posted (the poster failed after the request was out); it counts as sent, so it is not posted again'), lines.join('\n'));
  await assert.rejects(notify.sendAlertOrThrow({ ...base, discord: async () => ({ sent: false, reason: 'discord-post exited 3' }) }), { code: 'ENOTSENT' });
  await assert.rejects(notify.sendAlertOrThrow({ ...base, discord: async () => ({ sent: false, reason: 'discord-post exited 3', maybe: 'yes' }) }), { code: 'ENOTSENT' }, 'only true');
  // Through a day-limited alert: told once, not again every 15 minutes.
  const T0 = Date.parse('2026-12-15T09:00:00Z');
  const clock = { t: T0 };
  let posts = 0;
  const { createTunnelAlert } = await import('../lib/tunnel-alert.mjs');
  const alert = createTunnelAlert({ clock: () => clock.t, log: () => {}, send: async words => notify.sendAlertOrThrow({ ...base, message: words, discord: async () => { posts++; return { sent: false, reason: 'discord-post exited 3', maybe: true }; } }) });
  for (let m = 0; m < 120; m += 5) { clock.t = T0 + m * 60e3; await alert({ kind: 'loopback', header: 'cf-ray', enforce: true }); }
  assert.equal(posts, 1);
});

test('12-15 low 3: the default runner hands the poster\'s stderr to `report`, and still settles with the exit code', async () => {
  let said = null;
  const code = await runPoster('/bin/sh', ['-c', 'echo "[discord] post to #pepper failed on message 1 of 1: network failure (timeout)" >&2; exit 3'], { input: 'x', report: s => { said = s; } });
  assert.equal(code, 3);
  assert.equal(said, '[discord] post to #pepper failed on message 1 of 1: network failure (timeout)\n');
  // A report that throws never fails the run.
  assert.equal(await runPoster('/usr/bin/true', [], { input: 'x', report: () => { throw new Error('x'); } }), 0);
  // And publishDiscord through the real runner reads it.
  const viaSh = (file, args, options) => runPoster('/bin/sh', ['-c', 'echo "[discord] post to #pepper failed on message 1 of 1: network failure (RemoteDisconnected)" >&2; exit 3'], options);
  assert.deepEqual(await publishDiscord({ title: 'JarvisOS', message: 'm', run: viaSh }), { sent: false, reason: 'discord-post exited 3', maybe: true });
});

// Board e5157761 (Ultron's 12-15 M1): the real runner hands stdout to `report` too, so the
// posted line and the switched-off line are read through it as a real poster prints them.
test('M1: through the real runner, a posted line on stdout is sent and the switched-off line on stderr is kept-not-sent', async () => {
  let seen = null;
  assert.equal(await runPoster('/bin/sh', ['-c', 'echo out; echo err >&2'], { input: 'x', report: (err, out) => { seen = [err, out]; } }), 0);
  assert.deepEqual(seen, ['err\n', 'out\n']);
  const via = script => (file, args, options) => runPoster('/bin/sh', ['-c', script], options);
  assert.deepEqual(await publishDiscord({ title: 'JarvisOS', message: 'm', run: via('cat >/dev/null; echo "[discord] posted 2 message(s) to #pepper"') }), { sent: true, reason: null });
  assert.deepEqual(await publishDiscord({ title: 'JarvisOS', message: 'm', run: via('cat >/dev/null; echo "[discord] kept in the feed; Discord is switched off" >&2') }), { sent: false, skipped: true, kept: true, reason: null });
});

// Ultron's M1 on §106: mayHavePosted reads the poster's own words, so they are pinned
// here when the lead's repo is on this machine (read only; skipped elsewhere, as on a
// clone of this public repo). Fails if jarvis/discord_post.py rewords any of them.
// Read from the pinned release copy (board e5157761, Ultron's 12-15 M9): the one the
// server runs (DISCORD_POSTER), not the development checkout.
const RELEASE = join(homedir(), 'Projects', '.worktrees', 'jarvis-release');
const POSTER_SOURCE = join(RELEASE, 'jarvis', 'discord_post.py');
const posterSource = await readFile(POSTER_SOURCE, 'utf8').catch(() => null);
const noRelease = posterSource === null ? 'no pinned jarvis release here' : false;
test('M1 (§106): the poster\'s failure line, its URLError note, its HTTP note and its bare-error note are still worded as mayHavePosted reads them', { skip: noRelease }, () => {
  for (const words of ['failed on message %d of %d: %s', '"network failure (URLError', '"HTTP %d"', '"network failure (%s)" % type(err).__name__']) {
    assert.ok(posterSource.includes(words), words);
  }
});

test('M9: the source pinned here is the one the server runs: DISCORD_POSTER is the release\'s bin/discord-post, beside that discord_post.py', { skip: noRelease }, async () => {
  assert.equal(DISCORD_POSTER, join(RELEASE, 'bin', 'discord-post'));
  const bin = await readFile(DISCORD_POSTER, 'utf8');
  // The wrapper loads the package beside it, from its own top: the source read above.
  assert.ok(bin.includes('os.path.join(TOP, "jarvis", "__init__.py")'), 'loads the jarvis package from its own checkout');
  assert.ok(bin.includes('from jarvis import discord_post'));
});

test('M1 (12-15): the posted line is printed to stdout in the shape POSTED_LINE reads', { skip: noRelease }, () => {
  assert.ok(posterSource.includes('print("[discord] posted %d message(s) to #%s" % (sent, args.agent), file=stdout)'));
  assert.match('[discord] posted 3 message(s) to #john-madden', notify.POSTED_LINE);
});

// The switched-off line lands with the lead's half of Phase 1; until the pin moves past it
// the pinned source has no switch, and this says so as a skip.
const posterHasSwitch = posterSource !== null && posterSource.includes('discord-feeds-off');
test('M1 (12-15): the poster\'s switched-off line is worded as SWITCHED_OFF_LINE reads it', { skip: noRelease || (posterHasSwitch ? false : 'the pinned poster has no Discord switch yet') }, () => {
  assert.ok(posterSource.includes(JSON.stringify(notify.SWITCHED_OFF_LINE)), notify.SWITCHED_OFF_LINE);
  assert.ok(posterSource.includes('jarvis-os'), 'the switch in the JarvisOS state folder (Ultron\'s H1)');
});
