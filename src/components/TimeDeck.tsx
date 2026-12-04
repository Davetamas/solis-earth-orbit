import { Pause, Play, RotateCcw } from 'lucide-react';
import {
  DAYS_IN_YEAR,
  DECEMBER_SOLSTICE_DOY,
  JUNE_SOLSTICE_DOY,
  MARCH_EQUINOX_DOY,
  SEPTEMBER_EQUINOX_DOY,
  formatHoursHHMM,
  normalizeHours,
  type DaySummary,
  type LocalSolarState,
  type TimeZoneInfo,
  type TwilightPhase,
} from '../astronomy/engine';
import { formatDateLocalized, formatTwilightLocalized, useI18n } from '../i18n';

export type MotionMode = 'day' | 'year' | 'both';

interface Props {
  dayOfYear: number;
  utcHours: number;
  playing: boolean;
  motionMode: MotionMode;
  speedMultiplier: number;
  local: LocalSolarState;
  summary: DaySummary;
  tzInfo: TimeZoneInfo;
  clockSegments: DaySummary['twilightSegments'];
  onTogglePlay: () => void;
  onChangeMotionMode: (mode: MotionMode) => void;
  onChangeSpeed: (mult: number) => void;
  onChangeDay: (doy: number) => void;
  onChangeLocalClockHour: (localClockHour: number) => void;
  onJumpToday: () => void;
}

const PHASE_COLORS: Record<TwilightPhase, string> = {
  daylight: '#d9922b',
  'golden-hour': '#b5674c',
  'civil-twilight': '#524952',
  'nautical-twilight': '#2c2c33',
  'astronomical-twilight': '#1c1c21',
  night: '#121215',
};

export function TimeDeck({
  dayOfYear,
  utcHours,
  playing,
  motionMode,
  speedMultiplier,
  local,
  summary,
  tzInfo,
  clockSegments,
  onTogglePlay,
  onChangeMotionMode,
  onChangeSpeed,
  onChangeDay,
  onChangeLocalClockHour,
  onJumpToday,
}: Props) {
  const { lang, t } = useI18n();
  const dateLabel = formatDateLocalized(dayOfYear, lang);
  const phaseLabel = formatTwilightLocalized(local.phase, lang);

  // Build exact CSS linear-gradient representing the 24-hour local wall-clock daylight/twilight breakdown!
  const gradientStops = clockSegments
    .map((seg) => {
      const col = PHASE_COLORS[seg.phase];
      const p0 = ((seg.startHour / 24) * 100).toFixed(2);
      const p1 = ((seg.endHour / 24) * 100).toFixed(2);
      return `${col} ${p0}%, ${col} ${p1}%`;
    })
    .join(', ');

  const timeTrackBg = gradientStops ? `linear-gradient(to right, ${gradientStops})` : '#090f24';

  const quickDates = [
    { label: t.marEq, doy: MARCH_EQUINOX_DOY, title: t.marEqTitle },
    { label: t.junSol, doy: JUNE_SOLSTICE_DOY, title: t.junSolTitle },
    { label: t.sepEq, doy: SEPTEMBER_EQUINOX_DOY, title: t.sepEqTitle },
    { label: t.decSol, doy: DECEMBER_SOLSTICE_DOY, title: t.decSolTitle },
  ];

  const localClockHour = normalizeHours(utcHours + tzInfo.offsetHours);
  const sunriseClockPct =
    summary.sunriseUtcHours !== null ? (normalizeHours(summary.sunriseUtcHours + tzInfo.offsetHours) / 24) * 100 : null;
  const sunsetClockPct =
    summary.sunsetUtcHours !== null ? (normalizeHours(summary.sunsetUtcHours + tzInfo.offsetHours) / 24) * 100 : null;

  return (
    <footer className="time-deck" aria-label="Simulation Time & Season Controls">
      {/* Left: Playback & Motion Mode */}
      <div className="deck-playback">
        <button
          type="button"
          className={`play-btn ${playing ? 'is-playing' : ''}`}
          onClick={onTogglePlay}
          aria-label={playing ? t.pauseAria : t.playAria}
        >
          {playing ? <Pause size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}
        </button>

        <div className="motion-group" role="group" aria-label="Simulation motion mode">
          {(
            [
              { id: 'day', label: t.daySpin },
              { id: 'year', label: t.yearOrbit },
              { id: 'both', label: t.both },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              className={`seg-btn ${motionMode === m.id ? 'is-active' : ''}`}
              aria-pressed={motionMode === m.id}
              onClick={() => onChangeMotionMode(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="speed-group" role="group" aria-label="Playback speed">
          {[1, 2.5, 6].map((s) => (
            <button
              key={s}
              type="button"
              className={`speed-btn ${speedMultiplier === s ? 'is-active' : ''}`}
              aria-pressed={speedMultiplier === s}
              onClick={() => onChangeSpeed(s)}
            >
              {s === 2.5 ? '2.5×' : `${s}×`}
            </button>
          ))}
        </div>
      </div>

      {/* Center: Day of Year Scrubber + Solstice/Equinox Snap Buttons */}
      <div className="deck-slider-block">
        <div className="slider-header">
          <label htmlFor="day-slider">
            {t.dayPrefix} <strong className="mono-val">{dateLabel}</strong>
          </label>
          <div className="season-chips">
            {quickDates.map((q) => (
              <button
                key={q.doy}
                type="button"
                className={`season-chip ${Math.abs(dayOfYear - q.doy) < 3.5 ? 'is-active' : ''}`}
                title={q.title}
                onClick={() => onChangeDay(q.doy)}
              >
                {q.label}
              </button>
            ))}
            <button type="button" className="season-chip" title={t.jumpTodayTitle} onClick={onJumpToday}>
              <RotateCcw size={11} aria-hidden="true" />
              <span>{t.nowBtn}</span>
            </button>
          </div>
        </div>
        <div className="slider-wrap">
          <input
            id="day-slider"
            type="range"
            min={1}
            max={DAYS_IN_YEAR}
            step={0.25}
            value={dayOfYear}
            onChange={(e) => onChangeDay(parseFloat(e.target.value))}
            aria-valuetext={`${dateLabel}, ${Math.round(dayOfYear)} / 365`}
          />
        </div>
      </div>

      {/* Right: 24-Hour Real Local Clock Scrubber painted with live daylight & twilight bar + Sunrise/Sunset ticks */}
      <div className="deck-slider-block">
        <div className="slider-header">
          <label htmlFor="time-slider">
            {t.localTimePrefix} <strong className="mono-val">{formatHoursHHMM(localClockHour)}</strong>{' '}
            <span className="tz-tag">{tzInfo.label}</span>
          </label>
          <span className={`phase-pill phase-${local.phase}`}>{phaseLabel}</span>
        </div>
        <div className="daylight-scrubber-wrap">
          <div className="daylight-bar-bg" style={{ background: timeTrackBg }} aria-hidden="true">
            {sunriseClockPct !== null && (
              <span className="sun-event-tick tick-rise" style={{ left: `${sunriseClockPct}%` }} />
            )}
            {sunsetClockPct !== null && (
              <span className="sun-event-tick tick-set" style={{ left: `${sunsetClockPct}%` }} />
            )}
          </div>
          <input
            id="time-slider"
            type="range"
            className="daylight-range-input"
            min={0}
            max={23.98}
            step={0.04}
            value={localClockHour}
            onChange={(e) => onChangeLocalClockHour(parseFloat(e.target.value))}
            aria-valuetext={`${formatHoursHHMM(localClockHour)} ${tzInfo.label}, ${phaseLabel}`}
          />
        </div>
      </div>
    </footer>
  );
}
