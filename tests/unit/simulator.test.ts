import { describe, expect, it } from 'vitest';
import {
  runMonteCarloSimulation,
  SimulationBudgetError,
  type SimulationConfig,
} from '../../src/domain/index.js';
import { calculateAnalyticalAvailability } from '../../src/domain/analytical.js';
import baselineFixture from '../fixtures/simulation-baseline.json' with { type: 'json' };

function makeSeriesConfig(seed: number): SimulationConfig {
  return {
    horizonHours: 8760,
    iterations: 200,
    seed,
    stages: [
      {
        id: 'stage-1',
        name: 'Series Compression',
        redundancy: 'series',
        requiredUnits: 2,
        degradedCredit: false,
        units: [
          { id: 'u-1', name: 'Comp A', mttfHours: 200, mttrHours: 20 },
          { id: 'u-2', name: 'Comp B', mttfHours: 300, mttrHours: 15 },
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
      stages: [
        {
          id: 's-zero',
          name: 'Zero MTTR Stage',
          redundancy: 'series',
          requiredUnits: 2,
          degradedCredit: false,
          units: [
            { id: 'u-1', name: 'U1', mttfHours: 100, mttrHours: 0 },
            { id: 'u-2', name: 'U2', mttfHours: 200, mttrHours: 0 },
          ],
        },
      ],
    };

    const result = runMonteCarloSimulation(config);

    expect(result.analyticalSystemAvailability).toBe(1);
    expect(result.summary.meanOperationalAvailability).toBe(1);
    expect(result.summary.meanProductionAvailability).toBe(1);
    expect(result.summary.meanDowntimeHours).toBe(0);
    expect(result.summary.meanLostProductionHours).toBe(0);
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
        stages: [
          {
            id: 's-series',
            name: 'Series',
            redundancy: 'series',
            requiredUnits: 2,
            degradedCredit: false,
            units: [
              { id: 'u-1', name: 'U1', mttfHours: 100, mttrHours: 10 },
              { id: 'u-2', name: 'U2', mttfHours: 150, mttrHours: 15 },
            ],
          },
        ],
      },
      {
        horizonHours: 8760,
        iterations: 500,
        seed: 22,
        stages: [
          {
            id: 's-parallel',
            name: 'Parallel',
            redundancy: 'parallel',
            requiredUnits: 1,
            degradedCredit: false,
            units: [
              { id: 'u-1', name: 'U1', mttfHours: 100, mttrHours: 20 },
              { id: 'u-2', name: 'U2', mttfHours: 120, mttrHours: 20 },
            ],
          },
        ],
      },
      {
        horizonHours: 8760,
        iterations: 500,
        seed: 33,
        stages: [
          {
            id: 's-koon',
            name: '2oo3',
            redundancy: 'k-out-of-n',
            requiredUnits: 2,
            degradedCredit: false,
            units: [
              { id: 'u-1', name: 'U1', mttfHours: 100, mttrHours: 15 },
              { id: 'u-2', name: 'U2', mttfHours: 100, mttrHours: 15 },
              { id: 'u-3', name: 'U3', mttfHours: 100, mttrHours: 15 },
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
      stages: [
        {
          id: 's-degraded',
          name: 'Degraded 2oo3',
          redundancy: 'k-out-of-n',
          requiredUnits: 2,
          degradedCredit: true,
          units: [
            { id: 'u-1', name: 'U1', mttfHours: 100, mttrHours: 25 },
            { id: 'u-2', name: 'U2', mttfHours: 100, mttrHours: 25 },
            { id: 'u-3', name: 'U3', mttfHours: 100, mttrHours: 25 },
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
      stages: [
        {
          id: 's-1',
          name: 'Single Stage',
          redundancy: 'series',
          requiredUnits: 1,
          degradedCredit: false,
          units: [{ id: 'u-1', name: 'U1', mttfHours: 100, mttrHours: 10 }],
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
      stages: [
        {
          id: 's-heavy',
          name: 'Heavy Stage',
          redundancy: 'series',
          requiredUnits: 1,
          degradedCredit: false,
          units: [{ id: 'u-1', name: 'Fast Fail', mttfHours: 1, mttrHours: 1 }],
        },
      ],
    };

    expect(() => runMonteCarloSimulation(heavyConfig)).toThrow(SimulationBudgetError);
  });

  it('matches deterministic baseline fixture tests/fixtures/simulation-baseline.json', () => {
    const config = baselineFixture.config as SimulationConfig;
    const expected = baselineFixture.expected;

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
    expect(result.summary.p10Availability).toBeCloseTo(expected.summary.p10Availability, 12);
    expect(result.summary.p50Availability).toBeCloseTo(expected.summary.p50Availability, 12);
    expect(result.summary.p90Availability).toBeCloseTo(expected.summary.p90Availability, 12);
    expect(result.summary.p10Availability).toBeLessThan(result.summary.p50Availability);
    expect(result.summary.p50Availability).toBeLessThan(result.summary.p90Availability);
    expect(result.summary.stdDevAvailability).toBeGreaterThan(0);
    expect(result.summary.stdDevAvailability).toBeCloseTo(
      expected.summary.stdDevAvailability,
      12
    );
    expect(result.summary.meanDowntimeHours).toBeCloseTo(expected.summary.meanDowntimeHours, 10);
    expect(result.summary.meanFailureCount).toBeCloseTo(expected.summary.meanFailureCount, 12);
    expect(result.summary.meanFailureCount).toBeGreaterThan(0);
    expect(result.summary.meanLostProductionHours).toBeCloseTo(
      expected.summary.meanLostProductionHours,
      10
    );

    expect(result.unitMetrics).toHaveLength(expected.unitMetrics.length);
    for (let i = 0; i < expected.unitMetrics.length; i += 1) {
      const actualUnit = result.unitMetrics[i];
      const expectedUnit = expected.unitMetrics[i];
      if (!actualUnit || !expectedUnit) {
        throw new Error('Expected unit metric entry');
      }
      expect(actualUnit.stageId).toBe(expectedUnit.stageId);
      expect(actualUnit.stageName).toBe(expectedUnit.stageName);
      expect(actualUnit.unitId).toBe(expectedUnit.unitId);
      expect(actualUnit.unitName).toBe(expectedUnit.unitName);
      expect(actualUnit.meanAvailability).toBeCloseTo(expectedUnit.meanAvailability, 12);
      expect(actualUnit.meanDowntimeHours).toBeCloseTo(expectedUnit.meanDowntimeHours, 10);
      expect(actualUnit.meanFailureCount).toBeCloseTo(expectedUnit.meanFailureCount, 12);
      expect(actualUnit.meanFailureCount).toBeGreaterThan(0);
      expect(actualUnit.criticalityIndex).toBeCloseTo(expectedUnit.criticalityIndex, 12);
      expect(actualUnit.criticalityIndex).toBeGreaterThan(0);
    }

    expect(result.histogram).toHaveLength(expected.histogram.length);
    for (let i = 0; i < expected.histogram.length; i += 1) {
      const actualBin = result.histogram[i];
      const expectedBin = expected.histogram[i];
      if (!actualBin || !expectedBin) {
        throw new Error('Expected histogram bin');
      }
      expect(actualBin.rangeStart).toBeCloseTo(expectedBin.rangeStart, 12);
      expect(actualBin.rangeEnd).toBeCloseTo(expectedBin.rangeEnd, 12);
      expect(actualBin.count).toBe(expectedBin.count);
    }
  });
});
