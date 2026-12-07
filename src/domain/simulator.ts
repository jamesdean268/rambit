import { calculateAnalyticalAvailability } from './analytical.js';
import { isEquipmentType } from './equipment.js';
import {
  createMulberry32,
  getImpliedMttfHours,
  sampleFailureTime,
  sampleRepairTime,
} from './prng.js';
import {
  DomainValidationError,
  FLOW_UNITS,
  MAX_TOTAL_EVENTS,
  SimulationBudgetError,
  type AvailabilityBin,
  type SimulationConfig,
  type SimulationResult,
  type StageConfig,
  type StageMetricResult,
  type UnitConfig,
  type UnitMetricResult,
} from './types.js';

const HISTOGRAM_BIN_COUNT = 10;

type UnitState = 'UP' | 'UNPLANNED_DOWN' | 'PLANNED_DOWN';

interface UnitRuntime {
  readonly stageIndex: number;
  readonly stageId: string;
  readonly stageName: string;
  readonly unit: UnitConfig;
  readonly impliedMttfHours: number;
  state: UnitState;
  nextFailureTime: number;
  nextRepairEndTime: number;
  nextPmStartTime: number;
  nextPmEndTime: number;
  nextEventTime: number;
  totalPlannedDownHours: number;
  totalUnplannedDownHours: number;
  totalFailureCount: number;
  totalPmCount: number;
  totalDownWhileSystemDownHours: number;
}

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function clamp01(value: number): number {
  const clamped = Math.min(1, Math.max(0, value));
  return clamped === 0 ? 0 : clamped;
}

function getEffectiveRequiredUnits(stage: StageConfig): number {
  switch (stage.redundancy) {
    case 'series':
      return stage.units.length;
    case 'parallel':
      return 1;
    case 'k-out-of-n':
      return stage.requiredUnits;
  }
}

function validateDomainConfig(config: SimulationConfig): void {
  if (!Number.isFinite(config.horizonHours) || config.horizonHours <= 0) {
    throw new DomainValidationError('horizonHours must be a finite number > 0.');
  }
  if (!Number.isInteger(config.iterations) || config.iterations < 1) {
    throw new DomainValidationError('iterations must be an integer >= 1.');
  }
  if (!Number.isInteger(config.seed) || config.seed < 0 || config.seed > 4_294_967_295) {
    throw new DomainValidationError('seed must be a uint32 integer.');
  }
  if (!(FLOW_UNITS as readonly string[]).includes(config.flowUnit)) {
    throw new DomainValidationError(`Invalid flowUnit "${config.flowUnit}".`);
  }
  if (
    config.plantDesignRate !== null &&
    (!Number.isFinite(config.plantDesignRate) || config.plantDesignRate <= 0)
  ) {
    throw new DomainValidationError('plantDesignRate must be null or a finite number > 0.');
  }
  if (config.stages.length === 0) {
    throw new DomainValidationError('stages must contain at least one stage.');
  }

  const seenStageIds = new Set<string>();
  for (const stage of config.stages) {
    const trimmedStageId = stage.id.trim();
    if (trimmedStageId.length === 0) {
      throw new DomainValidationError('Stage id must be non-empty.');
    }
    if (seenStageIds.has(trimmedStageId)) {
      throw new DomainValidationError(`Duplicate stage id "${trimmedStageId}".`);
    }
    seenStageIds.add(trimmedStageId);

    if (stage.units.length === 0) {
      throw new DomainValidationError(`Stage "${stage.id}" must contain at least one unit.`);
    }

    switch (stage.redundancy) {
      case 'series':
        if (stage.requiredUnits !== stage.units.length) {
          throw new DomainValidationError(
            `Series stage "${stage.id}" must have requiredUnits equal to units.length.`
          );
        }
        if (stage.degradedCredit) {
          throw new DomainValidationError(
            `Series stage "${stage.id}" cannot have degradedCredit=true.`
          );
        }
        break;
      case 'parallel':
        if (stage.requiredUnits !== 1) {
          throw new DomainValidationError(
            `Parallel stage "${stage.id}" must have requiredUnits equal to 1.`
          );
        }
        if (stage.degradedCredit) {
          throw new DomainValidationError(
            `Parallel stage "${stage.id}" cannot have degradedCredit=true.`
          );
        }
        break;
      case 'k-out-of-n':
        if (
          !Number.isInteger(stage.requiredUnits) ||
          stage.requiredUnits < 1 ||
          stage.requiredUnits > stage.units.length
        ) {
          throw new DomainValidationError(
            `k-out-of-n stage "${stage.id}" must have integer requiredUnits between 1 and ${String(stage.units.length)}.`
          );
        }
        break;
      default:
        throw new DomainValidationError(`Invalid stage redundancy mode.`);
    }

    const seenUnitIds = new Set<string>();
    for (const unit of stage.units) {
      const trimmedUnitId = unit.id.trim();
      if (trimmedUnitId.length === 0) {
        throw new DomainValidationError(`Unit id in stage "${stage.id}" must be non-empty.`);
      }
      if (seenUnitIds.has(trimmedUnitId)) {
        throw new DomainValidationError(
          `Duplicate unit id "${trimmedUnitId}" in stage "${stage.id}".`
        );
      }
      seenUnitIds.add(trimmedUnitId);

      if (!isEquipmentType(unit.equipmentType)) {
        throw new DomainValidationError(
          `Unit "${unit.id}" has invalid equipmentType "${String(unit.equipmentType)}".`
        );
      }
      if (!Number.isFinite(unit.capacity) || unit.capacity <= 0) {
        throw new DomainValidationError(`Unit "${unit.id}" must have finite capacity > 0.`);
      }

      // Validates exponential/weibull parameters and finite implied MTTF > 0
      getImpliedMttfHours(unit.failureDist);

      const repairType: unknown = unit.repairDist.type;
      if (repairType !== 'exponential' && repairType !== 'fixed') {
        throw new DomainValidationError(`Unit "${unit.id}" has invalid repair distribution type.`);
      }
      if (!Number.isFinite(unit.repairDist.mttrHours) || unit.repairDist.mttrHours < 0) {
        throw new DomainValidationError(
          `Unit "${unit.id}" must have finite repairDist.mttrHours >= 0.`
        );
      }

      if (unit.pm !== null) {
        const { intervalHours, durationHours, startOffsetHours } = unit.pm;
        if (!Number.isFinite(intervalHours) || intervalHours <= 0) {
          throw new DomainValidationError(
            `Unit "${unit.id}" PM intervalHours must be a finite number > 0.`
          );
        }
        if (!Number.isFinite(durationHours) || durationHours <= 0 || durationHours >= intervalHours) {
          throw new DomainValidationError(
            `Unit "${unit.id}" PM durationHours must satisfy 0 < durationHours < intervalHours.`
          );
        }
        if (!Number.isFinite(startOffsetHours) || startOffsetHours < 0) {
          throw new DomainValidationError(
            `Unit "${unit.id}" PM startOffsetHours must be a finite number >= 0.`
          );
        }
        if (
          config.horizonHours + intervalHours <= config.horizonHours ||
          config.horizonHours + durationHours <= config.horizonHours
        ) {
          throw new DomainValidationError(
            `Unit "${unit.id}" PM schedule resolution is smaller than floating-point ULP at horizonHours.`
          );
        }
      }
    }
  }
}

function advancePmStartTime(
  currentPmStart: number,
  pmEnd: number,
  intervalHours: number
): number {
  if (currentPmStart > pmEnd) {
    return currentPmStart;
  }
  const steps = Math.floor((pmEnd - currentPmStart) / intervalHours) + 1;
  let next = currentPmStart + steps * intervalHours;
  while (next <= pmEnd) {
    next += intervalHours;
  }
  return next;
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
    const required = getEffectiveRequiredUnits(stage);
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
  return normalizeZero(loVal + (pos - lo) * (hiVal - loVal));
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
    const rangeStart = normalizeZero(
      flatRange ? i * 0.1 : minAvail + (i * span) / HISTOGRAM_BIN_COUNT
    );
    const rangeEnd = normalizeZero(
      i === HISTOGRAM_BIN_COUNT - 1
        ? flatRange
          ? 1
          : maxAvail
        : flatRange
          ? (i + 1) * 0.1
          : minAvail + ((i + 1) * span) / HISTOGRAM_BIN_COUNT
    );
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

  const analyticalSystemAvailability = clamp01(calculateAnalyticalAvailability(config.stages));
  const rng = createMulberry32(config.seed);

  const units: UnitRuntime[] = [];
  const stageNominalCapacities = new Array<number>(config.stages.length).fill(0);
  let maxBottleneckCapacity = Number.POSITIVE_INFINITY;

  for (let s = 0; s < config.stages.length; s += 1) {
    const stage = config.stages[s];
    if (!stage) {
      continue;
    }
    let stageNom = 0;
    for (const unit of stage.units) {
      stageNom += unit.capacity;
      units.push({
        stageIndex: s,
        stageId: stage.id,
        stageName: stage.name,
        unit,
        impliedMttfHours: getImpliedMttfHours(unit.failureDist),
        state: 'UP',
        nextFailureTime: 0,
        nextRepairEndTime: Number.POSITIVE_INFINITY,
        nextPmStartTime: Number.POSITIVE_INFINITY,
        nextPmEndTime: Number.POSITIVE_INFINITY,
        nextEventTime: 0,
        totalPlannedDownHours: 0,
        totalUnplannedDownHours: 0,
        totalFailureCount: 0,
        totalPmCount: 0,
        totalDownWhileSystemDownHours: 0,
      });
    }
    stageNominalCapacities[s] = stageNom;
    if (stageNom < maxBottleneckCapacity) {
      maxBottleneckCapacity = stageNom;
    }
  }

  const targetRate =
    config.plantDesignRate !== null ? config.plantDesignRate : maxBottleneckCapacity;

  const stageUpCounts = new Array<number>(config.stages.length).fill(0);
  const stagePlannedDownCounts = new Array<number>(config.stages.length).fill(0);
  const stageUpCapacities = new Array<number>(config.stages.length).fill(0);
  const stageOutputs = new Array<number>(config.stages.length).fill(0);
  const stageUpHours = new Array<number>(config.stages.length).fill(0);
  const stageDeliveredCapacityHours = new Array<number>(config.stages.length).fill(0);
  const stageBottleneckHours = new Array<number>(config.stages.length).fill(0);

  const iterOperationalAvailabilities = new Array<number>(config.iterations);
  const iterProductionAvailabilities = new Array<number>(config.iterations);
  const iterDeliveredCapacities = new Array<number>(config.iterations);

  let totalSystemDowntimeHours = 0;
  let totalSystemPlannedDowntimeHours = 0;
  let totalSystemUnplannedDowntimeHours = 0;
  let totalSystemFailureCount = 0;
  let totalEvents = 0;

  for (let iter = 0; iter < config.iterations; iter += 1) {
    for (let s = 0; s < config.stages.length; s += 1) {
      const stage = config.stages[s];
      stageUpCounts[s] = stage ? stage.units.length : 0;
      stagePlannedDownCounts[s] = 0;
    }

    for (const unitRuntime of units) {
      unitRuntime.state = 'UP';
      unitRuntime.nextFailureTime = sampleFailureTime(unitRuntime.unit.failureDist, rng);
      unitRuntime.nextRepairEndTime = Number.POSITIVE_INFINITY;
      unitRuntime.nextPmStartTime =
        unitRuntime.unit.pm !== null
          ? unitRuntime.unit.pm.startOffsetHours
          : Number.POSITIVE_INFINITY;
      unitRuntime.nextPmEndTime = Number.POSITIVE_INFINITY;
      unitRuntime.nextEventTime = Math.min(
        unitRuntime.nextFailureTime,
        unitRuntime.nextPmStartTime
      );
    }

    let t = 0;
    let iterSystemUpHours = 0;
    let iterDeliveredCapacityHours = 0;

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
        stageUpCapacities.fill(0);
        for (const unitRuntime of units) {
          if (unitRuntime.state === 'UP') {
            stageUpCapacities[unitRuntime.stageIndex] =
              (stageUpCapacities[unitRuntime.stageIndex] ?? 0) + unitRuntime.unit.capacity;
          }
        }

        let isSystemUp = true;
        let wouldBeUpWithoutPm = true;
        let minStageOutput = Number.POSITIVE_INFINITY;

        for (let s = 0; s < config.stages.length; s += 1) {
          const stage = config.stages[s];
          if (!stage) {
            continue;
          }
          const upCount = stageUpCounts[s] ?? 0;
          const plannedDownCount = stagePlannedDownCounts[s] ?? 0;
          const required = getEffectiveRequiredUnits(stage);
          const stageIsUp = upCount >= required;
          const sumUpCapacity = stageUpCapacities[s] ?? 0;

          if (!stageIsUp) {
            isSystemUp = false;
          } else {
            stageUpHours[s] = (stageUpHours[s] ?? 0) + dt;
          }

          if (upCount + plannedDownCount < required) {
            wouldBeUpWithoutPm = false;
          }

          let stageOutput: number;
          if (stageIsUp) {
            stageOutput = sumUpCapacity;
          } else if (stage.redundancy === 'k-out-of-n' && stage.degradedCredit) {
            stageOutput = sumUpCapacity;
          } else {
            stageOutput = 0;
          }

          stageOutputs[s] = stageOutput;
          stageDeliveredCapacityHours[s] = (stageDeliveredCapacityHours[s] ?? 0) + stageOutput * dt;
          if (stageOutput < minStageOutput) {
            minStageOutput = stageOutput;
          }
        }

        const throughput =
          config.plantDesignRate !== null
            ? Math.min(config.plantDesignRate, minStageOutput)
            : minStageOutput;

        iterDeliveredCapacityHours += throughput * dt;

        if (throughput < targetRate) {
          for (let s = 0; s < config.stages.length; s += 1) {
            const out = stageOutputs[s] ?? 0;
            if (out === minStageOutput && out < targetRate) {
              stageBottleneckHours[s] = (stageBottleneckHours[s] ?? 0) + dt;
            }
          }
        }

        if (isSystemUp) {
          iterSystemUpHours += dt;
        } else {
          totalSystemDowntimeHours += dt;
          if (wouldBeUpWithoutPm) {
            totalSystemPlannedDowntimeHours += dt;
          } else {
            totalSystemUnplannedDowntimeHours += dt;
          }
        }

        for (const unitRuntime of units) {
          if (unitRuntime.state === 'PLANNED_DOWN') {
            unitRuntime.totalPlannedDownHours += dt;
            if (!isSystemUp) {
              unitRuntime.totalDownWhileSystemDownHours += dt;
            }
          } else if (unitRuntime.state === 'UNPLANNED_DOWN') {
            unitRuntime.totalUnplannedDownHours += dt;
            if (!isSystemUp) {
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

          const sIdx = unitRuntime.stageIndex;
          const pmConfig = unitRuntime.unit.pm;

          if (unitRuntime.state === 'UP') {
            if (unitRuntime.nextFailureTime <= t) {
              unitRuntime.state = 'UNPLANNED_DOWN';
              stageUpCounts[sIdx] = (stageUpCounts[sIdx] ?? 0) - 1;
              unitRuntime.totalFailureCount += 1;
              unitRuntime.nextFailureTime = Number.POSITIVE_INFINITY;

              if (unitRuntime.unit.repairDist.mttrHours === 0) {
                unitRuntime.nextEventTime = Number.POSITIVE_INFINITY;
                zeroMttrFailedUnits.push(unitRuntime);
              } else {
                unitRuntime.nextRepairEndTime =
                  t + sampleRepairTime(unitRuntime.unit.repairDist, rng);
                unitRuntime.nextEventTime = unitRuntime.nextRepairEndTime;
              }
            } else if (pmConfig !== null) {
              unitRuntime.state = 'PLANNED_DOWN';
              stageUpCounts[sIdx] = (stageUpCounts[sIdx] ?? 0) - 1;
              stagePlannedDownCounts[sIdx] = (stagePlannedDownCounts[sIdx] ?? 0) + 1;
              unitRuntime.totalPmCount += 1;
              unitRuntime.nextFailureTime = Number.POSITIVE_INFINITY;
              unitRuntime.nextPmEndTime = t + pmConfig.durationHours;
              unitRuntime.nextPmStartTime = advancePmStartTime(
                unitRuntime.nextPmStartTime,
                unitRuntime.nextPmEndTime,
                pmConfig.intervalHours
              );
              unitRuntime.nextEventTime = unitRuntime.nextPmEndTime;
            }
          } else if (unitRuntime.state === 'PLANNED_DOWN') {
            unitRuntime.nextPmEndTime = Number.POSITIVE_INFINITY;
            unitRuntime.state = 'UP';
            stagePlannedDownCounts[sIdx] = (stagePlannedDownCounts[sIdx] ?? 0) - 1;
            stageUpCounts[sIdx] = (stageUpCounts[sIdx] ?? 0) + 1;
            unitRuntime.nextFailureTime = t + sampleFailureTime(unitRuntime.unit.failureDist, rng);
            unitRuntime.nextEventTime = Math.min(
              unitRuntime.nextFailureTime,
              unitRuntime.nextPmStartTime
            );
          } else {
            // state === 'UNPLANNED_DOWN'
            unitRuntime.nextRepairEndTime = Number.POSITIVE_INFINITY;
            if (pmConfig !== null && unitRuntime.nextPmStartTime <= t) {
              unitRuntime.state = 'PLANNED_DOWN';
              stagePlannedDownCounts[sIdx] = (stagePlannedDownCounts[sIdx] ?? 0) + 1;
              unitRuntime.totalPmCount += 1;
              unitRuntime.nextPmEndTime = t + pmConfig.durationHours;
              unitRuntime.nextPmStartTime = advancePmStartTime(
                unitRuntime.nextPmStartTime,
                unitRuntime.nextPmEndTime,
                pmConfig.intervalHours
              );
              unitRuntime.nextEventTime = unitRuntime.nextPmEndTime;
            } else {
              unitRuntime.state = 'UP';
              stageUpCounts[sIdx] = (stageUpCounts[sIdx] ?? 0) + 1;
              unitRuntime.nextFailureTime =
                t + sampleFailureTime(unitRuntime.unit.failureDist, rng);
              unitRuntime.nextEventTime = Math.min(
                unitRuntime.nextFailureTime,
                unitRuntime.nextPmStartTime
              );
            }
          }
        }
      }

      const isSystemUpNow = isSystemOperational(config.stages, stageUpCounts);
      if (wasSystemUp && !isSystemUpNow) {
        totalSystemFailureCount += 1;
      }

      for (const unitRuntime of zeroMttrFailedUnits) {
        const sIdx = unitRuntime.stageIndex;
        const pmConfig = unitRuntime.unit.pm;
        if (pmConfig !== null && unitRuntime.nextPmStartTime <= t) {
          unitRuntime.state = 'PLANNED_DOWN';
          stagePlannedDownCounts[sIdx] = (stagePlannedDownCounts[sIdx] ?? 0) + 1;
          unitRuntime.totalPmCount += 1;
          unitRuntime.nextPmEndTime = t + pmConfig.durationHours;
          unitRuntime.nextPmStartTime = advancePmStartTime(
            unitRuntime.nextPmStartTime,
            unitRuntime.nextPmEndTime,
            pmConfig.intervalHours
          );
          unitRuntime.nextEventTime = unitRuntime.nextPmEndTime;
        } else {
          unitRuntime.state = 'UP';
          stageUpCounts[sIdx] = (stageUpCounts[sIdx] ?? 0) + 1;
          unitRuntime.nextFailureTime = t + sampleFailureTime(unitRuntime.unit.failureDist, rng);
          unitRuntime.nextEventTime = Math.min(
            unitRuntime.nextFailureTime,
            unitRuntime.nextPmStartTime
          );
        }
      }
    }

    const iterOpAvail = clamp01(iterSystemUpHours / config.horizonHours);
    const iterDelivCap = normalizeZero(iterDeliveredCapacityHours / config.horizonHours);
    const iterProdAvail = clamp01(iterDelivCap / targetRate);

    iterOperationalAvailabilities[iter] = iterOpAvail;
    iterDeliveredCapacities[iter] = iterDelivCap;
    iterProductionAvailabilities[iter] = iterProdAvail;
  }

  let availabilitySum = 0;
  for (const avail of iterOperationalAvailabilities) {
    availabilitySum += avail;
  }

  let productionAvailabilitySum = 0;
  for (const prodAvail of iterProductionAvailabilities) {
    productionAvailabilitySum += prodAvail;
  }

  let deliveredCapacitySum = 0;
  for (const cap of iterDeliveredCapacities) {
    deliveredCapacitySum += cap;
  }

  const meanOperationalAvailability = clamp01(availabilitySum / config.iterations);
  const meanProductionAvailability = clamp01(productionAvailabilitySum / config.iterations);
  const meanDeliveredCapacity = normalizeZero(deliveredCapacitySum / config.iterations);
  const meanLostCapacity = normalizeZero(Math.max(0, targetRate - meanDeliveredCapacity));

  const meanPlannedDowntimeHours = normalizeZero(
    totalSystemPlannedDowntimeHours / config.iterations
  );
  const meanUnplannedDowntimeHours = normalizeZero(
    totalSystemUnplannedDowntimeHours / config.iterations
  );
  const meanDowntimeHours = normalizeZero(meanPlannedDowntimeHours + meanUnplannedDowntimeHours);
  const meanFailureCount = normalizeZero(totalSystemFailureCount / config.iterations);
  const meanLostProductionHours = normalizeZero(
    Math.max(0, (1 - meanProductionAvailability) * config.horizonHours)
  );

  let stdDevAvailability = 0;
  if (config.iterations > 1) {
    let squaredDiffSum = 0;
    for (const avail of iterOperationalAvailabilities) {
      const diff = avail - meanOperationalAvailability;
      squaredDiffSum += diff * diff;
    }
    stdDevAvailability = normalizeZero(Math.sqrt(squaredDiffSum / config.iterations));
  }

  const sortedAvailabilities = [...iterOperationalAvailabilities].sort((a, b) => a - b);
  const p10Availability = interpolatePercentile(sortedAvailabilities, 0.1);
  const p50Availability = interpolatePercentile(sortedAvailabilities, 0.5);
  const p90Availability = interpolatePercentile(sortedAvailabilities, 0.9);

  const minAvail = sortedAvailabilities[0] ?? 0;
  const maxAvail = sortedAvailabilities[sortedAvailabilities.length - 1] ?? 0;
  const histogram = buildHistogram(iterOperationalAvailabilities, minAvail, maxAvail);

  const totalHorizonHours = config.iterations * config.horizonHours;
  const stageMetrics: StageMetricResult[] = config.stages.map((stage, s) => ({
    stageId: stage.id,
    stageName: stage.name,
    redundancy: stage.redundancy,
    requiredUnits: getEffectiveRequiredUnits(stage),
    totalUnits: stage.units.length,
    nominalCapacity: normalizeZero(stageNominalCapacities[s] ?? 0),
    meanOperationalAvailability: clamp01((stageUpHours[s] ?? 0) / totalHorizonHours),
    meanDeliveredCapacity: normalizeZero((stageDeliveredCapacityHours[s] ?? 0) / totalHorizonHours),
    bottleneckShare: clamp01((stageBottleneckHours[s] ?? 0) / totalHorizonHours),
  }));

  const unitMetrics: UnitMetricResult[] = units.map((unitRuntime) => {
    const meanPlannedDown = normalizeZero(unitRuntime.totalPlannedDownHours / config.iterations);
    const meanUnplannedDown = normalizeZero(
      unitRuntime.totalUnplannedDownHours / config.iterations
    );
    const unitMeanDowntimeHours = normalizeZero(meanPlannedDown + meanUnplannedDown);
    const unitMeanAvailability = clamp01(1 - unitMeanDowntimeHours / config.horizonHours);
    const unitMeanFailureCount = normalizeZero(unitRuntime.totalFailureCount / config.iterations);
    const unitMeanPmCount = normalizeZero(unitRuntime.totalPmCount / config.iterations);
    const criticalityIndex =
      totalSystemDowntimeHours === 0
        ? 0
        : clamp01(unitRuntime.totalDownWhileSystemDownHours / totalSystemDowntimeHours);

    return {
      stageId: unitRuntime.stageId,
      stageName: unitRuntime.stageName,
      unitId: unitRuntime.unit.id,
      unitName: unitRuntime.unit.name,
      equipmentType: unitRuntime.unit.equipmentType,
      capacity: unitRuntime.unit.capacity,
      impliedMttfHours: unitRuntime.impliedMttfHours,
      mttrHours: normalizeZero(unitRuntime.unit.repairDist.mttrHours),
      meanAvailability: unitMeanAvailability,
      meanDowntimeHours: unitMeanDowntimeHours,
      meanPlannedDowntimeHours: meanPlannedDown,
      meanUnplannedDowntimeHours: meanUnplannedDown,
      meanFailureCount: unitMeanFailureCount,
      meanPlannedMaintenanceCount: unitMeanPmCount,
      criticalityIndex,
    };
  });

  return {
    seed: normalizeZero(config.seed),
    horizonHours: config.horizonHours,
    iterations: config.iterations,
    analyticalSystemAvailability,
    summary: {
      flowUnit: config.flowUnit,
      plantDesignRate: config.plantDesignRate,
      targetRate: normalizeZero(targetRate),
      meanOperationalAvailability,
      meanProductionAvailability,
      meanDeliveredCapacity,
      meanLostCapacity,
      p10Availability,
      p50Availability,
      p90Availability,
      stdDevAvailability,
      meanDowntimeHours,
      meanPlannedDowntimeHours,
      meanUnplannedDowntimeHours,
      meanFailureCount,
      meanLostProductionHours,
    },
    stageMetrics,
    unitMetrics,
    histogram,
  };
}
