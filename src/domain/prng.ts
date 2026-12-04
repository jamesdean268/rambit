export function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function sampleExponential(mean: number, rng: () => number): number {
  if (mean === 0) {
    return 0;
  }
  const raw = -mean * Math.log(1 - rng());
  return raw === 0 ? 0 : raw;
}
