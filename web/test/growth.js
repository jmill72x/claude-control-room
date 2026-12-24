// Whether a function's time grows with its input or with the input's square, measured so a busy
// machine can't fail it (board a30c458a: on 11-19 a single 60k parse took 31 ms where the bound was
// 40 times one 0.6 ms parse of 6k, while `node --test` ran the other files beside it; board 2f211d79:
// a bound of 300 ms by the clock). Not a test itself: used by orbit-markdown and orbit-brief-fold.
//
// Load and GC only ever add time, so the fastest of several samples is the code's own cost. One run
// over the big input is weighed against ten over the same shape built at a tenth of the size, per
// character: linear code scores about 1 and quadratic about 10. GROWTH_MAX is 4. (Build the small
// input, never cut it from the big one: "[[[a]]]" cut short is openers only.) Each sample repeats its
// runs until it lasts a few milliseconds, so the timer's grain can't skew a shape that takes
// microseconds, and the two kinds of sample alternate, so a burst of load lands on both. A shape
// passes once its best samples are within the bound, after SAMPLES_MIN; a noisy one samples again,
// up to SAMPLES_MAX, but quadratic code is slow on every sample, so it still fails. (With 40 `yes`
// burners on the 10-core mini, a few shapes needed 12 samples.) What it can't see: a quadratic term
// still smaller than the linear work at the big size.
export const timed = fn => { const t0 = performance.now(); fn(); return performance.now() - t0; };
export const GROWTH_MAX = 4;
const SAMPLES_MIN = 3;
const SAMPLES_MAX = 30;
const SAMPLE_MS = 5;
const SHAPE_BUDGET_MS = 5000; // code this slow has failed; stop sampling it
export function growth(run, big, small) {
  const perChar = (10 * small.length) / big.length; // about 1
  const runBig = () => run(big);
  const runSmalls = () => { for (let k = 0; k < 10; k++) run(small); };
  const warm = timed(runSmalls) + timed(runBig);
  const reps = Math.max(1, Math.ceil(SAMPLE_MS / Math.max(timed(runSmalls), 0.001)));
  let bestBig = Infinity, bestSmalls = Infinity, spent = warm, samples = 0;
  while (samples < SAMPLES_MAX && spent < SHAPE_BUDGET_MS) {
    const s = timed(() => { for (let r = 0; r < reps; r++) runSmalls(); });
    const b = timed(() => { for (let r = 0; r < reps; r++) runBig(); });
    bestSmalls = Math.min(bestSmalls, s);
    bestBig = Math.min(bestBig, b);
    spent += s + b;
    samples++;
    if (samples >= SAMPLES_MIN && bestBig * perChar < bestSmalls * GROWTH_MAX) break;
  }
  return { ratio: (bestBig * perChar) / bestSmalls, msBig: bestBig / reps, msSmalls: bestSmalls / reps, smallLength: small.length, samples };
}
