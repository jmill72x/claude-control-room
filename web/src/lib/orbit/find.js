// Find on the page (board 565d5fb5; the server's side is server/lib/find.mjs): when the words
// are worth sending, which answer is shown, and the words for each group and each trouble.
// Plain functions and one small state machine, no React and no DOM; checked by
// web/test/orbit-find.test.js.
//
// Everything an answer holds is text from the board, a file or the chat, so it is only ever
// drawn as text: a title and a piece go out as plain and marked parts (snippetParts).
import { snippetParts, resultWho } from './chat-search.js';
import { cardTitle } from './board.js';
import { routeHash } from './page.js';

export const FIND_DEBOUNCE_MS = 250;
// Longer than the server ever takes (server/lib/find.mjs, twice FIND_MS), plus the network.
export const FIND_TIMEOUT_MS = 12_000;
export const WORDS_MIN = 2;
export const WORDS_MAX = 100;
// Results shown for a group before its "Show more".
export const FIRST_SHOWN = 4;

const chars = s => [...s].length;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const count = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

// ---- the answer, checked before it is drawn ----

const SOURCES = [
  { key: 'board', name: 'Board', id: r => r.id === null || typeof r.id === 'string' },
  { key: 'files', name: 'Files', id: r => /^[0-9a-f]{16}$/.test(r.id) },
  { key: 'chat', name: 'Chat', id: r => /^m_[a-z0-9]{6,24}$/.test(r.id) && Number.isInteger(r.seq) }
];
export function cleanAnswer(body) {
  if (!isObject(body) || !SOURCES.every(s => isObject(body[s.key]))) return null;
  return Object.fromEntries(SOURCES.map(({ key, id }) => {
    const g = body[key];
    const status = g.status === 'ok' || g.status === 'off' ? g.status : 'failed';
    const results = status === 'ok' && Array.isArray(g.results) ? g.results.filter(r => isObject(r) && typeof r.snippet === 'string' && id(r)) : [];
    const total = Number.isInteger(g.total) && g.total > results.length ? g.total : results.length;
    return [key, { status, results, total, partial: g.partial === true, older: g.older === true, noArchive: g.noArchive === true }];
  }));
}

// ---- one result as a row ----

const PIECE = r => ({ parts: snippetParts(r.snippet, r.marks), before: r.cutStart === true, after: r.cutEnd === true && r.snippet !== '' });
const ROWS = {
  board: r => {
    const own = typeof r.title === 'string' && r.title !== '';
    return {
      tag: r.done === true ? 'Done' : r.doing === true ? 'Doing' : null, done: r.done === true,
      meta: [r.area, r.done === true ? null : r.priority].filter(v => typeof v === 'string' && v !== ''),
      title: own ? snippetParts(r.title, r.titleMarks) : [{ text: cardTitle({ text: r.opening }).text || '(no text)', mark: false }],
      // An item the page cannot open says so instead of going nowhere.
      hash: r.id === null ? null : routeHash({ tab: 'board', item: r.id, archived: r.archived === true })
    };
  },
  files: r => ({ tag: null, done: false, meta: [r.folder].filter(v => typeof v === 'string'), title: snippetParts(r.title, r.titleMarks), hash: `#feed/files/${r.id}` }),
  chat: r => ({ tag: null, done: false, meta: [], title: [{ text: resultWho(r), mark: false }], hash: `#chat/${r.seq}/${r.id}` })
};

// What each group leaves out, in words, or null.
function gaps(key, g) {
  const said = [];
  if (g.partial) said.push('It took too long, so not everything was searched.');
  if (g.noArchive) said.push("The board's archive couldn't be read.");
  if (g.older) said.push(key === 'files' ? "Only each folder's newest files are searched." : 'Only the newest messages are searched.');
  return said.length > 0 ? said.join(' ') : null;
}

// The groups to draw, Board, Files, Chat, without a source that is off. `open` holds the keys
// of the groups shown in full.
export function findGroups(answer, open = []) {
  if (!answer) return [];
  return SOURCES.filter(s => answer[s.key].status !== 'off').map(({ key, name }) => {
    const g = answer[key];
    const failed = g.status === 'failed';
    const all = open.includes(key);
    const rows = g.results.slice(0, all ? undefined : FIRST_SHOWN).map(r => ({ ...ROWS[key](r), ...PIECE(r), at: Number.isFinite(r.at) ? r.at : null }));
    const more = g.results.length - rows.length;
    const past = g.total - g.results.length;
    return {
      key, name, failed, rows, total: g.total,
      more: more > 0 ? `Show ${more} more from ${name}` : null,
      note: failed ? `${name} couldn't be searched just now.`
        : [rows.length === 0 ? 'Nothing here.' : null, more === 0 && past > 0 ? `These are the best ${rows.length} of ${g.total.toLocaleString('en-US')}. Add a word to narrow it.` : null, gaps(key, g)].filter(Boolean).join(' ') || null
    };
  });
}

// The one line under the box, read out by a screen reader when it changes.
export function findLine({ phase, answer, words }) {
  if (phase === 'busy') return 'Searching…';
  if (phase === 'long') return `At most ${WORDS_MAX} characters.`;
  if (phase !== 'ok') return words.trim() === '' ? 'Board, Files and Chat. Two letters are enough.' : 'One more letter.';
  const groups = findGroups(answer);
  const failed = groups.filter(g => g.failed).map(g => g.name);
  const found = groups.filter(g => g.total > 0).map(g => `${g.name} ${g.total.toLocaleString('en-US')}`);
  const missed = failed.length > 0 ? ` ${failed.join(' and ')} couldn't be searched.` : '';
  if (found.length === 0) return failed.length > 0 ? `Nothing found.${missed}` : 'Nothing found. Try fewer words, or part of one.';
  return `${count(groups.reduce((n, g) => n + g.total, 0), 'result')}: ${found.join(', ')}.${missed}`;
}

// ---- what a failure means ----

export function findProblem(err) {
  switch (err?.status) {
    case 401: return { kind: 'unpaired', text: 'Find works on a paired device. Pair this one in the Chat tab, then come back.' };
    case 403: return { kind: 'forbidden', text: 'Find works only for the owner, through the tailnet.' };
    case 404: return { kind: 'old', text: "This server doesn't have Find yet. It comes with the next JarvisOS update." };
    case 400: return { kind: 'refused', text: 'Those words can\'t be searched: at most 8 of them, 100 characters in all.' };
    case 409: return { kind: 'dropped', text: 'Another window of this device searched at the same moment.' };
    case undefined: return err?.name === 'TimeoutError'
      ? { kind: 'slow', text: 'It took too long to answer.' }
      : { kind: 'offline', text: "Can't reach JarvisOS from here. Your words are kept." };
    default: return { kind: 'server', text: 'The server had a problem with that search.' };
  }
}
export const canRetry = problem => problem !== null && !['unpaired', 'forbidden', 'old', 'refused'].includes(problem.kind);

// ---- the search as it is typed ----

export const NO_FIND = Object.freeze({ words: '', phase: 'idle', answer: null, problem: null });

// `ask(words, signal)` answers the server's body or throws; `show(state)` takes every new
// state: { words, phase, answer, problem } with phase 'idle' (too few letters), 'long',
// 'busy', 'ok' or 'problem'. Only the newest words' answer is ever shown: the next letter
// hangs up on the search before it, and an answer that still arrives late is dropped. While
// the next one is on its way the last answer stays up, so the list does not blink.
export function createFinder({ ask, show, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let state = NO_FIND;
  let turn = 0, timer = null, going = null;
  const set = next => { state = { ...state, ...next }; show(state); };
  const drop = () => { turn++; clearTimer(timer); going?.abort(); going = null; };

  async function send(mine) {
    const call = new AbortController();
    going = call;
    try {
      const answer = cleanAnswer(await ask(state.words.trim(), call.signal));
      if (mine !== turn) return;
      if (answer === null) throw Object.assign(new Error('not an answer'), { status: 500 });
      set({ phase: 'ok', answer, problem: null });
    } catch (err) {
      if (mine === turn) set({ phase: 'problem', answer: null, problem: findProblem(err) });
    }
  }
  function search(wait) {
    drop();
    const n = chars(state.words.trim());
    if (n < WORDS_MIN || n > WORDS_MAX) return set({ phase: n > WORDS_MAX ? 'long' : 'idle', answer: null, problem: null });
    set({ phase: 'busy', problem: null });
    const mine = turn;
    timer = setTimer(() => send(mine), wait);
    return undefined;
  }

  return {
    type: words => { const same = words.trim() === state.words.trim() && state.phase !== 'problem'; state = { ...state, words }; if (same) show(state); else search(FIND_DEBOUNCE_MS); },
    again: () => search(0),
    // Hung up on when the sheet closes: a search still going has nobody to show it to.
    stop: () => { if (state.phase !== 'busy') return; drop(); set({ phase: 'idle', answer: null }); },
    get state() { return state; }
  };
}
