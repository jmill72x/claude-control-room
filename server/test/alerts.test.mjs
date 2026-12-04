import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAlerts } from '../lib/alerts.mjs';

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
    { usage: env({ limits: [{ label: 'Current week', pct: 91 }] }) },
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

const snapshotWith = limits => ({
  crons: { data: [] },
  ingestCrons: { data: [] },
  usage: { status: 'ok', data: { limits } }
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
    usage: { status: 'ok', data: { limits: [{ label: 'Weekly · all models', pct: 90, pace: { projectedPct: 140 } }] } }
  };
  const alerts = buildAlerts(snapshot, { warnThreshold: 85 }, Date.now());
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
// percent and nothing else: no item's text ever reaches it.
const boardAt = (share, extra = {}) => ({ board: { status: 'ok', data: { bytes: Math.round(share * 1048576), cap: 1048576 } }, ...extra });

test('the board past three quarters of its save cap raises an alert carrying the percent', () => {
  const alerts = buildAlerts(boardAt(0.78), {}, Date.now());
  const board = alerts.filter(a => a.kind === 'board');
  assert.deepEqual(board, [{ text: 'The board is at 78% of its save limit', kind: 'board', key: 'board:size' }]);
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

test('the NAS and this server never raise a service alert, however long they are down', () => {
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

// Board 6deb4fa8 (Ultron's low, 12-03): only the all-models weekly limit holds or frees
// the idle wake-up, so a panel with weekly limits but not that one holds it silently.
test('weekly limits without the all-models one raise one usage alert in fixed words', async () => {
  const { NO_ALL_MODELS_KEY, NO_ALL_MODELS_TEXT } = await import('../lib/alerts.mjs');
  const usage = limits => buildAlerts(snapshotWith(limits), { warnThreshold: 85 }, NOW).filter(a => a.kind === 'usage');
  const session = { label: 'Current session', pct: 10 };
  const renamed = [session, { label: 'Weekly · every model', pct: 40 }, { label: 'Weekly · Fable <b>', pct: 20 }];
  assert.deepEqual(usage(renamed), [{ text: NO_ALL_MODELS_TEXT, kind: 'usage', key: NO_ALL_MODELS_KEY }], 'one alert, however many weekly limits');
  assert.equal(NO_ALL_MODELS_KEY, 'usage:no-all-models-week');
  assert.ok(!/every model|Fable|%/.test(NO_ALL_MODELS_TEXT), 'nothing from the panel in the words');
  assert.deepEqual(usage([{ label: 'Weekly · Fable', pct: 95 }]), [{ text: NO_ALL_MODELS_TEXT, kind: 'usage', key: NO_ALL_MODELS_KEY }], 'a model\'s own limit alone');
  // Not raised: the all-models limit is there (at any percent, any place in the list),
  // or no weekly limit at all (not what this alert says), or no usage reading.
  assert.deepEqual(usage([session, { label: 'Weekly · Fable', pct: 95 }, { label: 'Weekly · all models', pct: 0 }]), []);
  assert.deepEqual(usage([{ label: 'Weekly · all models', pct: 50 }]), []);
  assert.deepEqual(usage([session]), []);
  assert.deepEqual(usage([]), []);
  assert.deepEqual(usage([{ label: 'Weekly all models', pct: 5 }, { label: null, pct: 1 }]), [], 'only a label that starts "Weekly · " is a weekly limit');
  assert.deepEqual(buildAlerts({ crons: { data: [] } }, {}, NOW), []);
  assert.deepEqual(buildAlerts({ usage: { status: 'ok', data: { limits: 'no list' } } }, {}, NOW), []);
  // A near-miss name is not the all-models one.
  assert.equal(usage([{ label: 'Weekly · All models', pct: 5 }]).length, 1);
  assert.equal(usage([{ label: 'Weekly · all models ', pct: 5 }]).length, 1);
});
