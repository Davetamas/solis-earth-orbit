import { useMemo, useRef, type PointerEvent } from 'react';
import {
  DAYS_IN_YEAR,
  DECEMBER_SOLSTICE_DOY,
  JUNE_SOLSTICE_DOY,
  MARCH_EQUINOX_DOY,
  SEPTEMBER_EQUINOX_DOY,
  computeAnnualProfile,
  formatDurationHM,
} from '../astronomy/engine';

interface Props {
  latitude: number;
  longitude: number;
  obliquityDeg: number;
  dayOfYear: number;
  onSelectDay: (dayOfYear: number) => void;
}

const MONTH_TICKS = [
  { label: 'J', doy: 15 },
  { label: 'M', doy: 74 },
  { label: 'M', doy: 135 },
  { label: 'J', doy: 196 },
  { label: 'S', doy: 258 },
  { label: 'N', doy: 319 },
];

export function AnnualDaylightChart({ latitude, longitude, obliquityDeg, dayOfYear, onSelectDay }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const draggingRef = useRef(false);

  const profile = useMemo(
    () => computeAnnualProfile(latitude, longitude, obliquityDeg, undefined, 4),
    [latitude, longitude, obliquityDeg],
  );

  const W = 260;
  const H = 88;
  const padL = 24;
  const padR = 8;
  const padT = 10;
  const padB = 18;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xOfDay = (d: number) => padL + ((d - 1) / (DAYS_IN_YEAR - 1)) * plotW;
  const yOfHours = (h: number) => padT + (1 - h / 24) * plotH;

  const { linePath, areaPath, minH, maxH } = useMemo(() => {
    let minVal = 24;
    let maxVal = 0;
    const pts = profile.map((p) => {
      if (p.daylightHours < minVal) minVal = p.daylightHours;
      if (p.daylightHours > maxVal) maxVal = p.daylightHours;
      return `${xOfDay(p.dayOfYear).toFixed(1)},${yOfHours(p.daylightHours).toFixed(1)}`;
    });
    const line = `M ${pts.join(' L ')}`;
    const area = `${line} L ${xOfDay(DAYS_IN_YEAR).toFixed(1)},${(padT + plotH).toFixed(1)} L ${xOfDay(1).toFixed(1)},${(padT + plotH).toFixed(1)} Z`;
    return { linePath: line, areaPath: area, minH: minVal, maxH: maxVal };
  }, [profile]);

  const currentX = xOfDay(dayOfYear);

  const pickDayFromPointer = (e: PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * W;
    const t = Math.max(0, Math.min(1, (relX - padL) / plotW));
    onSelectDay(1 + t * (DAYS_IN_YEAR - 1));
  };

  return (
    <div className="annual-chart-card">
      <div className="insolation-header">
        <span className="micro-label">Annual Daylight</span>
        <span className="mono-badge">
          {formatDurationHM(minH)} – {formatDurationHM(maxH)}
        </span>
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="annual-chart-svg"
        role="img"
        aria-label={`Annual daylight hours curve ranging from ${formatDurationHM(minH)} to ${formatDurationHM(maxH)}. Click or drag to change the day of year.`}
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          pickDayFromPointer(e);
        }}
        onPointerMove={(e) => {
          if (draggingRef.current) pickDayFromPointer(e);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
      >
        <defs>
          <linearGradient id="dayCurveFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.42" />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.04" />
          </linearGradient>
        </defs>

        {/* Horizontal 24h, 12h (equinox), 0h reference lines */}
        {[24, 12, 0].map((hr) => (
          <g key={hr}>
            <line
              x1={padL}
              y1={yOfHours(hr)}
              x2={W - padR}
              y2={yOfHours(hr)}
              stroke={hr === 12 ? 'rgba(52, 211, 153, 0.35)' : 'rgba(148, 163, 184, 0.16)'}
              strokeDasharray={hr === 12 ? '3 3' : undefined}
              strokeWidth="1"
            />
            <text
              x={padL - 4}
              y={yOfHours(hr) + 3}
              textAnchor="end"
              fill="#94a3b8"
              fontSize="8.5"
              fontFamily="JetBrains Mono, monospace"
            >
              {hr}h
            </text>
          </g>
        ))}

        {/* Solstice & Equinox subtle vertical markers */}
        {[MARCH_EQUINOX_DOY, JUNE_SOLSTICE_DOY, SEPTEMBER_EQUINOX_DOY, DECEMBER_SOLSTICE_DOY].map((d) => (
          <line
            key={d}
            x1={xOfDay(d)}
            y1={padT}
            x2={xOfDay(d)}
            y2={padT + plotH}
            stroke="rgba(148, 163, 184, 0.14)"
            strokeWidth="1"
          />
        ))}

        {/* Daylight curve */}
        <path d={areaPath} fill="url(#dayCurveFill)" />
        <path d={linePath} fill="none" stroke="#fbbf24" strokeWidth="1.8" strokeLinejoin="round" />

        {/* Current day playhead */}
        <line x1={currentX} y1={padT - 2} x2={currentX} y2={padT + plotH + 2} stroke="#38bdf8" strokeWidth="1.6" />
        <circle cx={currentX} cy={padT + 2} r="3" fill="#38bdf8" />

        {/* Month labels */}
        {MONTH_TICKS.map((m) => (
          <text
            key={m.doy}
            x={xOfDay(m.doy)}
            y={H - 4}
            textAnchor="middle"
            fill="#94a3b8"
            fontSize="8.5"
            fontFamily="JetBrains Mono, monospace"
          >
            {m.label}
          </text>
        ))}
      </svg>
    </div>
  );
}
