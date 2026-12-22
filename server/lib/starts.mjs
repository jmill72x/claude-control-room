// When this server started and on which commit, so the page can say how often something new
// went live while the owner was away (lib/since.mjs; board f2de89a1). The heal ledger does
// not hold this: it has the restarts tapped on a card, and most are made by hand.
//
// data/starts.json (lib/sent-store.mjs): { starts: [{ at, commit }] }, oldest first, one for
// each start, `commit` null when the checkout could not be read. The commits stay in the file
// and in memory: what leaves here is a count.
export const STARTS_KEEP_MS = 30 * 24 * 3600e3;
export const STARTS_MAX = 1000;
const COMMIT = /^[0-9a-f]{40,64}$/;
const isStart = s => s !== null && typeof s === 'object' && Number.isFinite(s.at) && (s.commit === null || COMMIT.test(s.commit));

// `on` is whether the checkout can be read at all (config's toPush.gitRead): without it there
// is never a commit to compare, so nothing is kept and the count is "off".
export function createStarts({ on, store, startedAt, log = console.error }) {
  let starts = null; // until this start is noted
  return {
    // This start's commit, once lib/heal-restart.mjs has read it (null when it could not).
    async note(commit) {
      if (!on) return;
      const { starts: was } = await store.read();
      const before = (Array.isArray(was) ? was : []).filter(isStart).map(({ at, commit: c }) => ({ at, commit: c }))
        .filter(s => s.at < startedAt && startedAt - s.at < STARTS_KEEP_MS).sort((a, b) => a.at - b.at);
      starts = [...before, { at: startedAt, commit: COMMIT.test(commit ?? '') ? commit : null }].slice(-STARTS_MAX);
      try { await store.write({ starts }); } catch (err) {
        log(`starts: this start was not saved (${err?.code ?? err?.name ?? 'error'}); after the next one, the page can't tell that it went live`);
      }
    },
    // How many starts after `from` ran another commit than the start before them. A start with
    // no commit, or with none before it to compare with, can't be told: `unsure` counts those.
    since(from) {
      if (!on) return { state: 'off' };
      if (starts === null) return { state: 'unread' };
      let n = 0, unsure = 0;
      starts.forEach((s, i) => {
        if (s.at <= from) return;
        const before = starts[i - 1]?.commit ?? null;
        if (s.commit === null || before === null) unsure++;
        else if (s.commit !== before) n++;
      });
      return n === 0 && unsure > 0 ? { state: 'unread' } : { state: 'ok', n, part: unsure > 0 };
    }
  };
}
