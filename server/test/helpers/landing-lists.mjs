// Lists of builds that are ready to land, to the letter as `cp-sheet --issue` in the jarvis repo prints them
// (jarvis/cp_sheet.py, message; compared with that program's own output on 2026-12-30). Every build in them is
// invented. WHEN THAT TEXT CHANGES, these change with it, and so does lib/landing-push.mjs.
const list = (id, rows, answer) => `Ready to land, 8:05 PM (${id})\n\n${rows.join('\n')}\n\n${answer}\n`;
const COPY = 'Garden tools: Waters the ferns at six.';

export const LISTS = Object.freeze({
  // Two that "all" takes.
  two: { n: 2, text: list('S0102a', [`2. ${COPY}`, '5. JarvisOS: Paints the shed. Public. Live with the next update.'],
    '"C&P all" lands both. "C&P 2" lands one, "C&P all but 5" leaves one out. "hold 5" keeps one back.') },
  // Four, one of which needs its number, and one that deploys.
  mixed: { n: 4, text: list('S0102b', [`1. ${COPY} Live by itself.`, `2. ${COPY} Public. After the next start.`, `3. ${COPY} Changes our own rules.`, '4. Garden site: Is the gate open? Deploys at once.'],
    '"C&P 1 2 3" lands 1, 2 and 3. "C&P all" lands only 1 and 3: 2 needs the number. 4 deploys the live site, so it needs its own number: "C&P 4". "hold 4" keeps one back.') },
  // Two that both need their numbers.
  numbers: { n: 2, text: list('S0102c', [`1. ${COPY}`, `2. ${COPY} Not read by Ultron. Merges with newer work.`], '"C&P 1 2" lands both. "hold 2" keeps one back.') },
  // Three: one for "all", one with its number, one that deploys.
  three: { n: 3, text: list('S1231d', [`1. ${COPY}`, `2. ${COPY}`, `6. ${COPY} Deploys at once.`],
    '"C&P 1 2" lands 1 and 2. "C&P all" lands only 2: 1 needs the number. 6 deploys the live site, so it needs its own number: "C&P 6". "hold 6" keeps one back.') },
  // One, when he asked for the list by name.
  one: { n: 1, text: list('S0102e', [`3. ${COPY}`], '"C&P" lands it. "hold 3" keeps it back.') },
  oneNumber: { n: 1, text: list('S0102f', [`3. ${COPY}`], '"C&P 3" lands it. "hold 3" keeps it back.') },
  oneSite: { n: 1, text: list('S0102g', [`3. ${COPY} Deploys at once.`], '3 deploys the live site, so it needs its own number: "C&P 3". "hold 3" keeps it back.') },
  // As long as a list gets: over 600 characters, and nine rows.
  nine: { n: 9, text: list('S0102h', Array.from({ length: 9 }, (_, i) => `${i + 1}. ${COPY} Public. After the next start.`),
    '"C&P all" lands all nine. "C&P 1" lands one, "C&P all but 9" leaves one out. "hold 9" keeps one back.') }
});
