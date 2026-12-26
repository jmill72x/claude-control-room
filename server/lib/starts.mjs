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
    // This start's commit, once lib/heal-restart.mjs has read it (null when it could not). Answers
    // the starts before this one, oldest first, or null when none are kept.
    async note(commit) {
      if (!on) return null;
      const { starts: was } = await store.read();
      const before = (Array.isArray(was) ? was : []).filter(isStart).map(({ at, commit: c }) => ({ at, commit: c }))
        .filter(s => s.at < startedAt && startedAt - s.at < STARTS_KEEP_MS).sort((a, b) => a.at - b.at);
      starts = [...before, { at: startedAt, commit: COMMIT.test(commit ?? '') ? commit : null }].slice(-STARTS_MAX);
      try { await store.write({ starts }); } catch (err) {
        log(`starts: this start was not saved (${err?.code ?? err?.name ?? 'error'}); after the next one, the page can't tell that it went live`);
      }
      return before;
    },
    // How many commits first ran after `from` and are live now, or came before what is: one that
    // was taken back is none, and running a commit from before again (a rollback) is no update.
    // `back` when that is how it stands: he left on a newer one, or a newer one came and went. A
    // start with no commit, or with none before it to compare with, can't be told: `unsure`.
    since(from) {
      if (!on) return { state: 'off' };
      if (starts === null) return { state: 'unread' };
      const order = [...new Set(starts.map(s => s.commit).filter(c => c !== null))]; // as each first ran
      const place = s => (s?.commit ? order.indexOf(s.commit) : -1);
      const now = place(starts.at(-1));
      let n = 0, unsure = 0, older = false;
      starts.forEach((s, i) => {
        if (s.at <= from) return;
        const at = place(s), was = place(starts[i - 1]);
        if (at < 0 || was < 0) unsure++;
        else if (at < was) older = true;
        else if (at > was && at <= now && starts.findIndex(o => o.commit === s.commit) === i) n++;
      });
      const back = older && now < order.length - 1;
      return n === 0 && !back && unsure > 0 ? { state: 'unread' } : { state: 'ok', n, part: unsure > 0, ...(back ? { back } : {}) };
    },
    // The versions that ran here for the first time after `from`, up to `to`: each with the one that ran
    // before it, [[was, is]] (lib/week.mjs). Whether one was taken back later changes nothing: it did run.
    // All of it or 'unread': no start is kept from before `from`, or one of them has no commit.
    firstRuns(from, to) {
      if (!on) return { state: 'off' };
      if (starts === null) return { state: 'unread' };
      const began = starts.findLastIndex(s => s.at <= from), mine = starts.filter(s => s.at <= to).slice(Math.max(0, began));
      if (began < 0 || mine.some(s => s.commit === null)) return { state: 'unread' };
      const first = s => starts.find(o => o.commit === s.commit) === s;
      return { state: 'ok', runs: mine.slice(1).flatMap((s, i) => (first(s) ? [[mine[i].commit, s.commit]] : [])) };
    },
    // How many starts after `from` ran an older commit than the start before them: an update that
    // was taken back, whether or not a newer one has gone in since (lib/without.mjs).
    wentBack(from) {
      if (!on) return { state: 'off' };
      if (starts === null) return { state: 'unread' };
      const order = [...new Set(starts.map(s => s.commit).filter(c => c !== null))];
      let n = 0, unsure = 0;
      starts.forEach((s, i) => {
        if (s.at < from) return;
        const at = s.commit === null ? -1 : order.indexOf(s.commit), was = starts[i - 1]?.commit ? order.indexOf(starts[i - 1].commit) : -1;
        if (at < 0 || was < 0) unsure++;
        else if (at < was) n++;
      });
      return n === 0 && unsure > 0 ? { state: 'unread' } : { state: 'ok', n, part: unsure > 0 };
    }
  };
}
