import { basename, isAbsolute } from 'node:path';
import { taskLine as plainLine } from './agent-work.mjs';
import { cronOrder } from './parse-launchd.mjs';

// The health strip on the Orbit page (Orbit plan, Phase 2): a Jobs chip with
// the scheduled jobs' verdicts from job-status, and one chip per always-on
// service. This file holds the pure parts: the config block, parsing what
// job-status, ps and `launchctl print` say, and building what the page gets.
// The page gets an allowlist of the fields it shows, built field by field here:
// no launchd label, path, command line or process id reaches it. The process
// side is collectors/health.mjs.

const HOUR = 3600 * 1000;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v, max) => (typeof v === 'string' && v.trim() !== '' && v.length <= max ? v.trim() : null);
const finite = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// A launchd label that may be handed to launchctl as one argument.
export const LAUNCHD_LABEL = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
// A session's name as `claude -n <name>` takes it. It is matched against ps's
// output, which joins the arguments with spaces, so it may hold none.
const SESSION_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const KINDS = ['session', 'self', 'launchd', 'pi'];

// The block in config.json (gitignored: the real labels and paths live there):
//
//   "health": {
//     "jobStatus": "/absolute/path/to/job-status",
//     "services": [
//       { "kind": "session", "name": "Lead", "session": "Lead", "launcher": "com.example.lead" },
//       { "kind": "self", "name": "Control Room", "label": "com.example.control-room" },
//       { "kind": "launchd", "name": "Tunnel", "label": "com.example.tunnel" },
//       { "kind": "pi", "name": "Pi", "stateFile": "/abs/…/watch.state", "log": "/abs/…/watch.log",
//         "watchJob": "com.example.pi-watch" }
//     ]
//   }
//
// Every service may carry an `about` line for its details. The chips follow the
// list's order, after Jobs. A bad entry is left out and described in
// `problems`, which the server logs once at startup.
export function readHealthConfig(config) {
  const problems = [];
  const out = { jobStatus: null, services: [], problems };
  const raw = config?.health;
  if (raw === undefined) return out;
  if (!isObject(raw)) {
    problems.push('health is not an object');
    return out;
  }
  if (raw.jobStatus !== undefined) {
    if (typeof raw.jobStatus === 'string' && isAbsolute(raw.jobStatus)) out.jobStatus = raw.jobStatus;
    else problems.push('health.jobStatus must be an absolute path');
  }
  if (raw.services !== undefined && !Array.isArray(raw.services)) problems.push('health.services is not a list');

  const names = new Set();
  const once = new Set();
  (Array.isArray(raw.services) ? raw.services : []).forEach((s, i) => {
    const where = `health.services[${i}]`;
    const name = text(s?.name, 40);
    if (!name) return problems.push(`${where} has no name`);
    if (names.has(name)) return problems.push(`${where}: ${JSON.stringify(name)} is listed twice`);
    if (!KINDS.includes(s.kind)) return problems.push(`${where}: kind must be one of ${KINDS.join(', ')}`);
    if (s.kind !== 'launchd' && once.has(s.kind)) return problems.push(`${where}: only one ${s.kind} service`);
    const label = key => (typeof s[key] === 'string' && LAUNCHD_LABEL.test(s[key]) ? s[key] : null);
    const path = key => (typeof s[key] === 'string' && isAbsolute(s[key]) ? s[key] : null);
    const about = text(s.about, 120);
    if (s.about !== undefined && !about) problems.push(`${where}: about must be a line of at most 120 characters`);
    const service = { key: `${s.kind}:${name}`, kind: s.kind, name, about };

    if (s.kind === 'session') {
      if (typeof s.session !== 'string' || !SESSION_NAME.test(s.session)) return problems.push(`${where}: session must be a name with no spaces`);
      service.session = s.session;
      service.launcher = label('launcher');
      if (s.launcher !== undefined && !service.launcher) problems.push(`${where}: launcher is not a launchd label`);
    } else if (s.kind === 'self' || s.kind === 'launchd') {
      service.label = label('label');
      if (!service.label) return problems.push(`${where}: label is not a launchd label`);
    } else {
      service.stateFile = path('stateFile');
      service.log = path('log');
      service.watchJob = label('watchJob');
      if (!service.stateFile || !service.log || !service.watchJob) {
        return problems.push(`${where}: stateFile and log must be absolute paths, and watchJob a launchd label`);
      }
    }
    names.add(name);
    once.add(s.kind);
    out.services.push(service);
  });
  return out;
}

// The labels a service chip speaks for, which the Jobs chip leaves out. The Pi
// watch is a scheduled job like any other and stays in Jobs.
export function claimedLabels(settings) {
  const out = new Set();
  for (const s of settings?.services ?? []) {
    if (s.label) out.add(s.label);
    if (s.launcher) out.add(s.launcher);
  }
  return out;
}

// ---- job-status --json --only jobs ----

const MAX_JOBS = 200;

// Its JSON, down to the fields used here. Anything else it says (an `error`
// field, a future addition) is dropped. Throws when the whole answer is
// unusable: not JSON, no list, no time, or the one entry it gives when the
// LaunchAgents folder itself can't be listed.
export function parseJobStatus(raw) {
  let d;
  try { d = JSON.parse(raw); } catch { throw new Error('job-status printed something other than JSON'); }
  if (!isObject(d) || !Array.isArray(d.jobs)) throw new Error('job-status gave no list of jobs');
  const generatedAt = Date.parse(d.generated_at);
  if (!Number.isFinite(generatedAt)) throw new Error('job-status gave no time');
  const jobs = [];
  for (const j of d.jobs.slice(0, MAX_JOBS)) {
    if (!isObject(j)) continue;
    if (j.label === null) throw new Error(`job-status: ${plainLine(j.reason) ?? 'the jobs could not be listed'}`);
    if (typeof j.label !== 'string' || !LAUNCHD_LABEL.test(j.label)) continue;
    jobs.push({
      label: j.label,
      state: plainLine(j.state)?.slice(0, 40) ?? null,
      lastExit: Number.isInteger(j.last_exit) ? j.last_exit : null,
      // How many times launchd has started it since it was loaded; null from a job-status
      // that doesn't say (board 2863300e).
      runs: Number.isSafeInteger(j.runs) && j.runs >= 0 ? j.runs : null,
      logAgeHours: finite(j.log_age_hours),
      maxAgeHours: finite(j.max_age_hours),
      ok: j.ok === true,
      reason: plainLine(j.reason)
    });
  }
  return { generatedAt, jobs };
}

// The number of a job's last run that ended, whatever made it read as failed: 0 when none has
// since it was loaded, NOT_LOADED when it isn't, null when launchd gave no count. launchd
// counts a run as it starts, and `last_exit` is the last run's that ended: while one is going,
// that is the run before it, so a failure is not a new one the moment the next run starts. A
// job red for its log's age, or whose run a signal ended, has no exit code to tell its runs
// apart by, so it needs the number most (board 66075dc2). Counts begin again when the job is
// loaded again (a login, a bootout and bootstrap), so the same number is not proof of the same
// run; another number above 0 is proof of another (lib/findings.mjs, compareFailure).
export const NOT_LOADED = -1;
export function failedRunOf(entry) {
  if (entry?.state === 'not loaded') return NOT_LOADED;
  if (!Number.isSafeInteger(entry?.runs)) return null;
  return Math.max(0, entry.state === 'running' ? entry.runs - 1 : entry.runs);
}

// One job's verdict. A job that is OK but has never exited and never written
// its log hasn't had its first run, which is not a failure. `lastRunAt` is when
// its log was last written, which is when it last ran as far as anyone can tell.
const writtenAt = (entry, generatedAt) => (entry.logAgeHours !== null && Number.isFinite(generatedAt)
  ? Math.round(generatedAt - entry.logAgeHours * HOUR)
  : null);
export function jobVerdict(entry, generatedAt) {
  const lastRunAt = writtenAt(entry, generatedAt);
  if (entry.held === true) return { state: 'held', reason: HELD_REASON, lastRunAt };
  if (!entry.ok) return { state: 'failed', reason: entry.reason ?? 'not OK, with no reason given', lastRunAt };
  const neverRan = entry.lastExit === null && entry.logAgeHours === null;
  return { state: neverRan ? 'new' : 'ok', reason: null, lastRunAt };
}

// ---- a job that is running now ----
//
// launchd gives the last exit code of the run that ENDED, so while a job runs its code is the
// run before's, but its log is already this run's. Read together in the middle of a run, an old
// failure looked like a new one at this minute: an event went out for a job that then ended
// clean, and the owner's acknowledgement, matched by that time, no longer held. The watch keeps
// each job's last failure by its run number (failedRunOf) and, while the next run goes, says
// which failure the exit code is of:
//   the same number   that failure, from the time it had (`failedAt`): nothing new, and an
//                     acknowledgement goes on holding;
//   another number,   a run ended with it since the last look: a new failure, told at once,
//   or none failed    though the next run is already going;
//   none on record    this server started in the middle of the run, so nobody can say whether
//                     that failure is new: `held`, no failure until the run has ended.
// Neither lasts past STILL_RUNNING_MS from the first look that saw the run going. Then the job
// is failed, as of that long after that look, in words that say it is still running. Never as of the look
// itself: a job that runs every few minutes is seen going within the five minutes in which two times
// count as one failure (lib/acks.mjs, SINCE_TOLERANCE_MS), so an acknowledgement of the old one
// would cover it. In memory only: a restart of this server begins the time again.
// A job red for its log's age, alone or as well, is never held.
//
// Two readings prove nothing by themselves, so neither makes a failure new:
//   no run number        launchd gave none this time, or had none before: what is known stays;
//   another state        neither "running" nor "not running": launchd may be starting the next run
//                        and have counted it already. The failure known stays for that one look, unless
//                        the number is two or more on; the same at the next look counts as it reads.
export const STILL_RUNNING_MS = 2 * HOUR;
export const HELD_REASON = 'running now; the run before it failed';
const LONG_WORDS = `still running after ${STILL_RUNNING_MS / HOUR} h`;
const NOT_FAILED = 'none';
const EXIT_ONLY = /^last exit code -?\d+$/;
export function createRunWatch() {
  // label -> { run, since, from, between }: `since` undefined is a failure of no known time, and
  // `between` says that the last look found another state.
  const seen = new Map();
  function one(e, generatedAt, at) {
    if (e.ok || e.lastExit === null || e.lastExit === 0) {
      // With no state launchd said nothing this time: what was known stays.
      if (e.state !== null) seen.set(e.label, { run: NOT_FAILED, from: null });
      return e;
    }
    const run = failedRunOf(e), was = seen.get(e.label);
    if (e.state === 'not running') {
      seen.set(e.label, { run, since: writtenAt(e, generatedAt), from: null });
      return e;
    }
    if (e.state !== 'running') {
      if (was === undefined || was.run === NOT_FAILED || was.since === undefined || was.between || (run !== null && was.run !== null && run > was.run + 1)) return e;
      seen.set(e.label, { ...was, between: true });
      return { ...e, runs: was.run, failedAt: was.since };
    }
    const another = was !== undefined && (was.run === NOT_FAILED || (run !== null && was.run !== null && was.run !== run));
    const m = was === undefined ? { run, since: undefined, from: at }
      : another ? { run, since: writtenAt(e, generatedAt), from: at }
        : { run: was.run ?? run, since: was.since, from: was.from ?? at };
    seen.set(e.label, m);
    if (at - m.from >= STILL_RUNNING_MS) return { ...e, failedAt: m.from + STILL_RUNNING_MS, long: true, reason: `${e.reason ?? 'not OK'}; ${LONG_WORDS}` };
    if (m.since !== undefined) return { ...e, failedAt: m.since };
    return EXIT_ONLY.test(e.reason ?? '') ? { ...e, held: true } : e;
  }
  return { settle: (jobs, generatedAt, at) => jobs.map(e => one(e, generatedAt, at)) };
}
// When a crons row's failure began, for whatever tells one failure from the next (the alert, an
// acknowledgement, the count of failed runs): `lastRunAt` unless the job is running now.
export const failedSince = c => (c !== null && typeof c === 'object' && Object.hasOwn(c, 'failedAt') ? c.failedAt : c?.lastRunAt);

// job-status's log-age clause (jarvis/status.py, _job), when it is the whole reason.
const LOG_AGE_ONLY = /^log last written \d+(?:\.\d+)? h ago, more than the \d+(?:\.\d+)? h expected$/;

// A failure whose only fault is the log's age (self-healing loop 1): job-status says
// not OK, launchd's last exit was 0, the job is loaded, and the reason is the log-age
// clause and nothing else. Any second fault ("; ...") or another reason is not this.
export function staleLogOnly(entry) {
  return entry?.ok === false && entry.lastExit === 0 &&
    typeof entry.state === 'string' && entry.state !== 'not loaded' &&
    Number.isFinite(entry.logAgeHours) && Number.isFinite(entry.maxAgeHours) && entry.logAgeHours > entry.maxAgeHours &&
    typeof entry.reason === 'string' && LOG_AGE_ONLY.test(entry.reason);
}

// The crons panel's short word for a failed job, which the mod shows as it
// always has.
function failedWord(entry) {
  if (entry.long === true) return `S${LONG_WORDS.slice(1)} · the run before failed (${entry.lastExit})`;
  if (entry.lastExit !== null && entry.lastExit !== 0) return `Failed · ${entry.lastExit}`;
  if (entry.state === 'not loaded') return 'Not loaded';
  if (entry.logAgeHours !== null && entry.maxAgeHours !== null && entry.logAgeHours > entry.maxAgeHours) {
    return `Overdue · log ${Math.round(entry.logAgeHours)} h old`;
  }
  return 'Failed';
}

// How long an answer stands in for launchd's own verdict: three polls. After
// that, the crons panel falls back to `launchctl list`, as before Phase 2.
export const ANSWER_FRESH_MS = 3 * 60 * 1000;

// One verdict everywhere (Orbit plan, Phase 2): the crons panel keeps its shape
// for the mod and the alerts, but a job that job-status
// knows takes its verdict from there, plus `lastRunAt` for the Scheduled lane.
export function overlayCrons(crons, answer, now) {
  if (!Array.isArray(crons) || !answer || !(now - answer.receivedAt <= ANSWER_FRESH_MS)) return crons;
  const byLabel = new Map(answer.jobs.map(j => [j.label, j]));
  return crons.map(c => {
    const entry = byLabel.get(c?.label);
    if (!entry) return c;
    const v = jobVerdict(entry, answer.generatedAt);
    // `quiet` is the state every reader takes as neither failed nor known to be OK.
    const state = v.state === 'new' ? 'never' : v.state === 'held' ? 'quiet' : v.state;
    const last = state === 'failed' ? failedWord(entry) : state === 'never' ? 'Not yet run' : state === 'quiet' ? 'Running' : 'OK';
    const exit = state === 'failed' && Number.isInteger(entry.lastExit) && entry.lastExit !== 0 ? entry.lastExit : null;
    // The same number on both kinds of row: `failedRun` goes on to the alert, `endedRun` tells
    // "that failure is over" from a next run that has only started (board d6cc41df).
    const run = state === 'never' ? null : failedRunOf(entry);
    // `lastExit` is launchd's as job-status gave it, null included: a job that reads as OK with
    // none was loaded again, or a signal ended its newest run (lib/findings.mjs, subjectReads).
    const out = { ...c, ok: state !== 'failed', state, last, exit, lastExit: entry.lastExit, lastRunAt: v.lastRunAt, ...(run === null ? {} : { [state === 'failed' ? 'failedRun' : 'endedRun']: run }) };
    if (state === 'failed' && Object.hasOwn(entry, 'failedAt')) out.failedAt = entry.failedAt;
    // The two ways a running job reads apart from the rest: past the two hours (the event's words,
    // and no failed run to count), and held (the page's and the brief's words).
    if (state === 'failed' && entry.long === true) out.stillRunning = true;
    if (v.state === 'held') out.held = true;
    // For the heal runner (lib/heal-runner.mjs), which may find it only quiet, and for
    // how long (its quiet ceiling is 4 times this allowance: lib/heal.mjs).
    if (state === 'failed' && staleLogOnly(entry)) {
      out.staleLog = true;
      out.maxAgeHours = entry.maxAgeHours;
    }
    return out;
  }).sort(cronOrder);
}

// A job's name on the page: config's, or the label's last part. The health panel
// sends no label; an acknowledgement (lib/acks.mjs) finds the row by this name.
export const jobDisplayName = (label, jobNames = {}) => jobNames?.[label]?.name ?? (label.split('.').pop() || label);

// The Jobs chip: every job job-status reports that no service chip speaks for.
// Failed first, then in job-status's own order (by label), so related jobs
// stay together. `status` is ok, unset (no path in config) or error. `quietOf(label,
// since)` is the heal runner's: a failed job it found ran clean reads `quiet`.
export const QUIET_REASON = 'its log is old, but launchd shows it ran clean';
export function buildJobs({ settings, answer, error = null, crons = [], jobNames = {}, quietOf = () => null }) {
  if (!settings?.jobStatus) return { status: 'unset', error: null, list: [] };
  if (!answer) return { status: 'error', error: error ?? 'no answer yet', list: [] };
  const claimed = claimedLabels(settings);
  const schedules = new Map((Array.isArray(crons) ? crons : []).map(c => [c?.label, c?.schedule]));
  const list = answer.jobs.filter(j => !claimed.has(j.label)).map(j => {
    const v = jobVerdict(j, answer.generatedAt);
    const quiet = v.state === 'failed' && staleLogOnly(j) && quietOf(j.label, v.lastRunAt);
    return {
      name: jobDisplayName(j.label, jobNames),
      schedule: typeof schedules.get(j.label) === 'string' ? schedules.get(j.label) : null,
      state: quiet || v.state === 'held' ? 'quiet' : v.state,
      reason: quiet ? QUIET_REASON : v.reason
    };
  });
  const failedFirst = list.map((j, i) => [j, i]).sort((a, b) =>
    (a[0].state === 'failed' ? 0 : 1) - (b[0].state === 'failed' ? 0 : 1) || a[1] - b[1]);
  return { status: 'ok', error: null, list: failedFirst.map(([j]) => j) };
}

// ---- launchctl print, for this server's own job ----

const PRINTED = /^\t(state|runs|last exit code|last terminating signal) = (.*)$/gm;
const leadingInt = v => {
  const m = /^-?\d+/.exec(String(v ?? '').trim());
  return m ? Number(m[0]) : null;
};

// Only top-level lines (one tab in) count; nested blocks have state lines of
// their own. The rest of the output, which includes the job's environment, is
// never kept. "last exit code = (never exited)" reads as null, and launchctl
// prints a signal line instead of an exit line when a signal ended the job.
export function parseLaunchctlPrint(raw) {
  const found = {};
  for (const m of String(raw ?? '').matchAll(PRINTED)) if (!(m[1] in found)) found[m[1]] = m[2].trim();
  const signal = /:\s*(\d+)\s*$/.exec(found['last terminating signal'] ?? '');
  return {
    state: found.state ?? null,
    runs: leadingInt(found.runs),
    lastExit: leadingInt(found['last exit code']),
    lastSignal: signal ? Number(signal[1]) : null
  };
}

// launchd's pid for a running job ("\tpid = 4242", top level only), or null.
export function parseLaunchdPid(raw) {
  const m = /^\tpid = (\d{1,9})\s*$/m.exec(String(raw ?? ''));
  return m ? Number(m[1]) : null;
}

const SIGNALS = { 1: 'Hangup', 2: 'Interrupt', 3: 'Quit', 6: 'Abort', 9: 'Killed', 10: 'Bus error', 11: 'Segmentation fault', 13: 'Broken pipe', 15: 'Terminated' };

// How the previous run of this server ended: a signal (a restart by hand sends
// 15), an exit code (the watchdog exits with 1), or nothing on record.
export function lastStop(printed) {
  if (printed?.lastSignal !== null && printed?.lastSignal !== undefined) {
    return { signal: printed.lastSignal, name: SIGNALS[printed.lastSignal] ?? null };
  }
  if (printed?.lastExit !== null && printed?.lastExit !== undefined) return { exit: printed.lastExit };
  return null;
}

// ---- ps, for the lead agent's session ----

// ps's elapsed time, [[dd-]hh:]mm:ss, in ms.
export function parseEtime(value) {
  const m = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/.exec(String(value ?? '').trim());
  if (!m) return null;
  const [, d = 0, h = 0, min, sec] = m;
  return (((Number(d) * 24 + Number(h)) * 60 + Number(min)) * 60 + Number(sec)) * 1000;
}

// The Claude Code processes started with this session name (`-n <name>`,
// `--name <name>` or `--name=<name>`), from `ps -o pid=,uid=,stat=,etime=,command=`.
// Only `uid`'s own processes count (the user this server runs as), and only live
// ones: a stopped (T) or zombie (Z) process can't be the lead at work, so it is left
// out (the 2026-10-21 security review). Only the count and the oldest one's start
// leave this function. Without a uid to count by, it throws, and the collector then
// reads the lead as unknown rather than down.
export function findSession(raw, name, now, uid) {
  if (!Number.isInteger(uid)) throw new TypeError('findSession needs the uid whose processes count');
  let count = 0;
  let startedAt = null;
  for (const line of String(raw ?? '').split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(\S.*)$/.exec(line);
    if (!m) continue;
    const [, , owner, state, etime, command] = m;
    if (Number(owner) !== uid || /^[TZ]/.test(state)) continue;
    const argv = command.trim().split(/\s+/);
    if (basename(argv[0]) !== 'claude' && !argv[0].includes('/claude/versions/')) continue;
    const named = argv.some((w, i) => i > 0 &&
      (((w === '-n' || w === '--name') && argv[i + 1] === name) || w === `--name=${name}`));
    if (!named) continue;
    count++;
    const age = parseEtime(etime);
    if (age !== null) startedAt = Math.min(startedAt ?? Infinity, Math.round((now - age) / 1000) * 1000);
  }
  return { count, startedAt };
}

// ---- the Pi watch's state file ----

// Its tokens, as the watch's own README defines them, with what each means.
// Only these labels and lines reach the page, never the file's own bytes. `alert` is what an
// alert and the lead's event say after the service's name: every token that has it is a fault.
// `side` marks the words of the second file, `<state file>.faults` (parsePiFaults): what can be
// wrong whatever the state word is. In the state file they are no known word.
export const PI_TOKENS = {
  UP: { state: 'up', label: 'up', line: 'Every check passed.' },
  DOWN: { state: 'down', label: 'down', line: 'No answer on the LAN or the tailnet. A planned poweroff looks the same.', alert: "doesn't answer the mini" },
  DEGRADED: { state: 'down', label: 'degraded', line: "Up, but its disk array or systemd isn't healthy.", alert: "is up, but its disks or its services aren't healthy" },
  KUMA_DOWN: { state: 'warning', label: 'Kuma down', line: "Up, but Uptime Kuma doesn't answer, so the Pi's own monitoring is blind.", alert: "is up, but its own monitoring doesn't answer" },
  NO_SSH: { state: 'warning', label: 'no SSH', line: "Up, but the SSH health probe failed, so the mirror's state is unknown.", alert: "is up, but the mini can't check inside it" },
  TM_STALE: { state: 'warning', label: 'backup late', line: "Up and healthy, but the mini hasn't written a Time Machine backup in 48 h.", alert: 'is up, but has no Mac backup from the last 48 hours' },
  SAFETY_OFF: { side: true, label: 'safety job off', line: 'A job that protects the files on its disks is switched off.', alert: 'has a safety job that is switched off' },
  SHARE_GONE: { side: true, label: 'share not mounted', line: "A shared folder of its isn't mounted on the mini.", alert: "has a shared folder that isn't mounted on the mini" },
  CHECK_LATE: { side: true, label: 'disk check late', line: 'Its monthly disk check is overdue.', alert: 'is overdue for its monthly disk check' },
  DISK_LOST: { side: true, label: 'disk lost', line: 'A disk is missing from its mirror.', alert: 'has lost a disk from its mirror' }
};
export const PI_SIDE_WORDS = Object.freeze(Object.keys(PI_TOKENS).filter(t => PI_TOKENS[t].side));
const isPiFault = token => typeof token === 'string' && Object.hasOwn(PI_TOKENS, token) && PI_TOKENS[token].alert !== undefined;

// A service's alert key. The Pi's ends in its fault, so that another fault is another alert, as
// it is to the watch itself: a late backup must not hide that the Pi went down after it.
export const serviceAlertKey = s => `service:${s?.key}${isPiFault(s?.fault) ? `:${s.fault}` : ''}`;
// What such a key says of the Pi, `{ name, fault }`, or null for any other key. The fault is a
// word of the table above; the name is for the caller to check against config.
export function piFaultOf(key) {
  const m = /^service:pi:(.+):([A-Z_]+)$/.exec(String(key));
  return m && isPiFault(m[2]) ? { name: m[1], fault: m[2] } : null;
}

// The second file: a line `WORD <seconds>` for each side fault there is now and since when, then
// `END`. Returns { faults: [{ fault, began }], whole }, or null for a file with no END, which was
// cut off. `whole` is false when a line is anything but a known word and a time: the known ones
// still count, but the file is then no all-clear for the rest.
const SIDE_LINE = /^([A-Z_]{1,24}) (\d{10})$/;
export function parsePiFaults(raw) {
  const lines = typeof raw === 'string' ? raw.split('\n') : [];
  if (lines.pop() !== 'END') return null;
  const found = new Map();
  let whole = true;
  for (const line of lines) {
    const m = SIDE_LINE.exec(line);
    if (m && PI_SIDE_WORDS.includes(m[1]) && !found.has(m[1])) found.set(m[1], Number(m[2]) * 1000);
    else whole = false;
  }
  return { faults: [...found].map(([fault, began]) => ({ fault, began })), whole };
}

// Every fault a Pi's view holds, `{ fault, downSince, key }`: its state word's and the side ones.
const allPiFaults = s => (s?.kind !== 'pi' ? [] : [{ fault: s.fault, downSince: s.downSince }, ...(Array.isArray(s.also) ? s.also : [])])
  .filter(f => isPiFault(f?.fault)).map(f => ({ fault: f.fault, downSince: f.downSince, key: serviceAlertKey({ key: s.key, fault: f.fault }) }));
// Those to tell of. A disk lost from the mirror makes the state word DEGRADED by itself, so a
// DEGRADED that began with the loss, or after it, is that loss and not a second fault.
const SAME_LOSS_MS = 5 * 60 * 1000;
export function piFaults(s) {
  const all = allPiFaults(s);
  const disk = all.find(f => f.fault === 'DISK_LOST');
  return all.filter(f => !(disk && f.fault === 'DEGRADED' && f.downSince >= disk.downSince - SAME_LOSS_MS));
}
// The keys of faults that raise no alert now and yet are not over: too young (`minMs`), told of
// as the lost disk, or in a second file that couldn't be read whole.
export function piHeldKeys(s, now, minMs) {
  const raised = new Set(piFaults(s).filter(f => now - f.downSince >= minMs).map(f => f.key));
  const unread = s?.kind === 'pi' && s.alsoRead === false ? PI_SIDE_WORDS.map(fault => serviceAlertKey({ key: s.key, fault })) : [];
  return [...new Set([...allPiFaults(s).map(f => f.key), ...unread])].filter(k => !raised.has(k));
}
// How the Pi reads now for one fault: 'bad' (it is there, or can't be told for the state word),
// 'ok', or null when the second file, which alone says it, wasn't read whole.
export function piReads(s, fault) {
  if (allPiFaults(s).some(f => f.fault === fault)) return 'bad';
  if (PI_TOKENS[fault]?.side) return s.alsoRead === true ? 'ok' : null;
  return s.state === 'up' || (s.state === 'warning' && !s.fault) ? 'ok' : 'bad';
}
// The keys of the faults that are over, for the minutes after a start (push-alerts.mjs, servicesUp). DOWN is, too, when
// the state word is now another fault, since each of those says that the Pi is up. Of the other words none says that of
// the rest: the file holds only one, so a worse fault may stand in front of one that is still there.
const answers = s => isPiFault(s.fault) && s.fault !== 'DOWN';
export const piOverKeys = s => Object.keys(PI_TOKENS).filter(f => isPiFault(f) && (piReads(s, f) === 'ok' || (f === 'DOWN' && answers(s)))).map(fault => serviceAlertKey({ key: s.key, fault }));

// The watch counts only while its log is at most 15 minutes old, three of its
// 5-minute runs (the contract's fallback when job-status doesn't answer).
export const PI_LOG_FRESH_MS = 15 * 60 * 1000;

// ---- the services, as the page gets them ----

// `found` is findSession's answer, or null when ps couldn't be run.
export function sessionView(service, found, launcherEntry) {
  const state = !found ? 'unknown' : found.count > 0 ? 'up' : 'down';
  return {
    key: service.key, kind: 'session', name: service.name, about: service.about,
    state,
    startedAt: found?.count > 0 ? found.startedAt : null,
    count: found ? found.count : null,
    launcher: launcherEntry ? { state: launcherEntry.state, lastExit: launcherEntry.lastExit } : null
  };
}

export function selfView(service, startedAt, printed) {
  return {
    key: service.key, kind: 'self', name: service.name, about: service.about,
    state: 'up',
    startedAt,
    runs: printed?.runs ?? null,
    lastStop: printed ? lastStop(printed) : null
  };
}

// A KeepAlive job is judged by launchd's state alone: running or not. That
// proves the process, not that it does its job, so the chip says "running".
export function launchdView(service, entry, unanswered) {
  let state, reason = null;
  if (unanswered) [state, reason] = ['unknown', unanswered];
  else if (!entry) [state, reason] = ['unknown', 'job-status does not list it'];
  else if (entry.state === 'running') state = 'running';
  else if (entry.state) state = 'down';
  else [state, reason] = ['unknown', entry.reason ?? 'launchd gave no state'];
  return {
    key: service.key, kind: 'launchd', name: service.name, about: service.about,
    state, launchd: entry?.state ?? null, reason
  };
}

// `reading` is { token, writtenAt, side, fresh, checkedAt, why } from the collector: `writtenAt`
// when the state file was written, `side` parsePiFaults' answer, or null when it wasn't read.
export function piView(service, reading) {
  const word = Object.hasOwn(PI_TOKENS, reading?.token ?? '') ? PI_TOKENS[reading.token] : null;
  const known = word?.side ? null : word;
  const side = reading?.fresh ? reading.side ?? null : null;
  const also = side?.faults ?? [];
  let state, why = reading?.why ?? null;
  if (!known) [state, why] = ['unknown', why ?? "the watch's state file holds no known state"];
  else if (!reading.fresh) state = 'unknown';
  else state = known.state;
  const shown = [...(known && reading.fresh ? [known] : []), ...(state === 'unknown' ? [] : also.map(f => PI_TOKENS[f.fault]))];
  // Up, and yet with a side fault: not "Every check passed".
  if (state === 'up' && also.length > 0) { state = 'warning'; shown.shift(); }
  return {
    key: service.key, kind: 'pi', name: service.name, about: service.about,
    state,
    label: shown.length > 1 ? `${shown.length} faults` : shown[0]?.label ?? null,
    line: shown.length > 0 ? shown.map(w => w.line).join(' ') : null,
    // Its token when that is a fault, and only while the watch itself is running.
    fault: known && reading.fresh && isPiFault(reading.token) ? reading.token : null,
    // When the watch wrote that word, for stampDown, which takes it off again.
    began: reading?.writtenAt ?? null,
    also,
    alsoRead: side?.whole === true,
    checkedAt: reading?.checkedAt ?? null,
    why: state === 'unknown' ? why : null
  };
}

// When each service was first seen down, kept from pass to pass. Unknown
// keeps what was there, since it says nothing either way; anything else clears it.
// The Pi's faults are each timed by themselves, a warning's too, and by the watch's own files
// (`began`), so a fault keeps its start when this server starts again, and with it the
// acknowledgement and the Go ahead. A time ahead of the clock is no time: taken as now, it would
// move on with every pass, and the fault would never be five minutes old.
export function stampDown(views, previous, now) {
  const next = new Map();
  const stamp = (key, began = null) => {
    next.set(key, Number.isFinite(began) && began > 0 && began <= now ? began : previous.get(key) ?? now);
    return next.get(key);
  };
  const out = views.map(({ began, ...v }) => {
    const red = v.state === 'down' || Boolean(v.fault);
    const downSince = red ? stamp(v.fault ? `${v.key}:${v.fault}` : v.key, began) : null;
    const also = v.also?.map(f => ({ fault: f.fault, downSince: stamp(`${v.key}:${f.fault}`, f.began) }));
    for (const [k, since] of previous) {
      if (next.has(k) || (k !== v.key && !(v.kind === 'pi' && k.startsWith(`${v.key}:`)))) continue;
      const side = v.kind === 'pi' && PI_TOKENS[k.slice(v.key.length + 1)]?.side === true;
      if (side ? v.alsoRead !== true : v.state === 'unknown') next.set(k, since);
    }
    return { ...v, downSince, ...(also ? { also } : {}) };
  });
  return { views: out, downSince: next };
}
