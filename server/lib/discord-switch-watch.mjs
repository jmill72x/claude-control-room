// The Control Room watches the Discord switch (board e5157761, Retire Discord Phase 1,
// Ultron's 12-15 M7): the switch silences a channel and any process of the owner's user
// could make it, so every change is told, and the time this server first saw the switch
// in its state is kept (never the file's mtime, which whoever made it can set).
//
// - It reads the switch (lib/discord-switch.mjs's `.read()`) at start and every
//   SWITCH_WATCH_MS, and keeps what it last saw, with when it first saw it, in
//   data/discord-switch.json (0600, lib/sent-store.mjs: written whole, read without
//   following a link or waiting on a FIFO).
// - At start it compares with that record: a different state is a change; no record with
//   the switch on is told once too ("started with it on"), since nothing says when or by
//   whom it was switched; no record with it off just starts one, quietly. The same state
//   keeps its first-seen time across restarts.
// - A change is told through `alert(kind)` (server.mjs: sendAlertOrThrow, so ntfy, the
//   Discord feed and, with the switch on, the devices; Ultron's "change alert also via
//   sendAlert's ntfy leg"), in fixed words. One not sent is owed and tried again on a pass
//   at least SWITCH_ALERT_RETRY_MS later; a newer change takes its place.
// - Each change (a start's "started with it on" too) is also one event to the lead,
//   through `event(kind, { since })` (lib/events.mjs, `discord`: data only, fixed words;
//   board bd50bcd2). It is asked once; the events module holds one its caps or a failed
//   store kept back and tells it at a later pass.
// - `view()` is `{ on, since }` for the page (since: the first-seen time in ms), or null
//   before the start's read: `discordSwitch` in /api/dashboard, which puts up the
//   "Discord is off for the feeds since …" banner on the Overview and the Feed tab.
// - The feed check (Ultron's M7, "event when feed lines disagree with its read"): on each
//   pass with no change, the feed (lib/feed.mjs's reader, the Feed tab's own) is read, and
//   feedDisagrees (below) counts the posts stamped more than FEED_GRACE_MS after the
//   switch's first-seen time that went the other way: sent toward Discord while it reads
//   switched off, or kept from Discord while it reads on. A disagreement is one log line
//   a switch spell, and one event (`disagree-posting` or `disagree-skipping`, with the
//   count) for posts newer than the last told, at most one in FEED_TELL_GAP_MS. The
//   newest told post's time is kept in the record (`feedToldUpTo`), so a restart does not
//   tell the same posts again; a change of the switch starts afresh.
export const SWITCH_WATCH_MS = 60e3;
export const SWITCH_ALERT_RETRY_MS = 15 * 60e3;
export const SWITCH_STATE_FILE = 'discord-switch.json';
// The poster reads the switch when it is called, and this server sees a change up to a
// minute late, so a post stamped after the first-seen time saw the new state; two
// minutes leave room for a poster's clock.
export const FEED_GRACE_MS = 2 * 60e3;
export const FEED_TELL_GAP_MS = 6 * 3600e3;
// A post's Discord state (lib/feed.mjs, after the fold) that shows the poster tried
// Discord: it read the switch as off. "skipped" shows it read it as on. "unknown" (a
// value off the list, or a pending line with no outcome after 7 minutes) and no state
// (a post from before Phase 1) say nothing either way.
export const FEED_TRIED = new Set(['pending', 'ok', 'partial', 'failed']);

// The feed posts that disagree with the switch's view `{ on, since }`: with it on, those
// the poster sent toward Discord; with it off, those it kept from Discord; only posts
// stamped after `since + graceMs`. Null when none, else `{ kind, n, newestAt }`, kind
// 'disagree-posting' (on, but posted) or 'disagree-skipping' (off, but kept).
export function feedDisagrees(view, posts, { graceMs = FEED_GRACE_MS } = {}) {
  if (!view || typeof view.on !== 'boolean' || !Number.isFinite(view.since) || !Array.isArray(posts)) return null;
  const after = view.since + graceMs;
  const odd = p => (view.on ? FEED_TRIED.has(p.discord) : p.discord === 'skipped');
  let n = 0;
  let newestAt = -Infinity;
  for (const p of posts) {
    if (p === null || typeof p !== 'object' || !Number.isFinite(p.at) || p.at <= after || !odd(p)) continue;
    n++;
    if (p.at > newestAt) newestAt = p.at;
  }
  return n === 0 ? null : { kind: view.on ? 'disagree-posting' : 'disagree-skipping', n, newestAt };
}

// The words of the feed check's log line (no path, no post's text).
export const feedLine = (kind, n, since) => {
  const posts = `${n} feed post${n === 1 ? '' : 's'}`;
  const at = new Date(since).toISOString();
  return kind === 'disagree-posting'
    ? `discord switch: it reads on (Discord switched off) since ${at}, but ${posts} since then went to Discord all the same; the poster may not be reading the switch`
    : `discord switch: it reads off (Discord on) since ${at}, but ${posts} since then were kept from Discord as if it were switched off`;
};

// The fixed words of each alert (no path, no time, no count).
export const SWITCH_WORDS = Object.freeze({
  on: 'Discord is switched off for the feeds and alerts: the discord-feeds-off file is in the JarvisOS state folder. Posts stay in the Feed tab, and the JarvisOS server\'s alerts go to the paired devices in place of Discord.',
  off: 'Discord is switched back on: the discord-feeds-off file is gone. Posts and alerts go to Discord again.',
  'start-on': 'The JarvisOS server started with Discord switched off for the feeds and alerts (the discord-feeds-off file is in the JarvisOS state folder) and no record of when that began. Posts stay in the Feed tab, and its alerts go to the paired devices in place of Discord.'
});

export function createSwitchWatch({ read, store, alert, event = null, feed = null, now = () => Date.now(), mono = () => performance.now(), log = console.log, retryMs = SWITCH_ALERT_RETRY_MS, graceMs = FEED_GRACE_MS, tellGapMs = FEED_TELL_GAP_MS }) {
  let last = null;        // { on, since }
  let owed = null;        // the alert kind not yet sent
  let triedAt = null;     // when it was last tried, on `mono`
  let sending = false;
  let saveSaid = false;
  let toldUpTo = null;    // the newest disagreeing post told, ms (kept in the record)
  let feedToldAt = null;  // when a disagreement was last told, on `mono`
  let feedSpell = false;  // a disagreement's log line was said for this switch spell
  let eventSaid = false;

  const save = async () => {
    try {
      await store.write({ on: last.on, since: last.since, ...(toldUpTo === null ? {} : { feedToldUpTo: toldUpTo }) });
      saveSaid = false;
    } catch (err) {
      if (!saveSaid) log(`discord switch: its record could not be written (${typeof err?.code === 'string' ? err.code : 'error'}); a restart may tell its state again`);
      saveSaid = true;
    }
  };
  const tell = async () => {
    if (owed === null || sending) return;
    const m = mono();
    if (triedAt !== null && m - triedAt < retryMs) return;
    const kind = owed;
    triedAt = m;
    sending = true;
    let sent = false;
    try { sent = (await alert(kind)) === true; } catch { sent = false; }
    sending = false;
    if (owed !== kind) return; // a newer change took its place while this one went
    if (sent) {
      owed = null;
      triedAt = null;
      log(`discord switch: told (${kind})`);
    } else {
      log(`discord switch: telling the owner failed (${kind}); tried again on a pass at least ${Math.round(retryMs / 60e3)} min on`);
    }
  };
  // The lead's event (lib/events.mjs, `discord`): asked once, never awaited past its own
  // answer; a throw or a refusal is said once until one goes.
  const toLead = async (kind, fields) => {
    if (typeof event !== 'function') return;
    let status;
    try { status = (await event(kind, fields))?.status ?? 'none'; } catch (err) { status = err?.code ?? err?.name ?? 'error'; }
    if (status === 'made' || status === 'held' || status === 'off') { eventSaid = false; return; }
    if (!eventSaid) log(`discord switch: the event to the lead was not made (${status})`);
    eventSaid = true;
  };
  const changed = async (on, kind) => {
    last = { on, since: now() };
    owed = kind;
    triedAt = null;
    toldUpTo = null;
    feedToldAt = null;
    feedSpell = false;
    await save();
    await toLead(kind, { since: last.since });
    await tell();
  };

  // The feed check (above): one log line a spell, one event for newer posts at most
  // every tellGapMs. A read that fails or a feed that is off says nothing here (the
  // reader logs its own folder problems).
  // Called from a pass only, so after the start's read (`last` is set).
  async function checkFeed() {
    if (!feed) return;
    let got;
    try { got = await feed.read(); } catch { return; }
    if (got?.status !== 'ok') return;
    const posts = [...(Array.isArray(got.posts) ? got.posts : []), ...Object.values(got.pinned ?? {}).filter(Boolean)];
    const found = feedDisagrees(last, posts, { graceMs });
    if (found === null) return;
    if (!feedSpell) { feedSpell = true; log(feedLine(found.kind, found.n, last.since)); }
    if (toldUpTo !== null && found.newestAt <= toldUpTo) return;
    const m = mono();
    if (feedToldAt !== null && m - feedToldAt < tellGapMs) return;
    feedToldAt = m;
    toldUpTo = found.newestAt;
    await save();
    await toLead(found.kind, { since: last.since, n: found.n });
  }

  async function start() {
    const saved = await store.read().catch(() => ({}));
    const had = typeof saved?.on === 'boolean' && Number.isFinite(saved?.since) ? saved : null;
    const { on } = read();
    if (had !== null && had.on === on) {
      last = { on, since: had.since };
      if (Number.isFinite(had.feedToldUpTo)) toldUpTo = had.feedToldUpTo;
    } else if (had !== null) {
      log(`discord switch: it reads ${on ? 'on' : 'off'} at start, ${on ? 'off' : 'on'} in the record: a change while the server was down`);
      await changed(on, on ? 'on' : 'off');
    } else if (on) {
      log('discord switch: it reads on at start, with no record of when that began');
      await changed(on, 'start-on');
    } else {
      last = { on, since: now() };
      await save();
    }
    return view();
  }

  async function pass() {
    if (last === null) return;
    const { on } = read();
    if (on !== last.on) {
      log(`discord switch: it now reads ${on ? 'on (Discord is switched off)' : 'off (Discord is on)'}`);
      await changed(on, on ? 'on' : 'off');
      return;
    }
    await tell();
    await checkFeed();
  }

  const view = () => (last === null ? null : { on: last.on, since: last.since });
  return { start, pass, view };
}
