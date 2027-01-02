// "Discord: what is left" ("single pane" build 49; NEXT §210): how far switching Discord off is,
// as rows of facts, each read at the moment the page asks. Read-only on everything it reports: it
// makes no switch, no start setting, no board write and no event. The page's words are
// web/src/lib/orbit/retire.js; who may read it is lib/retire-routes.mjs.
//
// Seven rows this server reads itself, in the order they are done in (the fire drill passes only with
// the three above it in place, lib/drill-text.mjs, and is held in one of the seven days):
//
//   backup   the lead's backup alerts are set up, and the owner said that a test arrived
//   iphone   an iPhone is counted for notifications, and has them on
//   feeds    the feeds' switch reads "JarvisOS only" (lib/discord-switch.mjs)
//   drill    the newest fire drill with a verdict passed, in the last DRILL_FOR_MS
//   days     CLEAN_DAYS counted days since the feeds left Discord, every alert on them sent, at least
//            CLEAN_ALERTS of them and one critical (lib/reached.mjs, proof)
//   channel  the lead is connected through JarvisOS now, with his channel's version
//   agents   every agent on the roster has posted in the Feed, at any time, and the Feed got a post
//            from one of them in the last FEED_FOR_MS: that posts arrive, not that each was busy
//
// and one for each of config's `retire.steps`: board items named by their full ids, each done when
// its lane is "done" or the archive has it.
//
// The Feed leaves old posts out for room, so when each agent was first seen in it is kept in
// data/retire.json: one proven once stays proven. A record that can't be read proves nobody and
// clears nobody ("never posted" is not said) until every agent is in it again.
//
// A row is 'done', 'open' or 'unknown', and **every doubt is 'unknown'**: a read that throws, takes
// longer than READ_MS, answers another shape, or can't see enough to say. The page says "can't tell"
// for it and never counts it. A row that is plainly not done is 'open' whatever else is unread.
//
// Discord itself is off once three things hold: the start's own switch (PLUGIN_SWITCH_NAME, a plain
// file only the owner makes, by hand or with Face ID in Switches (lib/start-switch.mjs), read by the same
// rule as the feeds' switch), a start of the lead since,
// which says in launch.json that it left Discord out (`"discord": false`; a later file alone shows
// only that he started), and the feeds' switch. The two files' own times are compared; both are in the
// folder that the agent fence guards whole. The first time that is seen is kept in data/retire.json,
// the card says so for SAID_FOR_MS, with the count of the alerts since (`count`, lib/reached.mjs), and
// then `state` is 'gone' and the lead gets the numbers once. A switch made after that time is a new
// switch day. Plainly back on, the rows are back; a read that fails changes neither.
import { lstatSync } from 'node:fs';
import { PLAIN_VERSION } from './channel-health.mjs';
import { readDiscordSwitch, SWITCH_WHY_WORDS } from './discord-switch.mjs';
import { readOwnFile } from './own-file.mjs';
import { AGENT_KEY } from './roster.mjs';
import { CLEAN_ALERTS, CLEAN_DAYS } from './reached.mjs';

export const PLUGIN_SWITCH_NAME = 'discord-plugin-off';
export const LAUNCH_NAME = 'launch.json';
export const LAUNCH_MAX_BYTES = 1024;
export const DAY_MS = 24 * 3600e3;
export const DRILL_FOR_MS = 14 * DAY_MS;
export const FEED_FOR_MS = 7 * DAY_MS;
export const SAID_FOR_MS = 14 * DAY_MS; // how long the card stands once Discord is off
// A time further ahead than this is a clock's or a hand's mistake, and proves nothing.
export const AHEAD_MS = 10 * 60e3;
export const READ_MS = 6e3;      // one row's read; the Keychain can hang for longer
export const KEEP_MS = 10e3;     // asks closer together than this share one answer
export const STEPS_MAX = 6;
export const STEP_ITEMS_MAX = 12;
export const STEP_NAME_MAX = 80;
export const RETIRE_FILE_MAX_BYTES = 4096;
export const SEEN_MAX = 60;      // agents kept as seen; that many of the longest keys fit in the file
export const ROWS = Object.freeze(['backup', 'iphone', 'feeds', 'drill', 'days', 'channel', 'agents']);

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const errorOf = err => err?.code ?? err?.name ?? 'error';
const ITEM_ID = /^[0-9A-Za-z-]{8,64}$/;
const isName = v => typeof v === 'string' && v.trim() !== '' && v.length <= STEP_NAME_MAX && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(v);

// config.json's optional `retire` block: `{ "steps": [{ "name": "…", "items": ["<board id>", …] }] }`
// adds a row for each step; `{ "off": true }` takes the card out. No block: the server's own seven. A
// step that can't be read stays as a row that can't be told (`items` null), so that a slip in config
// never makes the list look shorter than it is.
export function readRetireConfig(config) {
  const raw = config?.retire;
  if (raw === undefined || raw === null) return { on: true, steps: [], problems: [] };
  if (!isObject(raw)) return { on: true, steps: [{ name: null, items: null }], problems: ['retire must be an object; its steps show as "can\'t tell"'] };
  if (raw.off === true) return { on: false, steps: [], problems: [] };
  const problems = [];
  if (raw.off !== undefined && raw.off !== false) problems.push('retire.off must be true or false; the card stays');
  if (raw.steps === undefined) return { on: true, steps: [], problems };
  if (!Array.isArray(raw.steps)) return { on: true, steps: [{ name: null, items: null }], problems: [...problems, 'retire.steps must be a list; it shows as "can\'t tell"'] };
  if (raw.steps.length > STEPS_MAX) problems.push(`retire.steps holds more than ${STEPS_MAX}; the rest show as one row that can't be told`);
  const steps = raw.steps.slice(0, STEPS_MAX).map((s, i) => {
    const name = isName(s?.name) ? s.name.trim() : null;
    const items = Array.isArray(s?.items) && s.items.length > 0 && s.items.length <= STEP_ITEMS_MAX && s.items.every(id => typeof id === 'string' && ITEM_ID.test(id)) ? [...new Set(s.items)] : null;
    if (name === null || items === null) problems.push(`retire.steps[${i}] must be { "name": up to ${STEP_NAME_MAX} characters, "items": 1 to ${STEP_ITEMS_MAX} full board ids }; it shows as "can't tell"`);
    return { name, items: name === null ? null : items };
  });
  if (raw.steps.length > STEPS_MAX) steps.push({ name: null, items: null });
  return { on: true, steps, problems };
}

const done = (id, facts = {}) => ({ id, state: 'done', ...facts });
const open = (id, why, facts = {}) => ({ id, state: 'open', why, ...facts });
const unknown = (id, facts = {}) => ({ id, state: 'unknown', ...facts });
const past = (at, now) => Number.isFinite(at) && at > 0 && at <= now + AHEAD_MS;

// ---- one small function a row; each takes what its read answered ----

// `s` is lib/backup-topic.mjs's status(). Its proof is the owner's own word that a test arrived, and
// a name changed since has none.
export function backupRow(s, now) {
  if (s?.topic === 'none') return open('backup', 'none');
  if (s?.topic !== 'here') return unknown('backup');
  if (s.provenAt === null) return open('backup', 'untested');
  return past(s.provenAt, now) ? done('backup', { at: s.provenAt }) : unknown('backup');
}

// `list`: the paired devices that count, each { name, push }: `push` is whether a notification can
// be sent to it now.
export function iphoneRow(list) {
  if (!Array.isArray(list) || !list.every(d => typeof d?.name === 'string' && typeof d.push === 'boolean')) return unknown('iphone');
  if (list.length === 0) return open('iphone', 'none');
  const on = list.find(d => d.push);
  return on ? done('iphone', { name: on.name }) : open('iphone', 'push', { name: list[0].name });
}

// `r` is readDiscordSwitch's { on, why }; `since` when this server first saw it so, or null.
export function feedsRow(r, since = null) {
  if (r?.on === true) return done('feeds', { at: Number.isFinite(since) ? since : null });
  if (r?.on !== false) return unknown('feeds');
  if (r.why === 'missing') return open('feeds', 'both');
  return Object.hasOwn(SWITCH_WHY_WORDS, r.why ?? '') ? open('feeds', 'odd') : unknown('feeds');
}

// `list` is lib/drill.mjs's results(), oldest first: { darkAt, state, alert, closed }. The newest
// closed one that says something decides: a drill not passed ends what an older pass showed; one
// left unanswered, one cut short, or a practice run, neither gives a pass nor takes one away. What he has not
// finished answering is no result yet.
export function drillRow(list, now) {
  if (!Array.isArray(list) || !list.every(d => past(d?.darkAt, now) && typeof d.state === 'string')) return unknown('drill');
  if (list.length === 0) return open('drill', 'none');
  const facts = d => ({ at: d.darkAt, alert: d.alert === 'yes' || d.alert === 'no' ? d.alert : null });
  const last = list.at(-1), said = list.findLast(d => d.closed === true && (d.state === 'passed' || d.state === 'failed')) ?? null;
  if (said?.state === 'passed') return now - said.darkAt <= DRILL_FOR_MS ? done('drill', facts(said)) : open('drill', 'old', facts(said));
  if (last.closed !== true) return open('drill', 'answers', facts(last));
  if (said !== null) return open('drill', 'failed', facts(said));
  return open('drill', last.state === 'practice' || last.state === 'short' ? last.state : 'unfinished', facts(last));
}

// `r` is the feeds' switch's { on, why }, and `p` the count's proof since then (lib/reached.mjs), or null
// for one that can't tell or does not run. Whether `day` counts is told when it is over, so on the first
// it is day 1 with none clean yet.
export function daysRow(r, p) {
  const feeds = feedsRow(r).state;
  if (feeds === 'open') return open('days', 'feeds');
  if (feeds !== 'done' || !isObject(p) || ![p.clean, p.alerts, p.critical, p.ntfy, p.criticalNtfy, p.late, p.lost].every(n => Number.isInteger(n) && n >= 0) || typeof p.waits !== 'boolean') return unknown('days');
  const facts = { of: CLEAN_DAYS, day: Math.min(p.clean + 1, CLEAN_DAYS), clean: p.clean, alerts: p.alerts, critical: p.critical, ntfy: p.ntfy, criticalNtfy: p.criticalNtfy, late: p.late, miss: p.miss ?? null, lost: p.lost, stop: p.stop ?? null, today: p.today === true };
  if (p.waits) return open('days', facts.miss === null ? 'late' : 'again', facts);
  if (p.clean < CLEAN_DAYS) return open('days', 'days', facts);
  return p.alerts < CLEAN_ALERTS || p.critical < 1 ? open('days', 'few', { ...facts, least: CLEAN_ALERTS }) : done('days', facts);
}

// `line` is lib/chat-socket.mjs's channelLine. The version is the channel's own text: a plain one or none.
export function channelRow(line) {
  if (typeof line?.connected !== 'boolean') return unknown('channel');
  if (!line.connected) return open('channel', 'away');
  return done('channel', { version: typeof line.version === 'string' && PLAIN_VERSION.test(line.version) ? line.version : null });
}

// Each roster agent's newest post in the Feed as it is now, by key, or null when the Feed can't be
// read. `feed` is lib/feed.mjs's answer: whose a post is, is that reader's word (the agent's own file,
// and a line that agrees). `agents`: the roster's { key, name }.
export function newestPosts(feed, agents, now) {
  if (feed?.status !== 'ok' || !Array.isArray(feed.posts) || !Array.isArray(agents) || agents.length === 0) return null;
  const newest = new Map(), keys = new Set(agents.map(a => a.key));
  for (const p of [...feed.posts, ...Object.values(feed.pinned ?? {})]) if (keys.has(p?.agent) && past(p.at, now) && !(newest.get(p.agent) >= p.at)) newest.set(p.agent, p.at);
  return newest;
}

// `seen`: when each agent was first seen in the Feed, by key; `sure` false when that record may have
// lost one. Done says that every agent's posts arrive, and that they do now; an agent who posts seldom
// is no reason against it. "Never posted" is said only when nothing could hide a post: a file that
// can't be read, old posts left out for room, or a record that is not whole.
export function agentsRow(feed, agents, now, seen = new Map(), sure = true) {
  const newest = newestPosts(feed, agents, now);
  if (newest === null) return unknown('agents');
  const of = agents.length;
  if (!(now - Math.max(...newest.values()) <= FEED_FOR_MS)) {
    // What was left out for room is older than all that is here.
    const all = feed.unreadable === 0 && (feed.dropped === 0 || feed.posts.some(p => past(p?.at, now)));
    return all ? open('agents', 'silent', { of }) : unknown('agents');
  }
  const never = agents.filter(a => !newest.has(a.key) && !seen.has(a.key));
  if (never.length > 0) return sure && feed.unreadable === 0 && feed.dropped === 0 ? open('agents', 'never', { of, never: never.map(a => a.name) }) : unknown('agents');
  // The one longest without a post, as a plain fact: one with none left to show comes first.
  const [q] = agents.map(a => ({ name: a.name, at: newest.get(a.key) ?? null, since: seen.get(a.key) ?? null })).sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
  return done('agents', { of, quietest: feed.unreadable === 0 ? q : null });
}

// `lanes`: a Map from a board id to 'done' or 'open', or null when the board can't be read.
export function stepRow(step, i, lanes) {
  const id = `step-${i + 1}`, name = step.name;
  if (step.items === null || !(lanes instanceof Map)) return unknown(id, { name });
  const at = step.items.map(x => lanes.get(x) ?? null);
  const facts = { name, of: at.length, ready: at.filter(l => l === 'done').length, missing: at.filter(l => l === null).length };
  if (at.includes('open')) return open(id, 'items', facts);
  return facts.missing > 0 ? unknown(id, facts) : done(id, facts);
}

// The board's items and the archive's as `lanes`. An item in the archive was done when it went there;
// the board's own word comes first.
export function lanesOf(board, archived) {
  if (!Array.isArray(board)) return null;
  const lanes = new Map();
  if (Array.isArray(archived)) for (const t of archived) if (typeof t?.id === 'string') lanes.set(t.id, 'done');
  for (const t of board) if (typeof t?.id === 'string') lanes.set(t.id, t.lane === 'done' ? 'done' : 'open');
  return lanes;
}

// Whether Discord itself is off, from the three reads: `plugin` { on, why, at } (`at`: the file's own
// time), `launch` { at, discord } (readLaunch), `feeds` the feeds' switch's { on, why }. 'off', a plain
// word for what is still missing, or 'unknown'. A start that does not say that it left Discord out
// ('unsaid', as one from before the switch does) or says that it did not ('kept') is not off. Nor is a
// switch made anew over a start that had left Discord out ('again'), until he starts once more.
export function switchOf({ plugin, launch, feeds }) {
  if (plugin?.on === false && plugin.why === 'missing') return 'none';
  if (plugin?.on === false && Object.hasOwn(SWITCH_WHY_WORDS, plugin.why ?? '')) return 'odd';
  if (plugin?.on !== true || !Number.isFinite(plugin.at)) return 'unknown';
  if (!Number.isFinite(launch?.at)) return 'unknown';
  if (launch.at <= plugin.at) return launch.discord === false ? 'again' : 'waits';
  if (launch.discord !== false) return launch.discord === true ? 'kept' : 'unsaid';
  const f = feedsRow(feeds).state;
  return f === 'done' ? 'off' : f === 'open' ? 'feeds' : 'unknown';
}

// The start's switch, read by the feeds' switch's rule. `lstat` is for tests.
export function readPluginSwitch(path, { lstat = lstatSync, uid = process.getuid() } = {}) {
  let at = null;
  const r = readDiscordSwitch(path, { uid, lstat: p => { const st = lstat(p); at = st.mtimeMs; return st; } });
  return { ...r, at: r.on ? at : null };
}
// What the lead's last start wrote: { at, discord }, `at` the file's own time and `discord` its field of
// that name when it is a boolean (false: this start left the Discord plugin out), else null. Null for
// a file that is not there or not plainly the owner's own (lib/own-file.mjs: no link, nobody else can
// write it), is longer than LAUNCH_MAX_BYTES, or is not a JSON object.
export async function readLaunch(path, { uid = process.getuid() } = {}) {
  const file = await readOwnFile(path, { uid, max: LAUNCH_MAX_BYTES });
  if (typeof file === 'string') return null;
  let v = null;
  try { v = JSON.parse(file.raw); } catch { return null; }
  return isObject(v) ? { at: file.st.mtimeMs, discord: typeof v.discord === 'boolean' ? v.discord : null } : null;
}

// Plainly no file under this name. lib/sent-store.mjs answers {} for one it can't read as well.
export function fileGone(path, { lstat = lstatSync } = {}) {
  try { lstat(path); return false; } catch (err) { return err?.code === 'ENOENT'; }
}
// Whether an empty list of drills means that none is kept: a ledger that is there without a list is
// not read, and none at all is a plain none.
export async function ledgerPlain(store, path, opts = {}) {
  return Array.isArray((await store.read())?.drills) || fileGone(path, opts);
}

// What a source answers, or null: a throw, a source that isn't there and one that takes longer than `ms`
// are all "not read".
export async function inTime(fn, ms) {
  let timer = null;
  try {
    const late = new Promise(ok => { timer = setTimeout(ok, ms, null); });
    return (await Promise.race([(async () => fn())(), late])) ?? null;
  } catch { return null; } finally { clearTimeout(timer); }
}

// `reads` has one function a source, each asked only when the page asks; any may throw, wait or be
// missing: backup(), iphones(), feeds(), feedsSince(), drills(), proof(), channel(), feed(), board(),
// archived(), plugin(), launch(). `count` is lib/reached.mjs's, or null for none; `tell(fields)` the lead's
// one event of its numbers, `{ status }`. `store` is lib/sent-store.mjs's on data/retire.json, `gone`
// whether that file is plainly not there (fileGone). The file: { offAt?, seen: { "<agent>": ms },
// part?: true, told?: true }, `told` once the lead has the numbers, `part` while the record of who was seen may have lost one.
export function createRetire({ steps = [], agents = [], reads = {}, store, gone = () => false, now = Date.now, readMs = READ_MS, keepMs = KEEP_MS, log = console.error, count = null, tell = null, saidMs = SAID_FOR_MS }) {
  let offAt = null;      // when Discord was first seen off, or null
  let told = false;      // the lead has had the numbers of this switch day
  let seen = new Map();  // when each agent was first seen in the Feed, by key
  let sure = false;      // that `seen` holds everyone who ever was; true once every agent is in it
  let unsaved = false, saving = null, saveSaid = false;
  let kept = null, asking = null;

  const ask = name => inTime(() => reads[name]?.(), readMs);
  const write = async () => {
    unsaved = false;
    try { await store.write({ ...(offAt === null ? {} : { offAt, ...(told ? { told } : {}) }), seen: Object.fromEntries(seen), ...(sure ? {} : { part: true }) }); saveSaid = false; } catch (err) {
      unsaved = true;
      if (!saveSaid) log(`retire: data/retire.json could not be saved (${errorOf(err)}); a restart may say again that Discord is off, and forget who has posted`);
      saveSaid = true;
    }
  };
  // One write at a time; the answer waits for it no longer than for a read. What could not be written
  // is tried again at the next look.
  const save = async () => {
    if (!unsaved) return;
    saving ??= write().finally(() => { saving = null; });
    await inTime(() => saving, readMs);
  };
  const noteSeen = (feed, at) => {
    for (const key of newestPosts(feed, agents, at)?.keys() ?? []) if (!seen.has(key) && seen.size < SEEN_MAX) { seen.set(key, at); unsaved = true; }
    if (!sure && agents.length > 0 && agents.every(a => seen.has(a.key))) sure = unsaved = true;
  };

  // The three reads that say whether Discord is off, and what follows from them.
  async function stand(at) {
    const [plugin, launch, feeds] = await Promise.all([ask('plugin'), ask('launch'), ask('feeds')]);
    const sw = switchOf({ plugin, launch, feeds });
    // A switch made since then: he had it back on, and nobody asked in between.
    if (sw === 'off' && (offAt === null || plugin.at > offAt)) { offAt = at; told = false; unsaved = true; }
    // A read that failed is no sign that Discord is back.
    if (sw !== 'off' && sw !== 'unknown' && offAt !== null) { offAt = null; unsaved = true; }
    // Not known, with no switch day kept, is no word that Discord is on.
    if (offAt !== null || sw !== 'unknown') count?.mark(offAt);
    if (offAt !== null) await save();
    return { sw, feeds };
  }

  async function look() {
    const at = now();
    const { sw, feeds } = await stand(at);
    const counted = count === null ? {} : { count: count.view() };
    if (offAt !== null) return at - offAt < saidMs ? { state: 'off', at, rows: [], ...counted } : { state: 'gone', at, rows: [] };
    const [backup, iphones, since, drills, proof, channel, feed, board, archived] = await Promise.all(
      ['backup', 'iphones', 'feedsSince', 'drills', 'proof', 'channel', 'feed', ...(steps.length > 0 ? ['board', 'archived'] : [])].map(ask));
    noteSeen(feed, at);
    await save();
    const lanes = steps.length > 0 ? lanesOf(board, archived) : null;
    const rows = [
      backupRow(backup, at), iphoneRow(iphones), feedsRow(feeds, since), drillRow(drills, at), daysRow(feeds, proof),
      channelRow(channel), agentsRow(feed, agents, at, seen, sure && seen.size < SEEN_MAX), ...steps.map((s, i) => stepRow(s, i, lanes))
    ];
    return { state: 'left', at, switch: sw, steps: steps.length > 0, rows, ...counted };
  }

  // Looked at by a timer too, so that the count begins and ends with nobody at the page. Once the card
  // is gone the lead gets the numbers, one time. It is asked for at each look until it was made: the
  // event has a name of its own, so asking twice, or after a restart, makes no second one.
  async function pass() {
    const at = now();
    count?.ran();
    await stand(at);
    await save();
    if (offAt === null || told || count === null || tell === null || at - offAt < saidMs) return;
    const v = count.view();
    const day = offAt;
    if (v?.off !== true) return;
    const { status } = (await tell({ ...v, days: Math.round((at - day) / DAY_MS) })) ?? {};
    if (status !== 'made' || offAt !== day) return;
    told = unsaved = true;
    await save();
  }

  return {
    pass,
    async load() {
      const v = await store.read();
      offAt = past(v?.offAt, now()) ? v.offAt : null;
      told = offAt !== null && v.told === true;
      // One bad entry and none of the list is taken: it is not as this server wrote it.
      const list = isObject(v?.seen) ? Object.entries(v.seen) : null;
      const good = list !== null && list.length <= SEEN_MAX && list.every(([key, at]) => AGENT_KEY.test(key) && past(at, now()));
      seen = new Map(good ? list : []);
      sure = good ? v.part !== true : gone();
      if (!good && !sure) log('retire: data/retire.json could not be read as written; who has posted in the Feed is recorded again from here');
    },
    // The page's picture. One look at a time, shared.
    view() {
      const at = now();
      if (kept !== null && at >= kept.at && at - kept.at < keepMs) return Promise.resolve(kept.value);
      asking ??= look().then(value => { kept = { at: value.at, value }; return value; }).finally(() => { asking = null; });
      return asking;
    }
  };
}
