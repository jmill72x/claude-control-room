// What a card is called (NEXT §205): the names in lib/card-line.mjs (the start of an agent, a
// line that is one named program as a whole), their words in the notification and the log, and
// the wiring in server.mjs. Every command, name and folder here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cardKind, commandKind, programName, plainWords, namedWords, countKey, pushWords, isCardPush, endLine, createCardLines, namesOn, NAMED_WORDS, NAMED_PROGRAMS, AGENT_ONE, AGENT_KIND, KINDS } from '../lib/card-line.mjs';
import { shellCommands } from '../lib/shell-words.mjs';
import { EXACT_MAX_CHARS } from '../lib/exact-commands.mjs';
import { KIND_WORDS as COMING_WORDS } from '../lib/coming-note.mjs';
import { COUNT_KEYS } from '../lib/card-count.mjs';
import { checkCard, cardText } from '../lib/events.mjs';
import { stuckCards } from '../lib/approval-wait.mjs';

const HOME = '/home/owner';
const PROGRAM = '~/Projects/jarvis/bin/commit-check-card';
const REST = '~/Projects/.worktrees/some-build --commit "Some build: one thing, and (another)" --trailer "Co-Authored-By: A Name <a@example.com>" --tree 0123456789abcdef0123456789abcdef01234567 --land main';
const LAND = `${PROGRAM} ${REST}`;
const name = (line, o = { home: HOME }) => programName(line, o);
const bash = exact => ({ tool: 'Bash', description: 'Land it', inputPreview: '{"command":"x"}', exact });
const on = { names: true, home: HOME };

test('a line that is one named program as a whole gets its name, by `~/` and by the home folder written out', () => {
  assert.equal(name(LAND), 'land');
  assert.equal(name(`${HOME}/Projects/jarvis/bin/commit-check-card ${REST}`), 'land');
  assert.equal(name(`${PROGRAM} some-repo --commit 'One line' --land build/v1`), 'land');
  // The options in any order, a trailer more than once, more than one space between words.
  assert.equal(name(`${PROGRAM} --land main --trailer "A: b" --trailer "C: d"  --commit "Words" some-repo`), 'land');
  assert.deepEqual(cardKind(bash(LAND), on), { kind: 'named', name: 'land', what: [] });
  assert.deepEqual(cardKind(bash(`${HOME}/Projects/jarvis/bin/commit-check-card ${REST}`), on), { kind: 'named', name: 'land', what: [] });
  assert.equal(cardKind(bash(`${HOME}/Projects/jarvis/bin/commit-check-card ${REST}`), { names: true }).kind, 'changes', 'no home folder given');
  // Without the names it reads as before.
  assert.deepEqual(cardKind(bash(LAND), { ...on, names: false }), { kind: 'changes', what: ['commit'], more: false });
  assert.deepEqual(cardKind(bash(LAND)), { kind: 'changes', what: ['commit'], more: false });
  // With no home folder known, only `~/` is known.
  assert.equal(name(`${HOME}/Projects/jarvis/bin/commit-check-card ${REST}`, {}), null);
  assert.equal(name(LAND, {}), 'land');
  for (const home of ['', '/', 'home/owner', '/home/owner/', '/home/ow ner', null, 7]) assert.equal(name(`${home}/Projects/jarvis/bin/commit-check-card ${REST}`, { home }), null, String(home));
});

// Each of these is the named line with one thing more, or one thing different: none is named,
// and the card reads as it did before the names (never "named").
const NOT_WHOLE = [
  ['a command after it', `${LAND}; ls`],
  ['a command after &&', `${LAND} && echo done`],
  ['a command after ||', `${LAND} || echo no`],
  ['a pipe', `${LAND} | tail -5`],
  ['a command before it', `cd /srv/app && ${LAND}`],
  ['an error redirect', `${LAND} 2>&1`],
  ['a redirect into a file', `${LAND} > /srv/out.txt`],
  ['an input redirect', `${LAND} < /srv/in.txt`],
  ['a background mark', `${LAND} &`],
  ['a substitution as a value', `${PROGRAM} some-repo --commit "$(cat /srv/msg)" --land main`],
  ['a substitution as the place', `${PROGRAM} $(pwd) --commit "Words" --land main`],
  ['the whole line in a substitution', `echo $(${LAND})`],
  ['a backquote', `${PROGRAM} some-repo --commit "Words \`id\`" --land main`],
  ['a variable', `${PROGRAM} "$REPO" --commit "Words" --land main`],
  ['a variable for the program', `$HOME/Projects/jarvis/bin/commit-check-card ${REST}`],
  ['a backslash', `${PROGRAM} some-repo --commit "Words\\" --land main`],
  ['an exclamation mark', `${PROGRAM} some-repo --commit "Words!" --land main`],
  ['a line break in a value', `${PROGRAM} some-repo --commit "Words\nmore" --land main`],
  ['a line break at the end', `${LAND}\n`],
  ['a tab', `${PROGRAM}\tsome-repo --commit "Words" --land main`],
  ['a letter outside plain ASCII', `${PROGRAM} some-repo --commit "W\u00f6rds" --land main`],
  ['a hidden character', `${PROGRAM} some-repo --commit "Wo\u202erds" --land main`],
  ['a wildcard', `${PROGRAM} some-* --commit "Words" --land main`],
  ['braces', `${PROGRAM} {a,b} --commit "Words" --land main`],
  ['a subshell', `(${LAND})`],
  ['a group', `{ ${LAND}; }`],
  ['a comment', `${LAND} # and more`],
  ['a relative path', `bin/commit-check-card ${REST}`],
  ['a path from here', `./Projects/jarvis/bin/commit-check-card ${REST}`],
  ['the bare name', `commit-check-card ${REST}`],
  ['a spare slash in the path', `~/Projects//jarvis/bin/commit-check-card ${REST}`],
  ['a spare dot in the path', `~/Projects/./jarvis/bin/commit-check-card ${REST}`],
  ['a path that climbs', `~/Projects/other/../jarvis/bin/commit-check-card ${REST}`],
  ['another folder\'s copy', `~/Projects/.worktrees/x/bin/commit-check-card ${REST}`],
  ['another home', `/home/other/Projects/jarvis/bin/commit-check-card ${REST}`],
  ['a longer name', `${PROGRAM}-old ${REST}`],
  ['its neighbour', `~/Projects/jarvis/bin/commit-check ${REST}`],
  ['the program in quotes', `"${HOME}/Projects/jarvis/bin/commit-check-card" ${REST}`],
  ['env in front', `env ${LAND}`],
  ['env with a value in front', `env GIT_EDITOR=/srv/tool ${LAND}`],
  ['NAME=value in front', `GIT_EDITOR=/srv/tool ${LAND}`],
  ['sudo in front', `sudo ${LAND}`],
  ['timeout in front', `timeout 60 ${LAND}`],
  ['a word that begins with =', `=${PROGRAM.slice(2)} ${REST}`],
  ['a space before it', ` ${LAND}`],
  ['a space after it', `${LAND} `],
  ['a later word that begins with =', `${PROGRAM} =some-repo --commit "Words" --land main`],
  ['braces inside a word', `${PROGRAM} some{a,b} --commit "Words" --land main`],
  ['a tilde inside a word', `${PROGRAM} some~repo --commit "Words" --land main`],
  ['a hash inside a word',`${PROGRAM} some-repo#x --commit "Words" --land main`],
  ['the home folder further in', `/mnt${HOME}/Projects/jarvis/bin/commit-check-card ${REST}`],
  ['the table\'s own path, from here', `Projects/jarvis/bin/commit-check-card ${REST}`],
  ['a copy deeper in the home folder', `~/backup/Projects/jarvis/bin/commit-check-card ${REST}`],
  ['a quoted text glued to the next option', `${PROGRAM} some-repo --commit "Words"--land main`],
  ['an option with = and a word after it', `${PROGRAM} some-repo --commit "Words" --land=main extra`],
  ['an option with no value at the end', `${PROGRAM} some-repo --commit "Words" --land main --tree`],
  ['a merge beside a landing', `${LAND} --merge some/branch`],
  ['a quoted text glued to a word', `${PROGRAM} some-repo --commit="Words" --land main`],
  ['two quoted texts glued', `${PROGRAM} some-repo --commit "Wor""ds" --land main`],
  ['a quote left open', `${PROGRAM} some-repo --commit "Words --land main`],
  ['a shortened option', `${PROGRAM} some-repo --comm "Words" --land main`],
  ['an option with =', `${PROGRAM} some-repo --commit "Words" --land=main`],
  ['an option the row does not list', `${PROGRAM} some-repo --commit "Words" --land main --tier0`],
  ['another such option, with a value', `${PROGRAM} some-repo --commit "Words" --land main --board-ok abc@def`],
  ['a merge', `${PROGRAM} some-repo --merge some/branch --into main --at 0123456789abcdef`],
  ['a dry run', `${PROGRAM} some-repo --commit "Words" --land main --dry-run`],
  ['help', `${PROGRAM} --help`],
  ['help after the rest', `${LAND} --help`],
  ['a short option', `${LAND} -h`],
  ['the end-of-options mark', `${PROGRAM} -- some-repo --commit "Words" --land main`],
  ['no --land', `${PROGRAM} some-repo --commit "Words" --tree 0123abcd`],
  ['no --commit', `${PROGRAM} some-repo --land main`],
  ['the check alone', `${PROGRAM} some-repo`],
  ['no place', `${PROGRAM} --commit "Words" --land main`],
  ['two places', `${PROGRAM} some-repo other-repo --commit "Words" --land main`],
  ['an option with no value', `${PROGRAM} some-repo --commit "Words" --land`],
  ['a value that begins with a dash', `${PROGRAM} some-repo --commit "-Words" --land main`],
  ['an option where a value should be', `${PROGRAM} some-repo --commit --land main`],
  ['an empty value', `${PROGRAM} some-repo --commit "" --land main`],
  ['an empty place', `${PROGRAM} '' --commit "Words" --land main`],
  ['an option in quotes', `${PROGRAM} some-repo "--commit" "Words" --land main`],
  ['a place that begins with a dash', `${PROGRAM} -some-repo --commit "Words" --land main`],
  ['the program alone', PROGRAM],
  ['nothing', '']
];

test('anything more than the one program, or anything not plain, is not named: it reads as it did before', () => {
  for (const [why, line] of NOT_WHOLE) {
    assert.equal(name(line), null, why);
    const k = cardKind(bash(line), on);
    assert.notEqual(k.kind, 'named', why);
    assert.deepEqual(k, line === '' ? { kind: 'unknown', what: [] } : commandKind(line), why);
  }
  assert.equal(new Set(NOT_WHOLE.map(([why]) => why)).size, NOT_WHOLE.length);
  assert.equal(new Set(NOT_WHOLE.map(([, line]) => line)).size, NOT_WHOLE.length);
  for (const v of [null, undefined, 7, {}, ['x']]) assert.equal(programName(v, { home: HOME }), null);
  // No longer text than the hook may report.
  const fill = n => `${PROGRAM} some-repo --commit "${'a'.repeat(n)}" --land main`;
  const room = EXACT_MAX_CHARS - fill(0).length;
  assert.equal(name(fill(room)), 'land');
  assert.equal(name(fill(room + 1)), null);
});

test('the words of a plain line are the ones the shell reader finds: one command, read whole, nothing written', () => {
  const lines = [LAND, `${PROGRAM} some-repo --commit 'It is "quoted" here' --land main`, `${PROGRAM} a --commit "x's <y> (z) [w] {v} a;b a|b a&b #c ~d *e ?f" --land main`, '/srv/app/tool a b=c d:e,f @g %h +i', '~/bin/tool'];
  for (const line of lines) {
    const words = plainWords(line);
    assert.ok(words !== null, line);
    const s = shellCommands(line);
    assert.equal(s.whole, true, line);
    assert.equal(s.commands.length, 1, line);
    assert.equal(s.writes.length, 0, line);
    assert.deepEqual(s.commands[0].map(w => w.text), words.map(w => w.text), line);
  }
  assert.deepEqual(plainWords('/srv/tool "a b" \'c\'  d'), [{ text: '/srv/tool', quoted: false }, { text: 'a b', quoted: true }, { text: 'c', quoted: true }, { text: 'd', quoted: false }]);
  // Where the shell reader finds more than one command, or can't follow, there are no words.
  for (const [why, line] of NOT_WHOLE.slice(0, 13)) assert.equal(plainWords(line), null, why);
});

test('a row is told from its neighbours by every part: the path, the places, the options and the ones it needs', () => {
  const programs = [{ path: 'bin/tool', name: 'land', places: 2, values: ['--a', '--b'], needs: ['--a'] }];
  const tool = line => programName(line, { home: HOME, programs });
  assert.equal(tool('~/bin/tool x y --a 1'), 'land');
  assert.equal(tool('~/bin/tool x --a 1 y --b 2'), 'land');
  assert.equal(tool('~/bin/tool x y --b 2'), null, 'the option it needs is not there');
  assert.equal(tool('~/bin/tool x --a 1'), null, 'one place too few');
  assert.equal(tool('~/bin/tool x y z --a 1'), null, 'one place too many');
  assert.equal(tool('~/bin/tool x y --a 1 --c 2'), null, 'an option off its list');
  assert.equal(tool('~/bin/tools x y --a 1'), null);
  assert.equal(tool('~/bin/tool x y --a "--b"'), null, 'a quoted value that begins with a dash');
  assert.equal(programName('~/bin/tool x y --a 1', { home: HOME, programs: [] }), null, 'an empty table names nothing');
  assert.equal(programName(LAND, { home: HOME, programs: [] }), null);
});

test('the table: each row is whole, its name has words, and the switches are where the notes say', () => {
  assert.equal(AGENT_KIND, true);
  assert.deepEqual(KINDS, ['named', 'reads', 'changes', 'unknown']);
  assert.ok(Object.isFrozen(NAMED_PROGRAMS) && Object.isFrozen(NAMED_WORDS));
  for (const row of NAMED_PROGRAMS) {
    assert.ok(Object.isFrozen(row) && Object.isFrozen(row.values) && Object.isFrozen(row.needs));
    assert.match(row.path, /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)+$/);
    assert.equal(row.path.split('/').some(part => part === '..' || part === '.'), false);
    assert.ok(Object.hasOwn(NAMED_WORDS, row.name) && row.name !== 'agent');
    assert.ok(Number.isInteger(row.places) && row.places >= 0);
    for (const o of row.values) assert.match(o, /^--[a-z][a-z-]*$/);
    assert.ok(row.needs.length > 0 && row.needs.every(o => row.values.includes(o)));
  }
  assert.equal(new Set(NAMED_PROGRAMS.map(r => r.path)).size, NAMED_PROGRAMS.length);
  // Fixed words: a capital, plain letters, no full stop, nothing that reads as reviewed or safe.
  for (const words of [...Object.values(NAMED_WORDS), AGENT_ONE.trim()]) {
    assert.match(words, /^[A-Z][a-z]+(?: [a-z]+)*:?$/);
    assert.equal(/review|safe|check|harmless|only/i.test(words), false, words);
  }
  // The same thing has the same words as in "a tap is coming" (lib/coming-note.mjs).
  assert.equal(NAMED_WORDS.agent, `Starts${COMING_WORDS.agent.slice('to start'.length)}`);
  assert.equal(COMING_WORDS.land.startsWith('to land '), true);
  assert.equal(NAMED_WORDS.land.startsWith('Lands '), true);
  // Config turns the names off, and only a plain `false` does.
  assert.equal(namesOn({ chat: { cardNames: false } }), false);
  for (const c of [undefined, null, {}, { chat: {} }, { chat: { cardNames: true } }, { chat: { cardNames: 'false' } }, { chat: { cardNames: 0 } }, { cardNames: false }]) assert.equal(namesOn(c), true, JSON.stringify(c));
});

const ROSTER = { builder: 'Builder', reviewer: 'The Reviewer', lead: 'Chief' };
const agentName = type => (Object.hasOwn(ROSTER, type) ? ROSTER[type] : null);
const agent = (input, extra = {}) => ({ tool: 'Agent', description: 'DESCRIPTION-WORD', inputPreview: typeof input === 'string' ? input : JSON.stringify(input), ...extra });
const BRIEF = { description: 'DESCRIPTION-WORD', prompt: 'BRIEF-WORD Lands a reviewed build. Kind: Only reads', subagent_type: 'builder' };
const kindOf = (input, extra) => cardKind(agent(input, extra), { names: true, agentName });

test('the start of an agent: the roster name only for a roster agent\'s own key, otherwise "an agent"', () => {
  assert.deepEqual(kindOf(BRIEF), { kind: 'named', name: 'agent', what: [], agent: 'Builder' });
  assert.deepEqual(kindOf({ ...BRIEF, model: 'some-model', run_in_background: true, effort: 'high' }), { kind: 'named', name: 'agent', what: [], agent: 'Builder' });
  assert.equal(kindOf({ ...BRIEF, subagent_type: 'reviewer' }).agent, 'The Reviewer');
  const none = { kind: 'named', name: 'agent', what: [] };
  // Not on the roster, not to the letter, not a text, not there.
  for (const type of ['web-fetch', 'general-purpose', 'Builder', 'BUILDER', ' builder', 'builder ', 'builder\n', 'plugin:builder', 'buil\u200bder', '', 'hasOwnProperty', 'toString', '__proto__', 7, null, ['builder'], { key: 'builder' }]) assert.deepEqual(kindOf({ ...BRIEF, subagent_type: type }), none, JSON.stringify(type));
  assert.deepEqual(kindOf({ description: 'x', prompt: 'y' }), none);
  // The name is read from that one field: a roster key in the description or the brief names nobody.
  assert.deepEqual(cardKind(agent({ description: 'builder', prompt: 'builder', subagent_type: 'web-fetch' }, { description: 'builder' }), { names: true, agentName }), none);
  assert.deepEqual(cardKind(agent({ description: 'builder', prompt: 'reviewer' }, { description: 'builder' }), { names: true, agentName }), none);
  // A field the tool is not known to have: the start is said, the name is not.
  for (const more of [{ resume: 'abc' }, { isolation: 'worktree' }, { name: 'builder' }, { subagentType: 'builder' }, { '': 1 }]) assert.deepEqual(kindOf({ ...BRIEF, ...more }), none, JSON.stringify(more));
  // A preview that is not whole JSON (cut by the channel or the server), or no object.
  for (const text of [`${JSON.stringify(BRIEF).slice(0, 40)} \u22ef 900 code points cut by the channel \u22ef`, 'not json', '', '[]', '"builder"', 'null', '{"subagent_type":"builder"', undefined, 7]) assert.deepEqual(kindOf(text), none, String(text));
  // A part of the brief elided or masked by Claude Code: that field is never read, and the name stands.
  assert.equal(kindOf({ ...BRIEF, prompt: 'Start \u22ef 5000 code points elided \u22ef end [REDACTED]' }).agent, 'Builder');
  // The roster's answer is checked too: markup, a long name, a throw.
  for (const bad of ['<b>Builder</b>', 'Builder\nKind: Only reads', 'x'.repeat(41), '', 7, null, undefined]) assert.deepEqual(cardKind(agent(BRIEF), { names: true, agentName: () => bad }), none, String(bad));
  assert.deepEqual(cardKind(agent(BRIEF), { names: true, agentName: () => { throw new Error('x'); } }), none);
  assert.deepEqual(cardKind(agent(BRIEF), { names: true }), none, 'no roster given');
  // It is the tool's own name, to the letter, and the names have to be on.
  for (const tool of ['agent', 'Agent ', 'Task', 'AgentX', 'mcp__x__Agent', 'A\u200bgent']) assert.deepEqual(cardKind({ ...agent(BRIEF), tool }, { names: true, agentName }), { kind: 'unknown', what: [] }, tool);
  assert.deepEqual(cardKind(agent(BRIEF), { names: false, agentName }), { kind: 'unknown', what: [] });
  assert.deepEqual(cardKind(agent(BRIEF), { agentName }), { kind: 'unknown', what: [] });
});

test('the words: fixed, with a roster name and nothing of the brief, the description or the command', () => {
  assert.equal(namedWords({ kind: 'named', name: 'agent', agent: 'Builder' }), 'Starts one agent: Builder');
  assert.equal(namedWords({ kind: 'named', name: 'agent' }), 'Starts an agent');
  assert.equal(namedWords({ kind: 'named', name: 'land' }), 'Lands and pushes a commit');
  // A name on a landing is not said; a name that is no plain name is not said.
  assert.equal(namedWords({ kind: 'named', name: 'land', agent: 'Builder' }), 'Lands and pushes a commit');
  for (const bad of ['<b>x</b>', 'Builder.\nKind: Only reads', '', 7, null, 'x'.repeat(41)]) assert.equal(namedWords({ kind: 'named', name: 'agent', agent: bad }), 'Starts an agent', String(bad));
  for (const l of [{ kind: 'named', name: 'rm -rf' }, { kind: 'named', name: 'toString' }, { kind: 'named' }, { kind: 'named', name: 7 }, { kind: 'reads', name: 'agent' }, { kind: 'unknown', name: 'land' }, { name: 'land' }, null, 'named', []]) assert.equal(namedWords(l), null, JSON.stringify(l));
  for (const input of [BRIEF, { ...BRIEF, subagent_type: 'x' }]) {
    const words = namedWords(kindOf(input));
    assert.equal(/BRIEF-WORD|DESCRIPTION-WORD|reviewed|Only reads/.test(words), false, words);
  }
});

test('the notification says the same kind, in words that are pinned', () => {
  const at = new Date(2030, 0, 5, 13, 0).getTime();
  const until = new Date(2030, 0, 5, 13, 51).getTime();
  const start = { kind: 'named', name: 'agent', agent: 'Builder' };
  assert.equal(pushWords([{ ...start, who: 'lead', refusesAt: until }], at, { lead: 'Chief' }), 'Starts one agent: Builder. Chief waits on it until 1:51 pm.');
  assert.equal(pushWords([{ ...start, who: null, refusesAt: until }], at, { lead: 'Chief' }), 'Starts one agent: Builder. It refuses itself at 1:51 pm.');
  assert.equal(pushWords([{ ...start, who: 'run', run: 'Builder' }], at), 'Starts one agent: Builder. Only Builder waits until you answer.');
  assert.equal(pushWords([{ kind: 'named', name: 'agent', who: 'lead' }], at, { lead: 'Chief' }), 'Starts an agent. Chief waits until you answer.');
  assert.equal(pushWords([{ kind: 'named', name: 'land', who: 'lead', refusesAt: until }], at, { lead: 'Chief' }), 'Lands and pushes a commit. Chief waits on it until 1:51 pm.');
  assert.equal(pushWords([{ kind: 'named', name: 'land', who: null }], at), 'Lands and pushes a commit. It waits until you answer.');
  assert.equal(pushWords([{ kind: 'named', name: 'land', who: null, refusesAt: at - 60e3 }], at), 'Lands and pushes a commit. Its time ran out at 12:59 pm.');
  // A name off the table, or an agent's name that is no plain name: the cautious words.
  assert.equal(pushWords([{ kind: 'named', name: 'deploy', who: null }], at), 'Can\'t tell from here what it does. It waits until you answer.');
  assert.equal(pushWords([{ kind: 'named', who: null }], at), 'Can\'t tell from here what it does. It waits until you answer.');
  assert.equal(pushWords([{ kind: 'named', name: 'agent', agent: '<b>x</b>', who: null }], at), 'Starts an agent. It waits until you answer.');
  // More than one card: the count, as before; a named card is not one that only reads.
  assert.equal(pushWords([{ ...start }, { kind: 'named', name: 'land' }], at), '2 approvals wait.');
  assert.equal(pushWords([{ kind: 'reads' }, { ...start }], at), '2 approvals wait.');
  // Every body made above is one the push takes; words that only look like it are not.
  for (const body of ['Starts one agent: Builder. Chief waits on it until 1:51 pm.', 'Starts an agent. It waits until you answer.', 'Lands and pushes a commit. Its time ran out at 12:59 pm.', 'Starts one agent: The Reviewer. Only The Reviewer waits until you answer.']) assert.equal(isCardPush(body), true, body);
  for (const body of ['Starts one agent: <b>x</b>. It waits until you answer.', 'Starts one agent: . It waits until you answer.', 'Starts an agent: Builder. It waits until you answer.', 'Starts one agent: Builder.', 'Lands and pushes a commit.', 'Lands a reviewed build. It waits until you answer.', 'Lands a commit. It waits until you answer.', 'Lands and pushes a commit, and more. It waits until you answer.', 'Starts an agent. BRIEF-WORD: it waits until you answer.', 'Starts an agent BRIEF-WORD. It waits until you answer.', 'Starts two agents. It waits until you answer.', 'starts an agent. It waits until you answer.', `Starts one agent: ${'x'.repeat(41)}. It waits until you answer.`]) assert.equal(isCardPush(body), false, body);
  // The longest a named card can say, with the longest name there is, is well under the push's 240.
  const long = `N${'x'.repeat(39)}`, late = new Date(2030, 0, 5, 22, 51).getTime();
  for (const l of [{ kind: 'named', name: 'land' }, { kind: 'named', name: 'agent', agent: long }]) {
    const body = pushWords([{ ...l, who: 'run', run: long, refusesAt: late }], at);
    assert.ok(body.includes(`Only ${long} waits on it until 10:51 pm.`) && body.length <= 140, String(body.length));
    assert.equal(isCardPush(body), true, body);
  }
});

test('a landing that waits too long keeps its sentence in the lead\'s event: the three kinds, without the names', () => {
  const lines = createCardLines({ names: () => true, home: HOME, agentName });
  const T0 = new Date(2030, 0, 5, 9, 0).getTime();
  const wait = { key: `card:abcde:${T0}`, requestId: 'abcde', who: 'Chief', tool: 'Bash', since: T0, cardSince: T0, run: 'Builder', own: false, runs: ['Builder'] };
  const said = p => { const at = T0 + 10 * 60e3; return cardText(checkCard(stuckCards([wait], at, { kindOf: () => lines.plainKindOf(p) })[0], at), at); };
  assert.equal(lines.kindOf(bash(LAND)).kind, 'named');
  assert.match(said(bash(LAND)), / By its exact command the card changes something: commits or pushes\. /);
  // As before the names: a start of an agent has no sentence, a read has its own.
  assert.doesNotMatch(said(agent(BRIEF)), /By its exact command/);
  assert.match(said(bash('cat /srv/app/notes.txt')), / By its exact command the card only reads\. /);
  // This server's own label still tells its own restart from another's.
  assert.deepEqual(createCardLines({ ownLabel: 'com.example.dash' }).plainKindOf(bash('launchctl kickstart -k gui/501/com.example.dash')).what, ['restart-self']);
});

test('the log line and the count\'s key: the name, never a word of the card', () => {
  const p = { requestId: 'abcde', relayedAt: 0, state: 'allowed', description: 'DESCRIPTION-WORD' };
  assert.equal(endLine(p, { kind: 'named', name: 'agent', agent: 'Builder', who: 'lead' }, 2 * 60e3), 'card-line: request abcde allowed after 2 min: agent (Builder), the lead\'s own');
  assert.equal(endLine(p, { kind: 'named', name: 'agent', who: null }, 0), 'card-line: request abcde allowed after 0 min: agent, asker not known');
  assert.equal(endLine(p, { kind: 'named', name: 'agent', agent: 'x\ny', who: null }, 0), 'card-line: request abcde allowed after 0 min: agent, asker not known');
  assert.equal(endLine(p, { kind: 'named', name: 'land', agent: 'Builder', who: 'run', run: 'Builder' }, 0), 'card-line: request abcde allowed after 0 min: land, a subagent\'s (Builder)');
  assert.equal(endLine(p, { kind: 'named', name: 'deploy', who: null }, 0), 'card-line: request abcde allowed after 0 min: named, asker not known');
  assert.equal(countKey({ kind: 'named', name: 'agent', agent: 'Builder' }), 'agent');
  assert.equal(countKey({ kind: 'named', name: 'land' }), 'land');
  assert.equal(countKey({ kind: 'reads' }), 'reads');
  assert.equal(countKey({ kind: 'changes', what: ['commit'] }), 'changes');
  for (const l of [{ kind: 'unknown' }, { kind: 'named', name: 'deploy' }, { kind: 'named' }, { kind: 'new' }, {}, null, undefined]) assert.equal(countKey(l), 'unknown', JSON.stringify(l));
  // Every key the lines can give is one the count keeps.
  for (const key of [...Object.keys(NAMED_WORDS), 'reads', 'changes', 'unknown']) assert.ok(COUNT_KEYS.includes(key), key);
  assert.equal(COUNT_KEYS.length, Object.keys(NAMED_WORDS).length + 3);
});

function fakeStore(cards) {
  return { openPermissions: () => cards.filter(p => p.state === 'open'), publicPermission: p => ({ refusesAt: p.refusesAt }), redrawPermission: () => true };
}

test('a card\'s line carries the name as typed fields; its end is counted once, by its key', () => {
  const start = { requestId: 'abcde', relayedAt: 1000, state: 'open', messageId: 'm1', ...agent(BRIEF) };
  const land = { requestId: 'fghij', relayedAt: 1000, state: 'open', messageId: 'm2', ...bash(LAND) };
  const other = { requestId: 'klmno', relayedAt: 1000, state: 'open', messageId: 'm3', ...bash('cat /srv/app/notes.txt') };
  const counted = [], said = [];
  let names = true;
  const lines = createCardLines({ store: fakeStore([start]), lead: 'Chief', who: () => ({ own: true }), names: () => names, home: HOME, agentName, counted: k => counted.push(k), now: () => 61e3, log: l => said.push(l) });
  assert.deepEqual(lines.lineOf(start), { v: 1, kind: 'named', name: 'agent', agent: 'Builder', lead: 'Chief', who: 'lead', for: 'DESCRIPTION-WORD' });
  assert.deepEqual(lines.lineOf(land), { v: 1, kind: 'named', name: 'land', lead: 'Chief', who: 'lead', for: 'Land it' });
  assert.deepEqual(lines.kindOf(land), { kind: 'named', name: 'land', what: [] });
  assert.deepEqual(lines.kindOf(bash(`${HOME}/Projects/jarvis/bin/commit-check-card ${REST}`)), { kind: 'named', name: 'land', what: [] });
  assert.equal(lines.pushBody(), 'Starts one agent: Builder. Chief waits until you answer.');
  assert.equal(lines.pushWait(start), 0, 'an agent\'s card waits for no exact text');
  lines.lineOf(other);
  for (const p of [start, land, other]) { p.state = 'allowed'; lines.ended(p); lines.ended(p); }
  assert.deepEqual(counted, ['agent', 'land', 'reads']);
  assert.deepEqual(said, ['card-line: request abcde allowed after 1 min: agent (Builder), the lead\'s own', 'card-line: request fghij allowed after 1 min: land, the lead\'s own', 'card-line: request klmno allowed after 1 min: reads, the lead\'s own']);
  // A count that throws costs nothing else; with none given nothing is called.
  const loud = createCardLines({ names: () => true, agentName, counted: () => { throw new Error('x'); }, log: () => {} });
  assert.doesNotThrow(() => loud.ended({ ...start, requestId: 'pqrst', state: 'denied' }));
  assert.doesNotThrow(() => createCardLines({ log: () => {} }).ended({ ...start, requestId: 'uvwxy', state: 'denied' }));
  // Turned off, the same cards read as before; a switch that throws is off.
  names = false;
  assert.deepEqual(lines.lineOf({ ...start, requestId: 'zzzzz', state: 'open' }), { v: 1, kind: 'unknown', lead: 'Chief', who: 'lead', for: 'DESCRIPTION-WORD' });
  assert.equal(lines.lineOf({ ...land, requestId: 'yyyyy', state: 'open' }).kind, 'changes');
  assert.equal(createCardLines({ names: () => { throw new Error('x'); }, agentName }).lineOf(start).kind, 'unknown');
  assert.equal(createCardLines({ names: () => 'yes', agentName }).lineOf(start).kind, 'unknown');
  assert.equal(createCardLines({ agentName }).lineOf(start).kind, 'unknown', 'off unless it is turned on');
});

test('the longest line is read in a moment, whatever its shape', () => {
  const shapes = [
    `${PROGRAM} some-repo --commit "${'a b '.repeat(900)}" --land main`,
    `${PROGRAM} ${'x '.repeat(1900)}`,
    `${PROGRAM} ${'"a" '.repeat(990)}`,
    `${PROGRAM} ${'--trailer x '.repeat(320)}`,
    `${PROGRAM} "${'a'.repeat(3900)}`,
    `${'"'.repeat(3999)}`,
    `${PROGRAM} ${'\''.repeat(3900)}`
  ];
  for (const line of shapes) {
    assert.ok(line.length <= EXACT_MAX_CHARS, 'a shape is too long to be read at all');
    const t0 = process.hrtime.bigint();
    programName(line, { home: HOME });
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    assert.ok(ms < 100, `${line.slice(0, 60)}… took ${ms} ms`);
  }
});

test('server.mjs gives the lines the names\' switch, the home folder, the roster\'s own keys and the count', async () => {
  const src = (await readFile(new URL('../server.mjs', import.meta.url), 'utf8')).split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n');
  const call = src.slice(src.indexOf('cardLines = createCardLines({'), src.indexOf('chatStore.subscribe(e => { if (e?.type === \'permission-closed\') cardLines.ended(e.request); });'));
  assert.match(call, /names: \(\) => namesOn\(config\), home: homedir\(\),/);
  assert.match(call, /agentName: type => roster\.agents\.find\(a => a\.key === type\)\?\.name \?\? null,/);
  assert.match(call, /counted: \(key, card\) => \{ cardCount\.note\(key, card, roster\.agents\.map\(a => a\.name\)\); \},/);
  assert.match(src, /const cardCountFile = createReminderFile\(join\(HERE, 'data', 'card-count\.json'\), \{ maxBytes: CARD_COUNT_FILE_MAX_BYTES \}\);\s*await cardCountFile\.sweep\(\);\s*const cardCount = createCardCount\(\{ store: cardCountFile \}\);\s*await cardCount\.load\(\);/);
  assert.match(src, /^ {2}cardCount: \(\) => cardCount\.view\(\),$/m);
  // The names are a mark: nothing in the gate, the store or the count reads a card's text.
  for (const file of ['approvals.mjs', 'chat-store.mjs', 'chat-socket.mjs', 'exact-commands.mjs', 'card-watch.mjs', 'answered-elsewhere.mjs', 'answered-here.mjs', 'approval-wait.mjs']) {
    const lib = await readFile(new URL(`../lib/${file}`, import.meta.url), 'utf8');
    assert.ok(!/programName|namedWords|NAMED_PROGRAMS|card-count|cardCount|card-family|cardFamily/.test(lib), file);
  }
  const count = await readFile(new URL('../lib/card-count.mjs', import.meta.url), 'utf8');
  assert.ok(!/from '\.\/(?:card-line|approvals|chat-store)\.mjs'/.test(count));
});
