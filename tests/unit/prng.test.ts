import { describe, expect, it } from 'vitest';
import { createMulberry32, sampleExponential } from '../../src/domain/prng.js';

describe('Mulberry32 PRNG and exponential sampler', () => {
  it('produces identical deterministic sequences for identical seeds', () => {
    const rngA = createMulberry32(123456);
    const rngB = createMulberry32(123456);

    const seqA = Array.from({ length: 25 }, () => rngA());
    const seqB = Array.from({ length: 25 }, () => rngB());

    expect(seqA).toEqual(seqB);

    const zeroA = createMulberry32(0);
    const zeroB = createMulberry32(0);
    expect(Array.from({ length: 10 }, () => zeroA())).toEqual(
      Array.from({ length: 10 }, () => zeroB())
    );
  });

  it('produces distinct sequences for different seeds', () => {
    const rng1 = createMulberry32(1);
    const rng2 = createMulberry32(2);

    const seq1 = Array.from({ length: 20 }, () => rng1());
    const seq2 = Array.from({ length: 20 }, () => rng2());

    expect(seq1).not.toEqual(seq2);
  });

  it('generates finite values strictly in [0, 1)', () => {
    const rng = createMulberry32(987654321);
    for (let i = 0; i < 10_000; i += 1) {
      const value = rng();
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('returns non-negative zero when mean is 0 or rng returns 0', () => {
    const zeroMean = sampleExponential(0, () => 0.5);
    expect(zeroMean).toBe(0);
    expect(Object.is(zeroMean, 0)).toBe(true);

    const zeroMeanZeroRng = sampleExponential(0, () => 0);
    expect(Object.is(zeroMeanZeroRng, 0)).toBe(true);

    const zeroRngSample = sampleExponential(10, () => 0);
    expect(zeroRngSample).toBe(0);
    expect(Object.is(zeroRngSample, 0)).toBe(true);
  });

  it('converges sample mean to configured exponential mean over a large sample', () => {
    const rng = createMulberry32(424242);
    const targetMean = 25;
    const sampleCount = 50_000;
    let sum = 0;

    for (let i = 0; i < sampleCount; i += 1) {
      const sample = sampleExponential(targetMean, rng);
      expect(Number.isFinite(sample)).toBe(true);
      expect(sample).toBeGreaterThanOrEqual(0);
      sum += sample;
    }

    const empiricalMean = sum / sampleCount;
    expect(Math.abs(empiricalMean - targetMean) / targetMean).toBeLessThan(0.03);
  });
});
