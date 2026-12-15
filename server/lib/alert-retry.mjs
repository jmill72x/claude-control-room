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

export function createAlertSchedule({ everyMs, retryMs, retries = ALERT_RETRIES_PER_DAY }) {
  const keys = new Map(); // key -> { nextAt, failedLast, seriesAt, fails }
  const of = key => {
    let s = keys.get(key);
    if (s === undefined) { s = { nextAt: null, failedLast: false, seriesAt: null, fails: 0 }; keys.set(key, s); }
    return s;
  };
  return {
    // Why `key` may not be tried at `now`: null when it may; 'retry' while a failed one
    // waits for its next try; 'held' inside the day of one that went.
    wait(key, now) {
      const s = keys.get(key);
      if (s === undefined || s.nextAt === null || now >= s.nextAt) return null;
      return s.failedLast ? 'retry' : 'held';
    },
    // Taken for the day, before the send is awaited.
    claim(key, now) {
      const s = of(key);
      s.nextAt = now + everyMs;
      s.failedLast = false;
    },
    // (No `sent`: the claim already holds the day, and the next try after it comes a day or
    // more after any failure before it, so the series has already run its day and starts
    // over. A mutation showed a `sent` that cleared the series changed nothing.)
    // A failed send: the next try `retryMs` on while the series has retries left, else a day on.
    failed(key, now) {
      const s = of(key);
      if (s.seriesAt === null || now - s.seriesAt >= everyMs) { s.seriesAt = now; s.fails = 0; }
      s.fails += 1;
      s.failedLast = true;
      s.nextAt = now + (s.fails > retries ? everyMs : retryMs);
    }
  };
}
