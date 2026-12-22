import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { collectUsage, runUsageCli, USAGE_TIMEOUT_MS, USAGE_GRACE_MS } from '../collectors/usage.mjs';
import { collectPlan } from '../collectors/plan.mjs';
import { buildAlerts } from '../lib/alerts.mjs';
import { realPanel } from './helpers/real-panel.mjs';

const USAGE_TEXT = `Current session: 24% used · resets Aug 5 at 12:09pm (America/New_York)
Current week (all models): 5% used · resets Aug 10 at 8pm (America/New_York)
Current week (Opus): 88% used
`;

test('collectUsage parses whatever the injected runner returns', async () => {
  const out = await collectUsage({ run: async () => USAGE_TEXT });
  assert.equal(out.limits.length, 3);
  assert.equal(out.limits[2].pct, 88);
});

test('collectUsage propagates failure so the registry can mark it', async () => {
  await assert.rejects(() => collectUsage({ run: async () => 'garbage output' }));
});

// The 2026-10-17 root cause: a bare `claude -p` starts every MCP server the
// user has, plugins' included, and this poll runs every five minutes.
test('usage poll never loads plugin servers', async () => {
  const calls = [];
  const stdout = await runUsageCli({
    exec: async (file, args) => { calls.push({ file, args }); return { stdout: USAGE_TEXT }; }
  });
  assert.equal(stdout, USAGE_TEXT);
  assert.equal(calls.length, 1);
  const [{ file, args }] = calls;
  assert.equal(file, 'claude');
  assert.deepEqual(args.slice(0, 2), ['-p', '/usage'], 'still the same command, so the output parses as before');
  assert.ok(args.includes('--strict-mcp-config'), 'only servers named by --mcp-config, and none are');
  assert.equal(args[args.indexOf('--permission-mode') + 1], 'manual', "never the user's own default mode");
});

// Each poll used to save a transcript of its own: 2,022 of them in the week to
// 2026-10-20, every one walked by the sessions collector.
test('usage poll saves no transcript of its own', async () => {
  const calls = [];
  await runUsageCli({ exec: async (file, args) => { calls.push(args); return { stdout: USAGE_TEXT }; } });
  const [args] = calls;
  assert.ok(args.includes('--no-session-persistence'), 'nothing written under ~/.claude/projects');
  assert.equal(args[0], '-p', 'the flag works only in print mode, which this is');
  assert.ok(args.includes('--strict-mcp-config'), 'still no plugin servers');
  assert.equal(args[args.indexOf('--permission-mode') + 1], 'manual', 'still the manual mode');
});

// A reader that hangs and ignores SIGTERM kept its poll open for good, and a poll that
// never ends is no failed one, so nothing said the readings had stopped (board 4a8037e0,
// Ultron's L4). SIGKILL comes only after a grace, since a run killed while it renews the
// shared sign-in can sign every `claude` out (his M1b). The children here are shells.
const shell = (script, seen) => (file, args, opts) => { seen.opts = opts; return promisify(execFile)('/bin/sh', ['-c', script], opts); };
test('a usage poll that ignores SIGTERM is ended after the grace, not before', async () => {
  const seen = {};
  const t = Date.now();
  await assert.rejects(runUsageCli({ exec: shell("trap '' TERM; exec /bin/sleep 5", seen), timeoutMs: 300, graceMs: 500 }), err => err.signal === 'SIGKILL');
  const took = Date.now() - t;
  assert.ok(took >= 750 && took < 4000, `ended after ${took} ms`);
  assert.equal(seen.opts.killSignal, undefined, 'the first signal is SIGTERM');
});
test('a usage poll told to stop gets to finish what it is doing', async () => {
  const seen = {};
  await assert.rejects(runUsageCli({ exec: shell("trap 'sleep 0.3; exit 7' TERM; while :; do sleep 0.05; done", seen), timeoutMs: 300, graceMs: 3000 }), err => err.killed === true && err.signal === null && err.code === 7);
});
test('the usage poll waits two minutes, then one more, and ends before the next', async () => {
  let given = null;
  await runUsageCli({ exec: async (file, args, opts) => { given = opts; return { stdout: '' }; } });
  assert.equal(given.timeout, 120_000);
  assert.equal(USAGE_GRACE_MS, 60_000);
  assert.ok(USAGE_TIMEOUT_MS + USAGE_GRACE_MS < 5 * 60_000);
});

// `claude auth status --json` also returns an email, org id, and org name.
// The injected fixture below includes them, matching the real command's
// shape, specifically so this test can assert they never survive the parse.
const AUTH_STATUS_JSON = JSON.stringify({
  loggedIn: true,
  authMethod: 'claude.ai',
  apiProvider: 'firstParty',
  email: 'someone@example.com',
  orgId: '00000000-0000-0000-0000-000000000000',
  orgName: "someone@example.com's Organization",
  subscriptionType: 'pro'
});

test('collectPlan returns only the mapped tier, nothing else from the CLI output', async () => {
  const out = await collectPlan({ run: async () => AUTH_STATUS_JSON });
  assert.deepEqual(out, { tier: 'Pro' });
  const keys = Object.keys(out);
  assert.deepEqual(keys, ['tier']);
});

test('collectPlan never lets the email or org id past the parse boundary', async () => {
  const out = await collectPlan({ run: async () => AUTH_STATUS_JSON });
  const serialized = JSON.stringify(out);
  assert.doesNotMatch(serialized, /example\.com/);
  assert.doesNotMatch(serialized, /00000000-0000-0000-0000-000000000000/);
});

test('collectPlan rejects invalid JSON rather than returning a default tier', async () => {
  await assert.rejects(() => collectPlan({ run: async () => 'not json' }));
});

test('collectPlan rejects JSON with no subscriptionType rather than returning a default tier', async () => {
  await assert.rejects(() => collectPlan({ run: async () => JSON.stringify({ loggedIn: true }) }));
});

test('alerts fire for a failing cron', () => {
  const snapshot = {
    crons: { status: 'ok', data: [{ name: 'nightly-sync', ok: false, last: 'Failed · 429' }] },
    usage: { status: 'ok', data: { limits: realPanel([]) } }
  };
  const alerts = buildAlerts(snapshot, { warnThreshold: 85 }, Date.now());
  assert.equal(alerts.length, 1);
  assert.match(alerts[0].text, /nightly-sync/);
});

test('alerts fire for a limit at or above the threshold', () => {
  const snapshot = {
    crons: { status: 'ok', data: [] },
    usage: { status: 'ok', data: { limits: [{ label: 'Weekly · Opus', pct: 88 }] } }
  };
  const alerts = buildAlerts(snapshot, { warnThreshold: 85 }, Date.now());
  assert.match(alerts[0].text, /88%/);
});

test('a limit exactly at the threshold fires; one point below does not', () => {
  const at = buildAlerts({
    crons: { data: [] },
    usage: { data: { limits: [{ label: 'Weekly', pct: 85 }] } }
  }, { warnThreshold: 85 }, Date.now());
  assert.equal(at.length, 1);

  const below = buildAlerts({
    crons: { data: [] },
    usage: { data: { limits: [{ label: 'Weekly', pct: 84 }] } }
  }, { warnThreshold: 85 }, Date.now());
  assert.equal(below.length, 0);
});

const HISTORY_USAGE_TEXT = `Current session: 50% used · resets Aug 6 at 10:00am (America/New_York)
Current week (all models): 20% used · resets Aug 10 at 8:00pm (America/New_York)
`;

test('collectUsage appends a history record on success', async () => {
  const appended = [];
  await collectUsage({
    run: async () => HISTORY_USAGE_TEXT,
    history: { append: async r => appended.push(r), recent: () => [] }
  });
  assert.equal(appended.length, 1);
  assert.equal(appended[0].limits.length, 2);
  assert.ok(Number.isFinite(appended[0].t));
});

test('a failed parse appends nothing — a gap must mean no reading, not zero', async () => {
  const appended = [];
  await assert.rejects(() => collectUsage({
    run: async () => 'garbage',
    history: { append: async r => appended.push(r), recent: () => [] }
  }));
  assert.equal(appended.length, 0);
});

test('collectUsage works without a history store injected', async () => {
  const out = await collectUsage({ run: async () => HISTORY_USAGE_TEXT });
  assert.equal(out.limits.length, 2);
});

test('no alerts when everything is healthy', () => {
  const snapshot = {
    crons: { status: 'ok', data: [{ name: 'ok-job', ok: true }] },
    // A real panel (test/helpers/real-panel.mjs): without its all-models line the
    // usage-gate alert would join (lib/usage-gate.mjs).
    usage: { status: 'ok', data: { limits: realPanel([{ label: 'Current session', pct: 10 }]) } }
  };
  assert.deepEqual(buildAlerts(snapshot, { warnThreshold: 85 }, Date.now()), []);
});

test('a promo credit expiring within 30 days raises an alert', () => {
  const now = Date.parse('2026-09-01T00:00:00Z');
  const config = { warnThreshold: 85, credits: { promoAmount: 88.61, promoExpiresOn: '2026-09-19', updatedAt: '2026-09-01' } };
  const alerts = buildAlerts({ crons: { data: [] }, usage: { data: { limits: [] } } }, config, now);
  assert.match(alerts[0].text, /expire/i);
});

test('credits older than 14 days raise a staleness alert', () => {
  const now = Date.parse('2026-09-01T00:00:00Z');
  const config = { warnThreshold: 85, credits: { promoExpiresOn: '2027-01-01', updatedAt: '2026-08-01' } };
  const alerts = buildAlerts({ crons: { data: [] }, usage: { data: { limits: [] } } }, config, now);
  assert.ok(alerts.some(a => /credits/i.test(a.text)));
});
