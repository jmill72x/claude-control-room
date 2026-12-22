// The health strip's logic (src/lib/orbit/health.js): the chips and what each
// opens. Times are built from local dates, so the tests hold in any time zone.
// Every job, service and name is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { healthChips, healthDetail, when, byName, BOARD_TOKEN_KEY } from '../src/lib/orbit/health.js';

const at = (d, h, min = 0) => new Date(2026, 9, d, h, min).getTime(); // October 2026, local
const NOW = at(21, 15, 0); // Wed 10-21, 3:00 PM
const OK = { tone: 'ok', label: 'Updated just now' };

const jobs = (list, extra = {}) => ({ status: 'ok', error: null, list, ...extra });
const J = (name, state, extra = {}) => ({ name, schedule: 'Every day, 06:00', state, reason: null, ...extra });
const services = [
  { key: 'session:Lead', kind: 'session', name: 'Lead', about: 'its session', state: 'up', startedAt: at(19, 13, 30), count: 1, launcher: { state: 'not running', lastExit: 0 }, downSince: null },
  { key: 'self:Control Room', kind: 'self', name: 'Control Room', about: null, state: 'up', startedAt: at(21, 11, 31), runs: 8, lastStop: { signal: 15, name: 'Terminated' }, downSince: null },
  { key: 'launchd:Tunnel', kind: 'launchd', name: 'Tunnel', about: null, state: 'running', launchd: 'running', reason: null, downSince: null },
  { key: 'pi:NAS', kind: 'pi', name: 'NAS', about: 'the NAS', state: 'up', label: 'up', line: 'Every check passed.', checkedAt: NOW - 120e3, why: null, downSince: null }
];
const env = (data, extra = {}) => ({ data, status: 'ok', fetchedAt: NOW, error: null, ...extra });
const all = env({ jobs: jobs([J('Brief', 'ok'), J('Scan', 'new')]), services });

test('the chips: Jobs first, then each service in order, all well', () => {
  assert.deepEqual(healthChips(all, OK).map(c => [c.key, c.label, c.value, c.tone]), [
    ['jobs', 'Jobs', 'all OK', 'ok'],
    ['session:Lead', 'Lead', 'up', 'ok'],
    ['self:Control Room', 'Control Room', 'up', 'ok'],
    ['launchd:Tunnel', 'Tunnel', 'running', 'ok'],
    ['pi:NAS', 'NAS', 'up', 'ok']
  ]);
});

test('no chips from a server older than the strip, or before its first reading', () => {
  assert.deepEqual(healthChips(undefined, OK), []);
  assert.deepEqual(healthChips({ data: null, status: 'unavailable' }, OK), []);
});

test('the Jobs chip: failures counted, a first run still to come not a failure, and the two unknowns', () => {
  const chip = j => healthChips(env({ jobs: j, services: [] }), OK)[0];
  assert.deepEqual([chip(jobs([J('A', 'failed'), J('B', 'failed'), J('C', 'new')])).value, chip(jobs([J('A', 'failed')])).tone], ['2 failed', 'bad']);
  assert.deepEqual([chip(jobs([J('C', 'new')])).value, chip(jobs([J('C', 'new')])).tone], ['all OK', 'ok']);
  assert.deepEqual([chip({ status: 'unset', list: [] }).value, chip({ status: 'unset', list: [] }).tone], ['not set up', 'idle']);
  assert.deepEqual([chip({ status: 'error', error: 'timed out after 20 s', list: [] }).value, chip({ status: 'error', list: [] }).tone], ['unknown', 'idle']);
  assert.equal(chip(jobs([])).value, 'none');
});

test('a quiet job (a heal loop found it ran clean) is grey and counted, never a failure', () => {
  const chip = list => healthChips(env({ jobs: jobs(list), services: [] }), OK)[0];
  assert.deepEqual(chip([J('a', 'ok'), J('b', 'quiet', { reason: "its log is old, but launchd shows it ran clean" })]), { key: 'jobs', label: 'Jobs', value: 'all OK · 1 quiet', tone: 'idle' });
  assert.deepEqual(chip([J('a', 'failed', { reason: 'last exit code 1' }), J('b', 'quiet')]), { key: 'jobs', label: 'Jobs', value: '1 failed · 1 quiet', tone: 'bad' });
  assert.deepEqual(chip([J('a', 'failed', { ack: { key: 'k', by: 'jeff', until: NOW + 3600e3 } }), J('b', 'quiet')]).value, 'all OK · 1 ack · 1 quiet');
  const d = healthDetail(env({ jobs: jobs([J('a', 'ok'), J('b', 'quiet', { reason: "its log is old, but launchd shows it ran clean" })]), services: [] }), 'jobs', OK, NOW);
  assert.equal(d.note, '2 jobs · 1 quiet');
  assert.deepEqual(d.rows[1], { name: 'b', when: 'Every day, 06:00', state: "quiet: its log is old, but launchd shows it ran clean", tone: 'idle' });
  assert.equal(healthDetail(env({ jobs: jobs([J('b', 'quiet')]), services: [] }), 'jobs', OK, NOW).rows[0].state, 'quiet');
});

test('a service chip says down, not running, a warning by name, or unknown', () => {
  const chip = s => healthChips(env({ jobs: jobs([]), services: [s] }), OK)[1];
  assert.deepEqual([chip({ ...services[0], state: 'down' }).value, chip({ ...services[0], state: 'down' }).tone], ['down', 'bad']);
  assert.deepEqual([chip({ ...services[0], state: 'unknown' }).value, chip({ ...services[0], state: 'unknown' }).tone], ['unknown', 'idle']);
  assert.deepEqual([chip({ ...services[2], state: 'down' }).value, chip({ ...services[2], state: 'down' }).tone], ['not running', 'bad']);
  assert.deepEqual([chip({ ...services[3], state: 'warning', label: 'Kuma down' }).value, chip({ ...services[3], state: 'warning', label: 'Kuma down' }).tone], ['Kuma down', 'bad']);
  assert.deepEqual([chip({ ...services[3], state: 'down', label: 'degraded' }).value], ['degraded']);
  assert.deepEqual([chip({ ...services[3], state: 'unknown', label: null }).value, chip({ ...services[3], state: 'unknown', label: null }).tone], ['unknown', 'idle']);
});

test("this server's chip says what the page sees, since it can't report itself down", () => {
  const chip = fresh => healthChips(all, fresh)[2];
  assert.deepEqual([chip(OK).value, chip(OK).tone], ['up', 'ok']);
  assert.deepEqual([chip({ tone: 'stale' }).value, chip({ tone: 'stale' }).tone], ['not current', 'idle']);
  assert.deepEqual([chip({ tone: 'down' }).value, chip({ tone: 'down' }).tone], ['no answer', 'bad']);
  assert.equal(chip({ tone: 'waiting' }).value, '…');
});

test('the Jobs details: a count with what is wrong, each job with its schedule, and a failure with its reason', () => {
  const d = healthDetail(env({ jobs: jobs([J('Brief', 'failed', { reason: 'last exit code 1' }), J('Scan', 'new', { schedule: null }), J('Sync', 'ok')]), services }), 'jobs', OK, NOW);
  assert.equal(d.title, 'Scheduled jobs');
  assert.equal(d.note, "3 jobs · 1 failed · 1 hasn't had its first run yet");
  assert.deepEqual(d.rows, [
    { name: 'Brief', when: 'Every day, 06:00', state: 'failed: last exit code 1', tone: 'bad' },
    { name: 'Scan', when: 'no schedule', state: 'not run yet', tone: 'idle' },
    { name: 'Sync', when: 'Every day, 06:00', state: 'OK', tone: 'ok' }
  ]);
  assert.equal(healthDetail(env({ jobs: jobs([J('A', 'new'), J('B', 'new')]), services }), 'jobs', OK, NOW).note, "2 jobs · 2 haven't had their first run yet");
  assert.equal(healthDetail(env({ jobs: { status: 'error', error: 'timed out after 20 s', list: [] }, services }), 'jobs', OK, NOW).note, 'Unknown: job-status timed out after 20 s.');
  assert.equal(healthDetail(env({ jobs: { status: 'unset', list: [] }, services }), 'jobs', OK, NOW).note, 'Not set up: config.json names no job-status.');
});

test("the lead's details: its session since when, and the launcher's state as a detail, not a verdict", () => {
  const d = healthDetail(all, 'session:Lead', OK, NOW);
  assert.equal(d.title, 'Lead');
  assert.equal(d.note, 'its session · judged by its session alone');
  assert.deepEqual(d.rows, [
    { name: 'Session', when: 'running since Mon 1:30 PM', state: 'up', tone: 'ok' },
    { name: 'Launcher', when: 'starts the session, then exits', state: 'not running · exit 0', tone: 'idle' }
  ]);
  const down = healthDetail(env({ jobs: jobs([]), services: [{ ...services[0], state: 'down', downSince: at(21, 14, 50), launcher: null }] }), 'session:Lead', OK, NOW);
  assert.deepEqual(down.rows, [{ name: 'Session', when: 'none running since 2:50 PM', state: 'down', tone: 'bad' }]);
  const two = healthDetail(env({ jobs: jobs([]), services: [{ ...services[0], count: 2 }] }), 'session:Lead', OK, NOW);
  assert.match(two.rows[0].when, / · 2 sessions have this name$/);
});

test("this server's details: started when, restarts since launchd loaded it, and how the last run ended", () => {
  const d = healthDetail(all, 'self:Control Room', OK, NOW);
  assert.deepEqual(d.rows, [
    { name: 'Server', when: 'started 11:31 AM', state: 'up', tone: 'ok' },
    { name: 'Restarts', when: 'since launchd loaded it', state: '7', tone: 'idle' },
    { name: 'Last stop', when: 'how the run before this one ended', state: 'signal 15 (Terminated)', tone: 'idle' }
  ]);
  assert.match(d.note, /can't report itself down/);
  const bare = healthDetail(env({ jobs: jobs([]), services: [{ ...services[1], runs: null, lastStop: null }] }), 'self:Control Room', { tone: 'down' }, NOW);
  assert.deepEqual(bare.rows.map(r => r.state), ['no answer', 'unknown', 'none on record']);
  const exited = healthDetail(env({ jobs: jobs([]), services: [{ ...services[1], lastStop: { exit: 1 } }] }), 'self:Control Room', OK, NOW);
  assert.equal(exited.rows[2].state, 'exit 1');
});

test("a KeepAlive job's details: running, not running since when, or unknown with the reason", () => {
  const one = s => healthDetail(env({ jobs: jobs([]), services: [s] }), 'launchd:Tunnel', OK, NOW).rows;
  assert.deepEqual(one(services[2]), [{ name: 'launchd', when: 'its KeepAlive job', state: 'running', tone: 'ok' }]);
  assert.deepEqual(one({ ...services[2], state: 'down', launchd: 'not loaded', downSince: at(21, 14, 0) }),
    [{ name: 'launchd', when: 'not running since 2:00 PM', state: 'not loaded', tone: 'bad' }]);
  assert.deepEqual(one({ ...services[2], state: 'unknown', launchd: null, reason: 'job-status timed out after 20 s' }),
    [{ name: 'launchd', when: 'job-status timed out after 20 s', state: 'unknown', tone: 'idle' }]);
  assert.match(healthDetail(all, 'launchd:Tunnel', OK, NOW).note, /proves the process, not the connection/);
});

test("the NAS's details: the watch's word and when it last ran, or why it doesn't count", () => {
  assert.deepEqual(healthDetail(all, 'pi:NAS', OK, NOW).rows, [
    { name: 'State', when: 'Every check passed.', state: 'up', tone: 'ok' },
    { name: 'Watch', when: 'last ran 2 min ago', state: 'current', tone: 'idle' }
  ]);
  const unknown = healthDetail(env({ jobs: jobs([]), services: [{ ...services[3], state: 'unknown', label: null, line: null, why: 'the watch is not OK: last exit code 1', checkedAt: null }] }), 'pi:NAS', OK, NOW);
  assert.deepEqual(unknown.rows, [
    { name: 'State', when: 'the watch is not OK: last exit code 1', state: 'unknown', tone: 'idle' },
    { name: 'Watch', when: 'no run on record', state: 'not current', tone: 'idle' }
  ]);
  const warn = healthDetail(env({ jobs: jobs([]), services: [{ ...services[3], state: 'warning', label: 'no SSH', line: 'Up, but the SSH probe failed.' }] }), 'pi:NAS', OK, NOW);
  assert.deepEqual([warn.rows[0].state, warn.rows[0].tone], ['no SSH', 'bad']);
});

test("an old reading says how old, and a key that names nothing opens nothing", () => {
  const stale = { ...all, status: 'stale', fetchedAt: NOW - 5 * 60e3 };
  assert.match(healthDetail(stale, 'jobs', OK, NOW).note, /^Reading from 5 min ago · 2 jobs/);
  assert.equal(healthDetail(all, 'launchd:Gone', OK, NOW), null);
  assert.equal(healthDetail(all, null, OK, NOW), null);
  assert.equal(healthDetail(undefined, 'jobs', OK, NOW), null);
});

test('a moment: the time today, the weekday this week, the date before that', () => {
  assert.equal(when(at(21, 9, 5), NOW), '9:05 AM');
  assert.equal(when(at(19, 13, 30), NOW), 'Mon 1:30 PM');
  assert.equal(when(at(2, 13, 30), NOW), '10-02 1:30 PM');
  assert.equal(when(null, NOW), '—');
});

// ---- acknowledgements (server/lib/acks.mjs puts `ack` on a covered job or service) ----

const ACK = { key: 'cron:launchd:com.example.brief', kind: 'cron', since: at(13, 6, 0), by: 'jeff', note: 'mini restarted before login', at: NOW, until: at(23, 8, 0) };

test('the Jobs chip sets an acked failure aside: grey "all OK · 1 ack", and a real failure still counts', () => {
  const chip = j => healthChips(env({ jobs: j, services: [] }), OK)[0];
  assert.deepEqual([chip(jobs([J('Brief', 'failed', { ack: ACK }), J('Scan', 'ok')])).value, chip(jobs([J('Brief', 'failed', { ack: ACK })])).tone], ['all OK · 1 ack', 'idle']);
  assert.deepEqual([chip(jobs([J('Brief', 'failed', { ack: ACK }), J('Scan', 'failed')])).value, chip(jobs([J('Brief', 'failed', { ack: ACK }), J('Scan', 'failed')])).tone], ['1 failed · 1 ack', 'bad']);
  assert.equal(chip(jobs([J('Brief', 'failed', { ack: ACK }), J('Scan', 'failed', { ack: ACK })])).value, 'all OK · 2 acks');
  assert.equal(chip(jobs([J('Brief', 'ok', { ack: ACK })])).value, 'all OK', 'an ack on a job that is OK again means nothing');
});

test('the Jobs details: the acked row in grey with the ack\'s words and its key for Un-ack', () => {
  const d = healthDetail(env({ jobs: jobs([J('Brief', 'failed', { ack: ACK }), J('Scan', 'failed', { reason: 'exit 1' })]), services: [] }), 'jobs', OK, NOW);
  assert.equal(d.note, '2 jobs · 1 failed · 1 acknowledged');
  assert.deepEqual(d.rows[0], {
    name: 'Brief', when: 'Every day, 06:00', tone: 'idle',
    state: 'acknowledged by Jeff until Fri 8:00 AM · mini restarted before login',
    ack: { key: 'cron:launchd:com.example.brief' }
  });
  assert.deepEqual(d.rows[1], { name: 'Scan', when: 'Every day, 06:00', state: 'failed: exit 1', tone: 'bad' });
  const noNote = healthDetail(env({ jobs: jobs([J('Brief', 'failed', { ack: { ...ACK, note: null, by: 'jarvis' } })]), services: [] }), 'jobs', OK, NOW);
  assert.equal(noNote.rows[0].state, 'acknowledged by Jarvis until Fri 8:00 AM');
  // A renewed ack says how often (board 3e642a68); none, or an odd count, says nothing.
  const renewed = n => healthDetail(env({ jobs: jobs([J('Brief', 'failed', { ack: { ...ACK, renewals: n } })]), services: [] }), 'jobs', OK, NOW).rows[0].state;
  assert.equal(renewed(1), 'acknowledged by Jeff until Fri 8:00 AM · renewed 1 time · mini restarted before login');
  assert.equal(renewed(3), 'acknowledged by Jeff until Fri 8:00 AM · renewed 3 times · mini restarted before login');
  for (const odd of [0, -1, 1.5, '2', null]) assert.equal(renewed(odd), 'acknowledged by Jeff until Fri 8:00 AM · mini restarted before login', String(odd));
});

test('a down service with an ack: the chip goes grey with "· acked", and its details gain an Un-ack row', () => {
  const down = { ...services[2], state: 'down', launchd: 'not running', downSince: at(21, 13, 0), ack: { ...ACK, key: 'service:launchd:Tunnel', kind: 'service' } };
  const chips = healthChips(env({ jobs: jobs([]), services: [down] }), OK);
  assert.deepEqual([chips[1].value, chips[1].tone], ['not running · acked', 'idle']);
  const d = healthDetail(env({ jobs: jobs([]), services: [down] }), 'launchd:Tunnel', OK, NOW);
  assert.deepEqual(d.rows.at(-1), { name: 'Acknowledged', when: 'acknowledged by Jeff until Fri 8:00 AM · mini restarted before login', state: 'acked', tone: 'idle', ack: { key: 'service:launchd:Tunnel' } });
  assert.equal(d.rows[0].tone, 'bad', 'the verdict row is still red: the ack hides nothing here');
  const up = healthChips(env({ jobs: jobs([]), services: [{ ...down, state: 'running', ack: down.ack }] }), OK)[1];
  assert.deepEqual([up.value, up.tone], ['running', 'ok'], 'an ack on a service that is back means nothing');
});

// ---- the board's write token (server/lib/board-token.mjs; board e5e837ed, L4) ----

const withToken = boardToken => env({ jobs: jobs([J('Brief', 'ok')]), services, ...(boardToken === undefined ? {} : { boardToken }) });

test('the board token\'s chip is last on the strip: off is grey, on green, broken red', () => {
  assert.equal(BOARD_TOKEN_KEY, 'board-token');
  const chip = t => healthChips(withToken(t), OK).at(-1);
  assert.deepEqual(chip({ state: 'off' }), { key: 'board-token', label: 'Board token', value: 'off', tone: 'idle' });
  assert.deepEqual(chip({ state: 'on' }), { key: 'board-token', label: 'Board token', value: 'on', tone: 'ok' });
  assert.deepEqual(chip({ state: 'broken', why: 'it is a link' }), { key: 'board-token', label: 'Board token', value: 'broken', tone: 'bad' });
  assert.deepEqual(chip({ state: 'unknown' }), { key: 'board-token', label: 'Board token', value: 'unknown', tone: 'idle' });
  assert.equal(healthChips(withToken({ state: 'on' }), OK).length, services.length + 2);
  assert.deepEqual(healthChips(withToken({ state: 'on' }), OK).slice(0, -1), healthChips(withToken(undefined), OK), 'the other chips are as they were');
});

test('no board token chip from a server that sends no mode, or one this page does not know', () => {
  for (const t of [undefined, null, {}, 'on', { state: 'other' }, { state: 'constructor' }, { state: 'toString' }, { state: null }, { state: ['on'] }]) {
    assert.deepEqual(healthChips(withToken(t), OK).map(c => c.key), ['jobs', ...services.map(s => s.key)], JSON.stringify(t));
    assert.equal(healthDetail(withToken(t), 'board-token', OK, NOW), null);
  }
});

test('the board token chip opens what its mode means, and for a broken file why', () => {
  assert.deepEqual(healthDetail(withToken({ state: 'off' }), 'board-token', OK, NOW), {
    title: 'Board write token',
    note: 'who may write the board and acknowledge alerts',
    rows: [{ name: 'Token file', when: 'no token file: any program on the server can write the board and acknowledge an alert', state: 'off', tone: 'idle' }]
  });
  assert.deepEqual(healthDetail(withToken({ state: 'on' }), 'board-token', OK, NOW).rows,
    [{ name: 'Token file', when: "a board write needs the token, on the board's socket, or the page on a paired device; an acknowledgement needs the page on a paired device", state: 'on', tone: 'ok' }]);
  assert.deepEqual(healthDetail(withToken({ state: 'broken', why: 'it has more than one name (a hard link)' }), 'board-token', OK, NOW), {
    title: 'Board write token',
    note: "until the file is fixed or removed, every write on the board's socket is refused, with a token or without; only the page on a paired device can write",
    rows: [{ name: 'Token file', when: "can't be used: it has more than one name (a hard link)", state: 'broken', tone: 'bad' }]
  });
  for (const why of [undefined, '', 7, null]) {
    assert.equal(healthDetail(withToken({ state: 'broken', why }), 'board-token', OK, NOW).rows[0].when, "can't be used: the server log says why");
  }
  assert.deepEqual(healthDetail(withToken({ state: 'unknown' }), 'board-token', OK, NOW).rows,
    [{ name: 'Token file', when: "the server couldn't read the mode", state: 'unknown', tone: 'idle' }]);
  // A reading that is not current says how old it is, like every other chip's.
  const stale = { ...withToken({ state: 'on' }), status: 'stale', fetchedAt: NOW - 5 * 60e3 };
  assert.equal(healthDetail(stale, 'board-token', OK, NOW).note, 'Reading from 5 min ago · who may write the board and acknowledge alerts');
  // No row offers an Un-ack, and the chip's key is no service's.
  assert.ok(healthDetail(withToken({ state: 'on' }), 'board-token', OK, NOW).rows.every(r => !r.ack));
  assert.ok(services.every(s => s.key !== BOARD_TOKEN_KEY && s.key.includes(':')));
});

test('when() reads a moment ahead as well as behind: an expiry this week is "Fri 8:00 AM"', () => {
  assert.equal(when(at(23, 8, 0), NOW), 'Fri 8:00 AM');
  assert.equal(when(at(21, 18, 0), NOW), '6:00 PM');
  assert.equal(when(at(28, 8, 0), NOW), '10-28 8:00 AM');
});

test('who acked, as a name: the owner and an agent by their word, a script that did not say as "a local script"', () => {
  assert.equal(byName('jeff'), 'Jeff');
  assert.equal(byName('jarvis'), 'Jarvis');
  assert.equal(byName('local'), 'a local script');
  assert.equal(byName(''), 'someone');
  assert.equal(byName(undefined), 'someone');
});
