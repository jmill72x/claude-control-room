// What is live (board c151649b): whether this process, and the page's build being served, are
// what main holds. For the one line under the Now chip (web/src/lib/orbit/whats-live.js).
// Read-only: it restarts and builds nothing.
//
//   - The server: the commit this process started from (loop 3 read it at start,
//     lib/heal-restart.mjs) against main, by the files a restart is due for (SERVER_PATHS).
//   - The page: the commit the build was made from, which the build wrote into its own
//     build.json (web/scripts/build-source.mjs), against main, by the build's inputs
//     (PAGE_PATHS). Never by a time: a commit can be older than a build that hasn't got it.
//
// Both are compared with the branch, not with HEAD, so a checkout that sits on another branch
// changes nothing. Every git read goes through the lead's read-only git-read with its time
// limit (collectors/to-push.mjs), on a timer: `view()` is memory only and holds up no answer.
//
// A look that fails says 'unknown' in place of what the last one found, and `at` is when the
// look began, so the page can tell an answer gone old. "Up to date" is only ever said by a
// look that read both sides.
import { readOwnFile } from './own-file.mjs';
import { SERVER_PATHS, PAGE_PATHS } from './heal-programs.mjs';

export const LOOK_EVERY_MS = 60e3;
// Loop 3 reads this process's commit first (well under a second).
export const FIRST_LOOK_MS = 3e3;
const STAMP_MAX = 4096;
const COMMIT = /^[0-9a-f]{40}$/;
const BUILD_ID = /^[A-Za-z0-9._-]{1,64}$/;

// The served build's own word, `{ build, commit, clean }`: its id, the commit it was made from
// and whether its inputs were that commit's, unchanged. A part that isn't there is null (a
// build from before this has only its id). Null for no build, or a file that isn't one.
export async function readBuildStamp(path) {
  const file = await readOwnFile(path, { max: STAMP_MAX });
  if (typeof file === 'string') return null;
  let s;
  try { s = JSON.parse(file.raw); } catch { return null; }
  if (s === null || typeof s !== 'object' || typeof s.build !== 'string' || !BUILD_ID.test(s.build)) return null;
  return { build: s.build, commit: typeof s.commit === 'string' && COMMIT.test(s.commit) ? s.commit : null, clean: typeof s.clean === 'boolean' ? s.clean : null };
}

const UNKNOWN = Object.freeze({ state: 'unknown', behind: null });
const CURRENT = Object.freeze({ state: 'current', behind: 0 });
const ELSEWHERE = Object.freeze({ state: 'elsewhere', behind: null });

// `git` is a checkout reader (lib/heal-programs.mjs), or null with no git-read set up;
// `started()` this process's commit, or null while it isn't known; `readBuild()` as above.
export function createWhatsLive({ git, started, readBuild, now = () => Date.now(), log = console.error }) {
  let found = { at: null, server: UNKNOWN, page: { ...UNKNOWN, build: null } };
  let looking = false;
  const said = new Map();  // what failed last, by part, so the log says it once
  const known = new Map(); // by part, the last two commits compared and the answer: it can't change

  const problem = (part, err) => {
    const why = err === null ? null : String(err?.code ?? (err?.timedOut ? 'timed out' : err?.name ?? 'error'));
    if (why !== null && said.get(part) !== why) log(`what is live: ${part} could not be read (${why})`);
    if (why === null) said.delete(part); else said.set(part, why);
  };

  // The same files as main's is current, whichever commit they came by. Else how many commits
  // on main touch them since `from`; and with `from` not in main's history no count would be
  // true, so it is 'elsewhere'.
  async function against(part, from, main, paths) {
    if (from === main) return CURRENT;
    const key = `${from} ${main}`;
    if (known.get(part)?.key === key) return known.get(part).answer;
    const c = await git.changed(from, main, paths);
    const answer = c.files === 0 ? CURRENT : !(await git.within(from, main)) ? ELSEWHERE : { state: 'behind', behind: Math.max(1, c.merges) };
    known.set(part, { key, answer });
    return answer;
  }
  async function part(name, read) {
    try {
      const answer = await read();
      problem(name, null);
      return answer;
    } catch (err) {
      problem(name, err);
      return UNKNOWN;
    }
  }

  return {
    async look() {
      if (looking || git === null) return;
      looking = true;
      try {
        const at = now();
        let build = null;
        try { build = await readBuild(); } catch { /* null: not known */ }
        const main = await part('main', () => git.main());
        const from = started();
        const read = typeof main === 'string';
        const server = !read || typeof from !== 'string' ? UNKNOWN : await part('the server', () => against('server', from, main, SERVER_PATHS));
        const page = !read || build === null || build.commit === null || build.clean === null ? UNKNOWN
          : build.clean === false ? ELSEWHERE
          : await part('the page', () => against('page', build.commit, main, PAGE_PATHS));
        found = { at, server, page: { ...page, build: build?.build ?? null } };
      } finally {
        looking = false;
      }
    },
    // For /api/dashboard: { at, server: { state, behind }, page: { state, behind, build } },
    // `state` one of 'current', 'behind', 'elsewhere' (not from main) and 'unknown'. No commit.
    view: () => found
  };
}
