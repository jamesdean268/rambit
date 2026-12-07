const LANCZOS_COEFFS = [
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

export function gamma(z) {
  if (!Number.isFinite(z) || z <= 0) {
    return NaN;
  }
  if (z < 0.5) {
    return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
  }
  const shifted = z - 1;
  let x = LANCZOS_COEFFS[0];
  for (let i = 1; i < LANCZOS_COEFFS.length; i += 1) {
    x += LANCZOS_COEFFS[i] / (shifted + i);
  }
  const t = shifted + 7.5;
  return Math.sqrt(2 * Math.PI) * Math.pow(t, shifted + 0.5) * Math.exp(-t) * x;
}

export function getImpliedMttfHours(failureDist) {
  if (!failureDist || typeof failureDist !== 'object') {
    return NaN;
  }
  if (failureDist.type === 'exponential') {
    return Number(failureDist.mttfHours);
  }
  if (failureDist.type === 'weibull') {
    const beta = Number(failureDist.beta);
    const eta = Number(failureDist.etaHours);
    if (!Number.isFinite(beta) || beta <= 0 || !Number.isFinite(eta) || eta <= 0) {
      return NaN;
    }
    return eta * gamma(1 + 1 / beta);
  }
  return NaN;
}

export function formatPercent(ratio, digits = 2) {
  if (!Number.isFinite(ratio)) {
    return '—';
  }
  return `${(ratio * 100).toFixed(digits)}%`;
}

export function formatHours(hours) {
  if (!Number.isFinite(hours)) {
    return '—';
  }
  if (Math.abs(hours) >= 1000) {
    return `${Math.round(hours).toLocaleString('en-US')} h`;
  }
  return `${hours.toFixed(1)} h`;
}

export function formatNumber(val, digits = 1) {
  if (!Number.isFinite(val)) {
    return '—';
  }
  return val.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  });
}
