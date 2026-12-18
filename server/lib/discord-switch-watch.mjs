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
// - `view()` is `{ on, since }` for the page (since: the first-seen time in ms), or null
//   before the start's read.
// Not here yet (NEXT §131): the event to the lead, the Feed tab's banner, and the check
// that feed lines' own `discord` field agrees with this read.
export const SWITCH_WATCH_MS = 60e3;
export const SWITCH_ALERT_RETRY_MS = 15 * 60e3;
export const SWITCH_STATE_FILE = 'discord-switch.json';

// The fixed words of each alert (no path, no time, no count).
export const SWITCH_WORDS = Object.freeze({
  on: 'Discord is switched off: the discord-feeds-off file is in the JarvisOS state folder. Posts stay in the Feed tab, and the JarvisOS server\'s alerts go to the paired devices in place of Discord.',
  off: 'Discord is switched back on: the discord-feeds-off file is gone. Posts and alerts go to Discord again.',
  'start-on': 'The JarvisOS server started with Discord switched off (the discord-feeds-off file is in the JarvisOS state folder) and no record of when that began. Posts stay in the Feed tab, and its alerts go to the paired devices in place of Discord.'
});

export function createSwitchWatch({ read, store, alert, now = () => Date.now(), mono = () => performance.now(), log = console.log, retryMs = SWITCH_ALERT_RETRY_MS }) {
  let last = null;        // { on, since }
  let owed = null;        // the alert kind not yet sent
  let triedAt = null;     // when it was last tried, on `mono`
  let sending = false;
  let saveSaid = false;

  const save = async () => {
    try {
      await store.write({ on: last.on, since: last.since });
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
  const changed = async (on, kind) => {
    last = { on, since: now() };
    owed = kind;
    triedAt = null;
    await save();
    await tell();
  };

  async function start() {
    const saved = await store.read().catch(() => ({}));
    const had = typeof saved?.on === 'boolean' && Number.isFinite(saved?.since) ? saved : null;
    const { on } = read();
    if (had !== null && had.on === on) {
      last = { on, since: had.since };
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
  }

  const view = () => (last === null ? null : { on: last.on, since: last.since });
  return { start, pass, view };
}
