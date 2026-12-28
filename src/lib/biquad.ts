import type { BiquadCoeffs, EqBand, FilterType } from '../types';

export const MIN_FREQ = 20;
export const MAX_FREQ = 20000;
export const MIN_GAIN = -18;
export const MAX_GAIN = 18;

/**
 * RBJ Audio EQ Cookbook biquad coefficient generator.
 * Returns normalized coefficients (a0 = 1).
 */
export function computeBiquad(
  type: FilterType,
  freq: number,
  gainDb: number,
  q: number,
  sampleRate: number
): BiquadCoeffs {
  const safeFs = Math.max(8000, sampleRate);
  const clampedFreq = Math.max(10, Math.min(safeFs * 0.495, freq));
  const clampedQ = Math.max(0.05, Math.min(20, q));

  const A = Math.pow(10, gainDb / 40);
  const omega = (2 * Math.PI * clampedFreq) / safeFs;
  const sinW = Math.sin(omega);
  const cosW = Math.cos(omega);
  const alpha = sinW / (2 * clampedQ);

  let b0 = 1;
  let b1 = 0;
  let b2 = 0;
  let a0 = 1;
  let a1 = 0;
  let a2 = 0;

  switch (type) {
    case 'peaking':
      b0 = 1 + alpha * A;
      b1 = -2 * cosW;
      b2 = 1 - alpha * A;
      a0 = 1 + alpha / A;
      a1 = -2 * cosW;
      a2 = 1 - alpha / A;
      break;
    case 'lowshelf': {
      const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 - (A - 1) * cosW + twoSqrtAAlpha);
      b1 = 2 * A * (A - 1 - (A + 1) * cosW);
      b2 = A * (A + 1 - (A - 1) * cosW - twoSqrtAAlpha);
      a0 = A + 1 + (A - 1) * cosW + twoSqrtAAlpha;
      a1 = -2 * (A - 1 + (A + 1) * cosW);
      a2 = A + 1 + (A - 1) * cosW - twoSqrtAAlpha;
      break;
    }
    case 'highshelf': {
      const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 + (A - 1) * cosW + twoSqrtAAlpha);
      b1 = -2 * A * (A - 1 + (A + 1) * cosW);
      b2 = A * (A + 1 + (A - 1) * cosW - twoSqrtAAlpha);
      a0 = A + 1 - (A - 1) * cosW + twoSqrtAAlpha;
      a1 = 2 * (A - 1 - (A + 1) * cosW);
      a2 = A + 1 - (A - 1) * cosW - twoSqrtAAlpha;
      break;
    }
    case 'lowpass':
      b0 = (1 - cosW) / 2;
      b1 = 1 - cosW;
      b2 = (1 - cosW) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cosW;
      a2 = 1 - alpha;
      break;
    case 'highpass':
      b0 = (1 + cosW) / 2;
      b1 = -(1 + cosW);
      b2 = (1 + cosW) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cosW;
      a2 = 1 - alpha;
      break;
  }

  return {
    b0: b0 / a0,
    b1: b1 / a0,
    b2: b2 / a0,
    a1: a1 / a0,
    a2: a2 / a0,
  };
}

/**
 * Evaluate magnitude response in dB at frequency f (Hz) for a normalized biquad.
 */
export function biquadMagnitudeDb(coeffs: BiquadCoeffs, freq: number, sampleRate: number): number {
  const omega = (2 * Math.PI * freq) / sampleRate;
  const cos1 = Math.cos(omega);
  const sin1 = Math.sin(omega);
  const cos2 = Math.cos(2 * omega);
  const sin2 = Math.sin(2 * omega);

  const numRe = coeffs.b0 + coeffs.b1 * cos1 + coeffs.b2 * cos2;
  const numIm = -(coeffs.b1 * sin1 + coeffs.b2 * sin2);
  const denRe = 1 + coeffs.a1 * cos1 + coeffs.a2 * cos2;
  const denIm = -(coeffs.a1 * sin1 + coeffs.a2 * sin2);

  const numSq = numRe * numRe + numIm * numIm;
  const denSq = Math.max(1e-18, denRe * denRe + denIm * denIm);
  const mag = Math.sqrt(numSq / denSq);
  return 20 * Math.log10(Math.max(1e-9, mag));
}

export function computeCompositeDb(
  bands: EqBand[],
  freq: number,
  sampleRate: number,
  preampDb: number,
  bypass: boolean
): number {
  if (bypass) return 0;
  let total = preampDb;
  for (const band of bands) {
    if (!band.enabled) continue;
    const c = computeBiquad(band.type, band.freq, band.gain, band.q, sampleRate);
    total += biquadMagnitudeDb(c, freq, sampleRate);
  }
  return total;
}

export function sampleLogFrequencies(count = 240): number[] {
  const freqs: number[] = [];
  const logMin = Math.log10(MIN_FREQ);
  const logMax = Math.log10(MAX_FREQ);
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    freqs.push(Math.pow(10, logMin + t * (logMax - logMin)));
  }
  return freqs;
}

export function computePeakGainDb(bands: EqBand[], sampleRate: number): number {
  const freqs = sampleLogFrequencies(260);
  let maxDb = 0;
  for (const f of freqs) {
    const total = computeCompositeDb(bands, f, sampleRate, 0, false);
    if (total > maxDb) maxDb = total;
  }
  return maxDb;
}

export function recommendPreampDb(bands: EqBand[], sampleRate: number): number {
  const peak = computePeakGainDb(bands, sampleRate);
  if (peak <= 0.05) return 0;
  return -Math.ceil((peak + 0.1) * 10) / 10;
}

/**
 * Convert floating-point coefficient to signed Q2.22 / Q1.23 / Q4.28 style 32-bit hex
 * used by fixed-point audio DSPs for inspection.
 */
export function coeffToFixedHex(value: number, fracBits = 28): string {
  const scale = Math.pow(2, fracBits);
  const clamped = Math.max(-2147483648, Math.min(2147483647, Math.round(value * scale)));
  const unsigned = clamped >>> 0;
  return '0x' + unsigned.toString(16).toUpperCase().padStart(8, '0');
}

export function freqToNorm(freq: number): number {
  return (Math.log10(Math.max(MIN_FREQ, Math.min(MAX_FREQ, freq))) - Math.log10(MIN_FREQ)) /
    (Math.log10(MAX_FREQ) - Math.log10(MIN_FREQ));
}

export function normToFreq(norm: number): number {
  const clamped = Math.max(0, Math.min(1, norm));
  const raw = Math.pow(10, Math.log10(MIN_FREQ) + clamped * (Math.log10(MAX_FREQ) - Math.log10(MIN_FREQ)));
  if (raw < 100) return Math.round(raw);
  if (raw < 1000) return Math.round(raw / 2) * 2;
  return Math.round(raw / 10) * 10;
}

export function formatFreq(freq: number): string {
  if (freq >= 1000) {
    const k = freq / 1000;
    return `${k >= 10 ? k.toFixed(1) : k.toFixed(2).replace(/\.?0+$/, '')} kHz`;
  }
  return `${Math.round(freq)} Hz`;
}

export function filterTypeLabel(type: FilterType): string {
  switch (type) {
    case 'peaking':
      return 'Peak';
    case 'lowshelf':
      return 'Low Shelf';
    case 'highshelf':
      return 'High Shelf';
    case 'lowpass':
      return 'Low Pass';
    case 'highpass':
      return 'High Pass';
  }
}

export function createDefaultBand(index: number, overrides?: Partial<EqBand>): EqBand {
  const defaults = [
    { freq: 60, type: 'lowshelf' as FilterType, gain: 0, q: 0.71 },
    { freq: 250, type: 'peaking' as FilterType, gain: 0, q: 1.0 },
    { freq: 1000, type: 'peaking' as FilterType, gain: 0, q: 1.0 },
    { freq: 4000, type: 'peaking' as FilterType, gain: 0, q: 1.4 },
    { freq: 10000, type: 'highshelf' as FilterType, gain: 0, q: 0.71 },
    { freq: 120, type: 'peaking' as FilterType, gain: 0, q: 1.2 },
    { freq: 500, type: 'peaking' as FilterType, gain: 0, q: 1.2 },
    { freq: 2200, type: 'peaking' as FilterType, gain: 0, q: 1.6 },
    { freq: 6500, type: 'peaking' as FilterType, gain: 0, q: 2.0 },
    { freq: 14000, type: 'peaking' as FilterType, gain: 0, q: 1.4 },
  ];
  const base = defaults[index % defaults.length];
  return {
    id: `band-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
    enabled: true,
    type: base.type,
    freq: base.freq,
    gain: base.gain,
    q: base.q,
    ...overrides,
  };
}
