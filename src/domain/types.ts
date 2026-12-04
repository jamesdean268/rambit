export const MAX_TOTAL_EVENTS = 2_000_000;

export class DomainValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DomainValidationError';
  }
}

export class SimulationBudgetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SimulationBudgetError';
  }
}

export type RedundancyMode = 'series' | 'parallel' | 'k-out-of-n';

export interface UnitConfig {
  readonly id: string;
  readonly name: string;
  readonly mttfHours: number;
  readonly mttrHours: number;
}

export interface StageConfig {
  readonly id: string;
  readonly name: string;
  readonly redundancy: RedundancyMode;
  readonly requiredUnits: number;
  readonly degradedCredit: boolean;
  readonly units: readonly UnitConfig[];
}

export interface SimulationConfig {
  readonly horizonHours: number;
  readonly iterations: number;
  readonly seed: number;
  readonly stages: readonly StageConfig[];
}

export interface UnitMetricResult {
  readonly stageId: string;
  readonly stageName: string;
  readonly unitId: string;
  readonly unitName: string;
  readonly meanAvailability: number;
  readonly meanDowntimeHours: number;
  readonly meanFailureCount: number;
  readonly criticalityIndex: number;
}

export interface AvailabilityBin {
  readonly rangeStart: number;
  readonly rangeEnd: number;
  readonly count: number;
}

export interface SimulationSummary {
  readonly meanOperationalAvailability: number;
  readonly meanProductionAvailability: number;
  readonly p10Availability: number;
  readonly p50Availability: number;
  readonly p90Availability: number;
  readonly stdDevAvailability: number;
  readonly meanDowntimeHours: number;
  readonly meanFailureCount: number;
  readonly meanLostProductionHours: number;
}

export interface SimulationResult {
  readonly seed: number;
  readonly horizonHours: number;
  readonly iterations: number;
  readonly analyticalSystemAvailability: number;
  readonly summary: SimulationSummary;
  readonly unitMetrics: readonly UnitMetricResult[];
  readonly histogram: readonly AvailabilityBin[];
}
