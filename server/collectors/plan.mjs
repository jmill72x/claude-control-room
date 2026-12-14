import { execFile, noCacheEnv } from '../lib/child-process.mjs';
import { promisify } from 'node:util';
import { planTierLabel } from '../lib/plan-tier.mjs';
import { claudeEnv } from '../lib/claude-env.mjs';

const exec = promisify(execFile);

// Daily since 2026-10-30 (hourly before). See the note where server.mjs registers it.
export const PLAN_INTERVAL_MS = 24 * 60 * 60 * 1000;

// With updates off and the Command Line Tools ahead of /usr/bin on PATH
// (lib/claude-env.mjs), like every claude this server starts, so a git claude may
// start is the real binary, and with xcrun_nocache=1 for any shim still reached.
export const runPlanCli = async ({ exec: run = exec, env = process.env } = {}) => {
  const { stdout } = await run('claude', ['auth', 'status', '--json'], { timeout: 30000, maxBuffer: 1024 * 1024, env: noCacheEnv(claudeEnv(env)) });
  return stdout;
};

// `claude auth status --json` also carries the signed-in email, org id, and
// org name — this repo is public and the dashboard is meant to sit behind a
// tunnel, so those must never reach the cache or a log line. The parsed
// object is discarded the moment `subscriptionType` is pulled out of it;
// nothing else from `parsed` is retained anywhere below this line.
export async function collectPlan({ run = runPlanCli } = {}) {
  const parsed = JSON.parse(await run());
  const subscriptionType = parsed?.subscriptionType;
  if (typeof subscriptionType !== 'string' || subscriptionType === '') {
    throw new Error('claude auth status --json did not return a subscriptionType');
  }
  return { tier: planTierLabel(subscriptionType) };
}
