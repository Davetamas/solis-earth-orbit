import { useMemo, useRef, useState, type PointerEvent } from 'react';
import {
  APHELION_DOY,
  DAYS_IN_YEAR,
  DECEMBER_SOLSTICE_DOY,
  JUNE_SOLSTICE_DOY,
  MARCH_EQUINOX_DOY,
  PERIHELION_DOY,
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
  const [chartTab, setChartTab] = useState<'daylight' | 'distance'>('daylight');
  const svgRef = useRef<SVGSVGElement>(null);
  const draggingRef = useRef(false);

  const profile = useMemo(
    () => computeAnnualProfile(latitude, longitude, obliquityDeg, undefined, 4),
    [latitude, longitude, obliquityDeg],
  );

  const W = 260;
  const H = 88;
  const padL = 28;
  const padR = 8;
  const padT = 10;
  const padB = 18;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xOfDay = (d: number) => padL + ((d - 1) / (DAYS_IN_YEAR - 1)) * plotW;
  const yOfHours = (h: number) => padT + (1 - h / 24) * plotH;
  // Earth-Sun distance spans 147.10M km (Perihelion) -> 152.10M km (Aphelion); frame cleanly 146.5..152.7M km
  const distMinAxis = 146.5;
  const distMaxAxis = 152.7;
  const yOfDist = (mkm: number) => padT + (1 - (mkm - distMinAxis) / (distMaxAxis - distMinAxis)) * plotH;

  const { dayLinePath, dayAreaPath, distLinePath, distAreaPath, minH, maxH } = useMemo(() => {
    let minVal = 24;
    let maxVal = 0;
    const dayPts = profile.map((p) => {
      if (p.daylightHours < minVal) minVal = p.daylightHours;
      if (p.daylightHours > maxVal) maxVal = p.daylightHours;
      return `${xOfDay(p.dayOfYear).toFixed(1)},${yOfHours(p.daylightHours).toFixed(1)}`;
    });
    const dLine = `M ${dayPts.join(' L ')}`;
    const dArea = `${dLine} L ${xOfDay(DAYS_IN_YEAR).toFixed(1)},${(padT + plotH).toFixed(1)} L ${xOfDay(1).toFixed(1)},${(padT + plotH).toFixed(1)} Z`;

    const distPts = profile.map(
      (p) => `${xOfDay(p.dayOfYear).toFixed(1)},${yOfDist(p.distanceMillionKm).toFixed(1)}`,
    );
    const rLine = `M ${distPts.join(' L ')}`;
    const rArea = `${rLine} L ${xOfDay(DAYS_IN_YEAR).toFixed(1)},${(padT + plotH).toFixed(1)} L ${xOfDay(1).toFixed(1)},${(padT + plotH).toFixed(1)} Z`;

    return {
      dayLinePath: dLine,
      dayAreaPath: dArea,
      distLinePath: rLine,
      distAreaPath: rArea,
      minH: minVal,
      maxH: maxVal,
    };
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
        <div className="mini-tab-group" role="tablist" aria-label="Annual chart metric">
          <button
            type="button"
            role="tab"
            aria-selected={chartTab === 'daylight'}
            className={`mini-tab ${chartTab === 'daylight' ? 'is-active' : ''}`}
            onClick={() => setChartTab('daylight')}
          >
            Daylight
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={chartTab === 'distance'}
            className={`mini-tab ${chartTab === 'distance' ? 'is-active' : ''}`}
            onClick={() => setChartTab('distance')}
          >
            Sun Dist
          </button>
        </div>
        <span className="mono-badge mono-badge-tight">
          {chartTab === 'daylight'
            ? `${minH.toFixed(1)}–${maxH.toFixed(1)}h`
            : '147.1–152.1M'}
        </span>
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="annual-chart-svg"
        role="img"
        aria-label={
          chartTab === 'daylight'
            ? `Annual daylight hours curve ranging from ${formatDurationHM(minH)} to ${formatDurationHM(maxH)}. Click or drag to change the day of year.`
            : 'Annual Earth-Sun elliptical distance curve from 147.1 million km at January 3 Perihelion to 152.1 million km at July 4 Aphelion. Click or drag to change the day of year.'
        }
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
            <stop offset="0%" stopColor="#f5a623" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#f5a623" stopOpacity="0.02" />
          </linearGradient>
          <linearGradient id="distCurveFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#e4e4e7" stopOpacity="0.26" />
            <stop offset="100%" stopColor="#e4e4e7" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {chartTab === 'daylight' ? (
          <>
            {[24, 12, 0].map((hr) => (
              <g key={hr}>
                <line
                  x1={padL}
                  y1={yOfHours(hr)}
                  x2={W - padR}
                  y2={yOfHours(hr)}
                  stroke={hr === 12 ? 'rgba(255, 255, 255, 0.22)' : 'rgba(255, 255, 255, 0.08)'}
                  strokeDasharray={hr === 12 ? '3 3' : undefined}
                  strokeWidth="1"
                />
                <text
                  x={padL - 4}
                  y={yOfHours(hr) + 3}
                  textAnchor="end"
                  fill="#71717a"
                  fontSize="8.2"
                  fontFamily="SF Mono, JetBrains Mono, monospace"
                >
                  {hr}h
                </text>
              </g>
            ))}

            {[MARCH_EQUINOX_DOY, JUNE_SOLSTICE_DOY, SEPTEMBER_EQUINOX_DOY, DECEMBER_SOLSTICE_DOY].map((d) => (
              <line
                key={d}
                x1={xOfDay(d)}
                y1={padT}
                x2={xOfDay(d)}
                y2={padT + plotH}
                stroke="rgba(255, 255, 255, 0.07)"
                strokeWidth="1"
              />
            ))}

            <path d={dayAreaPath} fill="url(#dayCurveFill)" />
            <path d={dayLinePath} fill="none" stroke="#f5a623" strokeWidth="1.7" strokeLinejoin="round" />
          </>
        ) : (
          <>
            {[152, 149.6, 147].map((mkm) => (
              <g key={mkm}>
                <line
                  x1={padL}
                  y1={yOfDist(mkm)}
                  x2={W - padR}
                  y2={yOfDist(mkm)}
                  stroke={mkm === 149.6 ? 'rgba(255, 255, 255, 0.22)' : 'rgba(255, 255, 255, 0.08)'}
                  strokeDasharray={mkm === 149.6 ? '3 3' : undefined}
                  strokeWidth="1"
                />
                <text
                  x={padL - 3}
                  y={yOfDist(mkm) + 3}
                  textAnchor="end"
                  fill="#71717a"
                  fontSize="7.6"
                  fontFamily="SF Mono, JetBrains Mono, monospace"
                >
                  {mkm === 149.6 ? '1AU' : `${mkm}M`}
                </text>
              </g>
            ))}

            {/* Perihelion & Aphelion callout markers */}
            <circle cx={xOfDay(PERIHELION_DOY)} cy={yOfDist(147.1)} r="2.6" fill="#f5a623" />
            <circle cx={xOfDay(APHELION_DOY)} cy={yOfDist(152.1)} r="2.6" fill="#a1a1aa" />

            <path d={distAreaPath} fill="url(#distCurveFill)" />
            <path d={distLinePath} fill="none" stroke="#d4d4d8" strokeWidth="1.7" strokeLinejoin="round" />
          </>
        )}

        {/* Current day playhead */}
        <line x1={currentX} y1={padT - 2} x2={currentX} y2={padT + plotH + 2} stroke="#f5f5f7" strokeWidth="1.4" />
        <circle cx={currentX} cy={padT + 2} r="2.8" fill="#f5f5f7" />

        {MONTH_TICKS.map((m) => (
          <text
            key={m.doy}
            x={xOfDay(m.doy)}
            y={H - 4}
            textAnchor="middle"
            fill="#71717a"
            fontSize="8.5"
            fontFamily="SF Mono, JetBrains Mono, monospace"
          >
            {m.label}
          </text>
        ))}
      </svg>
    </div>
  );
}
