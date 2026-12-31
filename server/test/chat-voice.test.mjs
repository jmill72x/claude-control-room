// Voice notes (board 0b4ca0a2, NEXT §135): the config rule, the audio sniff, the
// helper's argument list and answer, the job list (one at a time, the limit, the
// reasons, logs without words), the page's routes (upload, transcript, send with
// `voice`, byte ranges), the lead's note, and the wiring and the helper's fixed parts.
// The helper itself is a fake here: the real one needs Apple's speech model and
// sandbox-exec, neither of which an agent's test run has (§135 says how it is checked).
// Every name and word is invented; nothing touches :8322 or data/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, access, mkdtemp, writeFile, rm, realpath, mkdir, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  readVoiceConfig, createVoice, helperArgs, sandboxArgs, profileProbes, PROBE_JOB, parseHelperOutput, failReason, cleanText, clockOf,
  modelWords, parseCheck, checkLine,
  DEFAULT_WORDS, REASON_WORDS, TRANSCRIBE_TIMEOUT_MS, SANDBOX_EXEC, LOCALE, WAITING_MAX
} from '../lib/chat-voice.mjs';
import { sniffType, sniffAudio, createChatStore, MAX_PAGE_TEXT } from '../lib/chat-store.mjs';
import { lateNote, STALE_SEND_MS } from '../lib/chat-late.mjs';
import { leadText, voiceNote } from '../lib/lead-text.mjs';
import { makeChatEnv } from './helpers/chat-env.mjs';

const REPO = new URL('../../', import.meta.url);
const M4A = Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypM4A ', 'latin1'), Buffer.alloc(200, 3)]);
const ISO5 = Buffer.concat([Buffer.from([0, 0, 0, 0x1c]), Buffer.from('ftypiso5', 'latin1'), Buffer.alloc(200, 4)]);
const HEIC = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypheic', 'latin1'), Buffer.alloc(64, 1)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);
const exists = p => access(p).then(() => true, () => false);
const MIN = 60e3;

// A fake helper: answers by a script of results, records each call, and can be held.
function fakeRun(results = []) {
  const calls = [];
  let running = 0, most = 0;
  const run = async (file, args, options) => {
    running++; most = Math.max(most, running);
    const work = args[args.indexOf('-D') + 1].slice('WORK='.length);
    const copy = await readFile(join(work, 'note.m4a')).catch(() => null);
    calls.push({ file, args, options, work, copy });
    await new Promise(r => setTimeout(r, 5));
    running--;
    const next = results.length ? results.shift() : { out: JSON.stringify({ text: 'hello Jarvis', seconds: 4.24 }) };
    if (next.err) throw next.err;
    return next.out;
  };
  return { run, calls, most: () => most };
}
const voiceWith = (opts = {}) => {
  const lines = [];
  const fake = fakeRun(opts.results);
  const voice = createVoice({ helper: '/opt/fake/jos-transcribe', profile: '/opt/fake/jos-transcribe.sb', there: () => true, run: fake.run, log: l => lines.push(l), ...opts.voice });
  return { voice, fake, lines };
};

// ---- config ----

test('voice notes are off with no chat.voice; true or an object turns them on; bad words keep them off', () => {
  assert.deepEqual(readVoiceConfig({}), { on: false, words: null, problems: [] });
  assert.deepEqual(readVoiceConfig({ chat: { voice: false } }), { on: false, words: null, problems: [] });
  assert.deepEqual(readVoiceConfig({ chat: { voice: null } }), { on: false, words: null, problems: [] });
  assert.deepEqual(readVoiceConfig({ chat: { voice: true } }), { on: true, words: [...DEFAULT_WORDS], problems: [] });
  assert.deepEqual(readVoiceConfig({ chat: { voice: {} } }), { on: true, words: [...DEFAULT_WORDS], problems: [] });
  assert.deepEqual(readVoiceConfig({ chat: { voice: { words: [' Pepper ', 'C&P', 'Pepper'] } } }), { on: true, words: ['Pepper', 'C&P'], problems: [] });
  for (const bad of ['yes', 1, [], { words: 'Jarvis' }, { words: ['--locale'] }, { words: ['x'.repeat(41)] }, { words: ['a\nb'] }, { words: Array(51).fill('w') }]) {
    const r = readVoiceConfig({ chat: { voice: bad } });
    assert.equal(r.on, false, JSON.stringify(bad));
    assert.equal(r.problems.length, 1, JSON.stringify(bad));
  }
});

// ---- the audio sniff ----

test('an MP4 audio file sniffs as audio/mp4 only through sniffAudio; sniffType (Shortcuts, the lead) is unchanged', () => {
  assert.equal(sniffAudio(M4A), 'audio/mp4');
  assert.equal(sniffAudio(ISO5), 'audio/mp4');
  assert.equal(sniffType(M4A), null, 'no other path learns audio');
  assert.equal(sniffAudio(HEIC), null, 'a HEIC photo stays a photo');
  assert.equal(sniffType(HEIC), 'image/heic');
  assert.equal(sniffAudio(PNG), null);
  assert.equal(sniffAudio(Buffer.from('ftypM4A ')), null, 'too short');
  assert.equal(sniffAudio(Buffer.concat([Buffer.alloc(4), Buffer.from('ftypqt  '), Buffer.alloc(8)])), null, 'another brand');
});

test('the store keeps audio only when its caller says audio', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'voice-store-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = createChatStore({ dir });
  await store.load();
  await assert.rejects(store.putAttachment({ name: 'n.m4a', type: 'audio/mp4', data: M4A }), { status: 415 });
  const a = await store.putAttachment({ name: 'n.m4a', type: 'audio/mp4', data: M4A, audio: true });
  assert.equal(a.type, 'audio/mp4');
  const p = await store.putAttachment({ name: 'p.png', type: 'image/png', data: PNG, audio: true });
  assert.equal(p.type, 'image/png', 'a picture stays a picture');
});

// ---- the helper's arguments and answer ----

test('the helper runs under sandbox-exec with its profile, the two folders, en-US and the words, nothing else', () => {
  assert.equal(SANDBOX_EXEC, '/usr/bin/sandbox-exec');
  assert.equal(LOCALE, 'en-US');
  assert.deepEqual(helperArgs({ profile: '/p.sb', helper: '/h', work: '/w', words: ['Jarvis', 'C&P'] }), [
    '-f', '/p.sb', '-D', 'WORK=/w', '-D', 'HELPER=/h', '/h', '--file', '/w/note.m4a', '--locale', 'en-US', '--word', 'Jarvis', '--word', 'C&P'
  ]);
});

test('the helper\'s answer is one object with a text and a length, cleaned and bounded', () => {
  assert.deepEqual(parseHelperOutput('{"text":" hello\\u0007 there\\n\\nJarvis ","seconds":42.06}'), { text: 'hello there Jarvis', seconds: 42.1 });
  assert.deepEqual(parseHelperOutput('{"text":"","seconds":3}'), { text: '', seconds: 3 });
  for (const bad of ['', 'nope', '[]', '{"text":1,"seconds":1}', '{"text":"a"}', '{"text":"a","seconds":-1}', '{"text":"a","seconds":331}', `{"text":"${'a'.repeat(MAX_PAGE_TEXT + 1)}","seconds":3}`, '{"text":"a","seconds":"3"}']) {
    assert.equal(parseHelperOutput(bad), null, bad.slice(0, 40));
  }
  assert.equal(cleanText(['a', 'b', 'c'].join(String.fromCodePoint(0x202e))), 'a b c', 'no bidi marks');
  assert.equal(cleanText(['a', 'b', 'c'].join(String.fromCodePoint(0x2028))), 'a b c', 'no line separators');
  assert.equal(failReason({ killed: true, code: null }), 'timeout');
  assert.equal(failReason({ code: 3 }), 'no model');
  assert.equal(failReason({ code: 4 }), 'unreadable');
  assert.equal(failReason({ code: 5 }), 'too long');
  assert.equal(failReason({ code: 6 }), 'failed');
  assert.equal(failReason({ code: 'ENOENT' }), 'failed');
  assert.equal(clockOf(42.4), '0:42');
  assert.equal(clockOf(299.6), '5:00');
});

// ---- the job list ----

test('a job runs the helper on a copy in its own folder, with an empty environment and a 60 s limit, and logs no words', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'voice-job-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const src = join(dir, 'upload');
  await writeFile(src, M4A);
  const { voice, fake, lines } = voiceWith({ voice: { dir, words: ['Jarvis'] } });
  const job = voice.enqueue({ id: 'a'.repeat(32), path: src, deviceId: 'd1', device: 'phone' });
  assert.equal(job.state, 'transcribing');
  assert.deepEqual(voice.status('a'.repeat(32), 'd1'), { state: 'transcribing', text: null, seconds: null, reason: null, problem: null });
  await voice.idle();
  assert.deepEqual(voice.status('a'.repeat(32), 'd1'), { state: 'done', text: 'hello Jarvis', seconds: 4.2, reason: null, problem: null });
  assert.equal(voice.status('a'.repeat(32), 'd2'), null, 'another device sees nothing');
  const [call] = fake.calls;
  assert.equal(call.file, SANDBOX_EXEC);
  assert.deepEqual(call.args, helperArgs({ profile: '/opt/fake/jos-transcribe.sb', helper: '/opt/fake/jos-transcribe', work: call.work, words: ['Jarvis'] }));
  assert.deepEqual(call.options, { env: {}, timeout: TRANSCRIBE_TIMEOUT_MS, killSignal: 'SIGKILL', maxBuffer: 256 * 1024 });
  assert.ok(call.copy.equals(M4A), 'the helper read a copy of the upload');
  assert.ok(call.work.startsWith(join(await realpath(dir), 'jos-voice-')));
  // A temp folder reached through a link (/var is /private/var): WORK is its real path (L1).
  await mkdir(join(dir, 'real'));
  await symlink(join(dir, 'real'), join(dir, 'link'));
  const linked = voiceWith({ voice: { dir: join(dir, 'link') } });
  linked.voice.enqueue({ id: 'b'.repeat(32), path: src, deviceId: 'd1' });
  await linked.voice.idle();
  assert.ok(linked.fake.calls[0].work.startsWith(join(await realpath(dir), 'real', 'jos-voice-')), linked.fake.calls[0].work);
  assert.equal(await exists(call.work), false, 'the work folder is gone');
  assert.deepEqual(voice.take('a'.repeat(32), 'd1'), { text: 'hello Jarvis', seconds: 4.2, engine: 'apple' });
  assert.equal(voice.take('a'.repeat(32), 'd2'), null);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^voice: a note from phone was transcribed \(0:04 of audio in [\d.]+ s\)$/);
  assert.ok(!lines.join('\n').includes('hello'), 'no words in the log');
});

test('jobs run one at a time; past the waiting limit a note is refused as busy', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'voice-queue-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const src = join(dir, 'upload');
  await writeFile(src, M4A);
  const { voice, fake, lines } = voiceWith({ voice: { dir } });
  const ids = Array.from({ length: WAITING_MAX + 1 }, (_, i) => String(i).repeat(32));
  const jobs = ids.map(id => voice.enqueue({ id, path: src, deviceId: 'd1', device: 'phone' }));
  assert.equal(jobs.at(-1).state, 'failed');
  assert.equal(voice.status(ids.at(-1), 'd1').reason, 'busy');
  assert.equal(voice.status(ids.at(-1), 'd1').problem, REASON_WORDS.busy);
  await voice.idle();
  assert.equal(fake.most(), 1, 'never two helpers at once');
  assert.equal(fake.calls.length, WAITING_MAX);
  assert.ok(lines.some(l => /was refused \(busy: 4 waiting\)/.test(l)));
  // Room again once they are done.
  assert.equal(voice.enqueue({ id: 'f'.repeat(32), path: src, deviceId: 'd1' }).state, 'transcribing');
  await voice.idle();
});

test('each failure is a fixed reason: timeout, no model, unreadable, too long, bad output; off with the switch', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'voice-fail-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const src = join(dir, 'upload');
  await writeFile(src, M4A);
  const results = [
    { err: Object.assign(new Error('x'), { killed: true }) },
    { err: Object.assign(new Error('x'), { code: 3 }) },
    { err: Object.assign(new Error('x'), { code: 4 }) },
    { err: Object.assign(new Error('x'), { code: 5 }) },
    { out: 'not json' }
  ];
  const { voice, lines } = voiceWith({ results, voice: { dir, waitingMax: 10 } });
  const want = ['timeout', 'no model', 'unreadable', 'too long', 'failed'];
  want.forEach((_, i) => voice.enqueue({ id: String(i).repeat(32), path: src, deviceId: 'd1', device: 'phone' }));
  await voice.idle();
  want.forEach((reason, i) => {
    const st = voice.status(String(i).repeat(32), 'd1');
    assert.equal(st.state, 'failed');
    assert.equal(st.reason, reason);
    assert.equal(st.problem, REASON_WORDS[reason]);
  });
  assert.deepEqual(lines.map(l => /\(([^)]+)\)$/.exec(l)[1]), want);
  assert.deepEqual(await readdir(dir), ['upload'], 'every work folder is gone');

  let off = true;
  const switched = voiceWith({ voice: { dir, killed: () => off } });
  assert.equal(switched.voice.available(), false);
  assert.equal(switched.voice.enqueue({ id: '9'.repeat(32), path: src, deviceId: 'd1' }).state, 'failed');
  assert.equal(switched.voice.status('9'.repeat(32), 'd1').reason, 'off');
  assert.equal(switched.fake.calls.length, 0);
  off = false;
  assert.equal(switched.voice.available(), true);
  const missing = createVoice({ there: p => p !== '/opt/fake/h', helper: '/opt/fake/h', profile: '/opt/fake/p' });
  assert.equal(missing.available(), false, 'a helper not built: not available');
});

// Jeff's first note (2026-12-21): his Terminal's --check said installed, the run here
// logged only "no model". The helper's one fixed stderr line now says which state it saw.
test('a no-model failure logs Apple\'s state from the helper\'s fixed line, and only that line', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'voice-model-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const src = join(dir, 'upload');
  await writeFile(src, M4A);
  const line = 'jos-transcribe: no model: status=supported onMac=true reserved=false reserveNow=refused';
  assert.equal(modelWords(`${line}\n`), 'Apple says supported, the English files are on the Mac, not reserved for the helper, reserving them was refused');
  assert.equal(modelWords('jos-transcribe: no model: status=unsupported onMac=false reserved=false reserveNow=no'), 'Apple says unsupported, the English files are not on the Mac, not reserved for the helper');
  assert.equal(modelWords('jos-transcribe: no model: status=supported onMac=true reserved=true reserveNow=yes'), 'Apple says supported, the English files are on the Mac, reserved for the helper, it reserved them just now');
  assert.equal(modelWords(`noise\n${line}`), modelWords(line), 'the last line is the one read');
  for (const bad of [null, '', 'jos-transcribe: the speech model for en-US is not installed (supported)', `${line} /Users/x`, line.replace('supported', 'secret'), `${line}\nmore`]) {
    assert.equal(modelWords(bad), null, String(bad));
  }
  const results = [
    { err: Object.assign(new Error('x'), { code: 3, stderr: `${line}\n` }) },
    { err: Object.assign(new Error('x'), { code: 3, stderr: 'jos-transcribe: hello Jarvis /Users/x\n' }) },
    { err: Object.assign(new Error('x'), { code: 4, stderr: `${line}\n` }) }
  ];
  const { voice, lines } = voiceWith({ results, voice: { dir, waitingMax: 10 } });
  ['a', 'b', 'c'].forEach(c => voice.enqueue({ id: c.repeat(32), path: src, deviceId: 'd1', device: 'phone' }));
  await voice.idle();
  assert.deepEqual(lines, [
    'voice: a note from phone could not be transcribed (no model: Apple says supported, the English files are on the Mac, not reserved for the helper, reserving them was refused)',
    'voice: a note from phone could not be transcribed (no model)',
    'voice: a note from phone could not be transcribed (unreadable)'
  ]);
  assert.equal(voice.status('a'.repeat(32), 'd1').problem, REASON_WORDS['no model'], 'the page\'s words are unchanged');
});

test('the start\'s check runs --check exactly as a note runs, reads only Apple\'s state, and says it in one line', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'voice-check-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const answer = { locale: 'en-US', status: 'supported', ready: false, next: 'x', available: true, supportedLocale: true, installedLocale: true, reserved: false };
  const { voice, fake } = voiceWith({ results: [{ out: JSON.stringify(answer) }, { out: 'nope' }, { err: Object.assign(new Error('x'), { code: 6 }) }], voice: { dir } });
  assert.deepEqual(await voice.check(), { status: 'supported', ready: false, onMac: true, reserved: false });
  const [call] = fake.calls;
  assert.equal(call.file, SANDBOX_EXEC);
  assert.deepEqual(call.args, sandboxArgs({ profile: '/opt/fake/jos-transcribe.sb', work: call.work, program: '/opt/fake/jos-transcribe', args: ['--check', '--locale', 'en-US'] }));
  assert.deepEqual(call.options, { env: {}, timeout: TRANSCRIBE_TIMEOUT_MS, killSignal: 'SIGKILL', maxBuffer: 256 * 1024 });
  assert.ok(call.work.startsWith(join(await realpath(dir), 'jos-voice-')));
  assert.equal(await voice.check(), null, 'not its JSON');
  assert.equal(await voice.check(), null, 'a failed run');
  assert.deepEqual(await readdir(dir), [], 'every work folder is gone');
  const off = voiceWith({ voice: { dir, killed: () => true } });
  assert.equal(await off.voice.check(), null);
  assert.equal(off.fake.calls.length, 0, 'off: nothing runs');

  assert.equal(parseCheck(JSON.stringify({ status: 'installed', ready: true })).onMac, null, 'an older helper without the flags');
  for (const bad of ['', '[]', '{"status":"maybe","ready":true}', '{"status":"installed","ready":"yes"}']) assert.equal(parseCheck(bad), null, bad);
  assert.equal(checkLine(null), 'voice: the helper\'s check under its sandbox gave no answer');
  assert.equal(checkLine({ status: 'installed', ready: true, onMac: true, reserved: true }), 'voice: the speech model is ready for the helper (checked under its sandbox)');
  assert.equal(checkLine({ status: 'supported', ready: false, onMac: true, reserved: false }), 'voice: the speech model is not ready for the helper under its sandbox (status supported, the English files are on the Mac, not reserved for the helper); a note will reserve them first');
  assert.equal(checkLine({ status: 'unsupported', ready: false, onMac: null, reserved: null }), 'voice: the speech model is not ready for the helper under its sandbox (status unsupported)');
});

test('a job forgotten while it waits never runs; answers are pruned after two hours', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'voice-prune-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const src = join(dir, 'upload');
  await writeFile(src, M4A);
  const clock = { t: 1794380000000 };
  const { voice, fake } = voiceWith({ voice: { dir, now: () => clock.t } });
  voice.enqueue({ id: 'a'.repeat(32), path: src, deviceId: 'd1' });
  voice.enqueue({ id: 'b'.repeat(32), path: src, deviceId: 'd1' });
  voice.forget('b'.repeat(32));
  await voice.idle();
  assert.equal(fake.calls.length, 1);
  clock.t += 2 * 3600e3 + 1;
  voice.enqueue({ id: 'c'.repeat(32), path: src, deviceId: 'd1' });
  assert.equal(voice.status('a'.repeat(32), 'd1'), null, 'pruned');
  await voice.idle();
});

// ---- the page's routes ----

async function voiceEnv(t, opts = {}) {
  const { voice, fake } = voiceWith(opts);
  const env = await makeChatEnv({ routes: { voice } });
  t.after(() => env.close());
  const phone = await env.pair('phone');
  const pad = await env.pair('pad');
  const upload = (who, body = M4A, type = 'audio/mp4') => env.call({ method: 'POST', path: '/api/chat/attachments', headers: { cookie: who.cookie, 'content-type': type }, body });
  return { env, voice, fake, phone, pad, upload };
}

test('with voice notes off the page can\'t upload audio, sees no microphone, and can\'t send `voice`', async t => {
  const env = await makeChatEnv();
  t.after(() => env.close());
  const phone = await env.pair('phone');
  const up = await env.call({ method: 'POST', path: '/api/chat/attachments', headers: { cookie: phone.cookie, 'content-type': 'audio/mp4' }, body: M4A });
  assert.equal(up.status, 415);
  assert.equal((await env.call({ path: '/api/chat/status', headers: { cookie: phone.cookie } })).json.voice, false);
  assert.equal((await env.call({ path: `/api/chat/voice/${'a'.repeat(32)}`, headers: { cookie: phone.cookie } })).status, 404);
  const sent = await env.call({ method: 'POST', path: '/api/chat/messages', headers: { cookie: phone.cookie }, body: { clientId: 'c1', text: 'hi', voice: { id: 'a'.repeat(32) } } });
  assert.equal(sent.status, 400);
});

test('an audio upload is sniffed, starts its transcript, and only its uploader can read either until it is sent', async t => {
  const { env, voice, phone, pad, upload } = await voiceEnv(t);
  assert.equal((await env.call({ path: '/api/chat/status', headers: { cookie: phone.cookie } })).json.voice, true);
  assert.equal((await upload(phone, PNG)).status, 415, 'a picture dressed as audio');
  assert.equal((await upload(phone, M4A, 'image/png')).status, 415, 'audio dressed as a picture');
  assert.equal((await upload(phone, Buffer.from('not audio at all, just words'))).status, 415);
  assert.equal((await env.call({ method: 'POST', path: '/api/chat/attachments', headers: { 'content-type': 'audio/mp4' }, body: M4A })).status, 401);
  const up = await upload(phone);
  assert.equal(up.status, 200, up.text);
  assert.equal(up.json.type, 'audio/mp4');
  assert.equal(up.json.name, 'voice-note.m4a');
  assert.equal(up.json.transcribing, true);
  await voice.idle();
  const st = await env.call({ path: `/api/chat/voice/${up.json.id}`, headers: { cookie: phone.cookie } });
  assert.equal(st.status, 200);
  assert.deepEqual(st.json, { state: 'done', text: 'hello Jarvis', seconds: 4.2, reason: null, problem: null });
  assert.equal(st.headers['cache-control'], 'no-store');
  assert.equal((await env.call({ path: `/api/chat/voice/${up.json.id}`, headers: { cookie: pad.cookie } })).status, 404, 'another device');
  assert.equal((await env.call({ path: `/api/chat/voice/${up.json.id}` })).status, 401);
  assert.equal((await env.call({ path: `/api/chat/attachments/${up.json.id}`, headers: { cookie: pad.cookie } })).status, 404);
});

test('the audio plays in byte ranges: 206 for a range, 200 whole, 416 past the end', async t => {
  const { env, voice, phone, upload } = await voiceEnv(t);
  const up = await upload(phone);
  await voice.idle();
  const path = `/api/chat/attachments/${up.json.id}`;
  const whole = await env.call({ path, headers: { cookie: phone.cookie } });
  assert.equal(whole.status, 200);
  assert.equal(whole.headers['content-type'], 'audio/mp4');
  assert.equal(whole.headers['accept-ranges'], 'bytes');
  assert.equal(whole.headers['content-disposition'], 'inline');
  assert.equal(whole.headers['x-content-type-options'], 'nosniff');
  assert.equal(Number(whole.headers['content-length']), M4A.length);
  const part = await env.call({ path, headers: { cookie: phone.cookie, range: 'bytes=0-1' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers['content-range'], `bytes 0-1/${M4A.length}`);
  assert.equal(Number(part.headers['content-length']), 2);
  const past = await env.call({ path, headers: { cookie: phone.cookie, range: `bytes=${M4A.length}-` } });
  assert.equal(past.status, 416);
  assert.equal(past.headers['content-range'], `bytes */${M4A.length}`);
  // A photo is served as before: whole, no ranges.
  const photo = await env.call({ method: 'POST', path: '/api/chat/attachments', headers: { cookie: phone.cookie, 'content-type': 'image/png' }, body: PNG });
  const got = await env.call({ path: `/api/chat/attachments/${photo.json.id}`, headers: { cookie: phone.cookie, range: 'bytes=0-1' } });
  assert.equal(got.status, 200);
  assert.equal(got.headers['accept-ranges'], undefined);
});

test('a send with `voice` stores who, how long and whether he edited it; the lead\'s copy starts with the note', async t => {
  const { env, voice, phone, pad, upload } = await voiceEnv(t);
  const send = (who, body) => env.call({ method: 'POST', path: '/api/chat/messages', headers: { cookie: who.cookie }, body });
  const a = (await upload(phone)).json.id;
  const b = (await upload(phone)).json.id;
  const photo = (await env.call({ method: 'POST', path: '/api/chat/attachments', headers: { cookie: phone.cookie, 'content-type': 'image/png' }, body: PNG })).json.id;
  await voice.idle();
  assert.equal((await send(phone, { clientId: 'v0', text: 'hello Jarvis', voice: { id: a } })).status, 400, 'the id must be one of the message\'s files');
  assert.equal((await send(phone, { clientId: 'v1', text: 'hello Jarvis', attachmentIds: [photo], voice: { id: photo } })).status, 400, 'a photo is no voice note');
  assert.equal((await send(phone, { clientId: 'v2', text: '  ', attachmentIds: [a], voice: { id: a } })).status, 400, 'a voice note goes with its text');
  assert.equal((await send(phone, { clientId: 'v3', text: 'hi', attachmentIds: [a], voice: 'yes' })).status, 400);
  assert.equal((await send(pad, { clientId: 'v4', text: 'hello Jarvis', attachmentIds: [a], voice: { id: a } })).status, 400, 'another device\'s upload');
  const ok = await send(phone, { clientId: 'v5', text: 'hello Jarvis', attachmentIds: [a], voice: { id: a } });
  assert.equal(ok.status, 200, ok.text);
  const m = env.store.get(ok.json.id);
  assert.deepEqual(m.meta.voice, { seconds: 4.2, engine: 'apple', edited: false });
  assert.equal(m.attachments[0].type, 'audio/mp4');
  assert.equal(leadText(m), '[Voice note from Jeff, 0:04, transcribed on the mini, read and sent by Jeff.]\n\nhello Jarvis');
  assert.equal(voice.status(a, phone.id), null, 'the job is forgotten once sent');
  const edited = await send(phone, { clientId: 'v6', text: 'hello Jarvis, and Pepper', attachmentIds: [b], voice: { id: b } });
  assert.equal(edited.status, 200, edited.text);
  assert.deepEqual(env.store.get(edited.json.id).meta.voice, { seconds: 4.2, engine: 'apple', edited: true });
  // The audio alone, with no transcript, goes without `voice`, and carries no note.
  const c = (await upload(phone)).json.id;
  await voice.idle();
  const alone = await send(phone, { clientId: 'v7', text: '', attachmentIds: [c] });
  assert.equal(alone.status, 200, alone.text);
  assert.equal(env.store.get(alone.json.id).meta?.voice, undefined);
  assert.equal(leadText(env.store.get(alone.json.id)), '');
});

test('a transcript not done (or failed) can\'t be sent as a voice note; the switch refuses new audio with a 503', async t => {
  let off = false;
  const { env, voice, phone, upload } = await voiceEnv(t, { results: [{ err: Object.assign(new Error('x'), { code: 3 }) }], voice: { killed: () => off } });
  const a = (await upload(phone)).json.id;
  const sentEarly = await env.call({ method: 'POST', path: '/api/chat/messages', headers: { cookie: phone.cookie }, body: { clientId: 'e1', text: 'hello', attachmentIds: [a], voice: { id: a } } });
  assert.equal(sentEarly.status, 400, 'still transcribing');
  await voice.idle();
  const st = await env.call({ path: `/api/chat/voice/${a}`, headers: { cookie: phone.cookie } });
  assert.equal(st.json.state, 'failed');
  assert.equal(st.json.problem, REASON_WORDS['no model']);
  const sentFailed = await env.call({ method: 'POST', path: '/api/chat/messages', headers: { cookie: phone.cookie }, body: { clientId: 'e2', text: 'hello', attachmentIds: [a], voice: { id: a } } });
  assert.equal(sentFailed.status, 400);
  off = true;
  const refused = await upload(phone);
  assert.equal(refused.status, 503);
  assert.equal((await env.call({ path: '/api/chat/status', headers: { cookie: phone.cookie } })).json.voice, false);
});

test('an unsent voice note expires with its upload, and its transcript goes with it', async t => {
  const { env, voice, phone, upload } = await voiceEnv(t);
  const a = (await upload(phone)).json.id;
  await voice.idle();
  env.clock.t += 61 * MIN;
  assert.equal(await env.routes.sweepUploads(), 1);
  assert.equal(voice.status(a, phone.id), null);
  assert.equal((await env.call({ path: `/api/chat/voice/${a}`, headers: { cookie: phone.cookie } })).status, 404);
});

// ---- the lead's note ----

test('the lead reads a voice note\'s length and whether it was edited, after any late note, in server words', () => {
  const at = 1794380000000;
  const m = { from: 'jeff', kind: 'chat', at, text: 'buy milk', meta: { tappedAt: at, voice: { seconds: 42.4, engine: 'apple', edited: false } } };
  assert.equal(voiceNote(m), '[Voice note from Jeff, 0:42, transcribed on the mini, read and sent by Jeff.]');
  assert.equal(voiceNote({ ...m, meta: { voice: { seconds: 299.6, edited: true } } }), '[Voice note from Jeff, 5:00, transcribed on the mini, read, edited and sent by Jeff.]');
  assert.equal(leadText(m), `${voiceNote(m)}\n\nbuy milk`);
  const late = { ...m, meta: { ...m.meta, composedAt: at - 2 * STALE_SEND_MS } };
  assert.equal(leadText(late), `${lateNote(at - 2 * STALE_SEND_MS, at)}\n\n${voiceNote(m)}\n\nbuy milk`, 'the late note stays first');
  for (const bad of [null, 'x', {}, { seconds: '42' }, { seconds: -1 }, { seconds: 601 }, { seconds: Infinity }]) {
    assert.equal(voiceNote({ ...m, meta: { voice: bad } }), null, JSON.stringify(bad));
  }
  assert.equal(leadText({ ...m, meta: null }), 'buy milk');
  assert.equal(leadText({ ...m, from: 'jarvis' }), 'buy milk', 'never on the lead\'s own words');
});

// ---- the wiring and the fixed parts ----

test('server.mjs: voice notes only with chat.voice, the voice-off switch, handed to the chat routes', async () => {
  const src = (await readFile(new URL('server/server.mjs', REPO), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  assert.match(src, /const voiceSettings = readVoiceConfig\(config\);/);
  assert.match(src, /const voiceOff = killSwitch\(voiceOffPath, \{ name: 'voice-off' \}\);/);
  assert.match(src, /const voiceOffPath = join\(stateDir, 'voice-off'\);/);
  assert.match(src, /const voice = voiceSettings\.on \? createVoice\(\{ words: voiceSettings\.words, killed: voiceOff,/);
  assert.match(src, /createChatRoutes\(\{[^}]*\bspeech, voice, healTaps, recover, convertHeic \}\);/);
  assert.match(src, /if \(voice\?\.available\(\)\) voice\.check\(\)\.then\(c => console\.log\(checkLine\(c\)\), \(\) => \{\}\);/, 'the start logs the model as its own runs see it');
});

test('the sandbox profile denies the network, writes outside the work folder, home reads and other programs', async () => {
  const sb = (await readFile(new URL('tools/voice-helper/jos-transcribe.sb', REPO), 'utf8')).replace(/;;.*$/gm, '');
  for (const rule of ['(deny network*)', '(deny file-write*)', '(subpath (param "WORK"))', '(literal (param "HELPER"))', '(deny process-exec)', '(allow process-exec (literal (param "HELPER")))', '(deny process-fork)',
    // Ultron's H1 (12-18): what "allow default" left open.
    '(deny job-creation)', '(deny lsopen)', '(deny appleevent-send)', '(deny process-info* (target others))', '(deny user-preference-write)',
    '(global-name "com.apple.coreservices.launchservicesd")', '(global-name "com.apple.pasteboard.1")', '(global-name "com.apple.nsurlsessiond")']) {
    assert.ok(sb.includes(rule), rule);
  }
  assert.match(sb, /\(deny mach-lookup\s+\(global-name "com\.apple\.coreservices\.launchservicesd"\)\s+\(global-name "com\.apple\.pasteboard\.1"\)\s+\(global-name "com\.apple\.nsurlsessiond"\)\)/);
  const reads = /\(deny file-read-data((?:\s+\(subpath "[^"]+"\))+)\)\n\(allow file-read-data\s+\(literal \(param "HELPER"\)\)\s+\(subpath \(param "WORK"\)\)\)\n/.exec(sb);
  assert.ok(reads, 'one read deny, then its allow of the helper and the work folder only');
  for (const place of ['/Users', '/System/Volumes/Data/Users', '/private/tmp', '/System/Volumes/Data/private/tmp', '/private/var/folders', '/System/Volumes/Data/private/var/folders', '/Volumes']) {
    assert.ok(reads[1].includes(`(subpath "${place}")`), place);
  }
  // Later rules win in a profile: each allow comes after its deny.
  assert.ok(sb.indexOf('(allow file-write*') > sb.indexOf('(deny file-write*)'));
  assert.ok(sb.indexOf('(allow process-exec') > sb.indexOf('(deny process-exec)'));
  // Signals (Jeff's 12-18 profile check: `(target others)` let kill -0 through): all
  // denied, only its own allowed back, and nothing else allows one.
  assert.match(sb, /\n\(deny signal\)\n\(allow signal \(target self\)\)\n/);
  assert.equal([...sb.matchAll(/\(allow signal/g)].length, 1);
  // --check says plainly whether a --file run can go (Jeff's mini: `supported` with the locale installed).
  const swift = await readFile(new URL('tools/voice-helper/transcribe.swift', REPO), 'utf8');
  assert.match(swift, /let ready = status == \.installed\n/);
  assert.match(swift, /"ready": ready, "next": next,/);
  assert.match(swift, /: "--download \(with Jeff's OK\)"/);
  assert.doesNotMatch(sb, /allow network/);
});

test('the profile check: two controls that must work, then every probe Ultron named, each one refused', () => {
  const probes = profileProbes({ helper: '/opt/h', work: '/w', pid: 4242, victim: 5151, home: '/Users/owner/x.md' });
  assert.deepEqual(probes.map(p => [p.program, p.args, p.expect]), [
    ['/bin/cat', ['/w/control.txt'], 'works'],
    ['/opt/h', ['--check', '--locale', 'en-US'], 'works'],
    ['/bin/cat', ['/System/Volumes/Data/Users/owner/x.md'], 'refused'],
    ['/bin/cat', ['/Users/owner/x.md'], 'refused'],
    ['/bin/kill', ['-TERM', '5151'], 'survives'],
    ['/bin/kill', ['-0', '4242'], 'info'],
    ['/usr/bin/pbpaste', [], 'refused'],
    ['/bin/launchctl', ['submit', '-l', PROBE_JOB, '--', '/usr/bin/true'], 'refused']
  ]);
  assert.equal(PROBE_JOB, 'local.voice.test');
  assert.deepEqual(sandboxArgs({ profile: '/p.sb', work: '/w', program: '/bin/cat', args: ['/x'] }), ['-f', '/p.sb', '-D', 'WORK=/w', '-D', 'HELPER=/bin/cat', '/bin/cat', '/x']);
});

test('bin/voice-probe.mjs --profile-check: the real profile, a PASS or FAIL line per probe, a job that got through removed', async () => {
  const src = await readFile(new URL('bin/voice-probe.mjs', REPO), 'utf8');
  assert.match(src, /args\[0\] === '--profile-check' \? await profileCheck\(\)/);
  assert.match(src, /profileProbes\(\{ helper: HELPER, work, pid: process\.pid, victim: victim\.pid, home \}\)/, 'kill -0 aims at the probe itself, SIGTERM at the throwaway sleep');
  // The SIGTERM probe (Jeff's 12-18 run): a `sleep` outside the sandbox, which must still be alive after it.
  assert.match(src, /const victim = spawn\('\/bin\/sleep', \['30'\], \{ stdio: 'ignore' \}\);/);
  assert.match(src, /if \(p\.expect === 'survives'\) \{\s*await new Promise\(res => setTimeout\(res, 500\)\);\s*pass = !victimGone;/);
  assert.match(src, /if \(p\.expect === 'info'\) \{\s*console\.log\(`INFO  [^\n]*\n\s*continue;/, 'kill -0 is printed and never counted');
  assert.match(src, /\} finally \{\s*if \(!victimGone\) victim\.kill\('SIGKILL'\);/, 'the sleep never outlives the check');
  assert.match(src, /run\(SANDBOX_EXEC, sandboxArgs\(\{ profile: PROFILE, work, program: p\.program, args: p\.args \}\)\)/);
  assert.match(src, /const work = await realpath\(await mkdtemp\(/);
  assert.match(src, /if \(\(await run\('\/bin\/launchctl', \['list', PROBE_JOB\]\)\)\.code === 0\) \{\s*pass = false;\s*why = 'the job was made';\s*await run\('\/bin\/launchctl', \['remove', PROBE_JOB\]\);/);
  assert.match(src, /console\.log\(`\$\{pass \? 'PASS' : 'FAIL'\}  \$\{p\.name\}: \$\{why\}`\);/);
  assert.match(src, /process\.exit\(ok \? 0 : 1\);/);
  // --check (12-21): the bare check beside the one the service runs (createVoice's check).
  assert.match(src, /args\[0\] === '--check' \? await checkBoth\(\)/);
  assert.match(src, /const bare = await run\(HELPER, \['--check', '--locale', LOCALE\]\);/);
  assert.match(src, /const served = await createVoice\(\{ log: \(\) => \{\} \}\)\.check\(\);/);
});

test('the helper downloads only on --download, takes en-US only, and the build uses the Tools\' own swiftc', async () => {
  const swift = await readFile(new URL('tools/voice-helper/transcribe.swift', REPO), 'utf8');
  assert.equal(swift.match(/downloadAndInstall\(\)/g).length, 1);
  assert.match(swift, /if mode == "download" \{[^]*?downloadAndInstall\(\)[^]*?exit\(0\)\n\}/);
  assert.match(swift, /let locales: Set<String> = \["en-US"\]/);
  assert.match(swift, /guard status == \.installed else \{\n[^\n]*\n\s*fail\(3, "no model: status=\\\(statusWord\(status\)\) onMac=\\\(onMac\) reserved=\\\(reserved\) reserveNow=\\\(reservedNow\)"\)\n\}/);
  // Jeff's first note (12-21): with the files on the Mac but not reserved for this app, a
  // --file run reserves the locale (a reservation downloads nothing) and asks again; only
  // from `supported`, and before the model's guard.
  assert.match(swift, /if status == \.supported, await onTheMac\(\) \{\n\s*let got = \(try\? await AssetInventory\.reserve\(locale: locale\)\) \?\? false\n[^\n]*\n\s*status = await AssetInventory\.status\(forModules: \[transcriber\]\)\n\}/);
  assert.ok(swift.indexOf('AssetInventory.reserve(locale: locale)) ?? false') < swift.indexOf('guard status == .installed'));
  assert.equal(swift.match(/AssetInventory\.reserve\(/g).length, 2, 'only --download and that one');
  assert.equal(swift.match(/assetInstallationRequest/g).length, 1, 'only --download asks for an install');
  // Ultron's M1: the container's format is read first, and only AAC-LC, 1-2 channels, ≤48 kHz pass.
  assert.match(swift, /AudioFileOpenURL\([^]*?kAudioFilePropertyDataFormat/);
  assert.match(swift, /return format\.mFormatID == kAudioFormatMPEG4AAC\s+&& \(1\.\.\.2\)\.contains\(format\.mChannelsPerFrame\)\s+&& format\.mSampleRate > 0 && format\.mSampleRate <= 48000/);
  const check = swift.indexOf('guard checkFormat(file) else { fail(4,');
  assert.ok(check > 0 && check < swift.indexOf('AVAudioFile(forReading:') && check < swift.indexOf('guard status == .installed'), 'before any decoder and before the model');
  assert.doesNotMatch(swift, /URLSession|NWConnection|Process\(\)/);
  const build = await readFile(new URL('bin/build-voice-helper', REPO), 'utf8');
  assert.match(build, /^swiftc=\/Library\/Developer\/CommandLineTools\/usr\/bin\/swiftc$/m);
  assert.doesNotMatch(build.replace(/^\s*#.*$/gm, ''), /\bcurl\b|\bwget\b|--download|jos-transcribe" --/, 'it builds, and runs nothing it built');
  const ignore = await readFile(new URL('.gitignore', REPO), 'utf8');
  assert.match(ignore, /^tools\/voice-helper\/build\/$/m, 'the built binary is never committed');
});
