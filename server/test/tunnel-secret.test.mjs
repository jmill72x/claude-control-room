// Cloudflare's tokens and what opens a tunnel, in the chat's check and the files'
// (lib/secret-shape.mjs). Every value is made up, and put together as the test runs, so that
// no line of this file is one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { secretShapes, fileSecretShapes } from '../lib/secret-shape.mjs';

const run = (n, of = 'aB3dE5gH') => of.repeat(Math.ceil(n / of.length)).slice(0, n);
const b64 = o => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64');
const TOKEN = 'a Cloudflare token';
const TUNNEL = 'a Cloudflare tunnel secret';
const OLD = 'an old Cloudflare key';
const NAME = ['Tunnel', 'Secret'].join('');
const SNAKE = ['tunnel', 'secret'].join('_');
const HEX = n => run(n, '0a1b2c3d4e5f6789');
const SECRET = `${run(20, 'aB3/dE+gH')}${run(23, 'kL9mN')}=`; // 32 bytes in base64: 43 characters and a =
const CONNECTOR = b64({ a: HEX(32), t: '123e4567-e89b-42d3-a456-426614174000', s: SECRET });
const FILE = { AccountTag: HEX(32), [NAME]: SECRET, TunnelID: '123e4567-e89b-42d3-a456-426614174000' };
const HEAD = `-----BEGIN ARGO TUNNEL ${'TOKEN'}-----`;
const CERT = b64({ zoneID: HEX(32), accountID: HEX(32), apiToken: run(40) });

const both = (text, name) => {
  assert.deepEqual(secretShapes(text), [name], 'the chat\'s check');
  assert.deepEqual(fileSecretShapes(text), [name], 'the files\' check');
};

test('a Cloudflare token of each kind, alone, in a sentence and in a card\'s preview', () => {
  for (const kind of ['cfut', 'cfat', 'cfk', 'cfoat', 'cfast']) {
    const key = `${kind}_${run(45, 'aB3-d_5')}`;
    for (const text of [key, `The key is ${key}, off since.`, `KEY=${key}`, `"${key}"`, JSON.stringify({ command: `one\n${key}` })]) both(text, TOKEN);
  }
});

test('a tunnel\'s connector token, wherever it stands', () => {
  assert.ok(CONNECTOR.startsWith('eyJhIjoi'));
  for (const text of [CONNECTOR, `cloudflared service install ${CONNECTOR}`, `run --token ${CONNECTOR}`, `| a | ${CONNECTOR} |`, `\u001b[32m${CONNECTOR}`, `t%3D${CONNECTOR}`, `\\u0022${CONNECTOR}`, `\\n${CONNECTOR}`]) both(text, TUNNEL);
});

test('a tunnel\'s secret after its name, as cloudflared, JSON in JSON and Terraform write it', () => {
  const slashed = JSON.stringify(FILE).replaceAll('/', '\\/');
  for (const text of [
    JSON.stringify(FILE), JSON.stringify(FILE, null, 2), slashed, JSON.stringify({ text: slashed }), JSON.stringify(FILE).replaceAll('+', '\\u002b'),
    `${SNAKE}   = "${SECRET}"`, `${SNAKE.toUpperCase()}=${SECRET}`, `tunnelSecret: ${SECRET}`, `--${SNAKE.replace('_', '-')} ${SECRET}`, `| ${NAME} | ${SECRET} |`, `<${NAME}>${SECRET}`, `the tunnel secret is: ${SECRET}`.replace(' is', '')
  ]) both(text, TUNNEL);
});

test('the credentials file and cert.pem, each whole in base64 too', () => {
  for (const text of [b64(FILE), `credentials.json: ${b64(FILE)}`, CERT, `${HEAD}\n${CERT}\n`, `${HEAD}\r\n${run(64)}`, JSON.stringify(`${HEAD}\n${run(64)}`)]) both(text, TUNNEL);
});

test('the older keys, which look like much else, count in a file only, and after their name', () => {
  for (const text of [
    `CF_API_TOKEN=${run(40, 'aX3-z_5')}`, `CLOUDFLARE_ACCOUNT_API_TOKEN: "${run(40)}"`, `CF_ANALYTICS_TOKEN=${run(40)}`, `X-Auth-Key: ${HEX(37)}`, `Cloudflare global API key: ${HEX(37)}`,
    `CF-Access-Client-Secret: ${HEX(64)}`, `CLOUDFLARE_ACCESS_CLIENT_SECRET=${HEX(64)}`, `v1.0-${HEX(24)}-${HEX(146)}`
  ]) {
    assert.deepEqual(fileSecretShapes(text), [OLD], text.slice(0, 30));
    assert.deepEqual(secretShapes(text), [], text.slice(0, 30));
  }
  const other = `TUNNEL_TOKEN=eyJ${run(60)}`;
  assert.deepEqual([fileSecretShapes(other), secretShapes(other)], [[TUNNEL], []]);
});

test('talk of them is none: the names, a path, a git id, a long name in code, cert.pem\'s first line', () => {
  for (const text of [
    `The ${NAME} is in the credentials file.`, `${SNAKE} = var.${SNAKE}`, `"${NAME}": "<the secret>"`, `${NAME}: ${HEX(40)}`, `${NAME}: /Users/someone/Library/Application/Support/cloudflared/credentials`,
    `tunnelSecret = ${run(44, 'readTheSecretOfTheTunnelFromItsFile')}`, 'eyJhIjoi is how it starts', 'eyJhIjoi…', 'cfoat_ and cfast_', 'run --token eyJhIjoiEXAMPLE',
    HEAD, `It opens with "${HEAD}" and then the key.`, `Cloudflare token: ${HEX(40)}`, `cf-key: ${HEX(40)}`, `CF_API_TOKEN=${'x'.repeat(40)}`, `CF_API_TOKEN=$(${run(44)})`, 'CF_API_TOKEN=your-token-goes-here-and-is-forty-long-ok',
    `v1.0-${HEX(24)}`, `tree ${HEX(40)}`, 'cloudflared tunnel run garden'
  ]) assert.deepEqual([secretShapes(text), fileSecretShapes(text)], [[], []], text.slice(0, 60));
});

test('no line of 1 MB is slow to check', () => {
  const fill = s => s.repeat(Math.ceil(2 ** 20 / s.length)).slice(0, 2 ** 20);
  for (const s of [NAME, `${NAME}=`, `${NAME}${'/'.repeat(69)}`, `${NAME}${'\\'.repeat(70)}`, `${NAME}="${run(39)}"`, `${NAME}${'\\\\\\\\/'.repeat(39)}`, 'eyJhIjoi', `eyJhIjoi${run(39)}-`, 'eyJ', `cfut_${run(39)} `, 'cfut_', '\\ncfk_', HEAD, `${HEAD}\n\n\n\n`, 'cf_api_', 'cf_account_account_', 'cloudflare', `cf_key${'-'.repeat(20)}=${'-'.repeat(20)}`, `cf_key=${'-'.repeat(60)}`, `cf_key=${run(39)} `, 'x-auth-key:', `cf-access-client-secret=${HEX(63)} `, 'v1.0-', `v1.0-${HEX(24)}-${HEX(99)} `, 'service install ', `tunnel_token=eyJ${run(39)} `]) {
    const text = fill(s);
    let best = Infinity;
    for (let i = 0; i < 5 && best >= 1000; i++) {
      const t = performance.now();
      fileSecretShapes(text);
      best = Math.min(best, performance.now() - t);
    }
    assert.ok(best < 1000, `${s.slice(0, 20)} took ${Math.round(best)} ms`);
  }
});
