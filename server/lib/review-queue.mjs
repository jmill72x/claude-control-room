// The review queue (board 73fbf9a2): the post drafts that wait on the owner, for the page's
// Needs you. Another project on this machine writes them, one JSON file a draft, and its own
// review page is the only place one is approved, edited or rejected:
//
//   <dir>/pending/<id>.json   a draft that waits:
//                             { id, state: "pending", text, topicTitle, created, editedAt,
//                               dryRun, media, … }
//   <dir>/held/<id>.json      there while the review page holds that draft (a publish whose
//                             outcome isn't known); only whether it is there is read
//
// Off unless config has a `reviewQueue` block. Read-only, and nothing here trusts the files:
// the pending folder must pass the program check's folder rule, and each file the Feed's file
// rule (lib/feed.mjs): opened without following a symlink and without blocking, and read only
// if it is a regular file of this user's, with one link, that nobody else can write. A draft
// is refused when its id isn't the file's own name, so an id can never be a path.
//
// The files also hold what must not leave this machine's own review page: the nonce its
// forms carry, the published post's id, the drafter's notes and the media file's name. So
// each draft in the answer is built field by field from the short list in `draftOf`, never
// by taking fields away: a field added to the files later stays out. A file that can't be
// read or isn't a draft is counted, never hidden, since a draft may be waiting in it.
//
// GET /api/review-queue serves it (lib/review-queue-routes.mjs) to a paired device only; it
// is never part of /api/dashboard, which any tailnet device can read.
import { open, lstat, readdir } from 'node:fs/promises';
import { constants } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { checkFolder } from './program-check.mjs';
import { AGENT_KEY } from './roster.mjs';
import { stripHiddenChars } from './hidden-chars.mjs';
import { oneLine } from './chat-events.mjs';

export const FILE_MAX = 64 * 1024;  // bytes a draft file
export const FILES_MAX = 20;        // draft files read; the rest are counted
export const TITLE_MAX = 200;       // code points
// The other project's own rule for a draft's id: no dots or slashes.
export const DRAFT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const OPEN_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const OFF = Object.freeze({ dir: null, reviewUrl: null, owner: null });

// The review page's address, with no slash at its end, or null: https, no user or password,
// no query and no fragment.
export function cleanReviewUrl(v) {
  let u;
  try { u = new URL(v); } catch { return null; }
  if (typeof v !== 'string' || u.protocol !== 'https:' || u.username || u.password || u.search || u.hash) return null;
  return `${u.origin}${u.pathname}`.replace(/\/+$/, '');
}

// config.json's optional `reviewQueue` block: `{ "dir": "/absolute/folder", "reviewUrl":
// "https://…", "owner": "<agent key>" }`. No block: off, and nothing said. A bad `dir` or
// `reviewUrl` keeps it off with a problem line; a bad `owner` costs only the owner. No line
// quotes the address or the folder.
export function readReviewQueueConfig(config, roster = []) {
  const block = config?.reviewQueue;
  if (block === undefined || block === null) return { ...OFF, problems: [] };
  const off = why => ({ ...OFF, problems: [`${why}; no drafts in Needs you`] });
  if (!isObject(block)) return off('reviewQueue must be an object');
  if (typeof block.dir !== 'string' || !isAbsolute(block.dir)) return off('reviewQueue.dir must be an absolute path');
  const reviewUrl = cleanReviewUrl(block.reviewUrl);
  if (reviewUrl === null) return off('reviewQueue.reviewUrl must be an https address with no user, password, query or fragment');
  const problems = [];
  let owner = null;
  if (block.owner !== undefined) {
    if (typeof block.owner === 'string' && AGENT_KEY.test(block.owner) && roster.some(a => a?.key === block.owner)) owner = block.owner;
    else problems.push('reviewQueue.owner is not on the roster, so the drafts show no owner');
  }
  return { dir: block.dir, reviewUrl, owner, problems };
}

// The drafter's own note at the end of a title: "The title — [hold until 2026-01-02]".
const HOLD_NOTE = /\s*(?:[\u2012-\u2015-]\s*)?\[hold until [^\]]*\]\s*$/iu;
export function cleanTitle(v) {
  if (typeof v !== 'string') return null;
  const title = v.toWellFormed().replace(/\s+/g, ' ').replace(HOLD_NOTE, '').trim();
  return title === '' ? null : oneLine(title, TITLE_MAX);
}

const timeOf = v => {
  const ms = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isFinite(ms) ? ms : null;
};
// What the attached file is, never its name: an image, a video, or something.
const mediaOf = v => (v === undefined || v === null ? null : v?.kind === 'image' || v?.kind === 'video' ? v.kind : 'file');

// How many characters of a draft show as nothing (lib/hidden-chars.mjs), so the card can say
// so (Ultron's 12-21 L4): the text itself goes out as it is. Line ends and tabs are not
// hidden, and neither are the joiners and selectors inside an emoji, which most posts have.
const EMOJI = /\p{RGI_Emoji}\ufe0f?/gv;
const SHOWN = new Set([0x09, 0x0a, 0x0d]);
export const hiddenIn = text => stripHiddenChars(text.replace(EMOJI, ' '), { keep: SHOWN }).removed;

// One file's bytes as a draft, or null. `id` is the file's name without `.json`.
export function draftOf(raw, id) {
  let o;
  try { o = JSON.parse(raw); } catch { return null; }
  if (!isObject(o) || o.id !== id || o.state !== 'pending') return null;
  if (typeof o.text !== 'string' || o.text.trim() === '') return null;
  const text = o.text.toWellFormed();
  return {
    id,
    title: cleanTitle(o.topicTitle),
    text,
    hidden: hiddenIn(text),
    created: timeOf(o.created),
    editedAt: timeOf(o.editedAt),
    dryRun: o.dryRun === true,
    media: mediaOf(o.media)
  };
}

// `folder` is the folder rule (checkFolder), `list` lists it and `uid` is this user's:
// tests pass their own.
export function createReviewQueue({ dir, reviewUrl = null, owner = null, folder = checkFolder, list = readdir, uid = process.getuid(), log = console.error } = {}) {
  let logged = null; // the folder problem last logged, so it is logged once

  // A file's text, 'gone' (approved or rejected since the folder was listed), or null for
  // one that is not to be read.
  async function readDraftFile(path) {
    let fh;
    try { fh = await open(path, OPEN_FLAGS); } catch (err) { return err?.code === 'ENOENT' ? 'gone' : null; }
    try {
      const st = await fh.stat();
      if (!st.isFile() || st.uid !== uid || st.nlink !== 1 || (st.mode & 0o022) || st.size > FILE_MAX) return null;
      const buf = Buffer.alloc(FILE_MAX + 1);
      let got = 0;
      while (got < buf.length) {
        const { bytesRead } = await fh.read(buf, got, buf.length - got, got);
        if (bytesRead === 0) break;
        got += bytesRead;
      }
      return got > FILE_MAX ? null : { raw: buf.toString('utf8', 0, got) };
    } catch {
      return null;
    } finally {
      await fh.close().catch(() => {});
    }
  }

  // Whether the review page holds this draft. Only "no such file" is a no: a marker that
  // can't be looked at still holds, as the review page itself reads one.
  async function isHeld(id) {
    try { await lstat(join(dir, 'held', `${id}.json`)); return true; } catch (err) { return err?.code !== 'ENOENT'; }
  }

  const empty = status => ({ status, reviewUrl, owner, drafts: [], unreadable: 0, more: 0 });
  function refused(status, problem) {
    if (logged !== problem) log(`review queue: the drafts folder ${problem}; no drafts in Needs you`);
    logged = problem;
    return empty(status);
  }

  async function readAll() {
    if (!dir) return { ...empty('off'), reviewUrl: null, owner: null };
    const pending = join(dir, 'pending');
    try { await lstat(pending); } catch (err) { if (err?.code === 'ENOENT') return refused('missing', 'is not there'); }
    const { real, problem } = await folder(pending, { uid });
    if (problem) return refused('refused', problem);
    let names;
    try { names = (await list(real)).filter(n => n.endsWith('.json')).sort(); } catch (err) { return refused('refused', `could not be listed (${err?.code ?? 'error'})`); }
    logged = null;
    // By name: the ids are mostly dates, so the oldest date comes first.
    const out = { ...empty('ok'), more: Math.max(0, names.length - FILES_MAX) };
    for (const name of names.slice(0, FILES_MAX)) {
      const id = name.slice(0, -'.json'.length);
      const file = DRAFT_ID.test(id) ? await readDraftFile(join(real, name)) : null;
      if (file === 'gone') continue;
      const draft = file === null ? null : draftOf(file.raw, id);
      if (draft === null) out.unreadable++;
      else out.drafts.push({ ...draft, held: await isHeld(id) });
    }
    return out;
  }

  // A read already on its way is shared, so a burst of requests costs one read.
  let pendingRead = null;
  function read() {
    pendingRead ??= readAll().finally(() => { pendingRead = null; });
    return pendingRead;
  }

  return { read };
}
