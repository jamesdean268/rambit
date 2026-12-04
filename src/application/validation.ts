import type {
  RedundancyMode,
  SimulationConfig,
  StageConfig,
  UnitConfig,
} from '../domain/index.js';
import type { SeedProvider } from './ports.js';

const DEFAULT_HORIZON_HOURS = 8760;
const MIN_HORIZON_HOURS = 1;
const MAX_HORIZON_HOURS = 87_600;

const DEFAULT_ITERATIONS = 1000;
const MIN_ITERATIONS = 1;
const MAX_ITERATIONS = 10_000;

const MAX_SEED = 4_294_967_295;
const MAX_STAGES = 20;
const MAX_UNITS_PER_STAGE = 50;
const MAX_TOTAL_UNITS = 100;
const MAX_LABEL_LENGTH = 100;

const MIN_MTTF_HOURS = 1;
const MAX_MTTF_HOURS = 1_000_000;
const MIN_MTTR_HOURS = 0;
const MAX_MTTR_HOURS = 100_000;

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

function isValidRedundancyMode(value: unknown): value is RedundancyMode {
  return value === 'series' || value === 'parallel' || value === 'k-out-of-n';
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

function validateUnit(
  rawUnit: unknown,
  stageIndex: number,
  unitIndex: number,
  unitIds: Set<string>,
  errors: string[]
): UnitConfig | null {
  const prefix = `stages[${String(stageIndex)}].units[${String(unitIndex)}]`;
  if (!isPlainRecord(rawUnit)) {
    errors.push(`${prefix} must be an object.`);
    return null;
  }

  const id = validateLabel(rawUnit['id'], `${prefix}.id`, errors);
  if (id !== null) {
    if (unitIds.has(id)) {
      errors.push(`${prefix}.id ("${id}") must be unique within the stage.`);
    } else {
      unitIds.add(id);
    }
  }

  const name = validateLabel(rawUnit['name'], `${prefix}.name`, errors);

  const rawMttf = rawUnit['mttfHours'];
  if (
    typeof rawMttf !== 'number' ||
    !Number.isFinite(rawMttf) ||
    rawMttf < MIN_MTTF_HOURS ||
    rawMttf > MAX_MTTF_HOURS
  ) {
    errors.push(
      `${prefix}.mttfHours must be a finite number between ${String(MIN_MTTF_HOURS)} and ${String(MAX_MTTF_HOURS)}.`
    );
  }

  const rawMttr = rawUnit['mttrHours'];
  if (
    typeof rawMttr !== 'number' ||
    !Number.isFinite(rawMttr) ||
    rawMttr < MIN_MTTR_HOURS ||
    rawMttr > MAX_MTTR_HOURS
  ) {
    errors.push(
      `${prefix}.mttrHours must be a finite number between ${String(MIN_MTTR_HOURS)} and ${String(MAX_MTTR_HOURS)}.`
    );
  }

  if (
    id === null ||
    name === null ||
    typeof rawMttf !== 'number' ||
    !Number.isFinite(rawMttf) ||
    rawMttf < MIN_MTTF_HOURS ||
    rawMttf > MAX_MTTF_HOURS ||
    typeof rawMttr !== 'number' ||
    !Number.isFinite(rawMttr) ||
    rawMttr < MIN_MTTR_HOURS ||
    rawMttr > MAX_MTTR_HOURS
  ) {
    return null;
  }

  return {
    id,
    name,
    mttfHours: rawMttf,
    mttrHours: rawMttr,
  };
}

function validateStage(
  rawStage: unknown,
  stageIndex: number,
  stageIds: Set<string>,
  errors: string[]
): { readonly stage: StageConfig | null; readonly unitCount: number } {
  const prefix = `stages[${String(stageIndex)}]`;
  if (!isPlainRecord(rawStage)) {
    errors.push(`${prefix} must be an object.`);
    return { stage: null, unitCount: 0 };
  }

  const id = validateLabel(rawStage['id'], `${prefix}.id`, errors);
  if (id !== null) {
    if (stageIds.has(id)) {
      errors.push(`${prefix}.id ("${id}") must be unique across stages.`);
    } else {
      stageIds.add(id);
    }
  }

  const name = validateLabel(rawStage['name'], `${prefix}.name`, errors);

  const rawRedundancy = rawStage['redundancy'];
  const redundancyValid = isValidRedundancyMode(rawRedundancy);
  if (!redundancyValid) {
    errors.push(`${prefix}.redundancy must be 'series', 'parallel', or 'k-out-of-n'.`);
  }

  const rawUnits = rawStage['units'];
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
      const unit = validateUnit(rawUnits[uIdx], stageIndex, uIdx, unitIds, errors);
      if (unit !== null) {
        validatedUnits.push(unit);
      }
    }
    if (validatedUnits.length === rawUnits.length) {
      units = validatedUnits;
    }
  }

  let requiredUnits: number | null = null;
  const rawRequiredUnits = rawStage['requiredUnits'];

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
  const rawDegradedCredit = rawStage['degradedCredit'];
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
  const rawHorizon = input['horizonHours'];
  if (rawHorizon !== undefined) {
    if (
      typeof rawHorizon !== 'number' ||
      !Number.isFinite(rawHorizon) ||
      rawHorizon < MIN_HORIZON_HOURS ||
      rawHorizon > MAX_HORIZON_HOURS
    ) {
      errors.push(
        `horizonHours must be a finite number between ${String(MIN_HORIZON_HOURS)} and ${String(MAX_HORIZON_HOURS)}.`
      );
    } else {
      horizonHours = rawHorizon;
    }
  }

  let iterations = DEFAULT_ITERATIONS;
  const rawIterations = input['iterations'];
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
  const rawSeed = input['seed'];
  if (rawSeed !== undefined) {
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

  const rawStages = input['stages'];
  const validatedStages: StageConfig[] = [];
  if (!Array.isArray(rawStages) || rawStages.length < 1 || rawStages.length > MAX_STAGES) {
    errors.push(`stages must be an array with 1 to ${String(MAX_STAGES)} stages.`);
  } else {
    const stageIds = new Set<string>();
    let totalUnits = 0;

    for (let sIdx = 0; sIdx < rawStages.length; sIdx += 1) {
      const { stage, unitCount } = validateStage(rawStages[sIdx], sIdx, stageIds, errors);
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
    seed: resolvedSeed === 0 ? 0 : resolvedSeed,
    stages: validatedStages,
  };
}
