import { describe, expect, it } from 'vitest';
import {
  calculateAnalyticalAvailability,
  calculateStageAnalyticalAvailability,
  DomainValidationError,
  runMonteCarloSimulation,
  SimulationBudgetError,
  type SimulationConfig,
  type SimulationResult,
  type StageConfig,
} from '../../src/domain/index.js';
import {
  ApplicationValidationError,
  simulateAvailability,
  type SeedProvider,
} from '../../src/application/index.js';
import nonZeroMttrFixture from '../fixtures/simulation-non-zero-mttr.json' with { type: 'json' };

function makeSeedProvider(seedValue = 12345): SeedProvider {
  return {
    nextSeed: () => seedValue,
  };
}

function assertNoNegativeZero(value: unknown, path = 'root'): void {
  if (typeof value === 'number') {
    expect(Number.isFinite(value), `${path} must be finite`).toBe(true);
    expect(Object.is(value, -0), `${path} must not be -0`).toBe(false);
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      assertNoNegativeZero(value[i], `${path}[${String(i)}]`);
    }
    return;
  }
  if (typeof value === 'object' && value !== null) {
    for (const [k, v] of Object.entries(value)) {
      assertNoNegativeZero(v, `${path}.${k}`);
    }
  }
}

function assertResultInvariants(result: SimulationResult, expectedIterations: number): void {
  assertNoNegativeZero(result);

  expect(result.analyticalSystemAvailability).toBeGreaterThanOrEqual(0);
  expect(result.analyticalSystemAvailability).toBeLessThanOrEqual(1);

  const { summary } = result;
  expect(summary.meanOperationalAvailability).toBeGreaterThanOrEqual(0);
  expect(summary.meanOperationalAvailability).toBeLessThanOrEqual(1);
  expect(summary.meanProductionAvailability).toBeGreaterThanOrEqual(0);
  expect(summary.meanProductionAvailability).toBeLessThanOrEqual(1);

  expect(summary.p10Availability).toBeGreaterThanOrEqual(0);
  expect(summary.p10Availability).toBeLessThanOrEqual(summary.p50Availability);
  expect(summary.p50Availability).toBeLessThanOrEqual(summary.p90Availability);
  expect(summary.p90Availability).toBeLessThanOrEqual(1);

  expect(summary.stdDevAvailability).toBeGreaterThanOrEqual(0);
  expect(summary.meanDowntimeHours).toBeGreaterThanOrEqual(0);
  expect(summary.meanFailureCount).toBeGreaterThanOrEqual(0);
  expect(summary.meanLostProductionHours).toBeGreaterThanOrEqual(0);

  for (const metric of result.unitMetrics) {
    expect(metric.meanAvailability).toBeGreaterThanOrEqual(0);
    expect(metric.meanAvailability).toBeLessThanOrEqual(1);
    expect(metric.meanDowntimeHours).toBeGreaterThanOrEqual(0);
    expect(metric.meanFailureCount).toBeGreaterThanOrEqual(0);
    expect(metric.criticalityIndex).toBeGreaterThanOrEqual(0);
    expect(metric.criticalityIndex).toBeLessThanOrEqual(1);
  }

  expect(result.histogram).toHaveLength(10);
  let totalCount = 0;
  for (let i = 0; i < result.histogram.length; i += 1) {
    const bin = result.histogram[i];
    if (!bin) {
      throw new Error('Missing histogram bin');
    }
    expect(bin.rangeStart).toBeGreaterThanOrEqual(0);
    expect(bin.rangeEnd).toBeLessThanOrEqual(1);
    expect(bin.rangeStart).toBeLessThanOrEqual(bin.rangeEnd);
    expect(Number.isInteger(bin.count)).toBe(true);
    expect(bin.count).toBeGreaterThanOrEqual(0);
    totalCount += bin.count;
    if (i > 0) {
      const prev = result.histogram[i - 1];
      if (!prev) {
        throw new Error('Missing previous histogram bin');
      }
      expect(bin.rangeStart).toBeCloseTo(prev.rangeEnd, 12);
      expect(bin.rangeEnd).toBeGreaterThanOrEqual(prev.rangeEnd);
    }
  }
  expect(totalCount).toBe(expectedIterations);
}

/**
 * Independent reference DP for k-out-of-n stage availability using 2D plain arrays
 * to cross-check the optimized 1D Float64Array DP in src/domain/analytical.ts.
 */
function referenceKOutOfN(unitAvailabilities: readonly number[], k: number): number {
  const n = unitAvailabilities.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(n + 1).fill(0));
  const row0 = dp[0];
  if (!row0) {
    throw new Error('Expected row 0');
  }
  row0[0] = 1;

  for (let i = 1; i <= n; i += 1) {
    const p = unitAvailabilities[i - 1] ?? 0;
    const q = 1 - p;
    const prevRow = dp[i - 1];
    const curRow = dp[i];
    if (!prevRow || !curRow) {
      throw new Error('Missing DP row');
    }
    for (let j = 0; j <= i; j += 1) {
      const stay = (prevRow[j] ?? 0) * q;
      const up = j > 0 ? (prevRow[j - 1] ?? 0) * p : 0;
      curRow[j] = stay + up;
    }
  }

  const finalRow = dp[n];
  if (!finalRow) {
    throw new Error('Missing final row');
  }
  let total = 0;
  for (let j = k; j <= n; j += 1) {
    total += finalRow[j] ?? 0;
  }
  return total;
}

describe('Challenger Domain Math & Floating-Point Stress Probes', () => {
  it('handles extreme scale ratios (horizon=87600, mttf=1_000_000, mttr=0.0001) without IEEE 754 loop, t regression, NaN, or -0', () => {
    const config: SimulationConfig = {
      horizonHours: 87_600,
      iterations: 200,
      seed: 987654321,
      stages: [
        {
          id: 'extreme-series',
          name: 'Extreme Scale Ratio',
          redundancy: 'series',
          requiredUnits: 2,
          degradedCredit: false,
          units: [
            { id: 'u-1', name: 'Ultra Reliable A', mttfHours: 1_000_000, mttrHours: 0.0001 },
            { id: 'u-2', name: 'Ultra Reliable B', mttfHours: 1_000_000, mttrHours: 0.0001 },
          ],
        },
      ],
    };

    const result = runMonteCarloSimulation(config);
    assertResultInvariants(result, config.iterations);
    expect(result.summary.meanOperationalAvailability).toBeGreaterThan(0.99999);
    expect(result.analyticalSystemAvailability).toBeCloseTo(
      (1_000_000 / 1_000_000.0001) ** 2,
      15
    );
  });

  it('handles high-frequency tiny-MTTR repairs near horizon=87600 without NaN, negative availability, or -0', () => {
    const config: SimulationConfig = {
      horizonHours: 87_600,
      iterations: 10,
      seed: 0,
      stages: [
        {
          id: 'tiny-mttr',
          name: 'Tiny MTTR',
          redundancy: 'series',
          requiredUnits: 1,
          degradedCredit: false,
          units: [{ id: 'u-1', name: 'Fast Repair', mttfHours: 10, mttrHours: 0.0001 }],
        },
      ],
    };

    const result = runMonteCarloSimulation(config);
    assertResultInvariants(result, config.iterations);
  });

  it('handles very long MTTR (mttf=1, mttr=100_000, horizon=87600) keeping all unit availabilities in [0, 1]', () => {
    const config: SimulationConfig = {
      horizonHours: 87_600,
      iterations: 50,
      seed: 424242,
      stages: [
        {
          id: 'long-repair',
          name: 'Long Repair',
          redundancy: 'series',
          requiredUnits: 1,
          degradedCredit: false,
          units: [{ id: 'u-1', name: 'Slow Repair', mttfHours: 1, mttrHours: 100_000 }],
        },
      ],
    };

    const result = runMonteCarloSimulation(config);
    assertResultInvariants(result, config.iterations);
  });

  it('handles instantaneous mttrHours=0 and mixed mttrHours=0 / mttrHours>0 across series, parallel, and k-out-of-n', () => {
    const mixedConfig: SimulationConfig = {
      horizonHours: 2000,
      iterations: 100,
      seed: 13579,
      stages: [
        {
          id: 's-series-mixed',
          name: 'Series Mixed',
          redundancy: 'series',
          requiredUnits: 2,
          degradedCredit: false,
          units: [
            { id: 'u-s1', name: 'Zero MTTR', mttfHours: 50, mttrHours: 0 },
            { id: 'u-s2', name: 'Nonzero MTTR', mttfHours: 100, mttrHours: 10 },
          ],
        },
        {
          id: 's-parallel-mixed',
          name: 'Parallel Mixed',
          redundancy: 'parallel',
          requiredUnits: 1,
          degradedCredit: false,
          units: [
            { id: 'u-p1', name: 'Zero MTTR Parallel', mttfHours: 50, mttrHours: 0 },
            { id: 'u-p2', name: 'Nonzero MTTR Parallel', mttfHours: 100, mttrHours: 20 },
          ],
        },
        {
          id: 's-koon-mixed',
          name: 'KooN Mixed',
          redundancy: 'k-out-of-n',
          requiredUnits: 2,
          degradedCredit: true,
          units: [
            { id: 'u-k1', name: 'K1 Zero', mttfHours: 50, mttrHours: 0 },
            { id: 'u-k2', name: 'K2 Nonzero', mttfHours: 100, mttrHours: 10 },
            { id: 'u-k3', name: 'K3 Zero', mttfHours: 80, mttrHours: 0 },
          ],
        },
      ],
    };

    const result = runMonteCarloSimulation(mixedConfig);
    assertResultInvariants(result, mixedConfig.iterations);

    // Zero-MTTR units have 0 downtime and 1.0 availability, yet positive failure counts
    const zeroUnits = result.unitMetrics.filter((m) =>
      ['u-s1', 'u-p1', 'u-k1', 'u-k3'].includes(m.unitId)
    );
    expect(zeroUnits).toHaveLength(4);
    for (const u of zeroUnits) {
      expect(u.meanAvailability).toBe(1);
      expect(u.meanDowntimeHours).toBe(0);
      expect(u.criticalityIndex).toBe(0);
      expect(u.meanFailureCount).toBeGreaterThan(0);
    }

    // Series zero-MTTR trips cause instantaneous system failures even if totalSystemDowntimeHours is driven only by nonzero units
    const allZeroSeries: SimulationConfig = {
      horizonHours: 500,
      iterations: 20,
      seed: 7,
      stages: [
        {
          id: 's-all-zero',
          name: 'All Zero Series',
          redundancy: 'series',
          requiredUnits: 2,
          degradedCredit: false,
          units: [
            { id: 'z-1', name: 'Z1', mttfHours: 25, mttrHours: 0 },
            { id: 'z-2', name: 'Z2', mttfHours: 50, mttrHours: 0 },
          ],
        },
      ],
    };

    const zeroResult = runMonteCarloSimulation(allZeroSeries);
    assertResultInvariants(zeroResult, allZeroSeries.iterations);
    expect(zeroResult.summary.meanOperationalAvailability).toBe(1);
    expect(zeroResult.summary.meanDowntimeHours).toBe(0);
    // Instantaneous trips count toward meanFailureCount!
    expect(zeroResult.summary.meanFailureCount).toBeGreaterThan(20);

    // Parallel all-zero-MTTR with 2 units: single unit instantaneous failure should NOT trip the parallel stage
    const allZeroParallel: SimulationConfig = {
      horizonHours: 500,
      iterations: 20,
      seed: 7,
      stages: [
        {
          id: 'p-all-zero',
          name: 'All Zero Parallel',
          redundancy: 'parallel',
          requiredUnits: 1,
          degradedCredit: false,
          units: [
            { id: 'z-1', name: 'Z1', mttfHours: 25, mttrHours: 0 },
            { id: 'z-2', name: 'Z2', mttfHours: 50, mttrHours: 0 },
          ],
        },
      ],
    };
    const zeroParallelResult = runMonteCarloSimulation(allZeroParallel);
    assertResultInvariants(zeroParallelResult, allZeroParallel.iterations);
    expect(zeroParallelResult.summary.meanOperationalAvailability).toBe(1);
    expect(zeroParallelResult.summary.meanFailureCount).toBe(0);
  });

  it('matches independent reference DP for k-out-of-n boundary k=1, k=n, and large stage (n=20, k=10) without overflow/underflow', () => {
    const units20 = Array.from({ length: 20 }, (_, i) => ({
      id: `u-${String(i + 1)}`,
      name: `Unit ${String(i + 1)}`,
      mttfHours: 200 + i * 37,
      mttrHours: 10 + (i % 5) * 4,
    }));

    const unitAvailabilities = units20.map((u) => u.mttfHours / (u.mttfHours + u.mttrHours));

    for (const k of [1, 10, 20]) {
      const stage: StageConfig = {
        id: `koon-${String(k)}`,
        name: `${String(k)}-out-of-20`,
        redundancy: 'k-out-of-n',
        requiredUnits: k,
        degradedCredit: false,
        units: units20,
      };
      const actual = calculateStageAnalyticalAvailability(stage);
      const expected = referenceKOutOfN(unitAvailabilities, k);
      expect(Number.isFinite(actual)).toBe(true);
      expect(actual).toBeGreaterThan(0);
      expect(actual).toBeLessThanOrEqual(1);
      expect(actual).toBeCloseTo(expected, 12);

      // k=1 should match parallel formula; k=n should match series formula
      if (k === 1) {
        const parallelStage: StageConfig = {
          ...stage,
          redundancy: 'parallel',
          requiredUnits: 1,
        };
        expect(actual).toBeCloseTo(calculateStageAnalyticalAvailability(parallelStage), 14);
      }
      if (k === 20) {
        const seriesStage: StageConfig = {
          ...stage,
          redundancy: 'series',
          requiredUnits: 20,
        };
        expect(actual).toBeCloseTo(calculateStageAnalyticalAvailability(seriesStage), 14);
      }
    }
  });

  it('verifies degradedCredit=true vs false on k-out-of-n k=1 and k=n', () => {
    // When k=1 and degradedCredit=true, whenever upCount < 1 (i.e. 0), throughput = 0/1 = 0, so degradedCredit has no effect
    const k1Base: Omit<StageConfig, 'degradedCredit'> = {
      id: 'k1',
      name: '1-of-3',
      redundancy: 'k-out-of-n',
      requiredUnits: 1,
      units: [
        { id: 'u1', name: 'U1', mttfHours: 50, mttrHours: 20 },
        { id: 'u2', name: 'U2', mttfHours: 50, mttrHours: 20 },
        { id: 'u3', name: 'U3', mttfHours: 50, mttrHours: 20 },
      ],
    };
    const r1False = runMonteCarloSimulation({
      horizonHours: 1000,
      iterations: 50,
      seed: 12,
      stages: [{ ...k1Base, degradedCredit: false }],
    });
    const r1True = runMonteCarloSimulation({
      horizonHours: 1000,
      iterations: 50,
      seed: 12,
      stages: [{ ...k1Base, degradedCredit: true }],
    });
    expect(r1True.summary.meanProductionAvailability).toBe(
      r1False.summary.meanProductionAvailability
    );

    // When k=n=3 and degradedCredit=true, partial states (1 or 2 up) yield 1/3 or 2/3 production
    const knBase: Omit<StageConfig, 'degradedCredit'> = {
      ...k1Base,
      id: 'kn',
      name: '3-of-3',
      requiredUnits: 3,
    };
    const rnFalse = runMonteCarloSimulation({
      horizonHours: 1000,
      iterations: 50,
      seed: 12,
      stages: [{ ...knBase, degradedCredit: false }],
    });
    const rnTrue = runMonteCarloSimulation({
      horizonHours: 1000,
      iterations: 50,
      seed: 12,
      stages: [{ ...knBase, degradedCredit: true }],
    });
    expect(rnTrue.summary.meanProductionAvailability).toBeGreaterThan(
      rnFalse.summary.meanProductionAvailability
    );
    expect(rnTrue.summary.meanOperationalAvailability).toBe(
      rnFalse.summary.meanOperationalAvailability
    );
  });

  it('matches deterministic 3-stage mixed non-zero-MTTR golden fixture tests/fixtures/simulation-non-zero-mttr.json', () => {
    const config = nonZeroMttrFixture.config as SimulationConfig;
    const result = runMonteCarloSimulation(config);

    assertResultInvariants(result, config.iterations);
    expect(result).toEqual(nonZeroMttrFixture.expected);

    // Cross-check analytical system availability against closed-form exact fractions
    const s1 = (800 / 812) * (1200 / 1218);
    const s2 = 1 - (24 / 624) * (36 / 936);
    const p = 25 / 26;
    const q = 1 / 26;
    const s3 = p * p * p + 3 * p * p * q;
    expect(result.analyticalSystemAvailability).toBeCloseTo(s1 * s2 * s3, 15);
    expect(result.summary.meanProductionAvailability).toBeGreaterThan(
      result.summary.meanOperationalAvailability
    );
  });

  it('rejects domain validation violations directly in runMonteCarloSimulation and calculateAnalyticalAvailability', () => {
    expect(() =>
      runMonteCarloSimulation({
        horizonHours: 0,
        iterations: 1,
        seed: 0,
        stages: [
          {
            id: 's1',
            name: 'S1',
            redundancy: 'series',
            requiredUnits: 1,
            degradedCredit: false,
            units: [{ id: 'u1', name: 'U1', mttfHours: 10, mttrHours: 1 }],
          },
        ],
      })
    ).toThrow(DomainValidationError);

    expect(() => calculateAnalyticalAvailability([])).toThrow(DomainValidationError);

    expect(() =>
      runMonteCarloSimulation({
        horizonHours: 87600,
        iterations: 500,
        seed: 1,
        stages: [
          {
            id: 's1',
            name: 'S1',
            redundancy: 'series',
            requiredUnits: 1,
            degradedCredit: false,
            units: [{ id: 'u1', name: 'U1', mttfHours: 1, mttrHours: 0.1 }],
          },
        ],
      })
    ).toThrow(SimulationBudgetError);
  });
});

describe('Challenger Application Validation & Prototype Pollution Probes', () => {
  function basePayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      horizonHours: 500,
      iterations: 10,
      seed: 1,
      stages: [
        {
          id: 'stage-1',
          name: 'Stage 1',
          redundancy: 'series',
          units: [{ id: 'u-1', name: 'Unit 1', mttfHours: 100, mttrHours: 5 }],
        },
      ],
      ...overrides,
    };
  }

  it('ignores prototype pollution keys (__proto__, constructor, prototype) and extra unexpected fields without polluting Object.prototype', () => {
    const rawJson = JSON.stringify({
      horizonHours: 500,
      iterations: 10,
      seed: 7,
      unexpectedTopLevel: 'should-not-leak',
      constructor: { prototype: { pollutedTop: true } },
      prototype: { pollutedProto: true },
      stages: [
        {
          id: 'stage-1',
          name: 'Stage 1',
          redundancy: 'series',
          extraStageProp: 999,
          units: [
            {
              id: 'u-1',
              name: 'Unit 1',
              mttfHours: 100,
              mttrHours: 5,
              extraUnitProp: 'ignored',
            },
          ],
        },
      ],
    });
    const parsed = JSON.parse(rawJson.replace('"seed":7', '"__proto__":{"polluted":true},"seed":7')) as unknown;

    const result = simulateAvailability(parsed, makeSeedProvider());
    expect(result.seed).toBe(7);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect(({} as Record<string, unknown>)['pollutedTop']).toBeUndefined();
    expect(({} as Record<string, unknown>)['pollutedProto']).toBeUndefined();
    expect((result as unknown as Record<string, unknown>)['unexpectedTopLevel']).toBeUndefined();
  });

  it('rejects Infinity, -Infinity, empty arrays, non-integer seeds, and out-of-range seeds', () => {
    const provider = makeSeedProvider();

    for (const badHorizon of [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN]) {
      expect(() =>
        simulateAvailability(basePayload({ horizonHours: badHorizon }), provider)
      ).toThrow(ApplicationValidationError);
    }

    for (const badIter of [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 1.1]) {
      expect(() =>
        simulateAvailability(basePayload({ iterations: badIter }), provider)
      ).toThrow(ApplicationValidationError);
    }

    for (const badSeed of [
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      0.5,
      4294967295.5,
      -0.1,
      4294967296,
    ]) {
      expect(() => simulateAvailability(basePayload({ seed: badSeed }), provider)).toThrow(
        ApplicationValidationError
      );
    }

    expect(() => simulateAvailability(basePayload({ stages: [] }), provider)).toThrow(
      ApplicationValidationError
    );
  });

  it('accepts seed=0 and max uint32 seed=4294967295', () => {
    const provider = makeSeedProvider(99999);
    const rZero = simulateAvailability(basePayload({ seed: 0 }), provider);
    const rMax = simulateAvailability(basePayload({ seed: 4294967295 }), provider);
    expect(rZero.seed).toBe(0);
    expect(rMax.seed).toBe(4294967295);
    assertResultInvariants(rZero, 10);
    assertResultInvariants(rMax, 10);
  });

  it('detects ID collisions after trimming whitespace (e.g., "u-1" and " u-1 ", "s-1" and " s-1 ")', () => {
    const provider = makeSeedProvider();

    // Unit ID collision after trim
    expect(() =>
      simulateAvailability(
        basePayload({
          stages: [
            {
              id: 'stage-1',
              name: 'Parallel',
              redundancy: 'parallel',
              units: [
                { id: 'u-1', name: 'Unit 1', mttfHours: 100, mttrHours: 5 },
                { id: ' u-1 ', name: 'Unit 2', mttfHours: 100, mttrHours: 5 },
              ],
            },
          ],
        }),
        provider
      )
    ).toThrow(ApplicationValidationError);

    // Stage ID collision after trim
    expect(() =>
      simulateAvailability(
        basePayload({
          stages: [
            {
              id: 's-1',
              name: 'Stage A',
              redundancy: 'series',
              units: [{ id: 'u-1', name: 'Unit 1', mttfHours: 100, mttrHours: 5 }],
            },
            {
              id: ' s-1 ',
              name: 'Stage B',
              redundancy: 'series',
              units: [{ id: 'u-2', name: 'Unit 2', mttfHours: 100, mttrHours: 5 }],
            },
          ],
        }),
        provider
      )
    ).toThrow(ApplicationValidationError);
  });
});
