// A usage panel's limits as a real one always has them: the session limit and the
// all-models weekly one. Without either, the idle gate can't read the panel and the
// usage-gate alert joins (lib/usage-gate.mjs, board 01c73164), which a test about
// something else doesn't want. Each line is added only when the test gave none of its
// own, at 1% (under every warning step and every threshold), after the test's own lines.
// The gate's own tests build their panels whole, without this.
export const FILLER_SESSION = Object.freeze({ label: 'Current session', pct: 1 });
export const FILLER_ALL = Object.freeze({ label: 'Weekly · all models', pct: 1 });

export const realPanel = limits => {
  if (!Array.isArray(limits)) return limits;
  const has = label => limits.some(l => l?.label === label);
  return [
    ...limits,
    ...(has(FILLER_SESSION.label) ? [] : [{ ...FILLER_SESSION }]),
    ...(has(FILLER_ALL.label) ? [] : [{ ...FILLER_ALL }])
  ];
};
