// A video of Jarvis's in the thread (src/lib/orbit/video.js, VideoFile.jsx). Every file is invented, and the video
// element is a pretend one: no test here plays anything.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { DID_NOT_PLAY, isLoop, playOnScreen } from '../src/lib/orbit/video.js';
import { chipOf } from '../src/lib/orbit/sent-file.js';
import { fileKind, isPhotoType, isVideoType, quoteLine } from '../src/lib/orbit/chat.js';
import { blocksSwipe } from '../src/lib/orbit/nav.js';

const src = name => readFileSync(new URL(`../src/orbit/${name}`, import.meta.url), 'utf8');
const FILM = { id: 'b1', name: 'teapot.mp4', type: 'video/mp4', bytes: 2_411_725 };

test('which files are videos, and what they are called', () => {
  assert.deepEqual(['video/mp4', 'Video/MP4; codecs=x', 'video/quicktime', 'audio/mp4', 'image/png', undefined].map(isVideoType), [true, true, false, false, false, false]);
  assert.equal(isPhotoType('video/mp4'), false);
  assert.deepEqual(chipOf(FILM, 'share'), { does: 'share', hint: 'Tap to share', label: 'Share teapot.mp4, video, 2.3 MB' });
  assert.equal(chipOf(FILM, 'link').does, 'link');
  assert.equal(quoteLine({ text: '', attachments: [FILM] }), 'Video');
  assert.equal(quoteLine({ text: '', attachments: [FILM, FILM] }), 'Videos');
  assert.equal(quoteLine({ text: '', attachments: [FILM, { type: 'image/png' }] }), 'Photos');
  assert.equal(fileKind({ type: 'video/mp4', name: 'teapot.mp4' }), null, 'he still sends none');
});

test('a short one is a loop; a long one, or one whose length is not known, is not', () => {
  assert.deepEqual([0.5, 10, 10.04, 10.6, 60, 0, NaN, Infinity, undefined].map(isLoop), [true, true, true, false, false, false, false, false, false]);
});

test('it plays while half of it is on the screen and no longer, and never by itself with sound', () => {
  const did = [];
  let see, ended = 0;
  class Observer {
    constructor(f, o) { see = ratio => f([{ intersectionRatio: 1 }, { intersectionRatio: ratio }]); assert.equal(o.threshold, 0.5); }
    observe(v) { assert.equal(v, film); }
    disconnect() { ended += 1; }
  }
  const film = { muted: true, play: () => { did.push('play'); return Promise.reject(new Error('Low Power Mode')); }, pause: () => { did.push('pause'); } };
  const end = playOnScreen(film, Observer);
  assert.deepEqual(did, [], 'nothing before it is seen');
  for (const r of [0.2, 0.5, 0.49, 1]) see(r);
  assert.deepEqual(did, ['pause', 'play', 'pause', 'play']);
  film.muted = false;
  see(0); see(1);
  assert.deepEqual(did.slice(4), ['pause'], 'he turned the sound on: it waits for his tap');
  end();
  assert.deepEqual([ended, did.at(-1)], [1, 'pause']);
});

test('on the page: in its place, muted, with the system\'s controls, and no start but the one for a loop', () => {
  const jsx = src('VideoFile.jsx'), tag = /<video [^\n]*\/>/.exec(jsx)[0];
  for (const has of [' controls ', ' playsInline ', ' muted ', ' loop={loops} ', ' preload="metadata" ', ' onError={() => setBad(true)} ']) assert.ok(tag.includes(has), has);
  assert.doesNotMatch(jsx, /autoPlay|<a |href=|window\.open|requestFullscreen|createObjectURL/);
  assert.match(jsx, /const loops = !useReducedMotion\(\) && short && !bad;/);
  // One that failed tries again at a tap, and only then. Its width is asked once a picture is there, not before.
  assert.match(jsx, /<button type="button" className="o-video-box o-video-bad" onClick=\{again\}>\{DID_NOT_PLAY\}<\/button>/);
  assert.equal(jsx.match(/\bagain\b(?= = |\})/g).length, 2);
  assert.match(jsx, /const again = \(\) => \{ setShort\(false\); setBad\(false\); \};/);
  assert.match(tag, / onLoadedData=\{drawn\} /);
  assert.match(tag, / onLoadedMetadata=\{e => setShort\(isLoop\(e\.currentTarget\.duration\)\)\} /);
  assert.equal(jsx.match(/videoWidth/g).length, 1);
  assert.doesNotMatch(jsx, /setTimeout|setInterval|\.load\(/);
  // Share or Download stands under it whether it plays or not.
  assert.ok(jsx.indexOf('<FileChip a={a} mine={mine} />') > jsx.indexOf('/>}'));
  assert.match(DID_NOT_PLAY, /Tap to try again/);
  // Its box has its size before anything is loaded, and the same one when it fails.
  assert.match(src('video-file.css'), /\.o-video-box \{[^}]*width: 100%; aspect-ratio: 1;/);
  assert.equal(jsx.match(/o-video-box/g).length, 2);
  assert.match(src('Chat.jsx'), /: isVideoType\(a\.type\)[\s\S]{0,120}\? <VideoFile key=\{a\.id\} a=\{a\} mine=\{mine\} \/>/);
  // A finger on its time line changes no tab.
  assert.equal(blocksSwipe({ tagName: 'VIDEO', getAttribute: n => (tag.includes(`${n}=""`) ? '' : null), parentElement: null }, () => null), true);
});

test('the service worker lets a video go by: it answers no such request and keeps nothing of it', () => {
  const heard = {};
  const self = { addEventListener: (t, f) => { heard[t] = f; }, location: new URL('https://mini.example.ts.net/sw.js'), registration: {}, clients: {} };
  const no = () => assert.fail('asked');
  runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), { self, caches: { open: no, match: no, keys: no }, fetch: no, URL, AbortSignal, Response, Headers, setTimeout, clearTimeout, console });
  const request = { url: 'https://mini.example.ts.net/api/chat/attachments/0a1b', method: 'GET' };
  for (const mode of ['no-cors', 'same-origin', 'navigate']) heard.fetch({ request: { ...request, mode }, respondWith: no, waitUntil: no });
});
