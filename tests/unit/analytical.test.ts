import { describe, expect, it } from 'vitest';
import {
  calculateAnalyticalAvailability,
  calculateStageAnalyticalAvailability,
  calculateUnitAnalyticalAvailability,
} from '../../src/domain/analytical.js';
import {
  DomainValidationError,
  type StageConfig,
  type UnitConfig,
} from '../../src/domain/types.js';

describe('Analytical RBD availability', () => {
  it('computes single unit steady-state availability as MTTF / (MTTF + MTTR)', () => {
    const unit: UnitConfig = {
      id: 'u-1',
      name: 'Pump A',
      mttfHours: 900,
      mttrHours: 100,
    };

    expect(calculateUnitAnalyticalAvailability(unit)).toBeCloseTo(0.9, 12);
  });

  it('returns 1.0 for a zero-MTTR unit', () => {
    const unit: UnitConfig = {
      id: 'u-zero',
      name: 'Ideal Valve',
      mttfHours: 500,
      mttrHours: 0,
    };

    expect(calculateUnitAnalyticalAvailability(unit)).toBe(1);
  });

  it('computes 2-unit series availability as A1 * A2', () => {
    const stage: StageConfig = {
      id: 's-series',
      name: 'Series Stage',
      redundancy: 'series',
      requiredUnits: 2,
      degradedCredit: false,
      units: [
        { id: 'u-1', name: 'Unit 1', mttfHours: 900, mttrHours: 100 }, // 0.9
        { id: 'u-2', name: 'Unit 2', mttfHours: 800, mttrHours: 200 }, // 0.8
      ],
    };

    expect(calculateStageAnalyticalAvailability(stage)).toBeCloseTo(0.9 * 0.8, 12);
  });

  it('computes 2-unit parallel availability as 1 - (1 - A1) * (1 - A2)', () => {
    const stage: StageConfig = {
      id: 's-parallel',
      name: 'Parallel Stage',
      redundancy: 'parallel',
      requiredUnits: 1,
      degradedCredit: false,
      units: [
        { id: 'u-1', name: 'Unit 1', mttfHours: 900, mttrHours: 100 }, // 0.9
        { id: 'u-2', name: 'Unit 2', mttfHours: 800, mttrHours: 200 }, // 0.8
      ],
    };

    const expected = 1 - (1 - 0.9) * (1 - 0.8);
    expect(calculateStageAnalyticalAvailability(stage)).toBeCloseTo(expected, 12);
  });

  it('computes 2-out-of-3 symmetric availability accurately via DP', () => {
    const a = 0.9;
    const stage: StageConfig = {
      id: 's-koon-sym',
      name: '2oo3 Symmetric',
      redundancy: 'k-out-of-n',
      requiredUnits: 2,
      degradedCredit: false,
      units: [
        { id: 'u-1', name: 'Unit 1', mttfHours: 900, mttrHours: 100 },
        { id: 'u-2', name: 'Unit 2', mttfHours: 900, mttrHours: 100 },
        { id: 'u-3', name: 'Unit 3', mttfHours: 900, mttrHours: 100 },
      ],
    };

    const expected = 3 * a * a * (1 - a) + a * a * a;
    expect(calculateStageAnalyticalAvailability(stage)).toBeCloseTo(expected, 12);
  });

  it('computes 2-out-of-3 asymmetric availability accurately via DP', () => {
    const a1 = 0.9;
    const a2 = 0.8;
    const a3 = 0.75;
    const stage: StageConfig = {
      id: 's-koon-asym',
      name: '2oo3 Asymmetric',
      redundancy: 'k-out-of-n',
      requiredUnits: 2,
      degradedCredit: false,
      units: [
        { id: 'u-1', name: 'Unit 1', mttfHours: 900, mttrHours: 100 },
        { id: 'u-2', name: 'Unit 2', mttfHours: 800, mttrHours: 200 },
        { id: 'u-3', name: 'Unit 3', mttfHours: 300, mttrHours: 100 },
      ],
    };

    const expected =
      a1 * a2 * (1 - a3) +
      a1 * (1 - a2) * a3 +
      (1 - a1) * a2 * a3 +
      a1 * a2 * a3;

    expect(calculateStageAnalyticalAvailability(stage)).toBeCloseTo(expected, 12);
  });

  it('computes multi-stage system availability as the product of stage availabilities', () => {
    const stages: readonly StageConfig[] = [
      {
        id: 's-1',
        name: 'Stage 1',
        redundancy: 'series',
        requiredUnits: 1,
        degradedCredit: false,
        units: [{ id: 'u-1', name: 'U1', mttfHours: 950, mttrHours: 50 }], // 0.95
      },
      {
        id: 's-2',
        name: 'Stage 2',
        redundancy: 'parallel',
        requiredUnits: 1,
        degradedCredit: false,
        units: [
          { id: 'u-2a', name: 'U2A', mttfHours: 900, mttrHours: 100 }, // 0.9
          { id: 'u-2b', name: 'U2B', mttfHours: 900, mttrHours: 100 }, // 0.9 -> stage 0.99
        ],
      },
      {
        id: 's-3',
        name: 'Stage 3',
        redundancy: 'k-out-of-n',
        requiredUnits: 2,
        degradedCredit: false,
        units: [
          { id: 'u-3a', name: 'U3A', mttfHours: 800, mttrHours: 200 }, // 0.8
          { id: 'u-3b', name: 'U3B', mttfHours: 800, mttrHours: 200 },
          { id: 'u-3c', name: 'U3C', mttfHours: 800, mttrHours: 200 },
        ],
      },
    ];

    const s1 = 0.95;
    const s2 = 1 - 0.1 * 0.1;
    const s3 = 3 * 0.8 * 0.8 * 0.2 + 0.8 * 0.8 * 0.8;
    expect(calculateAnalyticalAvailability(stages)).toBeCloseTo(s1 * s2 * s3, 12);
  });

  it('throws DomainValidationError on invalid unit MTTF or MTTR', () => {
    for (const mttfHours of [0, -10, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        calculateUnitAnalyticalAvailability({
          id: 'u-bad',
          name: 'Bad Unit',
          mttfHours,
          mttrHours: 10,
        })
      ).toThrow(DomainValidationError);
    }

    for (const mttrHours of [-1, -0.001, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        calculateUnitAnalyticalAvailability({
          id: 'u-bad',
          name: 'Bad Unit',
          mttfHours: 100,
          mttrHours,
        })
      ).toThrow(DomainValidationError);
    }
  });

  it('throws DomainValidationError on empty stages, empty units, or invalid requiredUnits', () => {
    expect(() => calculateAnalyticalAvailability([])).toThrow(DomainValidationError);

    expect(() =>
      calculateStageAnalyticalAvailability({
        id: 's-empty',
        name: 'Empty Stage',
        redundancy: 'series',
        requiredUnits: 1,
        degradedCredit: false,
        units: [],
      })
    ).toThrow(DomainValidationError);

    for (const requiredUnits of [0, 3, 1.5]) {
      expect(() =>
        calculateStageAnalyticalAvailability({
          id: 's-bad-k',
          name: 'Bad KooN',
          redundancy: 'k-out-of-n',
          requiredUnits,
          degradedCredit: false,
          units: [
            { id: 'u-1', name: 'U1', mttfHours: 100, mttrHours: 10 },
            { id: 'u-2', name: 'U2', mttfHours: 100, mttrHours: 10 },
          ],
        })
      ).toThrow(DomainValidationError);
    }
  });
});
