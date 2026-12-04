import { describe, expect, it, vi } from 'vitest';
import {
  ApplicationValidationError,
  simulateAvailability,
  type SeedProvider,
} from '../../src/application/index.js';

function makeValidPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    horizonHours: 1000,
    iterations: 50,
    seed: 123,
    stages: [
      {
        id: 'stage-1',
        name: 'Compression',
        redundancy: 'series',
        units: [
          {
            id: 'u-1',
            name: 'Compressor A',
            mttfHours: 500,
            mttrHours: 10,
          },
        ],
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

  it('rejects empty stages, >20 stages, duplicate stage IDs, and blank stage names/IDs', () => {
    const { provider } = makeSeedProvider();

    expect(() => simulateAvailability(makeValidPayload({ stages: [] }), provider)).toThrow(
      ApplicationValidationError
    );

    const tooManyStages = Array.from({ length: 21 }, (_, idx) => ({
      id: `stage-${String(idx)}`,
      name: `Stage ${String(idx)}`,
      redundancy: 'series',
      units: [{ id: 'u-1', name: 'U1', mttfHours: 100, mttrHours: 5 }],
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
              units: [{ id: 'u-1', name: 'U1', mttfHours: 100, mttrHours: 5 }],
            },
            {
              id: 'dup',
              name: 'S2',
              redundancy: 'series',
              units: [{ id: 'u-2', name: 'U2', mttfHours: 100, mttrHours: 5 }],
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
              units: [{ id: 'u-1', name: 'U1', mttfHours: 100, mttrHours: 5 }],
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
              units: [
                { id: 'u-1', name: 'U1', mttfHours: 100, mttrHours: 5 },
                { id: 'u-1', name: 'U2', mttfHours: 100, mttrHours: 5 },
              ],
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
      units: Array.from({ length: count }, (_, uIdx) => ({
        id: `u-${String(uIdx)}`,
        name: `Unit ${String(uIdx)}`,
        mttfHours: 100,
        mttrHours: 5,
      })),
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
                  { id: 'u-1', name: 'U1', mttfHours: 100, mttrHours: 5 },
                  { id: 'u-2', name: 'U2', mttfHours: 100, mttrHours: 5 },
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
                { id: 'u-1', name: 'U1', mttfHours: 100, mttrHours: 5 },
                { id: 'u-2', name: 'U2', mttfHours: 100, mttrHours: 5 },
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
                { id: 'u-1', name: 'U1', mttfHours: 100, mttrHours: 5 },
                { id: 'u-2', name: 'U2', mttfHours: 100, mttrHours: 5 },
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
                  { id: 'u-1', name: 'U1', mttfHours: 100, mttrHours: 5 },
                  { id: 'u-2', name: 'U2', mttfHours: 100, mttrHours: 5 },
                ],
              },
            ],
          }),
          provider
        )
      ).toThrow(ApplicationValidationError);
    }
  });

  it('rejects invalid unit mttfHours (< 1 or > 1_000_000) and mttrHours (< 0 or > 100_000)', () => {
    const { provider } = makeSeedProvider();

    for (const mttfHours of [0.99, 0, -5, 1_000_001, Number.NaN]) {
      expect(() =>
        simulateAvailability(
          makeValidPayload({
            stages: [
              {
                id: 's-1',
                name: 'S1',
                redundancy: 'series',
                units: [{ id: 'u-1', name: 'U1', mttfHours, mttrHours: 5 }],
              },
            ],
          }),
          provider
        )
      ).toThrow(ApplicationValidationError);
    }

    for (const mttrHours of [-0.01, -1, 100_001, Number.NaN]) {
      expect(() =>
        simulateAvailability(
          makeValidPayload({
            stages: [
              {
                id: 's-1',
                name: 'S1',
                redundancy: 'series',
                units: [{ id: 'u-1', name: 'U1', mttfHours: 100, mttrHours }],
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

  it('resolves omitted seed, horizonHours, and iterations defaults cleanly via SeedProvider', () => {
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
              mttfHours: 1000,
              mttrHours: 0,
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
  });
});
