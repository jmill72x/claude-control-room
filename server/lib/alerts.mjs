import { needsYouAlerts } from './needs-you.mjs';
import { failedSince, PI_TOKENS, piFaultOf, serviceAlertKey } from './health.mjs';
import { basisWords } from './pace.mjs';
import { gateAlert, staleAlert, GATE_WORDS, NO_ALL_MODELS_KEY, NO_SESSION_KEY } from './usage-gate.mjs';

// The usage panel read but holding the idle wake-up (buildAlerts; lib/usage-gate.mjs).
export { NO_ALL_MODELS_KEY, NO_SESSION_KEY };
export const NO_ALL_MODELS_TEXT = GATE_WORDS[NO_ALL_MODELS_KEY];
export const NO_SESSION_TEXT = GATE_WORDS[NO_SESSION_KEY];

const DAY = 24 * 3600 * 1000;
// The board's size steps, as shares of its save cap (board 4a5bcb4d). Above the archive's
// size guard (todos.mjs, PRESSURE_HIGH_SHARE, 80%), which trims the Done lane by itself:
// a board at a step is one the guard could not bring down (the open lanes are that big,
// or the archive is off), so a person has to act. Each step is told once a day while it
// lasts (boardDay, below), and the top step goes out at any hour (lib/events.mjs).
export const BOARD_STEPS = Object.freeze([85, 95]);
// With the archive off there is no guard, so the warning starts at 75%, as before, while
// there is still room to turn it on.
export const BOARD_STEPS_ARCHIVE_OFF = Object.freeze([75, 85, 95]);
export const BOARD_WARN_SHARE = BOARD_STEPS[0] / 100;
// A board day starts at 07:00 local, when quiet hours end (lib/events.mjs), so a step that
// lasts is told again each morning, not at midnight.
export const BOARD_DAY_START_HOUR = 7;
const pad2 = n => String(n).padStart(2, '0');
export function boardDay(now) {
  const d = new Date(now - BOARD_DAY_START_HOUR * 3600 * 1000);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
export const boardSizeKey = (step, now) => `board:size:${step}:${boardDay(now)}`;
// How long a service must stay down before it raises an alert: long enough
// that a restart (launchd brings a KeepAlive job back within seconds, and the
// lead's session has a weekly restart of its own) never does.
export const SERVICE_DOWN_ALERT_MS = 5 * 60 * 1000;

const listOf = envelope => (Array.isArray(envelope?.data) ? envelope.data : []);

// `key` names the alert's SUBJECT, not its wording. A limit's text moves with
// its percentage ("at 86%" -> "at 87%"), so a text-keyed dedup would push a
// fresh notification every poll for one continuous condition.
export function buildAlerts(snapshot, config, now = Date.now()) {
  const alerts = [];
  const threshold = config.warnThreshold ?? 85;

  // Ingested crons are exactly the ones nobody is watching — they run on Claude
  // Cloud, not on this machine, and reporting in here is the only way their
  // failure is ever seen. Reading `snapshot.crons` alone meant an ingested cron
  // could report ok:false and raise nothing, while the page merged both feeds
  // for display. Spec §6: any cron with a non-zero exit raises an alert.
  // The key names the SOURCE too. The notifier may forget a key only when it
  // could observe that key's source this run, and launchd being readable says
  // nothing about the ingest poster — a bare `cron:label` could not tell the
  // two apart, so an ingested job's key was forgotten on every poster gap and
  // the same failure re-pushed each time the poster came back.
  const cronSources = [['launchd', listOf(snapshot.crons)], ['ingest', listOf(snapshot.ingestCrons)]];
  for (const [source, crons] of cronSources) {
    for (const cron of crons) {
      if (cron?.ok === false) {
        // `since` and `nextRunAt` are for an acknowledgement (lib/acks.mjs): the
        // instance of this failure, and when the job should next run. Only the
        // job-status overlay knows it (lib/health.mjs, failedSince: a running job keeps the
        // time its failure had); without the overlay the instance is unknown.
        alerts.push({
          text: `${cron.name} cron ${cron.last ?? 'failed'}`,
          kind: 'cron',
          key: `cron:${source}:${cron.label ?? cron.name}`,
          since: Number.isFinite(failedSince(cron)) ? failedSince(cron) : null,
          // The exit code as a number, for the event's words (lib/events.mjs); never `last`.
          exit: Number.isInteger(cron.exit) ? cron.exit : null,
          // launchd's own last exit code, a clean 0 kept and null for a run that a signal ended,
          // which `exit` can't tell apart; only where job-status read it (lib/findings.mjs, codeOf).
          ...(source === 'launchd' && cron.lastExit !== undefined ? { lastExit: Number.isInteger(cron.lastExit) ? cron.lastExit : null } : {}),
          // Its last run that ended, by launchd's count (lib/health.mjs, failedRunOf), when known.
          ...(source === 'launchd' && Number.isSafeInteger(cron.failedRun) ? { failedRun: cron.failedRun } : {}),
          // It is red because a run has gone on for two hours (lib/health.mjs, createRunWatch).
          ...(source === 'launchd' && cron.stillRunning === true ? { stillRunning: true } : {}),
          nextRunAt: Number.isFinite(cron.nextRunAt) ? cron.nextRunAt : null,
          // A heal loop is checking this one (lib/heal-runner.mjs): the notifier holds
          // its push and event until then (collectors/notifier.mjs). launchd's only.
          ...(source === 'launchd' && Number.isFinite(cron.holdUntil) ? { holdUntil: cron.holdUntil } : {})
        });
      }
    }
  }

  // A list that is not an array, or a null entry in it, is skipped: a throw here would
  // take every alert down with it.
  const usageLimits = Array.isArray(snapshot.usage?.data?.limits) ? snapshot.usage.data.limits : [];
  for (const limit of usageLimits) {
    if (limit?.pct >= threshold) {
      alerts.push({
        text: `${limit.label} at ${limit.pct}%`,
        kind: 'limit',
        key: `limit:${limit.label}`
      });
    }
  }

  // Pace complements the threshold rule rather than replacing it: 85% tells you
  // that you are nearly out, a projection tells you while you can still act.
  for (const limit of usageLimits) {
    const projected = limit?.pace?.projectedPct;
    if (Number.isFinite(projected) && projected > 100) {
      const basis = basisWords(limit.pace, String(limit.label).startsWith('Weekly'));
      alerts.push({
        // With what the projection rests on: a weekly limit's last day's rate, or the
        // straight line (lib/pace.mjs, basisWords). Numbers and fixed words only.
        text: `${limit.label} projected to reach ${projected}% by reset${basis ? ` ${basis}` : ''}`,
        kind: 'projection',
        key: `projection:${limit.label}`
      });
    }
  }

  // The usage panel read, but the idle wake-up's gate can't use it: no session limit, or
  // no all-models weekly limit (boards 6deb4fa8, 01c73164). The wake-up then holds every
  // pass and says only "usage not current" in the log; most likely /usage renamed a
  // line. The condition is the gate's own reading (lib/usage-gate.mjs, readGate), not a
  // second one, so a panel with no weekly line at all is told too. One key per state
  // while it lasts, so each is told once; fixed words, no label from the panel.
  const gate = gateAlert(snapshot.usage);
  if (gate) alerts.push(gate);
  // Or not read at all, two runs in a row (board 4a8037e0). It reads the envelope's
  // status and count alone, so it is the same on the page and in the notifier, which
  // blanks a stale panel's data.
  const stale = staleAlert(snapshot.usage);
  if (stale) alerts.push(stale);

  // The board's size against its save cap (routes.mjs, BOARD_MAX_BODY). A PUT
  // past the cap is refused whole, so this warns while there is room to act.
  // Only the percent is said, never an item. One alert, for the highest step reached
  // (BOARD_STEPS), keyed by step and board day so it is told again each day it lasts
  // (the old single key was told once on 2026-11-28 and then never again while the
  // board went to 99.9%); `covers` holds the lower steps' keys of the same day, so a
  // board that falls back from the top step isn't told again that day. `pct`, `kb` and
  // `capKb` are the numbers the lead's event is built from (lib/events.mjs).
  // Before the credits rules, which return early.
  const board = snapshot.board?.data;
  if (Number.isFinite(board?.bytes) && Number.isFinite(board?.cap) && board.cap > 0) {
    const share = board.bytes / board.cap;
    // The guard runs only while the archive is on; a panel that doesn't say counts as off.
    const steps = board.archive?.on === true ? BOARD_STEPS : BOARD_STEPS_ARCHIVE_OFF;
    const reached = steps.filter(s => share * 100 >= s);
    if (reached.length > 0) {
      const step = reached[reached.length - 1];
      alerts.push({
        text: `The board is at ${Math.floor(share * 100)}% of its save limit`,
        kind: 'board',
        key: boardSizeKey(step, now),
        step,
        covers: reached.slice(0, -1).map(s => boardSizeKey(s, now)),
        pct: Math.floor(share * 100),
        kb: Math.round(board.bytes / 1024),
        capKb: Math.round(board.cap / 1024),
        guard: board.archive?.on === true
      });
    }
  }

  // An always-on service that has been down for five minutes (the health
  // strip, lib/health.mjs): the lead's session or a KeepAlive job. Never this
  // server, which can't report itself down. Before the credits rules, which return early.
  // The Pi's fault is one too, for the lead's event and its card; `ownPush`, since its
  // watch pages on every change itself: no push is made of it (lib/push-alerts.mjs).
  for (const s of snapshot.health?.data?.services ?? []) {
    const fault = s?.kind === 'pi' ? piFaultOf(serviceAlertKey(s)) : null;
    if (fault && Number.isFinite(s.downSince) && now - s.downSince >= SERVICE_DOWN_ALERT_MS) {
      alerts.push({ text: `${s.name} ${PI_TOKENS[fault.fault].alert}`, kind: 'service', key: serviceAlertKey(s), since: s.downSince, ownPush: true });
    }
    if ((s?.kind === 'session' || s?.kind === 'launchd') && s.state === 'down' &&
        Number.isFinite(s.downSince) && now - s.downSince >= SERVICE_DOWN_ALERT_MS) {
      // `since` is the instance, for an acknowledgement (lib/acks.mjs).
      alerts.push({ text: `${s.name} is not running`, kind: 'service', key: `service:${s.key}`, since: s.downSince });
    }
  }

  // A session that has waited on a person for five minutes (lib/needs-you.mjs):
  // `snapshot.needsYou` is the list the route built just now, or the notifier's
  // envelope of it (its okOnly() blanks the data of anything not `ok`).
  // Before the credits rules, which return early.
  alerts.push(...needsYouAlerts(Array.isArray(snapshot.needsYou) ? snapshot.needsYou : snapshot.needsYou?.data, now));

  // Automatic credits — read from the CLI's own cached usage response — outrank
  // everything hand-entered, on the page and here. While they are readable the
  // config/ingest rules below do not run at all: their figures are superseded,
  // and warning from them is exactly how an expired promo kept alerting.
  const account = snapshot.accountCredits?.data;
  if (account && Array.isArray(account.grants)) {
    for (const g of account.grants) {
      const expires = Date.parse(g?.expiresAt);
      if (!Number.isFinite(expires) || expires <= now || expires - now > 7 * DAY) continue;
      if (!(typeof g.remaining === 'number' && g.remaining > 0)) continue;
      const days = Math.max(1, Math.ceil((expires - now) / DAY));
      alerts.push({
        text: `${g.label}: $${g.remaining.toFixed(2)} left, expires in ${days} day${days === 1 ? '' : 's'}`,
        kind: 'credits',
        key: `credits:grant:${g.id}`
      });
    }
    return alerts;
  }

  // Ingested credits outrank config credits on the page, so they must outrank
  // them here too — otherwise the promo expiry warning is computed from figures
  // nobody is looking at.
  const ingested = snapshot.ingestCredits?.data;
  const credits = (ingested && typeof ingested === 'object' && !Array.isArray(ingested))
    ? ingested
    : config.credits;
  if (credits?.promoExpiresOn) {
    const expires = Date.parse(credits.promoExpiresOn);
    // `expires - now < 30 days` was also true for every date in the PAST, so an
    // expired promo warned "expires in 0 days" forever.
    if (Number.isFinite(expires) && expires > now && expires - now < 30 * DAY) {
      const days = Math.max(0, Math.round((expires - now) / DAY));
      alerts.push({
        text: `Promotional credit expires in ${days} days`,
        kind: 'credits',
        key: 'credits:promo'
      });
    }
  }
  if (credits?.updatedAt) {
    const updated = Date.parse(credits.updatedAt);
    if (Number.isFinite(updated) && now - updated > 14 * DAY) {
      alerts.push({
        text: 'Credits figures are over 14 days old',
        kind: 'credits',
        key: 'credits:stale'
      });
    }
  }
  return alerts;
}
