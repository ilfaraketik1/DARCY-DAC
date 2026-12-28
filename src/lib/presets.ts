import type { EqBand, EqPreset, FilterType } from '../types';

export const BUILTIN_PRESETS: EqPreset[] = [
  {
    id: 'flat-reference',
    name: 'Flat Reference',
    description: 'Neutral 5-band bypass-equivalent baseline for KTMicro DSP.',
    preampDb: 0,
    builtin: true,
    bands: [
      { id: 'b1', enabled: true, type: 'lowshelf', freq: 80, gain: 0, q: 0.71 },
      { id: 'b2', enabled: true, type: 'peaking', freq: 250, gain: 0, q: 1.0 },
      { id: 'b3', enabled: true, type: 'peaking', freq: 1000, gain: 0, q: 1.0 },
      { id: 'b4', enabled: true, type: 'peaking', freq: 4000, gain: 0, q: 1.4 },
      { id: 'b5', enabled: true, type: 'highshelf', freq: 10000, gain: 0, q: 0.71 },
    ],
  },
  {
    id: 'kz-c04-balanced',
    name: 'KZ C04 Balanced',
    description: 'Sub-bass lift with slight upper-mid taming for V-shaped IEMs.',
    preampDb: -3.5,
    builtin: true,
    bands: [
      { id: 'b1', enabled: true, type: 'lowshelf', freq: 95, gain: 3.5, q: 0.71 },
      { id: 'b2', enabled: true, type: 'peaking', freq: 320, gain: -1.5, q: 1.2 },
      { id: 'b3', enabled: true, type: 'peaking', freq: 1800, gain: 1.2, q: 1.4 },
      { id: 'b4', enabled: true, type: 'peaking', freq: 5200, gain: -3.0, q: 2.8 },
      { id: 'b5', enabled: true, type: 'highshelf', freq: 11000, gain: -1.0, q: 0.75 },
    ],
  },
  {
    id: 'harman-subbass',
    name: 'Harman Warmth',
    description: 'Controlled sub-bass shelf and smooth pinna presence.',
    preampDb: -5.2,
    builtin: true,
    bands: [
      { id: 'b1', enabled: true, type: 'lowshelf', freq: 105, gain: 5.0, q: 0.71 },
      { id: 'b2', enabled: true, type: 'peaking', freq: 240, gain: -1.2, q: 1.0 },
      { id: 'b3', enabled: true, type: 'peaking', freq: 1500, gain: 0.8, q: 1.2 },
      { id: 'b4', enabled: true, type: 'peaking', freq: 3400, gain: 2.2, q: 1.8 },
      { id: 'b5', enabled: true, type: 'highshelf', freq: 9500, gain: -1.5, q: 0.71 },
    ],
  },
  {
    id: 'vocal-clarity',
    name: 'Vocal Clarity',
    description: 'Cleans mid-bass bloom and brings forward speech and acoustics.',
    preampDb: -3.0,
    builtin: true,
    bands: [
      { id: 'b1', enabled: true, type: 'lowshelf', freq: 70, gain: -2.0, q: 0.71 },
      { id: 'b2', enabled: true, type: 'peaking', freq: 280, gain: -2.2, q: 1.3 },
      { id: 'b3', enabled: true, type: 'peaking', freq: 1400, gain: 2.4, q: 1.5 },
      { id: 'b4', enabled: true, type: 'peaking', freq: 3200, gain: 2.8, q: 1.8 },
      { id: 'b5', enabled: true, type: 'highshelf', freq: 12000, gain: 0.5, q: 0.71 },
    ],
  },
  {
    id: 'treble-tame',
    name: 'Treble Tame',
    description: 'Reduces sibilance around 6–8 kHz for fatigue-free long sessions.',
    preampDb: -1.2,
    builtin: true,
    bands: [
      { id: 'b1', enabled: true, type: 'lowshelf', freq: 85, gain: 1.2, q: 0.71 },
      { id: 'b2', enabled: true, type: 'peaking', freq: 250, gain: 0.5, q: 1.0 },
      { id: 'b3', enabled: true, type: 'peaking', freq: 4500, gain: -2.0, q: 2.2 },
      { id: 'b4', enabled: true, type: 'peaking', freq: 6800, gain: -4.2, q: 3.2 },
      { id: 'b5', enabled: true, type: 'highshelf', freq: 11500, gain: -2.5, q: 0.71 },
    ],
  },
];

const STORAGE_KEY = 'darcy-dac.custom-presets.v1';

export function loadCustomPresets(): EqPreset[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomPresets(presets: EqPreset[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // ignore quota errors
  }
}

/**
 * Export current PEQ in Equalizer APO / AutoEQ plain-text format.
 */
export function exportToAutoEqText(name: string, preampDb: number, bands: EqBand[]): string {
  const lines = [
    `# DARCY-DAC Parametric EQ Export: ${name}`,
    `Preamp: ${preampDb.toFixed(1)} dB`,
  ];
  bands.forEach((b, idx) => {
    const typeCode =
      b.type === 'lowshelf'
        ? 'LSC'
        : b.type === 'highshelf'
          ? 'HSC'
          : b.type === 'lowpass'
            ? 'LPQ'
            : b.type === 'highpass'
              ? 'HPQ'
              : 'PK';
    const state = b.enabled ? 'ON' : 'OFF';
    lines.push(
      `Filter ${idx + 1}: ${state} ${typeCode} Fc ${Math.round(b.freq)} Hz Gain ${b.gain.toFixed(1)} dB Q ${b.q.toFixed(2)}`
    );
  });
  return lines.join('\n') + '\n';
}

/**
 * Parse Equalizer APO / AutoEQ text into preamp + bands.
 */
export function parseAutoEqText(text: string): { preampDb: number; bands: EqBand[] } {
  let preampDb = 0;
  const bands: EqBand[] = [];
  const lines = text.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const preampMatch = line.match(/^Preamp:\s*([+-]?\d+(?:\.\d+)?)\s*dB/i);
    if (preampMatch) {
      preampDb = parseFloat(preampMatch[1]);
      continue;
    }

    const filterMatch = line.match(
      /^Filter\s+\d+:\s*(ON|OFF)\s+(PK|PEAK|LS|LSC|HS|HSC|LP|LPQ|HP|HPQ)\s+Fc\s+(\d+(?:\.\d+)?)\s*Hz(?:\s+Gain\s+([+-]?\d+(?:\.\d+)?)\s*dB)?(?:\s+Q\s+(\d+(?:\.\d+)?))?/i
    );
    if (filterMatch) {
      const enabled = filterMatch[1].toUpperCase() === 'ON';
      const code = filterMatch[2].toUpperCase();
      let type: FilterType = 'peaking';
      if (code === 'LS' || code === 'LSC') type = 'lowshelf';
      else if (code === 'HS' || code === 'HSC') type = 'highshelf';
      else if (code === 'LP' || code === 'LPQ') type = 'lowpass';
      else if (code === 'HP' || code === 'HPQ') type = 'highpass';

      const freq = Math.max(20, Math.min(20000, parseFloat(filterMatch[3])));
      const gain = filterMatch[4] ? Math.max(-18, Math.min(18, parseFloat(filterMatch[4]))) : 0;
      const q = filterMatch[5] ? Math.max(0.1, Math.min(12, parseFloat(filterMatch[5]))) : 1.0;

      bands.push({
        id: `imp-${bands.length}-${Date.now()}`,
        enabled,
        type,
        freq,
        gain,
        q,
      });
    }
  }

  return { preampDb, bands: bands.slice(0, 10) };
}
