// "Outside the setup" ("single pane" build 53; docs/next/2026-12-25-outside-the-setup.md): how the
// projects outside JarvisOS are doing, each in its own words. A project's own job leaves one small
// file in a folder of this server's, and the page shows its lines under that project's chip. The
// file, for those who write one, is docs/readme/outside-the-setup.md:
//
//   <state folder>/outside/<any name>.json
//   { "v": 1, "area": "Garden", "at": <ms>, "goodForHours": 48,
//     "lines": [{ "text": "…", "to": "posts" | "chat" }] }
//
// The folder is made at the server's start, 0700, and is read only while it is a folder of this
// user's that nobody else can open: a link, another user's or a looser one is refused, never put
// right, since something else made it so. A file is read by the shared rule (lib/own-file.mjs).
//
// The words are another program's. They go to a paired device as plain text and nowhere else: not
// into /api/dashboard, not into a notification, not to the lead. A file wrong in any field is left
// out whole, and the log says why in fixed words: not the file's name, not its text.
import { lstat, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { readOwnFile } from './own-file.mjs';
import { hasHiddenChars } from './hidden-chars.mjs';

export const OUTSIDE_DIR = 'outside'; // in the state folder
export const FILES_MAX = 8;
export const FILE_MAX = 4096;         // bytes
export const LINES_MAX = 3;
export const TEXT_MAX = 100;          // code points
export const HOURS_MAX = 24 * 366;
// Not written for this long: its words leave, and the page says since when.
export const SILENT_MS = 14 * 24 * 3600e3;
// The writer and this server share one clock; a moment ahead is a write under way.
export const AHEAD_MS = 60e3;
export const TO = Object.freeze(['posts', 'chat']);

// A name that starts with a dot is a file still being written, and no name can be a path.
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,80}\.json$/;
// Three accent marks or more on one letter: a stack that is drawn over the lines above it. No name
// needs more than two, written out as marks.
const STACKED = /\p{M}{3}/u;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// What is wrong with the folder, in fixed words, or null. `lstat`, so a link is seen as one.
async function folderProblem(dir, uid) {
  let st;
  try { st = await lstat(dir); } catch (err) { return err?.code === 'ENOENT' ? 'is not there' : `could not be checked (${err?.code ?? 'error'})`; }
  if (st.isSymbolicLink()) return 'is a link';
  if (!st.isDirectory()) return 'is not a folder';
  if (st.uid !== uid) return 'is not owned by the user this server runs as';
  if (st.mode & 0o077) return 'can be opened by other users';
  return null;
}

// Makes the folder, for the server's start. One that is there is left exactly as it is. Its
// parent, the state folder, is made before. Gives what is wrong, or null.
export async function prepareOutside(dir, { uid = process.getuid() } = {}) {
  try { await mkdir(dir, { mode: 0o700 }); } catch (err) { if (err?.code !== 'EEXIST') return `could not be made (${err?.code ?? 'error'})`; }
  return folderProblem(dir, uid);
}

function lineOf(v) {
  if (!isObject(v) || typeof v.text !== 'string') return null;
  if (v.text.trim() === '' || [...v.text].length > TEXT_MAX || hasHiddenChars(v.text, { card: true }) || STACKED.test(v.text)) return null;
  if (v.to !== undefined && !TO.includes(v.to)) return null;
  return { text: v.text.trim(), to: v.to ?? null };
}

// One file's text as `{ row }`, or `{ problem }` in fixed words. A field the contract doesn't
// name is passed over, and never sent on.
export function outsideOf(raw, { tagOwners, now }) {
  let o;
  try { o = JSON.parse(raw); } catch { return { problem: 'it is not JSON' }; }
  if (!isObject(o)) return { problem: 'it is not an object' };
  if (o.v !== 1) return { problem: 'its version is not 1' };
  if (typeof o.area !== 'string' || !Object.hasOwn(tagOwners, o.area)) return { problem: 'its area is nobody\'s' };
  if (!Number.isFinite(o.at) || o.at <= 0) return { problem: 'its time is not a time' };
  if (o.at > now + AHEAD_MS) return { problem: 'its time is in the future' };
  if (!Number.isFinite(o.goodForHours) || o.goodForHours <= 0 || o.goodForHours > HOURS_MAX) return { problem: 'its goodForHours is not a number of hours' };
  if (!Array.isArray(o.lines) || o.lines.length < 1 || o.lines.length > LINES_MAX) return { problem: `it does not hold 1 to ${LINES_MAX} lines` };
  const lines = o.lines.map(lineOf);
  if (lines.includes(null)) return { problem: `a line is not up to ${TEXT_MAX} plain characters with a known "to"` };
  const age = now - o.at;
  const state = age >= SILENT_MS ? 'silent' : age > o.goodForHours * 3600e3 ? 'old' : 'ok';
  return { row: { area: o.area, owner: tagOwners[o.area], at: o.at, state, lines: state === 'silent' ? [] : lines } };
}

// Whether the jobs of an area's owner are gone from this Mac: true, false, or null while that is
// not known. Asked only of words that are no longer fresh: a project whose jobs were all taken out
// (a season that ended) has nothing to add, and "No word from it" would be wrong for ever. A fresh
// file speaks whatever its jobs, since a service that always runs may write one and is no scheduled job. Its jobs are those config's `jobs` gives that owner,
// and any other scheduled label of the same family (its first two parts, "com.example") that
// config gives to nobody. An owner with no job in config is never called gone.
// `labels` is what is scheduled on this Mac now, by the plists in its LaunchAgents folder (a job
// that was only unloaded still counts), or null while it was not read.
export function jobsGone(owner, { jobs, labels }) {
  const own = Object.keys(jobs).filter(l => jobs[l]?.owner === owner);
  if (own.length === 0) return false;
  if (labels === null) return null;
  const family = l => l.split('.').slice(0, 2).join('.');
  const families = new Set(own.map(family));
  return !labels.some(l => own.includes(l) || (!Object.hasOwn(jobs, l) && families.has(family(l))));
}

// `labels()` gives the scheduled labels, or null; `readFile`, `uid` and `now` are for tests.
export function createOutside({ dir, tagOwners = {}, jobs = {}, labels = () => null, readFile = readOwnFile, uid = process.getuid(), now = Date.now, log = console.error }) {
  let folderSaid = null;     // the folder's problem last logged
  let filesSaid = new Map(); // each left-out file's problem last logged, so each is said once

  async function readAll() {
    let problem = await folderProblem(dir, uid), listed = [];
    // A folder that passes and still can't be listed is refused like the rest.
    if (problem === null) { try { listed = await readdir(dir); } catch (err) { problem = `could not be listed (${err?.code ?? 'error'})`; } }
    if (problem !== null) {
      if (folderSaid !== problem) log(`outside: the folder ${problem}; no project's own words on the page`);
      folderSaid = problem;
      return { status: problem === 'is not there' ? 'missing' : 'refused', rows: [] };
    }
    folderSaid = null;
    const names = listed.filter(n => FILE_NAME.test(n)).sort();
    const at = now();
    const said = new Map();
    const leave = (key, why) => {
      if (filesSaid.get(key) !== why) log(`outside: ${why}`);
      said.set(key, why);
    };
    const byArea = new Map();
    for (const name of names.slice(0, FILES_MAX)) {
      const file = await readFile(join(dir, name), { uid, max: FILE_MAX });
      if (file === 'missing') continue; // replaced or removed since the folder was listed
      const { row, problem: wrong } = file === 'long' ? { problem: `it is longer than ${FILE_MAX} bytes` }
        : file === 'unreadable' ? { problem: 'it is not a plain file of this user\'s alone' } : outsideOf(file.raw, { tagOwners, now: at });
      if (wrong) { leave(name, `a project's file is left out: ${wrong}`); continue; }
      // Two files for one area: the newer one speaks.
      if (!(byArea.get(row.area)?.at >= row.at)) byArea.set(row.area, row);
    }
    if (names.length > FILES_MAX) leave('', `there are more than ${FILES_MAX} files; the rest are not read`);
    filesSaid = said;
    const scheduled = labels();
    const rows = Object.keys(tagOwners).map(area => byArea.get(area)).filter(Boolean).filter(row => {
      if (row.state === 'ok') return true;
      const gone = jobsGone(row.owner, { jobs, labels: scheduled });
      return gone === false || (gone === null && row.state !== 'silent');
    });
    return { status: 'ok', rows };
  }

  // A read already on its way is shared, so a burst of requests costs one read.
  let pending = null;
  const read = () => (pending ??= readAll().finally(() => { pending = null; }));
  return { read };
}
