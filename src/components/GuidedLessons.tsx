import { BookOpen, ChevronLeft, ChevronRight, Sparkles, X } from 'lucide-react';
import {
  DECEMBER_SOLSTICE_DOY,
  EARTH_DEFAULT_OBLIQUITY_DEG,
  JUNE_SOLSTICE_DOY,
  MARCH_EQUINOX_DOY,
  PERIHELION_DOY,
} from '../astronomy/engine';
import { LESSON_COPY, useI18n } from '../i18n';
import type { SpaceCameraMode } from '../three/SpaceSceneController';
import { SolsticeShiftExplorer } from './SolsticeShiftExplorer';

export interface LessonStep {
  id: string;
  title: string;
  tag: string;
  body: string;
  takeaway: string;
  experiment: string;
  interactiveWidget?: 'solstice-shift';
  setup: {
    dayOfYear: number;
    utcHours: number;
    latitude?: number;
    longitude?: number;
    locationName?: string;
    locationRegion?: string;
    cameraMode: SpaceCameraMode;
    viewMode: 'split' | 'space' | 'sky';
    obliquityDeg?: number;
    playing?: boolean;
    motionMode?: 'day' | 'year' | 'both';
    showSunRays?: boolean;
    showAxis?: boolean;
    showLatCircles?: boolean;
    showAnalemma?: boolean;
    exaggerateEccentricity?: boolean;
  };
}

export const GUIDED_LESSONS: LessonStep[] = [
  {
    id: 'fixed-tilt',
    title: '1. Earth’s Axis Never Wobbles',
    tag: 'Core Principle',
    body: 'Earth spins around an axis tilted 23.44° from upright. Crucially, as Earth orbits the Sun each year, that axis stays locked pointing in the exact same direction in space (toward Polaris, the North Star).',
    takeaway: 'It is the constant tilt direction—not Earth flipping back and forth—that makes different hemispheres lean toward the Sun in June vs. December.',
    experiment: 'Watch the white Polaris axis arrow stay strictly parallel as Earth sweeps around the Sun!',
    setup: {
      dayOfYear: MARCH_EQUINOX_DOY,
      utcHours: 12,
      cameraMode: 'orbit',
      viewMode: 'split',
      obliquityDeg: EARTH_DEFAULT_OBLIQUITY_DEG,
      playing: true,
      motionMode: 'year',
      showAxis: true,
      showLatCircles: true,
      showSunRays: true,
      exaggerateEccentricity: false,
    },
  },
  {
    id: 'june-solstice',
    title: '2. June Solstice — Northern Summer',
    tag: 'Jun 21 · Declination +23.4°',
    body: 'On June 21, the Northern Hemisphere leans directly toward the Sun. Sunlight hits straight overhead at the Tropic of Cancer (23.4°N), and the entire Arctic Circle sits bathed in continuous 24-hour daylight.',
    takeaway: 'Look at the Local Sky Dome on the right: the Sun climbs to its highest arc of the year, staying above the horizon far longer than 12 hours.',
    experiment: 'Try scrubbing Time of Day below—notice how the North Pole never crosses into Earth’s night shadow!',
    setup: {
      dayOfYear: JUNE_SOLSTICE_DOY,
      utcHours: 10.75,
      latitude: 47.4979,
      longitude: 19.0402,
      locationName: 'Budapest',
      locationRegion: 'Hungary · Mid-North',
      cameraMode: 'tilt',
      viewMode: 'split',
      obliquityDeg: EARTH_DEFAULT_OBLIQUITY_DEG,
      playing: false,
      showAxis: true,
      showLatCircles: true,
      showSunRays: true,
      exaggerateEccentricity: false,
    },
  },
  {
    id: 'december-solstice',
    title: '3. December Solstice — Flipped Seasons',
    tag: 'Dec 21 · Declination −23.4°',
    body: 'Six months later, Earth is on the opposite side of the Sun. Because the spin axis still points the exact same way in space, now the Southern Hemisphere leans into the sunlight while the North leans away!',
    takeaway: 'Summer and winter are always mirror images across the Equator. In Sydney right now, the Sun soars high in the NORTHERN sky for 14h 25m of summer daylight.',
    experiment: 'Compare the tall summer arc in Sydney with the low winter arc back in Europe or New York.',
    setup: {
      dayOfYear: DECEMBER_SOLSTICE_DOY,
      utcHours: 1.9,
      latitude: -33.8688,
      longitude: 151.2093,
      locationName: 'Sydney',
      locationRegion: 'Australia · Mid-South',
      cameraMode: 'tilt',
      viewMode: 'split',
      obliquityDeg: EARTH_DEFAULT_OBLIQUITY_DEG,
      playing: false,
      showAxis: true,
      showLatCircles: true,
      showSunRays: true,
      exaggerateEccentricity: false,
    },
  },
  {
    id: 'equinoxes',
    title: '4. Equinoxes — Equal Day & Night',
    tag: 'Mar 20 & Sep 22 · Declination 0°',
    body: 'Twice a year, Earth’s tilt leans sideways relative to the Sun—neither toward nor away. The day/night terminator slices cleanly from North Pole to South Pole.',
    takeaway: 'Every spot on Earth experiences ~12 hours of daylight and ~12 hours of night, and the Sun rises due East (90°) and sets due West (270°).',
    experiment: 'Look at the Subsolar gold beacon: right now the Sun sits directly overhead on the Equator (0°)!',
    setup: {
      dayOfYear: MARCH_EQUINOX_DOY,
      utcHours: 17.2,
      latitude: -0.1807,
      longitude: -78.4678,
      locationName: 'Quito',
      locationRegion: 'Ecuador · Equator',
      cameraMode: 'earth',
      viewMode: 'split',
      obliquityDeg: EARTH_DEFAULT_OBLIQUITY_DEG,
      playing: false,
      showAxis: true,
      showLatCircles: true,
      showSunRays: true,
      exaggerateEccentricity: false,
    },
  },
  {
    id: 'sunlight-angle',
    title: '5. Why Tilt Makes Summer Hot',
    tag: 'Beam Concentration Physics',
    body: 'Two effects combine to drive summer warmth: longer daylight hours AND steeper sunlight angles. Check the Sunlight Concentration gauge below the Sky Dome.',
    takeaway: 'When the Sun is high (70°+), a beam concentrates onto a compact patch of ground (~1.06×). In winter at 20°, the exact same solar beam spreads across ~2.9× more area—delivering one-third the heating per square meter!',
    experiment: 'Toggle between Jun Sol and Dec Sol on the bottom deck while watching the Sunlight Concentration gauge and Gnomon shadow length!',
    setup: {
      dayOfYear: DECEMBER_SOLSTICE_DOY,
      utcHours: 17.0,
      latitude: 40.7128,
      longitude: -74.006,
      locationName: 'New York',
      locationRegion: 'USA · Mid-North',
      cameraMode: 'tilt',
      viewMode: 'split',
      obliquityDeg: EARTH_DEFAULT_OBLIQUITY_DEG,
      playing: false,
      showAxis: true,
      showLatCircles: true,
      showSunRays: true,
      exaggerateEccentricity: false,
    },
  },
  {
    id: 'distance-myth',
    title: '6. Busting the Distance & Oval Myth',
    tag: 'Jan 3 · Perihelion (147.1M km)',
    body: 'Textbooks often draw Earth’s orbit as a stretched oval, so it surprises almost everyone that Earth’s real orbit (eccentricity 0.0167) is 99.986% circular! Here we exaggerate it 9× so you can see the Sun sits off-center—making January 3 (Northern Winter!) our CLOSEST day to the Sun.',
    takeaway: 'Earth swings from 147.1M km in January to 152.1M km in July (a 5.0M km shift). That tiny 3.3% distance change is completely outweighed by Earth’s 23.4° axial tilt.',
    experiment: 'Click the “Sun Dist” tab in the bottom-right chart to see the exact 365-day distance curve, or toggle “Exaggerate Ellipse (9×)” in Lab & Layers!',
    setup: {
      dayOfYear: PERIHELION_DOY,
      utcHours: 17.25,
      cameraMode: 'orbit',
      viewMode: 'split',
      obliquityDeg: EARTH_DEFAULT_OBLIQUITY_DEG,
      playing: false,
      showAxis: true,
      showLatCircles: true,
      showSunRays: true,
      exaggerateEccentricity: true,
    },
  },
  {
    id: 'midnight-sun-what-if',
    title: '7. Midnight Sun & What-If 0° Tilt',
    tag: 'Tromsø 69.6°N · Arctic Circle',
    body: 'Inside the Arctic Circle on June 21, the Sun glides right above the northern horizon at midnight without ever setting—24 continuous hours of daylight! In December, it stays below the horizon all day.',
    takeaway: 'Watch Earth spin from straight above the North Pole: Tromsø’s emerald beacon stays inside the sunlit half of Earth through an entire 360° rotation!',
    experiment: 'Open Settings (top right) and drag Axial Tilt to 0°—watch the Tropics, Polar Circles, Midnight Sun, and all seasons vanish instantly!',
    setup: {
      dayOfYear: JUNE_SOLSTICE_DOY,
      utcHours: 22.8,
      latitude: 69.6492,
      longitude: 18.9553,
      locationName: 'Tromsø',
      locationRegion: 'Norway · Arctic Circle',
      cameraMode: 'north-pole',
      viewMode: 'split',
      obliquityDeg: EARTH_DEFAULT_OBLIQUITY_DEG,
      playing: true,
      motionMode: 'day',
      showAxis: true,
      showLatCircles: true,
      showSunRays: true,
      exaggerateEccentricity: false,
    },
  },
  {
    id: 'earliest-sunset-paradox',
    title: '8. Why Earliest Sunset ≠ Dec 21',
    tag: 'Interactive Visual Proof',
    body: 'Compare Ideal 24h (No Drift) vs Real Earth below. In December, Solar Noon slides ~24 min later on your watch — shearing the entire golden daylight shape to the right.',
    takeaway: 'Slide the Drift bar from 0% → 100% and watch the Sunset pinch glide up from Dec 21 to Dec 11 while the Sunrise bulge glides down to Jan 1!',
    experiment: 'Toggle “Full Year” above to see Sunrise & Sunset across all 12 months, or drag up/down on the hourglass!',
    interactiveWidget: 'solstice-shift',
    setup: {
      dayOfYear: DECEMBER_SOLSTICE_DOY,
      utcHours: 10.7,
      cameraMode: 'orbit',
      viewMode: 'split',
      obliquityDeg: EARTH_DEFAULT_OBLIQUITY_DEG,
      playing: false,
      showAxis: true,
      showLatCircles: true,
      showSunRays: true,
      showAnalemma: true,
      exaggerateEccentricity: false,
    },
  },
];

interface Props {
  activeIndex: number;
  latitude: number;
  longitude: number;
  locationName: string;
  timeZone?: string;
  obliquityDeg: number;
  dayOfYear: number;
  onSelectDay: (doy: number) => void;
  onUseMidLatitude: () => void;
  onSelectStep: (idx: number) => void;
  onClose: () => void;
}

export function GuidedLessons({
  activeIndex,
  latitude,
  longitude,
  locationName,
  timeZone,
  obliquityDeg,
  dayOfYear,
  onSelectDay,
  onUseMidLatitude,
  onSelectStep,
  onClose,
}: Props) {
  const { lang, t } = useI18n();
  const step = GUIDED_LESSONS[activeIndex];
  const localized = LESSON_COPY[lang][step.id] ?? step;
  const isFirst = activeIndex === 0;
  const isLast = activeIndex === GUIDED_LESSONS.length - 1;

  return (
    <aside
      className={`lesson-card ${step.interactiveWidget ? 'is-interactive-lesson' : ''}`}
      aria-label="Interactive Learning Guide"
    >
      <div className="lesson-card-top">
        <div className="lesson-badge">
          <BookOpen size={13} aria-hidden="true" />
          <span>{localized.tag}</span>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label={t.closeGuideAria}>
          <X size={15} aria-hidden="true" />
        </button>
      </div>

      <h3 className="lesson-title">{localized.title}</h3>
      <p className="lesson-body">{localized.body}</p>
      <p className="lesson-takeaway">{localized.takeaway}</p>

      {step.interactiveWidget === 'solstice-shift' && (
        <SolsticeShiftExplorer
          latitude={latitude}
          longitude={longitude}
          locationName={locationName}
          timeZone={timeZone}
          obliquityDeg={obliquityDeg}
          dayOfYear={dayOfYear}
          onSelectDay={onSelectDay}
          onUseMidLatitude={onUseMidLatitude}
        />
      )}

      <div className="lesson-experiment">
        <Sparkles size={14} aria-hidden="true" className="icon-gold" />
        <span>{localized.experiment}</span>
      </div>

      <div className="lesson-nav">
        <button
          type="button"
          className="lesson-nav-btn"
          disabled={isFirst}
          onClick={() => onSelectStep(activeIndex - 1)}
        >
          <ChevronLeft size={15} aria-hidden="true" />
          <span>{t.prev}</span>
        </button>

        <div className="lesson-dots" role="tablist" aria-label="Lesson chapters">
          {GUIDED_LESSONS.map((l, idx) => {
            const locL = LESSON_COPY[lang][l.id] ?? l;
            return (
              <button
                key={l.id}
                type="button"
                role="tab"
                aria-selected={idx === activeIndex}
                aria-label={`${idx + 1}: ${locL.title}`}
                className={`lesson-dot ${idx === activeIndex ? 'is-active' : ''}`}
                onClick={() => onSelectStep(idx)}
              />
            );
          })}
        </div>

        <button
          type="button"
          className="lesson-nav-btn is-primary"
          onClick={() => (isLast ? onClose() : onSelectStep(activeIndex + 1))}
        >
          <span>{isLast ? t.exploreFree : t.next}</span>
          {!isLast && <ChevronRight size={15} aria-hidden="true" />}
        </button>
      </div>
    </aside>
  );
}
