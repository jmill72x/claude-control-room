export const WEEKLY_FALLBACK_MS = 7 * 24 * 3600 * 1000;

// Below this fraction of the window, dividing by `elapsed` produces wild
// figures. A projection that cries wolf trains the reader to ignore the one
// signal that matters, so we decline to project instead.
export const MIN_ELAPSED_FOR_PROJECTION = 0.10;

// A pace band either side of the expected position. Without it, "on pace"
// would essentially never occur and every bar would read as ahead or under.
const ON_PACE_BAND = 5;

const MINUTE = 60 * 1000;

// The history store deliberately admits any JSON object with a finite `t`, so
// `limits` may be absent or not an array at all. Reading it is a per-record
// concern everywhere: one bad line costs that line, never the panel.
export const limitsOf = record => (Array.isArray(record?.limits) ? record.limits : []);

// The shortest window Anthropic actually operates is measured in hours, so
// anything shorter than this is not a window at all. It is the printed reset
// FLAPPING by a minute between polls — a real, observed behaviour of `/usage`
// (`07:49:00` and `07:50:00` both appear in the same session's history). Without
// this floor, a rollover first caught at the low value and then "recovering" to
// the high one fabricates a one-minute window, which on a weekly limit then
// overrides the correct seven-day fallback and persists for up to a week.
//
// The lateness rule below CANNOT catch that case and this floor is the only
// thing that does: a flap observed seconds after the reset it supersedes is, by
// construction, a maximally punctual sighting. The live history contains
// exactly that — a 44-second poll gap across a one-minute change of the printed
// reset. There is a test that isolates this; if it is ever deleted, the floor
// will look unused and it is not.
export const MIN_PLAUSIBLE_WINDOW_MS = 30 * MINUTE;

// How late a rollover may be first seen and still measure its own window. The
// collector polls every five minutes, so this is three polls: enough to survive
// a missed poll or two around the rollover, and small enough that the resulting
// error is bounded at 15 minutes on a window measured in hours. See the proof
// below — this number IS the worst-case error, not a confidence heuristic.
export const MAX_ROLLOVER_LATENESS_MS = 15 * MINUTE;

// `/usage` reports when a window ENDS, never how long it is. A rollover moves
// the reset forward, so the length is observable rather than assumed — but a
// forward jump is NOT automatically one window length. Session windows are
// user-initiated and therefore not contiguous: after an idle spell the new
// window starts when the next message is sent, so the jump is `idle + window`.
//
// WHY LATENESS — AND WHY THE POLL GAP THIS RULE REPLACED COULD NEVER WORK.
//
// Write `R1` for the reset we were holding, `S` for the start of the new
// window, `W` for its length, and `t2` for the reading that first showed the
// new reset `R2 = S + W`. Then
//
//     jump = R2 - R1 = W + (S - R1)      i.e.      W = jump - (S - R1).
//
// The entire question is how much of the jump is idle. We never observe `S`,
// but we bound it exactly: the old window ended at `R1`, and the new one had
// certainly started by the time we saw its reset, so `R1 <= S <= t2`, hence
//
//     jump - (t2 - R1) <= W <= jump.
//
// The error in reading `jump` as `W` is AT MOST the lateness of the sighting,
// `t2 - R1` — an exact bound computed from two numbers we actually hold. A
// sighting that is punctual is therefore accurate, as a matter of arithmetic
// rather than of judgement.
//
// The rule this replaced compared the straddling poll gap `t2 - t1` against the
// jump and accepted when `gap < jump`. Substituting the identity above, that
// rule rejects only when `(t2 - S) + (R1 - t1) > W`. When the rollover is
// caught promptly `t2 - S` is nearly zero, so rejection then requires
// `R1 - t1 > W`: the baseline reading would have to precede the old reset by
// more than a whole window, which cannot happen. So the gap rule could only
// ever reject when the baseline happened to be set at the very start of the
// previous window — on the live history its entire margin was 33 seconds. It
// was a proxy for lateness that goes blind in precisely the case it was written
// for, and it fabricated 14.5h from an ordinary overnight poll gap. Measure the
// quantity that bounds the error, not one correlated with it.
//
// The bound is two-sided: `|t2 - R1|`, so a sighting up to 15 minutes BEFORE
// the old reset is accepted as well. That is deliberate. The CLI prints resets
// rounded to the minute, so a poll can land seconds "before" a reset that has
// in fact rolled; the arithmetic above bounds the error by the distance either
// way, and refusing the early side would discard clean rollovers for nothing.
// A sighting further than 15 minutes before `R1` is refused like a late one.
//
// Three rules; anything surviving none of them leaves the length unobserved
// rather than guessed:
//
//   1. LATENESS — `|t2 - R1| <= MAX_ROLLOVER_LATENESS_MS`, per the proof above.
//      A reading with no usable timestamp has no measurable lateness and so
//      cannot support a length either.
//   2. PLAUSIBILITY FLOOR — see MIN_PLAUSIBLE_WINDOW_MS.
//   3. RECENCY WINS — the most recent accepted observation is the answer. Spec
//      §4 promises inference is self-correcting: if Anthropic changes a window,
//      the next rollover reflects it. A previous round preferred the most
//      REPEATED length instead, which silently traded that away — five hours
//      seen ten times outvoted three hours seen cleanly three times, so a
//      genuine change stayed misreported for half the retention window.
//      Repetition was standing in for filtering that rule 1 now does exactly,
//      so it buys nothing and costs the promise. Candidates are still rounded
//      to the minute, since the printed reset only has minute resolution.
//
// PRECONDITION: `records` must be in ascending `t` order. The history store
// guarantees this; a caller that does not would get a plausible wrong answer
// rather than an error, because the walk is order-sensitive by construction.
export function inferWindowMs(records, label) {
  let previous = null;   // highest reset seen so far — the `R1` above
  let observed = null;   // most recently accepted window length

  for (const record of records) {
    const limit = limitsOf(record).find(l => l?.label === label);
    if (!limit?.resetsAt) continue;
    const resetsAt = Date.parse(limit.resetsAt);
    if (!Number.isFinite(resetsAt)) continue;
    const t = Number.isFinite(record?.t) ? record.t : null;

    // Because the baseline only advances, this is the FIRST sighting of a reset
    // beyond it — which is what makes `t` the `t2` the bound is stated in.
    if (previous !== null && resetsAt > previous) {
      const jump = resetsAt - previous;
      const lateness = t === null ? null : Math.abs(t - previous);
      if (lateness !== null && lateness <= MAX_ROLLOVER_LATENESS_MS && jump >= MIN_PLAUSIBLE_WINDOW_MS) {
        observed = Math.round(jump / MINUTE) * MINUTE;
      }
    }
    // Only ever advance the baseline. Lowering it on a backward blip (a stale or
    // duplicated poll) would make a later RECOVERY to the original value look
    // like a rollover, manufacturing a window length that never occurred. The
    // baseline advances even for a jump we refused to trust: it is where the
    // reset now is, which is a separate question from how long the window is.
    if (previous === null || resetsAt > previous) previous = resetsAt;
  }

  return observed;
}

// ---- a projection from the recent rate (docs/design/2026-11-19-dynamic-projection-idle-wake.md) ----
//
// A straight line from the window's start keeps one heavy day in the projection for
// the rest of the week (2026-11-19: 154% for a limit that had stood still for a day).
// A weekly limit is projected from what it gained since the newest reading at least
// this old instead. A whole day, so the rate holds one day and one night whatever the
// hour it is read at.
export const RATE_LOOKBACK_MS = 24 * 60 * MINUTE;
// A fall of more than this many points from one reading to the next is a reset before
// the printed time (2026-10-19: 93% to 0% on the same printed reset), not a dip: the
// three dips in the history were one point each. No rate is measured across it.
export const RESET_DROP_PCT = 5;

// The reading a recent rate is measured from: the newest one of THIS window taken at
// least `lookbackMs` before `now`, as { t, pct }, or null when there is none (early
// in the window, after a reset, or a history that does not reach back), and then the
// caller falls back to the straight line.
//
// Walking back from now, a reading belongs to this window while its printed reset is
// within MIN_PLAUSIBLE_WINDOW_MS of the current one (the printed minute flaps), or,
// when it prints no reset (a weekly limit at 0% prints none), while it was taken after
// the window's start. The walk ends at another window's reading and at an early reset.
// `records` are in ascending `t` order, as the store keeps them.
export function recentBaseline(records, limit, { now, windowMs, lookbackMs = RATE_LOOKBACK_MS }) {
  const end = Date.parse(limit?.resetsAt ?? '');
  if (!Number.isFinite(end) || !Number.isFinite(limit?.pct) || !(windowMs > 0)) return null;
  const start = end - windowMs;
  let newer = limit.pct;
  for (let i = (records?.length ?? 0) - 1; i >= 0; i--) {
    const r = records[i];
    if (!Number.isFinite(r?.t) || r.t > now) continue;
    const seen = limitsOf(r).find(l => l?.label === limit.label);
    if (!seen || !Number.isFinite(seen.pct)) continue;
    const reset = Date.parse(seen.resetsAt ?? '');
    if (Number.isFinite(reset) ? Math.abs(reset - end) > MIN_PLAUSIBLE_WINDOW_MS : r.t < start) return null;
    if (seen.pct - newer > RESET_DROP_PCT) return null;
    if (r.t <= now - lookbackMs) return { t: r.t, pct: seen.pct };
    newer = seen.pct;
  }
  return null;
}

const HOUR = 60 * MINUTE;

// ---- where the session window is heading, from its last hour ("Room in this session") ----
//
// The Now tab's one line on the session limit. It is its own answer and never `pace`: the
// alerts read `pace.projectedPct`, and an hour is too jumpy to warn anyone from.
//
// Replayed over finished sessions (2026-12-22, README), one figure is close when the hour ran
// evenly and far off when it didn't. So the hour is cut into thirds, and the spread between the
// slowest and the fastest third, carried to the reset, decides what is said: a figure, a range,
// or nothing.
export const HEADING_FIGURE_PTS = 10; // up to this spread, one figure
export const HEADING_RANGE_PTS = 40;  // up to this one, a range; over it, nothing
// Two readings further apart than this (a poll every five minutes, so more than one missed)
// leave the hour too thin.
export const HEADING_GAP_MS = 12 * MINUTE;

// { endsAt, pct, low, high, fullFrom, fullBy }, or null when there is nothing fair to say: no
// known window or reset, less than an hour of this window (or a tenth of it) gone, readings too
// thin, a reset inside the hour, the limit already full, or an hour too uneven.
//   low, high          the percent at the reset, `low === high` when it is one figure; at most 100
//   fullFrom, fullBy   when it would be full before the reset: the two are one time when it is
//                      one figure, `fullBy` null when only the fastest third gets there
//   stopFrom, stopBy   with a `stopPct` (where the wake-up asks for no new build), the same for
//                      reaching that percent; both null when it is reached already
// `records` are in ascending `t` order and `limit` is the reading of `now`.
export function sessionHeading(records, limit, { now, windowMs, stopPct = null }) {
  const end = Date.parse(limit?.resetsAt ?? '');
  const pct = limit?.pct;
  if (!Number.isFinite(end) || !Number.isFinite(pct) || pct >= 100 || !(windowMs > 0) || now >= end) return null;
  if (now - (end - windowMs) < MIN_ELAPSED_FOR_PROJECTION * windowMs) return null;

  // The hour's readings, newest first, back to the first one at least an hour old. All of them are
  // this window's, so its first hour has none.
  const hour = [{ t: now, pct }];
  for (let i = (records?.length ?? 0) - 1; i >= 0 && hour.at(-1).t > now - HOUR; i--) {
    const r = records[i];
    if (!Number.isFinite(r?.t) || r.t >= now) continue; // this reading itself, or one ahead of the clock
    const seen = limitsOf(r).find(l => l?.label === limit.label);
    if (!Number.isFinite(seen?.pct)) continue;
    const newer = hour.at(-1);
    const sameWindow = Math.abs(Date.parse(seen.resetsAt ?? '') - end) <= MIN_PLAUSIBLE_WINDOW_MS;
    if (!sameWindow || seen.pct - newer.pct > RESET_DROP_PCT || newer.t - r.t > HEADING_GAP_MS) return null;
    hour.push({ t: r.t, pct: seen.pct });
  }
  const first = hour.at(-1);
  if (first.t > now - HOUR) return null;

  const left = end - now;
  const near = at => hour.reduce((a, b) => (Math.abs(b.t - at) < Math.abs(a.t - at) ? b : a));
  const marks = [first, near(now - (2 * HOUR) / 3), near(now - HOUR / 3), hour[0]];
  // Percent per ms; a fall is a rate of 0.
  const rate = (a, b) => Math.max(0, b.pct - a.pct) / (b.t - a.t);
  const thirds = marks.slice(1).map((m, i) => rate(marks[i], m));
  const mean = rate(first, hour[0]);
  const slow = Math.min(...thirds), fast = Math.max(...thirds);
  const reach = r => Math.min(100, pct + r * left);
  const [low, high] = [reach(slow), reach(fast)];
  if (high - low > HEADING_RANGE_PTS) return null;
  const figure = high - low <= HEADING_FIGURE_PTS;

  // When it gets to `mark` percent before the reset, as [from, by].
  const reached = mark => {
    const gets = r => pct + r * left >= mark;
    const at = r => now + (mark - pct) / r;
    if (pct >= mark) return [null, null];
    // Every third gets there: one time while the two are close, else both.
    if (gets(slow)) return at(slow) - at(fast) <= HOUR / 3 ? [at(mean), at(mean)] : [at(fast), at(slow)];
    if (figure) return gets(mean) ? [at(mean), at(mean)] : [null, null];
    return [gets(fast) ? at(fast) : null, null];
  };
  const [fullFrom, fullBy] = reached(100);
  const heading = { endsAt: end, pct, low: figure ? reach(mean) : low, high: figure ? reach(mean) : high, fullFrom, fullBy };
  if (!Number.isFinite(stopPct)) return heading;
  const [stopFrom, stopBy] = reached(stopPct);
  return { ...heading, stopFrom, stopBy };
}

// How a projection's basis is said, wherever the projection is: "at the last 24 h
// rate" for a recent rate (its true span, in whole hours); for the straight line "at
// the week's average rate" (a weekly limit's, `weekly`) or "at this window's average
// rate"; and nothing for a pace with no basis (an older server's).
export function basisWords(pace, weekly = false) {
  if (pace?.basis === 'recent' && Number.isFinite(pace.basisMs) && pace.basisMs > 0) return `at the last ${Math.max(1, Math.round(pace.basisMs / HOUR))} h rate`;
  return pace?.basis === 'window' ? (weekly ? "at the week's average rate" : "at this window's average rate") : '';
}

// `baseline` ({ t, pct }, from recentBaseline) makes the projection the percent plus
// the rate since that reading over the time left; without one it is the straight line.
// `basis` says which ('recent' or 'window') and `basisMs` the span the rate covers.
export function computePace({ pct, resetsAt, windowMs, now, baseline = null }) {
  const none = { state: 'unknown-window', elapsed: null, expectedPct: null, projectedPct: null };
  if (!windowMs || windowMs <= 0 || !resetsAt) return none;

  const end = Date.parse(resetsAt);
  if (!Number.isFinite(end)) return none;

  const start = end - windowMs;
  const elapsed = Math.min(1, Math.max(0, (now - start) / windowMs));
  const expectedPct = Math.round(elapsed * 100);

  // The reset we are holding has already passed, so this reading belongs to a
  // window that no longer exists. Clamping `elapsed` to 1 and printing
  // "projected N% by reset" claims a forecast for a deadline that is behind us,
  // and contradicts the 00:00 countdown printed beside it. Say what is true:
  // the window ended and no fresher reading has arrived yet.
  if (now >= end) {
    return { state: 'window-ended', elapsed, expectedPct, projectedPct: null };
  }

  if (elapsed < MIN_ELAPSED_FOR_PROJECTION) {
    return { state: 'too-early', elapsed, expectedPct, projectedPct: null };
  }

  // Not clamped: a projection of 180% is real information. The caller clamps
  // the tick MARK to the bar's width, exactly as the credits bar already does.
  // From the recent rate when there is a baseline behind us; a dip (a negative rate)
  // projects the percent itself.
  const recent = baseline !== null && Number.isFinite(baseline?.t) && Number.isFinite(baseline?.pct) && baseline.t < now;
  const projectedPct = recent
    ? Math.round(pct + (Math.max(0, pct - baseline.pct) / (now - baseline.t)) * (end - now))
    : Math.round(pct / elapsed);

  const delta = pct - expectedPct;
  const state = delta > ON_PACE_BAND ? 'ahead' : delta < -ON_PACE_BAND ? 'under' : 'on';
  return { state, elapsed, expectedPct, projectedPct, basis: recent ? 'recent' : 'window', basisMs: recent ? now - baseline.t : now - start };
}
