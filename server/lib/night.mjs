// The night, 23:00 to 07:00 by this server's local time: the silent hours of everything here. The
// events' quiet hours (lib/events.mjs, isQuiet, which the pushes and the wake-ups ask), the heal
// cards' (lib/heal-missed.mjs) and the approval card's and the soundless alert's (lib/night-card.mjs)
// all take it from here. Until 2026-12-31 the first two began at 22:00. The page has the same two
// hours, by the device's clock (web/src/lib/orbit/reminders.js); web/test/orbit-reminders.test.js
// holds them equal. The question of the day has an evening of its own (lib/story-question.mjs).
export const NIGHT_FROM_HOUR = 23;
export const NIGHT_UNTIL_HOUR = 7;
// (A time that can't be read is no night.)
export const isNight = at => {
  const h = new Date(at).getHours();
  return h >= NIGHT_FROM_HOUR || h < NIGHT_UNTIL_HOUR;
};
