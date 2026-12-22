// How old what the page holds is, told apart from a page that has only just come back (Ultron's
// L1 on NEXT §164). A page asleep for hours holds an old board, and that is no fault: it reads
// again as it wakes. So past OLD_MS a read is `checking` while the page is just back, and `old`
// once it has had time to read and still has nothing newer.
// Plain functions, checked by web/test/orbit-awake.test.js.
import { STALE_AFTER_MS } from './page.js';

export const OLD_MS = STALE_AFTER_MS;
export const BACK_MS = 30 * 1000;
// The page's clock moves every 10 s at the slowest, so a longer step is a sleep.
export const SLEPT_MS = 30 * 1000;
// A read that failed is tried again this soon while the page shows, not at the next poll.
export const RETRY_MS = 5 * 1000;

// The clock's next step: `since` moves when the page is shown again, or was asleep.
export const tick = (was, now, shown) => ({ now, since: shown || Math.abs(now - was.now) > SLEPT_MS ? now : was.since });

// 'ok', 'checking' or 'old' for something last read at `readAt` (when the read began). A time
// well ahead of the clock is no better than an old one: the clock was set back.
export function readState(readAt, { now, since }) {
  if (!Number.isFinite(readAt)) return 'checking';
  if (Math.abs(now - readAt) <= OLD_MS) return 'ok';
  return now - since < BACK_MS ? 'checking' : 'old';
}
