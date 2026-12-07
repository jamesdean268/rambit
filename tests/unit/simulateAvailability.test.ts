import { describe, expect, it, vi } from 'vitest';
import {
  ApplicationValidationError,
  simulateAvailability,
  validateSimulationInput,
  type SeedProvider,
} from '../../src/application/index.js';
import { EQUIPMENT_TYPES, FLOW_UNITS } from '../../src/domain/index.js';

function makeValidUnit(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'u-1',
    name: 'Compressor A',
    equipmentType: 'compressor',
    capacity: 60,
    failureDist: { type: 'exponential', mttfHours: 500 },
    repairDist: { type: 'exponential', mttrHours: 10 },
    pm: null,
    ...overrides,
  };
}

function makeValidPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    horizonHours: 1000,
    iterations: 50,
    seed: 123,
    flowUnit: 'MMscfd',
    plantDesignRate: null,
    stages: [
      {
        id: 'stage-1',
        name: 'Compression',
        redundancy: 'series',
        units: [makeValidUnit()],
      },
    ],
    ...overrides,
  };
}

function makeSeedProvider(seedValue = 999): {
  provider: SeedProvider;
  nextSeed: ReturnType<typeof vi.fn<() => number>>;
} {
  const nextSeed = vi.fn<() => number>(() => seedValue);
  return {
    provider: { nextSeed },
    nextSeed,
  };
}

describe('simulateAvailability application use-case and validation', () => {
  it('rejects non-object request bodies', () => {
    const { provider } = makeSeedProvider();
    for (const invalidBody of [null, undefined, 'str', 42, []]) {
      expect(() => simulateAvailability(invalidBody, provider)).toThrow(
        ApplicationValidationError
      );
    }
  });

  it('rejects out-of-range or non-finite horizonHours', () => {
    const { provider } = makeSeedProvider();
    for (const horizonHours of [0, 0.5, -10, 87601, Number.NaN, Number.POSITIVE_INFINITY, '100']) {
      expect(() =>
        simulateAvailability(makeValidPayload({ horizonHours }), provider)
      ).toThrow(ApplicationValidationError);
    }
  });

  it('rejects invalid iterations bounds and non-integers', () => {
    const { provider } = makeSeedProvider();
    for (const iterations of [0, -1, 1.5, 10001, Number.NaN, '100']) {
      expect(() =>
        simulateAvailability(makeValidPayload({ iterations }), provider)
      ).toThrow(ApplicationValidationError);
    }
  });

  it('rejects invalid seed values outside uint32 integers', () => {
    const { provider } = makeSeedProvider();
    for (const seed of [-1, 4294967296, 1.5, Number.NaN, '42']) {
      expect(() => simulateAvailability(makeValidPayload({ seed }), provider)).toThrow(
        ApplicationValidationError
      );
    }
  });

  it('rejects invalid flowUnit and accepts all 4 supported flowUnit values', () => {
    const { provider } = makeSeedProvider();

    for (const flowUnit of FLOW_UNITS) {
      const result = simulateAvailability(makeValidPayload({ flowUnit }), provider);
      expect(result.summary.flowUnit).toBe(flowUnit);
    }

    for (const badFlowUnit of ['', 'scfd', 'BBL/D', 123, null]) {
      expect(() =>
        simulateAvailability(makeValidPayload({ flowUnit: badFlowUnit }), provider)
      ).toThrow(ApplicationValidationError);
    }
  });

  it('validates plantDesignRate bounds (null or 0 < v <= 1_000_000_000)', () => {
    const { provider } = makeSeedProvider();

    const nullRate = simulateAvailability(makeValidPayload({ plantDesignRate: null }), provider);
    expect(nullRate.summary.plantDesignRate).toBeNull();
    expect(nullRate.summary.targetRate).toBe(60);

    const maxRate = simulateAvailability(
      makeValidPayload({ plantDesignRate: 1_000_000_000 }),
      provider
    );
    expect(maxRate.summary.plantDesignRate).toBe(1_000_000_000);

    for (const badRate of [
      0,
      -0.01,
      -100,
      1_000_000_001,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      '100',
    ]) {
      expect(() =>
        simulateAvailability(makeValidPayload({ plantDesignRate: badRate }), provider)
      ).toThrow(ApplicationValidationError);
    }
  });

  it('rejects empty stages, >20 stages, duplicate stage IDs, and blank stage names/IDs', () => {
    const { provider } = makeSeedProvider();

    expect(() => simulateAvailability(makeValidPayload({ stages: [] }), provider)).toThrow(
      ApplicationValidationError
    );

    const tooManyStages = Array.from({ length: 21 }, (_, idx) => ({
      id: `stage-${String(idx)}`,
      name: `Stage ${String(idx)}`,
      redundancy: 'series',
      units: [makeValidUnit()],
    }));
    expect(() =>
      simulateAvailability(makeValidPayload({ stages: tooManyStages }), provider)
    ).toThrow(ApplicationValidationError);

    expect(() =>
      simulateAvailability(
        makeValidPayload({
          stages: [
            {
              id: 'dup',
              name: 'S1',
              redundancy: 'series',
              units: [makeValidUnit()],
            },
            {
              id: 'dup',
              name: 'S2',
              redundancy: 'series',
              units: [makeValidUnit({ id: 'u-2', name: 'U2' })],
            },
          ],
        }),
        provider
      )
    ).toThrow(ApplicationValidationError);

    expect(() =>
      simulateAvailability(
        makeValidPayload({
          stages: [
            {
              id: '   ',
              name: 'S1',
              redundancy: 'series',
              units: [makeValidUnit()],
            },
          ],
        }),
        provider
      )
    ).toThrow(ApplicationValidationError);
  });

  it('rejects empty units, duplicate unit IDs within stage, and totalUnits > 100', () => {
    const { provider } = makeSeedProvider();

    expect(() =>
      simulateAvailability(
        makeValidPayload({
          stages: [
            {
              id: 's-1',
              name: 'Empty',
              redundancy: 'series',
              units: [],
            },
          ],
        }),
        provider
      )
    ).toThrow(ApplicationValidationError);

    expect(() =>
      simulateAvailability(
        makeValidPayload({
          stages: [
            {
              id: 's-1',
              name: 'Dup Units',
              redundancy: 'parallel',
              units: [makeValidUnit({ id: 'u-1', name: 'U1' }), makeValidUnit({ id: 'u-1', name: 'U2' })],
            },
          ],
        }),
        provider
      )
    ).toThrow(ApplicationValidationError);

    const makeStageWithUnits = (stageIdx: number, count: number) => ({
      id: `stage-${String(stageIdx)}`,
      name: `Stage ${String(stageIdx)}`,
      redundancy: 'parallel',
      units: Array.from({ length: count }, (_, uIdx) =>
        makeValidUnit({ id: `u-${String(uIdx)}`, name: `Unit ${String(uIdx)}` })
      ),
    });

    // 3 * 34 = 102 total units > 100 limit (while each stage is <= 50)
    expect(() =>
      simulateAvailability(
        makeValidPayload({
          stages: [
            makeStageWithUnits(1, 34),
            makeStageWithUnits(2, 34),
            makeStageWithUnits(3, 34),
          ],
        }),
        provider
      )
    ).toThrow(ApplicationValidationError);
  });

  it('rejects invalid k-out-of-n requiredUnits, mismatched series/parallel requiredUnits, and degradedCredit on series/parallel', () => {
    const { provider } = makeSeedProvider();

    // k-out-of-n missing, 0, > units.length, or fractional requiredUnits
    for (const requiredUnits of [undefined, 0, 3, 1.5]) {
      expect(() =>
        simulateAvailability(
          makeValidPayload({
            stages: [
              {
                id: 's-koon',
                name: 'KooN',
                redundancy: 'k-out-of-n',
                requiredUnits,
                units: [
                  makeValidUnit({ id: 'u-1', name: 'U1' }),
                  makeValidUnit({ id: 'u-2', name: 'U2' }),
                ],
              },
            ],
          }),
          provider
        )
      ).toThrow(ApplicationValidationError);
    }

    // mismatched requiredUnits on series (2 units -> must be 2 if supplied)
    expect(() =>
      simulateAvailability(
        makeValidPayload({
          stages: [
            {
              id: 's-series',
              name: 'Series',
              redundancy: 'series',
              requiredUnits: 1,
              units: [
                makeValidUnit({ id: 'u-1', name: 'U1' }),
                makeValidUnit({ id: 'u-2', name: 'U2' }),
              ],
            },
          ],
        }),
        provider
      )
    ).toThrow(ApplicationValidationError);

    // mismatched requiredUnits on parallel (must be 1 if supplied)
    expect(() =>
      simulateAvailability(
        makeValidPayload({
          stages: [
            {
              id: 's-parallel',
              name: 'Parallel',
              redundancy: 'parallel',
              requiredUnits: 2,
              units: [
                makeValidUnit({ id: 'u-1', name: 'U1' }),
                makeValidUnit({ id: 'u-2', name: 'U2' }),
              ],
            },
          ],
        }),
        provider
      )
    ).toThrow(ApplicationValidationError);

    // degradedCredit: true rejected on series and parallel
    for (const redundancy of ['series', 'parallel']) {
      expect(() =>
        simulateAvailability(
          makeValidPayload({
            stages: [
              {
                id: 's-deg',
                name: 'Degraded Not Allowed',
                redundancy,
                degradedCredit: true,
                units: [
                  makeValidUnit({ id: 'u-1', name: 'U1' }),
                  makeValidUnit({ id: 'u-2', name: 'U2' }),
                ],
              },
            ],
          }),
          provider
        )
      ).toThrow(ApplicationValidationError);
    }
  });

  it('validates all 8 equipmentType values and unit capacity bounds (0 < capacity <= 1_000_000_000)', () => {
    const { provider } = makeSeedProvider();

    for (const equipmentType of EQUIPMENT_TYPES) {
      const result = simulateAvailability(
        makeValidPayload({
          stages: [
            {
              id: 's-1',
              name: 'S1',
              redundancy: 'series',
              units: [makeValidUnit({ equipmentType })],
            },
          ],
        }),
        provider
      );
      expect(result.unitMetrics[0]?.equipmentType).toBe(equipmentType);
    }

    for (const badType of [undefined, null, '', 'turbine', 'toString', 42]) {
      expect(() =>
        simulateAvailability(
          makeValidPayload({
            stages: [
              {
                id: 's-1',
                name: 'S1',
                redundancy: 'series',
                units: [makeValidUnit({ equipmentType: badType })],
              },
            ],
          }),
          provider
        )
      ).toThrow(ApplicationValidationError);
    }

    for (const badCapacity of [undefined, 0, -1, 1_000_000_001, Number.NaN, Number.POSITIVE_INFINITY, '60']) {
      expect(() =>
        simulateAvailability(
          makeValidPayload({
            stages: [
              {
                id: 's-1',
                name: 'S1',
                redundancy: 'series',
                units: [makeValidUnit({ capacity: badCapacity })],
              },
            ],
          }),
          provider
        )
      ).toThrow(ApplicationValidationError);
    }
  });

  it('validates exponential and weibull failureDist bounds and rejects legacy flat mttfHours/mttrHours units', () => {
    const { provider } = makeSeedProvider();

    // Valid Weibull bounds (0.2..20, 1..1_000_000)
    const weibullRes = simulateAvailability(
      makeValidPayload({
        stages: [
          {
            id: 's-1',
            name: 'S1',
            redundancy: 'series',
            units: [
              makeValidUnit({
                failureDist: { type: 'weibull', beta: 0.2, etaHours: 1 },
              }),
            ],
          },
        ],
      }),
      provider
    );
    expect(weibullRes.unitMetrics[0]?.impliedMttfHours).toBeGreaterThan(0);

    const weibullMaxRes = simulateAvailability(
      makeValidPayload({
        stages: [
          {
            id: 's-1',
            name: 'S1',
            redundancy: 'series',
            units: [
              makeValidUnit({
                failureDist: { type: 'weibull', beta: 20, etaHours: 1_000_000 },
              }),
            ],
          },
        ],
      }),
      provider
    );
    expect(weibullMaxRes.unitMetrics[0]?.impliedMttfHours).toBeGreaterThan(0);

    // Invalid exponential mttfHours
    for (const mttfHours of [0.99, 0, -5, 1_000_001, Number.NaN]) {
      expect(() =>
        simulateAvailability(
          makeValidPayload({
            stages: [
              {
                id: 's-1',
                name: 'S1',
                redundancy: 'series',
                units: [makeValidUnit({ failureDist: { type: 'exponential', mttfHours } })],
              },
            ],
          }),
          provider
        )
      ).toThrow(ApplicationValidationError);
    }

    // Invalid Weibull beta / etaHours / type
    const badFailureDists: unknown[] = [
      undefined,
      null,
      'exponential',
      { type: 'normal', mean: 100 },
      { type: 'weibull', beta: 0.19, etaHours: 100 },
      { type: 'weibull', beta: 20.01, etaHours: 100 },
      { type: 'weibull', beta: Number.NaN, etaHours: 100 },
      { type: 'weibull', beta: 2, etaHours: 0.99 },
      { type: 'weibull', beta: 2, etaHours: 1_000_001 },
    ];
    for (const failureDist of badFailureDists) {
      expect(() =>
        simulateAvailability(
          makeValidPayload({
            stages: [
              {
                id: 's-1',
                name: 'S1',
                redundancy: 'series',
                units: [makeValidUnit({ failureDist })],
              },
            ],
          }),
          provider
        )
      ).toThrow(ApplicationValidationError);
    }

    // Legacy v1 flat unit shape rejected cleanly
    expect(() =>
      simulateAvailability(
        makeValidPayload({
          stages: [
            {
              id: 's-1',
              name: 'S1',
              redundancy: 'series',
              units: [{ id: 'u-1', name: 'Legacy', mttfHours: 500, mttrHours: 10 }],
            },
          ],
        }),
        provider
      )
    ).toThrow(ApplicationValidationError);
  });

  it('validates exponential and fixed repairDist bounds (0 <= mttrHours <= 100_000)', () => {
    const { provider } = makeSeedProvider();

    for (const type of ['exponential', 'fixed'] as const) {
      const zeroRes = simulateAvailability(
        makeValidPayload({
          stages: [
            {
              id: 's-1',
              name: 'S1',
              redundancy: 'series',
              units: [makeValidUnit({ repairDist: { type, mttrHours: 0 } })],
            },
          ],
        }),
        provider
      );
      expect(zeroRes.unitMetrics[0]?.mttrHours).toBe(0);

      for (const mttrHours of [-0.01, -1, 100_001, Number.NaN, '10']) {
        expect(() =>
          simulateAvailability(
            makeValidPayload({
              stages: [
                {
                  id: 's-1',
                  name: 'S1',
                  redundancy: 'series',
                  units: [makeValidUnit({ repairDist: { type, mttrHours } })],
                },
              ],
            }),
            provider
          )
        ).toThrow(ApplicationValidationError);
      }
    }

    for (const repairDist of [undefined, null, { type: 'lognormal', mttrHours: 10 }]) {
      expect(() =>
        simulateAvailability(
          makeValidPayload({
            stages: [
              {
                id: 's-1',
                name: 'S1',
                redundancy: 'series',
                units: [makeValidUnit({ repairDist })],
              },
            ],
          }),
          provider
        )
      ).toThrow(ApplicationValidationError);
    }
  });

  it('validates planned maintenance (pm) bounds including durationHours < intervalHours and startOffsetHours', () => {
    const { provider } = makeSeedProvider();

    const validPmRes = simulateAvailability(
      makeValidPayload({
        stages: [
          {
            id: 's-1',
            name: 'S1',
            redundancy: 'series',
            units: [
              makeValidUnit({
                pm: { intervalHours: 720, durationHours: 24, startOffsetHours: 0 },
              }),
            ],
          },
        ],
      }),
      provider
    );
    expect(validPmRes.unitMetrics[0]?.meanPlannedMaintenanceCount).toBeGreaterThan(0);

    const invalidPms: unknown[] = [
      'invalid',
      [],
      { intervalHours: 0.5, durationHours: 0.1, startOffsetHours: 0 },
      { intervalHours: 87_601, durationHours: 10, startOffsetHours: 0 },
      { intervalHours: 100, durationHours: 0, startOffsetHours: 0 },
      { intervalHours: 100, durationHours: -1, startOffsetHours: 0 },
      { intervalHours: 100, durationHours: 100, startOffsetHours: 0 },
      { intervalHours: 100, durationHours: 120, startOffsetHours: 0 },
      { intervalHours: 100, durationHours: 10, startOffsetHours: -0.1 },
      { intervalHours: 100, durationHours: 10, startOffsetHours: 87_601 },
      { intervalHours: 100, durationHours: Number.NaN, startOffsetHours: 0 },
    ];

    for (const pm of invalidPms) {
      expect(() =>
        simulateAvailability(
          makeValidPayload({
            stages: [
              {
                id: 's-1',
                name: 'S1',
                redundancy: 'series',
                units: [makeValidUnit({ pm })],
              },
            ],
          }),
          provider
        )
      ).toThrow(ApplicationValidationError);
    }
  });

  it('preserves seed=0 without calling SeedProvider.nextSeed()', () => {
    const { provider, nextSeed } = makeSeedProvider(777);
    const result = simulateAvailability(makeValidPayload({ seed: 0 }), provider);

    expect(nextSeed).not.toHaveBeenCalled();
    expect(result.seed).toBe(0);
  });

  it('resolves seed=null via SeedProvider.nextSeed() while still rejecting non-null invalid seeds', () => {
    const { provider, nextSeed } = makeSeedProvider(888);
    const result = simulateAvailability(makeValidPayload({ seed: null }), provider);

    expect(nextSeed).toHaveBeenCalledTimes(1);
    expect(result.seed).toBe(888);

    for (const badSeed of [-1, 4294967296, 1.5, '123', false, {}]) {
      expect(() => simulateAvailability(makeValidPayload({ seed: badSeed }), provider)).toThrow(
        ApplicationValidationError
      );
    }
  });

  it('resolves omitted optional defaults (seed, horizonHours, iterations, flowUnit, plantDesignRate, pm) cleanly', () => {
    const { provider, nextSeed } = makeSeedProvider(314159);
    const payload = {
      stages: [
        {
          id: 'stage-1',
          name: 'Compression',
          redundancy: 'series',
          units: [
            {
              id: 'u-1',
              name: 'Compressor A',
              equipmentType: 'compressor',
              capacity: 100,
              failureDist: { type: 'exponential', mttfHours: 1000 },
              repairDist: { type: 'exponential', mttrHours: 0 },
            },
          ],
        },
      ],
    };

    const result = simulateAvailability(payload, provider);

    expect(nextSeed).toHaveBeenCalledTimes(1);
    expect(result.seed).toBe(314159);
    expect(result.horizonHours).toBe(8760);
    expect(result.iterations).toBe(1000);
    expect(result.summary.flowUnit).toBe('MMscfd');
    expect(result.summary.plantDesignRate).toBeNull();
    expect(result.summary.targetRate).toBe(100);
    expect(result.unitMetrics[0]?.meanPlannedMaintenanceCount).toBe(0);
  });

  // Relocated & expanded challenger probes from tests/unit/challenger.test.ts:
  it('ignores prototype pollution keys (__proto__, constructor, prototype) and extra unexpected fields without polluting Object.prototype', () => {
    const { provider } = makeSeedProvider();
    const rawJson = JSON.stringify({
      horizonHours: 500,
      iterations: 10,
      seed: 7,
      flowUnit: 'MMscfd',
      plantDesignRate: 60,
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
              equipmentType: 'compressor',
              capacity: 60,
              failureDist: { type: 'exponential', mttfHours: 100, extraDistProp: true },
              repairDist: { type: 'fixed', mttrHours: 5, extraRepairProp: true },
              pm: { intervalHours: 200, durationHours: 10, startOffsetHours: 50, extraPmProp: true },
              extraUnitProp: 'ignored',
            },
          ],
        },
      ],
    });
    const parsed = JSON.parse(
      rawJson.replace('"seed":7', '"__proto__":{"polluted":true},"seed":7')
    ) as unknown;

    const validated = validateSimulationInput(parsed, provider);
    expect(Object.prototype.hasOwnProperty.call(validated, 'unexpectedTopLevel')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(validated, 'polluted')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(validated.stages[0] ?? {}, 'extraStageProp')).toBe(
      false
    );
    expect(
      Object.prototype.hasOwnProperty.call(validated.stages[0]?.units[0] ?? {}, 'extraUnitProp')
    ).toBe(false);

    const result = simulateAvailability(parsed, provider);
    expect(result.seed).toBe(7);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect(({} as Record<string, unknown>)['pollutedTop']).toBeUndefined();
    expect(({} as Record<string, unknown>)['pollutedProto']).toBeUndefined();
    expect((result as unknown as Record<string, unknown>)['unexpectedTopLevel']).toBeUndefined();
  });

  it('rejects Infinity, -Infinity, empty arrays, non-integer seeds, and out-of-range seeds', () => {
    const { provider } = makeSeedProvider();

    for (const badHorizon of [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN]) {
      expect(() =>
        simulateAvailability(makeValidPayload({ horizonHours: badHorizon }), provider)
      ).toThrow(ApplicationValidationError);
    }

    for (const badIter of [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 1.1]) {
      expect(() =>
        simulateAvailability(makeValidPayload({ iterations: badIter }), provider)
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
      expect(() => simulateAvailability(makeValidPayload({ seed: badSeed }), provider)).toThrow(
        ApplicationValidationError
      );
    }

    expect(() => simulateAvailability(makeValidPayload({ stages: [] }), provider)).toThrow(
      ApplicationValidationError
    );
  });

  it('accepts seed=0 and max uint32 seed=4294967295', () => {
    const { provider } = makeSeedProvider(99999);
    const rZero = simulateAvailability(makeValidPayload({ seed: 0 }), provider);
    const rMax = simulateAvailability(makeValidPayload({ seed: 4294967295 }), provider);
    expect(rZero.seed).toBe(0);
    expect(rMax.seed).toBe(4294967295);
    expect(rZero.summary.meanOperationalAvailability).toBeGreaterThanOrEqual(0);
    expect(rMax.summary.meanOperationalAvailability).toBeGreaterThanOrEqual(0);
  });

  it('detects ID collisions after trimming whitespace (e.g., "u-1" and " u-1 ", "s-1" and " s-1 ")', () => {
    const { provider } = makeSeedProvider();

    // Unit ID collision after trim
    expect(() =>
      simulateAvailability(
        makeValidPayload({
          stages: [
            {
              id: 'stage-1',
              name: 'Parallel',
              redundancy: 'parallel',
              units: [
                makeValidUnit({ id: 'u-1', name: 'Unit 1' }),
                makeValidUnit({ id: ' u-1 ', name: 'Unit 2' }),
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
        makeValidPayload({
          stages: [
            {
              id: 's-1',
              name: 'Stage A',
              redundancy: 'series',
              units: [makeValidUnit({ id: 'u-1', name: 'Unit 1' })],
            },
            {
              id: ' s-1 ',
              name: 'Stage B',
              redundancy: 'series',
              units: [makeValidUnit({ id: 'u-2', name: 'Unit 2' })],
            },
          ],
        }),
        provider
      )
    ).toThrow(ApplicationValidationError);
  });
});
