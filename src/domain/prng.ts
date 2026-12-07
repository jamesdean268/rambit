import {
  DomainValidationError,
  type FailureDistribution,
  type RepairDistribution,
} from './types.js';

const LANCZOS_G = 7;
const LANCZOS_COEFFICIENTS: readonly number[] = [
  0.99999999999980993,
  676.5203681218851,
  -1259.1392167224028,
  771.32342877765313,
  -176.61502916214059,
  12.507343278686905,
  -0.13857109526572012,
  9.9843695780195716e-6,
  1.5056327351493116e-7,
];

export function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function sampleExponential(mean: number, rng: () => number): number {
  if (mean === 0) {
    return 0;
  }
  const raw = -mean * Math.log(1 - rng());
  return raw === 0 ? 0 : raw;
}

export function gamma(z: number): number {
  if (!Number.isFinite(z) || z <= 0) {
    throw new DomainValidationError('Gamma input z must be a finite number > 0.');
  }
  if (z < 0.5) {
    const reflected = Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
    return reflected === 0 ? 0 : reflected;
  }
  const shifted = z - 1;
  let x = LANCZOS_COEFFICIENTS[0] ?? 0;
  for (let i = 1; i < LANCZOS_COEFFICIENTS.length; i += 1) {
    x += (LANCZOS_COEFFICIENTS[i] ?? 0) / (shifted + i);
  }
  const t = shifted + LANCZOS_G + 0.5;
  const result = Math.sqrt(2 * Math.PI) * Math.pow(t, shifted + 0.5) * Math.exp(-t) * x;
  return result === 0 ? 0 : result;
}

export function sampleWeibull(beta: number, etaHours: number, rng: () => number): number {
  if (etaHours === 0) {
    return 0;
  }
  const raw = etaHours * Math.pow(-Math.log(1 - rng()), 1 / beta);
  return raw === 0 ? 0 : raw;
}

export function getImpliedMttfHours(dist: FailureDistribution): number {
  if (dist.type === 'exponential') {
    if (!Number.isFinite(dist.mttfHours) || dist.mttfHours <= 0) {
      throw new DomainValidationError('Exponential failure distribution requires finite mttfHours > 0.');
    }
    return dist.mttfHours;
  }
  if (!Number.isFinite(dist.beta) || dist.beta <= 0) {
    throw new DomainValidationError('Weibull failure distribution requires finite beta > 0.');
  }
  if (!Number.isFinite(dist.etaHours) || dist.etaHours <= 0) {
    throw new DomainValidationError('Weibull failure distribution requires finite etaHours > 0.');
  }
  const implied = dist.etaHours * gamma(1 + 1 / dist.beta);
  if (!Number.isFinite(implied) || implied <= 0) {
    throw new DomainValidationError('Weibull implied MTTF must be finite and > 0.');
  }
  return implied === 0 ? 0 : implied;
}

export function sampleFailureTime(dist: FailureDistribution, rng: () => number): number {
  if (dist.type === 'exponential') {
    return sampleExponential(dist.mttfHours, rng);
  }
  return sampleWeibull(dist.beta, dist.etaHours, rng);
}

export function sampleRepairTime(dist: RepairDistribution, rng: () => number): number {
  if (dist.mttrHours === 0) {
    return 0;
  }
  if (dist.type === 'fixed') {
    return dist.mttrHours;
  }
  return sampleExponential(dist.mttrHours, rng);
}
