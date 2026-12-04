import type { LocalSolarState } from '../astronomy/engine';
import { DEG2RAD } from '../astronomy/engine';

interface Props {
  local: LocalSolarState;
}

/**
 * Interactive visual explanation of WHY solar elevation drives seasonal heating:
 * A fixed-width sunlight column spreads over a wider ground area (1 / sin(alt))
 * when the Sun is low, diluting energy per square meter!
 */
export function InsolationBeamGauge({ local }: Props) {
  const alt = Math.max(0, local.altitudeDeg);
  const isLit = local.altitudeDeg > 0.2;
  const sinAlt = Math.sin(Math.max(alt, 4) * DEG2RAD);
  const cosAlt = Math.cos(Math.max(alt, 4) * DEG2RAD);

  // SVG viewport: 240 x 96
  const groundY = 78;
  const centerX = 122;
  const beamHalfWidth = 14;
  // Ground footprint half-width = beamHalfWidth / sin(alt), clamped nicely
  const footprintHalf = isLit ? Math.min(86, beamHalfWidth / sinAlt) : 0;

  // Ray vector arriving from upper-right toward ground center
  const rayLen = 84;
  const dx = cosAlt * rayLen;
  const dy = -sinAlt * rayLen;
  // Perpendicular to ray vector
  const px = -sinAlt * beamHalfWidth;
  const py = -cosAlt * beamHalfWidth;

  const leftGroundX = centerX - footprintHalf;
  const rightGroundX = centerX + footprintHalf;

  // Top of the parallel light shaft
  const topLeftX = centerX + dx + px;
  const topLeftY = groundY + dy + py;
  const topRightX = centerX + dx - px;
  const topRightY = groundY + dy - py;

  const spreadLabel = !isLit
    ? 'Night (0%)'
    : local.beamSpreadFactor > 9.9
      ? '>10× spread'
      : `${local.beamSpreadFactor.toFixed(2)}× area`;

  const intensityPct = Math.round(Math.min(105, local.relativeInsolation * 100));

  return (
    <div className="insolation-card">
      <div className="insolation-header">
        <span className="micro-label">Sunlight Concentration</span>
        <span className="mono-badge" title="Energy per square meter vs direct overhead Sun">
          {isLit ? `${Math.round(local.clearSkyIrradianceWm2)} W/m²` : '0 W/m²'}
        </span>
      </div>

      <svg
        viewBox="0 0 240 96"
        className="insolation-svg"
        role="img"
        aria-label={
          isLit
            ? `Sunbeam hitting ground at ${alt.toFixed(1)} degrees elevation, spreading over ${spreadLabel} with ${intensityPct}% relative intensity.`
            : 'Sun is currently below the horizon; no direct sunlight reaches the ground.'
        }
      >
        <defs>
          <linearGradient id="beamGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#fde047" stopOpacity="0.62" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.18" />
          </linearGradient>
        </defs>

        {/* Ground surface */}
        <line x1="12" y1={groundY} x2="228" y2={groundY} stroke="rgba(148,163,184,0.45)" strokeWidth="1.5" />

        {isLit ? (
          <>
            {/* Fixed-width incoming parallel sunbeam shaft */}
            <polygon
              points={`${topLeftX},${topLeftY} ${topRightX},${topRightY} ${rightGroundX},${groundY} ${leftGroundX},${groundY}`}
              fill="url(#beamGrad)"
            />
            <line
              x1={topLeftX}
              y1={topLeftY}
              x2={leftGroundX}
              y2={groundY}
              stroke="#fbbf24"
              strokeWidth="1.2"
              strokeDasharray="3 2"
            />
            <line
              x1={topRightX}
              y1={topRightY}
              x2={rightGroundX}
              y2={groundY}
              stroke="#fbbf24"
              strokeWidth="1.2"
              strokeDasharray="3 2"
            />

            {/* Heated ground footprint highlight */}
            <line
              x1={leftGroundX}
              y1={groundY}
              x2={rightGroundX}
              y2={groundY}
              stroke="#fbbf24"
              strokeWidth="4"
              strokeLinecap="round"
            />

            {/* Angle indicator label */}
            <text x="16" y="20" fill="#e2e8f0" fontSize="10" fontFamily="JetBrains Mono, monospace">
              Angle: {alt.toFixed(1)}°
            </text>
            <text x="16" y="34" fill="#fbbf24" fontSize="10" fontFamily="JetBrains Mono, monospace">
              Intensity: {intensityPct}%
            </text>
            <text
              x={centerX}
              y="92"
              textAnchor="middle"
              fill="#94a3b8"
              fontSize="9.5"
              fontFamily="JetBrains Mono, monospace"
            >
              Same beam covers {spreadLabel}
            </text>
          </>
        ) : (
          <text
            x="120"
            y="48"
            textAnchor="middle"
            fill="#94a3b8"
            fontSize="10.5"
            fontFamily="Inter, system-ui, sans-serif"
          >
            Sun below horizon ({local.altitudeDeg.toFixed(1)}°) · Night
          </text>
        )}
      </svg>
    </div>
  );
}
