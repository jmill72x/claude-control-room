import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectUsage, runUsageCli } from '../collectors/usage.mjs';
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

// The plan comes from the account record in Claude Code's own file, so no `claude` is started
// for it (board 20d5f287). The record also holds an email, org id and org name, and the file
// every project's history. The fixture has them so that these tests can say they never
// survive the parse, in an answer or in an error.
const account = (more = {}) => JSON.stringify({
  oauthAccount: {
    accountUuid: '00000000-0000-0000-0000-000000000001',
    emailAddress: 'someone@example.com',
    organizationUuid: '00000000-0000-0000-0000-000000000000',
    organizationName: "someone@example.com's Organization",
    organizationType: 'claude_pro',
    ...more
  },
  projects: { '/home/someone/secret-project': {} }
});
const plan = text => collectPlan({ read: async () => text });

test('collectPlan returns only the mapped tier, nothing else from the file', async () => {
  assert.deepEqual(await plan(account()), { tier: 'Pro' });
  assert.deepEqual(await plan(account({ organizationType: 'claude_max' })), { tier: 'max' }, 'as `claude auth status` said it');
  assert.deepEqual(await plan(account({ organizationType: 'claude_team' })), { tier: 'Team' });
});

test('collectPlan gives no default tier, and its errors quote nothing from the file', async () => {
  const none = { message: "Claude Code's account file names no plan" };
  for (const text of ['{}', 'null', '[]', JSON.stringify({ oauthAccount: null }), account({ organizationType: undefined }), account({ organizationType: null }),
    account({ organizationType: 7 }), account({ organizationType: '' }), account({ organizationType: 'someone@example.com' }), account({ organizationType: 'claude_someone@example.com' })]) {
    await assert.rejects(plan(text), none, text);
  }
  await assert.rejects(plan(`${account()}someone@example.com`), { message: "Claude Code's account file is not valid JSON" });
  await assert.rejects(plan('someone@example.com'), { message: "Claude Code's account file is not valid JSON" });
});

test('collectPlan fails when the file cannot be read', async () => {
  await assert.rejects(collectPlan({ read: async () => { throw Object.assign(new Error('gone'), { code: 'ENOENT' }); } }), { code: 'ENOENT' });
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
