import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Compass,
  Glasses,
  Globe2,
  Lock,
  MapPin,
  Moon,
  RotateCcw,
  SlidersHorizontal,
  SplitSquareHorizontal,
  Sun,
  Sunrise,
  Sunset,
  Unlock,
  X,
} from 'lucide-react';
import {
  DAYS_IN_YEAR,
  EARTH_DEFAULT_OBLIQUITY_DEG,
  JUNE_SOLSTICE_DOY,
  computeClockTwilightSegments,
  computeDaySummary,
  computeLocalSolarState,
  computeOrbitalState,
  formatHoursHHMM,
  normalizeHours,
  resolveTimeZoneInfo,
} from './astronomy/engine';
import { PRESET_LOCATIONS, describeCoordinates } from './astronomy/locations';
import {
  LanguageToggle,
  formatCompassLocalized,
  formatDateLocalized,
  formatDurationLocalized,
  formatLatLonLocalized,
  formatLightTimeLocalized,
  formatSeasonLocalized,
  formatTwilightLocalized,
  translateLocationName,
  translateLocationRegion,
  useI18n,
} from './i18n';
import { AnnualDaylightChart } from './components/AnnualDaylightChart';
import { GUIDED_LESSONS, GuidedLessons } from './components/GuidedLessons';
import { InsolationBeamGauge } from './components/InsolationBeamGauge';
import { LocationPickerPopover } from './components/LocationPickerPopover';
import { SettingsPopover } from './components/SettingsPopover';
import { TimeDeck, type MotionMode } from './components/TimeDeck';
import { VRLaunchPopover } from './components/VRLaunchPopover';
import { SkyDomeController, type SkyCameraPreset, type SkyDomeOptions } from './three/SkyDomeController';
import {
  SpaceSceneController,
  type SpaceCameraMode,
  type SpaceVisualOptions,
} from './three/SpaceSceneController';
import { VRObservatoryController, type VRSimState } from './three/VRObservatoryController';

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
  const { lang, t } = useI18n();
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
  const [timeZone, setTimeZone] = useState<string | undefined>(defaultLoc.timeZone);

  // Playback state
  const [playing, setPlaying] = useState<boolean>(!prefersReducedMotion);
  const [motionMode, setMotionMode] = useState<MotionMode>('day');
  const [speedMultiplier, setSpeedMultiplier] = useState<number>(1);

  // View & UI panel state — start in Full Orbit with static camera so scrubbing the year clearly reveals axial tilt
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [cameraMode, setCameraMode] = useState<SpaceCameraMode>('orbit');
  const [skyCameraPreset, setSkyCameraPreset] = useState<SkyCameraPreset>('dome');
  const [followEarth, setFollowEarth] = useState<boolean>(false);
  const [locationOpen, setLocationOpen] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [vrMenuOpen, setVrMenuOpen] = useState<boolean>(false);
  const [xrSupported, setXrSupported] = useState<boolean>(false);
  const [vrActiveMode, setVrActiveMode] = useState<'none' | 'headset' | 'preview'>('none');
  const [vrError, setVrError] = useState<string | null>(null);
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
  const vrMountRef = useRef<HTMLDivElement>(null);
  const spaceCtrlRef = useRef<SpaceSceneController | null>(null);
  const skyCtrlRef = useRef<SkyDomeController | null>(null);
  const vrCtrlRef = useRef<VRObservatoryController | null>(null);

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

  const tzInfo = useMemo(
    () => resolveTimeZoneInfo(dayOfYear, longitude, timeZone),
    [dayOfYear, longitude, timeZone],
  );

  const clockSegments = useMemo(
    () => computeClockTwilightSegments(dayOfYear, latitude, longitude, tzInfo.offsetHours, obliquityDeg),
    [dayOfYear, latitude, longitude, tzInfo.offsetHours, obliquityDeg],
  );

  const handlePickLocation = useCallback(
    (lat: number, lon: number, customName?: string, customRegion?: string, customTimeZone?: string) => {
      const clampedLat = Math.max(-89.8, Math.min(89.8, lat));
      const wrappedLon = ((((lon + 180) % 360) + 360) % 360) - 180;
      setLatitude(clampedLat);
      setLongitude(wrappedLon);
      if (customName) {
        setLocationName(customName);
        setLocationRegion(customRegion ?? '');
        setTimeZone(customTimeZone);
      } else {
        const desc = describeCoordinates(clampedLat, wrappedLon);
        setLocationName(desc.name);
        setLocationRegion(desc.region);
        setTimeZone(desc.timeZone);
      }
    },
    [],
  );

  // Mount 3D Space Scene Controller once
  useEffect(() => {
    const el = spaceContainerRef.current;
    if (!el) return;
    const initialOrb = computeOrbitalState(JUNE_SOLSTICE_DOY, 9.5, EARTH_DEFAULT_OBLIQUITY_DEG);
    const ctrl = new SpaceSceneController(el, initialOrb, {
      onPickLocation: (lat, lon) => handlePickLocation(lat, lon),
      onHoverCoords: (coords) => setHoverCoords(coords),
    });
    ctrl.setCameraMode('orbit');
    ctrl.setFollowEarth(false);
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

  useEffect(() => {
    spaceCtrlRef.current?.setFollowEarth(followEarth);
  }, [followEarth]);

  // Sync UI language (Eng / Hun) live to all 3D WebGL scenes & VR spatial console
  useEffect(() => {
    spaceCtrlRef.current?.setLanguage(lang);
    skyCtrlRef.current?.setLanguage(lang);
    vrCtrlRef.current?.setLanguage(lang);
  }, [lang]);

  // Trigger smooth resize when switching Split / Space / Sky view modes
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      spaceCtrlRef.current?.handleResize();
      skyCtrlRef.current?.handleResize();
    });
    return () => cancelAnimationFrame(id);
  }, [viewMode]);

  // Detect WebXR immersive-vr headset capability
  useEffect(() => {
    let mounted = true;
    if (typeof navigator !== 'undefined' && navigator.xr) {
      navigator.xr
        .isSessionSupported('immersive-vr')
        .then((supported) => {
          if (mounted) setXrSupported(supported);
        })
        .catch(() => {
          if (mounted) setXrSupported(false);
        });
    }
    return () => {
      mounted = false;
    };
  }, []);

  const getCurrentVRState = useCallback(
    (): VRSimState => ({
      dayOfYear,
      utcHours,
      obliquityDeg,
      latitude,
      longitude,
      locationName,
      locationRegion,
      timeZone,
      playing,
      motionMode,
      language: lang,
    }),
    [dayOfYear, utcHours, obliquityDeg, latitude, longitude, locationName, locationRegion, timeZone, playing, motionMode, lang],
  );

  const syncFromVR = useCallback((st: VRSimState) => {
    setDayOfYear(st.dayOfYear);
    setUtcHours(st.utcHours);
    setObliquityDeg(st.obliquityDeg);
    setLatitude(st.latitude);
    setLongitude(st.longitude);
    setLocationName(st.locationName);
    setLocationRegion(st.locationRegion);
    setTimeZone(st.timeZone);
    setPlaying(st.playing);
    setMotionMode(st.motionMode);
  }, []);

  const closeVR = useCallback(() => {
    vrCtrlRef.current?.dispose();
    vrCtrlRef.current = null;
    setVrActiveMode('none');
  }, []);

  const handleEnterHeadsetVR = useCallback(() => {
    const mount = vrMountRef.current;
    if (!mount) return;
    setVrError(null);
    setVrMenuOpen(false);
    setLocationOpen(false);
    setSettingsOpen(false);
    vrCtrlRef.current?.dispose();

    const ctrl = new VRObservatoryController(mount, getCurrentVRState(), {
      onStateChange: syncFromVR,
      onExit: closeVR,
    });
    vrCtrlRef.current = ctrl;
    setVrActiveMode('headset');

    ctrl.startXRSession().catch((err) => {
      ctrl.dispose();
      vrCtrlRef.current = null;
      setVrActiveMode('none');
      setVrError(err instanceof Error ? err.message : 'Unable to start WebXR session.');
      setVrMenuOpen(true);
    });
  }, [getCurrentVRState, syncFromVR, closeVR]);

  const handleEnterDesktopVRPreview = useCallback(() => {
    const mount = vrMountRef.current;
    if (!mount) return;
    setVrError(null);
    setVrMenuOpen(false);
    setLocationOpen(false);
    setSettingsOpen(false);
    vrCtrlRef.current?.dispose();

    const ctrl = new VRObservatoryController(mount, getCurrentVRState(), {
      onStateChange: syncFromVR,
      onExit: closeVR,
    });
    vrCtrlRef.current = ctrl;
    setVrActiveMode('preview');
    requestAnimationFrame(() => {
      ctrl.handleResize();
      ctrl.startDesktopPreview();
    });
  }, [getCurrentVRState, syncFromVR, closeVR]);

  // Dispose VR controller if component unmounts
  useEffect(() => {
    return () => {
      vrCtrlRef.current?.dispose();
      vrCtrlRef.current = null;
    };
  }, []);

  // Animation loop when desktop simulation is playing (paused while VR drives its own loop)
  const simParamsRef = useRef({ playing, motionMode, speedMultiplier, dayOfYear, utcHours });
  simParamsRef.current = { playing, motionMode, speedMultiplier, dayOfYear, utcHours };

  useEffect(() => {
    if (!playing || vrActiveMode !== 'none') return;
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
      let targetLat = latitude;
      let targetLon = longitude;
      if (s.latitude !== undefined && s.longitude !== undefined) {
        targetLat = s.latitude;
        targetLon = s.longitude;
        const presetMatch = PRESET_LOCATIONS.find(
          (p) => Math.abs(p.latitude - s.latitude!) < 0.2 && Math.abs(p.longitude - s.longitude!) < 0.2,
        );
        handlePickLocation(s.latitude, s.longitude, s.locationName, s.locationRegion, presetMatch?.timeZone);
      } else if (step.interactiveWidget === 'solstice-shift' && Math.abs(latitude) >= 65) {
        // Switch polar spots gently to Budapest so the user immediately sees real sunrise/sunset curves
        const bp = PRESET_LOCATIONS[0];
        targetLat = bp.latitude;
        targetLon = bp.longitude;
        handlePickLocation(bp.latitude, bp.longitude, bp.name, bp.region, bp.timeZone);
      }

      if (step.interactiveWidget === 'solstice-shift') {
        // Snap UTC directly to exact Solar Noon for the active city so Sun sits on the Analemma figure-8!
        const sum = computeDaySummary(s.dayOfYear, targetLat, targetLon, s.obliquityDeg ?? obliquityDeg);
        setUtcHours(sum.solarNoonUtcHours);
      } else {
        setUtcHours(s.utcHours);
      }

      if (s.obliquityDeg !== undefined) {
        setObliquityDeg(s.obliquityDeg);
      }
      setViewMode(s.viewMode);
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
      if (s.showAnalemma !== undefined) {
        setSkyOptions((prev) => ({ ...prev, showAnalemma: s.showAnalemma! }));
      }
    },
    [handlePickLocation, latitude, longitude, obliquityDeg],
  );

  // Convert desired Local Wall-Clock Time back to exact UTC hours for smooth scrubbing
  const handleChangeLocalClockHour = useCallback(
    (localClockHour: number) => {
      setUtcHours(normalizeHours(localClockHour - tzInfo.offsetHours));
    },
    [tzInfo.offsetHours],
  );

  const jumpToUtcEvent = useCallback((targetUtc: number | null) => {
    if (targetUtc === null) return;
    setPlaying(false);
    setUtcHours(normalizeHours(targetUtc));
  }, []);

  const handleCameraModeChange = useCallback((mode: SpaceCameraMode) => {
    setCameraMode(mode);
    if (mode === 'orbit') {
      setFollowEarth(false);
    }
    spaceCtrlRef.current?.setCameraMode(mode);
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
        if (vrActiveMode !== 'none') {
          closeVR();
          return;
        }
        setLocationOpen(false);
        setSettingsOpen(false);
        setVrMenuOpen(false);
        setLessonIndex(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [vrActiveMode, closeVR]);

  const hemisphereSeasonRaw = latitude >= 0 ? orbital.northSeasonLabel : orbital.southSeasonLabel;
  const hemisphereSeason = formatSeasonLocalized(hemisphereSeasonRaw, lang);
  const displayDateLabel = formatDateLocalized(dayOfYear, lang);
  const displayLocationName = translateLocationName(locationName, lang);
  const displayLocationRegion = translateLocationRegion(locationRegion, lang);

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
            <span className="brand-sub">{t.brandSub}</span>
          </div>
        </div>

        {/* View Mode Switcher */}
        <nav className="view-switcher" aria-label="Viewport Layout">
          {(
            [
              { id: 'split', label: t.viewSplit, icon: SplitSquareHorizontal },
              { id: 'space', label: t.viewSpace, icon: Globe2 },
              { id: 'sky', label: t.viewSky, icon: Compass },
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
            <span className="location-trigger-name">{displayLocationName}</span>
            <span className="location-trigger-coords">{formatLatLonLocalized(latitude, longitude, lang)}</span>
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
            <span>{t.learn}</span>
          </button>

          <button
            type="button"
            className={`action-pill vr-trigger-pill ${vrMenuOpen || vrActiveMode !== 'none' ? 'is-active' : ''}`}
            aria-expanded={vrMenuOpen}
            onClick={() => {
              if (xrSupported) {
                handleEnterHeadsetVR();
              } else {
                setVrMenuOpen((o) => !o);
                setLocationOpen(false);
                setSettingsOpen(false);
              }
            }}
          >
            <Glasses size={15} aria-hidden="true" className="icon-cyan" />
            <span>{xrSupported ? t.enterVR : t.vrShort}</span>
          </button>

          <button
            type="button"
            className={`action-pill ${settingsOpen ? 'is-active' : ''}`}
            aria-expanded={settingsOpen}
            onClick={() => {
              setSettingsOpen((o) => !o);
              setLocationOpen(false);
              setVrMenuOpen(false);
            }}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span>{t.labLayers}</span>
          </button>

          <LanguageToggle />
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

          {/* Space Camera Preset Pills + Optional Follow Earth Toggle */}
          <div className="pane-top-overlay">
            <div className="camera-pills" role="group" aria-label="Space camera viewpoints">
              {(
                [
                  { id: 'orbit', label: t.camOrbit },
                  { id: 'earth', label: t.camEarth },
                  { id: 'tilt', label: t.camTilt },
                  { id: 'north-pole', label: t.camNorthPole },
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

            <button
              type="button"
              className={`cam-pill follow-pill ${followEarth ? 'is-active' : ''}`}
              aria-pressed={followEarth}
              title={followEarth ? t.followingEarthTitle : t.staticCameraTitle}
              onClick={() => setFollowEarth((f) => !f)}
            >
              {followEarth ? <Lock size={12} aria-hidden="true" /> : <Unlock size={12} aria-hidden="true" />}
              <span>{followEarth ? t.followingEarth : t.staticCamera}</span>
            </button>
          </div>

          {/* Live Orbital Telemetry Pill (Bottom-Left of Space View) */}
          <div className="orbital-hud">
            <div className="hud-stat">
              <span className="hud-label">{t.hudDateUtc}</span>
              <span className="hud-value mono-val">
                {displayDateLabel} · {formatHoursHHMM(utcHours)}
              </span>
            </div>
            <div className="hud-stat">
              <span className="hud-label">{t.hudTiltDec}</span>
              <span className="hud-value mono-val">
                {obliquityDeg.toFixed(1)}° · {orbital.solarDeclinationDeg >= 0 ? '+' : ''}
                {orbital.solarDeclinationDeg.toFixed(1)}°
              </span>
            </div>
            <div className="hud-stat">
              <span className="hud-label">{t.hudDistSpeed}</span>
              <span className="hud-value mono-val">
                {orbital.distanceMillionKm.toFixed(1)}M km ({orbital.distanceAU.toFixed(3)} AU) ·{' '}
                {orbital.orbitalSpeedKmS.toFixed(2)} km/s
              </span>
            </div>
            <div className="hud-stat">
              <span className="hud-label">{t.hudLightSun}</span>
              <span className="hud-value mono-val">
                {formatLightTimeLocalized(orbital.lightTravelSeconds, lang)} · {orbital.solarAngularDiameterDeg.toFixed(2)}°
              </span>
            </div>
            <div className="hud-scale-note">{t.hudScaleNote}</div>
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
              <span>{formatLatLonLocalized(hoverCoords.lat, hoverCoords.lon, lang)}</span>
              <small>{t.clickToObserve}</small>
            </div>
          )}

          {/* Optional Guided Learning Card (Non-blocking) */}
          {lessonIndex !== null && (
            <GuidedLessons
              activeIndex={lessonIndex}
              latitude={latitude}
              longitude={longitude}
              locationName={locationName}
              timeZone={timeZone}
              obliquityDeg={obliquityDeg}
              dayOfYear={dayOfYear}
              onSelectDay={(d) => {
                setPlaying(false);
                setDayOfYear(d);
              }}
              onUseMidLatitude={() => {
                const bp = PRESET_LOCATIONS[0];
                handlePickLocation(bp.latitude, bp.longitude, bp.name, bp.region, bp.timeZone);
              }}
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
                  <strong>{displayLocationName}</strong>
                  <span className="sky-season-meta">
                    {displayLocationRegion ? `${displayLocationRegion} · ` : ''}
                    {hemisphereSeason}
                  </span>
                </div>
              </div>
              <div className="sky-top-actions">
                <div className="camera-pills sky-cam-pills" role="group" aria-label="Local sky camera viewpoint">
                  {(
                    [
                      { id: 'dome', label: t.skyDome },
                      { id: 'terrace', label: t.skyTerrace },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`cam-pill ${skyCameraPreset === p.id ? 'is-active' : ''}`}
                      aria-pressed={skyCameraPreset === p.id}
                      onClick={() => {
                        setSkyCameraPreset(p.id);
                        skyCtrlRef.current?.setCameraPreset(p.id, latitude);
                      }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="cam-pill"
                  title={t.resetSkyTitle}
                  onClick={() => skyCtrlRef.current?.resetCameraForHemisphere(latitude)}
                >
                  <RotateCcw size={12} aria-hidden="true" />
                  <span>{t.reset}</span>
                </button>
              </div>
            </div>

            {/* Sky Path Color Legend */}
            <div className="sky-legend" aria-hidden="true">
              <span>
                <i className="swatch swatch-today" /> {t.legendToday}
              </span>
              {skyOptions.showSeasonalArcs && (
                <>
                  <span>
                    <i className="swatch swatch-jun" /> {t.legendJunSol}
                  </span>
                  <span>
                    <i className="swatch swatch-eq" /> {t.legendEquinox}
                  </span>
                  <span>
                    <i className="swatch swatch-dec" /> {t.legendDecSol}
                  </span>
                </>
              )}
              {skyOptions.showAnalemma && (
                <span>
                  <i className="swatch swatch-analemma" /> {t.legendAnalemma}
                </span>
              )}
            </div>
          </div>

          {/* Local Day Breakdown Metrics, Interactive Sun Schedule & Pedagogical Gauges */}
          <div className="sky-telemetry-panel">
            {/* Clickable Sunrise / Solar Noon / Sunset Schedule Bar (Real Local Clock Time) */}
            <div className="sun-schedule-bar" role="group" aria-label={`Sun schedule in ${tzInfo.label}`}>
              {daySummary.regime === 'normal' ? (
                <>
                  <button
                    type="button"
                    className="sun-event-btn is-rise"
                    title={t.jumpSunriseTitle}
                    onClick={() => jumpToUtcEvent(daySummary.sunriseUtcHours)}
                  >
                    <Sunrise size={15} aria-hidden="true" className="icon-gold" />
                    <div className="sun-event-text">
                      <span className="sun-event-label">{t.sunrise}</span>
                      <strong className="mono-val">
                        {formatHoursHHMM(
                          daySummary.sunriseUtcHours !== null
                            ? daySummary.sunriseUtcHours + tzInfo.offsetHours
                            : null,
                        )}
                        <small> {tzInfo.label}</small>
                      </strong>
                      <span className="sun-event-meta">
                        {daySummary.sunriseAzimuthDeg !== null
                          ? formatCompassLocalized(daySummary.sunriseAzimuthDeg, lang)
                          : ''}
                        {daySummary.civilDawnUtcHours !== null
                          ? ` · ${t.dawn} ${formatHoursHHMM(daySummary.civilDawnUtcHours + tzInfo.offsetHours)}`
                          : ''}
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    className="sun-event-btn is-noon"
                    title={t.jumpNoonTitle}
                    onClick={() => jumpToUtcEvent(daySummary.solarNoonUtcHours)}
                  >
                    <Sun size={15} aria-hidden="true" className="icon-gold" />
                    <div className="sun-event-text">
                      <span className="sun-event-label">{t.solarNoon}</span>
                      <strong className="mono-val">
                        {formatHoursHHMM(daySummary.solarNoonUtcHours + tzInfo.offsetHours)}
                        <small> {tzInfo.label}</small>
                      </strong>
                      <span className="sun-event-meta">
                        {t.peak} {daySummary.solarNoonAltitudeDeg.toFixed(1)}°
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    className="sun-event-btn is-set"
                    title={t.jumpSunsetTitle}
                    onClick={() => jumpToUtcEvent(daySummary.sunsetUtcHours)}
                  >
                    <Sunset size={15} aria-hidden="true" className="icon-rose" />
                    <div className="sun-event-text">
                      <span className="sun-event-label">{t.sunset}</span>
                      <strong className="mono-val">
                        {formatHoursHHMM(
                          daySummary.sunsetUtcHours !== null
                            ? daySummary.sunsetUtcHours + tzInfo.offsetHours
                            : null,
                        )}
                        <small> {tzInfo.label}</small>
                      </strong>
                      <span className="sun-event-meta">
                        {daySummary.sunsetAzimuthDeg !== null
                          ? formatCompassLocalized(daySummary.sunsetAzimuthDeg, lang)
                          : ''}
                        {daySummary.civilDuskUtcHours !== null
                          ? ` · ${t.dusk} ${formatHoursHHMM(daySummary.civilDuskUtcHours + tzInfo.offsetHours)}`
                          : ''}
                      </span>
                    </div>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="sun-event-btn is-noon"
                    onClick={() => jumpToUtcEvent(daySummary.solarNoonUtcHours)}
                  >
                    <Sun size={15} aria-hidden="true" className="icon-gold" />
                    <div className="sun-event-text">
                      <span className="sun-event-label">
                        {daySummary.regime === 'polar-day' ? t.highestSunNoSunset : t.brightestNoonNoSunrise}
                      </span>
                      <strong className="mono-val">
                        {formatHoursHHMM(daySummary.solarNoonUtcHours + tzInfo.offsetHours)}{' '}
                        <small>{tzInfo.label}</small> · {daySummary.solarNoonAltitudeDeg >= 0 ? '+' : ''}
                        {daySummary.solarNoonAltitudeDeg.toFixed(1)}°
                      </strong>
                    </div>
                  </button>
                  <button
                    type="button"
                    className="sun-event-btn is-set"
                    onClick={() => jumpToUtcEvent(daySummary.solarMidnightUtcHours)}
                  >
                    <Moon size={15} aria-hidden="true" className="icon-cyan" />
                    <div className="sun-event-text">
                      <span className="sun-event-label">
                        {daySummary.regime === 'polar-day' ? t.midnightSunLow : t.solarMidnightDeepest}
                      </span>
                      <strong className="mono-val">
                        {formatHoursHHMM(daySummary.solarMidnightUtcHours + tzInfo.offsetHours)}{' '}
                        <small>{tzInfo.label}</small> · {daySummary.solarMidnightAltitudeDeg >= 0 ? '+' : ''}
                        {daySummary.solarMidnightAltitudeDeg.toFixed(1)}°
                      </strong>
                    </div>
                  </button>
                </>
              )}
            </div>

            <div className="metrics-grid">
              <div className="metric-box">
                <span className="micro-label">{t.daylightLength}</span>
                <strong className="metric-big mono-val">
                  {daySummary.regime === 'polar-day'
                    ? t.midnightSun24h
                    : daySummary.regime === 'polar-night'
                      ? t.polarNight0h
                      : formatDurationLocalized(daySummary.daylightHours, lang)}
                </strong>
                <span className="metric-sub">
                  {t.nightLabel} {formatDurationLocalized(daySummary.nightHours, lang)} ·{' '}
                  {tzInfo.isIana ? tzInfo.label : `${tzInfo.label} ${t.approx}`}
                </span>
              </div>

              <div className="metric-box">
                <span className="micro-label">{t.sunPositionNow}</span>
                <strong className="metric-big mono-val">
                  {localSolar.altitudeDeg >= 0 ? '+' : ''}
                  {localSolar.altitudeDeg.toFixed(1)}° {t.altAbbr}
                </strong>
                <span className="metric-sub">
                  {t.azAbbr} {Math.round(localSolar.azimuthDeg)}° {formatCompassLocalized(localSolar.azimuthDeg, lang)} ·{' '}
                  {t.peak} {daySummary.solarNoonAltitudeDeg.toFixed(1)}°
                </span>
              </div>

              <div className="metric-box">
                <span className="micro-label">{t.sundialShadow}</span>
                <strong className="metric-big mono-val">
                  {localSolar.shadowLengthRatio !== null
                    ? `${localSolar.shadowLengthRatio.toFixed(2)}× ${t.heightSuffix}`
                    : t.noShadow}
                </strong>
                <span className="metric-sub">
                  {localSolar.shadowLengthRatio !== null
                    ? `${t.pointsTo} ${formatCompassLocalized(localSolar.shadowAzimuthDeg, lang)} (${Math.round(localSolar.shadowAzimuthDeg)}°)`
                    : formatTwilightLocalized(localSolar.phase, lang)}
                </span>
              </div>
            </div>

            <div className="gauges-row">
              <InsolationBeamGauge local={localSolar} />
              <AnnualDaylightChart
                latitude={latitude}
                longitude={longitude}
                timeZone={timeZone}
                obliquityDeg={obliquityDeg}
                dayOfYear={dayOfYear}
                onSelectDay={(d) => setDayOfYear(d)}
                onOpenSolsticeLesson={() => applyLessonStep(GUIDED_LESSONS.length - 1)}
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

        <VRLaunchPopover
          open={vrMenuOpen}
          xrSupported={xrSupported}
          vrError={vrError}
          onClose={() => setVrMenuOpen(false)}
          onEnterHeadsetVR={handleEnterHeadsetVR}
          onEnterDesktopPreview={handleEnterDesktopVRPreview}
        />
      </main>

      {/* Dedicated WebXR & Desktop VR Preview Stage (kept mounted so startXRSession runs inside click gesture) */}
      <div
        className={`vr-stage-overlay ${vrActiveMode !== 'none' ? 'is-open' : ''}`}
        aria-hidden={vrActiveMode === 'none'}
      >
        <div ref={vrMountRef} className="vr-stage-mount" />
        {vrActiveMode === 'preview' && (
          <div className="vr-preview-hud">
            <div className="vr-preview-badge">
              <Glasses size={15} aria-hidden="true" className="icon-cyan" />
              <span>
                <strong>{t.vrPreviewBadgeTitle}</strong> · {t.vrPreviewBadgeRest}
              </span>
            </div>
            <button type="button" className="vr-exit-btn" onClick={closeVR}>
              <X size={15} aria-hidden="true" />
              <span>{t.exitVRPreview}</span>
            </button>
          </div>
        )}
      </div>

      {/* Bottom Precision Time & Season Deck */}
      <TimeDeck
        dayOfYear={dayOfYear}
        utcHours={utcHours}
        playing={playing}
        motionMode={motionMode}
        speedMultiplier={speedMultiplier}
        local={localSolar}
        summary={daySummary}
        tzInfo={tzInfo}
        clockSegments={clockSegments}
        onTogglePlay={() => setPlaying((p) => !p)}
        onChangeMotionMode={setMotionMode}
        onChangeSpeed={setSpeedMultiplier}
        onChangeDay={setDayOfYear}
        onChangeLocalClockHour={handleChangeLocalClockHour}
        onJumpToday={handleJumpToday}
      />
    </div>
  );
}
export default App;
