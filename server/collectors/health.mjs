import { execFile } from '../lib/child-process.mjs';
import { promisify } from 'node:util';
import { open, stat, access } from 'node:fs/promises';
import { constants } from 'node:fs';
import { PYTHON, pythonArgs, programEnv } from '../lib/program-check.mjs';
import {
  parseJobStatus, overlayCrons, buildJobs, jobVerdict, createRunWatch, parseLaunchctlPrint, findSession,
  sessionView, selfView, launchdView, piView, parsePiFaults, stampDown, PI_LOG_FRESH_MS
} from '../lib/health.mjs';

const exec = promisify(execFile);

// job-status makes one `launchctl print` per job, one after another, each with
// a 10 s timeout of its own, so 19 jobs could take minutes. This bounds the
// whole call (the 2026-10-21 security review); it answers in about 0.1 s.
export const JOB_STATUS_TIMEOUT_MS = 20 * 1000;
// How long the first health pass waits for the crons panel's first pass (board
// 20620d37): the crons pass waits up to job-status's timeout and 5 s for the first
// answer, then reads launchd and runs the heal pass; past this the strip goes out alone.
export const FIRST_CRONS_WAIT_MS = 60 * 1000;

// Settles true once `key` has been through its collector once (data or an error in the
// cache), or false after `timeoutMs`. Polled: it runs only on the first pass after a
// start, for a few seconds at most, and its timers never hold the process open.
export function untilCached(cache, key, { timeoutMs = FIRST_CRONS_WAIT_MS, everyMs = 200, clock = () => Date.now() } = {}) {
  const there = () => { const e = cache?.get?.(key); return Boolean(e) && (e.fetchedAt !== null || e.error !== null); };
  const until = clock() + timeoutMs;
  return new Promise(resolve => {
    const look = () => {
      if (there()) return resolve(true);
      if (clock() >= until) return resolve(false);
      setTimeout(look, everyMs).unref?.();
    };
    look();
  });
}

// What runs, every minute: job-status in its narrow mode (only `launchctl
// print` per job and a read of each plist: no network, Keychain, tmux or
// board), and ps. `launchctl print` for this server's own job runs once, at
// the first pass that gets an answer.
//
// job-status is a Python script, run as `<PYTHON> -I <path> --json --only jobs`
// (PYTHON is the Command Line Tools' python3, never xcrun's shim) with the short environment git-read gets (lib/program-check.mjs),
// and at its time limit it gets SIGKILL, which a script can't ignore (the
// 2026-10-21 security review). job-status captures what its own `launchctl print`
// runs write, so our pipes close when it dies. python3 would report a missing
// script as its own exit code 2, so the path is looked at first and a missing one
// reads as such.
export async function runJobStatus(path, timeout = JOB_STATUS_TIMEOUT_MS, env = programEnv()) {
  await access(path, constants.R_OK);
  const { stdout } = await exec(PYTHON, pythonArgs(path, ['--json', '--only', 'jobs']), {
    timeout, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024, env
  });
  return stdout;
}
// Each process's owner and state come with it, so only this user's live ones
// count as the lead (lib/health.mjs, findSession).
export const runPs = () =>
  exec('/bin/ps', ['-axww', '-o', 'pid=,uid=,stat=,etime=,command='], {
    timeout: 10000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, LC_ALL: 'C' }
  }).then(r => r.stdout);
export const runLaunchctlPrint = label =>
  exec('/bin/launchctl', ['print', `gui/${process.getuid()}/${label}`], { timeout: 10000, maxBuffer: 1024 * 1024 }).then(r => r.stdout);

// The Pi watch's two files: its state file holds one short token, and `.faults` beside it the
// side faults (lib/health.mjs, parsePiFaults). Each is opened without following a symlink or
// waiting on a FIFO, and read only when it is a small regular file. The state file is written only
// when its word changes, so the time of that write is when the fault began, and its age says
// nothing else. The other is written at every run, so an old one is a watch that no longer does.
const STATE_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const MAX_STATE_BYTES = 64;
const MAX_FAULTS_BYTES = 512;
export async function readWatchFile(path, max = MAX_STATE_BYTES) {
  const handle = await open(path, STATE_FLAGS);
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > max) throw new Error('not a small regular file');
    return { text: (await handle.readFile('latin1')).trim(), writtenAt: Math.floor(info.mtimeMs) };
  } finally {
    await handle.close().catch(() => {});
  }
}
const mtimeOf = async path => (await stat(path)).mtimeMs;

// What the page may hear about a failed job-status call: fixed words. An
// error's own text names the path it ran.
function whyFailed(err) {
  if (err?.killed) return `timed out after ${JOB_STATUS_TIMEOUT_MS / 1000} s`;
  if (err?.signal) return `was ended by ${err.signal}`;
  if (err?.code === 'ENOENT') return 'is not at the path in config.json';
  if (err?.code === 'EACCES') return 'is not allowed to run';
  if (err?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return 'printed too much';
  if (Number.isInteger(err?.code)) return `exited with code ${err.code}`;
  // parseJobStatus's own messages, which are fixed text.
  if (err instanceof Error && err.message.startsWith('job-status ')) return err.message.slice('job-status '.length);
  if (err instanceof Error && err.message.startsWith('job-status: ')) return err.message.slice('job-status: '.length);
  return 'could not be run';
}

// The board's write token mode as the panel carries it: one of three states, and for
// `broken` the reason in the module's fixed words (one line, 200 characters at most).
// A view that throws or answers anything else is `unknown`: the strip says so, and the
// health panel goes out all the same.
export const BOARD_TOKEN_STATES = Object.freeze(['off', 'on', 'broken']);
export async function readBoardTokenView(view) {
  try {
    const v = await view();
    if (!BOARD_TOKEN_STATES.includes(v?.state)) return { state: 'unknown' };
    if (v.state !== 'broken') return { state: v.state };
    const why = typeof v.why === 'string' ? v.why.split('\n')[0].slice(0, 200) : '';
    return why ? { state: 'broken', why } : { state: 'broken' };
  } catch {
    return { state: 'unknown' };
  }
}

// The health collector. `overlay` gives the crons panel job-status's verdicts
// (lib/health.mjs, overlayCrons); `collect` builds the `health` panel.
export function createHealth({
  settings,
  jobNames = {},
  cache = null,
  startedAt = Date.now(),
  jobStatus = runJobStatus,
  ps = runPs,
  launchctlPrint = runLaunchctlPrint,
  readWatch = readWatchFile,
  logMtime = mtimeOf,
  log = console.error,
  now = () => Date.now(),
  // Whose processes count as the lead's session: the user this server runs as.
  uid = process.getuid(),
  // The heal runner's quiet marks (lib/heal-runner.mjs, quietOf), for the Jobs list.
  quietOf = () => null,
  // What the first pass waits for before it builds the Jobs list (board 20620d37): the
  // crons panel's first pass. The page marks an acked job by the crons panel's alert, so
  // a strip that went out first showed the acked job as failed, red, until the next
  // request. Null (the tests' default) waits for nothing.
  firstCrons = null,
  // The board's write token mode for the strip (lib/board-token.mjs, `view`; board
  // e5e837ed, L4): resolves to { state: 'off' | 'on' | 'broken', why? }. Asked on every
  // pass, which is also what notices a replaced or removed token file within a minute
  // of the change, with no board write to prompt the look. Null: no `boardToken` key.
  boardToken = null
}) {
  let firstDone = false;
  let answer = null;
  // Which failure a running job's exit code is of (lib/health.mjs, createRunWatch). Every reader
  // of `answer` gets the entries it settled, so the crons panel and the Jobs list agree.
  const runs = createRunWatch();
  // Settled once the first collect has asked job-status, answered or not. The
  // crons collector starts beside it, and its overlay without an answer has no
  // `lastRunAt`, so an acknowledged failure (matched by that time) read as
  // unacknowledged until the next minute's poll: "1 failed" after a restart.
  let markAsked;
  const firstAsk = new Promise(resolve => { markAsked = resolve; });
  let printed = null;
  let downSince = new Map();
  let lastProblem = null;
  let lastSideProblem = null;
  // A failure is logged once, when it starts or changes, not every minute.
  const note = problem => {
    if (problem && problem !== lastProblem) log(`health: ${problem}`);
    lastProblem = problem;
  };

  async function askJobStatus(at) {
    if (!settings.jobStatus) {
      answer = null;
      return null;
    }
    try {
      const said = parseJobStatus(await jobStatus(settings.jobStatus));
      answer = { ...said, jobs: runs.settle(said.jobs, said.generatedAt, at), receivedAt: at };
      note(null);
      return null;
    } catch (err) {
      // No answer this pass is no answer: the Jobs chip says unknown, and the
      // crons panel falls back to launchd's own verdict at once.
      answer = null;
      const why = whyFailed(err);
      // The service log gets the error's first line too, which can name the path.
      const detail = err?.message && !err.message.startsWith('job-status') ? ` (${String(err.message).split('\n')[0].slice(0, 200)})` : '';
      note(`job-status ${why}${detail}`);
      return why;
    }
  }

  // The watch's reading counts only while the watch itself is OK: job-status's
  // verdict on its job when job-status answered, otherwise its log's age alone.
  async function readPi(service, byLabel, at) {
    let token = null;
    let writtenAt = null;
    let why = null;
    try { ({ text: token, writtenAt } = await readWatch(service.stateFile)); } catch { why = "the watch's state file could not be read"; }
    let fresh = false;
    let checkedAt = null;
    if (answer) {
      const entry = byLabel.get(service.watchJob);
      if (!entry) why ??= 'job-status does not list the watch';
      else {
        fresh = entry.ok;
        checkedAt = jobVerdict(entry, answer.generatedAt).lastRunAt;
        if (!fresh) why ??= `the watch is not OK: ${entry.reason ?? 'no reason given'}`;
      }
    } else {
      try {
        checkedAt = Math.round(await logMtime(service.log));
        fresh = at - checkedAt <= PI_LOG_FRESH_MS;
        if (!fresh) why ??= "the watch's log is more than 15 minutes old";
      } catch {
        why ??= "the watch's log could not be read";
      }
    }
    return { token, writtenAt, side: await readSide(service, at), fresh, checkedAt, why };
  }

  // The side faults, or null when the file gives none to go by. No file is a watch from before
  // it, which is no problem; any other trouble is logged once, in fixed words.
  async function readSide(service, at) {
    let side = null;
    let problem = null;
    try {
      const { text, writtenAt } = await readWatch(`${service.stateFile}.faults`, MAX_FAULTS_BYTES);
      if (Math.abs(at - writtenAt) > PI_LOG_FRESH_MS) problem = 'was not written in the last 15 minutes';
      else {
        side = parsePiFaults(text);
        problem = side === null ? 'has no end' : side.whole ? null : 'has a line that is not known here';
      }
    } catch (err) {
      if (err?.code !== 'ENOENT') problem = 'could not be read';
    }
    if (problem && problem !== lastSideProblem) log(`health: the Pi watch's faults file ${problem}`);
    lastSideProblem = problem;
    return side;
  }

  return {
    overlay: (crons, at = now()) => overlayCrons(crons, answer, at),
    whenAsked: () => firstAsk,

    async collect() {
      let at = now();
      const error = await askJobStatus(at);
      markAsked();
      // Only after markAsked: the crons pass waits for that, so waiting first would hang.
      if (!firstDone) {
        firstDone = true;
        if (firstCrons) {
          try { await firstCrons(); } catch { /* the strip goes out as it would have */ }
          at = now();
        }
      }
      const unanswered = !settings.jobStatus ? 'job-status is not set up' : error ? `job-status ${error}` : null;
      const byLabel = new Map((answer?.jobs ?? []).map(j => [j.label, j]));
      const crons = cache?.get('crons', at)?.data;
      const jobs = buildJobs({ settings, answer, error, crons, jobNames, quietOf });

      const views = [];
      for (const service of settings.services) {
        if (service.kind === 'session') {
          let found = null;
          try { found = findSession(await ps(), service.session, at, uid); } catch { found = null; }
          views.push(sessionView(service, found, service.launcher ? byLabel.get(service.launcher) ?? null : null));
        } else if (service.kind === 'self') {
          if (!printed) {
            try { printed = parseLaunchctlPrint(await launchctlPrint(service.label)); } catch { printed = null; }
          }
          views.push(selfView(service, startedAt, printed));
        } else if (service.kind === 'launchd') {
          views.push(launchdView(service, byLabel.get(service.label) ?? null, answer ? null : unanswered));
        } else {
          views.push(piView(service, await readPi(service, byLabel, at)));
        }
      }
      const stamped = stampDown(views, downSince, at);
      downSince = stamped.downSince;
      const token = boardToken ? await readBoardTokenView(boardToken) : null;
      return { jobs, services: stamped.views, ...(token ? { boardToken: token } : {}) };
    }
  };
}
