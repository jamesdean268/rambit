import { describe, expect, it } from 'vitest';
import {
  EQUIPMENT_METADATA,
  EQUIPMENT_TYPES,
  isEquipmentType,
  runMonteCarloSimulation,
  SimulationBudgetError,
  type SimulationConfig,
  type UnitConfig,
} from '../../src/domain/index.js';
import { calculateAnalyticalAvailability } from '../../src/domain/analytical.js';
import baselineFixture from '../fixtures/simulation-baseline.json' with { type: 'json' };
import weibullPmFixture from '../fixtures/simulation-weibull-pm.json' with { type: 'json' };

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

function makeSeriesConfig(seed: number): SimulationConfig {
  return {
    horizonHours: 8760,
    iterations: 200,
    seed,
    flowUnit: 'MMscfd',
    plantDesignRate: null,
    stages: [
      {
        id: 'stage-1',
        name: 'Series Compression',
        redundancy: 'series',
        requiredUnits: 2,
        degradedCredit: false,
        units: [
          makeUnit('u-1', 'Comp A', 200, 20),
          makeUnit('u-2', 'Comp B', 300, 15),
        ],
      },
    ],
  };
}

describe('Monte Carlo discrete-event simulator', () => {
  it('replays deterministically for identical seeds and differs for distinct seeds', () => {
    const resultA = runMonteCarloSimulation(makeSeriesConfig(101));
    const resultB = runMonteCarloSimulation(makeSeriesConfig(101));
    const resultC = runMonteCarloSimulation(makeSeriesConfig(202));

    expect(resultA).toEqual(resultB);
    expect(resultA.summary).not.toEqual(resultC.summary);
  });

  it('produces 100% availability and zero downtime/criticality for zero-MTTR units', () => {
    const config: SimulationConfig = {
      horizonHours: 1000,
      iterations: 25,
      seed: 77,
      flowUnit: 'MMscfd',
      plantDesignRate: null,
      stages: [
        {
          id: 's-zero',
          name: 'Zero MTTR Stage',
          redundancy: 'series',
          requiredUnits: 2,
          degradedCredit: false,
          units: [
            makeUnit('u-1', 'U1', 100, 0),
            makeUnit('u-2', 'U2', 200, 0),
          ],
        },
      ],
    };

    const result = runMonteCarloSimulation(config);

    expect(result.analyticalSystemAvailability).toBe(1);
    expect(result.summary.meanOperationalAvailability).toBe(1);
    expect(result.summary.meanProductionAvailability).toBe(1);
    expect(result.summary.meanDowntimeHours).toBe(0);
    expect(result.summary.meanPlannedDowntimeHours).toBe(0);
    expect(result.summary.meanUnplannedDowntimeHours).toBe(0);
    expect(result.summary.meanLostProductionHours).toBe(0);
    expect(result.summary.meanLostCapacity).toBe(0);
    expect(result.summary.stdDevAvailability).toBe(0);
    for (const metric of result.unitMetrics) {
      expect(metric.meanAvailability).toBe(1);
      expect(metric.meanDowntimeHours).toBe(0);
      expect(metric.criticalityIndex).toBe(0);
      expect(metric.meanFailureCount).toBeGreaterThanOrEqual(0);
    }
  });

  it('converges toward analytical RBD availability for series, parallel, and k-out-of-n topologies', () => {
    const topologies: SimulationConfig[] = [
      {
        horizonHours: 8760,
        iterations: 500,
        seed: 11,
        flowUnit: 'MMscfd',
        plantDesignRate: null,
        stages: [
          {
            id: 's-series',
            name: 'Series',
            redundancy: 'series',
            requiredUnits: 2,
            degradedCredit: false,
            units: [
              makeUnit('u-1', 'U1', 100, 10),
              makeUnit('u-2', 'U2', 150, 15),
            ],
          },
        ],
      },
      {
        horizonHours: 8760,
        iterations: 500,
        seed: 22,
        flowUnit: 'MMscfd',
        plantDesignRate: null,
        stages: [
          {
            id: 's-parallel',
            name: 'Parallel',
            redundancy: 'parallel',
            requiredUnits: 1,
            degradedCredit: false,
            units: [
              makeUnit('u-1', 'U1', 100, 20),
              makeUnit('u-2', 'U2', 120, 20),
            ],
          },
        ],
      },
      {
        horizonHours: 8760,
        iterations: 500,
        seed: 33,
        flowUnit: 'MMscfd',
        plantDesignRate: null,
        stages: [
          {
            id: 's-koon',
            name: '2oo3',
            redundancy: 'k-out-of-n',
            requiredUnits: 2,
            degradedCredit: false,
            units: [
              makeUnit('u-1', 'U1', 100, 15),
              makeUnit('u-2', 'U2', 100, 15),
              makeUnit('u-3', 'U3', 100, 15),
            ],
          },
        ],
      },
    ];

    for (const config of topologies) {
      const result = runMonteCarloSimulation(config);
      const analytical = calculateAnalyticalAvailability(config.stages);
      expect(result.analyticalSystemAvailability).toBeCloseTo(analytical, 12);
      expect(
        Math.abs(result.summary.meanOperationalAvailability - analytical)
      ).toBeLessThan(0.015);
    }
  });

  it('yields strictly higher production availability than operational availability when k-out-of-n degradedCredit is true', () => {
    const config: SimulationConfig = {
      horizonHours: 2000,
      iterations: 200,
      seed: 99,
      flowUnit: 'MMscfd',
      plantDesignRate: 120,
      stages: [
        {
          id: 's-degraded',
          name: 'Degraded 2oo3',
          redundancy: 'k-out-of-n',
          requiredUnits: 2,
          degradedCredit: true,
          units: [
            makeUnit('u-1', 'U1', 100, 25),
            makeUnit('u-2', 'U2', 100, 25),
            makeUnit('u-3', 'U3', 100, 25),
          ],
        },
      ],
    };

    const result = runMonteCarloSimulation(config);

    expect(result.summary.meanProductionAvailability).toBeGreaterThan(
      result.summary.meanOperationalAvailability
    );
    expect(result.summary.meanLostProductionHours).toBeCloseTo(
      (1 - result.summary.meanProductionAvailability) * config.horizonHours,
      10
    );
  });

  it('handles iterations=1 cleanly with stdDevAvailability=0 and finite equal percentiles', () => {
    const config: SimulationConfig = {
      horizonHours: 1000,
      iterations: 1,
      seed: 55,
      flowUnit: 'MMscfd',
      plantDesignRate: null,
      stages: [
        {
          id: 's-1',
          name: 'Single Stage',
          redundancy: 'series',
          requiredUnits: 1,
          degradedCredit: false,
          units: [makeUnit('u-1', 'U1', 100, 10)],
        },
      ],
    };

    const result = runMonteCarloSimulation(config);

    expect(result.summary.stdDevAvailability).toBe(0);
    expect(Number.isFinite(result.summary.p10Availability)).toBe(true);
    expect(Number.isFinite(result.summary.p50Availability)).toBe(true);
    expect(Number.isFinite(result.summary.p90Availability)).toBe(true);
    expect(result.summary.p10Availability).toBeCloseTo(result.summary.p50Availability, 12);
    expect(result.summary.p50Availability).toBeCloseTo(result.summary.p90Availability, 12);
  });

  it('produces a 10-bin histogram summing to iterations with monotonic bounds', () => {
    const config = makeSeriesConfig(777);
    const result = runMonteCarloSimulation(config);

    expect(result.histogram).toHaveLength(10);
    let totalCount = 0;
    for (let i = 0; i < result.histogram.length; i += 1) {
      const bin = result.histogram[i];
      if (!bin) {
        throw new Error('Expected histogram bin');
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
          throw new Error('Expected previous histogram bin');
        }
        expect(bin.rangeStart).toBeCloseTo(prev.rangeEnd, 12);
      }
    }
    expect(totalCount).toBe(config.iterations);
  });

  it('throws SimulationBudgetError when total events exceed MAX_TOTAL_EVENTS', () => {
    const heavyConfig: SimulationConfig = {
      horizonHours: 87600,
      iterations: 100,
      seed: 1,
      flowUnit: 'MMscfd',
      plantDesignRate: null,
      stages: [
        {
          id: 's-heavy',
          name: 'Heavy Stage',
          redundancy: 'series',
          requiredUnits: 1,
          degradedCredit: false,
          units: [makeUnit('u-1', 'Fast Fail', 1, 1)],
        },
      ],
    };

    expect(() => runMonteCarloSimulation(heavyConfig)).toThrow(SimulationBudgetError);
  });

  it('exposes all 8 oil & gas equipment types with valid default metadata', () => {
    expect(EQUIPMENT_TYPES).toEqual([
      'wellhead',
      'separator',
      'compressor',
      'pump',
      'cooler',
      'valve',
      'vessel',
      'driver',
    ]);
    for (const eq of EQUIPMENT_TYPES) {
      expect(isEquipmentType(eq)).toBe(true);
      const meta = EQUIPMENT_METADATA[eq];
      expect(meta.type).toBe(eq);
      expect(meta.defaultMttfHours).toBeGreaterThan(0);
      expect(meta.defaultMttrHours).toBeGreaterThanOrEqual(0);
      expect(meta.defaultCapacity).toBeGreaterThan(0);
    }
    expect(isEquipmentType('unknown')).toBe(false);
    expect(isEquipmentType('toString')).toBe(false);
  });

  it('enforces plantDesignRate bottleneck capping and stage bottleneckShare accounting', () => {
    const config: SimulationConfig = {
      horizonHours: 1000,
      iterations: 50,
      seed: 314,
      flowUnit: 'MMscfd',
      plantDesignRate: 120,
      stages: [
        {
          id: 's-gather',
          name: 'Gathering 2oo3',
          redundancy: 'k-out-of-n',
          requiredUnits: 2,
          degradedCredit: true,
          units: [
            makeUnit('u-g1', 'WH 1', 200, 20, { equipmentType: 'wellhead', capacity: 60 }),
            makeUnit('u-g2', 'WH 2', 200, 20, { equipmentType: 'wellhead', capacity: 60 }),
            makeUnit('u-g3', 'WH 3', 200, 20, { equipmentType: 'wellhead', capacity: 60 }),
          ],
        },
        {
          id: 's-sep',
          name: 'Separator Parallel',
          redundancy: 'parallel',
          requiredUnits: 1,
          degradedCredit: false,
          units: [
            makeUnit('u-s1', 'Sep 1', 1000, 10, { equipmentType: 'separator', capacity: 120 }),
            makeUnit('u-s2', 'Sep 2', 1000, 10, { equipmentType: 'separator', capacity: 120 }),
          ],
        },
      ],
    };

    const result = runMonteCarloSimulation(config);
    expect(result.summary.flowUnit).toBe('MMscfd');
    expect(result.summary.plantDesignRate).toBe(120);
    expect(result.summary.targetRate).toBe(120);
    expect(result.summary.meanDeliveredCapacity).toBeLessThanOrEqual(120);
    expect(result.summary.meanLostCapacity).toBeCloseTo(
      120 - result.summary.meanDeliveredCapacity,
      12
    );

    expect(result.stageMetrics).toHaveLength(2);
    const gatherStage = result.stageMetrics[0];
    const sepStage = result.stageMetrics[1];
    expect(gatherStage?.nominalCapacity).toBe(180);
    expect(sepStage?.nominalCapacity).toBe(240);
    expect(gatherStage?.bottleneckShare).toBeGreaterThan(0);
    expect(gatherStage?.meanDeliveredCapacity).toBeLessThanOrEqual(180);
  });

  it('supports heterogeneous unit capacities with degradedCredit in k-out-of-n stages', () => {
    const config: SimulationConfig = {
      horizonHours: 500,
      iterations: 20,
      seed: 42,
      flowUnit: 'bbl/d',
      plantDesignRate: 180,
      stages: [
        {
          id: 's-het',
          name: 'Heterogeneous Pumps',
          redundancy: 'k-out-of-n',
          requiredUnits: 2,
          degradedCredit: true,
          units: [
            makeUnit('u-1', 'Small Pump', 100, 20, { equipmentType: 'pump', capacity: 40 }),
            makeUnit('u-2', 'Med Pump', 100, 20, { equipmentType: 'pump', capacity: 60 }),
            makeUnit('u-3', 'Large Pump', 100, 20, { equipmentType: 'pump', capacity: 80 }),
          ],
        },
      ],
    };

    const result = runMonteCarloSimulation(config);
    expect(result.summary.flowUnit).toBe('bbl/d');
    expect(result.summary.targetRate).toBe(180);
    expect(result.stageMetrics[0]?.nominalCapacity).toBe(180);
    expect(result.summary.meanDeliveredCapacity).toBeGreaterThan(0);
    expect(result.summary.meanDeliveredCapacity).toBeLessThan(180);
    expect(result.unitMetrics.map((u) => u.capacity)).toEqual([40, 60, 80]);
  });

  it('resets Weibull wear-out clock on Planned Maintenance (as-good-as-new) and splits Planned vs Unplanned downtime', () => {
    const baseUnit: UnitConfig = {
      id: 'u-comp',
      name: 'Wear-out Compressor',
      equipmentType: 'compressor',
      capacity: 100,
      failureDist: { type: 'weibull', beta: 4, etaHours: 1000 },
      repairDist: { type: 'fixed', mttrHours: 24 },
      pm: null,
    };

    const noPmResult = runMonteCarloSimulation({
      horizonHours: 8760,
      iterations: 200,
      seed: 808,
      flowUnit: 'MMscfd',
      plantDesignRate: null,
      stages: [
        {
          id: 's-1',
          name: 'Compression',
          redundancy: 'series',
          requiredUnits: 1,
          degradedCredit: false,
          units: [baseUnit],
        },
      ],
    });

    const withPmResult = runMonteCarloSimulation({
      horizonHours: 8760,
      iterations: 200,
      seed: 808,
      flowUnit: 'MMscfd',
      plantDesignRate: null,
      stages: [
        {
          id: 's-1',
          name: 'Compression',
          redundancy: 'series',
          requiredUnits: 1,
          degradedCredit: false,
          units: [
            {
              ...baseUnit,
              pm: { intervalHours: 600, durationHours: 8, startOffsetHours: 600 },
            },
          ],
        },
      ],
    });

    // Frequent PM before beta=4 wear-out knee sharply reduces unplanned failures
    expect(withPmResult.unitMetrics[0]?.meanFailureCount ?? 999).toBeLessThan(
      (noPmResult.unitMetrics[0]?.meanFailureCount ?? 0) * 0.6
    );
    expect(withPmResult.unitMetrics[0]?.meanPlannedMaintenanceCount).toBeGreaterThan(10);
    expect(withPmResult.summary.meanPlannedDowntimeHours).toBeGreaterThan(0);
    expect(
      withPmResult.summary.meanPlannedDowntimeHours +
        withPmResult.summary.meanUnplannedDowntimeHours
    ).toBe(withPmResult.summary.meanDowntimeHours);
  });

  it('matches deterministic baseline fixture tests/fixtures/simulation-baseline.json', () => {
    const config = baselineFixture.config as SimulationConfig;
    const expected = baselineFixture.expected as unknown as ReturnType<typeof runMonteCarloSimulation>;

    const result = runMonteCarloSimulation(config);

    expect(result.seed).toBe(expected.seed);
    expect(result.horizonHours).toBe(expected.horizonHours);
    expect(result.iterations).toBe(expected.iterations);
    expect(result.analyticalSystemAvailability).toBeCloseTo(
      expected.analyticalSystemAvailability,
      12
    );
    expect(result.summary.meanOperationalAvailability).toBeCloseTo(
      expected.summary.meanOperationalAvailability,
      12
    );
    expect(result.summary.meanProductionAvailability).toBeCloseTo(
      expected.summary.meanProductionAvailability,
      12
    );
    expect(result.summary.meanProductionAvailability).toBeGreaterThan(
      result.summary.meanOperationalAvailability
    );
    expect(result.summary.meanDeliveredCapacity).toBeCloseTo(
      expected.summary.meanDeliveredCapacity,
      10
    );
    expect(result.summary.meanLostCapacity).toBeCloseTo(expected.summary.meanLostCapacity, 10);
    expect(result.summary.p10Availability).toBeCloseTo(expected.summary.p10Availability, 12);
    expect(result.summary.p50Availability).toBeCloseTo(expected.summary.p50Availability, 12);
    expect(result.summary.p90Availability).toBeCloseTo(expected.summary.p90Availability, 12);
    expect(result.summary.stdDevAvailability).toBeCloseTo(expected.summary.stdDevAvailability, 12);
    expect(result.summary.meanDowntimeHours).toBeCloseTo(expected.summary.meanDowntimeHours, 10);
    expect(result.summary.meanPlannedDowntimeHours).toBe(0);
    expect(result.summary.meanUnplannedDowntimeHours).toBeCloseTo(
      expected.summary.meanUnplannedDowntimeHours,
      10
    );
    expect(result.summary.meanFailureCount).toBeCloseTo(expected.summary.meanFailureCount, 12);
    expect(result.summary.meanLostProductionHours).toBeCloseTo(
      expected.summary.meanLostProductionHours,
      10
    );
    expectDeepClose(result.stageMetrics, expected.stageMetrics, 10, 'stageMetrics');
    expect(result.unitMetrics).toHaveLength(expected.unitMetrics.length);
    for (let i = 0; i < expected.unitMetrics.length; i += 1) {
      const actualUnit = result.unitMetrics[i];
      const expectedUnit = expected.unitMetrics[i];
      if (!actualUnit || !expectedUnit) {
        throw new Error('Expected unit metric entry');
      }
      expect(actualUnit.stageId).toBe(expectedUnit.stageId);
      expect(actualUnit.unitId).toBe(expectedUnit.unitId);
      expect(actualUnit.equipmentType).toBe(expectedUnit.equipmentType);
      expect(actualUnit.capacity).toBe(expectedUnit.capacity);
      expect(actualUnit.meanAvailability).toBeCloseTo(expectedUnit.meanAvailability, 12);
      expect(actualUnit.meanDowntimeHours).toBeCloseTo(expectedUnit.meanDowntimeHours, 10);
      expect(actualUnit.criticalityIndex).toBeCloseTo(expectedUnit.criticalityIndex, 12);
    }
    expect(result.histogram).toHaveLength(expected.histogram.length);
  });

  it('matches deterministic Weibull + PM + capacity golden fixture tests/fixtures/simulation-weibull-pm.json', () => {
    const config = weibullPmFixture.config as SimulationConfig;
    const expected = weibullPmFixture.expected;
    expect(expected).not.toBeNull();

    const result = runMonteCarloSimulation(config);
    expectDeepClose(result, expected, 10, 'weibullPmFixture.expected');
  });
});
