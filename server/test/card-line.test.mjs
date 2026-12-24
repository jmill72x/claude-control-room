// What a card is (NEXT §187): lib/card-line.mjs and lib/shell-words.mjs. Every command here
// is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commandKind, cardKind, forText, pushWords, isCardPush, endLine, createCardLines, privateWord, CHANGE_WORDS, FOR_MAX } from '../lib/card-line.mjs';
import { shellCommands } from '../lib/shell-words.mjs';
import { EXACT_WINDOW_AFTER_MS } from '../lib/exact-commands.mjs';

const kind = (c, o) => commandKind(c, o).kind;
const what = (c, o) => commandKind(c, o).what;
const reads = c => assert.equal(kind(c), 'reads', c);
const cant = c => assert.equal(kind(c), 'unknown', c);
const changes = (c, signs, o) => { assert.equal(kind(c, o), 'changes', c); assert.deepEqual(what(c, o), signs, c); };

test('only reads: plain commands from the list, joined by ; && || | and line breaks', () => {
  reads('cat notes.txt');
  reads('cd /srv/app && git status --short | head -5');
  reads('git -C /srv/app log --oneline -5; git -C /srv/app diff --cached --stat');
  reads('grep -rn "needle" src | sort -u | uniq -c');
  reads('ls -la build\nwc -l build/out.txt\ndate');
  reads('tail -n 40 /var/log/app.log || echo none');
  reads('cat a.txt &&\n  head -3 b.txt');
  reads('sed -n \'10,20p\' main.c');
  reads('sed -E \'s/a+/b/g\' main.c | head');
  reads('awk -F, \'{print $2}\' data.csv');
  reads('find src -name \'*.js\' -type f -mtime -2 | wc -l');
  reads('ps aux | grep -c node');
  reads('/usr/bin/grep -c x file.txt');
  reads('timeout 20 git -C /srv/app fsck --no-dangling');
  reads('git branch --show-current; git stash list; git remote; git worktree list');
  reads('echo done; pwd; uptime; sleep 2');
  reads('find . -name x | wc -l');
  reads('launchctl list | grep example; launchctl blame gui/501/com.example.job');
});

test('the redirects that write nothing are taken, and no other', () => {
  reads('ls missing 2>/dev/null');
  reads('ls missing 2> /dev/null | head');
  reads('grep x f 2>&1 | tail -3');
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
  reads('grep "a > b" notes.txt');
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
  for (const c of ['jq -n env', 'jq -r \'$ENV.HOME\' f', 'jq -f prog.jq f', 'rg --pre evil x', 'rg --pre=evil x', 'rg --hostname-bin evil x', 'rg -z x', 'rg -nz x', 'rg --search-zip x', 'file -C -m magic', 'date 010112002030', 'hostname new-name', 'sysctl -w a=1', 'sysctl a=1', 'ps eww', 'ps -E', 'launchctl remove x',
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
  const more = (c, o) => commandKind(c, o).more;
  // The sign is sure; what stands beside it is not.
  assert.deepEqual(commandKind('rm -f /tmp/a && ./deploy.sh --prod'), { kind: 'changes', what: ['delete'], more: true });
  for (const c of ['rm x; ./tool', 'rm x && curl -s http://127.0.0.1:1/x', 'git push origin main; node run.mjs', 'rm "$F"; ls', 'rm x; cat $(ls)', 'rm x &', 'x=$(rm y)', '(cd /srv/app && rm x)', 'rm x; cat <<EOF\nhello\nEOF',
    'rm x; cat ~/.ssh/id_ed25519', 'rm x; cd ~/.config && cat gh/hosts.yml', 'rm x; ls *.txt', 'echo hi > keep.txt; ./tool', 'ls > $TMPDIR/out.txt; ./tool', 'rm x; tmux ls']) assert.equal(more(c), true, c);
  // All of the line is a sign or a plain read: nothing more to say.
  for (const c of ['rm -f build/a', 'rm x && ls -la && git status', 'git -C /srv/app push origin main', 'cat notes.txt; rm y; wc -l other.txt', 'ls > keep.txt', 'ls > $TMPDIR/out.txt', 'cd /srv/app && rm x && ls',
    'launchctl kickstart -k gui/501/com.example.me 2>&1 | tail -1']) assert.equal(more(c), false, c);
  // More signs than are named: the rest is "more".
  const many = commandKind('launchctl bootout gui/501/x; kill 12; npm i; git push; rm y; ~/Projects/jarvis/bin/board-write x.json; ls > keep.txt');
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
  for (const c of ['cd /srv/app && cat notes.txt', 'cd /srv/app && git status && git -C web log -1', 'cd /srv/app; cd web; ls -la src', 'cd /srv/app && grep -rn word src | head -5']) reads(c);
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
  const bash = extra => ({ tool: 'Bash', description: 'Only looks at a file', inputPreview: JSON.stringify({ command: 'cat notes.txt', description: 'Only looks at a file' }), ...extra });
  assert.equal(cardKind(bash({ exact: 'cat notes.txt' })).kind, 'reads');
  // No exact text from the hook: the preview and the description are never read for it.
  assert.equal(cardKind(bash({ exact: null })).kind, 'unknown');
  assert.equal(cardKind(bash({})).kind, 'unknown');
  assert.equal(cardKind(bash({ exact: 'rm -rf build' })).kind, 'changes');
  assert.equal(cardKind({ tool: 'Bash', description: 'cat notes.txt', inputPreview: '{"command":"cat notes.txt"}', exact: 'curl -s http://127.0.0.1:1/x' }).kind, 'unknown');
  assert.equal(cardKind({ tool: 'Read', inputPreview: '{"file_path":"/srv/app/a.txt"}' }).kind, 'reads');
  assert.equal(cardKind({ tool: 'Read', inputPreview: '{"file_path":"/home/x/.ssh/id_rsa"}' }).kind, 'unknown');
  assert.equal(cardKind({ tool: 'Read', inputPreview: '{"file_path":"/srv/a.txt"}', cut: true }).kind, 'unknown');
  assert.equal(cardKind({ tool: 'Read', inputPreview: '{"file_path":"/srv/a \u22ef 12 code points elided \u22ef"}' }).kind, 'unknown');
  assert.equal(cardKind({ tool: 'Read', inputPreview: 'not json' }).kind, 'unknown');
  assert.equal(cardKind({ tool: 'Grep', inputPreview: '{"pattern":"x","path":"/srv/app"}' }).kind, 'reads');
  assert.equal(cardKind({ tool: 'Grep', inputPreview: '{"pattern":"x","path":"/srv/app","glob":".env"}' }).kind, 'unknown');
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
  assert.equal(pushWords([{ kind: 'changes', what: ['restart-self'], who: 'lead' }], at, { lead: 'Jarvis' }), 'Changes something: restarts JarvisOS. Jarvis waits until you answer.');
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
const card = extra => ({ requestId: 'abcde', tool: 'Bash', description: 'Look at a file', inputPreview: '{"command":"cat notes.txt","description":"Look at a file"}', exact: 'cat notes.txt', relayedAt: 1000, state: 'open', messageId: 'm1', ...extra });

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
