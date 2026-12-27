// The web links in a question's words (src/lib/orbit/links.js; board f4d73848). Board text can be
// written by agents, so each case here is what a careless or a sly one could put in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { linked, linksFit } from '../src/lib/orbit/links.js';
import { waitingCards } from '../src/lib/orbit/waiting.js';

const links = t => linked(t).filter(p => p.href).map(p => [p.text, p.href, p.site]);
const whole = t => linked(t).map(p => p.text).join('');
const none = t => { assert.deepEqual(links(t), [], t); assert.equal(whole(t), t); };

test('an http or https address is a link whose text is the address and whose site is the one it opens', () => {
  assert.deepEqual(linked('Open https://plants.example.test/beds?id=4#north and pick one.'), [
    { text: 'Open ' }, { text: 'https://plants.example.test/beds?id=4#north', href: 'https://plants.example.test/beds?id=4#north', site: 'plants.example.test' }, { text: ' and pick one.' }]);
  assert.deepEqual(links('http://plants.example.test:9000/x'), [['http://plants.example.test:9000/x', 'http://plants.example.test:9000/x', 'plants.example.test:9000']]);
  assert.deepEqual(links('HTTPS://Plants.Example.Test'), [['HTTPS://Plants.Example.Test', 'https://plants.example.test/', 'plants.example.test']]);
  assert.deepEqual(links('https://plants.example.test:443/a').map(l => l[2]), ['plants.example.test']);
  assert.deepEqual(links('one https://a.example.test two https://b.example.test/').map(l => l[2]), ['a.example.test', 'b.example.test']);
});

test('what the sentence puts after an address is not part of it', () => {
  const at = t => links(t).map(l => l[0]);
  for (const end of ['.', ',', ';', ':', '!', '?', '...', '"', "'", '>', '”']) assert.deepEqual(at(`See https://a.example.test/x${end}`), ['https://a.example.test/x'], end);
  assert.deepEqual(at('(see https://a.example.test/x)'), ['https://a.example.test/x']);
  assert.deepEqual(at('https://a.example.test/x_(y)'), ['https://a.example.test/x_(y)']);
  assert.deepEqual(at('[here](https://a.example.test/x), then'), ['https://a.example.test/x'], 'no Markdown: its label is only text');
  for (const t of ['See https://a.example.test/x). Then https://b.example.test!', '(a) https://a.example.test (b) no']) assert.equal(whole(t), t);
});

test('no other scheme, and no address without one', () => {
  for (const t of ['javascript:alert(1)', 'JavaScript://a.example.test/%0aalert(1)', 'data:text/html,x', 'file:///etc/x', 'ftp://a.example.test', 'mailto:a@example.test', 'tel:5550100', 'shortcuts://run?name=x', 'sms:5550100',
    'www.example.test', 'a.example.test/x', 'xhttps://a.example.test', 'https:/a.example.test', 'https:a.example.test', 'https://', 'http://?x', '//a.example.test']) none(t);
  assert.deepEqual(links('javascript:https://a.example.test').map(l => l[1]), ['https://a.example.test/'], 'the address in it is only that address');
});

test('text that reads as one site and opens another is no link', () => {
  for (const t of [
    'https://bank.example.test@evil.example.test/', 'https://bank.example.test:pw@evil.example.test', 'https://bank.example.test\\@evil.example.test', 'https://bank.example.test\\.evil.example.test',
    `https://b${String.fromCodePoint(0x0430)}nk.example.test/`, `https://bank.example.test/${String.fromCodePoint(0x0430)}`, 'https://xn--bnk-7cd.example.test/', 'https://a.xn--p1ai',
    `https://bank${String.fromCodePoint(0x200b)}.example.test`, `https://bank.example.test${String.fromCodePoint(0x202e)}/x`, `https://bank.example.test${String.fromCodePoint(0x2044)}x.evil.test`, `https://bank${String.fromCodePoint(0xff0e)}example.test`,
    'http://0x7f.1/', 'http://2130706433/', 'http://127.1/', 'https://bank%2eexample.test/'
  ]) none(t);
});

test('nothing on this Mac, JarvisOS itself, the home network or a tailnet is a link', () => {
  const sites = [
    'localhost', 'localhost.', 'app.localhost', 'mini', 'router.', '127.0.0.1', '127.8.9.1', '0.0.0.0', '10.0.0.7', '172.16.0.1', '172.31.255.1', '192.168.1.1', '169.254.1.1', '100.64.0.1', '100.127.255.1', '203.0.113.9', '10.0.0.7.',
    '[::1]', '[::]', '[fe80::1]', '[fc00::1]', '[fd7a:115c:a1e0::1]', '[::ffff:10.0.0.1]', '[::ffff:a00:1]', '[64:ff9b::a00:1]', '[2001:db8::1]',
    'mini.local', 'MINI.LOCAL', 'mini.local.', 'nas.lan', 'nas.home', 'nas.home.arpa', 'nas.internal', 'nas.intranet', 'nas.private', 'nas.corp', 'nas.localdomain',
    'mini.garden-shed.ts.net', 'garden-shed.ts.net.', 'mini.garden.beta.tailscale.net'
  ];
  for (const site of sites) for (const t of [`http://${site}/`, `https://${site}`, `http://${site}:8080/api/x?y=1`]) none(`Open ${t} now`);
  // Names that only hold such a word are the open web.
  for (const site of ['local.example.test', 'ts.net.example.test', 'xts.net', 'mylocal.example', 'homelan.example', '10.example.test', '127.0.0.1.example.test']) assert.equal(links(`https://${site}/`).length, 1, site);
});

test('a question that holds a hidden or direction-changing character anywhere has no link at all', () => {
  const cp = String.fromCodePoint;
  const t = (over = {}, ask = {}) => ({ id: '0a1b2c3d-1111-4222-8333-444455556666', lane: 'idea', tag: 'Home', priority: 'P2', title: 'Renew the page', text: 'x', ask: { kind: 'do', what: 'Open https://a.example.test/x', why: 'It lapses.', ...ask }, ...over });
  const card = item => { const c = waitingCards({ items: [item], today: '2026-05-06', roster: { agents: [], tagOwners: {} }, toPushEnv: null, now: 0 }); return c.decide[0]; };
  assert.deepEqual([linksFit(t()), card(t()).links], [true, true]);
  for (const c of [0x202e, 0x202d, 0x202a, 0x202b, 0x2066, 0x2067, 0x2068, 0x200e, 0x200f, 0x061c, 0x200b, 0xfeff, 0x00ad, 0x2028, 0x1b]) {
    for (const item of [t({ title: `Renew${cp(c)} it` }), t({ title: '', text: `x${cp(c)}` }), t({ title: ' ', text: `x${cp(c)}` }), t({}, { what: `${cp(c)}Open https://a.example.test/x` }), t({}, { why: `Late${cp(c)}` })]) {
      assert.deepEqual([linksFit(item), card(item).links], [false, false], c.toString(16));
    }
  }
  // Line ends, an emoji's own joiners and letters of another script are not hidden, nor is text the card doesn't show.
  for (const item of [t({}, { why: `a\n\tb ${cp(0x26a0, 0xfe0f)} ${cp(0x05d0, 0x05d1)}` }), t({ text: `x${cp(0x202e)}` }), t({}, { why: undefined })]) assert.equal(linksFit(item), true);
});

test('a long text costs one pass, and odd input is nothing', () => {
  for (const t of [null, undefined, 7, {}, '']) assert.deepEqual(linked(t), []);
  const t0 = performance.now();
  linked(`${'https://a.example.test/ '.repeat(4000)}${'http'.repeat(50000)}`);
  linked(`https://a.example.test/${')'.repeat(500)}`);
  assert.ok(performance.now() - t0 < 1000);
});

test('the page draws it as text, opens it outside the app and sends no referrer; only a board item\'s words get links', () => {
  const read = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');
  const jsx = read('Linked.jsx');
  assert.match(jsx, /<Named text=\{text\} flat=\{flat\} files=\{false\} draw=\{links === true \? withLinks : null\} \/>/, 'no links without the card\'s own word; no file\'s name where he decides');
  assert.match(read('put-off.css'), /\n\.o-link, \.o-link-site \{ unicode-bidi: isolate; \}/);
  assert.match(jsx, /<a key=\{i\} dir="ltr" className="o-link" href=\{p\.href\} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">\{p\.text\}\{' '\}<span dir="ltr" className="o-link-site">\(opens \{p\.site\}\)<\/span><\/a>/);
  assert.equal(/dangerouslySetInnerHTML|innerHTML/.test(jsx), false);
  const panel = read('Waiting.jsx');
  assert.match(panel, /\{card\.itemId !== null \? <Linked text=\{card\.what\} links=\{card\.links\} \/> : card\.what\}/);
  assert.match(panel, /\{card\.itemId !== null \? <Linked text=\{card\.why\} links=\{card\.links\} \/> : card\.why\}/);
  assert.equal((panel.match(/<Linked /g) ?? []).length, 2);
  const run = read('QuestionRun.jsx');
  assert.equal((run.match(/<Linked text=\{(?:pick \? pick\.lead : card\.what|card\.why|c\.text)\} links=\{card\.links\} flat \/>/g) ?? []).length, 3);
  assert.match(run, /<Linked text=\{pick\.text\} links=\{links\} flat \/>/);
  assert.match(run, /<First [^\n]* links=\{card\.links\} /);
  assert.equal((run.match(/<Linked /g) ?? []).length, 4);
});
