import React, { useMemo, useRef, useState } from 'react';
import type { EqBand } from '../types';
import {
  biquadMagnitudeDb,
  computeBiquad,
  computeCompositeDb,
  formatFreq,
  freqToNorm,
  MAX_GAIN,
  MIN_GAIN,
  normToFreq,
  sampleLogFrequencies,
} from '../lib/biquad';

interface FreqResponseChartProps {
  bands: EqBand[];
  selectedBandId: string | null;
  onSelectBand: (id: string) => void;
  onUpdateBand: (id: string, patch: Partial<EqBand>) => void;
  sampleRate: number;
  preampDb: number;
  bypass: boolean;
  showIndividual: boolean;
}

const VIEW_W = 1000;
const VIEW_H = 360;
const PAD_L = 48;
const PAD_R = 20;
const PAD_T = 20;
const PAD_B = 34;
const PLOT_W = VIEW_W - PAD_L - PAD_R;
const PLOT_H = VIEW_H - PAD_T - PAD_B;

const FREQ_TICKS = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
const DB_TICKS = [18, 12, 6, 0, -6, -12, -18];

function dbToY(db: number): number {
  const clamped = Math.max(MIN_GAIN, Math.min(MAX_GAIN, db));
  const t = (MAX_GAIN - clamped) / (MAX_GAIN - MIN_GAIN);
  return PAD_T + t * PLOT_H;
}

function yToDb(y: number): number {
  const t = (y - PAD_T) / PLOT_H;
  const raw = MAX_GAIN - t * (MAX_GAIN - MIN_GAIN);
  return Math.round(Math.max(MIN_GAIN, Math.min(MAX_GAIN, raw)) * 10) / 10;
}

function freqToX(freq: number): number {
  return PAD_L + freqToNorm(freq) * PLOT_W;
}

function xToFreq(x: number): number {
  return normToFreq((x - PAD_L) / PLOT_W);
}

const BAND_COLORS = [
  '#38BDF8',
  '#818CF8',
  '#34D399',
  '#FBBF24',
  '#F472B6',
  '#60A5FA',
  '#A78BFA',
  '#2DD4BF',
  '#FB923C',
  '#E879F9',
];

export const FreqResponseChart: React.FC<FreqResponseChartProps> = ({
  bands,
  selectedBandId,
  onSelectBand,
  onUpdateBand,
  sampleRate,
  preampDb,
  bypass,
  showIndividual,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [probe, setProbe] = useState<{ x: number; y: number; freq: number; db: number } | null>(null);

  const sampleFreqs = useMemo(() => sampleLogFrequencies(260), []);

  const compositePath = useMemo(() => {
    const pts = sampleFreqs.map((f) => {
      const db = computeCompositeDb(bands, f, sampleRate, preampDb, bypass);
      return `${freqToX(f).toFixed(1)},${dbToY(db).toFixed(1)}`;
    });
    return `M ${pts.join(' L ')}`;
  }, [bands, sampleFreqs, sampleRate, preampDb, bypass]);

  const compositeAreaPath = useMemo(() => {
    const zeroY = dbToY(0).toFixed(1);
    const pts = sampleFreqs.map((f) => {
      const db = computeCompositeDb(bands, f, sampleRate, preampDb, bypass);
      return `${freqToX(f).toFixed(1)},${dbToY(db).toFixed(1)}`;
    });
    return `M ${PAD_L},${zeroY} L ${pts.join(' L ')} L ${PAD_L + PLOT_W},${zeroY} Z`;
  }, [bands, sampleFreqs, sampleRate, preampDb, bypass]);

  const individualPaths = useMemo(() => {
    if (!showIndividual || bypass) return [];
    return bands.map((band, idx) => {
      if (!band.enabled) return null;
      const coeffs = computeBiquad(band.type, band.freq, band.gain, band.q, sampleRate);
      const pts = sampleFreqs.map((f) => {
        const db = biquadMagnitudeDb(coeffs, f, sampleRate);
        return `${freqToX(f).toFixed(1)},${dbToY(db).toFixed(1)}`;
      });
      return {
        id: band.id,
        color: BAND_COLORS[idx % BAND_COLORS.length],
        d: `M ${pts.join(' L ')}`,
      };
    });
  }, [bands, sampleFreqs, sampleRate, showIndividual, bypass]);

  const getSvgCoords = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const x = ((clientX - rect.left) / rect.width) * VIEW_W;
    const y = ((clientY - rect.top) / rect.height) * VIEW_H;
    return { x, y };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = getSvgCoords(e.clientX, e.clientY);
    if (!pt) return;

    const clampedX = Math.max(PAD_L, Math.min(PAD_L + PLOT_W, pt.x));
    const clampedY = Math.max(PAD_T, Math.min(PAD_T + PLOT_H, pt.y));
    const freq = xToFreq(clampedX);

    if (draggingId) {
      const band = bands.find((b) => b.id === draggingId);
      if (band) {
        const patch: Partial<EqBand> = { freq };
        if (band.type !== 'lowpass' && band.type !== 'highpass') {
          patch.gain = yToDb(clampedY);
        }
        onUpdateBand(draggingId, patch);
      }
    }

    const db = computeCompositeDb(bands, freq, sampleRate, preampDb, bypass);
    setProbe({ x: clampedX, y: dbToY(db), freq, db });
  };

  const handlePointerUp = () => {
    if (draggingId) {
      setDraggingId(null);
    }
  };

  const handleWheelOnNode = (e: React.WheelEvent, band: EqBand) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.15 : -0.15;
    const nextQ = Math.round(Math.max(0.1, Math.min(12, band.q + delta)) * 100) / 100;
    onUpdateBand(band.id, { q: nextQ });
  };

  const preampY = dbToY(bypass ? 0 : preampDb);

  return (
    <div className="relative w-full select-none bg-[#0D1117] border border-[#1F2733] rounded-md overflow-hidden">
      {/* Live coordinate readout overlay */}
      <div className="absolute top-3 right-4 z-10 pointer-events-none flex items-center gap-4 text-[11px] font-mono tabular-nums text-[#8B949E]">
        {probe ? (
          <>
            <span>
              <span className="text-[#E6EDF3]">{formatFreq(probe.freq)}</span>
            </span>
            <span>
              <span className={probe.db > 0.05 ? 'text-amber-400' : 'text-cyan-400'}>
                {probe.db >= 0 ? `+${probe.db.toFixed(1)}` : probe.db.toFixed(1)} dB
              </span>
            </span>
          </>
        ) : (
          <span>Drag nodes to tune · Scroll node for Q</span>
        )}
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        className="w-full h-auto block cursor-crosshair touch-none"
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          setDraggingId(null);
          setProbe(null);
        }}
        role="img"
        aria-label="Parametric equalizer frequency response graph"
      >
        <defs>
          <linearGradient id="darcyCompositeFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#06B6D4" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#06B6D4" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Background plot frame */}
        <rect
          x={PAD_L}
          y={PAD_T}
          width={PLOT_W}
          height={PLOT_H}
          fill="#090C10"
          stroke="#1F2733"
          strokeWidth={1}
        />

        {/* Horizontal dB gridlines */}
        {DB_TICKS.map((db) => {
          const y = dbToY(db);
          const isZero = db === 0;
          return (
            <g key={db}>
              <line
                x1={PAD_L}
                x2={PAD_L + PLOT_W}
                y1={y}
                y2={y}
                stroke={isZero ? '#334155' : '#18202C'}
                strokeWidth={isZero ? 1.25 : 1}
              />
              <text
                x={PAD_L - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-[#6E7681] font-mono text-[10px] tabular-nums"
              >
                {db > 0 ? `+${db}` : db}
              </text>
            </g>
          );
        })}

        {/* Vertical logarithmic frequency gridlines */}
        {FREQ_TICKS.map((freq) => {
          const x = freqToX(freq);
          return (
            <g key={freq}>
              <line
                x1={x}
                x2={x}
                y1={PAD_T}
                y2={PAD_T + PLOT_H}
                stroke="#18202C"
                strokeWidth={1}
              />
              <text
                x={x}
                y={VIEW_H - 12}
                textAnchor="middle"
                className="fill-[#6E7681] font-mono text-[10px] tabular-nums"
              >
                {freq >= 1000 ? `${freq / 1000}k` : freq}
              </text>
            </g>
          );
        })}

        {/* Preamp reference line */}
        {!bypass && Math.abs(preampDb) > 0.05 && (
          <g>
            <line
              x1={PAD_L}
              x2={PAD_L + PLOT_W}
              y1={preampY}
              y2={preampY}
              stroke="#F59E0B"
              strokeWidth={1}
              strokeDasharray="4 4"
              strokeOpacity={0.75}
            />
            <text
              x={PAD_L + 8}
              y={Math.min(PAD_T + PLOT_H - 6, Math.max(PAD_T + 12, preampY - 5))}
              className="fill-amber-400/90 font-mono text-[10px] tabular-nums"
            >
              Preamp {preampDb.toFixed(1)} dB
            </text>
          </g>
        )}

        {/* Individual band curves */}
        {individualPaths.map((p) => {
          if (!p) return null;
          const isSelected = p.id === selectedBandId;
          return (
            <path
              key={p.id}
              d={p.d}
              fill="none"
              stroke={p.color}
              strokeWidth={isSelected ? 1.75 : 1}
              strokeOpacity={isSelected ? 0.85 : 0.35}
            />
          );
        })}

        {/* Composite response area + line */}
        <path d={compositeAreaPath} fill="url(#darcyCompositeFill)" />
        <path
          d={compositePath}
          fill="none"
          stroke={bypass ? '#6E7681' : '#06B6D4'}
          strokeWidth={2.2}
          strokeLinejoin="round"
        />

        {/* Hover crosshair */}
        {probe && !draggingId && (
          <g className="pointer-events-none">
            <line
              x1={probe.x}
              x2={probe.x}
              y1={PAD_T}
              y2={PAD_T + PLOT_H}
              stroke="#475569"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
            <circle cx={probe.x} cy={probe.y} r={3.5} fill="#06B6D4" stroke="#090C10" strokeWidth={1.5} />
          </g>
        )}

        {/* Interactive control nodes */}
        {bands.map((band, idx) => {
          const cx = freqToX(band.freq);
          const nodeDb =
            band.type === 'lowpass' || band.type === 'highpass' ? 0 : band.gain;
          const cy = dbToY(nodeDb);
          const isSelected = band.id === selectedBandId;
          const color = BAND_COLORS[idx % BAND_COLORS.length];

          return (
            <g
              key={band.id}
              className="cursor-grab active:cursor-grabbing"
              onPointerDown={(e) => {
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                onSelectBand(band.id);
                setDraggingId(band.id);
              }}
              onWheel={(e) => handleWheelOnNode(e, band)}
              opacity={band.enabled ? (bypass ? 0.5 : 1) : 0.35}
            >
              <circle cx={cx} cy={cy} r={14} fill="transparent" />
              <circle
                cx={cx}
                cy={cy}
                r={isSelected ? 10 : 8}
                fill="#0D1117"
                stroke={isSelected ? '#E6EDF3' : color}
                strokeWidth={isSelected ? 2.2 : 1.75}
              />
              <text
                x={cx}
                y={cy + 3.5}
                textAnchor="middle"
                className="pointer-events-none fill-[#E6EDF3] font-mono text-[9px] font-semibold tabular-nums"
              >
                {idx + 1}
              </text>
            </g>
          );
        })}

        {/* Axis label */}
        <text
          x={PAD_L - 8}
          y={PAD_T - 6}
          textAnchor="end"
          className="fill-[#6E7681] font-mono text-[9px]"
        >
          dB
        </text>
        <text
          x={PAD_L + PLOT_W}
          y={VIEW_H - 12}
          textAnchor="end"
          className="fill-[#6E7681] font-mono text-[9px]"
        >
          Hz
        </text>
      </svg>
    </div>
  );
};
