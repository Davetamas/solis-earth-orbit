import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Compass,
  Globe2,
  MapPin,
  RotateCcw,
  SlidersHorizontal,
  SplitSquareHorizontal,
  Sun,
} from 'lucide-react';
import {
  DAYS_IN_YEAR,
  EARTH_DEFAULT_OBLIQUITY_DEG,
  JUNE_SOLSTICE_DOY,
  azimuthToCompass,
  computeDaySummary,
  computeLocalSolarState,
  computeOrbitalState,
  formatDayOfYear,
  formatDurationHM,
  formatHoursHHMM,
  formatLatLon,
  formatLightTime,
  normalizeHours,
} from './astronomy/engine';
import { PRESET_LOCATIONS, describeCoordinates } from './astronomy/locations';
import { AnnualDaylightChart } from './components/AnnualDaylightChart';
import { GUIDED_LESSONS, GuidedLessons } from './components/GuidedLessons';
import { InsolationBeamGauge } from './components/InsolationBeamGauge';
import { LocationPickerPopover } from './components/LocationPickerPopover';
import { SettingsPopover } from './components/SettingsPopover';
import { TimeDeck, type MotionMode } from './components/TimeDeck';
import { SkyDomeController, type SkyDomeOptions } from './three/SkyDomeController';
import {
  SpaceSceneController,
  type SpaceCameraMode,
  type SpaceScaleMode,
  type SpaceVisualOptions,
} from './three/SpaceSceneController';

type ViewMode = 'split' | 'space' | 'sky';

function getTodayDoyAndUtc(): { doy: number; utc: number } {
  const now = new Date();
  const startOfYear = Date.UTC(now.getUTCFullYear(), 0, 1);
  const diffDays = (now.getTime() - startOfYear) / 86_400_000;
  const doy = Math.max(1, Math.min(DAYS_IN_YEAR, Math.floor(diffDays) + 1));
  const utc = now.getUTCHours() + now.getUTCMinutes() / 60;
  return { doy, utc };
}

export function App() {
  const prefersReducedMotion =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Core simulation state — start on June Solstice around solar noon in Budapest for an iconic first impression
  const defaultLoc = PRESET_LOCATIONS[0]; // Budapest
  const [dayOfYear, setDayOfYear] = useState<number>(JUNE_SOLSTICE_DOY);
  const [utcHours, setUtcHours] = useState<number>(9.5); // Late morning -> sweeps past noon when playing
  const [obliquityDeg, setObliquityDeg] = useState<number>(EARTH_DEFAULT_OBLIQUITY_DEG);

  const [latitude, setLatitude] = useState<number>(defaultLoc.latitude);
  const [longitude, setLongitude] = useState<number>(defaultLoc.longitude);
  const [locationName, setLocationName] = useState<string>(defaultLoc.name);
  const [locationRegion, setLocationRegion] = useState<string>(defaultLoc.region);

  // Playback state
  const [playing, setPlaying] = useState<boolean>(!prefersReducedMotion);
  const [motionMode, setMotionMode] = useState<MotionMode>('day');
  const [speedMultiplier, setSpeedMultiplier] = useState<number>(1);

  // View & UI panel state
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [cameraMode, setCameraMode] = useState<SpaceCameraMode>('earth');
  const [scaleMode, setScaleMode] = useState<SpaceScaleMode>('true');
  const [locationOpen, setLocationOpen] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [lessonIndex, setLessonIndex] = useState<number | null>(null);
  const [hoverCoords, setHoverCoords] = useState<{
    lat: number;
    lon: number;
    clientX: number;
    clientY: number;
  } | null>(null);

  // Visual layers
  const [spaceOptions, setSpaceOptions] = useState<SpaceVisualOptions>({
    showClouds: true,
    showAxis: true,
    showLatCircles: true,
    showSunRays: true,
    showOrbitLabels: true,
    showNightLights: true,
    exaggerateEccentricity: false,
  });

  const [skyOptions, setSkyOptions] = useState<SkyDomeOptions>({
    showSeasonalArcs: true,
    showAnalemma: false,
    showBelowHorizon: true,
  });

  // 3D WebGL Controller Refs
  const spaceContainerRef = useRef<HTMLDivElement>(null);
  const skyContainerRef = useRef<HTMLDivElement>(null);
  const spaceCtrlRef = useRef<SpaceSceneController | null>(null);
  const skyCtrlRef = useRef<SkyDomeController | null>(null);

  // Derived astronomical state (exact physics)
  const orbital = useMemo(
    () => computeOrbitalState(dayOfYear, utcHours, obliquityDeg),
    [dayOfYear, utcHours, obliquityDeg],
  );

  const localSolar = useMemo(
    () => computeLocalSolarState(orbital, latitude, longitude),
    [orbital, latitude, longitude],
  );

  const daySummary = useMemo(
    () => computeDaySummary(dayOfYear, latitude, longitude, obliquityDeg),
    [dayOfYear, latitude, longitude, obliquityDeg],
  );

  const handlePickLocation = useCallback(
    (lat: number, lon: number, customName?: string, customRegion?: string) => {
      const clampedLat = Math.max(-89.8, Math.min(89.8, lat));
      const wrappedLon = ((((lon + 180) % 360) + 360) % 360) - 180;
      setLatitude(clampedLat);
      setLongitude(wrappedLon);
      if (customName) {
        setLocationName(customName);
        setLocationRegion(customRegion ?? '');
      } else {
        const desc = describeCoordinates(clampedLat, wrappedLon);
        setLocationName(desc.name);
        setLocationRegion(desc.region);
      }
    },
    [],
  );

  // Mount 3D Space Scene Controller once
  useEffect(() => {
    const el = spaceContainerRef.current;
    if (!el) return;
    const initialOrb = computeOrbitalState(JUNE_SOLSTICE_DOY, 9.5, EARTH_DEFAULT_OBLIQUITY_DEG);
    const ctrl = new SpaceSceneController(el, initialOrb, 'true', {
      onPickLocation: (lat, lon) => handlePickLocation(lat, lon),
      onHoverCoords: (coords) => setHoverCoords(coords),
    });
    ctrl.setCameraMode('earth');
    spaceCtrlRef.current = ctrl;
    return () => {
      ctrl.dispose();
      spaceCtrlRef.current = null;
    };
  }, [handlePickLocation]);

  // Mount 3D Local Sky Dome Controller once
  useEffect(() => {
    const el = skyContainerRef.current;
    if (!el) return;
    const ctrl = new SkyDomeController(el);
    skyCtrlRef.current = ctrl;
    return () => {
      ctrl.dispose();
      skyCtrlRef.current = null;
    };
  }, []);

  // Push astronomical state updates straight to both WebGL scenes
  useEffect(() => {
    spaceCtrlRef.current?.updateState(orbital, latitude, longitude);
    skyCtrlRef.current?.updateState(orbital, localSolar);
  }, [orbital, localSolar, latitude, longitude]);

  // Sync layer options to controllers
  useEffect(() => {
    spaceCtrlRef.current?.setOptions(spaceOptions);
  }, [spaceOptions]);

  useEffect(() => {
    skyCtrlRef.current?.setOptions(skyOptions);
  }, [skyOptions]);

  // Trigger smooth resize when switching Split / Space / Sky view modes
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      spaceCtrlRef.current?.handleResize();
      skyCtrlRef.current?.handleResize();
    });
    return () => cancelAnimationFrame(id);
  }, [viewMode]);

  // Animation loop when simulation is playing
  const simParamsRef = useRef({ playing, motionMode, speedMultiplier, dayOfYear, utcHours });
  simParamsRef.current = { playing, motionMode, speedMultiplier, dayOfYear, utcHours };

  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.08);
      lastTime = now;
      const { motionMode: mode, speedMultiplier: speed } = simParamsRef.current;

      if (mode === 'day') {
        // 1.6 simulated hours/sec at 1×
        setUtcHours((prev) => {
          const next = prev + dt * 1.6 * speed;
          if (next >= 24) {
            setDayOfYear((d) => {
              const nd = d + Math.floor(next / 24);
              return nd > DAYS_IN_YEAR ? nd - DAYS_IN_YEAR : nd;
            });
            return next % 24;
          }
          return next;
        });
      } else if (mode === 'year') {
        // 22 simulated days/sec at 1× while holding steady time of day (traces Solar Analemma!)
        setDayOfYear((prev) => {
          const next = prev + dt * 22 * speed;
          return next > DAYS_IN_YEAR ? ((next - 1) % DAYS_IN_YEAR) + 1 : next;
        });
      } else {
        // 'both': watch Earth spin AND orbit simultaneously
        setUtcHours((prev) => (prev + dt * 8.0 * speed) % 24);
        setDayOfYear((prev) => {
          const next = prev + dt * 12 * speed;
          return next > DAYS_IN_YEAR ? ((next - 1) % DAYS_IN_YEAR) + 1 : next;
        });
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing]);

  // Apply Guided Lesson presets cleanly
  const applyLessonStep = useCallback(
    (idx: number) => {
      const step = GUIDED_LESSONS[idx];
      if (!step) return;
      setLessonIndex(idx);
      setLocationOpen(false);
      setSettingsOpen(false);

      const s = step.setup;
      setDayOfYear(s.dayOfYear);
      setUtcHours(s.utcHours);
      if (s.latitude !== undefined && s.longitude !== undefined) {
        handlePickLocation(s.latitude, s.longitude, s.locationName, s.locationRegion);
      }
      if (s.obliquityDeg !== undefined) {
        setObliquityDeg(s.obliquityDeg);
      }
      setViewMode(s.viewMode);
      if (s.scaleMode) {
        setScaleMode(s.scaleMode);
        spaceCtrlRef.current?.setScaleMode(s.scaleMode);
      }
      setCameraMode(s.cameraMode);
      spaceCtrlRef.current?.setCameraMode(s.cameraMode);

      if (s.playing !== undefined) setPlaying(s.playing);
      if (s.motionMode !== undefined) setMotionMode(s.motionMode);
      setSpaceOptions((prev) => ({
        ...prev,
        showAxis: s.showAxis ?? prev.showAxis,
        showLatCircles: s.showLatCircles ?? prev.showLatCircles,
        showSunRays: s.showSunRays ?? prev.showSunRays,
        exaggerateEccentricity: s.exaggerateEccentricity ?? prev.exaggerateEccentricity,
      }));
    },
    [handlePickLocation],
  );

  // Convert desired Local Solar Time back to exact UTC hours for smooth scrubbing
  const handleChangeLocalSolarHour = useCallback(
    (localSolarHour: number) => {
      const targetUtc = normalizeHours(localSolarHour - longitude / 15 - orbital.equationOfTimeMin / 60);
      setUtcHours(targetUtc);
    },
    [longitude, orbital.equationOfTimeMin],
  );

  const handleCameraModeChange = useCallback((mode: SpaceCameraMode) => {
    setCameraMode(mode);
    spaceCtrlRef.current?.setCameraMode(mode);
  }, []);

  const handleScaleModeChange = useCallback((mode: SpaceScaleMode) => {
    setScaleMode(mode);
    spaceCtrlRef.current?.setScaleMode(mode);
  }, []);

  const handleJumpToday = useCallback(() => {
    const { doy, utc } = getTodayDoyAndUtc();
    setDayOfYear(doy);
    setUtcHours(utc);
  }, []);

  // Global keyboard shortcuts (ignoring inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === ' ') {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        const delta = e.shiftKey ? 15 : 1;
        setDayOfYear((d) => ((d - 1 + delta) % DAYS_IN_YEAR) + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const delta = e.shiftKey ? 15 : 1;
        setDayOfYear((d) => ((((d - 1 - delta) % DAYS_IN_YEAR) + DAYS_IN_YEAR) % DAYS_IN_YEAR) + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setUtcHours((h) => normalizeHours(h + 0.5));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setUtcHours((h) => normalizeHours(h - 0.5));
      } else if (e.key === '1') {
        setViewMode('split');
      } else if (e.key === '2') {
        setViewMode('space');
      } else if (e.key === '3') {
        setViewMode('sky');
      } else if (e.key === 'Escape') {
        setLocationOpen(false);
        setSettingsOpen(false);
        setLessonIndex(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const hemisphereSeason = latitude >= 0 ? orbital.northSeasonLabel : orbital.southSeasonLabel;
  const dateInfo = formatDayOfYear(dayOfYear);

  return (
    <div className="app-shell">
      {/* Compact Top Observatory Header */}
      <header className="top-bar">
        <div className="brand-block">
          <div className="brand-emblem" aria-hidden="true">
            <Sun size={18} />
          </div>
          <div>
            <h1 className="brand-title">Solis</h1>
            <span className="brand-sub">Earth Orbit · Axial Tilt · Local Sky</span>
          </div>
        </div>

        {/* View Mode Switcher */}
        <nav className="view-switcher" aria-label="Viewport Layout">
          {(
            [
              { id: 'split', label: 'Split View', icon: SplitSquareHorizontal },
              { id: 'space', label: 'Space Orbit', icon: Globe2 },
              { id: 'sky', label: 'Local Sky', icon: Compass },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={`seg-btn ${viewMode === id ? 'is-active' : ''}`}
              aria-pressed={viewMode === id}
              onClick={() => setViewMode(id)}
            >
              <Icon size={14} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        {/* Right Quick Action Triggers */}
        <div className="top-actions">
          <button
            type="button"
            className={`action-pill location-trigger ${locationOpen ? 'is-active' : ''}`}
            aria-expanded={locationOpen}
            onClick={() => {
              setLocationOpen((o) => !o);
              setSettingsOpen(false);
            }}
          >
            <MapPin size={14} aria-hidden="true" className="icon-emerald" />
            <span className="location-trigger-name">{locationName}</span>
            <span className="location-trigger-coords">{formatLatLon(latitude, longitude)}</span>
          </button>

          <button
            type="button"
            className={`action-pill ${lessonIndex !== null ? 'is-active' : ''}`}
            aria-expanded={lessonIndex !== null}
            onClick={() => {
              if (lessonIndex !== null) {
                setLessonIndex(null);
              } else {
                applyLessonStep(0);
              }
            }}
          >
            <BookOpen size={14} aria-hidden="true" />
            <span>Learn</span>
          </button>

          <button
            type="button"
            className={`action-pill ${settingsOpen ? 'is-active' : ''}`}
            aria-expanded={settingsOpen}
            onClick={() => {
              setSettingsOpen((o) => !o);
              setLocationOpen(false);
            }}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span>Lab &amp; Layers</span>
          </button>
        </div>
      </header>

      {/* Main Synchronized 3D Viewport Area */}
      <main className={`workspace mode-${viewMode}`}>
        {/* SPACE & EARTH ORBIT PANE */}
        <section
          className={`viewport-pane space-pane ${viewMode === 'sky' ? 'is-hidden-pane' : ''}`}
          aria-label="3D Heliocentric Space and Earth Orbit Simulation"
        >
          <div ref={spaceContainerRef} className="webgl-mount" />

          {/* Space Camera Preset Pills + Scale Mode Toggle */}
          <div className="pane-top-overlay">
            <div className="camera-pills" role="group" aria-label="Space camera viewpoints">
              {(
                [
                  { id: 'orbit', label: 'Full Orbit' },
                  { id: 'earth-moon', label: 'Earth + Moon' },
                  { id: 'sun-view', label: 'Earth → Sun' },
                  { id: 'earth', label: 'Earth Focus' },
                  { id: 'tilt', label: 'Side Tilt' },
                  { id: 'north-pole', label: 'North Pole' },
                ] as const
              ).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`cam-pill ${cameraMode === c.id ? 'is-active' : ''}`}
                  aria-pressed={cameraMode === c.id}
                  onClick={() => handleCameraModeChange(c.id)}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <div className="scale-toggle" role="group" aria-label="3D Space Scale Mode">
              <button
                type="button"
                className={`scale-btn ${scaleMode === 'true' ? 'is-active' : ''}`}
                aria-pressed={scaleMode === 'true'}
                title="Exact 1:1 ratios: Sun is 109× wider than Earth and 23,481 Earth radii away"
                onClick={() => handleScaleModeChange('true')}
              >
                True 1:1
              </button>
              <button
                type="button"
                className={`scale-btn ${scaleMode === 'diagram' ? 'is-active' : ''}`}
                aria-pressed={scaleMode === 'diagram'}
                title="Enlarged textbook diagram proportions so Earth and Sun are both large together"
                onClick={() => handleScaleModeChange('diagram')}
              >
                Diagram
              </button>
            </div>
          </div>

          {/* Live Orbital Telemetry Pill (Bottom-Left of Space View) */}
          <div className="orbital-hud">
            <div className="hud-stat">
              <span className="hud-label">Date · UTC</span>
              <span className="hud-value mono-val">
                {dateInfo.label} · {formatHoursHHMM(utcHours)}
              </span>
            </div>
            <div className="hud-stat">
              <span className="hud-label">Tilt · Declination</span>
              <span className="hud-value mono-val">
                {obliquityDeg.toFixed(1)}° · {orbital.solarDeclinationDeg >= 0 ? '+' : ''}
                {orbital.solarDeclinationDeg.toFixed(1)}°
              </span>
            </div>
            <div className="hud-stat">
              <span className="hud-label">Sun Distance · Speed</span>
              <span className="hud-value mono-val">
                {orbital.distanceMillionKm.toFixed(1)}M km ({orbital.distanceAU.toFixed(3)} AU) ·{' '}
                {orbital.orbitalSpeedKmS.toFixed(2)} km/s
              </span>
            </div>
            <div className="hud-stat">
              <span className="hud-label">Light Time · Apparent Sun</span>
              <span className="hud-value mono-val">
                {formatLightTime(orbital.lightTravelSeconds)} · {orbital.solarAngularDiameterDeg.toFixed(2)}° wide
              </span>
            </div>
            <div className="hud-scale-note">
              {scaleMode === 'true' ? (
                <>
                  <strong>True 1:1 Scale</strong> · {Math.round(orbital.distanceInSunDiameters)} Sun widths (
                  {Math.round(orbital.distanceInEarthDiameters).toLocaleString()} Earth widths) · Click Earth to move spot
                </>
              ) : (
                <>
                  <strong>Diagram Scale</strong> (bodies enlarged for visibility · real gap is{' '}
                  {Math.round(orbital.distanceInSunDiameters)} Sun widths · angles 100% true)
                </>
              )}
            </div>
          </div>

          {/* 3D Globe Hover Coordinates Tooltip */}
          {hoverCoords && (
            <div
              className="globe-hover-tip"
              style={{
                left: `${hoverCoords.clientX + 14}px`,
                top: `${hoverCoords.clientY - 12}px`,
              }}
              aria-hidden="true"
            >
              <span>{formatLatLon(hoverCoords.lat, hoverCoords.lon)}</span>
              <small>Click to observe</small>
            </div>
          )}

          {/* Optional Guided Learning Card (Non-blocking) */}
          {lessonIndex !== null && (
            <GuidedLessons
              activeIndex={lessonIndex}
              onSelectStep={applyLessonStep}
              onClose={() => setLessonIndex(null)}
            />
          )}
        </section>

        {/* LOCAL SKY DOME & DAY SIMULATOR PANE */}
        <section
          className={`viewport-pane sky-pane ${viewMode === 'space' ? 'is-hidden-pane' : ''}`}
          aria-label="3D Local Sky Dome and Daily Daylight Simulation"
        >
          <div className="sky-canvas-section">
            <div ref={skyContainerRef} className="webgl-mount" />

            {/* Sky Pane Top Overlay */}
            <div className="sky-top-overlay">
              <div className="sky-location-badge">
                <span className="dot dot-emerald" aria-hidden="true" />
                <div>
                  <strong>{locationName}</strong>
                  <span className="sky-season-meta">
                    {locationRegion ? `${locationRegion} · ` : ''}
                    {hemisphereSeason}
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="cam-pill"
                title="Reset sky dome camera angle"
                onClick={() => skyCtrlRef.current?.resetCameraForHemisphere(latitude)}
              >
                <RotateCcw size={12} aria-hidden="true" />
                <span>Reset View</span>
              </button>
            </div>

            {/* Sky Path Color Legend */}
            <div className="sky-legend" aria-hidden="true">
              <span>
                <i className="swatch swatch-today" /> Today
              </span>
              {skyOptions.showSeasonalArcs && (
                <>
                  <span>
                    <i className="swatch swatch-jun" /> Jun Sol
                  </span>
                  <span>
                    <i className="swatch swatch-eq" /> Equinox
                  </span>
                  <span>
                    <i className="swatch swatch-dec" /> Dec Sol
                  </span>
                </>
              )}
              {skyOptions.showAnalemma && (
                <span>
                  <i className="swatch swatch-analemma" /> Analemma
                </span>
              )}
            </div>
          </div>

          {/* Local Day Breakdown Metrics & Pedagogical Gauges */}
          <div className="sky-telemetry-panel">
            <div className="metrics-grid">
              <div className="metric-box">
                <span className="micro-label">Daylight Length</span>
                <strong className="metric-big mono-val">
                  {daySummary.regime === 'polar-day'
                    ? '24h · Midnight Sun'
                    : daySummary.regime === 'polar-night'
                      ? '0h · Polar Night'
                      : formatDurationHM(daySummary.daylightHours)}
                </strong>
                <span className="metric-sub">
                  {daySummary.regime === 'normal'
                    ? `Rise ${formatHoursHHMM(daySummary.sunriseLocalSolarHours)} · Set ${formatHoursHHMM(daySummary.sunsetLocalSolarHours)}`
                    : daySummary.regime === 'polar-day'
                      ? `Min alt +${daySummary.solarMidnightAltitudeDeg.toFixed(1)}° at midnight`
                      : `Max alt ${daySummary.solarNoonAltitudeDeg.toFixed(1)}° at noon`}
                </span>
              </div>

              <div className="metric-box">
                <span className="micro-label">Sun Position Now</span>
                <strong className="metric-big mono-val">
                  {localSolar.altitudeDeg >= 0 ? '+' : ''}
                  {localSolar.altitudeDeg.toFixed(1)}° Alt
                </strong>
                <span className="metric-sub">
                  Az {Math.round(localSolar.azimuthDeg)}° {azimuthToCompass(localSolar.azimuthDeg)} · Peak{' '}
                  {daySummary.solarNoonAltitudeDeg.toFixed(1)}°
                </span>
              </div>

              <div className="metric-box">
                <span className="micro-label">Sundial Shadow</span>
                <strong className="metric-big mono-val">
                  {localSolar.shadowLengthRatio !== null
                    ? `${localSolar.shadowLengthRatio.toFixed(2)}× height`
                    : 'No shadow'}
                </strong>
                <span className="metric-sub">
                  {localSolar.shadowLengthRatio !== null
                    ? `Points ${azimuthToCompass(localSolar.shadowAzimuthDeg)} (${Math.round(localSolar.shadowAzimuthDeg)}°)`
                    : localSolar.phaseLabel}
                </span>
              </div>
            </div>

            <div className="gauges-row">
              <InsolationBeamGauge local={localSolar} />
              <AnnualDaylightChart
                latitude={latitude}
                longitude={longitude}
                obliquityDeg={obliquityDeg}
                dayOfYear={dayOfYear}
                onSelectDay={(d) => setDayOfYear(d)}
              />
            </div>
          </div>
        </section>

        {/* Non-blocking Floating Panels (Location Picker / Settings Lab) */}
        <LocationPickerPopover
          open={locationOpen}
          onClose={() => setLocationOpen(false)}
          orbital={orbital}
          latitude={latitude}
          longitude={longitude}
          locationName={locationName}
          onPickLocation={handlePickLocation}
          onFocusOnEarth={() => {
            setViewMode((m) => (m === 'sky' ? 'split' : m));
            setCameraMode('earth');
            spaceCtrlRef.current?.focusOnObserver();
          }}
        />

        <SettingsPopover
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          obliquityDeg={obliquityDeg}
          onChangeObliquity={setObliquityDeg}
          spaceOptions={spaceOptions}
          onChangeSpaceOptions={(opts) => setSpaceOptions((p) => ({ ...p, ...opts }))}
          skyOptions={skyOptions}
          onChangeSkyOptions={(opts) => setSkyOptions((p) => ({ ...p, ...opts }))}
        />
      </main>

      {/* Bottom Precision Time & Season Deck */}
      <TimeDeck
        dayOfYear={dayOfYear}
        utcHours={utcHours}
        playing={playing}
        motionMode={motionMode}
        speedMultiplier={speedMultiplier}
        local={localSolar}
        summary={daySummary}
        onTogglePlay={() => setPlaying((p) => !p)}
        onChangeMotionMode={setMotionMode}
        onChangeSpeed={setSpeedMultiplier}
        onChangeDay={setDayOfYear}
        onChangeLocalSolarHour={handleChangeLocalSolarHour}
        onJumpToday={handleJumpToday}
      />
    </div>
  );
}
export default App;
