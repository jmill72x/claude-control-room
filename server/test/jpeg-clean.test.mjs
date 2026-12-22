// A JPEG without its metadata (lib/jpeg-clean.mjs; NEXT §166). The photos are made here, part by
// part: an invented place and time, and no real picture.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withoutMetadata, orientationOf } from '../lib/jpeg-clean.mjs';

const PLACE = 'INVENTED-PLACE', WHEN = '2026:12:22 09:41:00';
const part = (marker, body) => { const b = Buffer.isBuffer(body) ? body : Buffer.from(body, 'latin1'); const head = Buffer.from([0xff, marker, 0, 0]); head.writeUInt16BE(b.length + 2, 2); return Buffer.concat([head, b]); };
const SOI = Buffer.from([0xff, 0xd8]), EOI = Buffer.from([0xff, 0xd9]);
const JFIF = part(0xe0, 'JFIF\0\x01\x01\0\0\x01\0\x01\0\0'), ICC = part(0xe2, 'ICC_PROFILE\0\x01\x01profile'), ADOBE = part(0xee, 'Adobe\0d\0\0\0\0\0');
const TABLES = part(0xdb, Buffer.alloc(65, 3)), FRAME = part(0xc0, Buffer.alloc(15, 1)), CODES = part(0xc4, Buffer.alloc(20, 2));
// The picture's data, with a stuffed 0xff and two restarts.
const SCAN = Buffer.concat([part(0xda, Buffer.alloc(10, 1)), Buffer.from([1, 2, 0xff, 0, 3, 0xff, 0xd0, 4, 0xff, 0xd7, 5])]);

function exif(orientation, order = 'MM', rest = `${PLACE}${WHEN}`) {
  const n = 2, b = Buffer.alloc(8 + 2 + n * 12 + 4);
  const u16 = (v, at) => (order === 'MM' ? b.writeUInt16BE(v, at) : b.writeUInt16LE(v, at));
  const u32 = (v, at) => (order === 'MM' ? b.writeUInt32BE(v, at) : b.writeUInt32LE(v, at));
  b.write(order, 0, 'latin1'); u16(42, 2); u32(8, 4); u16(n, 8);
  u16(0x010f, 10); u16(2, 12); u32(4, 14);
  u16(0x0112, 22); u16(3, 24); u32(1, 26); u16(orientation, 30);
  return part(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), b, Buffer.from(rest)]));
}
const XMP = part(0xe1, `http://ns.adobe.com/xap/1.0/\0<x>${PLACE}</x>`), IPTC = part(0xed, `Photoshop 3.0\0${PLACE}`), MPF = part(0xe2, `MPF\0${PLACE}`), NOTE = part(0xfe, PLACE);
const photo = (...meta) => Buffer.concat([SOI, JFIF, ...meta, ICC, ADOBE, TABLES, FRAME, CODES, SCAN, EOI]);
const bare = photo();
const turnOf = jpeg => { const at = jpeg.indexOf('Exif'); return at === -1 ? null : orientationOf(jpeg.subarray(at, at + 32)); };

test('place, time, comments and further pictures go; the picture, its colours and its marks stay to the byte', () => {
  assert.ok(withoutMetadata(bare).equals(bare), 'nothing to take out: the same bytes');
  const all = Buffer.concat([photo(exif(1), XMP, IPTC, MPF, NOTE), SOI, exif(1), Buffer.from(PLACE)]);
  assert.ok(all.includes(PLACE) && all.includes(WHEN));
  assert.ok(withoutMetadata(all).equals(bare));
});

test('which way up it goes is kept, alone', () => {
  for (const order of ['MM', 'II']) for (let o = 1; o <= 8; o++) {
    const out = withoutMetadata(photo(exif(o, order), XMP));
    assert.equal(turnOf(out), o === 1 ? null : o, `${order} ${o}`);
    assert.equal(out.length, bare.length + (o === 1 ? 0 : 36));
    assert.ok(!out.includes(PLACE) && !out.includes(WHEN));
    if (o > 1) assert.ok(out.indexOf('JFIF') < out.indexOf('Exif') && out.indexOf('Exif') < out.indexOf('ICC_PROFILE'));
  }
  for (const odd of [0, 9, 4242]) assert.ok(withoutMetadata(photo(exif(odd))).equals(bare), String(odd));
  // With no JFIF the photo starts with it.
  const raw = withoutMetadata(Buffer.concat([SOI, exif(6), TABLES, SCAN, EOI]));
  assert.equal(raw.indexOf('Exif'), 6);
  assert.equal(turnOf(raw), 6);
});

test('an Exif part that is cut or says odd things names no way up', () => {
  const body = exif(6).subarray(4);
  assert.equal(orientationOf(body), 6);
  for (let n = 0; n < 6 + 8 + 2 + 24; n++) assert.equal(orientationOf(body.subarray(0, n)), null, `cut at ${n}`);
  const far = Buffer.from(body); far.writeUInt32BE(0xfffffff0, 10);
  assert.equal(orientationOf(far), null);
  assert.equal(orientationOf(XMP.subarray(4)), null);
  assert.equal(orientationOf('Exif'), null);
});

test('several scans (a progressive photo) and padded markers are followed to the end', () => {
  const two = Buffer.concat([SOI, JFIF, exif(1), Buffer.from([0xff, 0xff]), TABLES, FRAME, CODES, SCAN, CODES, SCAN, Buffer.from([0xff]), EOI]);
  assert.ok(withoutMetadata(two).equals(Buffer.concat([SOI, JFIF, TABLES, FRAME, CODES, SCAN, CODES, SCAN, EOI])));
});

test('one that can\'t be followed to its end is null, never bytes that may hold a place', () => {
  const whole = photo(exif(6));
  for (let n = 0; n < whole.length; n++) assert.equal(withoutMetadata(whole.subarray(0, n)), null, `cut at ${n}`);
  for (const bad of [null, 'JPEG', Buffer.alloc(0), Buffer.from('not a jpeg at all'), Buffer.concat([SOI, Buffer.from([0xff, 0xe1, 0, 1]), EOI]), Buffer.concat([SOI, Buffer.from(PLACE)])]) assert.equal(withoutMetadata(bad), null);
});
