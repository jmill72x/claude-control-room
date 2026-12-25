// What a card is (NEXT §187): lib/card-line.mjs and lib/shell-words.mjs. Every command here
// is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commandKind, cardKind, forText, pushWords, isCardPush, endLine, createCardLines, privateWord, CHANGE_WORDS, FOR_MAX, JUDGED_MAX } from '../lib/card-line.mjs';
import { shellCommands } from '../lib/shell-words.mjs';
import { EXACT_MAX_CHARS, EXACT_WINDOW_AFTER_MS } from '../lib/exact-commands.mjs';

// Each line is read in a folder that is known (a `cd` before it), so that it is judged by
// what it does: with no folder known, any name not written in full is "can't tell" by itself
// (`bare`, and the test of that rule).
const inApp = c => `cd /srv/app\n${c}`;
const kind = (c, o) => commandKind(inApp(c), o).kind;
const what = (c, o) => commandKind(inApp(c), o).what;
const bare = c => commandKind(c).kind;
const reads = c => assert.equal(kind(c), 'reads', c);
const cant = c => assert.equal(kind(c), 'unknown', c);
const changes = (c, signs, o) => { assert.equal(kind(c, o), 'changes', c); assert.deepEqual(what(c, o), signs, c); };

test('only reads: plain commands from the list, joined by ; && || | and line breaks', () => {
  reads('cat notes.txt');
  reads('cd /srv/app && git status --short | head -5');
  reads('git -C /srv/app log --oneline -5; git -C /srv/app diff --cached --stat');
  reads('cat src/main.c | grep -n "needle" | sort -u | uniq -c');
  reads('ls -la build\nwc -l build/out.txt\ndate');
  reads('tail -n 40 /var/log/app.log || echo none');
  reads('cat a.txt &&\n  head -3 b.txt');
  reads('sed -n \'10,20p\' main.c');
  reads('sed -E \'s/a+/b/g\' main.c | head');
  reads('awk -F, \'{print $2}\' data.csv');
  reads('find src -name \'*.js\' -type f -mtime -2 | wc -l');
  reads('ps aux | grep -c node');
  reads('/usr/bin/wc -l file.txt | /usr/bin/grep -c x');
  reads('timeout 20 git -C /srv/app fsck --no-dangling');
  reads('git branch --show-current; git stash list; git remote; git worktree list');
  reads('echo done; pwd; uptime; sleep 2');
  reads('find . -name x | wc -l');
  reads('launchctl list | grep example; launchctl blame gui/501/com.example.job');
});

test('the redirects that write nothing are taken, and no other', () => {
  reads('ls missing 2>/dev/null');
  reads('ls missing 2> /dev/null | head');
  reads('cat f 2>&1 | grep x 2>/dev/null | tail -3');
  reads('cat f >/dev/null');
  assert.deepEqual(what('ls > listing.txt'), ['write']);
  assert.deepEqual(what('ls >> listing.txt'), ['write']);
  assert.deepEqual(what('ls &> all.txt'), ['write']);
  assert.deepEqual(what('ls >& all.txt'), ['write']);
  assert.deepEqual(what('ls 2>err.txt'), ['write']);
  assert.deepEqual(what('ls >/dev/nullx'), ['write']);
  assert.deepEqual(what('ls >/dev/null/../x'), ['write']);
  assert.deepEqual(what('echo "a" >| f'), ['write']);
  assert.deepEqual(what('ls > "$TMPDIR/out.txt"'), ['scratch']);
  assert.deepEqual(what('ls > $TMPDIR/out.txt; cat notes.txt'), ['scratch']);
  // Only the asker's own scratch folder: the shared /tmp is a place like any other.
  assert.deepEqual(what('ls > /tmp/out.txt; cat /tmp/out.txt'), ['write']);
  assert.deepEqual(what('ls > /private/tmp/out.txt'), ['write']);
  assert.deepEqual(what('ls > $TMPDIR/../out.txt'), ['write']);
  assert.deepEqual(what('ls > $HOME/out.txt'), ['write']);
  assert.deepEqual(what('ls > /tmp/a; ls > keep.txt'), ['write']);
  // A quoted `>` is text, and `>&2` writes no file.
  reads('cat notes.txt | grep "a > b"');
  cant('echo warn >&2; cat <notes.txt');
  cant('[[ a > b ]]');
  assert.deepEqual(what('ls >'), ['write']);
});

test('reads that write or run are never "only reads"', () => {
  // find
  for (const c of ['find . -name x -exec rm {} ;', 'find . -name x -exec cat {} +', 'find . -execdir sh -c x ;', 'find . -ok rm x ;', 'find . -fprint out.txt', 'find . -fls out.txt', 'find . -newer x -fprintf out %p']) assert.notEqual(kind(c), 'reads', c);
  changes('find . -name \'*.tmp\' -delete', ['delete']);
  // sed
  for (const c of ['sed -i \'s/a/b/\' f', 'sed -i.bak \'s/a/b/\' f', 'sed -I \'\' \'s/a/b/\' f', 'sed --in-place s/a/b/ f', 'sed -n \'w out.txt\' f', 'sed \'s/a/b/w out.txt\' f', 'sed \'s/a/b/e\' f', 'sed \'1e date\' f', 'sed -n \'1,5p;w out.txt\' f', 'sed -f script.sed f', 'sed -n -e 1p -e \'w x\' f', 'sed \'s/a/b/\nw out.txt\' f']) cant(c);
  // (an option after the script: GNU's sed still takes it)
  for (const c of ['sed -n 1p -i f', 'sed -n 1p f --in-place', 'sed -n 1p f -n']) cant(c);
  // launchctl's ways to change that are no restart
  for (const c of ['launchctl setenv A b', 'launchctl asuser 501 ls', 'launchctl submit -l x -- ls', 'launchctl config user path /srv', 'launchctl']) cant(c);
  // a bracket inside a word (zsh's glob flags, a function's name), and one that closes nothing
  for (const c of ['ls *(N)', 'cat f(x)', 'ls a(b)c', 'ls; cat f )', 'ls\n) ; cat f']) cant(c);
  // tail that never ends
  for (const c of ['tail -f app.log', 'tail -F app.log', 'tail -n 5 -f app.log', 'tail -50f app.log', 'tail --follow app.log', 'tail --follow=name app.log', 'tail --fol app.log', 'tail --retry app.log']) cant(c);
  // sort and uniq write a file they are given
  for (const c of ['sort -o out.txt in.txt', 'sort -uo out.txt in.txt', 'sort --output=out.txt in.txt', 'sort --out out.txt in.txt', 'sort --compress-program=evil in.txt', 'sort -T /srv in.txt', 'uniq in.txt out.txt', 'sort a | uniq - out.txt']) cant(c);
  // git: config, aliases, pagers, external diff, a file to write
  for (const c of ['git -c core.pager=evil log', 'git -c alias.st=!evil st', 'git --config-env=a=b status', 'git st', 'git -p log', 'git --paginate log', 'git diff --ext-diff', 'git diff --ext', 'git log --output=x -1', 'git diff --outp x', 'git show --textconv', 'git cat-file --filters HEAD:x', 'git grep -O x', 'git grep --open-files-in-pager=evil x', 'git grep -nO x', 'git fsck --lost-found',
    'git branch new-one', 'git tag v9', 'git stash', 'git stash show -p', 'git remote add o url', 'git reflog expire --all', 'git symbolic-ref HEAD refs/heads/x', 'git config user.name', 'git fetch', 'git write-tree', 'git --exec-path=/srv status', 'git status *', 'git -C * status', 'GIT_EXTERNAL_DIFF=evil git diff', 'PAGER=evil git log']) cant(c);
  // env, sudo, xargs, awk
  for (const c of ['env', 'printenv', 'env FOO=1 cat f', 'sudo cat f', 'ls | xargs sort', 'ls | xargs -I % cat %', 'ls | xargs sh -c x', 'ls | xargs tail', 'ls | xargs -0 git status', 'ls | xargs cd',
    'awk \'{system("date")}\' f', 'awk \'{print > "out.txt"}\' f', 'awk \'{print | "sort"}\' f', 'awk \'{"date" | getline d}\' f', 'awk -f prog.awk f', 'awk \'@load "x"\' f', 'awk \'BEGIN{print ENVIRON["HOME"]}\'', 'awk \'BEGIN{for (k in PROCINFO) print k}\'', 'awk -F * \'{print}\' f']) assert.notEqual(kind(c), 'reads', c);
  // xargs hands on names nobody wrote on the line: never "only reads", whatever it runs
  for (const c of ['ls | xargs', 'ls | xargs cat', 'find . -name x | xargs -n 1 wc -l', 'cat list.txt | xargs -0 head -1', 'xargs ls']) cant(c);
  // substitutions, here-documents, variables, backgrounding, grouping
  for (const c of ['cat $(ls)', 'cat `ls`', 'diff <(ls a) <(ls b)', 'cat <<EOF\nrm x\nEOF', 'cat <<< "x"', 'cat $FILE', 'cat "$FILE"', 'cat f &', '(cat f)', '{ cat f; }', 'cat f\\\n g', 'cat f # note', 'cat =ls', 'F=x cat f', 'F=x; cat f', 'cat f |& head', 'cat f; ;', 'cat f &&', '| cat', 'cat "f']) cant(c);
  // other ways out
  for (const c of ['jq -n env', 'jq -r \'$ENV.HOME\' f', 'jq -f prog.jq f', 'rg --pre evil x', 'sort --files0-from=list.txt', 'file -C -m magic', 'date 010112002030', 'hostname new-name', 'sysctl -w a=1', 'sysctl a=1', 'ps eww', 'ps -E', 'launchctl remove x',
    'tmux capture-pane -p', 'command ls', 'node -e 1', 'python3 -c 1', './cat f', '~/bin/cat f', '/srv/bin/cat f', 'c*t f', 'curl -s http://127.0.0.1:1/x', 'tee out.txt', 'open f', 'less f', 'crontab -r', 'crontab -l -r', 'timeout 5 timeout 5 cat f', 'timeout 5 rm f', 'arch -x86_64 cat f']) assert.notEqual(kind(c), 'reads', c);
  // a wildcard is never taken: what it matches is on no line
  for (const c of ['ls src/*.js', 'cat *.env', 'cat notes/id_*', 'wc -l conf?g.json', 'head -1 [a-z]*.txt','cat */notes.txt', 'cat .*', 'cat src/.e*', 'sort *.txt', 'find * -name x', 'sed -n 1p *.c', 'tail -n 1 *.log', 'jq . *.json', 'rg x *']) cant(c);
  // a line break is a separator, and each part is judged
  changes('cat a.txt\nrm -rf build', ['delete']);
  cant('cat a.txt\ncurl -s http://127.0.0.1:1/x');
});

test('a read that names a private place is never "only reads"', () => {
  for (const c of ['cat ~/.ssh/id_ed25519', 'cat .env', 'cat app/.env.production', 'head -1 ~/.netrc', 'grep -r key ~/.aws', 'cat server/config.json', 'cat ~/.local/state/jarvis-os/board-token', 'ls ~/Library/Keychains',
    'cd ~/.ssh && cat config', 'cat cert.pem', 'cat secrets.json', 'cat api_token.txt', 'cat ~/.zsh_history', 'grep -c password notes.txt', 'grep -r x ~', 'grep -r x /', 'find /Users/someone -name x', 'git -C ~/.config/gh status', 'ls ~/.claude/channels/discord',
    'wc -c ~/.claude/.credentials.json', 'cat ~/Library/Cookies/x', 'ls /']) cant(c);
  assert.equal(privateWord('src/tokens.js'), true);
  assert.equal(privateWord('src/main.js'), false);
  reads('cat ~/Library/Logs/app.log');
});

test('sure signs of a change, each with its fixed words', () => {
  changes('launchctl kickstart -k gui/501/com.example.job', ['restart']);
  changes('launchctl kickstart -k gui/501/com.example.me', ['restart-self'], { ownLabel: 'com.example.me' });
  changes('launchctl kickstart -k "gui/$(id -u)/com.example.me"', ['restart-self'], { ownLabel: 'com.example.me' });
  changes('launchctl bootout gui/501/com.example.job', ['restart']);
  changes('cd /srv && L=$(ls -t logs | head -1); echo "$L"; launchctl kickstart -k gui/501/com.example.job', ['restart']);
  changes('~/Projects/jarvis/bin/jarvis-recover', ['restart-lead']);
  changes('~/Projects/jarvis/bin/jarvis-start --restart', ['restart-lead']);
  changes('pkill -f server.mjs', ['stop']);
  changes('npm install', ['install']);
  changes('cd web && npm ci && npm run build', ['install']);
  changes('pip3 install requests', ['install']);
  changes('brew upgrade node', ['install']);
  changes('claude plugin update example', ['install']);
  changes('timeout 300 ~/Projects/tools/bin/install-things all', ['install']);
  changes('git -C /srv/app commit -m "a message"', ['commit']);
  changes('git commit -m "$(cat <<\'EOF\'\nA message with a ) and an apostrophe\'s mark\nEOF\n)"', ['commit']);
  changes('git -C /srv/app push origin main', ['commit']);
  changes('~/Projects/jarvis/bin/commit-check-card /srv/app --commit "a message"', ['commit']);
  changes('~/Projects/jarvis/bin/commit-check /srv/app --merge topic --into main', ['commit']);
  changes('rm -rf build', ['delete']);
  changes('rm -rf "$DIR"', ['delete']);
  changes('git clean -fd', ['delete']);
  changes('git branch -D old', ['delete']);
  changes('git worktree remove /srv/wt', ['delete']);
  changes('for f in a b; do rm "$f"; done', ['delete']);
  changes('if test -f x; then rm x; fi', ['delete']);
  changes('ls | xargs -n 1 rm', ['delete']);
  changes('sudo rm x', ['delete']);
  changes('KEEP=1 rm x', ['delete']);
  changes('~/Projects/jarvis/bin/release-pin abc1234 --with-channel', ['release']);
  changes('cat > $TMPDIR/bw.json <<\'EOF\'\n[{"id":"a1"}]\nEOF\n~/Projects/jarvis/bin/board-write $TMPDIR/bw.json', ['board', 'write']);
  // A scratch file is said only when the rest of the line only reads; beside another
  // sign it gets no word, and with a rest that can't be told it is a file like any other.
  changes('ls -la /srv/app | head -5 > $TMPDIR/list.txt 2>> "${TMPDIR}/err.log"', ['scratch']);
  changes('> $TMPDIR/empty.txt', ['scratch']);
  changes('> /tmp/empty.txt', ['write']);
  changes('./tool --go > $TMPDIR/out.txt', ['write']);
  changes('ls "$HOME" > $TMPDIR/out.txt', ['write']);
  changes('ls $TMPDIR > $TMPDIR/out.txt', ['write']);
  changes('ls "$TMPDIR" > "$TMPDIR/out.txt"', ['write']);
  changes('ls > "$TMPDIR/$(cat name.txt)"', ['write']);
  changes('ls > $TMPDIR/out.txt; x=$(cat f)', ['write']);
  changes('ls > $TMPDIR/out.txt &', ['write']);
  changes('ls 3> $TMPDIR/out.txt', ['write']);
  changes('ls >| $TMPDIR/out.txt', ['write']);
  changes('ls >& $TMPDIR/out.txt', ['write']);
  changes('ls &> $TMPDIR/out.txt', ['write']);
  changes('ls > $TMPDIR/../out.txt', ['write']);
  changes('ls > $TMPDIR/out.txt > keep.txt', ['write']);
  changes('ls > $OTHER/out.txt', ['write']);
  changes('cat ~/.ssh/id_ed25519 > $TMPDIR/out.txt', ['write']);
  changes('find . -name x -delete > $TMPDIR/out.txt', ['delete', 'scratch']);
  changes('rm x > keep.txt', ['delete', 'write']);
});

test('a look-only word switches a sign off only as the first word after the program', () => {
  // Further on it may be another option's value, a file's name or plain noise.
  changes('~/Projects/jarvis/bin/board-write x.json --dry-run', ['board']);
  changes('~/Projects/jarvis/bin/board-write x.json --note --list', ['board']);
  changes('~/Projects/jarvis/bin/release-pin abc1234 -h', ['release']);
  changes('~/Projects/tools/bin/install-things --force --check', ['install']);
  changes('~/Projects/jarvis/bin/jarvis-recover now --status', ['restart-lead']);
  for (const c of ['~/Projects/jarvis/bin/board-write --dry-run x.json', '~/Projects/jarvis/bin/release-pin --check abc1234', '~/Projects/tools/bin/install-things -h']) assert.notEqual(kind(c), 'changes', c);
});

test('"changes something" says when the line holds more than its signs', () => {
  const more = (c, o) => commandKind(inApp(c), o).more;
  // The sign is sure; what stands beside it is not.
  assert.deepEqual(commandKind('rm -f /tmp/a && ./deploy.sh --prod'), { kind: 'changes', what: ['delete'], more: true });
  for (const c of ['rm x; ./tool', 'rm x && curl -s http://127.0.0.1:1/x', 'git push origin main; node run.mjs', 'rm "$F"; ls', 'rm x; cat $(ls)', 'rm x &', 'x=$(rm y)', '(cd /srv/app && rm x)', 'rm x; cat <<EOF\nhello\nEOF',
    'rm x; cat ~/.ssh/id_ed25519', 'rm x; cd ~/.config && cat gh/hosts.yml', 'rm x; ls *.txt', 'echo hi > keep.txt; ./tool', 'ls > $TMPDIR/out.txt; ./tool', 'rm x; tmux ls']) assert.equal(more(c), true, c);
  // All of the line is a sign or a plain read: nothing more to say.
  for (const c of ['rm -f build/a', 'rm x && ls -la && git status', 'git -C /srv/app push origin main', 'cat notes.txt; rm y; wc -l other.txt', 'ls > keep.txt', 'ls > $TMPDIR/out.txt', 'cd /srv/app && rm x && ls',
    'launchctl kickstart -k gui/501/com.example.me 2>&1 | tail -1']) assert.equal(more(c), false, c);
  // More signs than are named: the rest is "more".
  const many = commandKind('launchctl bootout gui/501/x; kill 12; npm i; git push; rm y; ~/Projects/jarvis/bin/board-write x.json; ls /srv/app > keep.txt');
  assert.deepEqual([many.what, many.more], [['restart', 'stop', 'install', 'commit'], true]);
  // The other kinds carry no such word.
  assert.equal(more('cat notes.txt'), undefined);
  assert.equal(more('./tool'), undefined);
  assert.deepEqual(cardKind({ tool: 'Write', inputPreview: '{}' }), { kind: 'changes', what: ['write'] });
});

test('a folder named by `cd` or `git -C` is carried forward: a private place no single word names is still private', () => {
  for (const c of ['cd ~/.config && cat gh/hosts.yml', 'cd ~/.claude && grep -r . channels', 'cd /srv/app/server && cat config.json', 'cd /srv/app; cd server; cat config.json', 'cd ~/Library\ncat Cookies/x.db',
    'cd /srv/app || cd /srv/other; cat .ssh/known_hosts', 'cd ~/.local/state && ls jarvis-os', 'cd /srv/app/server && head -1 ./config.json', 'cd /srv/app && grep -c x --file=server/config.json notes.txt',
    'git -C /srv/app/server show HEAD:config.json', 'cd /srv && git -C app/server log -1 -- config.json', 'git -C ~/.config log -1 -- gh/hosts.yml', 'cd /srv/app/.git && cat config',
    // Folder upon folder: each `cd` is read from inside the ones before it, and none is forgotten.
    'cd ~/.local; cd state; ls jarvis-os', 'cd ~/.local && git -C state log -1 -- jarvis-os/notes.txt', 'cd ~/Library || cd /srv/other; cat Cookies/x.db']) cant(c);
  // A folder that is on no line, or a way back up out of one: can't tell.
  for (const c of ['cd && cat notes.txt', 'cd - && cat notes.txt', 'cd -P /srv/app && ls', 'cd /srv/app/x/.. && ls', 'cd /srv/app && cat ../notes.txt', 'cd /srv/app && cd .. && ls', 'cd /srv/a /srv/b && ls']) cant(c);
  // And where nothing private comes of it, a `cd` changes nothing.
  for (const c of ['cd /srv/app && cat notes.txt', 'cd /srv/app && git status && git -C web log -1', 'cd /srv/app; cd web; ls -la src', 'cd /srv/app && cat src/main.c | grep -n word | head -5']) reads(c);
});

test('more private places, and a private name behind a colon, an equals sign or a wildcard', () => {
  for (const c of ['cat ~/.zshrc', 'head -3 ~/.zprofile', 'cat /Users/someone/.zshenv', 'cat ~/.bash_profile', 'ls ~/.config/some-watch', 'cat ~/.config/some-watch/env', 'cat /srv/app/.config/tool/settings.yml', 'cd ~/.config/some-watch && cat env', 'cat .git/config', 'cat /srv/app/.git/config',
    'git remote -v', 'git remote get-url origin', 'git -C /srv/app remote -v', 'launchctl print gui/501/com.example.job', 'launchctl print-disabled gui/501',
    'grep -r word ~/.claude', 'grep -rn word ~/.config', 'rg word /Users/someone/.claude/', 'ls ~/.config', 'find ~/.claude -name x',
    'git show HEAD:.env', 'git show main:server/config.json', 'git diff HEAD~1 -- app/.env', 'grep -c x --file=.env notes.txt', 'grep -f=.netrc x', 'cat a,~/.ssh/config', 'cat *.env', 'cat app/*.pem', 'ls ~/.ss*', 'cat notes/id_backup']) cant(c);
  for (const w of ['HEAD:.env', '--file=.env', 'x=~/.ssh/id', '~/.zshrc', '.git/config', '/Users/someone/.claude', '~/.config/']) assert.equal(privateWord(w), true, w);
  for (const w of ['~/.claude/agent-memory/notes.md', 'src/config.js', 'HEAD:src/main.js', '--color=never']) assert.equal(privateWord(w), false, w);
  // The tools that read: the same places.
  for (const input of [{ path: '/Users/someone/.claude', pattern: 'word' }, { path: '~/.config', pattern: 'word' }, { file_path: '/Users/someone/.zshrc' }, { file_path: '/srv/app/.git/config' }, { path: '/srv/app', pattern: 'x', glob: '.env' }]) {
    assert.equal(cardKind({ tool: 'file_path' in input ? 'Read' : 'Grep', inputPreview: JSON.stringify(input) }).kind, 'unknown', JSON.stringify(input));
  }
});

test('a search through a folder\'s files is never "only reads": a private file in it is named nowhere on the line', () => {
  for (const c of ['grep -r word src', 'grep -rn word /srv/app', 'grep -R word .', 'grep -nR word src', 'grep --recursive word src', 'grep --rec word src', 'grep --dereference-recursive word src', 'grep -d recurse word src', 'grep --directories=recurse word src', 'egrep -r word src', 'fgrep -rl word src', '/usr/bin/grep -r word src', 'timeout 9 grep -r word src', 'grep word src -r',
    'rg word', 'rg word src', 'rg -l word /srv/app', 'rg word src/main.c', 'diff -r a b', 'diff -ru /srv/a /srv/b', 'diff --recursive a b', 'diff /srv/a /srv/b', 'git grep --no-index word', 'git grep --no-ind word', 'git grep --untracked word', 'git diff --no-index a b', 'git diff /srv/a /srv/b', 'git diff ~/a ~/b']) cant(c);
  // A repo's own files, and a list of names.
  for (const c of ['git grep word', 'git diff HEAD~1 -- src/main.c', 'cmp a b', 'find src -name main.c', 'ls -R src', 'du -a src']) reads(c);
});

test('a grep only reads when it reads a pipe: with a place on the line it may be a folder, whose files it then searches', () => {
  // (In Claude Code's shell `grep` is ugrep: it searches a folder it is given with no -r said.)
  for (const c of ['grep -n word src', 'grep word /srv/app', 'grep -c word src/main.c', 'egrep -c "a|b" src/main.c', 'fgrep -A3 word src', '/usr/bin/grep word src', 'timeout 9 grep word src', 'grep word', 'grep -c word; cat notes.txt',
    'cat a.txt | grep word src', 'cat a.txt | grep word b.txt', 'cat a.txt | grep word -', 'cat a.txt | grep -- word src', 'cat a.txt | grep -A 3 word src', 'cat a.txt | grep -A word src', 'cat a.txt; grep word', 'cat a.txt && grep word', 'cat a.txt || grep word', 'cat a.txt\ngrep word', 'cat a.txt | head -5; grep word', 'grep word | cat a.txt']) { cant(c); assert.equal(bare(c.replaceAll('src', '/srv/app/src')), 'unknown', c); }
  // Options that name a file or a program, go down into folders, or are not on the list.
  for (const o of ['-e word', '-eword', '-ne word', '--regexp=word', '-f words.txt', '-fwords.txt', '--file=words.txt', '--from=names.txt', '--fro=names.txt', '-2 word', '-9 word', 'word -2', '-n2 word', '-r word', 'word -r', '-R word', '-d recurse word', '-d word', '--depth=2 word', '--filter=x word', '--pager=x word', '--pager word', '--view word', '--save-config=x word',
    '--config=x word', '---x word', '-z word', '-Z word', '-Q word', '-O js word', '-t c word', '-g x word', '--include=x word', '--exclude-from=x word', '--color=x word', '-m x word', '-A', '-n', '', '--', '- word', 'word other']) cant(`cat a.txt | grep ${o}`);
  for (const c of ['ps aux | grep word', 'ps aux | egrep -c "a|b"', 'ps aux | fgrep -A3 word', 'ps aux | grep -vi -A 3 word', 'ps aux | grep -A 3 word', 'ps aux | grep -nm1 word', 'ps aux | grep word -c', 'ps aux | grep -- -x', 'ps aux | grep --color=never --max-count=3 word', 'ps aux | grep --ignore-case word', 'ps aux |\n grep word', 'ps aux | timeout 5 grep word', 'ps aux | grep a | grep -v b', 'uptime && ps aux | grep word', 'ps aux | grep ""']) reads(c);
  // Beside a sign: such a grep is "and more", one that reads a pipe is not.
  assert.equal(commandKind('rm /srv/app/x; grep word /srv/app/y').more, true);
  assert.equal(commandKind('rm /srv/app/x; ps aux | grep word').more, false);
});

test('a redirect with no program after a pipe takes the pipe: what stands after it reads none', () => {
  const pipes = c => { const s = shellCommands(c); return s.commands.map(w => s.piped.has(w)); };
  for (const c of ['cat a.txt | 2>/dev/null\ngrep word', 'cat a.txt | >/dev/null\ngrep word', 'cat a.txt | 2>/dev/null; grep word', 'cat a.txt | 2>/dev/null && grep word', 'cat a.txt | 2>/dev/null || grep word', 'cat a.txt | >x.txt\ngrep word', 'cat a.txt | <x.txt\ngrep word', 'cat a.txt | &>x.txt\ngrep word', 'cat a.txt |\n2>/dev/null\ngrep word']) {
    if (!c.includes('>x.txt')) cant(c); // (that one writes a file)
    assert.deepEqual(pipes(c), [false, false], c);
  }
  // The command's own redirect, one before its name, one at the end of a pipe that goes on, and a line break or a comment after the pipe.
  for (const c of ['ps aux | grep word 2>/dev/null', 'ps aux | 2>/dev/null grep word', 'ps aux 2>/dev/null | grep word', 'ps aux 2>/dev/null |\n grep word', 'ps aux | 2>/dev/null | grep word', 'ps aux | # why\n grep word']) assert.deepEqual(pipes(c), [false, true], c);
  for (const c of ['ps aux | grep word 2>/dev/null', 'ps aux 2>/dev/null |\n grep word']) reads(c);
});

test('a copy of a private file is private: a date or a .bak after its name', () => {
  for (const c of ['cat server/config.json.bak-20260102-101010', 'cat /srv/app/server/config.json~', 'cd /srv/app/server && cat config.json.old', 'cat ~/.zshrc.bak-20260102', 'cat ~/.zprofile.old', 'cat ~/.bashrc~', 'cat ~/.profile-old', 'cat .git/config.bak', 'cat /srv/app/.git/config.worktree', 'cd /srv/app/.git; cat config~', 'cat ~/.netrc.bak', 'cat ~/.npmrc-old']) cant(c);
  reads('cat server/config.example.json');
  reads('cat .git/description');
});

test('a program\'s own text that names a file to read, and a list of names with no place in full, can\'t be told', () => {
  for (const c of ['awk \'BEGIN{ARGV[1]="config.json";ARGC=2}1\'', 'awk \'{print ARGV[0]}\' a.txt', 'jq \'import "a" as a; .\' a.json', 'jq \'include "a" {search: "server"}; .\' a.json']) cant(c);
  for (const c of ['ls 5', 'du -d 1', 'ls -la 2026', 'du -d 1 app', 'ls /srv/app web', 'find 5 -name x']) assert.equal(bare(c), 'unknown', c);
  for (const c of ['du -d 1 /srv/app', 'ls -la /srv/app', 'cd /srv/app; ls 5', 'cd /srv/app; du -d 1', 'find /srv/app -name x']) assert.equal(bare(c), 'reads', c);
});

test('a path is judged without its spare parts, and a `..` anywhere can\'t be told', () => {
  for (const c of ['cat /srv/app//server///config.json', 'cat /srv/app/server/./config.json', 'cat ./server/././config.json', 'cat .git//config', 'ls /srv/app/.config/.', 'ls ~/Library//Cookies', 'ls ~/.claude/.', 'ls ~/.', 'ls ~//', 'ls //', 'ls /.', 'ls /Users/someone/.', 'ls /Users//someone', 'ls /Users/./someone/',
    // Another way to write a home, or a folder that is on no line.
    'ls ~someone', 'ls ~someone/notes', 'cat ~someone/.config/x', 'cat ~+/notes.txt', 'cat ~-/notes.txt', 'cat ~1/notes.txt',
    'cd /srv/app/server/. && cat config.json', 'cd /srv/app//server; cat ./config.json']) { cant(c); assert.equal(bare(c), 'unknown', c); }
  for (const c of ['cat /srv/app/../other/notes.txt', 'cat ../notes.txt', 'ls ..', 'ls /srv/app/..', 'git -C /srv/app/.. status', 'git show HEAD:../notes.txt', 'grep -c x --file=../words.txt notes.txt', 'grep -c -f../words.txt notes.txt', 'timeout 5 cat /srv/../notes.txt']) { cant(c); assert.equal(bare(c), 'unknown', c); }
  for (const c of ['cat /srv//app/./notes.txt', 'cat ./notes.txt', 'ls /srv/app/.', 'git log main..topic', 'git diff HEAD~2 HEAD', 'cat ~/notes.txt']) reads(c);
  for (const w of ['//', '/./', '~/.', '~someone', '~+', '/users/x//', 'a//.env', '-f.env', '-nf.env', '-f~/.ssh/x', '-xf/srv/.git/config']) assert.equal(privateWord(w), true, w);
  for (const w of ['HEAD~1', '-n5', '-rn', '.', './x', '', '-']) assert.equal(privateWord(w), false, w);
});

test('a folder is carried through `timeout`, through more than one -C, and into a value glued to an option', () => {
  for (const c of ['timeout 20 git -C /srv/app/server show HEAD:config.json', 'timeout -k 5 20 git -C /srv/app/server log -1 -- config.json', '/usr/bin/timeout 20 git -C /srv/app/server show HEAD:config.json', 'git -C /srv/app -C server show HEAD:config.json', 'git -C /srv --no-pager -C app -C server show HEAD:config.json', 'cd /srv; git -C app -C server show HEAD:config.json',
    'wc -c -f.netrc notes.txt', 'wc -cf.netrc notes.txt', 'cd /srv/app/server; wc -c -fconfig.json notes.txt', 'cd /srv/app/server; wc -cfconfig.json notes.txt', 'git -C \'\' status', 'git -C /srv/app -C -x status',
    // Only the shell's own `cd` moves the shell.
    'timeout 5 cd /srv/other', '/usr/bin/cd /srv/other', 'cd \'\'']) cant(c);
  for (const c of ['timeout -k 5 -s INT 20 git -C /srv/app status', 'timeout 20 git -C /srv/app show HEAD:src/main.c', 'git -C /srv -C app log -1', 'git -C /srv/app/server -C /srv/web show HEAD:main.c', 'head -c5 notes.txt', 'cut -d: -f1 notes.txt', 'git log -C -1']) reads(c);
  // A long path is carried by its last names, and a private place spread over folder and word is still seen.
  for (const c of ['cd /a/b/c/d/server/data && cat chat/x', 'cd /a/b/c/d/e/server && cat data/chat/x', 'cd /a/b/c/d/e/.local/state; ls jarvis-os', 'cd /a/b/c/d/e/.local; cd state; ls jarvis-os', 'git -C /a/b/c/d/e/server/data log -- chat', 'cd /a/b/c/d/e; cd .local; git -C state log -- jarvis-os/x', 'cd /users; ls someone', 'cd /srv/a/b/c/library && cat mail/x', 'git -C /a/b/c/d/server show HEAD:./config.json']) cant(c);
  for (const c of ['cd /a/b/c/users && ls someone', 'cd /a/b/c/d/e/f && cat server/notes.txt', 'git -C /a/b/c/d/e -C f show HEAD:main.c']) reads(c);
  // An option of the subcommand's own is no folder: `git log -C` finds copies.
  assert.equal(bare('git log -C /srv/app'), 'unknown');
});

test('what is judged of one line is bounded by its shape: past the bound it can\'t be told', () => {
  const C = n => '-C a '.repeat(n);
  // Folders: the ones a `cd` leaves and git's own, all together.
  assert.deepEqual(JUDGED_MAX, { parts: 400, folders: 8, folder: 300 });
  for (const c of ['cd /srv; cd a; cd b; cd c; cat notes.txt', `cd /srv; git ${C(7)}log`, `git -C /srv ${C(7)}log`, 'cd /srv; cd a; cd b; git -C x status', `git ${'-C /srv '.repeat(8)}log`]) assert.equal(bare(c), 'reads', c);
  for (const c of ['cd /srv; cd a; cd b; cd c; cd d; cat notes.txt', `cd /srv; git ${C(8)}log`, `git -C /srv ${C(8)}log`, 'cd /srv; cd a; cd b; git -C x -C y status', `git ${'-C /srv '.repeat(9)}log`, `${'cd /srv; '.repeat(9)}ls`]) assert.equal(bare(c), 'unknown', c);
  // Parts of words, over the whole line, the commands' names among them.
  assert.equal(bare(`cat ${'/a '.repeat(399)}`), 'reads');
  assert.equal(bare(`cat ${'/a '.repeat(400)}`), 'unknown');
  assert.equal(bare(`cat /a${':a'.repeat(398)}`), 'reads');
  assert.equal(bare(`cat /a${':a'.repeat(399)}`), 'unknown');
  assert.equal(bare(`${'pwd;'.repeat(401)}`), 'unknown');
  // The end of a folder's path.
  assert.equal(bare(`cd /srv/a/${'x'.repeat(296)}/b; ls`), 'reads');
  assert.equal(bare(`cd /srv/a/${'x'.repeat(297)}/b; ls`), 'unknown');
  assert.equal(bare(`cd /srv/${'x'.repeat(400)}/a/b/c; ls`), 'reads');
  // And a folder with no known one before it, or with no name, can't be placed.
  for (const c of ['cd 5 && pwd', 'cd /srv && cd \'\' && pwd', 'cd /srv && cd - && pwd', 'git -C \'\' -C /srv log', 'git -C 5 -C /srv log']) assert.equal(bare(c), 'unknown', c);
  // A sign is still found past the bound, and says it is not the whole story.
  assert.deepEqual(commandKind(`git ${'-C /srv '.repeat(9)}log; rm /srv/x`), { kind: 'changes', what: ['delete'], more: true });
  // One inside the other: what comes after 50 is still read, and after more nothing is.
  for (const [open, close] of [['$(', ')'], ['"$(', ')"'], ['${a:-', '}'], ['"${a:-', '}"']]) {
    const nest = n => `echo ${open.repeat(n)}a${close.repeat(n)}; rm /srv/x`;
    assert.deepEqual([bare(nest(50)), bare(nest(51))], ['changes', 'unknown'], open);
  }
  // The text itself: no longer than what the hook may report.
  assert.equal(bare(`cat /${'a'.repeat(EXACT_MAX_CHARS - 5)}`), 'reads');
  assert.equal(bare(`cat /${'a'.repeat(EXACT_MAX_CHARS - 4)}`), 'unknown');
});

test('the longest line the hook may report is read in a moment, whatever its shape', () => {
  const to = (head, bit, tail = '') => head + bit.repeat(Math.floor((EXACT_MAX_CHARS - head.length - tail.length) / bit.length)) + tail;
  const deep = 'cd ~/a && cd b && cd c && ';
  const ends = `cd /x/y/${'a'.repeat(95)}/${'b'.repeat(95)}/${'c'.repeat(90)}; cd d; cd e; cd f; `;
  const lines = [to('cd ~/a && git ', '-C a ', 'log'), to(`${deep}git `, '-C a ', 'log'), to(`${deep}cd d && git `, '-C a ', 'log'), to('cd ~/a && git ', '-C /a ', 'log'), to('git -C /srv ', '-C a/a/a/a/a ', 'log'), to('cd /a; ', 'git -C a -C b log;'),
    to('cd /a;', 'cd a;', 'ls'), to('', 'cd /a;', 'ls'), to(`cd /${'a'.repeat(2000)}; cat `, 'a '), `${ends}cat ${'aaaaaaa '.repeat(380)}`, `${ends}cat ${'aaaaaaa:'.repeat(380)}`, `${ends}cat ${`-abcdefgh${'x/'.repeat(33)} `.repeat(45)}`,
    to(`${deep}cat `, '-abcdefgh '), to(`${deep}cat -abcdefgh`, '/a'), to(`${deep}cat `, 'a:'), to(`${deep}cat `, 'a'), to('cat /a', '/.'), to('cat /a', '//'), to('cat ', '../'), to('cd /a;', 'ls;'), to('cd /a && ', 'ls && ', 'ls'), to('cat /a', '|cat'), to('', 'rm a;'), to('', 'sudo ', 'rm x'), to('git ', '-c a ', 'push'),
    to('cat ', '"a"'), to('cat ', '\'a\' '), to('', '$('), `${'$('.repeat(1330)}rm x${')'.repeat(1330)}`, `${'"$('.repeat(790)}rm x${')"'.repeat(790)}`, `${'${a:-'.repeat(660)}x${'}'.repeat(660)}`, to('', '${'), to('', '('), to('', 'a('), to('', '`a`'), to('cat ', '<<a ', '\na'), to('ls ', '>$TMPDIR/a '), to('ls ', '>'), to('cat ', '\\'), to('cat ', '~'), to('sed -n \'', '/a/,/b/p;', 'x\' /a'), to('sed -n \'/', '\\a', '\' /a')];
  for (const c of lines) {
    assert.ok(c.length <= EXACT_MAX_CHARS && c.length > 2000, c.slice(0, 60));
    const t = performance.now();
    bare(c);
    // (It takes a few milliseconds. The time allowed is for a busy machine: unbounded, the first
    // lines took from 100 ms to minutes.)
    assert.ok(performance.now() - t < 400, `${Math.round(performance.now() - t)} ms: ${c.slice(0, 60)}`);
  }
});

test('with no folder known, every place on the line has to be written in full: the shell may stand anywhere', () => {
  for (const c of ['cat hosts.yml', 'cat ./hosts.yml', 'head -5 hosts.yml', 'head -n 5 hosts.yml', 'ls', 'ls -la', 'ls web', 'ls .', 'du -sh', 'du -sh .', 'find . -name x', 'find -name x', 'find web -name x', 'git status', 'git show HEAD:hosts.yml', 'git -C web status', 'cd web', 'cd web && ls', 'cd web; cat /srv/app/notes.txt',
    'grep word hosts.yml', 'grep -n word /srv/app/a.txt hosts.yml', 'grep -e word hosts.yml', 'grep -ne word hosts.yml', 'grep --regexp=word hosts.yml', 'grep -f /srv/app/words.txt hosts.yml', 'grep -c word --file=hosts.yml /srv/app/a.txt', 'grep -c word -fhosts.yml /srv/app/a.txt', 'grep -c -fhosts.yml /srv/app/a.txt', 'grep -c --file=hosts.yml /srv/app/a.txt', 'sed -n 1p hosts.yml', 'awk \'{print}\' hosts.yml', 'jq .a hosts.json',
    'cat /srv/app/a.txt; cat hosts.yml', 'cat hosts.yml; cd /srv/app', 'cat /srv/app/a.txt | cmp - hosts.yml', 'timeout 5 cat hosts.yml', 'stat .', 'wc -c --files0-from=hosts.yml /srv/app/a.txt', 'wc -c -Fhosts.yml /srv/app/a.txt', 'stat hosts.yml', 'wc -l 1.txt', 'cat _hosts',
    // (The pattern after -e might be a file for all this rule knows: on the cautious side.)
    'grep -e word /srv/app/a.txt']) assert.equal(bare(c), 'unknown', c);
  for (const c of ['cat /srv/app/notes.txt', 'cat ~/notes.txt | head -5; date', 'head -n 5 /srv/app/a.txt', 'tail -n +5 /srv/app/a.txt', 'ls -la /srv/app', 'du -sh /srv/app', 'find /srv/app -name x -type f | wc -l', 'find -L /srv/app -maxdepth 2', 'cat /srv/app/a.txt | grep -n "a word" | cut -c1-80 | sort -u', 'sed -n 1,5p /srv/app/a.txt', 'awk \'{print $2}\' /srv/app/a.txt', 'cat /srv/app/a.json | jq .name',
    'cat /srv/app/a.txt | cut -d \' \' -f 2', 'cat /srv/app/a.txt | cmp - /srv/app/b.txt', 'git -C /srv/app status', 'git -C /srv/app -C web log -1 -- main.c', 'timeout 9 git -C ~/app show HEAD:main.c', 'cd /srv/app && cat notes.txt', 'cd ~/app; cd web; git status; ls src',
    'uptime; sleep 2; echo done; pwd', 'ps aux | grep -c node', 'launchctl list | grep example', 'test -f notes.txt && echo yes', 'command -v node; which git', 'df -h', 'printf %s x', 'pgrep -f node']) assert.equal(bare(c), 'reads', c);
  // Beside a sign: the rest can't be told, so "and more", and a file is no scratch file.
  assert.deepEqual(commandKind('rm /srv/app/x; cat hosts.yml'), { kind: 'changes', what: ['delete'], more: true });
  assert.deepEqual(commandKind('rm /srv/app/x; cat /srv/app/hosts.yml'), { kind: 'changes', what: ['delete'], more: false });
  assert.deepEqual(commandKind('ls > $TMPDIR/out.txt'), { kind: 'changes', what: ['write'], more: true });
  assert.deepEqual(commandKind('ls /srv/app > $TMPDIR/out.txt'), { kind: 'changes', what: ['scratch'], more: false });
});

test('a signed command says when it carries something besides its sign', () => {
  const of = c => commandKind(c);
  for (const c of ['sudo find /srv/app -fprint /srv/list.txt -delete', 'find /srv/app -name x -delete -exec ./tool {} +', 'find /srv/app -exec ./tool {} + -delete', 'find /srv/app -fprint /srv/list.txt -delete', 'find /srv/app -name \'*.tmp\' -delete -ok ls']) assert.deepEqual([of(c).kind, of(c).what.includes('delete'), of(c).more], ['changes', true, true], c);
  for (const c of ['tmux kill-session -t main \';\' run-shell ./tool', 'tmux kill-window -t \'main;\' send-keys x', 'tmux kill-pane -t \'#(date)\'']) assert.deepEqual(of(c), { kind: 'changes', what: ['stop'], more: true }, c);
  for (const c of ['git -c core.pager=./tool push', 'git -C /srv/app -c core.hooksPath=/srv/hooks commit -m x', 'git --config-env=core.editor=X commit', 'git --exec-path=/srv/bin push']) assert.deepEqual(of(c), { kind: 'changes', what: ['commit'], more: true }, c);
  // A setting in front of it can name a program too.
  for (const c of ['GIT_EDITOR=./tool git commit', 'A=1 B=2 git push', 'env GIT_EDITOR=./tool git commit', 'sudo env A=1 timeout 60 git push', 'timeout 60 env A+=1 git push']) assert.deepEqual(of(c), { kind: 'changes', what: ['commit'], more: true }, c);
  for (const [c, sign] of [['timeout 60 git push', 'commit'], ['find /srv/app -name \'*.tmp\' -type f -delete', 'delete'], ['tmux kill-session -t main', 'stop'], ['git -C /srv/app commit -m "one; two"', 'commit'], ['git commit -c HEAD', 'commit'], ['sudo rm /srv/app/x', 'delete']]) assert.deepEqual(of(c), { kind: 'changes', what: [sign], more: false }, c);
});

test('a written file\'s name that can run something is not "the rest only reads"', () => {
  for (const c of ['ls /srv/app > "$TMPDIR/$(cat /srv/name.txt)"', 'ls /srv/app > $TMPDIR/`date`', 'ls /srv/app > ${TMPDIR:-$(date)}/x', 'ls /srv/app > "$TMPDIR/${X:-y}"', 'ls /srv/app > $1', 'ls /srv/app > $TMPDIR/$((1 + 1))', 'ls /srv/app > $\'x\'', 'ls /srv/app > "$TMPDIR/$(ls)" 2>>$TMPDIR/err']) {
    assert.deepEqual(commandKind(c), { kind: 'changes', what: ['write'], more: true }, c);
    assert.equal(shellCommands(c).rest, false, c);
  }
  // What runs in the name is read for its signs too.
  assert.deepEqual(commandKind('ls /srv/app > "$TMPDIR/$(rm /srv/x; date)"'), { kind: 'changes', what: ['delete', 'write'], more: true });
  // A plain variable is judged as it is written.
  for (const [c, sign] of [['ls /srv/app > $TMPDIR/x', 'scratch'], ['ls /srv/app > "${TMPDIR}/x"', 'scratch'], ['ls /srv/app >> $OTHER/x', 'write'], ['ls /srv/app > "${OTHER}"', 'write']]) {
    assert.deepEqual(commandKind(c), { kind: 'changes', what: [sign], more: false }, c);
    assert.equal(shellCommands(c).rest, true, c);
  }
});

test('tmux is never "only reads": any of its commands can carry another', () => {
  for (const c of ['tmux ls', 'tmux ls \';\' kill-server', 'tmux list-sessions \';\' send-keys -t main ls Enter', 'tmux ls -F \'#(date)\'', 'tmux has-session -t main', 'tmux list-panes -a']) cant(c);
  changes('tmux kill-server', ['stop']);
  changes('git commit -m x && rm y && npm i', ['install', 'commit', 'delete']);
  assert.deepEqual(Object.keys(CHANGE_WORDS).filter(k => !/^[a-z-]+$/.test(k) || !/^[a-zA-Z -]+$/.test(CHANGE_WORDS[k])), []);
});

test('no sign where nothing of the kind runs', () => {
  for (const c of ['grep -rn "rm -rf" src', 'echo "git push"', 'cat <<EOF\nrm -rf x\ngit push\nEOF', 'git log --grep=commit', 'command -v rm', 'which rm', 'type kill', 'kill -0 123', 'kill -l', 'git branch --list', 'git status',
    '~/Projects/jarvis/bin/release-pin --check abc1234', '~/Projects/jarvis/bin/release-pin --help', '~/Projects/jarvis/bin/commit-check /srv/app', '~/Projects/jarvis/bin/commit-check-card --help', '~/Projects/jarvis/bin/board-write --dry-run x.json',
    '~/Projects/jarvis/bin/jarvis-start --status', '~/Projects/tools/bin/install-things --check', '~/Projects/tools/bin/install-things --help', 'ls install', 'install -m 644 a.txt b.txt', 'launchctl list', 'launchctl print gui/501/x', 'npm test', 'npm run build', 'python3 -c \'print("rm x")\'',
    'a=(rm x)', 'ls *(rm)', 'echo $((rm - 1))', '[[ $x =~ (rm|kill) ]]', 'case "$1" in rm) echo x;; kill|pkill) echo y;; esac', 'echo a{rm,kill}b', 'cat <<EOF\n$(rm x)\nEOF']) assert.notEqual(kind(c), 'changes', c);
});

test('a command that runs inside a substitution, a subshell or a group is read for its signs', () => {
  changes('x=$(rm y)', ['delete']);
  changes('echo "$(git -C /srv/app push origin main 2>&1 | tail -1)"', ['commit']);
  changes('echo `rm y`', ['delete']);
  changes('(cd /srv/app && rm x)', ['delete']);
  changes('test -f ok || { echo STOP; exit 1; }\n~/Projects/jarvis/bin/commit-check /srv/app --commit "a message"', ['commit']);
  changes('[ "$(git -C /srv/app rev-parse --short HEAD)" = abc1234 ] && [ -z "$(git -C /srv/app status --short)" ] || { echo STOP; exit 1; }; launchctl kickstart -k gui/501/com.example.me', ['restart-self'], { ownLabel: 'com.example.me' });
  changes('f() { rm x; }; f', ['delete']);
  changes('diff <(ls a) <(rm b)', ['delete']);
  changes('case "$1" in go) rm x;; esac', ['delete']);
  changes('x=$(echo $(echo $(rm y)))', ['delete']);
  changes('echo "$(cat > keep.txt)"', ['write']);
  // None of it is ever "only reads".
  for (const c of ['(cat f)', '{ cat f; }', 'x=$(cat f)', 'cat <(cat f)', 'echo $((1 + 1))', 'case x in a) cat f;; esac', 'a=(cat f)']) cant(c);
  // Four deep is not read: no sign, and still not "only reads".
  cant('x=$(echo $(echo $(echo $(rm y))))');
});

test('no text, or text outside plain ASCII: can\'t tell', () => {
  for (const c of [null, undefined, '', 42, 'cat caf\u00e9.txt', 'cat a\u202eb', 'cat a\rb', 'git commit -m "\u00a7 12"']) assert.deepEqual(commandKind(c), { kind: 'unknown', what: [] });
});

test('the reader: quotes, here-documents and substitutions are not commands', () => {
  const names = c => shellCommands(c).commands.map(w => w[0].text);
  assert.deepEqual(names('a "b; c" \'d && e\' | f'), ['a', 'f']);
  assert.deepEqual(names('a <<EOF\nrm x\nEOF\nb'), ['a', 'b']);
  assert.deepEqual(names('a <<-EOF\n\trm x\n\tEOF\nb'), ['a', 'b']);
  assert.deepEqual(names('a <<\'E\' | b\nrm x\nE\nc'), ['a', 'b', 'c']);
  // What a substitution runs is read as commands of its own, before the one that holds it.
  assert.deepEqual(names('a "$(rm x; echo ")")" ; b'), ['rm', 'echo', 'a', 'b']);
  assert.deepEqual(names('a $(cat <<E\n)\'"\nE\n) ; b'), ['cat', 'a', 'b']);
  assert.deepEqual(names('a `rm x` ; b'), ['rm', 'a', 'b']);
  assert.deepEqual(names('a ${x:-rm} ; b # rm y\nc'), ['a', 'b', 'c']);
  assert.deepEqual(names('a $\'it\\\'s; rm\' ; b'), ['a', 'b']);
  // Left open: the reading ends there, and keeps what was whole before it.
  assert.deepEqual(names('a ; b "c'), ['a', 'b']);
  assert.deepEqual(names('a <<EOF\nrm x'), ['a']);
  assert.deepEqual(names('a ; b $(c'), ['a', 'b']);
  // A subshell and a group hold commands; a bracket inside a word, `((` and a case pattern do not.
  assert.deepEqual(names('a ; ( b ; c ) ; d'), ['a', 'b', 'c', 'd']);
  assert.deepEqual(names('a || { b; c; }\nd'), ['a', 'b', 'c', 'd']);
  assert.deepEqual(names('a ; f() { b; }'), ['a', 'f\u0000', 'b']);
  assert.deepEqual(names('a ; b c(d e) ; f'), ['a', 'b', 'f']);
  assert.deepEqual(names('a ; (( b = 1 )) ; c'), ['a', '\u0000', 'c']);
  assert.deepEqual(names('case x in a) b ;; c|d) e ;& f) g ;; esac'), ['b', 'e', 'g', 'esac']);
  assert.deepEqual(names('a <(b) >(c)'), ['a', 'b', 'c']);
  assert.equal(shellCommands('a ; b').whole, true);
  for (const c of ['a $x', 'a "b$x"', 'a `b`', 'a \\b', 'a <b', 'a >b', 'a &', 'a |& b', 'a # b', 'a =b', 'a (b)', 'a {b}', 'a ;; b', 'a &&', 'a\n&& b', 'a "b\\\nc"', '']) assert.equal(shellCommands(c).whole, false, c);
  assert.deepEqual(shellCommands('a > "$TMPDIR/x y" 2>>log').writes, ['"$TMPDIR/x y"', 'log']);
});

test('the kind of a card: Bash by its exact text alone, other tools by their name', () => {
  const bash = extra => ({ tool: 'Bash', description: 'Only looks at a file', inputPreview: JSON.stringify({ command: 'cat /srv/app/notes.txt', description: 'Only looks at a file' }), ...extra });
  assert.equal(cardKind(bash({ exact: 'cat /srv/app/notes.txt' })).kind, 'reads');
  // No exact text from the hook: the preview and the description are never read for it.
  assert.equal(cardKind(bash({ exact: null })).kind, 'unknown');
  assert.equal(cardKind(bash({})).kind, 'unknown');
  assert.equal(cardKind(bash({ exact: 'rm -rf build' })).kind, 'changes');
  assert.equal(cardKind({ tool: 'Bash', description: 'cat /srv/app/notes.txt', inputPreview: '{"command":"cat /srv/app/notes.txt"}', exact: 'curl -s http://127.0.0.1:1/x' }).kind, 'unknown');
  assert.equal(cardKind({ tool: 'Read', inputPreview: '{"file_path":"/srv/app/a.txt"}' }).kind, 'reads');
  assert.equal(cardKind({ tool: 'Read', inputPreview: '{"file_path":"/home/x/.ssh/id_rsa"}' }).kind, 'unknown');
  assert.equal(cardKind({ tool: 'Read', inputPreview: '{"file_path":"/srv/a.txt"}', cut: true }).kind, 'unknown');
  assert.equal(cardKind({ tool: 'Read', inputPreview: '{"file_path":"/srv/a \u22ef 12 code points elided \u22ef"}' }).kind, 'unknown');
  assert.equal(cardKind({ tool: 'Read', inputPreview: 'not json' }).kind, 'unknown');
  // Glob lists names. Grep searches every file of a folder, and its path doesn't say it is one.
  assert.equal(cardKind({ tool: 'Glob', inputPreview: '{"pattern":"**/*.js","path":"/srv/app"}' }).kind, 'reads');
  for (const input of [{ pattern: 'x', path: '/srv/app' }, { pattern: 'x', path: '/srv/app/main.c' }, { pattern: 'x' }, { pattern: 'x', path: '/srv/app', glob: '*.js', output_mode: 'content' }]) assert.equal(cardKind({ tool: 'Grep', inputPreview: JSON.stringify(input) }).kind, 'unknown', JSON.stringify(input));
  // A place with a `..`, one not written in full, and a private one under spare slashes.
  for (const [tool, input] of [['Glob', { pattern: '**/*.js' }], ['Glob', { pattern: '/srv/app/*.js' }], ['Read', { file_path: '/srv/app/../other/a.txt' }], ['Read', { file_path: 'hosts.yml' }], ['Read', { file_path: '/srv/app//.config/./x' }], ['Glob', { pattern: '../*' }], ['Glob', { pattern: '*', path: 'web' }], ['Glob', { pattern: '*', path: '/Users/someone/' }], ['Read', {}], ['Read', { file_path: 7 }]]) assert.equal(cardKind({ tool, inputPreview: JSON.stringify(input) }).kind, 'unknown', JSON.stringify(input));
  assert.deepEqual(cardKind({ tool: 'Write', inputPreview: '{"file_path":"/srv/a.txt"}' }), { kind: 'changes', what: ['write'] });
  for (const tool of ['WebFetch', 'WebSearch', 'Agent', 'mcp__x__y', '', undefined]) assert.equal(cardKind({ tool, inputPreview: '{}' }).kind, 'unknown');
  assert.equal(cardKind(null).kind, 'unknown');
});

test('what it is for: the asker\'s own words, one line, cut, and never a secret', () => {
  assert.equal(forText({ tool: 'Bash', description: 'Claude Code says', inputPreview: JSON.stringify({ command: 'x', description: 'See how far\n the install is' }) }), 'See how far the install is');
  assert.equal(forText({ tool: 'Bash', description: 'Claude Code says', inputPreview: '{"command":"x"}' }), 'Claude Code says');
  assert.equal(forText({ tool: 'Bash', description: '', inputPreview: 'not json' }), null);
  const long = forText({ description: 'word '.repeat(60) });
  assert.equal(Array.from(long).length <= FOR_MAX, true);
  assert.equal(long.endsWith('\u2026'), true);
  // (An invented token, put together here so that no scan of this file takes it for one.)
  assert.equal(forText({ description: `use ${['gh', 'p_'].join('')}${'ab12'.repeat(9)} here` }), null);
  assert.equal(forText({ description: `use ${['gh', 'p_'].join('')} here` }), 'use ghp_ here');
  assert.equal(forText({ description: 'a\u202eb' }).includes('\u202e'), false);
});

test('the notification: fixed words, a roster name and a time, nothing of the command', () => {
  const at = new Date(2030, 0, 5, 13, 0).getTime();
  const until = new Date(2030, 0, 5, 13, 51).getTime();
  assert.equal(pushWords([{ kind: 'reads', who: 'lead', refusesAt: until }], at, { lead: 'Jarvis' }), 'Only reads. Jarvis waits on it until 1:51 pm.');
  assert.equal(pushWords([{ kind: 'reads', who: null, refusesAt: until }], at, { lead: 'Jarvis' }), 'Only reads. It refuses itself at 1:51 pm.');
  assert.equal(pushWords([{ kind: 'reads', who: 'run', run: 'Ultron', refusesAt: until }], at, { lead: 'Jarvis' }), 'Only reads. Only Ultron waits on it until 1:51 pm.');
  assert.equal(pushWords([{ kind: 'reads', who: 'run', refusesAt: null }], at, { lead: 'Jarvis' }), 'Only reads. It waits until you answer.');
  assert.equal(pushWords([{ kind: 'changes', what: ['restart-self'], who: 'lead' }], at, { lead: 'Jarvis' }), 'Changes something: restarts the JarvisOS server. Jarvis waits until you answer.');
  assert.equal(pushWords([{ kind: 'changes', what: ['commit', 'delete'], who: null }], at), 'Changes something: commits or pushes, deletes something. It waits until you answer.');
  assert.equal(pushWords([{ kind: 'unknown', who: null, refusesAt: until }], at), 'Can\'t tell from here what it does. It refuses itself at 1:51 pm.');
  // A card still open past the time it was to refuse itself never "waits until you answer".
  assert.equal(pushWords([{ kind: 'reads', who: null, refusesAt: at - 60e3 }], at), 'Only reads. Its time ran out at 12:59 pm.');
  assert.equal(pushWords([{ kind: 'reads', who: 'lead', refusesAt: at }], at, { lead: 'Jarvis' }), 'Only reads. Its time ran out at 1:00 pm.');
  assert.equal(isCardPush('Only reads. Its time ran out at 12:59 pm.'), true);
  // Among several, a time already past is not "the first" to come.
  assert.equal(pushWords([{ kind: 'reads', refusesAt: at - 60e3 }, { kind: 'reads', refusesAt: until }], at), '2 approvals wait. All only read. The first refuses itself at 1:51 pm.');
  assert.equal(pushWords([{ kind: 'reads', refusesAt: at - 60e3 }, { kind: 'unknown', refusesAt: at }], at), '2 approvals wait.');
  // The line holds more than its signs say: the server's word, a sign off the table, or more than four.
  assert.equal(pushWords([{ kind: 'changes', what: ['delete'], more: true, who: null }], at), 'Changes something: deletes something, and more it can\'t tell from here. It waits until you answer.');
  assert.equal(pushWords([{ kind: 'changes', what: ['delete', 'rm -rf /'], who: null }], at), 'Changes something: deletes something, and more it can\'t tell from here. It waits until you answer.');
  assert.equal(pushWords([{ kind: 'changes', what: ['restart', 'stop', 'install', 'commit', 'delete'], who: null }], at), 'Changes something: restarts or stops a service, stops a program, installs or updates software, commits or pushes, and more it can\'t tell from here. It waits until you answer.');
  assert.equal(pushWords([{ kind: 'changes', what: ['delete'], more: 'yes', who: null }], at), 'Changes something: deletes something. It waits until you answer.');
  assert.equal(isCardPush('Changes something: deletes something, and more it can\'t tell from here. It waits until you answer.'), true);
  assert.equal(isCardPush('Changes something: deletes something, and more. It waits until you answer.'), false);
  // A kind or a sign it does not know is "can't tell".
  assert.equal(pushWords([{ kind: 'new-kind', who: null }], at), 'Can\'t tell from here what it does. It waits until you answer.');
  assert.equal(pushWords([{ kind: 'changes', what: ['rm -rf /'], who: null }], at), 'Can\'t tell from here what it does. It waits until you answer.');
  // More than one: how many, "all only read" only when every one does.
  assert.equal(pushWords([{ kind: 'reads', refusesAt: until + 60e3 }, { kind: 'reads', refusesAt: until }], at), '2 approvals wait. All only read. The first refuses itself at 1:51 pm.');
  assert.equal(pushWords([{ kind: 'reads' }, { kind: 'unknown' }], at), '2 approvals wait.');
  assert.equal(pushWords([], at), null);
  // A name that is no roster name is left out, never sent.
  assert.equal(pushWords([{ kind: 'reads', who: 'lead' }], at, { lead: 'rm -rf $(x)' }), 'Only reads. It waits until you answer.');
  assert.equal(pushWords([{ kind: 'reads', who: 'run', run: '<b>x</b>' }], at), 'Only reads. It waits until you answer.');
  for (const body of ['Only reads. cat ~/.ssh/id_rsa', 'Only reads.', 'Jarvis needs an approval', 'Changes something: rm -rf x. It waits until you answer.', 'Only reads. It waits until you answer. See how far the install is', 'x'.repeat(300), null, 7]) assert.equal(isCardPush(body), false, String(body));
});

test('the log line: labels and numbers, never the command or its description', () => {
  const p = { requestId: 'abcde', relayedAt: 0, state: 'allowed', exact: 'cat SECRET-WORD', description: 'DESCRIPTION-WORD' };
  const line = endLine(p, { kind: 'changes', what: ['commit'], who: 'run', run: 'Ultron' }, 7 * 60e3);
  assert.equal(line, 'card-line: request abcde allowed after 7 min: changes (commit), a subagent\'s (Ultron)');
  assert.equal(endLine({ ...p, state: 'refused' }, { kind: 'reads', who: 'lead' }, 60e3), 'card-line: request abcde refused itself after 1 min: reads, the lead\'s own');
  assert.equal(endLine({ ...p, state: 'elsewhere' }, { kind: 'unknown', who: null }, 0), 'card-line: request abcde answered elsewhere after 0 min: unknown, asker not known');
  assert.equal(/SECRET-WORD|DESCRIPTION-WORD/.test(line), false);
});

function fakeStore(cards) {
  const redrawn = [];
  return { redrawn, openPermissions: () => cards.filter(p => p.state === 'open'), publicPermission: p => ({ refusesAt: p.refusesAt }), redrawPermission: p => { redrawn.push(p.requestId); return true; } };
}
const card = extra => ({ requestId: 'abcde', tool: 'Bash', description: 'Look at a file', inputPreview: '{"command":"cat notes.txt","description":"Look at a file"}', exact: 'cat /srv/app/notes.txt', relayedAt: 1000, state: 'open', messageId: 'm1', ...extra });

test('a card\'s line: kind, who asks, what for, and what goes on meanwhile', () => {
  const p = card();
  let who = null;
  let going = { builds: 2, reviews: 1 };
  const lines = createCardLines({ store: fakeStore([p]), lead: 'Jarvis', who: () => who, going: () => going, now: () => 2000, log: () => {} });
  assert.deepEqual(lines.lineOf(p), { v: 1, kind: 'reads', lead: 'Jarvis', who: null, for: 'Look at a file' });
  who = { own: true };
  assert.deepEqual(lines.lineOf(p), { v: 1, kind: 'reads', lead: 'Jarvis', who: 'lead', for: 'Look at a file', builds: 2, reviews: 1 });
  // What goes on is said only when the server could list every run.
  going = null;
  assert.equal('builds' in lines.lineOf(p), false);
  going = { builds: -1, reviews: 0 };
  assert.equal('builds' in lines.lineOf(p), false);
  who = { own: false, run: 'Ultron', runKind: 'review' };
  going = { builds: 2, reviews: 1 };
  assert.deepEqual(lines.lineOf(p), { v: 1, kind: 'reads', lead: 'Jarvis', who: 'run', run: 'Ultron', runKind: 'review', for: 'Look at a file' });
  who = { own: false, run: 'rm -rf $(x)' };
  assert.deepEqual(lines.lineOf(p), { v: 1, kind: 'reads', lead: 'Jarvis', who: 'run', for: 'Look at a file' });
  // A who() or going() that throws costs the name, never the card.
  const broken = createCardLines({ store: fakeStore([p]), lead: 'Jarvis', who: () => { throw new Error('x'); }, going: () => { throw new Error('y'); }, log: () => {} });
  assert.deepEqual(broken.lineOf(p), { v: 1, kind: 'reads', lead: 'Jarvis', who: null, for: 'Look at a file' });
  assert.deepEqual(lines.lineOf(card({ exact: 'launchctl kickstart -k gui/1/me' })).what, ['restart']);
  assert.deepEqual(createCardLines({ ownLabel: 'me', lead: 'Jarvis' }).lineOf(card({ exact: 'launchctl kickstart -k gui/1/me' })).what, ['restart-self']);
});

test('with a second card open, nothing is said of what goes on', () => {
  const a = card(), b = card({ requestId: 'fghij' });
  const lines = createCardLines({ store: fakeStore([a, b]), lead: 'Jarvis', who: () => ({ own: true }), going: () => ({ builds: 2, reviews: 0 }), log: () => {} });
  assert.equal('builds' in lines.lineOf(a), false);
});

test('the push waits for the hook\'s exact text only while it can still come', () => {
  let t = 1000;
  let mode = true;
  const lines = createCardLines({ exactMode: () => mode, now: () => t });
  assert.equal(lines.pushWait(card({ exact: null })), EXACT_WINDOW_AFTER_MS);
  t = 1000 + EXACT_WINDOW_AFTER_MS - 300;
  assert.equal(lines.pushWait(card({ exact: null })), 300);
  t = 1000 + EXACT_WINDOW_AFTER_MS;
  assert.equal(lines.pushWait(card({ exact: null })), 0);
  t = 500;   // a clock that reads before the relay never waits longer than the window
  assert.equal(lines.pushWait(card({ exact: null })), EXACT_WINDOW_AFTER_MS);
  t = 1000;
  assert.equal(lines.pushWait(card()), 0, 'it has its text');
  assert.equal(lines.pushWait(card({ exact: null, exactSettled: true })), 0, 'a report spoke for it and gave none');
  assert.equal(lines.pushWait(card({ exact: null, tool: 'Read' })), 0);
  assert.equal(lines.pushWait(card({ exact: null, inputPreview: '{"command":"a \u22ef 12 code points elided \u22ef"}' })), 0, 'a cut preview never gets one');
  assert.equal(lines.pushWait(card({ exact: null, relayedAt: undefined })), 0);
  mode = false;
  assert.equal(lines.pushWait(card({ exact: null })), 0, 'Bash cards get no exact text in this mode');
});

test('the push\'s words are the open cards\', and null with none', () => {
  const p = card({ refusesAt: new Date(2030, 0, 5, 13, 51).getTime() });
  const store = fakeStore([p]);
  const lines = createCardLines({ store, lead: 'Jarvis', who: () => ({ own: true }), now: () => new Date(2030, 0, 5, 13, 0).getTime(), log: () => {} });
  assert.equal(lines.pushBody(), 'Only reads. Jarvis waits on it until 1:51 pm.');
  p.state = 'allowed';
  assert.equal(lines.pushBody(), null);
});

test('after a sessions pass, a card whose line changed is sent again, once', () => {
  const p = card();
  const store = fakeStore([p]);
  let who = null;
  const lines = createCardLines({ store, lead: 'Jarvis', who: () => who, log: () => {} });
  assert.equal(lines.refresh(), 0, 'no page has had it yet');
  lines.lineOf(p);
  assert.equal(lines.refresh(), 0, 'nothing changed');
  who = { own: true };
  assert.equal(lines.refresh(), 1);
  assert.deepEqual(store.redrawn, ['abcde']);
  lines.lineOf(p);   // the redraw's own send
  assert.equal(lines.refresh(), 0);
  // One whose first send is still to come is left to that send.
  who = null;
  p.messageId = null;
  assert.equal(lines.refresh(), 0);
});

test('a card\'s end is logged once, by the line a page last got', () => {
  const p = card({ relayedAt: 0 });
  const said = [];
  const lines = createCardLines({ store: fakeStore([p]), lead: 'Jarvis', who: () => ({ own: true }), now: () => 3 * 60e3, log: l => said.push(l) });
  lines.lineOf(p);
  lines.ended(p);
  assert.deepEqual(said, [], 'still open');
  p.state = 'allowed';
  p.exact = null;   // the store drops it once a card has closed
  lines.ended(p);
  lines.ended(p);
  assert.deepEqual(said, ['card-line: request abcde allowed after 3 min: reads, the lead\'s own']);
});
