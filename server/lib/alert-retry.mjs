// When an alert told at most once a day may be tried again (Ultron's 12-15 low 3 on §105).
// The tunnel, standing-hold and ingest-refusal alerts (lib/tunnel-alert.mjs,
// lib/card-watch.mjs createHoldAlert, lib/ingest-refusal-alert.mjs) each say a thing at
// most once a day for each key. Since §105 a send that failed is tried again 15 minutes on
// rather than a day (Ultron's 12-06 low 2 on §79), and with no cap that was up to 96 tries
// a day for each key while ntfy and #pepper were down, each with its own "not sent" line.
//
// So a key's failed sends come in a series: the first failure and up to `retries` more,
// each `retryMs` after the last; once they are used up, the next try is `everyMs` (the
// day) after the last failure. A day since the series began ends it (a send that works
// holds the day, so the series is always over by its next try). A key is claimed for the
// day before its send is awaited, so a second caller inside the send waits as if it had
// gone (`held`, or `retry` once that send fails).
export const ALERT_RETRIES_PER_DAY = 4;

//
// A clock stepped back (Ultron's 12-15 low 4 on §108, board 96a87bdb) leaves a wait that
// now ends further ahead than it was set for: a day held for three after a two-day step.
// Each read cuts it to what it was set for (`gap`), from when the step is seen.
export function createAlertSchedule({ everyMs, retryMs, retries = ALERT_RETRIES_PER_DAY }) {
  const keys = new Map(); // key -> { nextAt, gap, failedLast, seriesAt, fails }
  const of = key => {
    let s = keys.get(key);
    if (s === undefined) { s = { nextAt: null, gap: 0, failedLast: false, seriesAt: null, fails: 0 }; keys.set(key, s); }
    return s;
  };
  const read = (key, now) => {
    const s = keys.get(key);
    if (s !== undefined && s.nextAt !== null && s.nextAt - now > s.gap) s.nextAt = now + s.gap;
    return s;
  };
  return {
    // Why `key` may not be tried at `now`: null when it may; 'retry' while a failed one
    // waits for its next try; 'held' inside the day of one that went.
    wait(key, now) {
      const s = read(key, now);
      if (s === undefined || s.nextAt === null || now >= s.nextAt) return null;
      return s.failedLast ? 'retry' : 'held';
    },
    // When `key` may be tried next (Ultron's 12-15 low 5 on §108: the tunnel alert's
    // wake-up is armed for it, not polled every retry while a key waits out its day): a
    // time, which may have gone by, or null for a key never held.
    nextAt(key, now) {
      return read(key, now)?.nextAt ?? null;
    },
    // Taken for the day, before the send is awaited.
    claim(key, now) {
      const s = of(key);
      s.nextAt = now + everyMs;
      s.gap = everyMs;
      s.failedLast = false;
    },
    // (No `sent`: the claim already holds the day, and the next try after it comes a day or
    // more after any failure before it, so the series has already run its day and starts
    // over. A mutation showed a `sent` that cleared the series changed nothing.)
    // A failed send: the next try `retryMs` on while the series has retries left, else a day
    // on. A series that began after `now` (the clock stepped back) starts again.
    failed(key, now) {
      const s = of(key);
      if (s.seriesAt === null || s.seriesAt > now || now - s.seriesAt >= everyMs) { s.seriesAt = now; s.fails = 0; }
      s.fails += 1;
      s.failedLast = true;
      s.gap = s.fails > retries ? everyMs : retryMs;
      s.nextAt = now + s.gap;
    }
  };
}
