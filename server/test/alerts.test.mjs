import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAlerts } from '../lib/alerts.mjs';
import { realPanel } from './helpers/real-panel.mjs';

const env = data => ({ data, fetchedAt: Date.now(), status: 'ok', error: null });
const NOW = Date.parse('2026-08-05T12:00:00Z');
const DAY = 24 * 3600 * 1000;

test('an ingested cron that failed raises an alert (spec §6: any non-zero exit)', () => {
  // Ingested crons run on Claude Cloud; reporting in here is the only way their
  // failure is ever seen. Reading snapshot.crons alone raised nothing at all.
  const alerts = buildAlerts(
    { crons: env([]), ingestCrons: env([{ name: 'cloud-digest', ok: false, last: 'Failed · 1' }]) },
    { warnThreshold: 85 },
    NOW
  );
  assert.equal(alerts.length, 1);
  assert.match(alerts[0].text, /cloud-digest/);
  assert.match(alerts[0].text, /Failed/);
});

test('local and ingested cron failures both raise, together', () => {
  const alerts = buildAlerts(
    {
      crons: env([{ name: 'nightly', ok: false, last: 'Failed · 2' }]),
      ingestCrons: env([{ name: 'cloud-digest', ok: false }])
    },
    { warnThreshold: 85 },
    NOW
  );
  assert.equal(alerts.length, 2);
});

test('a cron whose result is unknown is not reported as failing', () => {
  const alerts = buildAlerts(
    { ingestCrons: env([{ name: 'cloud-digest' }]) },
    { warnThreshold: 85 },
    NOW
  );
  assert.deepEqual(alerts, []);
});

test('a non-array ingest feed cannot throw the alert builder', () => {
  const alerts = buildAlerts(
    { crons: env(null), ingestCrons: env({ nope: true }) },
    { warnThreshold: 85 },
    NOW
  );
  assert.deepEqual(alerts, []);
});

test('a limit at or over the threshold raises', () => {
  const alerts = buildAlerts(
    { usage: env({ limits: realPanel([{ label: 'Current week', pct: 91 }]) }) },
    { warnThreshold: 85 },
    NOW
  );
  assert.equal(alerts.length, 1);
  assert.match(alerts[0].text, /91%/);
});

test('ingested credits outrank config credits for the promo warning', () => {
  const config = { warnThreshold: 85, credits: { promoExpiresOn: '2027-01-01' } };
  const alerts = buildAlerts(
    { ingestCredits: env({ promoExpiresOn: new Date(NOW + 5 * DAY).toISOString() }) },
    config,
    NOW
  );
  assert.equal(alerts.length, 1);
  assert.match(alerts[0].text, /expires in 5 days/);
});

test('config credits still drive the warning when nothing has been ingested', () => {
  const alerts = buildAlerts(
    {},
    { warnThreshold: 85, credits: { updatedAt: new Date(NOW - 20 * DAY).toISOString() } },
    NOW
  );
  assert.equal(alerts.length, 1);
  assert.match(alerts[0].text, /14 days old/);
});

// A real panel's two lines are added (test/helpers/real-panel.mjs); the gate's own test
// below builds its panels whole.
const snapshotWith = limits => ({
  crons: { data: [] },
  ingestCrons: { data: [] },
  usage: { status: 'ok', data: { limits: realPanel(limits) } }
});

test('a limit projected to exceed 100% raises an alert', () => {
  const limits = [{ label: 'Weekly · all models', pct: 60, pace: { state: 'ahead', projectedPct: 140 } }];
  const alerts = buildAlerts(snapshotWith(limits), { warnThreshold: 85 }, Date.now());
  assert.ok(alerts.some(a => /projected/i.test(a.text) && /140/.test(a.text)));
});

test('a projection at or under 100% raises nothing', () => {
  const limits = [{ label: 'Weekly · all models', pct: 40, pace: { state: 'on', projectedPct: 100 } }];
  assert.deepEqual(buildAlerts(snapshotWith(limits), { warnThreshold: 85 }, Date.now()), []);
});

test('no projection alert below the confidence guard', () => {
  const limits = [{ label: 'Current session', pct: 40, pace: { state: 'too-early', projectedPct: null } }];
  assert.deepEqual(buildAlerts(snapshotWith(limits), { warnThreshold: 85 }, Date.now()), []);
});

test('no projection alert when the window length is unknown', () => {
  const limits = [{ label: 'Current session', pct: 90, pace: { state: 'unknown-window', projectedPct: null } }];
  const alerts = buildAlerts(snapshotWith(limits), { warnThreshold: 85 }, Date.now());
  assert.equal(alerts.filter(a => /projected/i.test(a.text)).length, 0);
});

test('a limit with no pace object at all is handled', () => {
  const limits = [{ label: 'Weekly · all models', pct: 10 }, { label: 'Weekly · Opus', pct: 10 }];
  assert.deepEqual(buildAlerts(snapshotWith(limits), { warnThreshold: 85 }, Date.now()), []);
});

test('every alert carries a kind and a key', () => {
  const snapshot = {
    crons: { status: 'ok', data: [{ name: 'nightly', label: 'net.example.nightly', ok: false, last: 'Failed · 1' }] },
    ingestCrons: { data: [] },
    usage: { status: 'ok', data: { limits: realPanel([{ label: 'Weekly · all models', pct: 90, pace: { projectedPct: 140 } }]) } }
  };
  const alerts = buildAlerts(snapshot, { warnThreshold: 85 }, Date.now());
  assert.deepEqual(alerts.map(a => a.kind).sort(), ['cron', 'limit', 'projection']);
  for (const a of alerts) {
    assert.ok(typeof a.text === 'string' && a.text.length > 0);
    assert.ok(['cron', 'limit', 'projection', 'credits'].includes(a.kind));
    assert.ok(typeof a.key === 'string' && a.key.length > 0);
  }
});

test('a limit alert keeps the same key as its percentage moves', () => {
  const at = pct => buildAlerts(
    { crons: { data: [] }, ingestCrons: { data: [] },
      usage: { status: 'ok', data: { limits: [{ label: 'Weekly · all models', pct }] } } },
    { warnThreshold: 85 }, Date.now()
  ).find(a => a.kind === 'limit');
  assert.equal(at(86).key, at(87).key);
  assert.notEqual(at(86).text, at(87).text);
});

test('a projection alert keeps the same key as the projection moves', () => {
  const at = projectedPct => buildAlerts(
    { crons: { data: [] }, ingestCrons: { data: [] },
      usage: { status: 'ok', data: { limits: [{ label: 'Weekly · Opus', pct: 50, pace: { projectedPct } }] } } },
    { warnThreshold: 85 }, Date.now()
  ).find(a => a.kind === 'projection');
  assert.equal(at(140).key, at(150).key);
});

test('two limits produce distinct keys', () => {
  const alerts = buildAlerts(
    { crons: { data: [] }, ingestCrons: { data: [] },
      usage: { status: 'ok', data: { limits: [
        { label: 'Weekly · all models', pct: 90 }, { label: 'Weekly · Opus', pct: 91 }
      ] } } },
    { warnThreshold: 85 }, Date.now()
  );
  const keys = alerts.map(a => a.key);
  assert.equal(new Set(keys).size, keys.length);
});

// The key carries the SOURCE as well as the label. The notifier forgets a key
// only when it could observe that key's source this run; a bare `cron:label`
// could not say whether it came from launchd or the ingest poster, so an
// ingested job's key was forgotten whenever launchd alone was readable — and
// re-pushed on every poster gap.
test('a launchd cron alert keys on its source and label, which is stable across runs', () => {
  const alerts = buildAlerts(
    { crons: { status: 'ok', data: [{ name: 'nightly', label: 'net.example.nightly', ok: false, last: 'Failed · 1' }] },
      ingestCrons: { data: [] }, usage: { data: { limits: [] } } },
    { warnThreshold: 85 }, Date.now()
  );
  assert.equal(alerts[0].kind, 'cron');
  assert.equal(alerts[0].key, 'cron:launchd:net.example.nightly');
});

test('an ingested cron alert keys on its own source, so it never shares a key with a launchd job', () => {
  const alerts = buildAlerts(
    { crons: { status: 'ok', data: [{ name: 'x', label: 'same', ok: false }] },
      ingestCrons: { status: 'ok', data: [{ name: 'x', label: 'same', ok: false }] },
      usage: { data: { limits: [] } } },
    { warnThreshold: 85 }, Date.now()
  );
  assert.deepEqual(alerts.map(a => a.key).sort(), ['cron:ingest:same', 'cron:launchd:same']);
});

test('a cron with no label still gets a key rather than colliding with others', () => {
  const alerts = buildAlerts(
    { crons: { status: 'ok', data: [{ name: 'a', ok: false }, { name: 'b', ok: false }] },
      ingestCrons: { data: [] }, usage: { data: { limits: [] } } },
    { warnThreshold: 85 }, Date.now()
  );
  assert.equal(new Set(alerts.map(a => a.key)).size, 2);
});

test('the two credits rules produce different keys', () => {
  const now = Date.parse('2026-09-01T00:00:00Z');
  const config = { warnThreshold: 85, credits: { promoExpiresOn: '2026-09-19', updatedAt: '2026-07-01' } };
  const alerts = buildAlerts({ crons: { data: [] }, ingestCrons: { data: [] }, usage: { data: { limits: [] } } }, config, now);
  assert.equal(new Set(alerts.map(a => a.key)).size, alerts.length);
});

// --- Automatic credits (accountCredits, read from the CLI's cached usage) ---
const acct = grants => ({ status: 'ok', data: { asOf: NOW, grants, usageCredits: { balance: null, enabled: false } } });
const grant = over => ({ id: 'iguana_necktie', label: 'Cloud session credits', limit: 250, used: 0, remaining: 250, expiresAt: null, ...over });

test('a grant with money left that expires within 7 days raises, keyed on the grant', () => {
  const alerts = buildAlerts({ accountCredits: acct([grant({ remaining: 180, expiresAt: new Date(NOW + 5 * DAY).toISOString() })]) }, { warnThreshold: 85 }, NOW);
  const a = alerts.find(x => x.kind === 'credits');
  assert.equal(a.key, 'credits:grant:iguana_necktie');
  assert.match(a.text, /Cloud session credits.*\$180.*5 days/);
});

test('a grant expiring later, fully used, or already expired raises nothing', () => {
  for (const g of [
    grant({ expiresAt: new Date(NOW + 30 * DAY).toISOString() }),
    grant({ remaining: 0, expiresAt: new Date(NOW + 2 * DAY).toISOString() }),
    grant({ expiresAt: new Date(NOW - DAY).toISOString() })
  ]) {
    assert.equal(buildAlerts({ accountCredits: acct([g]) }, { warnThreshold: 85 }, NOW).filter(a => a.kind === 'credits').length, 0);
  }
});

test('when automatic credits are readable, hand-entered config credits raise nothing — they are superseded', () => {
  const config = { warnThreshold: 85, credits: { promoExpiresOn: new Date(NOW + 3 * DAY).toISOString(), updatedAt: '2026-01-01' } };
  const alerts = buildAlerts({ accountCredits: acct([]) }, config, NOW);
  assert.equal(alerts.filter(a => a.kind === 'credits').length, 0);
});

test('a promo that has already expired no longer warns that it "expires in 0 days"', () => {
  const config = { warnThreshold: 85, credits: { promoExpiresOn: new Date(NOW - 9 * DAY).toISOString() } };
  assert.equal(buildAlerts({}, config, NOW).filter(a => a.key === 'credits:promo').length, 0);
});

// The board's size against its save cap (a review, 2026-10-21). The alert says a
// percent and nothing else: no item's text ever reaches it. With the archive off there
// is no size guard, so it starts at 75% (board 4a5bcb4d: steps, test/board-size.test.mjs).
// Bytes are a whole number of KB, so the percent is exact.
const boardAt = (share, extra = {}) => ({ board: { status: 'ok', data: { bytes: Math.round(share * 1024) * 1024, cap: 1048576 } }, ...extra });

test('the board past three quarters of its save cap, with the archive off, raises an alert carrying the percent', () => {
  const alerts = buildAlerts(boardAt(0.78), {}, NOW);
  const board = alerts.filter(a => a.kind === 'board');
  assert.deepEqual(board, [{
    text: 'The board is at 78% of its save limit', kind: 'board', key: 'board:size:75:2026-08-05',
    step: 75, covers: [], pct: 78, kb: 799, capKb: 1024, guard: false
  }]);
});

test('below three quarters there is no board alert, and a missing or odd reading raises none', () => {
  assert.equal(buildAlerts(boardAt(0.74), {}, Date.now()).filter(a => a.kind === 'board').length, 0);
  assert.equal(buildAlerts({}, {}, Date.now()).filter(a => a.kind === 'board').length, 0);
  assert.equal(buildAlerts({ board: { data: { bytes: 900, cap: 0 } } }, {}, Date.now()).filter(a => a.kind === 'board').length, 0);
  assert.equal(buildAlerts({ board: { data: { bytes: '900', cap: 1000 } } }, {}, Date.now()).filter(a => a.kind === 'board').length, 0);
});

test('the board alert is raised even when the automatic credits are readable', () => {
  const now = Date.now();
  const snapshot = boardAt(0.9, { accountCredits: { status: 'ok', data: { grants: [] } } });
  assert.equal(buildAlerts(snapshot, {}, now).filter(a => a.kind === 'board').length, 1);
});

// A down service (the health strip, lib/health.mjs): an alert after five
// minutes down, for the lead's session and the KeepAlive jobs only.
const svc = (kind, name, state, downSince) => ({ key: `${kind}:${name}`, kind, name, state, downSince });
const healthEnv = services => ({ health: env({ jobs: { status: 'ok', list: [] }, services }) });

test('a service down for five minutes raises an alert by name, keyed by service', () => {
  const alerts = buildAlerts(healthEnv([svc('launchd', 'Tunnel', 'down', NOW - 5 * 60e3), svc('session', 'Lead', 'down', NOW - 9 * 60e3)]), {}, NOW);
  assert.deepEqual(alerts.map(a => [a.kind, a.key, a.text]), [
    ['service', 'service:launchd:Tunnel', 'Tunnel is not running'],
    ['service', 'service:session:Lead', 'Lead is not running']
  ]);
});

test('a service down for less than five minutes, or not down, raises nothing', () => {
  const alerts = buildAlerts(healthEnv([
    svc('launchd', 'Tunnel', 'down', NOW - 5 * 60e3 + 1),
    svc('launchd', 'Review', 'unknown', null),
    svc('launchd', 'Web', 'running', null),
    svc('session', 'Lead', 'down', null)
  ]), {}, NOW);
  assert.deepEqual(alerts, []);
});

test('this server never raises a service alert, nor does a NAS with no fault of the fixed list', () => {
  const alerts = buildAlerts(healthEnv([svc('pi', 'NAS', 'down', NOW - DAY), svc('self', 'Control Room', 'down', NOW - DAY)]), {}, NOW);
  assert.deepEqual(alerts, []);
});

test('a service alert is raised even when automatic credits return early', () => {
  const alerts = buildAlerts({ ...healthEnv([svc('launchd', 'Tunnel', 'down', NOW - DAY)]), accountCredits: env({ grants: [] }) }, {}, NOW);
  assert.deepEqual(alerts.map(a => a.key), ['service:launchd:Tunnel']);
});

// For an acknowledgement (lib/acks.mjs): the instance of the failure and the next run.
test('a cron alert carries since (lastRunAt) and nextRunAt from its source, null when unknown', () => {
  const crons = [
    { name: 'friday', label: 'com.example.friday', ok: false, lastRunAt: NOW - 270 * 3600e3, nextRunAt: NOW + DAY },
    { name: 'bare', label: 'com.example.bare', ok: false }
  ];
  const alerts = buildAlerts({ crons: env(crons) }, {}, NOW);
  assert.deepEqual(alerts.map(a => [a.key, a.since, a.nextRunAt]), [
    ['cron:launchd:com.example.friday', NOW - 270 * 3600e3, NOW + DAY],
    ['cron:launchd:com.example.bare', null, null]
  ]);
});

test('a service alert carries since (downSince)', () => {
  const alerts = buildAlerts(healthEnv([svc('launchd', 'Tunnel', 'down', NOW - DAY)]), {}, NOW);
  assert.equal(alerts[0].since, NOW - DAY);
});

// Boards 6deb4fa8 and 01c73164 (Ultron's lows, 12-03): the idle wake-up's gate needs the
// session limit and the all-models weekly one, so a panel read without either holds it
// every pass. The alert is raised on the gate's own reading (lib/usage-gate.mjs), so a
// panel with no weekly line at all is told too, not only one with a model's own.
test('a panel the idle gate cannot use raises one usage-gate alert in fixed words, on the gate\'s own reading', async () => {
  const { NO_ALL_MODELS_KEY, NO_ALL_MODELS_TEXT, NO_SESSION_KEY, NO_SESSION_TEXT } = await import('../lib/alerts.mjs');
  const panel = (limits, status = 'ok') => ({ crons: { data: [] }, usage: { status, data: { limits } } });
  const gate = (limits, status) => buildAlerts(panel(limits, status), { warnThreshold: 85 }, NOW).filter(a => a.kind === 'usage-gate');
  const noAll = [{ text: NO_ALL_MODELS_TEXT, kind: 'usage-gate', key: NO_ALL_MODELS_KEY }];
  const noSession = [{ text: NO_SESSION_TEXT, kind: 'usage-gate', key: NO_SESSION_KEY }];
  const session = { label: 'Current session', pct: 10 };
  const renamed = [session, { label: 'Weekly · every model', pct: 40 }, { label: 'Weekly · Fable <b>', pct: 20 }];
  assert.deepEqual(gate(renamed), noAll, 'one alert, however many weekly limits');
  assert.equal(NO_ALL_MODELS_KEY, 'usage:no-all-models-week', 'the key told before 12-05 is the same, so it is not told again');
  assert.equal(NO_SESSION_KEY, 'usage:no-session');
  for (const words of [NO_ALL_MODELS_TEXT, NO_SESSION_TEXT]) assert.ok(!/every model|Fable|%|\d/.test(words), 'nothing from the panel in the words');
  // Ultron's L1 of 12-03: a /usage that renamed "Current week (…)" drops every weekly
  // line, the session still parses, and the gate holds. Told now.
  assert.deepEqual(gate([session]), noAll, 'no weekly line at all');
  assert.deepEqual(gate([session, { label: 'Weekly · Fable', pct: 95 }]), noAll, 'a model\'s own limit never stands in');
  assert.deepEqual(gate([session, { label: 'Weekly · all models', pct: null }]), noAll, 'an all-models line with no percent');
  // No session limit: the gate holds before it reads a week.
  assert.deepEqual(gate([{ label: 'Weekly · all models', pct: 50 }]), noSession);
  assert.deepEqual(gate([{ label: 'Weekly · Fable', pct: 95 }]), noSession);
  assert.deepEqual(gate([]), noSession);
  assert.deepEqual(gate([{ label: 'Current session', pct: 'x' }, { label: 'Weekly · all models', pct: 5 }]), noSession, 'a session line with no percent');
  // Not raised: both are there (at any percent, any place in the list, beside entries
  // that are not limits), or the panel was not read this pass (its own error says so).
  assert.deepEqual(gate([{ label: 'Weekly · Fable', pct: 95 }, { label: 'Weekly · all models', pct: 0 }, session]), []);
  assert.deepEqual(gate([null, 7, session, { label: 'Weekly · all models', pct: 100 }]), []);
  for (const status of ['stale', 'error', 'unavailable']) assert.deepEqual(gate([], status), [], status);
  assert.deepEqual(buildAlerts({ usage: { data: { limits: [] } } }, {}, NOW), [], 'no status');
  assert.deepEqual(buildAlerts({ crons: { data: [] } }, {}, NOW), []);
  assert.deepEqual(buildAlerts({ usage: { status: 'ok', data: { limits: 'no list' } } }, {}, NOW), []);
  assert.deepEqual(buildAlerts({ usage: { status: 'ok', data: { limits: 5 } } }, {}, NOW), [], 'a list that is not an array throws nothing');
  // A near-miss name is not the all-models one, nor the session.
  assert.deepEqual(gate([session, { label: 'Weekly · All models', pct: 5 }]), noAll);
  assert.deepEqual(gate([session, { label: 'Weekly · all models ', pct: 5 }]), noAll);
  assert.deepEqual(gate([session, { label: 'Weekly all models', pct: 5 }]), noAll);
  assert.deepEqual(gate([{ label: 'Current session ', pct: 5 }, { label: 'Weekly · all models', pct: 5 }]), noSession);
});

// The gate and the alert read the panel once, the same way (lib/usage-gate.mjs): for
// every panel here, the alert is raised exactly when idleCheck holds on the usage.
test('the usage-gate alert is raised exactly when the idle gate cannot read the usage', async () => {
  const { idleCheck } = await import('../lib/proactive.mjs');
  const sessions = { status: 'ok', data: { liveAgents: { runs: [], unplaced: 0 }, unavailableRoots: [], unreadablePaths: [], unreadableRecent: 0 } };
  const todos = [{ id: 'a', lane: 'idea', text: 'x' }];
  const session = { label: 'Current session', pct: 10 };
  const all = { label: 'Weekly · all models', pct: 10 };
  const panels = [[], [session], [all], [session, all], [all, session], [session, { label: 'Weekly · Fable', pct: 10 }],
    [session, { ...all, pct: null }], [{ ...session, pct: undefined }, all], [null, session, all], [session, { label: 'Weekly · All models', pct: 1 }]];
  for (const limits of panels) {
    const usage = { status: 'ok', data: { limits } };
    const held = idleCheck({ sessions, usage, todos, now: NOW }).state === 'usage-not-current';
    const told = buildAlerts({ usage }, {}, NOW).some(a => a.kind === 'usage-gate');
    assert.equal(told, held, JSON.stringify(limits));
  }
});

test('buildAlerts skips a null entry in the usage limits instead of throwing', () => {
  const alerts = buildAlerts(snapshotWith([null, { label: 'Weekly · Opus', pct: 90 }]), { warnThreshold: 85 }, NOW);
  assert.deepEqual(alerts.map(a => a.key), ['limit:Weekly · Opus']);
});
