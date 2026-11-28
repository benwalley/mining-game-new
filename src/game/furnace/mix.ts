/**
 * Moves one share of a mix to `value` (whole percent) and rescales the others
 * in proportion so the total stays 100. If the others were all at 0 they split
 * what's left evenly. With one share it's always 100.
 */
export function setShare(shares: readonly number[], index: number, value: number): number[] {
  if (shares.length <= 1) return shares.map(() => 100);
  const v = Math.max(0, Math.min(100, Math.round(value)));
  const others = shares.map((s, i) => (i === index ? 0 : s));
  const rest = others.reduce((a, b) => a + b, 0);
  const left = 100 - v;
  const scaled = others.map((s, i) =>
    i === index ? 0 : rest > 0 ? (s / rest) * left : left / (shares.length - 1),
  );
  // Whole percents: floor, then hand the remainder to the largest fractions.
  const out = scaled.map(Math.floor);
  out[index] = v;
  let spare = 100 - out.reduce((a, b) => a + b, 0);
  const order = scaled
    .map((s, i) => ({ i, rem: s - Math.floor(s) }))
    .filter((r) => r.i !== index)
    .sort((a, b) => b.rem - a.rem || a.i - b.i);
  for (const r of order) {
    if (spare <= 0) break;
    out[r.i]!++;
    spare--;
  }
  return out;
}

/** Even shares that sum to 100, the earlier ones taking any remainder. */
export function evenShares(n: number): number[] {
  if (n <= 0) return [];
  const base = Math.floor(100 / n);
  return Array.from({ length: n }, (_, i) => base + (i < 100 - base * n ? 1 : 0));
}

/** Scales shares to whole percents summing to 100, keeping their proportions; all zero splits evenly. */
export function rescale(shares: readonly number[]): number[] {
  const total = shares.reduce((a, b) => a + b, 0);
  if (shares.length === 0) return [];
  if (total <= 0) return evenShares(shares.length);
  const exact = shares.map((s) => (s / total) * 100);
  const out = exact.map(Math.floor);
  let spare = 100 - out.reduce((a, b) => a + b, 0);
  const order = exact
    .map((e, i) => ({ i, rem: e - Math.floor(e) }))
    .sort((a, b) => b.rem - a.rem || a.i - b.i);
  for (const r of order) {
    if (spare-- <= 0) break;
    out[r.i]!++;
  }
  return out;
}
