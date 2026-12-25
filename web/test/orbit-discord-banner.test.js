// "Discord is off for the feeds since …; they go to the Feed tab" (board bd50bcd2, Retire Discord
// Phase 1): src/lib/orbit/feed.js's discordBanner over /api/dashboard's `discordSwitch`,
// where the band shows (OrbitApp.jsx), and its colours (orbit.css: tokens only, and the
// paper tokens' dark values, as .o-recover has). Every time here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { discordBanner, discordOffSince } from '../src/lib/orbit/feed.js';

const NOW = new Date(2026, 11, 18, 16, 30).getTime(); // Fri 18 Dec 2026, 4:30 PM local
const at = (d, h, min = 0) => new Date(2026, 11, d, h, min).getTime();

test('the banner: only while the switch reads plainly on, with the time the server first saw it', () => {
  assert.deepEqual(discordBanner({ on: true, since: at(18, 14, 5) }, NOW), { lead: 'Discord is off for the feeds since 2:05 PM', rest: 'they go to the Feed tab' });
  assert.equal(discordBanner({ on: true, since: at(17, 9, 0) }, NOW).lead, 'Discord is off for the feeds since yesterday 9:00 AM');
  assert.equal(discordBanner({ on: true, since: at(15, 21, 40) }, NOW).lead, 'Discord is off for the feeds since Tue 12-15, 9:40 PM');
  // Off, an older server (no key), or anything odd: no banner, never a wrong one.
  for (const sw of [{ on: false, since: at(18, 14) }, null, undefined, 'on', [], {}, { on: 'true', since: at(18, 14) }, { on: 1, since: at(18, 14) },
    { on: true }, { on: true, since: '2026-12-18' }, { on: true, since: NaN }, { on: true, since: Infinity }]) {
    assert.equal(discordBanner(sw, NOW), null, JSON.stringify(sw));
  }
  // A time the page can't read as a date: no banner.
  assert.equal(discordOffSince(8.64e15 + 1, NOW), null);
  assert.equal(discordBanner({ on: true, since: 8.64e15 + 1 }, NOW), null);
});

test('the band shows on the Overview and the Feed tab, from the dashboard\'s discordSwitch, with the link off the Feed tab', () => {
  const app = readFileSync(new URL('../src/orbit/OrbitApp.jsx', import.meta.url), 'utf8');
  assert.match(app, /\{\(isOverview \|\| isFeed\) && <DiscordBanner sw=\{payload\?\.discordSwitch \?\? null\} now=\{now\} onFeed=\{isFeed\} \/>\}/);
  assert.ok(app.indexOf('<RecoverCard now={now} />') < app.indexOf('<DiscordBanner'), 'under the strip and Restart Jarvis');
  const band = readFileSync(new URL('../src/orbit/DiscordBanner.jsx', import.meta.url), 'utf8');
  assert.match(band, /onFeed \? `\$\{b\.rest\}\.` : <>they go to <a href="#feed">the Feed tab<\/a>\.<\/>/);
  assert.match(band, /<strong>\{b\.lead\}<\/strong>; /);
  assert.equal(/dangerouslySetInnerHTML/.test(band), false);
});

test('its colours are tokens only, and dark mode gives it the paper tokens\' dark values', () => {
  const css = readFileSync(new URL('../src/orbit/orbit.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...css.matchAll(/(^|\n)\s*(\.o-discord-off[^{]*)\{([^}]*)\}/g)];
  assert.ok(rules.length >= 4);
  for (const [, , , body] of rules) {
    for (const m of body.matchAll(/(color|background|border[a-z-]*)\s*:\s*([^;]+)/g)) {
      assert.doesNotMatch(m[2], /#|rgb/, `${m[1]}: ${m[2]} is written out`);
    }
  }
  const dark = css.slice(css.indexOf('@media (prefers-color-scheme: dark)', css.indexOf('.o-duo {')));
  assert.match(dark, /\.o-main, \.o-recover, \.o-discord-off \{\s*color-scheme: dark;/);
});
