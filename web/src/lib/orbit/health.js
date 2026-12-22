// The health strip's logic (Orbit plan, Phase 2): the chips under the title and
// the details a chip opens. The server's `health` panel holds the facts
// (server/lib/health.mjs); this turns them into words. Checked by
// web/test/orbit-health.test.js.
import { clock, ago } from './page.js';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const pad = n => String(n).padStart(2, '0');

// A moment as the strip says it: "1:30 PM" today, "Mon 1:30 PM" within six days
// either way (an ack's expiry lies ahead), "10-02 1:30 PM" beyond that.
export function when(ts, now) {
  if (!Number.isFinite(ts)) return '—';
  const d = new Date(ts);
  const today = new Date(now);
  if (d.toDateString() === today.toDateString()) return clock(ts);
  if (Math.abs(now - ts) < 6 * 24 * 3600e3) return `${WEEKDAYS[d.getDay()]} ${clock(ts)}`;
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${clock(ts)}`;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// ---- acknowledgements (server/lib/acks.mjs) ----

// Who acked, as a name: "jeff" is Jeff, "jarvis" is Jarvis, and "local" (a script on
// the server that didn't name itself) is said as such.
export const byName = by => (by === 'local' ? 'a local script' : typeof by === 'string' && by !== '' ? by[0].toUpperCase() + by.slice(1) : 'someone');

// A covered row's words: "acknowledged by Jeff until Fri 6:45 PM · renewed 2 times · mini
// restarted before login". The renewal count (board 3e642a68) is the server's `renewals`:
// how often this same failure has been put off again.
export function ackLine(ack, now) {
  const note = typeof ack?.note === 'string' && ack.note !== '' ? ` · ${ack.note}` : '';
  const n = Number.isSafeInteger(ack?.renewals) && ack.renewals > 0 ? ack.renewals : 0;
  const renewed = n > 0 ? ` · renewed ${n} ${n === 1 ? 'time' : 'times'}` : '';
  return `acknowledged by ${byName(ack?.by)} until ${when(ack?.until, now)}${renewed}${note}`;
}

// A failed job with an active ack still reads `failed`; the server never rewrites
// a verdict. The chip and the rows set it aside instead.
const isAcked = j => j?.state === 'failed' && Boolean(j.ack);

// ---- the chips ----

function jobsChip(jobs) {
  if (jobs?.status === 'unset') return { value: 'not set up', tone: 'idle' };
  if (jobs?.status !== 'ok') return { value: 'unknown', tone: 'idle' };
  const list = Array.isArray(jobs.list) ? jobs.list : [];
  if (list.length === 0) return { value: 'none', tone: 'idle' };
  const failed = list.filter(j => j.state === 'failed' && !j.ack).length;
  const acked = list.filter(isAcked).length;
  // A job a heal loop found ran clean although its log is old (server/lib/heal-runner.mjs).
  const quiet = list.filter(j => j.state === 'quiet').length;
  const ackWord = (acked > 0 ? ` · ${plural(acked, 'ack', 'acks')}` : '') + (quiet > 0 ? ` · ${quiet} quiet` : '');
  if (failed > 0) return { value: `${failed} failed${ackWord}`, tone: 'bad' };
  // Grey, not green: the acked job did fail, and the chip says so without shouting. A
  // quiet one is the same: its log says one thing and launchd another.
  if (acked > 0 || quiet > 0) return { value: `all OK${ackWord}`, tone: 'idle' };
  return { value: 'all OK', tone: 'ok' };
}

// This server can't report itself down, so its chip says what the page
// itself sees: answers coming in, late, or none (`fresh` is page.js's
// freshness()).
function selfChip(fresh) {
  if (fresh?.tone === 'down') return { value: 'no answer', tone: 'bad' };
  if (fresh?.tone === 'stale') return { value: 'not current', tone: 'idle' };
  if (fresh?.tone === 'ok') return { value: 'up', tone: 'ok' };
  return { value: '…', tone: 'idle' };
}

function serviceChipPlain(s, fresh) {
  if (s.kind === 'self') return selfChip(fresh);
  if (s.state === 'unknown') return { value: 'unknown', tone: 'idle' };
  if (s.kind === 'launchd') return s.state === 'running' ? { value: 'running', tone: 'ok' } : { value: 'not running', tone: 'bad' };
  if (s.kind === 'pi') return s.state === 'up' ? { value: s.label ?? 'up', tone: 'ok' } : { value: s.label ?? s.state, tone: 'bad' };
  return s.state === 'up' ? { value: 'up', tone: 'ok' } : { value: 'down', tone: 'bad' };
}

// A down service with an active ack: the same words, set aside in grey.
function serviceChip(s, fresh) {
  const chip = serviceChipPlain(s, fresh);
  return s.ack && chip.tone === 'bad' ? { value: `${chip.value} · acked`, tone: 'idle' } : chip;
}

// ---- the board's write token (server/lib/board-token.mjs) ----

// The chip's key. No service's key can be this: theirs are `<kind>:<name>`.
export const BOARD_TOKEN_KEY = 'board-token';
// The mode in the chip's words. Off is grey, not red: with no token file the board is
// open by choice, as it was before the token. A file that can't be used is red: the
// token was meant to be on.
const BOARD_TOKEN_CHIP = {
  off: { value: 'off', tone: 'idle' },
  on: { value: 'on', tone: 'ok' },
  broken: { value: 'broken', tone: 'bad' },
  unknown: { value: 'unknown', tone: 'idle' }
};
const BOARD_TOKEN_SAYS = {
  off: 'no token file: any program on the server can write the board and acknowledge an alert',
  on: 'a board write needs the token, on the board\'s socket, or the page on a paired device; an acknowledgement needs the page on a paired device',
  unknown: "the server couldn't read the mode"
};
// Null from a server that sends no mode (one older than the chip), or a mode this
// page doesn't know.
const boardTokenChip = token => (typeof token?.state === 'string' && Object.hasOwn(BOARD_TOKEN_CHIP, token.state) ? BOARD_TOKEN_CHIP[token.state] : null);

function boardTokenDetail(token) {
  const chip = boardTokenChip(token);
  if (!chip) return null;
  const broken = token.state === 'broken';
  const why = typeof token.why === 'string' && token.why !== '' ? token.why : 'the server log says why';
  return {
    title: 'Board write token',
    note: broken
      ? 'until the file is fixed or removed, every write on the board\'s socket is refused, with a token or without; only the page on a paired device can write'
      : 'who may write the board and acknowledge alerts',
    rows: [{ name: 'Token file', when: broken ? `can't be used: ${why}` : BOARD_TOKEN_SAYS[token.state], state: chip.value, tone: chip.tone }]
  };
}

// Jobs first, then each service in config's order, then the board's write token when
// the server says its mode. No chips at all from a server older than the strip (no
// `health` panel).
export function healthChips(env, fresh) {
  const data = env?.data;
  if (!data) return [];
  const services = Array.isArray(data.services) ? data.services : [];
  const token = boardTokenChip(data.boardToken);
  return [
    { key: 'jobs', label: 'Jobs', ...jobsChip(data.jobs) },
    ...services.map(s => ({ key: s.key, label: s.name, ...serviceChip(s, fresh) })),
    ...(token ? [{ key: BOARD_TOKEN_KEY, label: 'Board token', ...token }] : [])
  ];
}

// ---- what a chip opens ----

const JOB_STATE = {
  ok: { state: 'OK', tone: 'ok' },
  new: { state: 'not run yet', tone: 'idle' },
  quiet: { state: 'quiet', tone: 'idle' },
  failed: { state: 'failed', tone: 'bad' }
};

function jobsDetail(jobs, now) {
  if (jobs?.status === 'unset') return { title: 'Scheduled jobs', note: 'Not set up: config.json names no job-status.', rows: [] };
  if (jobs?.status !== 'ok') return { title: 'Scheduled jobs', note: `Unknown: job-status ${jobs?.error ?? 'has not answered'}.`, rows: [] };
  const list = Array.isArray(jobs.list) ? jobs.list : [];
  const failed = list.filter(j => j.state === 'failed' && !j.ack).length;
  const acked = list.filter(isAcked).length;
  const fresh = list.filter(j => j.state === 'new').length;
  const quiet = list.filter(j => j.state === 'quiet').length;
  const note = [plural(list.length, 'job', 'jobs')];
  if (failed > 0) note.push(`${failed} failed`);
  if (acked > 0) note.push(`${acked} acknowledged`);
  if (quiet > 0) note.push(`${quiet} quiet`);
  if (fresh > 0) note.push(`${fresh} ${fresh === 1 ? "hasn't had its" : "haven't had their"} first run yet`);
  return {
    title: 'Scheduled jobs',
    note: note.join(' · '),
    rows: list.map(j => {
      const s = JOB_STATE[j.state] ?? JOB_STATE.failed;
      // An acked job: its row in grey, the ack's words, and an Un-ack button
      // (the row's `ack.key` is what the button deletes).
      if (isAcked(j)) return { name: j.name, when: j.schedule ?? 'no schedule', state: ackLine(j.ack, now), tone: 'idle', ack: { key: j.ack.key } };
      return {
        name: j.name,
        when: j.schedule ?? 'no schedule',
        state: j.state === 'failed' && j.reason ? `failed: ${j.reason}` : j.state === 'quiet' && j.reason ? `quiet: ${j.reason}` : s.state,
        tone: s.tone
      };
    })
  };
}

const TONE = { up: 'ok', running: 'ok', down: 'bad', warning: 'bad', unknown: 'idle' };

function sessionRows(s, now) {
  const rows = [];
  if (s.state === 'up') {
    const others = s.count > 1 ? ` · ${s.count} sessions have this name` : '';
    rows.push({ name: 'Session', when: `running since ${when(s.startedAt, now)}${others}`, state: 'up', tone: 'ok' });
  } else if (s.state === 'down') {
    rows.push({ name: 'Session', when: s.downSince ? `none running since ${when(s.downSince, now)}` : 'none running', state: 'down', tone: 'bad' });
  } else {
    rows.push({ name: 'Session', when: "the process list couldn't be read", state: 'unknown', tone: 'idle' });
  }
  if (s.launcher) {
    const exit = Number.isInteger(s.launcher.lastExit) ? ` · exit ${s.launcher.lastExit}` : '';
    rows.push({ name: 'Launcher', when: 'starts the session, then exits', state: `${s.launcher.state ?? 'unknown'}${exit}`, tone: 'idle' });
  }
  return rows;
}

function selfRows(s, fresh, now) {
  const chip = selfChip(fresh);
  const stop = s.lastStop
    ? (Number.isInteger(s.lastStop.signal) ? `signal ${s.lastStop.signal}${s.lastStop.name ? ` (${s.lastStop.name})` : ''}` : `exit ${s.lastStop.exit}`)
    : 'none on record';
  return [
    { name: 'Server', when: `started ${when(s.startedAt, now)}`, state: chip.value, tone: chip.tone },
    { name: 'Restarts', when: 'since launchd loaded it', state: Number.isInteger(s.runs) ? String(Math.max(0, s.runs - 1)) : 'unknown', tone: 'idle' },
    { name: 'Last stop', when: 'how the run before this one ended', state: stop, tone: 'idle' }
  ];
}

function launchdRows(s, now) {
  if (s.state === 'unknown') return [{ name: 'launchd', when: s.reason ?? 'no reading', state: 'unknown', tone: 'idle' }];
  if (s.state === 'running') return [{ name: 'launchd', when: 'its KeepAlive job', state: 'running', tone: 'ok' }];
  const since = s.downSince ? `not running since ${when(s.downSince, now)}` : 'its KeepAlive job';
  return [{ name: 'launchd', when: since, state: s.launchd ?? 'not running', tone: 'bad' }];
}

function piRows(s, now) {
  const checked = Number.isFinite(s.checkedAt) ? `last ran ${ago(now - s.checkedAt)}` : 'no run on record';
  return [
    { name: 'State', when: s.state === 'unknown' ? (s.why ?? 'no reading') : (s.line ?? ''), state: s.label ?? 'unknown', tone: TONE[s.state] ?? 'idle' },
    { name: 'Watch', when: checked, state: s.state === 'unknown' ? 'not current' : 'current', tone: 'idle' }
  ];
}

const NOTES = {
  session: 'judged by its session alone',
  self: "it can't report itself down: the Updated line turns red when it stops answering",
  launchd: "launchd's state proves the process, not the connection",
  pi: 'from the watch, which pages on every change itself'
};

// The details panel for one chip, or null when the key matches none. When the
// panel's own reading is not current, the note says how old it is.
export function healthDetail(env, key, fresh, now) {
  const data = env?.data;
  if (!data || !key) return null;
  const late = env.status === 'stale' && Number.isFinite(env.fetchedAt) ? `Reading from ${ago(now - env.fetchedAt)} · ` : '';
  if (key === 'jobs') {
    const d = jobsDetail(data.jobs, now);
    return { ...d, note: `${late}${d.note}` };
  }
  if (key === BOARD_TOKEN_KEY) {
    const d = boardTokenDetail(data.boardToken);
    return d && { ...d, note: `${late}${d.note}` };
  }
  const s = (Array.isArray(data.services) ? data.services : []).find(x => x.key === key);
  if (!s) return null;
  const rows = s.kind === 'session' ? sessionRows(s, now)
    : s.kind === 'self' ? selfRows(s, fresh, now)
      : s.kind === 'launchd' ? launchdRows(s, now)
        : piRows(s, now);
  // A down service with an active ack gets one more row, with the Un-ack button.
  if (s.ack) rows.push({ name: 'Acknowledged', when: ackLine(s.ack, now), state: 'acked', tone: 'idle', ack: { key: s.ack.key } });
  const note = [s.about, NOTES[s.kind]].filter(Boolean).join(' · ');
  return { title: s.name, note: `${late}${note}`, rows };
}
