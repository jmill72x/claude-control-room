// A Feed post's tables (lib/orbit/papers.js, postParts; Feed.jsx), and the place a tapped alert opens at
// (lib/orbit/stay-at.js). The players and the sites are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cellNodes, postParts, POST_CELLS } from '../src/lib/orbit/papers.js';
import { stayAt, STAY_MS } from '../src/lib/orbit/stay-at.js';

const TABLE = '| Player | Opp | Proj | Rank |\n|---|:-:|--:|--:|\n| Arlo Quillfeather | @ABC | 14.2 | 3 |\n| Cassius Wrenmoorland | @QRS | 104.6 | 107 |';
const said = nodes => nodes.map(n => (n.type === 'link' ? { href: n.href, words: n.children.map(c => c.text).join(''), host: n.host ?? null } : n.text));

test('a post without a table is one part, as it was written', () => {
  for (const text of ['Line one.\nA | B\nLine three.', '# A heading\n\n> said\n---\nA long line that an editor wrapped somewhere about here\nand its end.', '```\n' + TABLE + '\n```', '~~~~\n```\n' + TABLE + '\n~~~~', 'a\r\nb']) {
    assert.deepEqual(postParts(text), [{ type: 'md', text }]);
  }
  assert.deepEqual(postParts(''), []);
});

test('a table is a part of its own, between what was written; its columns keep their sides', () => {
  const parts = postParts(`**Digest**\nIntro.\n\n${TABLE}\n\nAfter.\n\`\`\`\n| a | b |\n|---|---|\n\`\`\`\n${TABLE}`);
  assert.deepEqual(parts.map(p => p.type), ['md', 'table', 'md', 'table']);
  assert.deepEqual([parts[1].head, parts[1].sides, parts[1].rows[0]], [['Player', 'Opp', 'Proj', 'Rank'], ['left', 'center', 'right', 'right'], ['Arlo Quillfeather', '@ABC', '14.2', '3']]);
  assert.equal(parts[0].text, '**Digest**\nIntro.\n');
  assert.match(parts[2].text, /^\nAfter\.\n```\n\| a/);
});

test('four short columns stay a table on a phone, also with a long name or a link in a cell; long words or many columns are cards', () => {
  const wide = text => postParts(text)[0].wide;
  assert.equal(wide(TABLE), false);
  assert.equal(wide('| Player | News | Pts |\n|---|---|--:|\n| Dov Marrowbell | Report (https://www.sports.example/a/very/long/path?x=1234567890123456789) | 7.1 |'), false);
  assert.equal(wide('| Player | News | Pts |\n|---|---|--:|\n| Dov Marrowbell | [Report](https://a-rather-long-name.of-a-host.example.com/) | 7.1 |'), true);
  assert.equal(wide('| A | B | C | D | E | F | G | H |\n|-|-|-|-|-|-|-|-|\n| 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |'), true);
});

test('a table too big to draw is shown as its text', () => {
  const big = `| a | b |\n|---|---|\n${'| 1 | 2 |\n'.repeat(3000)}`;
  assert.deepEqual(postParts(big).map(p => p.type), ['code']);
  // And many small ones share one count, far under a file's.
  const wide = `|${' a |'.repeat(10)}\n|${'-|'.repeat(10)}\n`, one = `${wide}${'|\n'.repeat(39)}\n`; // 400 cells each
  const kinds = postParts(one.repeat(8)).map(p => p.type);
  assert.equal(POST_CELLS, 2000);
  assert.deepEqual(kinds, [...Array(5).fill('table'), ...Array(3).fill('code')]);
  const long = `| ${'a'.repeat(300)} | b |\n|---|---|\n${'| 1 | 2 |\n'.repeat(100)}`;
  assert.deepEqual(postParts(long).map(p => p.type), ['code'], 'nor a long heading said again in every card');
});

test('a host stands alone only where nothing can be read into it', () => {
  const href = 'https://evil.example/x', bare = 'evil.example', rlo = '\u202e', feff = '\ufeff';
  const words = cell => said(cellNodes(cell)).filter(x => x.href).map(x => [x.words, x.host]);
  for (const cell of [href, `See ${href}`, `${href} now`, `a ${href} b`]) assert.deepEqual(words(cell), [[bare, null]], cell);
  // Turned round by an override, glued to what follows, or stuck to what stands before: the whole address.
  for (const cell of [`${rlo}${href}`, `a ${rlo}${href}`, `${href} ${feff}`.replace(' ', ''), `${href}${feff}.bank.example`, `bank.example/${href}`, `**bank.example/**${href}`, `\u00a0${href}`, `${href}\u2009b`, `"${href}"`, `<${href}>x`]) {
    for (const [w, host] of words(cell)) assert.ok(w.startsWith('https://evil.example/x') && host === null, JSON.stringify([cell, w]));
    assert.equal(words(cell).length, 1, JSON.stringify(cell));
  }
  // An override with a space after it is stopped by the link's own isolation, and so in every text.
  const css = readFileSync(new URL('../src/orbit/orbit.css', import.meta.url), 'utf8');
  assert.match(css, /\n\.o-md a, \.o-paper a, \.o-tbl a \{ unicode-bidi: isolate; \}\n/);
  // The name of a link is free of them, and one of nothing else is no name.
  assert.deepEqual(said(cellNodes(`${rlo}Re${feff}port\u200b (${href})`)), [{ href, words: 'Report', host: bare }]);
  assert.deepEqual(said(cellNodes(`${rlo} (${href})`)).map(x => x.words ?? x), [`${rlo} (`, href, ')']);
});

test('a link whose address is not read a second time stays as it was', () => {
  for (const cell of ['[a](mailto://h//x)', '[a](mailto:x@y.example)']) assert.equal(cellNodes(cell)[0].type, 'link', cell);
  assert.equal(postParts('| a |\n|---|\n| [a](mailto://h//x) |')[0].type, 'table');
  assert.deepEqual(said(cellNodes('mail (mailto://h//x)')), ['mail (mailto://h//x)']);
});

test('a link in a cell always says its real host, and never a whole address', () => {
  const href = 'https://www.sports.example/a/very/long/path';
  assert.deepEqual(said(cellNodes(`Report (${href})`)), [{ href, words: 'Report', host: 'sports.example' }]);
  assert.deepEqual(said(cellNodes(`[Report](${href})`)), [{ href, words: 'Report', host: 'sports.example' }]);
  assert.deepEqual(said(cellNodes(href)), [{ href, words: 'sports.example', host: null }]);
  assert.deepEqual(said(cellNodes(`See ${href} now`)), ['See ', { href, words: 'sports.example', host: null }, ' now']);
  // A name that looks like another place has the host after it, as in any text.
  assert.deepEqual(said(cellNodes('bank.example (https://evil.example/x)')), [{ href: 'https://evil.example/x', words: 'bank.example', host: 'evil.example' }]);
  assert.deepEqual(said(cellNodes('https://bank.example/ (https://evil.example/x)')).filter(x => x.href).map(x => x.words), ['bank.example', 'https://evil.example/x']);
  assert.deepEqual(said(cellNodes('https://www.example/')), [{ href: 'https://www.example/', words: 'www.example', host: null }]);
  assert.deepEqual(said(cellNodes('14.2')), ['14.2']);
});

// A page: where the post is on it (`place`), how far it is scrolled, and the furthest it can be.
function page() {
  const on = new Map(), p = { lands: 0, place: 568, most: 5000, next: null };
  p.win = { scrollY: 0, requestAnimationFrame: f => { p.next = f; return 1; }, cancelAnimationFrame: () => { p.next = null; }, addEventListener: (t, f) => on.set(t, f), removeEventListener: t => on.delete(t) };
  p.top = () => p.place - p.win.scrollY;
  p.el = { isConnected: true, scrollIntoView: how => { assert.deepEqual(how, { block: 'start' }); p.lands++; p.win.scrollY = Math.min(p.most, p.place - 68); }, getBoundingClientRect: () => ({ top: p.top() }) };
  p.frame = at => { const f = p.next; p.next = null; f?.(at); };
  p.say = t => on.get(t)?.();
  p.on = on;
  return p;
}
const over = p => [p.next, p.on.size];

test('a post he was sent to stays at the top while the page above it loads', () => {
  const p = page();
  stayAt(p.el, { page: p.win });
  assert.equal(p.lands, 1);
  // The first frame can be long after: a page that opened out of view.
  p.frame(90_000); p.frame(90_100);
  assert.equal(p.lands, 1, 'nothing moved');
  p.place += 300; p.frame(91_000);
  assert.deepEqual([p.lands, p.top()], [2, 68]);
  // A little at a time, too.
  for (let i = 0; i < 10; i++) { p.place += 0.4; p.frame(91_100 + i); }
  assert.ok(p.lands > 2 && p.top() < 69.2);
  // Near the page's end it can't come all the way up, and that is where it rests.
  const lands = p.lands;
  p.most = p.win.scrollY; p.place += 200; p.frame(92_000); p.frame(92_100); p.frame(92_200);
  assert.equal(p.lands, lands + 1);
  p.place += 500; p.frame(90_000 + STAY_MS + 1);
  assert.deepEqual([p.lands, ...over(p)], [lands + 1, null, 0], 'and then no more');
});

test('a touch, a key or the wheel ends it at once, and so does its post going', () => {
  for (const t of ['pointerdown', 'touchstart', 'touchmove', 'wheel', 'keydown']) {
    const p = page(); stayAt(p.el, { page: p.win }); p.frame(0);
    p.say(t); p.place += 300; p.frame(100);
    assert.deepEqual([p.lands, ...over(p)], [1, null, 0], t);
  }
  const p = page(); stayAt(p.el, { page: p.win }); p.frame(0);
  p.el.isConnected = false; p.place = 0; p.frame(100);
  assert.deepEqual([p.lands, ...over(p)], [1, null, 0]);
  const q = page(), end = stayAt(q.el, { page: q.win });
  end(); assert.deepEqual(over(q), [null, 0]);
});

test('a scroll that no touch told of ends it: the status bar, or VoiceOver', () => {
  const p = page(); stayAt(p.el, { page: p.win }); p.frame(0);
  p.win.scrollY -= 30; p.frame(16);
  assert.deepEqual([p.lands, ...over(p)], [1, null, 0]);
  // A browser that holds the place by itself scrolled as the page grew, which is no scroll of his; the next is.
  const q = page(); stayAt(q.el, { page: q.win }); q.frame(0);
  q.place += 300; q.win.scrollY += 300; q.frame(16);
  assert.equal(q.lands, 1); assert.ok(q.next);
  q.win.scrollY -= 30; q.frame(32);
  assert.deepEqual([q.lands, ...over(q)], [1, null, 0]);
});
