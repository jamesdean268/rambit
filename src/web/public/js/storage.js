import { EQUIPMENT_TYPES, FLOW_UNITS, buildGasCompressionFacilityPreset } from './presets.js';

export const STORAGE_CONFIG_KEY = 'rambit.plantConfig.v1';
export const STORAGE_THEME_KEY = 'rambit.theme';

const MIN_HORIZON_HOURS = 1;
const MAX_HORIZON_HOURS = 87_600;
const MIN_ITERATIONS = 1;
const MAX_ITERATIONS = 10_000;
const MAX_SEED = 4_294_967_295;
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

function isPlainRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function ownProp(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined;
}

function isFiniteInRange(value, min, max) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function validateLabel(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > MAX_LABEL_LENGTH) {
    return null;
  }
  return trimmed;
}

function validateFailureDist(raw) {
  if (!isPlainRecord(raw)) {
    return null;
  }
  const type = ownProp(raw, 'type');
  if (type === 'exponential') {
    const mttfHours = ownProp(raw, 'mttfHours');
    if (!isFiniteInRange(mttfHours, MIN_MTTF_HOURS, MAX_MTTF_HOURS)) {
      return null;
    }
    return { type: 'exponential', mttfHours };
  }
  if (type === 'weibull') {
    const beta = ownProp(raw, 'beta');
    const etaHours = ownProp(raw, 'etaHours');
    if (
      !isFiniteInRange(beta, MIN_WEIBULL_BETA, MAX_WEIBULL_BETA) ||
      !isFiniteInRange(etaHours, MIN_WEIBULL_ETA_HOURS, MAX_WEIBULL_ETA_HOURS)
    ) {
      return null;
    }
    return { type: 'weibull', beta, etaHours };
  }
  return null;
}

function validateRepairDist(raw) {
  if (!isPlainRecord(raw)) {
    return null;
  }
  const type = ownProp(raw, 'type');
  if (type !== 'exponential' && type !== 'fixed') {
    return null;
  }
  const mttrHours = ownProp(raw, 'mttrHours');
  if (!isFiniteInRange(mttrHours, MIN_MTTR_HOURS, MAX_MTTR_HOURS)) {
    return null;
  }
  return { type, mttrHours: mttrHours === 0 ? 0 : mttrHours };
}

function validatePm(raw, horizonHours) {
  if (raw === null || raw === undefined) {
    return { valid: true, value: null };
  }
  if (!isPlainRecord(raw)) {
    return { valid: false, value: null };
  }
  const intervalHours = ownProp(raw, 'intervalHours');
  const durationHours = ownProp(raw, 'durationHours');
  const startOffsetHours = ownProp(raw, 'startOffsetHours');
  if (
    !isFiniteInRange(intervalHours, MIN_PM_INTERVAL_HOURS, MAX_PM_INTERVAL_HOURS) ||
    typeof durationHours !== 'number' ||
    !Number.isFinite(durationHours) ||
    durationHours <= 0 ||
    durationHours >= intervalHours ||
    horizonHours + durationHours <= horizonHours ||
    !isFiniteInRange(startOffsetHours, MIN_PM_START_OFFSET_HOURS, MAX_PM_START_OFFSET_HOURS)
  ) {
    return { valid: false, value: null };
  }
  return {
    valid: true,
    value: {
      intervalHours,
      durationHours,
      startOffsetHours: startOffsetHours === 0 ? 0 : startOffsetHours,
    },
  };
}

function validateUnit(raw, seenIds, horizonHours) {
  if (!isPlainRecord(raw)) {
    return null;
  }
  const id = validateLabel(ownProp(raw, 'id'));
  if (id === null || seenIds.has(id)) {
    return null;
  }
  seenIds.add(id);

  const name = validateLabel(ownProp(raw, 'name'));
  if (name === null) {
    return null;
  }
  const equipmentType = ownProp(raw, 'equipmentType');
  if (typeof equipmentType !== 'string' || !EQUIPMENT_TYPES.includes(equipmentType)) {
    return null;
  }
  const capacity = ownProp(raw, 'capacity');
  if (typeof capacity !== 'number' || !Number.isFinite(capacity) || capacity <= 0 || capacity > MAX_RATE) {
    return null;
  }
  const failureDist = validateFailureDist(ownProp(raw, 'failureDist'));
  if (!failureDist) {
    return null;
  }
  const repairDist = validateRepairDist(ownProp(raw, 'repairDist'));
  if (!repairDist) {
    return null;
  }
  const pmResult = validatePm(ownProp(raw, 'pm'), horizonHours);
  if (!pmResult.valid) {
    return null;
  }

  return {
    id,
    name,
    equipmentType,
    capacity,
    failureDist,
    repairDist,
    pm: pmResult.value,
  };
}

function validateStage(raw, seenStageIds, horizonHours) {
  if (!isPlainRecord(raw)) {
    return null;
  }
  const id = validateLabel(ownProp(raw, 'id'));
  if (id === null || seenStageIds.has(id)) {
    return null;
  }
  seenStageIds.add(id);

  const name = validateLabel(ownProp(raw, 'name'));
  if (name === null) {
    return null;
  }
  const redundancy = ownProp(raw, 'redundancy');
  if (redundancy !== 'series' && redundancy !== 'parallel' && redundancy !== 'k-out-of-n') {
    return null;
  }
  const rawUnits = ownProp(raw, 'units');
  if (!Array.isArray(rawUnits) || rawUnits.length < 1 || rawUnits.length > MAX_UNITS_PER_STAGE) {
    return null;
  }

  const unitIds = new Set();
  const units = [];
  for (const rawUnit of rawUnits) {
    const unit = validateUnit(rawUnit, unitIds, horizonHours);
    if (!unit) {
      return null;
    }
    units.push(unit);
  }

  const rawRequiredUnits = ownProp(raw, 'requiredUnits');
  let requiredUnits;
  if (redundancy === 'series') {
    if (
      rawRequiredUnits !== undefined &&
      (typeof rawRequiredUnits !== 'number' ||
        !Number.isInteger(rawRequiredUnits) ||
        rawRequiredUnits !== units.length)
    ) {
      return null;
    }
    requiredUnits = units.length;
  } else if (redundancy === 'parallel') {
    if (rawRequiredUnits !== undefined && rawRequiredUnits !== 1) {
      return null;
    }
    requiredUnits = 1;
  } else {
    if (
      typeof rawRequiredUnits !== 'number' ||
      !Number.isInteger(rawRequiredUnits) ||
      rawRequiredUnits < 1 ||
      rawRequiredUnits > units.length
    ) {
      return null;
    }
    requiredUnits = rawRequiredUnits;
  }

  const rawDegradedCredit = ownProp(raw, 'degradedCredit');
  let degradedCredit = false;
  if (rawDegradedCredit !== undefined) {
    if (typeof rawDegradedCredit !== 'boolean') {
      return null;
    }
    if (rawDegradedCredit && redundancy !== 'k-out-of-n') {
      return null;
    }
    degradedCredit = rawDegradedCredit;
  }

  return {
    id,
    name,
    redundancy,
    requiredUnits,
    degradedCredit,
    units,
  };
}

export function validatePlantConfig(raw) {
  if (!isPlainRecord(raw)) {
    return { valid: false, error: 'Plant configuration must be a JSON object.' };
  }

  const rawHorizon = ownProp(raw, 'horizonHours');
  if (!isFiniteInRange(rawHorizon, MIN_HORIZON_HOURS, MAX_HORIZON_HOURS)) {
    return { valid: false, error: 'Invalid horizonHours (expected 1 to 87,600).' };
  }
  const horizonHours = rawHorizon;

  const rawIterations = ownProp(raw, 'iterations');
  if (
    typeof rawIterations !== 'number' ||
    !Number.isInteger(rawIterations) ||
    rawIterations < MIN_ITERATIONS ||
    rawIterations > MAX_ITERATIONS
  ) {
    return { valid: false, error: 'Invalid iterations (expected integer 1 to 10,000).' };
  }
  const iterations = rawIterations;

  let seed = null;
  const rawSeed = ownProp(raw, 'seed');
  if (rawSeed !== null && rawSeed !== undefined) {
    if (
      typeof rawSeed !== 'number' ||
      !Number.isInteger(rawSeed) ||
      rawSeed < 0 ||
      rawSeed > MAX_SEED
    ) {
      return { valid: false, error: 'Invalid seed (expected null or uint32 integer).' };
    }
    seed = rawSeed === 0 ? 0 : rawSeed;
  }

  const flowUnit = ownProp(raw, 'flowUnit');
  if (typeof flowUnit !== 'string' || !FLOW_UNITS.includes(flowUnit)) {
    return { valid: false, error: 'Invalid or missing flowUnit.' };
  }

  let plantDesignRate = null;
  const rawPlantDesignRate = ownProp(raw, 'plantDesignRate');
  if (rawPlantDesignRate !== null && rawPlantDesignRate !== undefined) {
    if (
      typeof rawPlantDesignRate !== 'number' ||
      !Number.isFinite(rawPlantDesignRate) ||
      rawPlantDesignRate <= 0 ||
      rawPlantDesignRate > MAX_RATE
    ) {
      return { valid: false, error: 'Invalid plantDesignRate (expected null or > 0 and <= 1,000,000,000).' };
    }
    plantDesignRate = rawPlantDesignRate;
  }

  const rawStages = ownProp(raw, 'stages');
  if (!Array.isArray(rawStages) || rawStages.length > MAX_STAGES) {
    return { valid: false, error: 'Invalid stages array (expected 0 to 20 stages).' };
  }

  const stageIds = new Set();
  const stages = [];
  let totalUnits = 0;
  for (const rawStage of rawStages) {
    const stage = validateStage(rawStage, stageIds, horizonHours);
    if (!stage) {
      return {
        valid: false,
        error: 'Configuration contains an invalid, out-of-range, or legacy stage/unit definition.',
      };
    }
    totalUnits += stage.units.length;
    stages.push(stage);
  }

  if (totalUnits > MAX_TOTAL_UNITS) {
    return { valid: false, error: 'Total units across all stages must not exceed 100.' };
  }

  return {
    valid: true,
    config: {
      horizonHours,
      iterations,
      seed,
      flowUnit,
      plantDesignRate,
      stages,
    },
  };
}

export function loadPlantConfig() {
  try {
    const rawText = window.localStorage.getItem(STORAGE_CONFIG_KEY);
    if (!rawText) {
      return buildGasCompressionFacilityPreset();
    }
    const parsed = JSON.parse(rawText);
    const result = validatePlantConfig(parsed);
    if (result.valid) {
      return result.config;
    }
  } catch {
    // Ignore storage or parse errors and fall back to default preset
  }
  return buildGasCompressionFacilityPreset();
}

export function savePlantConfig(config) {
  try {
    window.localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // Ignore QuotaExceededError / SecurityError when storage is restricted
  }
}

export function parseImportedPlantJson(rawText) {
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { valid: false, error: 'Imported file does not contain valid JSON.' };
  }
  return validatePlantConfig(parsed);
}

export function loadThemePreference() {
  try {
    const saved = window.localStorage.getItem(STORAGE_THEME_KEY);
    if (saved === 'dark' || saved === 'light') {
      return saved;
    }
  } catch {
    // Ignore storage restrictions
  }
  if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

export function saveThemePreference(theme) {
  try {
    window.localStorage.setItem(STORAGE_THEME_KEY, theme);
  } catch {
    // Ignore storage restrictions
  }
}
