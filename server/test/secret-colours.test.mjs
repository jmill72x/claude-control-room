// A token copied from a coloured terminal, and one longer than a limit, in both lists of
// lib/secret-shape.mjs. Every value is made up, and put together as the test runs, so that no
// line of this file is one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { secretShapes, fileSecretShapes } from '../lib/secret-shape.mjs';

const run = (n, of = 'aB3dE5gH') => of.repeat(Math.ceil(n / of.length)).slice(0, n);
const hex = n => run(n, '0a1b2c3d4e5f6789');
const EYJ = ['ey', 'J'].join('');
// ls and git, two numbers, 256 colours, true colour, with colons, reset, grep's own pair, and written out.
const COLOURS = ['\x1b[32m', '\x1b[1;31m', '\x1b[38;5;208m', '\x1b[38;2;10;20;255m', '\x1b[38:5:208m', '\x1b[m', '\x1b[0m', '\x1b[01;31m\x1b[K', '\\x1b[32m', '\\u001b[0;32m', '[32m'];
// name, its fixed start, the shortest rest that counts.
const CHAT = [
  ['an Anthropic key', 'sk-' + 'ant-', run(20)],
  ['an OpenAI-style key', 'sk' + '-', run(32)],
  ...['ghp', 'gho', 'ghu', 'ghs', 'ghr', 'github_pat'].map(k => ['a GitHub token', `${k}_`, run(20)]),
  ['a Slack token', 'xox' + 'b-', run(10)],
  ['an AWS access key', 'AK' + 'IA', run(16, 'A2B3')],
  ['an AWS access key', 'AS' + 'IA', run(16, 'A2B3')],
  ['a Tailscale key', 'tskey' + '-auth-', run(10)],
  ...['cfut', 'cfat', 'cfk', 'cfoat', 'cfast'].map(k => ['a Cloudflare token', `${k}_`, run(40)])
];
const FILES = [
  ['an OpenAI-style key', 'sk' + '-proj-', run(15)],
  ['a Discord bot token', 'M', `${run(23)}.${run(6)}.${run(27)}`],
  ['an ntfy topic address', 'ntfy' + '.sh/', run(8)],
  ['an old Cloudflare key', 'v1' + '.0-', `${hex(24)}-${hex(100)}`],
  ['a Tailscale key', 'tskey' + '-auth-', `${run(6)}-${run(10)}`],
  ['an npm token', 'npm' + '_', run(36)],
  ['a Google key', 'AI' + 'za', run(35)],
  ['a Google key', 'ya' + '29.', run(20)],
  ['a signed web token', EYJ, `${run(10)}.${EYJ}${run(10)}.${run(10)}`],
  ['a Stripe key', 'sk' + '_live_', run(16)],
  ['a Stripe key', 'rk' + '_live_', run(16)],
  ['a GitLab token', 'gl' + 'pat-', run(20)]
];
const LISTS = [['chat', secretShapes, CHAT], ['files', fileSecretShapes, [...CHAT, ...FILES]]];

test('each token counts right after a colour code, in the list that knows it', () => {
  for (const [list, check, tokens] of LISTS) for (const [name, start, rest] of tokens) for (const colour of COLOURS) {
    assert.ok(check(`key ${colour}${start}${rest}\x1b[0m end`).includes(name), `${list}: ${name} after ${JSON.stringify(colour)}`);
  }
});

test('a letter that ends no colour code is still inside a word', () => {
  // The files' GitHub, AWS and connector shapes never asked what stands in front.
  const anywhere = new Set(['a GitHub token', 'an AWS access key']);
  for (const [list, check, tokens] of LISTS) for (const [name, start, rest] of tokens) {
    if (list === 'files' && anywhere.has(name)) continue;
    for (const before of ['m', '32m', 'x5m', '[x32m', 'K', '[1234m', '9', ';m', ':m', '(32m', 'item', 'them']) {
      assert.deepEqual(check(`the ${before}${start}${rest}`), [], `${list}: ${name} after ${before}`);
    }
  }
});

test('ordinary words and code beside a colour code are none', () => {
  for (const text of [
    '\x1b[32mtask-force-for-the-garden-and-its-beds\x1b[0m', '\x1b[33mcommit ' + hex(40), `\x1b[33m${hex(40)}\x1b[m`, '\x1b[32mrisk-based-review-of-the-garden', 'a[k]', 'row[m]', 'at 10:30m sharp',
    '\x1b[1mnpm_config_cache', '\x1b[31msk-short', '\x1b[36mcfut_ is a prefix', '\x1b[32mdocs.ntfy.sh/subscribe/phone', '\x1b[0mntfy.sh/docs/'
  ]) assert.deepEqual([secretShapes(text), fileSecretShapes(text)], [[], []], text);
});

test('a token longer than any limit still counts, plain and coloured', () => {
  for (const [list, check, tokens] of LISTS) for (const [name, start, rest] of tokens) {
    if (name === 'an AWS access key') continue; // one length only
    for (const more of [1, 1024, 70_000]) for (const colour of ['', '\x1b[32m']) {
      // An Origin CA key goes on in hex.
      const long = `${start}${rest}${name === 'an old Cloudflare key' ? hex(more) : run(more)}`;
      assert.ok(check(`a ${colour}${long} z`).includes(name), `${list}: ${name}, ${more} more`);
    }
  }
});

test('the inner parts of a signed web token and of a Tailscale key, at and past their limits', () => {
  const sig = `.${run(43)}`;
  const jwt = (head, body, end = sig) => `${EYJ}${run(head)}.${EYJ}${run(body)}${end}`;
  for (const before of ['', '\x1b[32m']) {
    for (const [head, body] of [[257, 20], [6000, 20], [16384, 20], [20, 65535], [20, 65536], [20, 65537], [20, 200_000]]) {
      assert.deepEqual(fileSecretShapes(`a ${before}${jwt(head, body)}`), ['a signed web token'], `${head}, ${body}`);
    }
    for (const n of [64, 65, 1024, 1025]) assert.deepEqual(fileSecretShapes(`a ${before}${'tskey' + '-auth-'}${run(n)}-${run(20)}`), ['a Tailscale key'], `${n}`);
  }
  assert.deepEqual(fileSecretShapes(`a-${jwt(256, 20)}`), ['a signed web token']);
  // Glued on with a _, where only the files' own shape sees it.
  assert.deepEqual(fileSecretShapes(`x_${'tskey' + '-auth-'}${run(1024)}-${run(20)}`), ['a Tailscale key']);
  // A long piece of base64, such as a page's source map, is none.
  assert.deepEqual(fileSecretShapes(jwt(16385, 20)), []);
  assert.deepEqual(fileSecretShapes(`base64,${EYJ}${run(100_000)}`), []);
});

test('no line of 1 MB of colour codes and token starts is slow to check', () => {
  const fill = s => s.repeat(Math.ceil(2 ** 20 / s.length)).slice(0, 2 ** 20);
  const pieces = ['\x1b[32m', '[', '[1', ';255', '[255;', '[mK', ` ${EYJ}${run(16384)}`, ` ${EYJ}${run(16384)}.${EYJ}${run(65530)} `, `${`-${EYJ}`.repeat(64)}.${EYJ}${run(65530)} `];
  for (const [, start, rest] of [...CHAT, ...FILES]) pieces.push(start, `\x1b[32m${start}`, `\x1b[32m${start}${rest.slice(0, -1)} `);
  for (const s of pieces) {
    const text = fill(s);
    for (const [list, check] of LISTS) {
      let best = Infinity;
      for (let i = 0; i < 5 && best >= 1000; i++) {
        const t = performance.now();
        check(text);
        best = Math.min(best, performance.now() - t);
      }
      assert.ok(best < 1000, `${list}: ${JSON.stringify(s.slice(0, 20))} took ${Math.round(best)} ms`);
    }
  }
});
