import {
  FLOW_UNITS,
  isEquipmentType,
  type FailureDistribution,
  type FlowUnit,
  type PlannedMaintenanceConfig,
  type RedundancyMode,
  type RepairDistribution,
  type SimulationConfig,
  type StageConfig,
  type UnitConfig,
} from '../domain/index.js';
import type { SeedProvider } from './ports.js';

const DEFAULT_HORIZON_HOURS = 8760;
const MIN_HORIZON_HOURS = 1;
const MAX_HORIZON_HOURS = 87_600;

const DEFAULT_ITERATIONS = 1000;
const MIN_ITERATIONS = 1;
const MAX_ITERATIONS = 10_000;

const MAX_SEED = 4_294_967_295;
const DEFAULT_FLOW_UNIT: FlowUnit = 'MMscfd';
const MAX_RATE = 1_000_000_000;

const MAX_STAGES = 20;
const MAX_UNITS_PER_STAGE = 50;
const MAX_TOTAL_UNITS = 100;
const MAX_LABEL_LENGTH = 100;

const MIN_MTTF_HOURS = 1;
const MAX_MTTF_HOURS = 1_000_000;
const MIN_WEIBULL_BETA = 0.2;
const MAX_WEIBULL_BETA = 20;
const MIN_WEIBULL_ETA_HOURS = 1;
const MAX_WEIBULL_ETA_HOURS = 1_000_000;

const MIN_MTTR_HOURS = 0;
const MAX_MTTR_HOURS = 100_000;

const MIN_PM_INTERVAL_HOURS = 1;
const MAX_PM_INTERVAL_HOURS = 87_600;
const MIN_PM_START_OFFSET_HOURS = 0;
const MAX_PM_START_OFFSET_HOURS = 87_600;

export class ApplicationValidationError extends Error {
  readonly details: readonly string[];

  constructor(message: string, details: readonly string[] = []) {
    super(message);
    this.name = 'ApplicationValidationError';
    this.details = [...details];
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function ownProp(obj: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined;
}

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function isValidRedundancyMode(value: unknown): value is RedundancyMode {
  return value === 'series' || value === 'parallel' || value === 'k-out-of-n';
}

function isValidFlowUnit(value: unknown): value is FlowUnit {
  return typeof value === 'string' && (FLOW_UNITS as readonly string[]).includes(value);
}

function isFiniteInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function validateLabel(
  value: unknown,
  fieldPath: string,
  errors: string[]
): string | null {
  if (typeof value !== 'string') {
    errors.push(`${fieldPath} must be a string.`);
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > MAX_LABEL_LENGTH) {
    errors.push(
      `${fieldPath} must be a non-empty string of at most ${String(MAX_LABEL_LENGTH)} characters.`
    );
    return null;
  }
  return trimmed;
}

function validateFailureDistribution(
  rawDist: unknown,
  prefix: string,
  errors: string[]
): FailureDistribution | null {
  if (!isPlainRecord(rawDist)) {
    errors.push(`${prefix}.failureDist must be an object.`);
    return null;
  }

  const distType = ownProp(rawDist, 'type');
  if (distType === 'exponential') {
    const rawMttf = ownProp(rawDist, 'mttfHours');
    if (!isFiniteInRange(rawMttf, MIN_MTTF_HOURS, MAX_MTTF_HOURS)) {
      errors.push(
        `${prefix}.failureDist.mttfHours must be a finite number between ${String(MIN_MTTF_HOURS)} and ${String(MAX_MTTF_HOURS)}.`
      );
      return null;
    }
    return {
      type: 'exponential',
      mttfHours: normalizeZero(rawMttf),
    };
  }

  if (distType === 'weibull') {
    const rawBeta = ownProp(rawDist, 'beta');
    const rawEta = ownProp(rawDist, 'etaHours');
    const betaOk = isFiniteInRange(rawBeta, MIN_WEIBULL_BETA, MAX_WEIBULL_BETA);
    const etaOk = isFiniteInRange(rawEta, MIN_WEIBULL_ETA_HOURS, MAX_WEIBULL_ETA_HOURS);

    if (!betaOk) {
      errors.push(
        `${prefix}.failureDist.beta must be a finite number between ${String(MIN_WEIBULL_BETA)} and ${String(MAX_WEIBULL_BETA)}.`
      );
    }
    if (!etaOk) {
      errors.push(
        `${prefix}.failureDist.etaHours must be a finite number between ${String(MIN_WEIBULL_ETA_HOURS)} and ${String(MAX_WEIBULL_ETA_HOURS)}.`
      );
    }
    if (!betaOk || !etaOk) {
      return null;
    }
    return {
      type: 'weibull',
      beta: normalizeZero(rawBeta),
      etaHours: normalizeZero(rawEta),
    };
  }

  errors.push(`${prefix}.failureDist.type must be 'exponential' or 'weibull'.`);
  return null;
}

function validateRepairDistribution(
  rawDist: unknown,
  prefix: string,
  errors: string[]
): RepairDistribution | null {
  if (!isPlainRecord(rawDist)) {
    errors.push(`${prefix}.repairDist must be an object.`);
    return null;
  }

  const distType = ownProp(rawDist, 'type');
  if (distType !== 'exponential' && distType !== 'fixed') {
    errors.push(`${prefix}.repairDist.type must be 'exponential' or 'fixed'.`);
    return null;
  }

  const rawMttr = ownProp(rawDist, 'mttrHours');
  if (!isFiniteInRange(rawMttr, MIN_MTTR_HOURS, MAX_MTTR_HOURS)) {
    errors.push(
      `${prefix}.repairDist.mttrHours must be a finite number between ${String(MIN_MTTR_HOURS)} and ${String(MAX_MTTR_HOURS)}.`
    );
    return null;
  }

  return {
    type: distType,
    mttrHours: normalizeZero(rawMttr),
  };
}

function validatePlannedMaintenance(
  rawPm: unknown,
  prefix: string,
  horizonHours: number,
  errors: string[]
): { readonly valid: boolean; readonly value: PlannedMaintenanceConfig | null } {
  if (rawPm === undefined || rawPm === null) {
    return { valid: true, value: null };
  }

  if (!isPlainRecord(rawPm)) {
    errors.push(`${prefix}.pm must be null or an object.`);
    return { valid: false, value: null };
  }

  const rawInterval = ownProp(rawPm, 'intervalHours');
  const rawDuration = ownProp(rawPm, 'durationHours');
  const rawStartOffset = ownProp(rawPm, 'startOffsetHours');

  const intervalOk = isFiniteInRange(rawInterval, MIN_PM_INTERVAL_HOURS, MAX_PM_INTERVAL_HOURS);
  if (!intervalOk) {
    errors.push(
      `${prefix}.pm.intervalHours must be a finite number between ${String(MIN_PM_INTERVAL_HOURS)} and ${String(MAX_PM_INTERVAL_HOURS)}.`
    );
  }

  let durationOk = false;
  if (typeof rawDuration !== 'number' || !Number.isFinite(rawDuration) || rawDuration <= 0) {
    errors.push(`${prefix}.pm.durationHours must be a finite number > 0.`);
  } else if (intervalOk && rawDuration >= rawInterval) {
    errors.push(`${prefix}.pm.durationHours must be strictly less than pm.intervalHours.`);
  } else if (horizonHours + rawDuration <= horizonHours) {
    errors.push(`${prefix}.pm.durationHours is too small relative to horizonHours.`);
  } else {
    durationOk = true;
  }

  const startOffsetOk = isFiniteInRange(
    rawStartOffset,
    MIN_PM_START_OFFSET_HOURS,
    MAX_PM_START_OFFSET_HOURS
  );
  if (!startOffsetOk) {
    errors.push(
      `${prefix}.pm.startOffsetHours must be a finite number between ${String(MIN_PM_START_OFFSET_HOURS)} and ${String(MAX_PM_START_OFFSET_HOURS)}.`
    );
  }

  if (!intervalOk || !durationOk || !startOffsetOk) {
    return { valid: false, value: null };
  }

  return {
    valid: true,
    value: {
      intervalHours: normalizeZero(rawInterval),
      durationHours: normalizeZero(rawDuration as number),
      startOffsetHours: normalizeZero(rawStartOffset),
    },
  };
}

function validateUnit(
  rawUnit: unknown,
  stageIndex: number,
  unitIndex: number,
  unitIds: Set<string>,
  horizonHours: number,
  errors: string[]
): UnitConfig | null {
  const prefix = `stages[${String(stageIndex)}].units[${String(unitIndex)}]`;
  if (!isPlainRecord(rawUnit)) {
    errors.push(`${prefix} must be an object.`);
    return null;
  }

  const id = validateLabel(ownProp(rawUnit, 'id'), `${prefix}.id`, errors);
  if (id !== null) {
    if (unitIds.has(id)) {
      errors.push(`${prefix}.id ("${id}") must be unique within the stage.`);
    } else {
      unitIds.add(id);
    }
  }

  const name = validateLabel(ownProp(rawUnit, 'name'), `${prefix}.name`, errors);

  const rawEquipmentType = ownProp(rawUnit, 'equipmentType');
  const equipmentTypeValid = isEquipmentType(rawEquipmentType);
  if (!equipmentTypeValid) {
    errors.push(`${prefix}.equipmentType must be a supported oil & gas equipment type.`);
  }

  const rawCapacity = ownProp(rawUnit, 'capacity');
  const capacityValid =
    typeof rawCapacity === 'number' &&
    Number.isFinite(rawCapacity) &&
    rawCapacity > 0 &&
    rawCapacity <= MAX_RATE;
  if (!capacityValid) {
    errors.push(
      `${prefix}.capacity must be a finite number > 0 and <= ${String(MAX_RATE)}.`
    );
  }

  const failureDist = validateFailureDistribution(
    ownProp(rawUnit, 'failureDist'),
    prefix,
    errors
  );
  const repairDist = validateRepairDistribution(
    ownProp(rawUnit, 'repairDist'),
    prefix,
    errors
  );
  const pmResult = validatePlannedMaintenance(
    ownProp(rawUnit, 'pm'),
    prefix,
    horizonHours,
    errors
  );

  if (
    id === null ||
    name === null ||
    !equipmentTypeValid ||
    !capacityValid ||
    failureDist === null ||
    repairDist === null ||
    !pmResult.valid
  ) {
    return null;
  }

  return {
    id,
    name,
    equipmentType: rawEquipmentType,
    capacity: normalizeZero(rawCapacity),
    failureDist,
    repairDist,
    pm: pmResult.value,
  };
}

function validateStage(
  rawStage: unknown,
  stageIndex: number,
  stageIds: Set<string>,
  horizonHours: number,
  errors: string[]
): { readonly stage: StageConfig | null; readonly unitCount: number } {
  const prefix = `stages[${String(stageIndex)}]`;
  if (!isPlainRecord(rawStage)) {
    errors.push(`${prefix} must be an object.`);
    return { stage: null, unitCount: 0 };
  }

  const id = validateLabel(ownProp(rawStage, 'id'), `${prefix}.id`, errors);
  if (id !== null) {
    if (stageIds.has(id)) {
      errors.push(`${prefix}.id ("${id}") must be unique across stages.`);
    } else {
      stageIds.add(id);
    }
  }

  const name = validateLabel(ownProp(rawStage, 'name'), `${prefix}.name`, errors);

  const rawRedundancy = ownProp(rawStage, 'redundancy');
  const redundancyValid = isValidRedundancyMode(rawRedundancy);
  if (!redundancyValid) {
    errors.push(`${prefix}.redundancy must be 'series', 'parallel', or 'k-out-of-n'.`);
  }

  const rawUnits = ownProp(rawStage, 'units');
  let units: UnitConfig[] | null = null;
  let unitCount = 0;

  if (!Array.isArray(rawUnits) || rawUnits.length < 1 || rawUnits.length > MAX_UNITS_PER_STAGE) {
    errors.push(
      `${prefix}.units must be an array with 1 to ${String(MAX_UNITS_PER_STAGE)} units.`
    );
  } else {
    unitCount = rawUnits.length;
    const unitIds = new Set<string>();
    const validatedUnits: UnitConfig[] = [];
    for (let uIdx = 0; uIdx < rawUnits.length; uIdx += 1) {
      const unit = validateUnit(
        rawUnits[uIdx],
        stageIndex,
        uIdx,
        unitIds,
        horizonHours,
        errors
      );
      if (unit !== null) {
        validatedUnits.push(unit);
      }
    }
    if (validatedUnits.length === rawUnits.length) {
      units = validatedUnits;
    }
  }

  let requiredUnits: number | null = null;
  const rawRequiredUnits = ownProp(rawStage, 'requiredUnits');

  if (redundancyValid) {
    if (rawRedundancy === 'series') {
      if (rawRequiredUnits === undefined) {
        requiredUnits = unitCount;
      } else if (
        typeof rawRequiredUnits !== 'number' ||
        !Number.isInteger(rawRequiredUnits) ||
        rawRequiredUnits !== unitCount
      ) {
        errors.push(
          `${prefix}.requiredUnits must equal units.length (${String(unitCount)}) when redundancy is 'series'.`
        );
      } else {
        requiredUnits = rawRequiredUnits;
      }
    } else if (rawRedundancy === 'parallel') {
      if (rawRequiredUnits === undefined) {
        requiredUnits = 1;
      } else if (rawRequiredUnits !== 1) {
        errors.push(`${prefix}.requiredUnits must equal 1 when redundancy is 'parallel'.`);
      } else {
        requiredUnits = 1;
      }
    } else {
      if (
        typeof rawRequiredUnits !== 'number' ||
        !Number.isInteger(rawRequiredUnits) ||
        rawRequiredUnits < 1 ||
        (unitCount > 0 && rawRequiredUnits > unitCount)
      ) {
        errors.push(
          `${prefix}.requiredUnits must be an integer between 1 and units.length for 'k-out-of-n'.`
        );
      } else {
        requiredUnits = rawRequiredUnits;
      }
    }
  }

  let degradedCredit = false;
  const rawDegradedCredit = ownProp(rawStage, 'degradedCredit');
  if (rawDegradedCredit !== undefined) {
    if (typeof rawDegradedCredit !== 'boolean') {
      errors.push(`${prefix}.degradedCredit must be a boolean.`);
    } else {
      degradedCredit = rawDegradedCredit;
      if (degradedCredit && redundancyValid && rawRedundancy !== 'k-out-of-n') {
        errors.push(
          `${prefix}.degradedCredit may only be true when redundancy is 'k-out-of-n'.`
        );
      }
    }
  }

  if (
    id === null ||
    name === null ||
    !redundancyValid ||
    units === null ||
    requiredUnits === null
  ) {
    return { stage: null, unitCount };
  }

  return {
    stage: {
      id,
      name,
      redundancy: rawRedundancy,
      requiredUnits,
      degradedCredit,
      units,
    },
    unitCount,
  };
}

export function validateSimulationInput(
  input: unknown,
  seedProvider: SeedProvider
): SimulationConfig {
  if (!isPlainRecord(input)) {
    throw new ApplicationValidationError('Request body must be a JSON object.', [
      'Request body must be a JSON object.',
    ]);
  }

  const errors: string[] = [];

  let horizonHours = DEFAULT_HORIZON_HOURS;
  const rawHorizon = ownProp(input, 'horizonHours');
  if (rawHorizon !== undefined) {
    if (!isFiniteInRange(rawHorizon, MIN_HORIZON_HOURS, MAX_HORIZON_HOURS)) {
      errors.push(
        `horizonHours must be a finite number between ${String(MIN_HORIZON_HOURS)} and ${String(MAX_HORIZON_HOURS)}.`
      );
    } else {
      horizonHours = normalizeZero(rawHorizon);
    }
  }

  let iterations = DEFAULT_ITERATIONS;
  const rawIterations = ownProp(input, 'iterations');
  if (rawIterations !== undefined) {
    if (
      typeof rawIterations !== 'number' ||
      !Number.isInteger(rawIterations) ||
      rawIterations < MIN_ITERATIONS ||
      rawIterations > MAX_ITERATIONS
    ) {
      errors.push(
        `iterations must be an integer between ${String(MIN_ITERATIONS)} and ${String(MAX_ITERATIONS)}.`
      );
    } else {
      iterations = rawIterations;
    }
  }

  let explicitSeed: number | undefined;
  const rawSeed = ownProp(input, 'seed');
  if (rawSeed !== undefined && rawSeed !== null) {
    if (
      typeof rawSeed !== 'number' ||
      !Number.isInteger(rawSeed) ||
      rawSeed < 0 ||
      rawSeed > MAX_SEED
    ) {
      errors.push(`seed must be an integer between 0 and ${String(MAX_SEED)}.`);
    } else {
      explicitSeed = rawSeed;
    }
  }

  let flowUnit: FlowUnit = DEFAULT_FLOW_UNIT;
  const rawFlowUnit = ownProp(input, 'flowUnit');
  if (rawFlowUnit !== undefined) {
    if (!isValidFlowUnit(rawFlowUnit)) {
      errors.push(`flowUnit must be one of ${FLOW_UNITS.join(', ')}.`);
    } else {
      flowUnit = rawFlowUnit;
    }
  }

  let plantDesignRate: number | null = null;
  const rawPlantDesignRate = ownProp(input, 'plantDesignRate');
  if (rawPlantDesignRate !== undefined && rawPlantDesignRate !== null) {
    if (
      typeof rawPlantDesignRate !== 'number' ||
      !Number.isFinite(rawPlantDesignRate) ||
      rawPlantDesignRate <= 0 ||
      rawPlantDesignRate > MAX_RATE
    ) {
      errors.push(
        `plantDesignRate must be null or a finite number > 0 and <= ${String(MAX_RATE)}.`
      );
    } else {
      plantDesignRate = normalizeZero(rawPlantDesignRate);
    }
  }

  const rawStages = ownProp(input, 'stages');
  const validatedStages: StageConfig[] = [];
  if (!Array.isArray(rawStages) || rawStages.length < 1 || rawStages.length > MAX_STAGES) {
    errors.push(`stages must be an array with 1 to ${String(MAX_STAGES)} stages.`);
  } else {
    const stageIds = new Set<string>();
    let totalUnits = 0;

    for (let sIdx = 0; sIdx < rawStages.length; sIdx += 1) {
      const { stage, unitCount } = validateStage(
        rawStages[sIdx],
        sIdx,
        stageIds,
        horizonHours,
        errors
      );
      totalUnits += unitCount;
      if (stage !== null) {
        validatedStages.push(stage);
      }
    }

    if (totalUnits > MAX_TOTAL_UNITS) {
      errors.push(`Total units across all stages must not exceed ${String(MAX_TOTAL_UNITS)}.`);
    }
  }

  if (errors.length > 0) {
    throw new ApplicationValidationError('Invalid simulation input.', errors);
  }

  const resolvedSeed = explicitSeed !== undefined ? explicitSeed : seedProvider.nextSeed();
  if (!Number.isInteger(resolvedSeed) || resolvedSeed < 0 || resolvedSeed > MAX_SEED) {
    throw new ApplicationValidationError('SeedProvider returned an invalid uint32 seed.', [
      `seed must be an integer between 0 and ${String(MAX_SEED)}.`,
    ]);
  }

  return {
    horizonHours,
    iterations,
    seed: normalizeZero(resolvedSeed),
    flowUnit,
    plantDesignRate,
    stages: validatedStages,
  };
}
