import { execFile, noCacheEnv } from '../lib/child-process.mjs';
import { promisify } from 'node:util';
import { parseUsage } from '../lib/parse-usage.mjs';
import { claudeEnv } from '../lib/claude-env.mjs';

const execFileAsync = promisify(execFile);

// A bare `claude -p` starts every MCP server the user has, plugins' included.
// This poll needs none of them. On 2026-10-17 its failed plugin starts, one
// every five minutes, kept a shared 15-minute plugin-failure cache full, and
// that blocked Jarvis's Discord connector. --strict-mcp-config starts only the
// servers named by --mcp-config, and there are none. The permission mode is
// pinned so the poll never inherits a looser default from the user's settings.
// `manual` is its listed name; Claude Code 2.1.302 still takes the older
// `default`, but only as an unlisted alias. --no-session-persistence (print mode
// only, which this is) keeps each poll from saving a transcript of its own: in
// the week to 2026-10-20 they came to 2,022 files under ~/.claude/projects, each
// one walked by the sessions collector. None of the three flags changes what
// /usage prints. DISABLE_AUTOUPDATER=1 (lib/claude-env.mjs) keeps the poll from
// updating Claude Code on its own. The same module puts the Command Line Tools ahead
// of /usr/bin on PATH, so the git that claude starts is the real binary, not xcrun's
// shim, which would add to the per-user xcrun_db cache on every poll (board 792b32ca).
// xcrun_nocache=1 (there and in lib/child-process.mjs) keeps any shim still reached
// off that cache, which anything running as this user can write.
// A run still going after two minutes gets SIGTERM, and SIGKILL only a minute later. One that
// ignored SIGTERM kept its poll open for good, and a poll that never ends counts as no
// failure, so "Claude usage readings have stopped" was never raised (board 4a8037e0,
// Ultron's L4, 12-21). Never SIGKILL first: the run shares the user's sign-in, and one
// killed while it renews that can leave every `claude` on the machine signed out (his M1b).
// Both end before the next poll, five minutes after this one started.
export const USAGE_TIMEOUT_MS = 120_000;
export const USAGE_GRACE_MS = 60_000;
export const runUsageCli = async ({ exec = execFileAsync, env = process.env, timeoutMs = USAGE_TIMEOUT_MS, graceMs = USAGE_GRACE_MS } = {}) => {
  const running = exec('claude', ['-p', '/usage', '--strict-mcp-config', '--permission-mode', 'manual', '--no-session-persistence'], { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, env: noCacheEnv(claudeEnv(env)) });
  const last = setTimeout(() => running.child?.kill('SIGKILL'), timeoutMs + graceMs);
  try {
    return (await running).stdout;
  } finally {
    clearTimeout(last);
  }
};

export async function collectUsage({ run = runUsageCli, now = () => new Date(), history } = {}) {
  const parsed = parseUsage(await run(), now());

  // Appended only after a successful parse. A gap in the history file must mean
  // "no reading was taken", never "a reading of zero".
  if (history) {
    try {
      await history.append({
        t: now().getTime(),
        limits: parsed.limits.map(l => ({ label: l.label, pct: l.pct, resetsAt: l.resetsAt }))
      });
    } catch (err) {
      // The reading itself is good. Losing a history write costs a future
      // sparkline point; failing the collector would blank a panel that has
      // perfectly valid data. Report it, keep the reading.
      console.error('history append failed:', err.message);
    }
  }
  return parsed;
}
