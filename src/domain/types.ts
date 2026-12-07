import type { EquipmentType } from './equipment.js';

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

export type FlowUnit = 'MMscfd' | 'bbl/d' | '%' | 't/d';

export const FLOW_UNITS: readonly FlowUnit[] = ['MMscfd', 'bbl/d', '%', 't/d'];

export type FailureDistribution =
  | { readonly type: 'exponential'; readonly mttfHours: number }
  | { readonly type: 'weibull'; readonly beta: number; readonly etaHours: number };

export type RepairDistribution =
  | { readonly type: 'exponential'; readonly mttrHours: number }
  | { readonly type: 'fixed'; readonly mttrHours: number };

export interface PlannedMaintenanceConfig {
  readonly intervalHours: number;
  readonly durationHours: number;
  readonly startOffsetHours: number;
}

export interface UnitConfig {
  readonly id: string;
  readonly name: string;
  readonly equipmentType: EquipmentType;
  readonly capacity: number;
  readonly failureDist: FailureDistribution;
  readonly repairDist: RepairDistribution;
  readonly pm: PlannedMaintenanceConfig | null;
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
  readonly flowUnit: FlowUnit;
  readonly plantDesignRate: number | null;
  readonly stages: readonly StageConfig[];
}

export interface UnitMetricResult {
  readonly stageId: string;
  readonly stageName: string;
  readonly unitId: string;
  readonly unitName: string;
  readonly equipmentType: EquipmentType;
  readonly capacity: number;
  readonly impliedMttfHours: number;
  readonly mttrHours: number;
  readonly meanAvailability: number;
  readonly meanDowntimeHours: number;
  readonly meanPlannedDowntimeHours: number;
  readonly meanUnplannedDowntimeHours: number;
  readonly meanFailureCount: number;
  readonly meanPlannedMaintenanceCount: number;
  readonly criticalityIndex: number;
}

export interface StageMetricResult {
  readonly stageId: string;
  readonly stageName: string;
  readonly redundancy: RedundancyMode;
  readonly requiredUnits: number;
  readonly totalUnits: number;
  readonly nominalCapacity: number;
  readonly meanOperationalAvailability: number;
  readonly meanDeliveredCapacity: number;
  readonly bottleneckShare: number;
}

export interface AvailabilityBin {
  readonly rangeStart: number;
  readonly rangeEnd: number;
  readonly count: number;
}

export interface SimulationSummary {
  readonly flowUnit: FlowUnit;
  readonly plantDesignRate: number | null;
  readonly targetRate: number;
  readonly meanOperationalAvailability: number;
  readonly meanProductionAvailability: number;
  readonly meanDeliveredCapacity: number;
  readonly meanLostCapacity: number;
  readonly p10Availability: number;
  readonly p50Availability: number;
  readonly p90Availability: number;
  readonly stdDevAvailability: number;
  readonly meanDowntimeHours: number;
  readonly meanPlannedDowntimeHours: number;
  readonly meanUnplannedDowntimeHours: number;
  readonly meanFailureCount: number;
  readonly meanLostProductionHours: number;
}

export interface SimulationResult {
  readonly seed: number;
  readonly horizonHours: number;
  readonly iterations: number;
  readonly analyticalSystemAvailability: number;
  readonly summary: SimulationSummary;
  readonly stageMetrics: readonly StageMetricResult[];
  readonly unitMetrics: readonly UnitMetricResult[];
  readonly histogram: readonly AvailabilityBin[];
}
