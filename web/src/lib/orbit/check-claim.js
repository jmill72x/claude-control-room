// One "Check this iPhone" run at a time in this browser (orbit/deviceCheck.js). A run is kept in
// storage every tab shares, so a second tab would take the first one's for a run whose page went
// away, and end it. The browser's own lock tells the two apart: it is let go by itself when a
// page closes, loads again or crashes, and by nothing else.
//
// `locks` is navigator.locks, or undefined where there is none: then every page may, as before.
const NAME = 'jos-device-check';
export function createClaim(locks) {
  let letGo = null;
  // Whether this page has it now. `ms`: how long to wait for a page that is just going away.
  function take(ms = 0) {
    if (letGo !== null || typeof locks?.request !== 'function') return Promise.resolve(true);
    return new Promise(done => {
      const got = lock => {
        if (lock === null) { done(false); return undefined; }
        return new Promise(free => { letGo = free; done(true); });
      };
      locks.request(NAME, ms > 0 ? { signal: AbortSignal.timeout(ms) } : { ifAvailable: true }, got)
        // Not in time: another page has it. Any other error is a browser that can't tell.
        .catch(err => done(!['AbortError', 'TimeoutError'].includes(err?.name)));
    });
  }
  const drop = () => { const free = letGo; letGo = null; free?.(); };
  return { take, drop };
}
