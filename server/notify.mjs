import { execFile } from './lib/child-process.mjs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { stampLines } from './lib/log-stamp.mjs';
import { programEnv } from './lib/program-check.mjs';
import { ntfyNote, NTFY_HEADER_TITLE } from './lib/ntfy-note.mjs';
import { LOGIN_KEYCHAIN, keychainReadable, missingMeansNone } from './lib/vapid-store.mjs';

const exec = promisify(execFile);

// The topic is the only access control on free ntfy.sh, so it lives in Keychain
// rather than in this public repo. Its own entry, not the one another project
// uses: a leaked topic should cost one service, not both. `security` by its full path
// (board 6deb4fa8): the PATH starts with folders this user can write, and a planted
// `security` there could hand back a topic of its choosing. The read names the login
// Keychain's file (board 01c73164, Ultron's low of 12-03), as lib/vapid-store.mjs does:
// given none, `security` searches the user's whole list in order, so a keychain added
// ahead of the login one could answer first with a topic of its own.
const SECURITY = '/usr/bin/security';
export const TOPIC_ARGS = Object.freeze(['find-generic-password', '-a', 'claude-control-room', '-s', 'ntfy-topic', '-w']);
// A lookup that has not finished in TOPIC_TIMEOUT_MS is ended (SIGKILL) and is a failed
// one (Ultron's 12-17 B3): a `security` that hangs (a Keychain waiting on a prompt no one
// sees) can't hold up what waits on it, the board token's push included.
export const TOPIC_TIMEOUT_MS = 20 * 1000;
// `security`'s stdout. `exec` and `timeoutMs` are for a test (a fake, or a stand-in
// program that sleeps); the server passes neither.
export const readTopic = async (file, args, { exec: run = exec, timeoutMs = TOPIC_TIMEOUT_MS } = {}) => (await run(file, args, { timeout: timeoutMs, killSignal: 'SIGKILL' })).stdout;
// `security`'s exit status for an item that is not there (errSecItemNotFound), and also
// for a keychain file that is missing or can't be read (Ultron's 12-17 B2).
export const TOPIC_NOT_FOUND_EXIT = 44;
const topicFailed = () => Object.assign(new Error('the ntfy topic could not be read from the Keychain'), { code: 'ETOPIC' });
// The topic, or null when the Keychain has none: `security` exits 44 and the keychain
// file it was named is a regular file this process can read (lib/vapid-store.mjs,
// keychainReadable). Any other failure (a locked Keychain, exit 44 with no keychain file
// to read, `security` killed, missing or past TOPIC_TIMEOUT_MS) throws, with code ETOPIC
// and fixed words, never `security`'s own: a caller that retries (the board token's
// pushes, lib/board-token-push.mjs; board 53607d86, Ultron's 12-17 L5) can tell "no
// topic", which is nothing to try, from a lookup that failed this time.
// `run(file, args)` is `security`'s stdout and `readable(path)` the keychain file's check
// (tests pass fakes: never the real `security`).
export async function lookupTopic({ run = readTopic, keychain = LOGIN_KEYCHAIN, readable = keychainReadable } = {}) {
  let out;
  let none = false;
  try {
    out = await run(SECURITY, [...TOPIC_ARGS, keychain]);
  } catch (err) {
    none = err?.code === TOPIC_NOT_FOUND_EXIT;
    if (!none) throw topicFailed();
  }
  if (none) {
    if (await missingMeansNone(keychain, readable)) return null;
    throw topicFailed();
  }
  return String(out ?? '').trim() || null;
}
// The topic, or null for none and for a lookup that failed: for the alerts that are sent
// again anyway (the notifier's next pass) or not at all.
export async function getTopic(opts = {}) {
  try {
    return await lookupTopic(opts);
  } catch {
    return null; // not configured is a normal state, not an error
  }
}

// `priority` is ntfy's word for how loudly the phone says it: 'default' for an alert,
// 'low' (no sound or vibration) for an ack's notice (lib/acks.mjs).
const NTFY_PRIORITIES = new Set(['min', 'low', 'default', 'high', 'urgent']);

// The only code that posts to ntfy. It takes no text: the body is lib/ntfy-note.mjs's
// fixed words for `ntfyTitle` (one of its known titles, else the fallback), and the
// headers are a fixed Title and the priority, never Click, Actions, Attach or any other,
// so no push can carry a command, a path, a link or a button (board 704e981b).
// A post that has no answer in NTFY_TIMEOUT_MS is given up ('request failed'), so ntfy
// hanging can't hold up what waits on it (the notifier's run, the board token's pushes;
// board 53607d86, Ultron's 12-17 L4). A post ntfy takes but answers after that counts as
// failed, so a caller that retries may put it on the phone twice (B5).
// A redirect is never followed (Ultron's 12-23 L1): one turns the POST into a GET, and the
// page it lands on would read as "sent". It is not sent: `HTTP 302`.
export const NTFY_TIMEOUT_MS = 20 * 1000;
export async function publish({ topic, ntfyTitle = null, priority = 'default', fetchImpl = fetch, timeoutMs = NTFY_TIMEOUT_MS }) {
  if (!topic) return { sent: false, reason: 'no topic configured' };
  try {
    // Encoded: an unencoded topic containing `/` or whitespace rewrites the
    // request target entirely.
    const res = await fetchImpl(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
      method: 'POST',
      headers: { Title: NTFY_HEADER_TITLE, Priority: NTFY_PRIORITIES.has(priority) ? priority : 'default' },
      body: ntfyNote(ntfyTitle),
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs)
    });
    return { sent: res.ok, reason: res.ok ? null : `HTTP ${res.status}` };
  } catch {
    // A failed push must never fail the thing that triggered it. The dashboard
    // is the source of truth; this is a convenience on top of it. Deliberately
    // opaque: a fetch error message can quote the whole URL, and the URL
    // contains the topic — which is the only access control there is.
    return { sent: false, reason: 'request failed' };
  }
}

// Every alert also goes to Pepper's Discord feed, #pepper, through the Jarvis
// toolkit's poster. The poster reads the feed's webhook URL from the Keychain
// itself, so that secret never passes through this public repo. It exits 0
// when it posted (and says so: POSTED_LINE) or kept the post in the feed with Discord
// switched off (SWITCHED_OFF_LINE), 2 on a usage or configuration problem (no webhook
// stored, a message that looks like a secret) and 3 when Discord or the network failed.
// The poster is the pinned release copy (board e5157761, Ultron's 12-15 M9), the one the
// lead's routines and outside callers run, not the development checkout: a branch checked
// out there (or a half-made change) must not decide how the server's alerts leave, and the
// switch's words this server reads are the release's.
export const DISCORD_POSTER = join(homedir(), 'Projects', '.worktrees', 'jarvis-release', 'bin', 'discord-post');
// The poster's own lines (jarvis/discord_post.py; pinned by notify.test.mjs against the
// release's source). A post counts as sent only with POSTED_LINE on stdout (Ultron's 12-15
// M1: exit 0 alone fails closed), and as kept-not-sent with SWITCHED_OFF_LINE on stderr.
export const POSTED_LINE = /^\[discord\] posted [1-9][0-9]* message\(s\) to #[a-z0-9-]+$/m;
export const SWITCHED_OFF_LINE = '[discord] kept in the feed; Discord is switched off';

// The feeds an alert may be posted to: #pepper, every alert's, and #jarvis, where
// the lead's own routines post and where the limit's full line goes
// (lib/limit-warnings.mjs). Any other name posts to #pepper.
export const FEEDS = Object.freeze(['pepper', 'jarvis']);
const feedOf = feed => (FEEDS.includes(feed) ? feed : 'pepper');

// One alert to #pepper, or to #jarvis with `feed: 'jarvis'`. Never rejects: like a
// failed push, a failed post must never fail the run that made it. A reason holds an
// exit status, an error code or the poster's path, never the message. One thing the
// poster refuses is a message that looks like a secret, and a reason quoting it would
// copy that text into the log.
//
// A post that failed with exit 3 is `maybe: true` when the poster's own line says Discord
// may have it all the same (mayHavePosted), so a caller that retries does not post it
// twice (Ultron's 12-15 low 3 on §105).
//
// Exit 0 (board e5157761, Ultron's 12-15 M1) is read from the poster's words, failing
// closed: `{ sent: true }` only with its "posted N message(s)" line on stdout; with its
// switched-off line on stderr, `{ sent: false, skipped: true, kept: true }` (the post is in
// the feed log, not on Discord: sendAlert's device leg then carries the alert), and that
// line wins over a "posted" line beside it; with neither, not sent, said in the log (a
// poster that exits 0 and says nothing is not one this server knows).
export const UNSAID_REASON = 'discord-post exited 0 without saying it posted';
export async function publishDiscord({ title, message, feed = 'pepper', run = runPoster }) {
  try {
    let said = '';
    let told = '';
    const code = await run(DISCORD_POSTER, ['--agent', feedOf(feed), '--title', title], { input: message, report: (text, out) => { said = String(text ?? ''); told = String(out ?? ''); } });
    if (code === 0) {
      if (said.split('\n').includes(SWITCHED_OFF_LINE)) return { sent: false, skipped: true, kept: true, reason: null };
      if (POSTED_LINE.test(told)) return { sent: true, reason: null };
      console.error(`${UNSAID_REASON}; counted as not sent`);
      return { sent: false, reason: UNSAID_REASON };
    }
    const result = { sent: false, reason: `discord-post exited ${code}` };
    if (code === 3 && mayHavePosted(said)) result.maybe = true;
    return result;
  } catch (err) {
    // No poster is the normal state wherever Jarvis isn't installed, and this
    // repo is public, so that stays out of the log. A poster that could not run
    // at all (killed by the backstop, not executable) printed nothing of its
    // own, so it gets one line: the reason, value-free like the rest.
    if (err?.code === 'ENOENT') return { sent: false, reason: `jarvis discord-post not found at ${DISCORD_POSTER}` };
    const reason = `discord-post failed (${err?.signal ?? err?.code ?? err?.name ?? 'unknown error'})`;
    console.error(reason);
    return { sent: false, reason };
  }
}

// Whether a post the poster failed with exit 3 may have reached Discord anyway, from the
// line it writes then ("[discord] post to #pepper failed on message 1 of 1: <note>"; the
// note is a status code or an exception's class name, never text: jarvis/discord_post.py
// _send). Exit 3 is Discord or the network failing, which covers two cases: nothing went
// (the network was down: a retry should post it), or the request went out and the answer
// never came (a read that timed out, a reset: Discord may well have posted it, and a retry
// posts it twice, every 15 minutes while ntfy is down too; Ultron's 12-15 low 3 on §105).
//
// Only the "maybe" cases are listed, and anything else is read as nothing went, so the
// alert is retried (at most four times a day: lib/alert-retry.mjs). Ultron's M1 on §106:
// the first version listed the "nothing went" cases instead (an HTTP 4xx, a URLError),
// which failed open: an HTTP 5xx (usually nothing posted), a reworded URLError note, and
// http.client's InvalidURL or CannotSendRequest (bare in Python 3.9) all read as maybe,
// and with #pepper the mini's only channel the alert was lost for a day. Maybe is:
// - a later message of the post failed (the first ones went);
// - message 1 failed with one of REPLY_STAGE_ERRORS, exactly: what urllib lets through
//   bare once the request is out and it waits for the answer (a failure while it connects
//   or sends is wrapped as a URLError). Python 3.9's socket.timeout is named `timeout`;
//   TimeoutError is the 3.10+ name of the same thing.
// The poster's wording is pinned by a test that reads jarvis/discord_post.py when it is
// there (notify.test.mjs).
export const REPLY_STAGE_ERRORS = Object.freeze(['timeout', 'TimeoutError', 'ConnectionResetError', 'RemoteDisconnected', 'IncompleteRead', 'BadStatusLine', 'LineTooLong', 'SSLError']);
const POSTER_FAILED = /failed on message (\d+) of \d+: (.*)$/m;
const REPLY_STAGE = /^network failure \(([A-Za-z]+)\)$/;
export function mayHavePosted(stderr) {
  const m = POSTER_FAILED.exec(String(stderr ?? ''));
  if (!m) return false;
  if (Number(m[1]) > 1) return true;
  const bare = REPLY_STAGE.exec(m[2]);
  return bare !== null && REPLY_STAGE_ERRORS.includes(bare[1]);
}

// execFile with `input` on stdin, settling with the exit code. It rejects only
// when the poster never started (ENOENT, EACCES) or was killed. The timeout is
// a backstop: a child that never exited would hold the notifier's run open,
// and the registry skips every later run while one is in flight, ntfy's pushes
// included. Six minutes matches the poster's own worst case, about five and a
// half: a 20 s Keychain read, then up to 10 messages at 30 s each, a second
// apart. So a long body is never cut off mid-post and then posted again whole
// on the retry. The poster prints neither the webhook URL nor the message, so
// its output goes on to this service's log.
// The poster is a Python script (its first line names the Command Line Tools' python3
// since 12-13; /usr/bin/python3, xcrun's shim, before), so it gets the short environment the server's other Python programs get
// (lib/program-check.mjs: HOME, PATH, TMPDIR, USER, LOGNAME, LANG and LC_*, plus
// xcrun_nocache=1) and nothing else of this service's (board 434c0ddd, 12-03).
// `report(stderr, stdout)`, when given, also gets what the poster wrote (publishDiscord
// reads its failure line, mayHavePosted, and its posted and switched-off lines).
export function runPoster(file, args, { input, env = programEnv(), report = null }) {
  return new Promise((resolve, reject) => {
    const child = execFile(file, args, { timeout: 6 * 60 * 1000, env }, (err, stdout, stderr) => {
      // Written as is, apart from the time at the start of each line: the
      // poster's lines keep their own newlines, which console.log would double.
      process.stdout.write(stampLines(stdout));
      process.stderr.write(stampLines(stderr));
      if (typeof report === 'function') { try { report(String(stderr ?? ''), String(stdout ?? '')); } catch { /* a reader never fails the post */ } }
      if (err && typeof err.code !== 'number') reject(err);
      else resolve(err ? err.code : 0);
    });
    // A poster that exits without reading stdin (a usage error, say) fails
    // this write with EPIPE, and an unhandled stream error would take the
    // whole service down. The exit code already says what happened.
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

// The notifier's `send`: one alert to both channels, ntfy first, and neither
// one's failure skips the other (and to the devices when Discord is switched off: the
// device leg, below). Landing on either counts as sent: the notifier
// stops retrying an alert once it is sent, so requiring both would let a
// channel that is down make every five-minute run post it again on the one
// that works. Each channel's own result is attached for callers; runNotifier
// reads only `sent`.
// ntfy never gets `message`: it gets `ntfyTitle` (lib/ntfy-note.mjs, NTFY), one of the
// known titles, as fixed words, and the details stay in #pepper, the page and the log.
// Anyone who knows the topic can publish to it, so a push that told Jeff to run
// something or tap a link would look like a forged one (board 704e981b). A missing or
// unknown title sends the fallback title.
// `priority` is ntfy's (a heal's page is 'high'); #pepper has no such thing.
// A #pepper copy the poster refused or couldn't post (it exited 2 or 3) is logged with
// that reason, never the message (Ultron's 11-12 low): exit 2 is what the poster does
// with secret-shaped text, which a job's name or a label can look like, and with ntfy
// carrying the alert the run reads as sent, so nothing else would say #pepper missed it.
// A poster that could not start logs its own line, and one that isn't installed is the
// normal state elsewhere.
// `feed` is the Discord feed (FEEDS): #pepper unless the alert names #jarvis.
const POSTER_EXIT_WORDS = Object.freeze({ 2: 'refused: secret-shaped text, or no webhook stored', 3: 'Discord or the network failed' });
// `logKey` names the alert for its "not sent" line (sendFeedAlert): with one, the line is
// said once for that key until a send of it works.
//
// The device leg (board e5157761, Retire Discord Phase 1, Ultron's 12-15 M5): when the
// Discord switch reads on (lib/discord-switch.mjs) or the poster kept the post in the feed
// instead of sending it (publishDiscord's `skipped`), the alert also goes to the paired
// devices in ntfy's fixed words (lib/alert-devices.mjs, lib/chat-push.mjs alertCopy), after
// the Discord half, so a post the poster skipped is known. A kept post is not sent: only
// ntfy taking it, Discord posting it, or the device leg delivering it (a push service took
// it for a device; a 429, a pending push, push off and no device are not) counts. The
// answer has `devices` only when the leg was tried. `devices` and `switchedOff` are the
// leg and the switch (setAlertDeviceLeg; tests pass their own): with neither set, as in a
// test that sets none and before the server sets them, there is no leg and the switch
// reads off, so nothing here reads the real switch file or the real devices.
// (Taken as given: sendAlert itself reads a leg that is no function as none, and a switch
// that throws, or answers anything but true, as off.)
//
// `covered` (board 30c7d80c) says the device copy would be a second ping: the devices already
// have this from a push of its own (a limit warning, an approval), or it is no news (the
// approvals notice at a start that changed nothing). `true`, or a function asked only when
// the leg would run, given `{ discord }` (the Discord half's answer). Then the leg is left
// out and the alert counts as sent, or the notifier would try it again every five minutes.
// Only a plain `true` is covered: anything else, or a throw, sends the ping. It changes
// nothing while Discord is on, and ntfy and Discord get the alert either way.
let deviceLeg = null;
let discordSwitchedOff = () => false;
export function setAlertDeviceLeg({ devices = null, switchedOff = () => false } = {}) {
  deviceLeg = devices;
  discordSwitchedOff = switchedOff;
}
// Who counts the alerts whose device leg ran (lib/reached.mjs, `server`): told numbers and names, never
// a word of the alert. Null, as before the server sets it, is nobody.
let alertCounter = null;
export function setAlertCounter(fn = null) { alertCounter = fn; }
const NO_LEG = Object.freeze({ delivered: false, push: 'off', tried: 0, reached: 0 });
export async function sendAlert({ topic, title, message, ntfyTitle = null, priority = 'default', feed = 'pepper', ntfy = publish, discord = publishDiscord, logError = console.error, logKey = null, notSent = NOT_SENT, devices = deviceLeg, switchedOff = discordSwitchedOff, covered = null, log = console.log, counter = alertCounter }) {
  const viaNtfy = await ntfy({ topic, ntfyTitle, priority });
  const viaDiscord = await sendFeedAlert({ title, message, feed, discord, logError, logKey, notSent });
  let off = viaDiscord?.skipped === true;
  if (!off) { try { off = switchedOff() === true; } catch { off = false; } }
  let viaDevices = null;
  let isCovered = false;
  if (off) { try { isCovered = (typeof covered === 'function' ? covered({ discord: viaDiscord }) : covered) === true; } catch { isCovered = false; } }
  if (isCovered) log(`push: an alert's device copy was left out (${ntfyTitle ?? 'no title'}): the devices have it already, or it is no news`);
  if (off && !isCovered) {
    try { viaDevices = typeof devices === 'function' ? await devices({ ntfyTitle, priority, ...(viaDiscord?.skipped === true ? { feed: feedOf(feed) } : {}) }) : NO_LEG; } catch { viaDevices = { ...NO_LEG, push: 'failed' }; }
    if (viaDevices === null || typeof viaDevices !== 'object') viaDevices = NO_LEG;
    if (typeof counter === 'function') { try { counter({ delivered: viaDevices.delivered === true, ntfy: viaNtfy?.sent === true, priority, key: logKey, name: ntfyTitle }); } catch { /* a count never fails an alert */ } }
  }
  const sent = Boolean(viaNtfy.sent || viaDiscord.sent || viaDevices?.delivered === true || isCovered);
  if (sent && logKey !== null) notSent.delete(logKey);
  return { sent, ntfy: viaNtfy, discord: viaDiscord, ...(viaDevices ? { devices: viaDevices } : {}), ...(isCovered ? { covered: true } : {}) };
}

// sendAlert for a caller that counts an alert as sent unless its send throws (the tunnel,
// standing-hold and ingest-refusal alerts: lib/tunnel-alert.mjs, lib/card-watch.mjs
// createHoldAlert, lib/ingest-refusal-alert.mjs). sendAlert never throws: with ntfy and
// #pepper both down it answers `sent: false`, which those took as sent, so the day's one
// alert went to nobody (Ultron's 12-06 low 2 on §79). This throws then (code ENOTSENT,
// fixed words), so the caller's failure path runs and it tries again later.
//
// Except when the #pepper post may have gone all the same (publishDiscord's `maybe`: the
// poster failed after the request was out; Ultron's 12-15 low 3 on §105): a retry would
// post it again every 15 minutes while ntfy is down too. That one counts as sent (the
// caller uses its day), answers `maybe: true`, and is said in the log.
export async function sendAlertOrThrow(opts) {
  const result = await sendAlert(opts);
  if (result?.sent) return result;
  if (mayHaveGone(result, opts)) return { ...result, maybe: true };
  throw Object.assign(new Error('the alert reached neither ntfy nor the Discord feed'), { code: 'ENOTSENT' });
}

// Whether a sendAlert answer that was not sent has a #pepper (or #jarvis) post that may have
// gone all the same (publishDiscord's `maybe`), said in the log when it has: a caller that
// retries counts it as sent, so it is not posted again (sendAlertOrThrow, entryAlert).
// Counted as sent, it also lets its `logKey` go from the "not sent" set, as a send that
// worked does (Ultron's 12-15 low 3 on §108, board 96a87bdb): sendFeedAlert had already
// put it there, so the next sure failure of that alert logged nothing.
function mayHaveGone(result, { feed, logError = console.error, logKey = null, notSent = NOT_SENT } = {}) {
  if (result?.discord?.maybe !== true) return false;
  logError(`push: an alert's #${feedOf(feed)} copy may have posted (the poster failed after the request was out); it counts as sent, so it is not posted again`);
  notSent.delete(logKey); // (no key: null, never in the set)
  return true;
}

// The alert keys whose "not sent" line has been said since their last send that worked
// (sendFeedAlert's `logKey`). Bounded: past NOT_SENT_MAX keys, a new one is said every time.
export const NOT_SENT_MAX = 64;
const NOT_SENT = new Set();

// The #pepper (or #jarvis) half of sendAlert alone, with its failure logged the same way:
// for an alert whose ntfy half goes through a budget of its own (the page's verdicts,
// lib/chat-events.mjs; board a0c129c9). With a `logKey` (an alert that is retried: the
// three sendAlertOrThrow callers), the line is said once for that key until a post of it
// works (Ultron's 12-15 low 3 on §105: it was said at every retry); without one, every time.
export async function sendFeedAlert({ title, message, feed = 'pepper', discord = publishDiscord, logError = console.error, logKey = null, notSent = NOT_SENT }) {
  const viaDiscord = await discord({ title, message, feed: feedOf(feed) });
  if (viaDiscord?.sent && logKey !== null) notSent.delete(logKey);
  // A sent post has no reason, so only a failed one matches.
  const exit = /^discord-post exited (\d+)$/.exec(String(viaDiscord?.reason ?? ''));
  if (exit && (logKey === null || !notSent.has(logKey))) {
    logError(`push: the #${feedOf(feed)} copy of an alert was not sent (discord-post exited ${exit[1]}${Object.hasOwn(POSTER_EXIT_WORDS, exit[1]) ? `: ${POSTER_EXIT_WORDS[exit[1]]}` : ''})`);
    if (logKey !== null && notSent.size < NOT_SENT_MAX) notSent.add(logKey);
  }
  return viaDiscord;
}

// sendFeedAlert for a caller that takes a #pepper post that may have gone (publishDiscord's
// `maybe`) as done and never posts it again: the board token's push (lib/board-token-push.mjs,
// its #pepper half; server.mjs). Its `logKey` is let go then, and the line said, as
// mayHaveGone does for the alerts that go through sendAlert (Ultron's 12-17 L2 on board
// d89ab36f): sendFeedAlert had put the key in the "not sent" set, so the next sure failure
// of that alert (the next removal's push, say) logged nothing. Answers sendFeedAlert's own
// result, `maybe` included.
export async function sendFeedAlertOnce(opts) {
  const viaDiscord = await sendFeedAlert(opts);
  if (viaDiscord?.sent !== true) mayHaveGone({ discord: viaDiscord }, opts);
  return viaDiscord;
}

// The notifier's alert for one entry of lib/push-alerts.mjs's pushableFrom: its title,
// its message, its ntfy title (`ntfyTitle`, one of lib/ntfy-note.mjs's) and its feed
// (#jarvis for a limit's full line).
//
// The notifier tries an alert that was not sent again at every pass (five minutes), for
// as long as the alert is raised. Two things the day-limited alerts learned in §106 hold
// here too (board 8481d564):
// - A #pepper post that may have gone (the poster failed after the request was out:
//   publishDiscord's `maybe`) counts as sent, said in the log once, so it is not posted
//   again every five minutes while ntfy is down too, and its log key is let go as for any
//   send that worked (board 96a87bdb). Only that case: a sure failure is answered not
//   sent, and the next pass tries it again.
// - Its "not sent" line (sendFeedAlert) is said once for the entry until a send of it
//   works (`logKey`: the entry's alert keys), not at every pass. These keys are the
//   notifier's own (`notSent`, apart from the three retried alerts' set, so a long outage
//   of many alerts never fills theirs), and one not tried for NOTIFIER_FORGET_MS is
//   forgotten: an alert that cleared before any send worked would else hold its place
//   for good. A pass tries every raised alert that was not sent, so a key not tried for an
//   hour is one whose alert is gone; if it comes back, its line is said again.
// `clock` and `tried` (key -> the last try) are for tests.
//
// Its device copy is left out (sendAlert's `covered`) when the entry says its own push
// reached the devices (`entry.covered`, collectors/notifier.mjs: a limit warning), or when
// `covered(entry)` does (lib/alert-covered.mjs: sessions waiting on cards already pushed).
//
// An entry that is to ring nobody (`quiet`, lib/push-alerts.mjs: a session's line) goes to its
// feed alone: no ntfy, which rings a phone too, and no device copy (entrySender covers it).
export const NOTIFIER_FORGET_MS = 60 * 60 * 1000;
const NOTIFIER_NOT_SENT = new Set();
const NOTIFIER_TRIED = new Map();
const entryLogKey = keys => (Array.isArray(keys) && keys.length > 0 && keys.every(k => typeof k === 'string')
  ? `notifier:${[...keys].sort().join('\n')}` : null);
export const entryAlert = ({ topic, send = sendAlert, logError = console.error, clock = () => Date.now(), notSent = NOTIFIER_NOT_SENT, tried = NOTIFIER_TRIED, covered = () => false }) => async entry => {
  const now = clock();
  for (const [key, at] of tried) if (!(now - at < NOTIFIER_FORGET_MS)) { tried.delete(key); notSent.delete(key); }
  const logKey = entryLogKey(entry?.keys);
  if (logKey !== null) tried.set(logKey, now);
  const result = await send({ topic: entry.quiet === true ? null : topic, title: entry.title, message: entry.message, ntfyTitle: typeof entry.ntfyTitle === 'string' ? entry.ntfyTitle : null, feed: entry.feed, logError, logKey, notSent, covered: () => entry.covered === true || covered(entry) === true, ...(entry.priority === 'low' ? { priority: 'low' } : {}), ...(entry.devices ? { counter: null } : {}) }); // (a limit line is counted by its sender)
  if (!result?.sent && mayHaveGone(result, { feed: entry.feed, logError, logKey, notSent })) return { ...result, sent: true, maybe: true };
  return result;
};

// An ack's notice (lib/acks.mjs, ackNotice: `{ message, ntfyTitle, priority }`) goes
// out in two halves, each through its own limit (lib/ack-notice-limit.mjs): the details
// to #pepper, titled like an alert, and the fixed words for its ntfy title to ntfy. A
// post that fails is logged with its reason, which never holds the message or the topic.
// ntfy with no topic is a normal state (getTopic), so that one is not logged.
export async function sendAckPepper(notice, { discord = publishDiscord, logError = console.error } = {}) {
  const result = await discord({ title: 'JarvisOS', message: notice.message });
  if (!result.sent) logError(`ack: the #pepper notice was not sent (${result.skipped === true ? 'Discord is switched off; it is kept in the feed' : result.reason ?? 'unknown'})`);
  return result;
}

export async function sendAckNtfy({ ntfyTitle, priority }, { topic = getTopic, ntfy = publish, logError = console.error, label = 'ack' } = {}) {
  const result = await ntfy({ topic: await topic(), ntfyTitle, priority });
  if (!result.sent && result.reason !== 'no topic configured') logError(`${label}: the ntfy notice was not sent (${result.reason ?? 'unknown'})`);
  return result;
}
