import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { planTierLabel } from '../lib/plan-tier.mjs';

// Claude Code's own account record, the file the credits already come from
// (collectors/account-credits.mjs). The sign-in is not kept there but in the Keychain.
const STATE = join(homedir(), '.claude.json');

// Hourly: it is one read of a local file. It was daily while each reading started a
// `claude auth status --json`, until 2026-12-22 (board 20d5f287): that command had 30
// seconds and then a SIGTERM, and a `claude` cut off while it renews the machine's
// shared sign-in can sign every `claude` out. No `claude` runs for this panel now.
export const PLAN_INTERVAL_MS = 60 * 60 * 1000;

// `claude_max` is what the account record says; `max` is what `claude auth status`
// makes of it, and what lib/plan-tier.mjs knows.
const PLAN = /^claude_([a-z0-9_]{1,40})$/;

// The same record carries the signed-in email, org id and org name, and the file the
// history of every project. This repo is public and the dashboard is meant to sit
// behind a tunnel, so none of it may reach the cache or a log line: only the plan's
// word leaves this function, and an error here is fixed words (JSON.parse's own would
// quote the file).
export async function collectPlan({ read = () => readFile(STATE, 'utf8') } = {}) {
  const text = await read();
  let type;
  try {
    type = JSON.parse(text)?.oauthAccount?.organizationType;
  } catch {
    throw new Error('Claude Code\'s account file is not valid JSON');
  }
  const plan = typeof type === 'string' ? PLAN.exec(type)?.[1] : undefined;
  if (plan === undefined) throw new Error('Claude Code\'s account file names no plan');
  return { tier: planTierLabel(plan) };
}
