import { describe, expect, it } from 'vitest';
import {
  createMulberry32,
  gamma,
  getImpliedMttfHours,
  sampleExponential,
  sampleFailureTime,
  sampleRepairTime,
  sampleWeibull,
} from '../../src/domain/prng.js';
import { DomainValidationError } from '../../src/domain/types.js';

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

  it('computes Lanczos gamma(z) accurately at standard points and rejects non-positive/non-finite inputs', () => {
    expect(gamma(1)).toBeCloseTo(1, 12);
    expect(gamma(2)).toBeCloseTo(1, 12);
    expect(gamma(3)).toBeCloseTo(2, 12);
    expect(gamma(4)).toBeCloseTo(6, 12);
    expect(gamma(1.5)).toBeCloseTo(Math.sqrt(Math.PI) / 2, 12);
    expect(gamma(0.5)).toBeCloseTo(Math.sqrt(Math.PI), 12);
    expect(gamma(0.25)).toBeCloseTo(3.625609908221908, 10);

    for (const badZ of [0, -1, -0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(() => gamma(badZ)).toThrow(DomainValidationError);
    }
  });

  it('samples Weibull deterministically, normalizes -0 to 0, and matches exponential when beta=1', () => {
    const rngA = createMulberry32(998877);
    const rngB = createMulberry32(998877);

    const weibullSeq = Array.from({ length: 100 }, () => sampleWeibull(1, 1500, rngA));
    const expSeq = Array.from({ length: 100 }, () => sampleExponential(1500, rngB));
    expect(weibullSeq).toEqual(expSeq);

    const zeroRngSample = sampleWeibull(2.5, 1000, () => 0);
    expect(zeroRngSample).toBe(0);
    expect(Object.is(zeroRngSample, 0)).toBe(true);

    const zeroEtaSample = sampleWeibull(2.5, 0, () => 0.5);
    expect(zeroEtaSample).toBe(0);
    expect(Object.is(zeroEtaSample, 0)).toBe(true);
  });

  it('converges Weibull empirical mean to eta * gamma(1 + 1/beta) for beta != 1', () => {
    for (const [beta, eta] of [
      [2.5, 2000],
      [0.8, 1200],
    ] as const) {
      const rng = createMulberry32(12345);
      const expectedMean = eta * gamma(1 + 1 / beta);
      const sampleCount = 50_000;
      let sum = 0;
      for (let i = 0; i < sampleCount; i += 1) {
        const s = sampleWeibull(beta, eta, rng);
        expect(Number.isFinite(s)).toBe(true);
        expect(s).toBeGreaterThanOrEqual(0);
        sum += s;
      }
      const empiricalMean = sum / sampleCount;
      expect(Math.abs(empiricalMean - expectedMean) / expectedMean).toBeLessThan(0.03);
    }
  });

  it('computes implied MTTF for exponential and Weibull distributions', () => {
    expect(getImpliedMttfHours({ type: 'exponential', mttfHours: 1800 })).toBe(1800);
    expect(getImpliedMttfHours({ type: 'weibull', beta: 1, etaHours: 1800 })).toBeCloseTo(1800, 12);
    expect(getImpliedMttfHours({ type: 'weibull', beta: 2, etaHours: 2000 })).toBeCloseTo(
      2000 * (Math.sqrt(Math.PI) / 2),
      10
    );
  });

  it('samples failure and repair times cleanly without consuming rng for fixed or zero MTTR', () => {
    const rngA = createMulberry32(555);
    const rngB = createMulberry32(555);

    expect(sampleFailureTime({ type: 'exponential', mttfHours: 500 }, rngA)).toBe(
      sampleExponential(500, rngB)
    );
    expect(sampleFailureTime({ type: 'weibull', beta: 2.2, etaHours: 800 }, rngA)).toBe(
      sampleWeibull(2.2, 800, rngB)
    );

    let rngCalls = 0;
    const countingRng = (): number => {
      rngCalls += 1;
      return 0.42;
    };

    expect(sampleRepairTime({ type: 'exponential', mttrHours: 0 }, countingRng)).toBe(0);
    expect(sampleRepairTime({ type: 'fixed', mttrHours: 0 }, countingRng)).toBe(0);
    expect(sampleRepairTime({ type: 'fixed', mttrHours: 24 }, countingRng)).toBe(24);
    expect(rngCalls).toBe(0);

    const expRepair = sampleRepairTime({ type: 'exponential', mttrHours: 24 }, countingRng);
    expect(rngCalls).toBe(1);
    expect(expRepair).toBeCloseTo(-24 * Math.log(1 - 0.42), 12);
  });
});
