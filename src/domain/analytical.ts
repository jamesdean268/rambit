import { DomainValidationError, type StageConfig, type UnitConfig } from './types.js';

export function calculateUnitAnalyticalAvailability(unit: UnitConfig): number {
  if (!Number.isFinite(unit.mttfHours) || unit.mttfHours <= 0) {
    throw new DomainValidationError(`Unit "${unit.id}" must have finite mttfHours > 0.`);
  }
  if (!Number.isFinite(unit.mttrHours) || unit.mttrHours < 0) {
    throw new DomainValidationError(`Unit "${unit.id}" must have finite mttrHours >= 0.`);
  }
  if (unit.mttrHours === 0) {
    return 1;
  }
  return unit.mttfHours / (unit.mttfHours + unit.mttrHours);
}

export function calculateStageAnalyticalAvailability(stage: StageConfig): number {
  const unitCount = stage.units.length;
  if (unitCount === 0) {
    throw new DomainValidationError(`Stage "${stage.id}" must contain at least one unit.`);
  }

  switch (stage.redundancy) {
    case 'series': {
      let availability = 1;
      for (const unit of stage.units) {
        availability *= calculateUnitAnalyticalAvailability(unit);
      }
      return availability;
    }
    case 'parallel': {
      let allDownProbability = 1;
      for (const unit of stage.units) {
        allDownProbability *= 1 - calculateUnitAnalyticalAvailability(unit);
      }
      return 1 - allDownProbability;
    }
    case 'k-out-of-n': {
      const k = stage.requiredUnits;
      if (!Number.isInteger(k) || k < 1 || k > unitCount) {
        throw new DomainValidationError(
          `Stage "${stage.id}" has invalid requiredUnits (${String(k)}) for ${String(unitCount)} units.`
        );
      }

      // dp[j] = probability of exactly j units up (for 0 <= j < k); dp[k] = probability of >= k units up.
      const dp = new Float64Array(k + 1);
      dp[0] = 1;

      for (const unit of stage.units) {
        const p = calculateUnitAnalyticalAvailability(unit);
        const q = 1 - p;

        const prevK = dp[k] ?? 0;
        const prevKMinus1 = dp[k - 1] ?? 0;
        dp[k] = prevK + prevKMinus1 * p;

        for (let j = k - 1; j >= 1; j -= 1) {
          const cur = dp[j] ?? 0;
          const prev = dp[j - 1] ?? 0;
          dp[j] = cur * q + prev * p;
        }

        dp[0] = dp[0] * q;
      }

      return dp[k] ?? 0;
    }
  }
}

export function calculateAnalyticalAvailability(stages: readonly StageConfig[]): number {
  if (stages.length === 0) {
    throw new DomainValidationError('At least one stage is required.');
  }

  let systemAvailability = 1;
  for (const stage of stages) {
    systemAvailability *= calculateStageAnalyticalAvailability(stage);
  }
  return systemAvailability;
}
