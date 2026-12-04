import { useMemo, useRef, useState, type PointerEvent } from 'react';
import {
  DAYS_IN_YEAR,
  DECEMBER_SOLSTICE_DOY,
  JUNE_SOLSTICE_DOY,
  computeAnnualProfile,
  computeSolsticeShiftWindow,
  formatHoursHHMM,
  type SolsticeShiftPoint,
} from '../astronomy/engine';
import {
  MONTH_TICKS_CURTAIN,
  formatDateLocalized,
  formatDurationLocalized,
  translateLocationName,
  useI18n,
} from '../i18n';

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

type ExplorerView = 'dec' | 'jun' | 'year';

interface ShearedDayPoint {
  raw: SolsticeShiftPoint;
  sunriseH: number;
  noonH: number;
  sunsetH: number;
}

/**
 * Visual-first interactive proof of WHY Earliest Sunset, Shortest Day, and Latest Sunrise
 * happen on 3 different dates, plus a Full-Year 24-Hour Sunrise/Sunset Daylight Curtain.
 *
 * Key breakthrough: A continuous 0% -> 100% "Sun Clock Drift" slider lets you physically
 * shear the symmetric hourglass of daylight into Real Earth's tilted hourglass and WATCH
 * the Earliest Sunset dot glide from Dec 21 -> Dec 11 and Latest Sunrise glide from Dec 21 -> Jan 1!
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
  const { lang, t } = useI18n();
  const [view, setView] = useState<ExplorerView>('dec');
  const [driftAmount, setDriftAmount] = useState<number>(1.0); // 0 = Ideal 24h symmetric sun, 1 = Real Earth
  const svgRef = useRef<SVGSVGElement>(null);
  const draggingRef = useRef(false);

  const solsticeMode: 'dec' | 'jun' = view === 'jun' ? 'jun' : 'dec';

  const win = useMemo(
    () => computeSolsticeShiftWindow(solsticeMode, latitude, longitude, obliquityDeg, timeZone),
    [solsticeMode, latitude, longitude, obliquityDeg, timeZone],
  );

  const annualProfile = useMemo(
    () => computeAnnualProfile(latitude, longitude, obliquityDeg, undefined, 3, timeZone),
    [latitude, longitude, obliquityDeg, timeZone],
  );

  // Compute continuously sheared Sunrise / Noon / Sunset points for the current driftAmount (0..1)
  const shearedData = useMemo(() => {
    if (!win.hasNormalSunEvents) {
      return {
        rows: [] as ShearedDayPoint[],
        leftExtreme: null as ShearedDayPoint | null,
        rightExtreme: null as ShearedDayPoint | null,
        solsticeRow: null as ShearedDayPoint | null,
        refNoon: win.solsticeDay.noonClockHours,
        refRise: 7,
        refSet: 16,
        spanHours: 0.75,
        totalNoonShiftMin: 0,
      };
    }

    const refNoon = win.solsticeDay.noonClockHours;
    const rows: ShearedDayPoint[] = [];

    for (const p of win.points) {
      const halfDay = p.daylightHours / 2;
      const shift = (p.noonClockHours - refNoon) * driftAmount;
      rows.push({
        raw: p,
        sunriseH: refNoon - halfDay + shift,
        noonH: refNoon + shift,
        sunsetH: refNoon + halfDay + shift,
      });
    }

    // Find live extreme Sunrise & Sunset rows for the CURRENT slider driftAmount!
    let earliestSet = rows[0];
    let latestSet = rows[0];
    let earliestRise = rows[0];
    let latestRise = rows[0];
    for (const r of rows) {
      if (r.sunsetH < earliestSet.sunsetH) earliestSet = r;
      if (r.sunsetH > latestSet.sunsetH) latestSet = r;
      if (r.sunriseH < earliestRise.sunriseH) earliestRise = r;
      if (r.sunriseH > latestRise.sunriseH) latestRise = r;
    }

    const solsticeRow = rows.find((r) => r.raw.offsetDays === win.solsticeDay.offsetDays) ?? rows[0];
    const refRise = solsticeRow.raw.sunriseClockHours ?? refNoon - solsticeRow.raw.daylightHours / 2;
    const refSet = solsticeRow.raw.sunsetClockHours ?? refNoon + solsticeRow.raw.daylightHours / 2;

    // Shared identical minute scale across ALL 3 columns (so the diagonal Noon tilt & edge shear are true 1:1!)
    let maxDev = 0.25; // At least ±15 min
    for (const p of win.points) {
      if (p.sunriseClockHours !== null) maxDev = Math.max(maxDev, Math.abs(p.sunriseClockHours - refRise));
      if (p.sunsetClockHours !== null) maxDev = Math.max(maxDev, Math.abs(p.sunsetClockHours - refSet));
      maxDev = Math.max(maxDev, Math.abs(p.noonClockHours - refNoon));
    }
    const spanHours = Math.min(1.6, maxDev * 2.35);
    const totalNoonShiftMin = Math.round(
      (win.points[win.points.length - 1].noonClockHours - win.points[0].noonClockHours) * 60,
    );

    return {
      rows,
      leftExtreme: win.isWinterForObserver ? earliestSet : earliestRise,
      rightExtreme: win.isWinterForObserver ? latestRise : latestSet,
      solsticeRow,
      refNoon,
      refRise,
      refSet,
      spanHours,
      totalNoonShiftMin,
    };
  }, [win, driftAmount]);

  // Closest row in window to currently selected app dayOfYear
  const activeRowIndex = useMemo(() => {
    if (shearedData.rows.length === 0) return -1;
    const rounded = Math.round(dayOfYear);
    let bestIdx = -1;
    let bestDist = 999;
    shearedData.rows.forEach((r, idx) => {
      const rawDiff = Math.abs(r.raw.dayOfYear - rounded);
      const wrapDiff = Math.min(rawDiff, DAYS_IN_YEAR - rawDiff);
      if (wrapDiff < bestDist) {
        bestDist = wrapDiff;
        bestIdx = idx;
      }
    });
    return bestDist <= 1 ? bestIdx : -1;
  }, [dayOfYear, shearedData.rows]);

  const activeAnnualPoint = useMemo(() => {
    let best = annualProfile[0];
    let bestDiff = 999;
    for (const p of annualProfile) {
      const diff = Math.abs(p.dayOfYear - dayOfYear);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = p;
      }
    }
    return best;
  }, [annualProfile, dayOfYear]);

  // --- Geometry for Hourglass Zoom View (360 x 176) ---
  const W = 360;
  const H = 176;
  const padL = 44;
  const padR = 8;
  const padT = 18;
  const padB = 10;
  const plotH = H - padT - padB;
  const colGap = 6;
  const colW = (W - padL - padR - colGap * 2) / 3;
  const col1X = padL;
  const col2X = padL + colW + colGap;
  const col3X = padL + (colW + colGap) * 2;

  const yOfRowIdx = (idx: number) =>
    padT + (idx / Math.max(1, shearedData.rows.length - 1)) * plotH;

  const mapHourToCol = (h: number, refH: number, colStart: number) => {
    const norm = 0.5 + (h - refH) / shearedData.spanHours;
    return colStart + Math.max(0.02, Math.min(0.98, norm)) * colW;
  };

  // Build Hourglass SVG polygons & paths
  const hourglassPaths = useMemo(() => {
    const rows = shearedData.rows;
    if (rows.length === 0) return null;

    const risePts = rows.map((r, i) => ({
      x: mapHourToCol(r.sunriseH, shearedData.refRise, col1X),
      y: yOfRowIdx(i),
    }));
    const noonPts = rows.map((r, i) => ({
      x: mapHourToCol(r.noonH, shearedData.refNoon, col2X),
      y: yOfRowIdx(i),
    }));
    const setPts = rows.map((r, i) => ({
      x: mapHourToCol(r.sunsetH, shearedData.refSet, col3X),
      y: yOfRowIdx(i),
    }));

    const toLine = (pts: Array<{ x: number; y: number }>) =>
      `M ${pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' L ')}`;

    const topY = yOfRowIdx(0).toFixed(1);
    const botY = yOfRowIdx(rows.length - 1).toFixed(1);

    // Golden daylight fills: right of Sunrise in Col 1, full Col 2, left of Sunset in Col 3!
    const col1DayFill = `${toLine(risePts)} L ${(col1X + colW).toFixed(1)},${botY} L ${(col1X + colW).toFixed(1)},${topY} Z`;
    const col3DayFill = `${toLine(setPts)} L ${col3X.toFixed(1)},${botY} L ${col3X.toFixed(1)},${topY} Z`;

    return {
      riseLine: toLine(risePts),
      noonLine: toLine(noonPts),
      setLine: toLine(setPts),
      col1DayFill,
      col3DayFill,
      risePts,
      noonPts,
      setPts,
    };
  }, [shearedData, col1X, col2X, col3X, colW]);

  // --- Geometry for Full-Year 24-Hour Daylight Curtain (360 x 162) ---
  const yW = 360;
  const yH = 162;
  const yPadL = 34;
  const yPadR = 10;
  const yPadT = 10;
  const yPadB = 20;
  const yPlotW = yW - yPadL - yPadR;
  const yPlotH = yH - yPadT - yPadB;

  const xOfYearDay = (d: number) => yPadL + ((d - 1) / (DAYS_IN_YEAR - 1)) * yPlotW;
  const yOfClockHour = (h: number) => yPadT + (1 - Math.max(0, Math.min(24, h)) / 24) * yPlotH;

  const yearCurtainPaths = useMemo(() => {
    const valid = annualProfile.filter(
      (p): p is typeof p & { sunriseClockHours: number; sunsetClockHours: number } =>
        p.sunriseClockHours !== null && p.sunsetClockHours !== null,
    );
    const noonLine = `M ${annualProfile
      .map((p) => `${xOfYearDay(p.dayOfYear).toFixed(1)},${yOfClockHour(p.noonClockHours).toFixed(1)}`)
      .join(' L ')}`;

    if (valid.length < 3) {
      return { dayPoly: '', riseLine: '', setLine: '', noonLine };
    }

    const setLine = `M ${valid
      .map((p) => `${xOfYearDay(p.dayOfYear).toFixed(1)},${yOfClockHour(p.sunsetClockHours).toFixed(1)}`)
      .join(' L ')}`;
    const riseLine = `M ${valid
      .map((p) => `${xOfYearDay(p.dayOfYear).toFixed(1)},${yOfClockHour(p.sunriseClockHours).toFixed(1)}`)
      .join(' L ')}`;
    const revRise = [...valid]
      .reverse()
      .map((p) => `${xOfYearDay(p.dayOfYear).toFixed(1)},${yOfClockHour(p.sunriseClockHours).toFixed(1)}`)
      .join(' L ');
    const dayPoly = `${setLine} L ${revRise} Z`;

    return { dayPoly, riseLine, setLine, noonLine };
  }, [annualProfile]);

  const scrubHourglass = (e: PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg || shearedData.rows.length === 0) return;
    const rect = svg.getBoundingClientRect();
    const relY = ((e.clientY - rect.top) / rect.height) * H;
    const t = Math.max(0, Math.min(1, (relY - padT) / plotH));
    const idx = Math.round(t * (shearedData.rows.length - 1));
    const row = shearedData.rows[idx];
    if (row) onSelectDay(row.raw.dayOfYear);
  };

  const scrubYearCurtain = (e: PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * yW;
    const t = Math.max(0, Math.min(1, (relX - yPadL) / yPlotW));
    onSelectDay(1 + t * (DAYS_IN_YEAR - 1));
  };

  const leftTitle = win.isWinterForObserver ? t.earliestSet : t.earliestRise;
  const centerTitle = win.isWinterForObserver ? t.shortestDay : t.longestDay;
  const rightTitle = win.isWinterForObserver ? t.latestRise : t.latestSet;

  const leftMs = shearedData.leftExtreme;
  const centerMs = shearedData.solsticeRow;
  const rightMs = shearedData.rightExtreme;
  const displayCity = translateLocationName(locationName, lang);
  const hourUnit = lang === 'hu' ? 'ó' : 'h';

  const solsticeRowIdx = shearedData.rows.findIndex((r) => r.raw.offsetDays === win.solsticeDay.offsetDays);
  const leftMsIdx = leftMs ? shearedData.rows.indexOf(leftMs) : -1;
  const rightMsIdx = rightMs ? shearedData.rows.indexOf(rightMs) : -1;

  return (
    <div className="solstice-explorer">
      {/* Mode switcher: Dec Hourglass Zoom | Jun Peak Zoom | Full Year 24h Curtain */}
      <div className="solstice-explorer-head">
        <div className="mini-tab-group" role="tablist" aria-label="Sunrise and sunset visualizer mode">
          <button
            type="button"
            role="tab"
            aria-selected={view === 'dec'}
            className={`mini-tab ${view === 'dec' ? 'is-active' : ''}`}
            onClick={() => {
              setView('dec');
              onSelectDay(DECEMBER_SOLSTICE_DOY);
            }}
          >
            {t.decZoom}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'jun'}
            className={`mini-tab ${view === 'jun' ? 'is-active' : ''}`}
            onClick={() => {
              setView('jun');
              onSelectDay(JUNE_SOLSTICE_DOY);
            }}
          >
            {t.junZoom}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'year'}
            className={`mini-tab ${view === 'year' ? 'is-active' : ''}`}
            onClick={() => setView('year')}
          >
            {t.fullYear}
          </button>
        </div>
        <span className="solstice-city-tag">
          {displayCity} · {win.tzLabel}
        </span>
      </div>

      {view === 'year' ? (
        /* ============ FULL-YEAR 24-HOUR SUNRISE & SUNSET DAYLIGHT CURTAIN ============ */
        <>
          <div className="year-curtain-readout">
            <strong className="mono-val">{formatDateLocalized(dayOfYear, lang)}</strong>
            <span className="mono-dim">
              {t.riseShort}{' '}
              <b className="txt-dusk">
                {activeAnnualPoint?.sunriseClockHours != null
                  ? formatHoursHHMM(activeAnnualPoint.sunriseClockHours)
                  : '—'}
              </b>
            </span>
            <span className="mono-dim">
              {t.noonShort}{' '}
              <b className="txt-white">{activeAnnualPoint ? formatHoursHHMM(activeAnnualPoint.noonClockHours) : '—'}</b>
            </span>
            <span className="mono-dim">
              {t.setShort}{' '}
              <b className="txt-sun">
                {activeAnnualPoint?.sunsetClockHours != null
                  ? formatHoursHHMM(activeAnnualPoint.sunsetClockHours)
                  : '—'}
              </b>
            </span>
          </div>

          <svg
            ref={svgRef}
            viewBox={`0 0 ${yW} ${yH}`}
            className="solstice-chart-svg is-horizontal-scrub"
            role="img"
            aria-label="Full-year 24-hour Sunrise, Solar Noon, and Sunset curtain chart. Drag horizontally to inspect every day of the year."
            onPointerDown={(e) => {
              draggingRef.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              scrubYearCurtain(e);
            }}
            onPointerMove={(e) => {
              if (draggingRef.current) scrubYearCurtain(e);
            }}
            onPointerUp={() => {
              draggingRef.current = false;
            }}
          >
            <defs>
              <linearGradient id="curtainGold" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f5a623" stopOpacity="0.34" />
                <stop offset="50%" stopColor="#f5a623" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#e8795e" stopOpacity="0.30" />
              </linearGradient>
            </defs>

            {/* Horizontal clock hour grid (00:00 -> 24:00) */}
            {[24, 18, 12, 6, 0].map((hr) => (
              <g key={hr}>
                <line
                  x1={yPadL}
                  y1={yOfClockHour(hr)}
                  x2={yW - yPadR}
                  y2={yOfClockHour(hr)}
                  stroke={hr === 12 ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.07)'}
                  strokeDasharray={hr === 12 ? '3 3' : undefined}
                  strokeWidth="1"
                />
                <text
                  x={yPadL - 5}
                  y={yOfClockHour(hr) + 3}
                  textAnchor="end"
                  fill="#71717a"
                  fontSize="7.8"
                  fontFamily="SF Mono, JetBrains Mono, monospace"
                >
                  {String(hr).padStart(2, '0')}
                  {hourUnit}
                </text>
              </g>
            ))}

            {/* Glowing Golden Daylight Curtain bounded by Sunset (top) & Sunrise (bottom) */}
            {yearCurtainPaths.dayPoly && <path d={yearCurtainPaths.dayPoly} fill="url(#curtainGold)" />}
            {yearCurtainPaths.setLine && (
              <path d={yearCurtainPaths.setLine} fill="none" stroke="#f5a623" strokeWidth="1.8" />
            )}
            {yearCurtainPaths.riseLine && (
              <path d={yearCurtainPaths.riseLine} fill="none" stroke="#e8795e" strokeWidth="1.8" />
            )}
            {/* Wavy Solar Noon spine showing the clock drift across all 12 months */}
            <path
              d={yearCurtainPaths.noonLine}
              fill="none"
              stroke="#f5f5f7"
              strokeWidth="1.2"
              strokeDasharray="2.5 2.5"
              opacity="0.82"
            />

            {/* Direct curve labels */}
            <text x={xOfYearDay(172)} y={yOfClockHour(21.7)} textAnchor="middle" fill="#f5a623" fontSize="7.6" fontWeight="600">
              {t.sunset}
            </text>
            <text x={xOfYearDay(172)} y={yOfClockHour(13.4)} textAnchor="middle" fill="#e4e4e7" fontSize="7.2">
              {t.solarNoon}
            </text>
            <text x={xOfYearDay(172)} y={yOfClockHour(2.7)} textAnchor="middle" fill="#e8795e" fontSize="7.6" fontWeight="600">
              {t.sunrise}
            </text>

            {/* Current Day vertical playhead */}
            <line
              x1={xOfYearDay(dayOfYear)}
              y1={yPadT}
              x2={xOfYearDay(dayOfYear)}
              y2={yPadT + yPlotH}
              stroke="#f5f5f7"
              strokeWidth="1.35"
            />
            <circle cx={xOfYearDay(dayOfYear)} cy={yPadT + 2} r="2.6" fill="#f5f5f7" />

            {/* Month labels */}
            {MONTH_TICKS_CURTAIN[lang].map((m) => (
              <text
                key={m.doy}
                x={xOfYearDay(m.doy)}
                y={yH - 5}
                textAnchor="middle"
                fill="#71717a"
                fontSize="7.8"
                fontFamily="SF Mono, JetBrains Mono, monospace"
              >
                {m.label}
              </text>
            ))}
          </svg>

          <p className="hourglass-caption">
            {t.yearCaption1}
            <strong>{t.solarNoon}</strong>
            {t.yearCaption2}
            <strong>{t.decZoom}</strong>
            {t.yearCaption3}
          </p>
        </>
      ) : !win.hasNormalSunEvents || !hourglassPaths ? (
        <div className="solstice-polar-fallback">
          <p>
            <strong>{displayCity}</strong> {t.polarFallback1}{' '}
            {win.solsticeDay.daylightHours > 12 ? t.polarFallbackDay : t.polarFallbackNight} {t.polarFallback2}
          </p>
          {onUseMidLatitude && (
            <button type="button" className="chip-btn" onClick={onUseMidLatitude}>
              {t.viewInBudapest}
            </button>
          )}
        </div>
      ) : (
        /* ============ INTERACTIVE SHEARING HOURGLASS PROOF (0% NO DRIFT <-> 100% REAL EARTH) ============ */
        <>
          {/* 3 Live Milestone Pills that ACTUALLY SHIFT DATES as you drag the Drift slider! */}
          <div className="solstice-milestones" role="group" aria-label="Live solstice shift milestones">
            {leftMs && (
              <button
                type="button"
                className={`solstice-ms-btn ${activeRowIndex === leftMsIdx ? 'is-active' : ''}`}
                onClick={() => onSelectDay(leftMs.raw.dayOfYear)}
              >
                <span className="solstice-ms-kicker">
                  <i className="dot dot-gold" aria-hidden="true" />
                  {leftTitle}
                </span>
                <strong className="mono-val">{formatDateLocalized(leftMs.raw.dayOfYear, lang)}</strong>
                <small className="mono-dim">
                  {formatHoursHHMM(win.isWinterForObserver ? leftMs.sunsetH : leftMs.sunriseH)}
                </small>
              </button>
            )}

            {centerMs && (
              <button
                type="button"
                className={`solstice-ms-btn ${activeRowIndex === solsticeRowIdx ? 'is-active' : ''}`}
                onClick={() => onSelectDay(centerMs.raw.dayOfYear)}
              >
                <span className="solstice-ms-kicker">
                  <i className="dot dot-white" aria-hidden="true" />
                  {centerTitle}
                </span>
                <strong className="mono-val">{formatDateLocalized(centerMs.raw.dayOfYear, lang)}</strong>
                <small className="mono-dim">{formatDurationLocalized(centerMs.raw.daylightHours, lang)}</small>
              </button>
            )}

            {rightMs && (
              <button
                type="button"
                className={`solstice-ms-btn ${activeRowIndex === rightMsIdx ? 'is-active' : ''}`}
                onClick={() => onSelectDay(rightMs.raw.dayOfYear)}
              >
                <span className="solstice-ms-kicker">
                  <i className="dot dot-dusk" aria-hidden="true" />
                  {rightTitle}
                </span>
                <strong className="mono-val">{formatDateLocalized(rightMs.raw.dayOfYear, lang)}</strong>
                <small className="mono-dim">
                  {formatHoursHHMM(win.isWinterForObserver ? rightMs.sunriseH : rightMs.sunsetH)}
                </small>
              </button>
            )}
          </div>

          {/* 3 Synchronized Zoomed Vertical Clock Columns — same exact minutes/pixel scale! */}
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            className="solstice-chart-svg is-vertical-scrub"
            role="img"
            aria-label="Interactive shearing hourglass diagram showing Sunrise, Solar Noon, and Sunset from top to bottom. Drag vertically to scrub dates, or drag the Clock Drift slider below to compare Ideal 24h vs Real Earth."
            onPointerDown={(e) => {
              draggingRef.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              scrubHourglass(e);
            }}
            onPointerMove={(e) => {
              if (draggingRef.current) scrubHourglass(e);
            }}
            onPointerUp={() => {
              draggingRef.current = false;
            }}
          >
            <defs>
              <linearGradient id="hgDayLeft" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#e8795e" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#f5a623" stopOpacity="0.22" />
              </linearGradient>
              <linearGradient id="hgDayRight" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#f5a623" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#f5a623" stopOpacity="0.48" />
              </linearGradient>
            </defs>

            {/* Column headers (left -> right = earlier -> later clock time) */}
            <text x={col1X + colW / 2} y={11} textAnchor="middle" fill="#e8795e" fontSize="8" fontWeight="600">
              {t.colSunrise}
            </text>
            <text x={col2X + colW / 2} y={11} textAnchor="middle" fill="#f5f5f7" fontSize="8" fontWeight="600">
              {t.colNoon}
            </text>
            <text x={col3X + colW / 2} y={11} textAnchor="middle" fill="#f5a623" fontSize="8" fontWeight="600">
              {t.colSunset}
            </text>

            {/* Dark night backdrop for all 3 columns */}
            <rect x={col1X} y={padT} width={colW} height={plotH} rx="4" fill="rgba(4,4,6,0.72)" />
            <rect x={col2X} y={padT} width={colW} height={plotH} rx="4" fill="rgba(245,166,35,0.17)" />
            <rect x={col3X} y={padT} width={colW} height={plotH} rx="4" fill="rgba(4,4,6,0.72)" />

            {/* Subtle horizontal daylight continuity connectors across the compressed daytime gaps */}
            <rect x={col1X + colW} y={padT} width={colGap} height={plotH} fill="rgba(245,166,35,0.10)" />
            <rect x={col2X + colW} y={padT} width={colGap} height={plotH} fill="rgba(245,166,35,0.10)" />

            {/* Golden Daylight Hourglass Shapes! */}
            <path d={hourglassPaths.col1DayFill} fill="url(#hgDayLeft)" />
            <path d={hourglassPaths.col3DayFill} fill="url(#hgDayRight)" />

            {/* Ghost vertical "No Drift (Ideal 24h)" Noon reference line */}
            <line
              x1={col2X + colW / 2}
              y1={padT}
              x2={col2X + colW / 2}
              y2={padT + plotH}
              stroke="rgba(255,255,255,0.22)"
              strokeDasharray="2.5 2.5"
              strokeWidth="1"
            />

            {/* Shortest / Longest Day horizontal reference line */}
            {solsticeRowIdx >= 0 && (
              <line
                x1={padL}
                y1={yOfRowIdx(solsticeRowIdx)}
                x2={W - padR}
                y2={yOfRowIdx(solsticeRowIdx)}
                stroke="rgba(255,255,255,0.24)"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
            )}

            {/* Active selected day horizontal highlight band */}
            {activeRowIndex >= 0 && (
              <line
                x1={padL}
                y1={yOfRowIdx(activeRowIndex)}
                x2={W - padR}
                y2={yOfRowIdx(activeRowIndex)}
                stroke="#f5f5f7"
                strokeWidth="1.4"
                opacity="0.85"
              />
            )}

            {/* Crisp Sunrise, Solar Noon, and Sunset boundaries */}
            <path d={hourglassPaths.riseLine} fill="none" stroke="#e8795e" strokeWidth="2.1" strokeLinejoin="round" />
            <path d={hourglassPaths.noonLine} fill="none" stroke="#f5f5f7" strokeWidth="2.0" strokeLinejoin="round" />
            <path d={hourglassPaths.setLine} fill="none" stroke="#f5a623" strokeWidth="2.1" strokeLinejoin="round" />

            {/* Live animated extreme dots on Sunrise & Sunset curves — watch them GLIDE off Dec 21! */}
            {leftMsIdx >= 0 && (
              <g>
                <line
                  x1={win.isWinterForObserver ? hourglassPaths.setPts[leftMsIdx].x : hourglassPaths.risePts[leftMsIdx].x}
                  y1={padT}
                  x2={win.isWinterForObserver ? hourglassPaths.setPts[leftMsIdx].x : hourglassPaths.risePts[leftMsIdx].x}
                  y2={padT + plotH}
                  stroke={win.isWinterForObserver ? 'rgba(245,166,35,0.45)' : 'rgba(232,121,94,0.45)'}
                  strokeDasharray="2 2"
                  strokeWidth="1"
                />
                <circle
                  cx={win.isWinterForObserver ? hourglassPaths.setPts[leftMsIdx].x : hourglassPaths.risePts[leftMsIdx].x}
                  cy={yOfRowIdx(leftMsIdx)}
                  r="4"
                  fill={win.isWinterForObserver ? '#f5a623' : '#e8795e'}
                  stroke="#09090b"
                  strokeWidth="1.4"
                />
              </g>
            )}

            {rightMsIdx >= 0 && (
              <g>
                <line
                  x1={win.isWinterForObserver ? hourglassPaths.risePts[rightMsIdx].x : hourglassPaths.setPts[rightMsIdx].x}
                  y1={padT}
                  x2={win.isWinterForObserver ? hourglassPaths.risePts[rightMsIdx].x : hourglassPaths.setPts[rightMsIdx].x}
                  y2={padT + plotH}
                  stroke={win.isWinterForObserver ? 'rgba(232,121,94,0.45)' : 'rgba(245,166,35,0.45)'}
                  strokeDasharray="2 2"
                  strokeWidth="1"
                />
                <circle
                  cx={win.isWinterForObserver ? hourglassPaths.risePts[rightMsIdx].x : hourglassPaths.setPts[rightMsIdx].x}
                  cy={yOfRowIdx(rightMsIdx)}
                  r="4"
                  fill={win.isWinterForObserver ? '#e8795e' : '#f5a623'}
                  stroke="#09090b"
                  strokeWidth="1.4"
                />
              </g>
            )}

            {/* Left Y-axis Calendar Dates (top -> bottom) */}
            {[0, leftMsIdx, solsticeRowIdx, rightMsIdx, shearedData.rows.length - 1]
              .filter((idx) => idx >= 0 && idx < shearedData.rows.length)
              .sort((a, b) => a - b)
              .filter((idx, i, arr) => i === 0 || Math.abs(yOfRowIdx(idx) - yOfRowIdx(arr[i - 1])) > 16)
              .map((idx) => {
                const row = shearedData.rows[idx];
                const isKey = idx === solsticeRowIdx || idx === leftMsIdx || idx === rightMsIdx;
                return (
                  <text
                    key={row.raw.offsetDays}
                    x={padL - 5}
                    y={yOfRowIdx(idx) + 3}
                    textAnchor="end"
                    fill={idx === solsticeRowIdx ? '#f5f5f7' : isKey ? '#d4d4d8' : '#71717a'}
                    fontSize="7.6"
                    fontWeight={isKey ? '600' : '400'}
                    fontFamily="SF Mono, JetBrains Mono, monospace"
                  >
                    {formatDateLocalized(row.raw.dayOfYear, lang)}
                  </text>
                );
              })}
          </svg>

          {/* THE INTERACTIVE "AHA!" CONTROL: Shear Slider from Ideal 24h Clock -> Real Earth! */}
          <div className="drift-shear-box">
            <div className="drift-shear-top">
              <button
                type="button"
                className={`drift-preset-pill ${driftAmount < 0.05 ? 'is-active' : ''}`}
                onClick={() => setDriftAmount(0)}
              >
                {t.ideal24h}
              </button>
              <span className="mono-dim">{Math.round(driftAmount * 100)}%</span>
              <button
                type="button"
                className={`drift-preset-pill ${driftAmount > 0.95 ? 'is-active' : ''}`}
                onClick={() => setDriftAmount(1)}
              >
                {t.realEarth} ({shearedData.totalNoonShiftMin >= 0 ? '+' : ''}
                {shearedData.totalNoonShiftMin}
                {t.minSuffix})
              </button>
            </div>

            <div className="slider-wrap">
              <input
                type="range"
                aria-label="Simulate Solar Noon clock drift from 0% ideal 24-hour sun to 100% real Earth"
                min={0}
                max={1}
                step={0.02}
                value={driftAmount}
                onChange={(e) => setDriftAmount(parseFloat(e.target.value))}
              />
            </div>

            <p className="hourglass-caption">
              {driftAmount < 0.12 ? (
                <>
                  <strong>{t.symCap1}</strong> {t.symCap2}{' '}
                  <strong>{centerMs ? formatDateLocalized(centerMs.raw.dayOfYear, lang) : ''}</strong> {t.symCap3}{' '}
                  {leftTitle}, {centerTitle}, {t.symCapAnd} {rightTitle}.
                </>
              ) : driftAmount > 0.88 ? (
                <>
                  <strong>{t.realCap1}</strong> {t.realCap2}{' '}
                  <strong>
                    {shearedData.totalNoonShiftMin >= 0 ? '+' : ''}
                    {shearedData.totalNoonShiftMin} {t.realCapLater}
                  </strong>
                  {t.realCap3} <strong>{leftTitle}</strong> {t.realCapUpTo}{' '}
                  <strong>{leftMs ? formatDateLocalized(leftMs.raw.dayOfYear, lang) : ''}</strong>{' '}
                  {lang === 'hu' ? 'és a(z)' : 'and'} <strong>{rightTitle}</strong> {t.realCapDownTo}{' '}
                  <strong>{rightMs ? formatDateLocalized(rightMs.raw.dayOfYear, lang) : ''}</strong>!
                </>
              ) : (
                <>
                  <strong>{t.midCap1}</strong> {t.midCap2}{' '}
                  <strong>{centerMs ? formatDateLocalized(centerMs.raw.dayOfYear, lang) : ''}</strong>.
                </>
              )}
            </p>
          </div>
        </>
      )}
    </div>
  );
}
