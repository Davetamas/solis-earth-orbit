import { useMemo, useRef, useState, type PointerEvent } from 'react';
import {
  DAYS_IN_YEAR,
  computeSolsticeShiftWindow,
  formatDurationHM,
  formatHoursHHMM,
  type SolsticeShiftPoint,
} from '../astronomy/engine';

interface Props {
  latitude: number;
  longitude: number;
  locationName: string;
  timeZone?: string;
  obliquityDeg: number;
  dayOfYear: number;
  onSelectDay: (doy: number) => void;
  onUseMidLatitude?: () => void;
}

function fmtSignedSec(sec: number): string {
  const rounded = Math.round(sec);
  if (rounded === 0) return '0s/d';
  return `${rounded > 0 ? '+' : '−'}${Math.abs(rounded)}s/d`;
}

/**
 * Interactive visual explainer for why Earliest Sunset, Shortest Day, and Latest Sunrise
 * happen on three different dates around a solstice:
 * Shows the zoomed 55-day Sunset / Solar Noon / Sunrise sparklines aligned on one timeline
 * plus the live daily "Tug-of-War" between Solar Noon clock drift and daylight length change.
 */
export function SolsticeShiftExplorer({
  latitude,
  longitude,
  locationName,
  timeZone,
  obliquityDeg,
  dayOfYear,
  onSelectDay,
  onUseMidLatitude,
}: Props) {
  const [solstice, setSolstice] = useState<'dec' | 'jun'>('dec');
  const svgRef = useRef<SVGSVGElement>(null);
  const draggingRef = useRef(false);

  const win = useMemo(
    () => computeSolsticeShiftWindow(solstice, latitude, longitude, obliquityDeg, timeZone),
    [solstice, latitude, longitude, obliquityDeg, timeZone],
  );

  // Locate current day inside the 55-day window (handling Dec 31 -> Jan 1 wrap)
  const activePoint: SolsticeShiftPoint = useMemo(() => {
    const rounded = Math.round(dayOfYear);
    let best = win.solsticeDay;
    let bestDist = 999;
    for (const p of win.points) {
      const rawDiff = Math.abs(p.dayOfYear - rounded);
      const wrapDiff = Math.min(rawDiff, DAYS_IN_YEAR - rawDiff);
      if (wrapDiff < bestDist) {
        bestDist = wrapDiff;
        best = p;
      }
    }
    return bestDist <= 1 ? best : win.solsticeDay;
  }, [dayOfYear, win]);

  const isCurrentInWindow = useMemo(() => {
    const rounded = Math.round(dayOfYear);
    return win.points.some((p) => {
      const rawDiff = Math.abs(p.dayOfYear - rounded);
      return Math.min(rawDiff, DAYS_IN_YEAR - rawDiff) <= 1;
    });
  }, [dayOfYear, win]);

  // SVG Layout: 340 x 136 with 3 crisply separated aligned sparkline lanes
  const W = 340;
  const H = 136;
  const padL = 56;
  const padR = 10;
  const plotW = W - padL - padR;

  const minOff = win.points[0]?.offsetDays ?? -26;
  const maxOff = win.points[win.points.length - 1]?.offsetDays ?? 28;
  const xOfOff = (off: number) => padL + ((off - minOff) / (maxOff - minOff)) * plotW;

  const buildLanePath = (
    values: Array<{ off: number; val: number | null }>,
    yTop: number,
    yBottom: number,
  ): { path: string; yOf: (v: number) => number; minV: number; maxV: number } => {
    const valid = values.filter((v): v is { off: number; val: number } => v.val !== null);
    if (valid.length === 0) {
      return { path: '', yOf: () => (yTop + yBottom) / 2, minV: 0, maxV: 1 };
    }
    let minV = Infinity;
    let maxV = -Infinity;
    for (const item of valid) {
      if (item.val < minV) minV = item.val;
      if (item.val > maxV) maxV = item.val;
    }
    const span = Math.max(maxV - minV, 1 / 60); // At least 1 minute vertical span
    const padSpan = span * 0.14;
    const lo = minV - padSpan;
    const hi = maxV + padSpan;
    // Higher on chart = LATER clock time (makes upward slope of Noon drift immediately readable!)
    const yOf = (v: number) => yBottom - ((v - lo) / (hi - lo)) * (yBottom - yTop);
    const path = `M ${valid.map((it) => `${xOfOff(it.off).toFixed(1)},${yOf(it.val).toFixed(1)}`).join(' L ')}`;
    return { path, yOf, minV, maxV };
  };

  const sunsetLane = useMemo(
    () =>
      buildLanePath(
        win.points.map((p) => ({ off: p.offsetDays, val: p.sunsetClockHours })),
        10,
        38,
      ),
    [win],
  );

  const noonLane = useMemo(
    () =>
      buildLanePath(
        win.points.map((p) => ({ off: p.offsetDays, val: p.noonClockHours })),
        50,
        76,
      ),
    [win],
  );

  const sunriseLane = useMemo(
    () =>
      buildLanePath(
        win.points.map((p) => ({ off: p.offsetDays, val: p.sunriseClockHours })),
        88,
        116,
      ),
    [win],
  );

  // Pick the 3 iconic staggered milestones for this solstice + hemisphere
  const leftMilestone = win.isWinterForObserver ? win.earliestSunset : win.earliestSunrise;
  const rightMilestone = win.isWinterForObserver ? win.latestSunrise : win.latestSunset;
  const leftTitle = win.isWinterForObserver ? 'Earliest Set' : 'Earliest Rise';
  const centerTitle = win.isWinterForObserver ? 'Shortest Day' : 'Longest Day';
  const rightTitle = win.isWinterForObserver ? 'Latest Rise' : 'Latest Set';

  const pickDayFromPointer = (e: PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * W;
    const t = Math.max(0, Math.min(1, (relX - padL) / plotW));
    const idx = Math.round(t * (win.points.length - 1));
    const pt = win.points[idx];
    if (pt) onSelectDay(pt.dayOfYear);
  };

  // Normalized tug-of-war bar widths (scale ±50 s/day cleanly)
  const clampBarPct = (sec: number) => Math.min(100, (Math.abs(sec) / 48) * 100);
  const noonRate = activePoint.noonDriftSecPerDay;
  const halfDayRate = activePoint.halfDayChangeSecPerDay;
  const setRate = activePoint.sunsetChangeSecPerDay;
  const riseRate = activePoint.sunriseChangeSecPerDay;

  return (
    <div className="solstice-explorer">
      <div className="solstice-explorer-head">
        <div className="mini-tab-group" role="tablist" aria-label="Solstice shift season">
          <button
            type="button"
            role="tab"
            aria-selected={solstice === 'dec'}
            className={`mini-tab ${solstice === 'dec' ? 'is-active' : ''}`}
            onClick={() => {
              setSolstice('dec');
              onSelectDay(355);
            }}
          >
            Dec Solstice
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={solstice === 'jun'}
            className={`mini-tab ${solstice === 'jun' ? 'is-active' : ''}`}
            onClick={() => {
              setSolstice('jun');
              onSelectDay(172);
            }}
          >
            Jun Solstice
          </button>
        </div>
        <span className="solstice-city-tag">
          {locationName} · {win.tzLabel}
        </span>
      </div>

      {!win.hasNormalSunEvents ? (
        <div className="solstice-polar-fallback">
          <p>
            <strong>{locationName}</strong> has {win.solsticeDay.daylightHours > 12 ? '24h Midnight Sun' : 'Polar Night'}{' '}
            around this solstice, so there is no daily sunrise/sunset curve to compare.
          </p>
          {onUseMidLatitude && (
            <button type="button" className="chip-btn" onClick={onUseMidLatitude}>
              View in Budapest (47.5°N)
            </button>
          )}
        </div>
      ) : (
        <>
          {/* 3 Staggered Clickable Milestones (Left -> Solstice -> Right) */}
          <div className="solstice-milestones" role="group" aria-label="Key solstice shift dates">
            {leftMilestone && (
              <button
                type="button"
                className={`solstice-ms-btn ${Math.abs(activePoint.offsetDays - leftMilestone.offsetDays) <= 1 ? 'is-active' : ''}`}
                onClick={() => onSelectDay(leftMilestone.dayOfYear)}
              >
                <span className="solstice-ms-kicker">
                  <i className="dot dot-gold" aria-hidden="true" />
                  {leftTitle}
                </span>
                <strong className="mono-val">{leftMilestone.dateLabel}</strong>
                <small className="mono-dim">
                  {formatHoursHHMM(
                    win.isWinterForObserver ? leftMilestone.sunsetClockHours : leftMilestone.sunriseClockHours,
                  )}
                </small>
              </button>
            )}

            <button
              type="button"
              className={`solstice-ms-btn ${Math.abs(activePoint.offsetDays - win.solsticeDay.offsetDays) <= 1 ? 'is-active' : ''}`}
              onClick={() => onSelectDay(win.solsticeDay.dayOfYear)}
            >
              <span className="solstice-ms-kicker">
                <i className="dot dot-white" aria-hidden="true" />
                {centerTitle}
              </span>
              <strong className="mono-val">{win.solsticeDay.dateLabel}</strong>
              <small className="mono-dim">{formatDurationHM(win.solsticeDay.daylightHours)}</small>
            </button>

            {rightMilestone && (
              <button
                type="button"
                className={`solstice-ms-btn ${Math.abs(activePoint.offsetDays - rightMilestone.offsetDays) <= 1 ? 'is-active' : ''}`}
                onClick={() => onSelectDay(rightMilestone.dayOfYear)}
              >
                <span className="solstice-ms-kicker">
                  <i className="dot dot-dusk" aria-hidden="true" />
                  {rightTitle}
                </span>
                <strong className="mono-val">{rightMilestone.dateLabel}</strong>
                <small className="mono-dim">
                  {formatHoursHHMM(
                    win.isWinterForObserver ? rightMilestone.sunriseClockHours : rightMilestone.sunsetClockHours,
                  )}
                </small>
              </button>
            )}
          </div>

          {/* Zoomed 55-day Aligned 3-Lane Scrubbable SVG Chart */}
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            className="solstice-chart-svg"
            role="img"
            aria-label={`Zoomed 55-day chart around ${win.solsticeDay.dateLabel} showing Sunset, Solar Noon drift, and Sunrise curves. Drag horizontally to scrub dates.`}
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
            {/* Subtle lane dividers */}
            <line x1={padL} y1={44} x2={W - padR} y2={44} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
            <line x1={padL} y1={82} x2={W - padR} y2={82} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />

            {/* Solstice vertical reference hairline */}
            <line
              x1={xOfOff(win.solsticeDay.offsetDays)}
              y1={6}
              x2={xOfOff(win.solsticeDay.offsetDays)}
              y2={120}
              stroke="rgba(255,255,255,0.22)"
              strokeDasharray="3 3"
              strokeWidth="1"
            />

            {/* Lane Labels (Left Axis) */}
            <text x={padL - 6} y={22} textAnchor="end" fill="#f5a623" fontSize="8.5" fontWeight="600">
              Sunset
            </text>
            <text x={padL - 6} y={33} textAnchor="end" fill="#71717a" fontSize="7.4" fontFamily="SF Mono, monospace">
              {formatHoursHHMM(sunsetLane.minV)}
            </text>

            <text x={padL - 6} y={60} textAnchor="end" fill="#f5f5f7" fontSize="8.5" fontWeight="600">
              Noon
            </text>
            <text x={padL - 6} y={71} textAnchor="end" fill="#71717a" fontSize="7.4" fontFamily="SF Mono, monospace">
              {fmtSignedSec(win.solsticeDay.noonDriftSecPerDay)}
            </text>

            <text x={padL - 6} y={99} textAnchor="end" fill="#e8795e" fontSize="8.5" fontWeight="600">
              Sunrise
            </text>
            <text x={padL - 6} y={110} textAnchor="end" fill="#71717a" fontSize="7.4" fontFamily="SF Mono, monospace">
              {formatHoursHHMM(sunriseLane.maxV)}
            </text>

            {/* 3 Zoomed Curves (higher = later on clock) */}
            <path d={sunsetLane.path} fill="none" stroke="#f5a623" strokeWidth="1.75" strokeLinejoin="round" />
            <path d={noonLane.path} fill="none" stroke="#e4e4e7" strokeWidth="1.6" strokeLinejoin="round" />
            <path d={sunriseLane.path} fill="none" stroke="#e8795e" strokeWidth="1.75" strokeLinejoin="round" />

            {/* Highlight dots on Earliest Sunset & Latest Sunrise (or summer equivalents) */}
            {win.isWinterForObserver && win.earliestSunset?.sunsetClockHours != null && (
              <circle
                cx={xOfOff(win.earliestSunset.offsetDays)}
                cy={sunsetLane.yOf(win.earliestSunset.sunsetClockHours)}
                r="3.4"
                fill="#f5a623"
                stroke="#09090b"
                strokeWidth="1.2"
              />
            )}
            {!win.isWinterForObserver && win.latestSunset?.sunsetClockHours != null && (
              <circle
                cx={xOfOff(win.latestSunset.offsetDays)}
                cy={sunsetLane.yOf(win.latestSunset.sunsetClockHours)}
                r="3.4"
                fill="#f5a623"
                stroke="#09090b"
                strokeWidth="1.2"
              />
            )}
            {win.isWinterForObserver && win.latestSunrise?.sunriseClockHours != null && (
              <circle
                cx={xOfOff(win.latestSunrise.offsetDays)}
                cy={sunriseLane.yOf(win.latestSunrise.sunriseClockHours)}
                r="3.4"
                fill="#e8795e"
                stroke="#09090b"
                strokeWidth="1.2"
              />
            )}
            {!win.isWinterForObserver && win.earliestSunrise?.sunriseClockHours != null && (
              <circle
                cx={xOfOff(win.earliestSunrise.offsetDays)}
                cy={sunriseLane.yOf(win.earliestSunrise.sunriseClockHours)}
                r="3.4"
                fill="#e8795e"
                stroke="#09090b"
                strokeWidth="1.2"
              />
            )}

            {/* Live Scrub Playhead */}
            {isCurrentInWindow && (
              <g>
                <line
                  x1={xOfOff(activePoint.offsetDays)}
                  y1={4}
                  x2={xOfOff(activePoint.offsetDays)}
                  y2={120}
                  stroke="#f5f5f7"
                  strokeWidth="1.3"
                />
                <circle cx={xOfOff(activePoint.offsetDays)} cy={6} r="2.6" fill="#f5f5f7" />
              </g>
            )}

            {/* X-axis date labels */}
            {[win.points[0], leftMilestone, win.solsticeDay, rightMilestone, win.points[win.points.length - 1]]
              .filter((p): p is SolsticeShiftPoint => Boolean(p))
              .filter(
                (p, idx, arr) =>
                  idx === 0 || Math.abs(xOfOff(p.offsetDays) - xOfOff(arr[idx - 1].offsetDays)) > 36,
              )
              .map((p, idx, arr) => (
                <text
                  key={p.offsetDays}
                  x={xOfOff(p.offsetDays)}
                  y={132}
                  textAnchor={idx === 0 ? 'start' : idx === arr.length - 1 ? 'end' : 'middle'}
                  fill={p.offsetDays === win.solsticeDay.offsetDays ? '#f5f5f7' : '#71717a'}
                  fontSize="7.6"
                  fontFamily="SF Mono, JetBrains Mono, monospace"
                >
                  {p.dateLabel}
                </text>
              ))}
          </svg>

          {/* Live Daily "Tug-of-War" Physics Meter */}
          <div className="tug-card">
            <div className="tug-header">
              <span className="tug-title">Daily Tug-of-War · {activePoint.dateLabel}</span>
              <span className="mono-dim">Up = later on clock</span>
            </div>

            <div className="tug-row">
              <span className="tug-label">Noon clock slide</span>
              <div className="tug-bar-track" aria-hidden="true">
                <span className="tug-bar-fill is-noon" style={{ width: `${clampBarPct(noonRate)}%` }} />
              </div>
              <strong className="mono-val tug-val">{fmtSignedSec(noonRate)}</strong>
            </div>

            <div className="tug-row">
              <span className="tug-label">½ Daylight change</span>
              <div className="tug-bar-track" aria-hidden="true">
                <span
                  className={`tug-bar-fill ${halfDayRate >= 0 ? 'is-grow' : 'is-shrink'}`}
                  style={{ width: `${clampBarPct(halfDayRate)}%` }}
                />
              </div>
              <strong className="mono-val tug-val">{fmtSignedSec(halfDayRate)}</strong>
            </div>

            <div className="tug-verdict">
              <span>
                Sunset:{' '}
                <strong className="mono-val">
                  {setRate !== null ? fmtSignedSec(setRate) : '—'}
                </strong>{' '}
                <em>
                  {setRate === null
                    ? ''
                    : Math.abs(setRate) < 2.5
                      ? win.isWinterForObserver
                        ? '(Earliest!)'
                        : '(Latest!)'
                      : setRate > 0
                        ? '(later)'
                        : '(earlier)'}
                </em>
              </span>
              <span>
                Sunrise:{' '}
                <strong className="mono-val">
                  {riseRate !== null ? fmtSignedSec(riseRate) : '—'}
                </strong>{' '}
                <em>
                  {riseRate === null
                    ? ''
                    : Math.abs(riseRate) < 2.5
                      ? win.isWinterForObserver
                        ? '(Latest!)'
                        : '(Earliest!)'
                      : riseRate > 0
                        ? '(later)'
                        : '(earlier)'}
                </em>
              </span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
