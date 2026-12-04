import type { LocalSolarState } from '../astronomy/engine';
import { DEG2RAD } from '../astronomy/engine';
import { useI18n } from '../i18n';

interface Props {
  local: LocalSolarState;
}

/**
 * Interactive visual explanation of WHY solar elevation drives seasonal heating:
 * A fixed-width sunlight column spreads over a wider ground area (1 / sin(alt))
 * when the Sun is low, diluting energy per square meter!
 */
export function InsolationBeamGauge({ local }: Props) {
  const { t } = useI18n();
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
    ? t.night0Pct
    : local.beamSpreadFactor > 9.9
      ? t.spreadGt10
      : `${local.beamSpreadFactor.toFixed(2)}× ${t.areaSuffix}`;

  const intensityPct = Math.round(Math.min(105, local.relativeInsolation * 100));

  return (
    <div className="insolation-card">
      <div className="insolation-header">
        <span className="micro-label">{t.sunlightConc}</span>
        <span className="mono-badge" title={t.sunlightConc}>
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
            <stop offset="0%" stopColor="#f5a623" stopOpacity="0.48" />
            <stop offset="100%" stopColor="#f5a623" stopOpacity="0.1" />
          </linearGradient>
        </defs>

        {/* Ground surface */}
        <line x1="12" y1={groundY} x2="228" y2={groundY} stroke="rgba(255,255,255,0.22)" strokeWidth="1.2" />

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
              stroke="#f5a623"
              strokeOpacity="0.8"
              strokeWidth="1.1"
              strokeDasharray="3 2"
            />
            <line
              x1={topRightX}
              y1={topRightY}
              x2={rightGroundX}
              y2={groundY}
              stroke="#f5a623"
              strokeOpacity="0.8"
              strokeWidth="1.1"
              strokeDasharray="3 2"
            />

            {/* Heated ground footprint highlight */}
            <line
              x1={leftGroundX}
              y1={groundY}
              x2={rightGroundX}
              y2={groundY}
              stroke="#f5a623"
              strokeWidth="3.5"
              strokeLinecap="round"
            />

            {/* Angle indicator label */}
            <text x="16" y="20" fill="#e4e4e7" fontSize="9.8" fontFamily="SF Mono, JetBrains Mono, monospace">
              {t.angleLabel} {alt.toFixed(1)}°
            </text>
            <text x="16" y="34" fill="#a1a1aa" fontSize="9.8" fontFamily="SF Mono, JetBrains Mono, monospace">
              {t.intensityLabel} {intensityPct}%
            </text>
            <text
              x={centerX}
              y="92"
              textAnchor="middle"
              fill="#71717a"
              fontSize="9.2"
              fontFamily="SF Mono, JetBrains Mono, monospace"
            >
              {t.sameBeamCovers} {spreadLabel}
            </text>
          </>
        ) : (
          <text
            x="120"
            y="48"
            textAnchor="middle"
            fill="#71717a"
            fontSize="10.2"
            fontFamily="-apple-system, Inter, system-ui, sans-serif"
          >
            {t.sunBelowHorizon} ({local.altitudeDeg.toFixed(1)}°) · {t.nightLabel}
          </text>
        )}
      </svg>
    </div>
  );
}
