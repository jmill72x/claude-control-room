// "Start Jarvis without Discord", the last row of Switches (docs/readme/start-without-discord.md): the
// owner makes or removes the file that the lead's start reads, with Face ID, where he had to make it by
// hand at the Mac mini. The file is lib/retire.mjs's PLUGIN_SWITCH_NAME, and it is the row's whole state:
// switches.json and config are never asked. Who may change it is lib/switches-routes.mjs.
//
// What holds:
// - Every doubt reads as "Discord stays on": only a regular file of this user's, by lstat, is on
//   (readPluginSwitch, the start's own rule). Anything else at its place is left alone, and refused.
// - Off is one-way open: while the file is a plain one nothing here refuses to take it away, also with the
//   lead away, his last start unreadable or an older release running.
// - On is refused while one of STOPS holds (`stops`): asked for by the routes before Face ID and again with
//   the answer, and here once more right before the write.
// - A file that is there is never written, touched or replaced: its time says when he turned it on, and
//   the Discord card compares it with the last start's.
// - Nothing here starts, stops or restarts the lead. The change counts from his next start.
import { open, unlink } from 'node:fs/promises';
import { readDiscordSwitch, isOddSwitch } from './discord-switch.mjs';
import { readPluginSwitch, readLaunch, backupRow, iphoneRow, feedsRow, drillRow, daysRow, inTime, READ_MS } from './retire.mjs';

export const CHANNEL_FLAG_NAME = 'channel-enabled';
export const APPROVALS_FLAG_NAME = 'approvals-enabled';

// Why it can't be turned on now, in the order the page says them. web/src/lib/orbit/start-switch.js has the
// same words, and a test holds the two equal.
export const STOPS = Object.freeze({
  release: 'Not set up on the Mac mini yet: Jarvis has not started on a release that knows this switch.',
  launch: 'What Jarvis\'s last start wrote can\'t be read right now, so this can\'t be turned on.',
  away: 'Jarvis is not connected to JarvisOS now. Without Discord he could be out of your reach, so this can\'t be turned on until he is.',
  channel: 'His connection to JarvisOS is not switched on at the Mac mini, so without Discord he would start with no chat at all. This can\'t be turned on.',
  approvals: 'Approval cards in JarvisOS are not switched on at the Mac mini, so without Discord none would reach you. This can\'t be turned on.',
  allow: 'JarvisOS can\'t take your Allow on an approval card now. Without Discord you could allow one only in the Claude app or at the Mac mini, so this can\'t be turned on.'
});
export const START_WORDS = Object.freeze({
  odd: 'There is something at this switch\'s place on the Mac mini that is not its file, so nothing was changed, and Jarvis starts with Discord. It has to be looked at there.',
  notSaved: 'That could not be saved on the Mac mini, so nothing changed. Try again.'
});

// Where things stand, from the file and what the last start wrote, never from one alone:
//   'with', 'without'          as set, and so his last start was (not: that it went well)
//   'waits-on', 'waits-off'    set, and he has not started since: he still runs the other way
//   'kept'                     set, and a start since kept Discord on all the same
//   'unknown'                  can't tell
// The file gone while he still runs without Discord is 'waits-off': the Discord card's own reading
// (switchOf) says "none" for it.
export function standOf(plugin, launch) {
  if (plugin?.on !== true && plugin?.why !== 'missing') return 'unknown';
  if (launch === null) return 'unknown';
  if (!plugin.on) return launch.discord === false ? 'waits-off' : 'with';
  if (launch.discord === false) return 'without';
  if (launch.discord !== true) return 'unknown';
  return launch.at > plugin.at ? 'kept' : 'waits-on';
}

// The five rows of the Discord card he is shown and not stopped by, and what goes back with his tap: each
// that is not done, with why. A row that can't be read is "can't tell", never left out.
export const knowingOf = cards => cards.filter(c => c.state !== 'done').map(c => `${c.id}:${c.state === 'open' ? c.why : 'unknown'}`);

// `hears()`: whether the lead is connected through JarvisOS now, as GET /api/health reads it. `allows()`:
// whether the server would take an Allow on a card now, its own answer (approvals.status().mode), which has
// config, the kill file, a test's cap and what his channel says it delivers in it. The two flag files are for
// his next start, which reads them. `reads`: the Discord card's own sources (backup, iphones, feeds, drills, proof);
// any may throw, wait or be missing.
export function createStartSwitch({ path, launchPath, channelPath, approvalsPath, hears, allows = () => false, reads = {}, now = Date.now, uid = process.getuid(), readMs = READ_MS }) {
  const file = () => readPluginSwitch(path, { uid });
  const launch = () => readLaunch(launchPath, { uid });
  const plainly = fn => { try { return fn() === true; } catch { return false; } };
  const plain = flag => readDiscordSwitch(flag, { uid }).on;
  const stopsOf = last => [
    ...(last === null ? ['launch'] : last.discord === null ? ['release'] : []),
    ...(plainly(hears) ? [] : ['away']),
    ...(plain(channelPath) ? [] : ['channel']),
    ...(plain(approvalsPath) ? [] : ['approvals']),
    ...(plainly(allows) ? [] : ['allow'])
  ];
  const stops = async () => stopsOf(await launch());

  async function cards() {
    const at = now();
    const [backup, iphones, feeds, drills, proof] = await Promise.all(['backup', 'iphones', 'feeds', 'drills', 'proof'].map(name => inTime(() => reads[name]?.(), readMs)));
    return [backupRow(backup, at), iphoneRow(iphones), feedsRow(feeds), drillRow(drills, at), daysRow(feeds, proof)];
  }

  const refused = (status, code, error) => ({ ok: false, status, code, error });
  async function set(value) {
    const before = file();
    if (isOddSwitch(before)) return refused(409, `odd: ${before.why}`, START_WORDS.odd);
    if (value === 'on') {
      const [stop] = await stops();
      if (stop !== undefined) return refused(409, `refused: ${stop}`, STOPS[stop]);
      // Never over anything: O_EXCL. One made in between by hand is the state asked for.
      try { await (await open(path, 'wx', 0o600)).close(); } catch (err) { if (err?.code !== 'EEXIST') return refused(507, err?.code ?? 'error', START_WORDS.notSaved); }
    } else if (before.on) {
      try { await unlink(path); } catch (err) { if (err?.code !== 'ENOENT') return refused(507, err?.code ?? 'error', START_WORDS.notSaved); }
    }
    const after = file();
    if (isOddSwitch(after)) return refused(409, `odd: ${after.why}`, START_WORDS.odd);
    if (after.on !== (value === 'on')) return refused(507, 'not as asked', START_WORDS.notSaved);
    return { ok: true, at: after.at ?? now() };
  }

  return {
    // What lib/switches.mjs asks for a row of its own (OWN_ROWS).
    row: { read: () => { const f = file(); return { value: f.on ? 'on' : 'off', at: f.at, odd: isOddSwitch(f) ? f.why : null }; }, set },
    stops, cards,
    // The page's picture.
    async view() {
      const [last, rows] = await Promise.all([launch(), cards()]);
      return { stand: standOf(file(), last), stops: stopsOf(last), cards: rows };
    }
  };
}
