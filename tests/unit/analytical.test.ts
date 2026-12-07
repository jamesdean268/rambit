import { describe, expect, it } from 'vitest';
import {
  calculateAnalyticalAvailability,
  calculateStageAnalyticalAvailability,
  calculateUnitAnalyticalAvailability,
} from '../../src/domain/analytical.js';
import { getImpliedMttfHours } from '../../src/domain/prng.js';
import {
  DomainValidationError,
  type StageConfig,
  type UnitConfig,
} from '../../src/domain/types.js';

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

describe('Analytical RBD availability', () => {
  it('computes single unit steady-state availability as MTTF / (MTTF + MTTR)', () => {
    const unit = makeUnit('u-1', 'Pump A', 900, 100, { equipmentType: 'pump' });

    expect(calculateUnitAnalyticalAvailability(unit)).toBeCloseTo(0.9, 12);
  });

  it('returns 1.0 for a zero-MTTR unit', () => {
    const unit = makeUnit('u-zero', 'Ideal Valve', 500, 0, { equipmentType: 'valve' });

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
        makeUnit('u-1', 'Unit 1', 900, 100), // 0.9
        makeUnit('u-2', 'Unit 2', 800, 200), // 0.8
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
        makeUnit('u-1', 'Unit 1', 900, 100), // 0.9
        makeUnit('u-2', 'Unit 2', 800, 200), // 0.8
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
        makeUnit('u-1', 'Unit 1', 900, 100),
        makeUnit('u-2', 'Unit 2', 900, 100),
        makeUnit('u-3', 'Unit 3', 900, 100),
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
        makeUnit('u-1', 'Unit 1', 900, 100),
        makeUnit('u-2', 'Unit 2', 800, 200),
        makeUnit('u-3', 'Unit 3', 300, 100),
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
        units: [makeUnit('u-1', 'U1', 950, 50)], // 0.95
      },
      {
        id: 's-2',
        name: 'Stage 2',
        redundancy: 'parallel',
        requiredUnits: 1,
        degradedCredit: false,
        units: [
          makeUnit('u-2a', 'U2A', 900, 100), // 0.9
          makeUnit('u-2b', 'U2B', 900, 100), // 0.9 -> stage 0.99
        ],
      },
      {
        id: 's-3',
        name: 'Stage 3',
        redundancy: 'k-out-of-n',
        requiredUnits: 2,
        degradedCredit: false,
        units: [
          makeUnit('u-3a', 'U3A', 800, 200), // 0.8
          makeUnit('u-3b', 'U3B', 800, 200),
          makeUnit('u-3c', 'U3C', 800, 200),
        ],
      },
    ];

    const s1 = 0.95;
    const s2 = 1 - 0.1 * 0.1;
    const s3 = 3 * 0.8 * 0.8 * 0.2 + 0.8 * 0.8 * 0.8;
    expect(calculateAnalyticalAvailability(stages)).toBeCloseTo(s1 * s2 * s3, 12);
  });

  it('computes Weibull unit intrinsic analytical availability using implied MTTF independent of PM and repair distribution type', () => {
    const weibullExp = makeUnit('u-w1', 'Weibull Exp Repair', 1, 24, {
      failureDist: { type: 'weibull', beta: 2.5, etaHours: 2200 },
      repairDist: { type: 'exponential', mttrHours: 24 },
      pm: { intervalHours: 1000, durationHours: 12, startOffsetHours: 500 },
    });
    const weibullFixed = makeUnit('u-w2', 'Weibull Fixed Repair', 1, 24, {
      failureDist: { type: 'weibull', beta: 2.5, etaHours: 2200 },
      repairDist: { type: 'fixed', mttrHours: 24 },
      pm: null,
    });

    const impliedMttf = getImpliedMttfHours(weibullExp.failureDist);
    const expected = impliedMttf / (impliedMttf + 24);

    expect(calculateUnitAnalyticalAvailability(weibullExp)).toBeCloseTo(expected, 12);
    expect(calculateUnitAnalyticalAvailability(weibullFixed)).toBeCloseTo(expected, 12);
  });

  it('throws DomainValidationError on invalid unit failure or repair distribution parameters', () => {
    for (const mttfHours of [0, -10, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        calculateUnitAnalyticalAvailability(makeUnit('u-bad', 'Bad Unit', mttfHours, 10))
      ).toThrow(DomainValidationError);
    }

    for (const badBeta of [0, -2, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        calculateUnitAnalyticalAvailability(
          makeUnit('u-bad-w', 'Bad Weibull', 100, 10, {
            failureDist: { type: 'weibull', beta: badBeta, etaHours: 1000 },
          })
        )
      ).toThrow(DomainValidationError);
    }

    for (const badEta of [0, -100, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        calculateUnitAnalyticalAvailability(
          makeUnit('u-bad-eta', 'Bad Eta', 100, 10, {
            failureDist: { type: 'weibull', beta: 2, etaHours: badEta },
          })
        )
      ).toThrow(DomainValidationError);
    }

    for (const mttrHours of [-1, -0.001, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        calculateUnitAnalyticalAvailability(makeUnit('u-bad-r', 'Bad Repair', 100, mttrHours))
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
          units: [makeUnit('u-1', 'U1', 100, 10), makeUnit('u-2', 'U2', 100, 10)],
        })
      ).toThrow(DomainValidationError);
    }
  });

  it('computes stage availability identically for Weibull beta=1 and equivalent exponential MTTF', () => {
    const expStage: StageConfig = {
      id: 's-exp',
      name: 'Exp Stage',
      redundancy: 'parallel',
      requiredUnits: 1,
      degradedCredit: false,
      units: [
        makeUnit('u-1', 'U1', 1800, 24),
        makeUnit('u-2', 'U2', 2400, 20),
      ],
    };
    const weibullStage: StageConfig = {
      id: 's-weibull',
      name: 'Weibull Stage',
      redundancy: 'parallel',
      requiredUnits: 1,
      degradedCredit: false,
      units: [
        makeUnit('u-1', 'U1', 1800, 24, {
          failureDist: { type: 'weibull', beta: 1, etaHours: 1800 },
        }),
        makeUnit('u-2', 'U2', 2400, 20, {
          failureDist: { type: 'weibull', beta: 1, etaHours: 2400 },
        }),
      ],
    };

    expect(calculateStageAnalyticalAvailability(weibullStage)).toBeCloseTo(
      calculateStageAnalyticalAvailability(expStage),
      12
    );
  });
});
