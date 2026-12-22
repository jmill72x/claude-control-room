// A JPEG without what its camera wrote into it (NEXT §166). The page draws every photo it
// can read on a canvas, so none of those carries where or when it was taken. A HEIC the
// browser can't read is converted here instead (lib/heic-convert.mjs), and `sips` may carry
// the photo's metadata over: this takes it out, so both ways give the same.
//
// Kept: the picture, its JFIF and Adobe marks, and its colour profile. Gone: Exif (place,
// time, camera), XMP, IPTC, comments, the list of further pictures (MPF) and anything after
// the picture's end, where such pictures sit with metadata of their own. Which way up the
// photo goes is in its Exif too, so that one number is written back, alone.
const SOI = 0xd8, EOI = 0xd9, SOS = 0xda, APP0 = 0xe0, APP1 = 0xe1, APP2 = 0xe2, APP14 = 0xee, COM = 0xfe;
const isApp = m => m >= APP0 && m <= 0xef;
const begins = (part, text) => part.subarray(0, text.length).toString('latin1') === text;
const ICC = 'ICC_PROFILE\0', EXIF = 'Exif\0\0';

// The orientation (2 to 8) an Exif part names, or null for upright, none or unreadable.
export function orientationOf(exif) {
  if (!Buffer.isBuffer(exif) || !begins(exif, EXIF)) return null;
  const tiff = exif.subarray(EXIF.length);
  const order = tiff.subarray(0, 2).toString('latin1');
  if (tiff.length < 10 || (order !== 'II' && order !== 'MM')) return null;
  const u16 = at => (at + 2 > tiff.length ? 0 : order === 'II' ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  const first = order === 'II' ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
  const count = u16(first);
  for (let i = 0; i < count && first + 2 + i * 12 + 12 <= tiff.length; i++) {
    const at = first + 2 + i * 12;
    if (u16(at) !== 0x0112) continue;
    const v = u16(at + 8);
    return v >= 2 && v <= 8 ? v : null;
  }
  return null;
}

// An Exif part that holds the orientation and nothing else.
function orientationPart(v) {
  const body = Buffer.alloc(32);
  body.write(EXIF, 0, 'latin1');
  body.write('MM\0*', 6, 'latin1');
  body.writeUInt32BE(8, 10);      // where the list begins
  body.writeUInt16BE(1, 14);      // one entry:
  body.writeUInt16BE(0x0112, 16); // the orientation,
  body.writeUInt16BE(3, 18);      // a short,
  body.writeUInt32BE(1, 20);      // one of them
  body.writeUInt16BE(v, 24);
  return Buffer.concat([Buffer.from([0xff, APP1, 0, body.length + 2]), body]);
}

// The JPEG's bytes without its metadata, or null for one that can't be followed to its end:
// the caller then refuses the photo and never keeps it with what it may hold.
export function withoutMetadata(jpeg) {
  if (!Buffer.isBuffer(jpeg) || jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== SOI) return null;
  const kept = [];
  let turn = null;
  let at = 2;
  for (;;) {
    if (jpeg[at] !== 0xff) return null;
    while (jpeg[at + 1] === 0xff) at++; // a marker may be padded
    const marker = jpeg[at + 1];
    if (marker === EOI) { kept.push(Buffer.from([0xff, EOI])); break; }
    if (at + 4 > jpeg.length) return null;
    const end = at + 2 + jpeg.readUInt16BE(at + 2);
    if (end < at + 4 || end > jpeg.length) return null;
    const part = jpeg.subarray(at + 4, end);
    if (marker === APP1 && turn === null) turn = orientationOf(part);
    if (!isApp(marker) ? marker !== COM : marker === APP0 || marker === APP14 || (marker === APP2 && begins(part, ICC))) kept.push(jpeg.subarray(at, end));
    at = end;
    if (marker !== SOS) continue;
    // The picture's own data: up to the next marker that is not part of it (a stuffed 0xff00
    // or a restart).
    let next = at;
    for (;;) {
      next = jpeg.indexOf(0xff, next);
      if (next === -1 || next + 1 >= jpeg.length) return null;
      const m = jpeg[next + 1];
      if (m !== 0 && !(m >= 0xd0 && m <= 0xd7)) break;
      next += 2;
    }
    kept.push(jpeg.subarray(at, next));
    at = next;
  }
  // JFIF, when there, comes first; the orientation goes right after it.
  const lead = kept[0]?.[1] === APP0 ? 1 : 0;
  return Buffer.concat([Buffer.from([0xff, SOI]), ...kept.slice(0, lead), ...(turn === null ? [] : [orientationPart(turn)]), ...kept.slice(lead)]);
}
