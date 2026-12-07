import { describe, expect, it } from 'vitest';
import {
  calculateAnalyticalAvailability,
  calculateStageAnalyticalAvailability,
  DomainValidationError,
  gamma,
  runMonteCarloSimulation,
  SimulationBudgetError,
  type SimulationConfig,
  type SimulationResult,
  type StageConfig,
  type UnitConfig,
} from '../../src/domain/index.js';
import nonZeroMttrFixture from '../fixtures/simulation-non-zero-mttr.json' with { type: 'json' };

function expectDeepClose(
  actual: unknown,
  expected: unknown,
  digits = 10,
  path = 'root'
): void {
  if (
    expected === null ||
    expected === undefined ||
    typeof expected === 'string' ||
    typeof expected === 'boolean'
  ) {
    expect(actual, path).toBe(expected);
    return;
  }
  if (typeof expected === 'number') {
    if (typeof actual !== 'number') {
      throw new Error(`${path}: expected number, got ${typeof actual}`);
    }
    if (Number.isInteger(expected)) {
      expect(actual, path).toBe(expected);
      expect(Object.is(actual, -0), `${path} -0 parity`).toBe(Object.is(expected, -0));
    } else {
      expect(actual, path).toBeCloseTo(expected, digits);
    }
    return;
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) {
      throw new Error(`${path}: expected array`);
    }
    expect(actual.length, `${path}.length`).toBe(expected.length);
    for (let i = 0; i < expected.length; i += 1) {
      expectDeepClose(actual[i], expected[i], digits, `${path}[${String(i)}]`);
    }
    return;
  }
  if (typeof expected === 'object') {
    if (typeof actual !== 'object' || actual === null || Array.isArray(actual)) {
      throw new Error(`${path}: expected object`);
    }
    const actualRec = actual as Record<string, unknown>;
    const expectedRec = expected as Record<string, unknown>;
    const actualKeys = Object.keys(actualRec).sort();
    const expectedKeys = Object.keys(expectedRec).sort();
    expect(actualKeys, `${path} keys`).toEqual(expectedKeys);
    for (const key of expectedKeys) {
      expectDeepClose(actualRec[key], expectedRec[key], digits, `${path}.${key}`);
    }
    return;
  }
  throw new Error(`${path}: unsupported expected type ${typeof expected}`);
}

function makeUnit(
  id: string,
  name: string,
  mttfHours: number,
  mttrHours: number,
  overrides: Partial<UnitConfig> = {}
): UnitConfig {
  return {
    id,
    name,
    equipmentType: 'compressor',
    capacity: 60,
    failureDist: { type: 'exponential', mttfHours },
    repairDist: { type: 'exponential', mttrHours },
    pm: null,
    ...overrides,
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
  expect(summary.targetRate).toBeGreaterThan(0);
  expect(summary.meanOperationalAvailability).toBeGreaterThanOrEqual(0);
  expect(summary.meanOperationalAvailability).toBeLessThanOrEqual(1);
  expect(summary.meanProductionAvailability).toBeGreaterThanOrEqual(0);
  expect(summary.meanProductionAvailability).toBeLessThanOrEqual(1);
  expect(summary.meanDeliveredCapacity).toBeGreaterThanOrEqual(0);
  expect(summary.meanLostCapacity).toBeGreaterThanOrEqual(0);

  expect(summary.p10Availability).toBeGreaterThanOrEqual(0);
  expect(summary.p10Availability).toBeLessThanOrEqual(summary.p50Availability);
  expect(summary.p50Availability).toBeLessThanOrEqual(summary.p90Availability);
  expect(summary.p90Availability).toBeLessThanOrEqual(1);

  expect(summary.stdDevAvailability).toBeGreaterThanOrEqual(0);
  expect(summary.meanDowntimeHours).toBeGreaterThanOrEqual(0);
  expect(summary.meanPlannedDowntimeHours).toBeGreaterThanOrEqual(0);
  expect(summary.meanUnplannedDowntimeHours).toBeGreaterThanOrEqual(0);
  expect(summary.meanPlannedDowntimeHours + summary.meanUnplannedDowntimeHours).toBe(
    summary.meanDowntimeHours
  );
  expect(summary.meanFailureCount).toBeGreaterThanOrEqual(0);
  expect(summary.meanLostProductionHours).toBeGreaterThanOrEqual(0);

  for (const stage of result.stageMetrics) {
    expect(stage.nominalCapacity).toBeGreaterThan(0);
    expect(stage.meanOperationalAvailability).toBeGreaterThanOrEqual(0);
    expect(stage.meanOperationalAvailability).toBeLessThanOrEqual(1);
    expect(stage.meanDeliveredCapacity).toBeGreaterThanOrEqual(0);
    expect(stage.bottleneckShare).toBeGreaterThanOrEqual(0);
    expect(stage.bottleneckShare).toBeLessThanOrEqual(1);
  }

  for (const metric of result.unitMetrics) {
    expect(metric.capacity).toBeGreaterThan(0);
    expect(metric.impliedMttfHours).toBeGreaterThan(0);
    expect(metric.mttrHours).toBeGreaterThanOrEqual(0);
    expect(metric.meanAvailability).toBeGreaterThanOrEqual(0);
    expect(metric.meanAvailability).toBeLessThanOrEqual(1);
    expect(metric.meanDowntimeHours).toBeGreaterThanOrEqual(0);
    expect(metric.meanPlannedDowntimeHours).toBeGreaterThanOrEqual(0);
    expect(metric.meanUnplannedDowntimeHours).toBeGreaterThanOrEqual(0);
    expect(metric.meanFailureCount).toBeGreaterThanOrEqual(0);
    expect(metric.meanPlannedMaintenanceCount).toBeGreaterThanOrEqual(0);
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
      flowUnit: 'MMscfd',
      plantDesignRate: null,
      stages: [
        {
          id: 'extreme-series',
          name: 'Extreme Scale Ratio',
          redundancy: 'series',
          requiredUnits: 2,
          degradedCredit: false,
          units: [
            makeUnit('u-1', 'Ultra Reliable A', 1_000_000, 0.0001),
            makeUnit('u-2', 'Ultra Reliable B', 1_000_000, 0.0001),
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
      flowUnit: 'MMscfd',
      plantDesignRate: null,
      stages: [
        {
          id: 'tiny-mttr',
          name: 'Tiny MTTR',
          redundancy: 'series',
          requiredUnits: 1,
          degradedCredit: false,
          units: [makeUnit('u-1', 'Fast Repair', 10, 0.0001)],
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
      flowUnit: 'MMscfd',
      plantDesignRate: null,
      stages: [
        {
          id: 'long-repair',
          name: 'Long Repair',
          redundancy: 'series',
          requiredUnits: 1,
          degradedCredit: false,
          units: [makeUnit('u-1', 'Slow Repair', 1, 100_000)],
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
      flowUnit: 'MMscfd',
      plantDesignRate: null,
      stages: [
        {
          id: 's-series-mixed',
          name: 'Series Mixed',
          redundancy: 'series',
          requiredUnits: 2,
          degradedCredit: false,
          units: [
            makeUnit('u-s1', 'Zero MTTR', 50, 0),
            makeUnit('u-s2', 'Nonzero MTTR', 100, 10),
          ],
        },
        {
          id: 's-parallel-mixed',
          name: 'Parallel Mixed',
          redundancy: 'parallel',
          requiredUnits: 1,
          degradedCredit: false,
          units: [
            makeUnit('u-p1', 'Zero MTTR Parallel', 50, 0),
            makeUnit('u-p2', 'Nonzero MTTR Parallel', 100, 20),
          ],
        },
        {
          id: 's-koon-mixed',
          name: 'KooN Mixed',
          redundancy: 'k-out-of-n',
          requiredUnits: 2,
          degradedCredit: true,
          units: [
            makeUnit('u-k1', 'K1 Zero', 50, 0),
            makeUnit('u-k2', 'K2 Nonzero', 100, 10),
            makeUnit('u-k3', 'K3 Zero', 80, 0),
          ],
        },
      ],
    };

    const result = runMonteCarloSimulation(mixedConfig);
    assertResultInvariants(result, mixedConfig.iterations);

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

    const allZeroSeries: SimulationConfig = {
      horizonHours: 500,
      iterations: 20,
      seed: 7,
      flowUnit: 'MMscfd',
      plantDesignRate: null,
      stages: [
        {
          id: 's-all-zero',
          name: 'All Zero Series',
          redundancy: 'series',
          requiredUnits: 2,
          degradedCredit: false,
          units: [makeUnit('z-1', 'Z1', 25, 0), makeUnit('z-2', 'Z2', 50, 0)],
        },
      ],
    };

    const zeroResult = runMonteCarloSimulation(allZeroSeries);
    assertResultInvariants(zeroResult, allZeroSeries.iterations);
    expect(zeroResult.summary.meanOperationalAvailability).toBe(1);
    expect(zeroResult.summary.meanDowntimeHours).toBe(0);
    expect(zeroResult.summary.meanFailureCount).toBeGreaterThan(20);

    const allZeroParallel: SimulationConfig = {
      horizonHours: 500,
      iterations: 20,
      seed: 7,
      flowUnit: 'MMscfd',
      plantDesignRate: null,
      stages: [
        {
          id: 'p-all-zero',
          name: 'All Zero Parallel',
          redundancy: 'parallel',
          requiredUnits: 1,
          degradedCredit: false,
          units: [makeUnit('z-1', 'Z1', 25, 0), makeUnit('z-2', 'Z2', 50, 0)],
        },
      ],
    };
    const zeroParallelResult = runMonteCarloSimulation(allZeroParallel);
    assertResultInvariants(zeroParallelResult, allZeroParallel.iterations);
    expect(zeroParallelResult.summary.meanOperationalAvailability).toBe(1);
    expect(zeroParallelResult.summary.meanFailureCount).toBe(0);
  });

  it('matches independent reference DP for k-out-of-n boundary k=1, k=n, and large stage (n=20, k=10) without overflow/underflow', () => {
    const units20 = Array.from({ length: 20 }, (_, i) =>
      makeUnit(`u-${String(i + 1)}`, `Unit ${String(i + 1)}`, 200 + i * 37, 10 + (i % 5) * 4)
    );

    const unitAvailabilities = units20.map((u) => {
      const mttf = u.failureDist.type === 'exponential' ? u.failureDist.mttfHours : 0;
      return mttf / (mttf + u.repairDist.mttrHours);
    });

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
    const k1Base: Omit<StageConfig, 'degradedCredit'> = {
      id: 'k1',
      name: '1-of-3',
      redundancy: 'k-out-of-n',
      requiredUnits: 1,
      units: [
        makeUnit('u1', 'U1', 50, 20),
        makeUnit('u2', 'U2', 50, 20),
        makeUnit('u3', 'U3', 50, 20),
      ],
    };
    const r1False = runMonteCarloSimulation({
      horizonHours: 1000,
      iterations: 50,
      seed: 12,
      flowUnit: 'MMscfd',
      plantDesignRate: null,
      stages: [{ ...k1Base, degradedCredit: false }],
    });
    const r1True = runMonteCarloSimulation({
      horizonHours: 1000,
      iterations: 50,
      seed: 12,
      flowUnit: 'MMscfd',
      plantDesignRate: null,
      stages: [{ ...k1Base, degradedCredit: true }],
    });
    expect(r1True.summary.meanProductionAvailability).toBe(
      r1False.summary.meanProductionAvailability
    );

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
      flowUnit: 'MMscfd',
      plantDesignRate: null,
      stages: [{ ...knBase, degradedCredit: false }],
    });
    const rnTrue = runMonteCarloSimulation({
      horizonHours: 1000,
      iterations: 50,
      seed: 12,
      flowUnit: 'MMscfd',
      plantDesignRate: null,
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
    expectDeepClose(result, nonZeroMttrFixture.expected, 10, 'nonZeroMttrFixture.expected');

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

  it('throws DomainValidationError and SimulationBudgetError directly on invalid domain configs', () => {
    expect(() =>
      runMonteCarloSimulation({
        horizonHours: 0,
        iterations: 1,
        seed: 0,
        flowUnit: 'MMscfd',
        plantDesignRate: null,
        stages: [
          {
            id: 's1',
            name: 'S1',
            redundancy: 'series',
            requiredUnits: 1,
            degradedCredit: false,
            units: [makeUnit('u1', 'U1', 10, 1)],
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
        flowUnit: 'MMscfd',
        plantDesignRate: null,
        stages: [
          {
            id: 's1',
            name: 'S1',
            redundancy: 'series',
            requiredUnits: 1,
            degradedCredit: false,
            units: [makeUnit('u1', 'U1', 1, 0.1)],
          },
        ],
      })
    ).toThrow(SimulationBudgetError);
  });

  it('validates all expanded SimulationConfig invariants (beta, PM bounds, capacity, requiredUnits, degradedCredit, flowUnit, duplicate IDs, sub-ULP PM)', () => {
    const validBase: SimulationConfig = {
      horizonHours: 1000,
      iterations: 10,
      seed: 1,
      flowUnit: 'MMscfd',
      plantDesignRate: 100,
      stages: [
        {
          id: 's1',
          name: 'Stage 1',
          redundancy: 'series',
          requiredUnits: 1,
          degradedCredit: false,
          units: [makeUnit('u1', 'Unit 1', 200, 10)],
        },
      ],
    };

    const baseStage = validBase.stages[0];
    if (!baseStage) {
      throw new Error('Expected base stage');
    }

    const invalidCases: SimulationConfig[] = [
      // Invalid flowUnit
      { ...validBase, flowUnit: 'invalid' as SimulationConfig['flowUnit'] },
      // Invalid plantDesignRate
      { ...validBase, plantDesignRate: 0 },
      { ...validBase, plantDesignRate: -5 },
      { ...validBase, plantDesignRate: Number.NaN },
      // Duplicate stage IDs
      {
        ...validBase,
        stages: [
          baseStage,
          { ...baseStage, name: 'Stage Duplicate' },
        ],
      },
      // Duplicate unit IDs within stage
      {
        ...validBase,
        stages: [
          {
            id: 's1',
            name: 'S1',
            redundancy: 'parallel',
            requiredUnits: 1,
            degradedCredit: false,
            units: [makeUnit('u1', 'U1', 100, 5), makeUnit('u1', 'U2', 100, 5)],
          },
        ],
      },
      // degradedCredit true on series or parallel
      {
        ...validBase,
        stages: [{ ...baseStage, degradedCredit: true }],
      },
      {
        ...validBase,
        stages: [
          {
            id: 's1',
            name: 'P',
            redundancy: 'parallel',
            requiredUnits: 1,
            degradedCredit: true,
            units: [makeUnit('u1', 'U1', 100, 5), makeUnit('u2', 'U2', 100, 5)],
          },
        ],
      },
      // Mismatched requiredUnits
      {
        ...validBase,
        stages: [{ ...baseStage, redundancy: 'series', requiredUnits: 2 }],
      },
      {
        ...validBase,
        stages: [
          {
            id: 's1',
            name: 'P',
            redundancy: 'parallel',
            requiredUnits: 2,
            degradedCredit: false,
            units: [makeUnit('u1', 'U1', 100, 5), makeUnit('u2', 'U2', 100, 5)],
          },
        ],
      },
      // Invalid equipmentType or capacity
      {
        ...validBase,
        stages: [
          {
            ...baseStage,
            units: [makeUnit('u1', 'U1', 100, 5, { equipmentType: 'turbine' as UnitConfig['equipmentType'] })],
          },
        ],
      },
      {
        ...validBase,
        stages: [
          {
            ...baseStage,
            units: [makeUnit('u1', 'U1', 100, 5, { capacity: 0 })],
          },
        ],
      },
      // Invalid Weibull beta / etaHours / overflow MTTF
      {
        ...validBase,
        stages: [
          {
            ...baseStage,
            units: [makeUnit('u1', 'U1', 100, 5, { failureDist: { type: 'weibull', beta: 0, etaHours: 500 } })],
          },
        ],
      },
      {
        ...validBase,
        stages: [
          {
            ...baseStage,
            units: [makeUnit('u1', 'U1', 100, 5, { failureDist: { type: 'weibull', beta: 2, etaHours: -10 } })],
          },
        ],
      },
      // Invalid repairDist
      {
        ...validBase,
        stages: [
          {
            ...baseStage,
            units: [makeUnit('u1', 'U1', 100, 5, { repairDist: { type: 'fixed', mttrHours: -1 } })],
          },
        ],
      },
      // Invalid PM bounds (duration >= interval, duration <= 0, startOffset < 0, sub-ULP interval)
      {
        ...validBase,
        stages: [
          {
            ...baseStage,
            units: [
              makeUnit('u1', 'U1', 100, 5, {
                pm: { intervalHours: 100, durationHours: 100, startOffsetHours: 0 },
              }),
            ],
          },
        ],
      },
      {
        ...validBase,
        stages: [
          {
            ...baseStage,
            units: [
              makeUnit('u1', 'U1', 100, 5, {
                pm: { intervalHours: 100, durationHours: 0, startOffsetHours: 10 },
              }),
            ],
          },
        ],
      },
      {
        ...validBase,
        stages: [
          {
            ...baseStage,
            units: [
              makeUnit('u1', 'U1', 100, 5, {
                pm: { intervalHours: 100, durationHours: 10, startOffsetHours: -1 },
              }),
            ],
          },
        ],
      },
      {
        ...validBase,
        horizonHours: 87_600,
        stages: [
          {
            ...baseStage,
            units: [
              makeUnit('u1', 'U1', 100, 5, {
                pm: { intervalHours: 1e-12, durationHours: 5e-13, startOffsetHours: 0 },
              }),
            ],
          },
        ],
      },
    ];

    for (const badConfig of invalidCases) {
      expect(() => runMonteCarloSimulation(badConfig)).toThrow(DomainValidationError);
    }
  });

  it('handles extreme Weibull shape boundaries (beta=0.2 and beta=20) without NaN, Infinity, or -0', () => {
    const config: SimulationConfig = {
      horizonHours: 2000,
      iterations: 25,
      seed: 404,
      flowUnit: 't/d',
      plantDesignRate: null,
      stages: [
        {
          id: 's-weibull-bounds',
          name: 'Weibull Extremes',
          redundancy: 'parallel',
          requiredUnits: 1,
          degradedCredit: false,
          units: [
            makeUnit('u-infant', 'Infant Mortality', 100, 12, {
              failureDist: { type: 'weibull', beta: 0.2, etaHours: 500 },
              repairDist: { type: 'fixed', mttrHours: 12 },
            }),
            makeUnit('u-wear', 'Sharp Wearout', 100, 12, {
              failureDist: { type: 'weibull', beta: 20, etaHours: 1200 },
              repairDist: { type: 'exponential', mttrHours: 12 },
            }),
          ],
        },
      ],
    };

    const result = runMonteCarloSimulation(config);
    assertResultInvariants(result, config.iterations);
  });

  it('defers PM cleanly during UNPLANNED_DOWN without phantom UP/DOWN system trip count', () => {
    // Unit fails quickly (MTTF=2) with fixed repair (MTTR=80) across a 120h horizon.
    // A single PM slot at startOffsetHours=50 (interval=100, duration=15) falls due while in UNPLANNED_DOWN.
    // Direct transition UNPLANNED_DOWN -> PLANNED_DOWN must occur at repair completion without flipping UP in between,
    // so system trips remain strictly less than (unit failures + unit PMs).
    const config: SimulationConfig = {
      horizonHours: 120,
      iterations: 50,
      seed: 707,
      flowUnit: 'MMscfd',
      plantDesignRate: null,
      stages: [
        {
          id: 's-defer',
          name: 'Deferral Series',
          redundancy: 'series',
          requiredUnits: 1,
          degradedCredit: false,
          units: [
            makeUnit('u-1', 'Long Repair Unit', 2, 80, {
              failureDist: { type: 'exponential', mttfHours: 2 },
              repairDist: { type: 'fixed', mttrHours: 80 },
              pm: { intervalHours: 100, durationHours: 15, startOffsetHours: 50 },
            }),
          ],
        },
      ],
    };

    const result = runMonteCarloSimulation(config);
    assertResultInvariants(result, config.iterations);

    const unit = result.unitMetrics[0];
    if (!unit) {
      throw new Error('Expected unit metric');
    }
    expect(unit.meanPlannedMaintenanceCount).toBeCloseTo(1, 2);
    expect(unit.meanPlannedDowntimeHours).toBeGreaterThan(0);
    expect(unit.meanUnplannedDowntimeHours).toBeGreaterThan(0);
    expect(result.summary.meanFailureCount).toBeLessThan(
      unit.meanFailureCount + unit.meanPlannedMaintenanceCount
    );
    expect(result.summary.meanFailureCount).toBeCloseTo(unit.meanFailureCount, 12);
  });

  it('handles startOffsetHours = 0 boundary cleanly on iteration start', () => {
    const config: SimulationConfig = {
      horizonHours: 200,
      iterations: 1,
      seed: 1,
      flowUnit: '%',
      plantDesignRate: null,
      stages: [
        {
          id: 's-offset0',
          name: 'Immediate PM',
          redundancy: 'series',
          requiredUnits: 1,
          degradedCredit: false,
          units: [
            makeUnit('u-1', 'Immediate PM Unit', 10_000, 10, {
              capacity: 100,
              pm: { intervalHours: 100, durationHours: 10, startOffsetHours: 0 },
            }),
          ],
        },
      ],
    };

    const result = runMonteCarloSimulation(config);
    assertResultInvariants(result, 1);
    expect(result.unitMetrics[0]?.meanPlannedMaintenanceCount).toBeGreaterThanOrEqual(2);
    expect(result.summary.meanPlannedDowntimeHours).toBeGreaterThanOrEqual(20);
  });

  it('handles zero-MTTR + PM interaction cleanly without negative downtime or missed PM', () => {
    const config: SimulationConfig = {
      horizonHours: 500,
      iterations: 20,
      seed: 99,
      flowUnit: 'MMscfd',
      plantDesignRate: null,
      stages: [
        {
          id: 's-zpm',
          name: 'Zero MTTR With PM',
          redundancy: 'series',
          requiredUnits: 1,
          degradedCredit: false,
          units: [
            makeUnit('u-1', 'Instant Repair + PM', 50, 0, {
              pm: { intervalHours: 100, durationHours: 10, startOffsetHours: 0 },
            }),
          ],
        },
      ],
    };

    const result = runMonteCarloSimulation(config);
    assertResultInvariants(result, config.iterations);
    expect(result.summary.meanUnplannedDowntimeHours).toBe(0);
    expect(result.summary.meanPlannedDowntimeHours).toBeGreaterThan(0);
    expect(result.summary.meanDowntimeHours).toBe(result.summary.meanPlannedDowntimeHours);
    expect(result.unitMetrics[0]?.meanPlannedMaintenanceCount).toBe(5);
  });

  it('enforces plantDesignRate capping vs shortfall invariants and bottleneckShare accounting', () => {
    // Case A: plantDesignRate (80) < maxBottleneck (120), zero downtime -> 100% production availability, 0 bottleneckShare
    const cappedZeroDown = runMonteCarloSimulation({
      horizonHours: 100,
      iterations: 5,
      seed: 1,
      flowUnit: 'MMscfd',
      plantDesignRate: 80,
      stages: [
        {
          id: 's-1',
          name: 'Stage 1',
          redundancy: 'series',
          requiredUnits: 1,
          degradedCredit: false,
          units: [makeUnit('u-1', 'U1', 10_000, 0, { capacity: 120 })],
        },
      ],
    });
    assertResultInvariants(cappedZeroDown, 5);
    expect(cappedZeroDown.summary.targetRate).toBe(80);
    expect(cappedZeroDown.summary.meanDeliveredCapacity).toBe(80);
    expect(cappedZeroDown.summary.meanLostCapacity).toBe(0);
    expect(cappedZeroDown.summary.meanProductionAvailability).toBe(1);
    expect(cappedZeroDown.stageMetrics[0]?.bottleneckShare).toBe(0);

    // Case B: plantDesignRate (150) > maxBottleneck (100), zero downtime -> shortfall of 50, bottleneckShare = 1
    const shortfall = runMonteCarloSimulation({
      horizonHours: 100,
      iterations: 5,
      seed: 1,
      flowUnit: 'MMscfd',
      plantDesignRate: 150,
      stages: [
        {
          id: 's-big',
          name: 'Big Stage',
          redundancy: 'series',
          requiredUnits: 1,
          degradedCredit: false,
          units: [makeUnit('u-1', 'U1', 10_000, 0, { capacity: 200 })],
        },
        {
          id: 's-small',
          name: 'Small Bottleneck Stage',
          redundancy: 'series',
          requiredUnits: 1,
          degradedCredit: false,
          units: [makeUnit('u-2', 'U2', 10_000, 0, { capacity: 100 })],
        },
      ],
    });
    assertResultInvariants(shortfall, 5);
    expect(shortfall.summary.targetRate).toBe(150);
    expect(shortfall.summary.meanDeliveredCapacity).toBeCloseTo(100, 12);
    expect(shortfall.summary.meanLostCapacity).toBeCloseTo(50, 12);
    expect(shortfall.summary.meanProductionAvailability).toBeCloseTo(100 / 150, 12);
    expect(shortfall.stageMetrics[0]?.bottleneckShare).toBe(0);
    expect(shortfall.stageMetrics[1]?.bottleneckShare).toBe(1);
  });

  it('normalizes -0 across gamma reflection, zero-capacity/zero-downtime states, and summary metrics', () => {
    expect(gamma(0.5)).toBeCloseTo(Math.sqrt(Math.PI), 12);
    expect(gamma(0.1)).toBeGreaterThan(0);

    const result = runMonteCarloSimulation({
      horizonHours: 100,
      iterations: 1,
      seed: -0,
      flowUnit: 'MMscfd',
      plantDesignRate: null,
      stages: [
        {
          id: 's-1',
          name: 'Clean Stage',
          redundancy: 'series',
          requiredUnits: 1,
          degradedCredit: false,
          units: [makeUnit('u-1', 'Ideal', 10_000, -0, { capacity: 100 })],
        },
      ],
    });
    expect(Object.is(result.seed, 0)).toBe(true);
    expect(Object.is(result.unitMetrics[0]?.mttrHours, 0)).toBe(true);
    assertResultInvariants(result, 1);
  });
});
