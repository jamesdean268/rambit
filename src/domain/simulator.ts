import { calculateAnalyticalAvailability } from './analytical.js';
import { createMulberry32, sampleExponential } from './prng.js';
import {
  DomainValidationError,
  MAX_TOTAL_EVENTS,
  SimulationBudgetError,
  type AvailabilityBin,
  type SimulationConfig,
  type SimulationResult,
  type StageConfig,
  type UnitConfig,
  type UnitMetricResult,
} from './types.js';

const HISTOGRAM_BIN_COUNT = 10;

interface UnitRuntime {
  readonly stageIndex: number;
  readonly stageId: string;
  readonly stageName: string;
  readonly unit: UnitConfig;
  isUp: boolean;
  nextEventTime: number;
  totalDownHours: number;
  totalFailureCount: number;
  totalDownWhileSystemDownHours: number;
}

function validateDomainConfig(config: SimulationConfig): void {
  if (!Number.isFinite(config.horizonHours) || config.horizonHours <= 0) {
    throw new DomainValidationError('horizonHours must be a finite number > 0.');
  }
  if (!Number.isInteger(config.iterations) || config.iterations < 1) {
    throw new DomainValidationError('iterations must be an integer >= 1.');
  }
  if (!Number.isInteger(config.seed) || config.seed < 0 || config.seed > 4294967295) {
    throw new DomainValidationError('seed must be a uint32 integer.');
  }
  if (config.stages.length === 0) {
    throw new DomainValidationError('stages must contain at least one stage.');
  }
  for (const stage of config.stages) {
    if (stage.units.length === 0) {
      throw new DomainValidationError(`Stage "${stage.id}" must contain at least one unit.`);
    }
  }
}

function evaluateSystemState(
  stages: readonly StageConfig[],
  stageUpCounts: readonly number[]
): { readonly isUp: boolean; readonly throughput: number } {
  let isUp = true;
  let throughput = 1;

  for (let s = 0; s < stages.length; s += 1) {
    const stage = stages[s];
    if (!stage) {
      continue;
    }
    const upCount = stageUpCounts[s] ?? 0;

    let stageIsUp: boolean;
    let stageOutput: number;

    switch (stage.redundancy) {
      case 'series':
        stageIsUp = upCount === stage.units.length;
        stageOutput = stageIsUp ? 1 : 0;
        break;
      case 'parallel':
        stageIsUp = upCount >= 1;
        stageOutput = stageIsUp ? 1 : 0;
        break;
      case 'k-out-of-n':
        stageIsUp = upCount >= stage.requiredUnits;
        if (stageIsUp) {
          stageOutput = 1;
        } else if (stage.degradedCredit) {
          stageOutput = upCount / stage.requiredUnits;
        } else {
          stageOutput = 0;
        }
        break;
    }

    if (!stageIsUp) {
      isUp = false;
    }
    if (stageOutput < throughput) {
      throughput = stageOutput;
    }
  }

  return { isUp, throughput };
}

function isSystemOperational(
  stages: readonly StageConfig[],
  stageUpCounts: readonly number[]
): boolean {
  for (let s = 0; s < stages.length; s += 1) {
    const stage = stages[s];
    if (!stage) {
      continue;
    }
    const upCount = stageUpCounts[s] ?? 0;
    const required =
      stage.redundancy === 'series'
        ? stage.units.length
        : stage.redundancy === 'parallel'
          ? 1
          : stage.requiredUnits;
    if (upCount < required) {
      return false;
    }
  }
  return true;
}

function interpolatePercentile(sorted: readonly number[], p: number): number {
  const n = sorted.length;
  if (n === 0) {
    return 0;
  }
  const pos = p * (n - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const loVal = sorted[lo] ?? 0;
  const hiVal = sorted[hi] ?? 0;
  return loVal + (pos - lo) * (hiVal - loVal);
}

function buildHistogram(
  availabilities: readonly number[],
  minAvail: number,
  maxAvail: number
): readonly AvailabilityBin[] {
  const counts = new Array<number>(HISTOGRAM_BIN_COUNT).fill(0);
  const flatRange = minAvail === maxAvail;
  const span = maxAvail - minAvail;

  for (const a of availabilities) {
    const rawIdx = flatRange
      ? Math.floor(a * HISTOGRAM_BIN_COUNT)
      : Math.floor(((a - minAvail) / span) * HISTOGRAM_BIN_COUNT);
    const idx = Math.min(HISTOGRAM_BIN_COUNT - 1, Math.max(0, rawIdx));
    counts[idx] = (counts[idx] ?? 0) + 1;
  }

  const bins: AvailabilityBin[] = [];
  for (let i = 0; i < HISTOGRAM_BIN_COUNT; i += 1) {
    const rangeStart = flatRange ? i * 0.1 : minAvail + (i * span) / HISTOGRAM_BIN_COUNT;
    const rangeEnd =
      i === HISTOGRAM_BIN_COUNT - 1
        ? flatRange
          ? 1
          : maxAvail
        : flatRange
          ? (i + 1) * 0.1
          : minAvail + ((i + 1) * span) / HISTOGRAM_BIN_COUNT;
    bins.push({
      rangeStart,
      rangeEnd,
      count: counts[i] ?? 0,
    });
  }

  return bins;
}

export function runMonteCarloSimulation(config: SimulationConfig): SimulationResult {
  validateDomainConfig(config);

  const analyticalSystemAvailability = calculateAnalyticalAvailability(config.stages);
  const rng = createMulberry32(config.seed);

  const units: UnitRuntime[] = [];
  for (let s = 0; s < config.stages.length; s += 1) {
    const stage = config.stages[s];
    if (!stage) {
      continue;
    }
    for (const unit of stage.units) {
      units.push({
        stageIndex: s,
        stageId: stage.id,
        stageName: stage.name,
        unit,
        isUp: true,
        nextEventTime: 0,
        totalDownHours: 0,
        totalFailureCount: 0,
        totalDownWhileSystemDownHours: 0,
      });
    }
  }

  const stageUpCounts = new Array<number>(config.stages.length).fill(0);
  const iterOperationalAvailabilities = new Array<number>(config.iterations);
  const iterProductionAvailabilities = new Array<number>(config.iterations);

  let totalSystemDowntimeHours = 0;
  let totalSystemFailureCount = 0;
  let totalEvents = 0;

  for (let iter = 0; iter < config.iterations; iter += 1) {
    for (let s = 0; s < config.stages.length; s += 1) {
      const stage = config.stages[s];
      stageUpCounts[s] = stage ? stage.units.length : 0;
    }

    for (const unitRuntime of units) {
      unitRuntime.isUp = true;
      unitRuntime.nextEventTime = sampleExponential(unitRuntime.unit.mttfHours, rng);
    }

    let t = 0;
    let iterSystemUpHours = 0;
    let iterSystemProductionHours = 0;

    while (t < config.horizonHours) {
      let earliestEventTime = Number.POSITIVE_INFINITY;
      for (const unitRuntime of units) {
        if (unitRuntime.nextEventTime < earliestEventTime) {
          earliestEventTime = unitRuntime.nextEventTime;
        }
      }

      const tNext = Math.min(earliestEventTime, config.horizonHours);
      const dt = Math.max(0, tNext - t);

      if (dt > 0) {
        const { isUp, throughput } = evaluateSystemState(config.stages, stageUpCounts);
        if (isUp) {
          iterSystemUpHours += dt;
        } else {
          totalSystemDowntimeHours += dt;
        }
        iterSystemProductionHours += throughput * dt;

        for (const unitRuntime of units) {
          if (!unitRuntime.isUp) {
            unitRuntime.totalDownHours += dt;
            if (!isUp) {
              unitRuntime.totalDownWhileSystemDownHours += dt;
            }
          }
        }
      }

      t = tNext;
      if (t >= config.horizonHours) {
        break;
      }

      const wasSystemUp = isSystemOperational(config.stages, stageUpCounts);
      const zeroMttrFailedUnits: UnitRuntime[] = [];

      for (const unitRuntime of units) {
        if (unitRuntime.nextEventTime <= t) {
          totalEvents += 1;
          if (totalEvents > MAX_TOTAL_EVENTS) {
            throw new SimulationBudgetError(
              `Simulation exceeded maximum event budget of ${String(MAX_TOTAL_EVENTS)} events.`
            );
          }

          if (unitRuntime.isUp) {
            unitRuntime.isUp = false;
            stageUpCounts[unitRuntime.stageIndex] =
              (stageUpCounts[unitRuntime.stageIndex] ?? 0) - 1;
            unitRuntime.totalFailureCount += 1;

            if (unitRuntime.unit.mttrHours === 0) {
              zeroMttrFailedUnits.push(unitRuntime);
            } else {
              unitRuntime.nextEventTime = t + sampleExponential(unitRuntime.unit.mttrHours, rng);
            }
          } else {
            unitRuntime.isUp = true;
            stageUpCounts[unitRuntime.stageIndex] =
              (stageUpCounts[unitRuntime.stageIndex] ?? 0) + 1;
            unitRuntime.nextEventTime = t + sampleExponential(unitRuntime.unit.mttfHours, rng);
          }
        }
      }

      const isSystemUpNow = isSystemOperational(config.stages, stageUpCounts);
      if (wasSystemUp && !isSystemUpNow) {
        totalSystemFailureCount += 1;
      }

      for (const unitRuntime of zeroMttrFailedUnits) {
        unitRuntime.isUp = true;
        stageUpCounts[unitRuntime.stageIndex] =
          (stageUpCounts[unitRuntime.stageIndex] ?? 0) + 1;
        unitRuntime.nextEventTime = t + sampleExponential(unitRuntime.unit.mttfHours, rng);
      }
    }

    iterOperationalAvailabilities[iter] = Math.min(
      1,
      Math.max(0, iterSystemUpHours / config.horizonHours)
    );
    iterProductionAvailabilities[iter] = Math.min(
      1,
      Math.max(0, iterSystemProductionHours / config.horizonHours)
    );
  }

  let availabilitySum = 0;
  for (const avail of iterOperationalAvailabilities) {
    availabilitySum += avail;
  }

  let productionAvailabilitySum = 0;
  for (const prodAvail of iterProductionAvailabilities) {
    productionAvailabilitySum += prodAvail;
  }

  const meanOperationalAvailability = Math.min(1, availabilitySum / config.iterations);
  const meanProductionAvailability = Math.min(1, productionAvailabilitySum / config.iterations);
  const meanDowntimeHours = totalSystemDowntimeHours / config.iterations;
  const meanFailureCount = totalSystemFailureCount / config.iterations;
  const meanLostProductionHours = (1 - meanProductionAvailability) * config.horizonHours;

  let stdDevAvailability = 0;
  if (config.iterations > 1) {
    let squaredDiffSum = 0;
    for (const avail of iterOperationalAvailabilities) {
      const diff = avail - meanOperationalAvailability;
      squaredDiffSum += diff * diff;
    }
    stdDevAvailability = Math.sqrt(squaredDiffSum / config.iterations);
  }

  const sortedAvailabilities = [...iterOperationalAvailabilities].sort((a, b) => a - b);
  const p10Availability = interpolatePercentile(sortedAvailabilities, 0.1);
  const p50Availability = interpolatePercentile(sortedAvailabilities, 0.5);
  const p90Availability = interpolatePercentile(sortedAvailabilities, 0.9);

  const minAvail = sortedAvailabilities[0] ?? 0;
  const maxAvail = sortedAvailabilities[sortedAvailabilities.length - 1] ?? 0;
  const histogram = buildHistogram(iterOperationalAvailabilities, minAvail, maxAvail);

  const unitMetrics: UnitMetricResult[] = units.map((unitRuntime) => {
    const unitMeanDowntimeHours = unitRuntime.totalDownHours / config.iterations;
    const unitMeanAvailability = 1 - unitMeanDowntimeHours / config.horizonHours;
    const unitMeanFailureCount = unitRuntime.totalFailureCount / config.iterations;
    const criticalityIndex =
      totalSystemDowntimeHours === 0
        ? 0
        : unitRuntime.totalDownWhileSystemDownHours / totalSystemDowntimeHours;

    return {
      stageId: unitRuntime.stageId,
      stageName: unitRuntime.stageName,
      unitId: unitRuntime.unit.id,
      unitName: unitRuntime.unit.name,
      meanAvailability: unitMeanAvailability,
      meanDowntimeHours: unitMeanDowntimeHours,
      meanFailureCount: unitMeanFailureCount,
      criticalityIndex,
    };
  });

  return {
    seed: config.seed,
    horizonHours: config.horizonHours,
    iterations: config.iterations,
    analyticalSystemAvailability,
    summary: {
      meanOperationalAvailability,
      meanProductionAvailability,
      p10Availability,
      p50Availability,
      p90Availability,
      stdDevAvailability,
      meanDowntimeHours,
      meanFailureCount,
      meanLostProductionHours,
    },
    unitMetrics,
    histogram,
  };
}
