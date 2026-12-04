/**
 * Solis Astronomical Physics Engine
 *
 * Implements high-precision orbital mechanics and spherical astronomy based on
 * Jean Meeus ("Astronomical Algorithms") and NOAA solar position equations.
 *
 * Coordinate convention (Three.js right-handed, +Y = North Ecliptic Pole):
 * - Sun is at the origin (0, 0, 0) in heliocentric coordinates.
 * - Earth orbits counter-clockwise when viewed from +Y:
 *     earthPos = (-r * cos(lambdaSun), 0, +r * sin(lambdaSun))
 * - Direction from Earth to Sun:
 *     sunDir = (+cos(lambdaSun), 0, -sin(lambdaSun))
 * - Earth's spin axis (North Pole) is fixed in inertial space, tilted by obliquity ε:
 *     northPole = (0, cos(ε), -sin(ε))
 *   (achieved via rotation.x = -ε on the Earth tilt frame)
 */

export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export const EARTH_DEFAULT_OBLIQUITY_DEG = 23.4393;
export const EARTH_ECCENTRICITY = 0.0167086;
export const EARTH_SEMI_MAJOR_AXIS_AU = 1.000001018;
export const AU_IN_MILLION_KM = 149.5978707;
export const EARTH_RADIUS_KM = 6371.0;
export const SUN_RADIUS_KM = 696340.0;
export const MOON_RADIUS_KM = 1737.4;
export const MOON_ORBIT_RADIUS_KM = 384400.0;
export const SPEED_OF_LIGHT_KM_S = 299792.458;
export const SOLAR_CONSTANT_WM2 = 1361; // Top-of-atmosphere solar irradiance at 1 AU
export const TROPICAL_YEAR_DAYS = 365.2422;
export const MOON_SIDEREAL_PERIOD_DAYS = 27.321661;
export const DAYS_IN_YEAR = 365;

// Exact 1:1 dimensionless ratios relative to Earth radius (R_E = 1.0)
export const TRUE_SUN_RADIUS_IN_RE = SUN_RADIUS_KM / EARTH_RADIUS_KM; // ≈ 109.298
export const TRUE_AU_IN_RE = (AU_IN_MILLION_KM * 1e6) / EARTH_RADIUS_KM; // ≈ 23,481.07
export const TRUE_MOON_RADIUS_IN_RE = MOON_RADIUS_KM / EARTH_RADIUS_KM; // ≈ 0.2727
export const TRUE_MOON_ORBIT_IN_RE = MOON_ORBIT_RADIUS_KM / EARTH_RADIUS_KM; // ≈ 60.336

// Reference calendar day-of-year (1-based integer day, Jan 1 = 1) for 2026 (standard non-leap year)
export const PERIHELION_DOY = 3; // Jan 3, 2026 (17:16 UTC · 147.10M km)
export const MARCH_EQUINOX_DOY = 79; // Mar 20, 2026 (14:46 UTC)
export const JUNE_SOLSTICE_DOY = 172; // Jun 21, 2026 (08:24 UTC)
export const APHELION_DOY = 185; // Jul 4, 2026 (19:54 UTC · 152.10M km)
export const SEPTEMBER_EQUINOX_DOY = 266; // Sep 23, 2026 (00:05 UTC)
export const DECEMBER_SOLSTICE_DOY = 355; // Dec 21, 2026 (20:50 UTC)

// Julian Day for 2026-01-01 00:00:00 UTC (used for high-precision Meeus Chapter 25 ephemeris)
export const JD_2026_JAN_1_UTC = 2461041.5;
export const JD_J2000 = 2451545.0;

export type TwilightPhase =
  | 'daylight'
  | 'golden-hour'
  | 'civil-twilight'
  | 'nautical-twilight'
  | 'astronomical-twilight'
  | 'night';

export type DaylightRegime = 'normal' | 'polar-day' | 'polar-night';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface OrbitalState {
  dayOfYear: number; // 1.0 to 366.0 (1.0 = Jan 1 00:00)
  utcHours: number; // 0.0 to 24.0
  obliquityDeg: number; // Axial tilt in degrees (default 23.4393)
  eccentricity: number; // Orbital eccentricity (default 0.0167086)
  solarLongitudeDeg: number; // Apparent ecliptic longitude of Sun λ☉ [0, 360)
  solarRightAscensionDeg: number; // Apparent right ascension α☉ [0, 360)
  solarDeclinationDeg: number; // Declination δ [-ε, +ε]
  equationOfTimeMin: number; // Apparent - Mean solar time in minutes
  distanceAU: number; // Earth-Sun distance in AU
  distanceMillionKm: number; // Earth-Sun distance in million km
  distanceInEarthDiameters: number; // How many Earth widths fit between Earth & Sun (~11,740)
  distanceInSunDiameters: number; // How many Sun widths fit between Earth & Sun (~107.4)
  lightTravelSeconds: number; // Sunlight travel time in seconds (~499s = 8m 19s)
  solarAngularDiameterDeg: number; // Apparent Sun width in sky (~0.533°)
  orbitalSpeedKmS: number; // Instantaneous orbital speed (km/s)
  moonOrbitAngleRad: number; // Geocentric lunar orbital longitude (radians)
  subsolarLatDeg: number; // Latitude where Sun is directly at zenith
  subsolarLonDeg: number; // Longitude (-180..180, E+) where Sun is directly at zenith
  earthPositionAU: Vec3; // Heliocentric position in Three.js Y-up coords
  sunDirectionWorld: Vec3; // Unit vector from Earth to Sun in world space
  northPoleWorld: Vec3; // Unit vector of Earth's North Pole in world space
  earthSpinRotationRad: number; // Y-axis rotation inside the tilted Earth frame
  northSeasonLabel: string;
  southSeasonLabel: string;
}

export interface LocalSolarState {
  latitudeDeg: number;
  longitudeDeg: number;
  altitudeDeg: number; // True geometric solar elevation (-90..+90)
  apparentAltitudeDeg: number; // Atmospheric-refraction-adjusted solar elevation
  azimuthDeg: number; // Compass azimuth from North (0=N, 90=E, 180=S, 270=W)
  zenithAngleDeg: number; // 90 - altitudeDeg
  hourAngleDeg: number; // 0 at solar noon, negative AM, positive PM
  localSolarTimeHours: number; // Apparent local solar time [0, 24)
  localMeanTimeHours: number; // Approximate standard solar/zone time [0, 24)
  phase: TwilightPhase;
  phaseLabel: string;
  relativeInsolation: number; // 0..1+ relative beam intensity (sin(alt) / r^2)
  clearSkyIrradianceWm2: number; // Estimated surface direct+diffuse clear-sky W/m²
  beamSpreadFactor: number; // 1 / sin(alt) — area spread factor (Infinity if alt <= 0)
  shadowLengthRatio: number | null; // Shadow length per 1m gnomon (null if Sun below horizon)
  shadowAzimuthDeg: number; // Direction shadow points (opposite Sun azimuth)
}

export interface DaySummary {
  daylightHours: number;
  nightHours: number;
  regime: DaylightRegime;
  sunriseLocalSolarHours: number | null;
  sunsetLocalSolarHours: number | null;
  sunriseUtcHours: number | null;
  sunsetUtcHours: number | null;
  civilDawnUtcHours: number | null;
  civilDuskUtcHours: number | null;
  solarNoonUtcHours: number;
  solarMidnightUtcHours: number;
  solarNoonAltitudeDeg: number;
  solarMidnightAltitudeDeg: number;
  sunriseAzimuthDeg: number | null;
  sunsetAzimuthDeg: number | null;
  twilightSegments: Array<{
    startHour: number;
    endHour: number;
    phase: TwilightPhase;
  }>;
}

export interface TimeZoneInfo {
  offsetHours: number; // Real UTC offset in hours on this date (includes DST when IANA tz is set)
  label: string; // e.g. "CEST", "EDT", "JST", or "UTC+2"
  isIana: boolean;
}

export interface SunPathPoint {
  localSolarHour: number;
  utcHour: number;
  altitudeDeg: number;
  azimuthDeg: number;
  skyPos: Vec3; // Unit sphere position: +X=East, +Y=Up, -Z=North (Three.js sky dome)
}

export interface AnnualDayPoint {
  dayOfYear: number;
  daylightHours: number;
  sunriseClockHours: number | null; // Local standard/zone clock hours (continuous, no DST jump)
  noonClockHours: number;
  sunsetClockHours: number | null;
  noonAltitudeDeg: number;
  declinationDeg: number;
  equationOfTimeMin: number;
  noonShiftMin: number; // -EoT: positive means Solar Noon happens LATER on the clock
  noonDriftSecPerDay: number; // Daily rate Solar Noon slides later (+s/day) or earlier (-s/day)
  distanceAU: number;
  distanceMillionKm: number;
  orbitalSpeedKmS: number;
}

export interface SolsticeShiftPoint {
  offsetDays: number; // Days relative to solstice center (-26..+28)
  dayOfYear: number; // Wrapped 1..365
  dateLabel: string;
  sunriseClockHours: number | null;
  noonClockHours: number;
  sunsetClockHours: number | null;
  daylightHours: number;
  noonShiftMin: number; // -EoT in minutes
  noonDriftSecPerDay: number; // Solar Noon daily shift (+ = later)
  halfDayChangeSecPerDay: number; // Half of daily daylight change (+ = day growing)
  sunsetChangeSecPerDay: number | null; // noonDrift + halfDayChange
  sunriseChangeSecPerDay: number | null; // noonDrift - halfDayChange
}

export interface SolsticeShiftWindow {
  solstice: 'dec' | 'jun';
  centerDoy: number;
  tzLabel: string;
  hasNormalSunEvents: boolean;
  isWinterForObserver: boolean;
  points: SolsticeShiftPoint[];
  earliestSunset: SolsticeShiftPoint | null;
  latestSunset: SolsticeShiftPoint | null;
  earliestSunrise: SolsticeShiftPoint | null;
  latestSunrise: SolsticeShiftPoint | null;
  solsticeDay: SolsticeShiftPoint;
}

export interface AnalemmaPoint {
  dayOfYear: number;
  altitudeDeg: number;
  azimuthDeg: number;
  skyPos: Vec3;
}

export function normalizeDeg(deg: number): number {
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

export function wrapLonDeg(deg: number): number {
  let x = ((deg + 180) % 360 + 360) % 360 - 180;
  if (x === -180) x = 180;
  return x;
}

export function normalizeHours(h: number): number {
  const m = h % 24;
  return m < 0 ? m + 24 : m;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Solve Kepler's Equation M = E - e*sin(E) using Newton-Raphson iteration.
 */
export function solveKepler(meanAnomalyRad: number, eccentricity: number): number {
  let E = meanAnomalyRad + eccentricity * Math.sin(meanAnomalyRad);
  for (let i = 0; i < 8; i++) {
    const f = E - eccentricity * Math.sin(E) - meanAnomalyRad;
    const fp = 1 - eccentricity * Math.cos(E);
    const delta = f / fp;
    E -= delta;
    if (Math.abs(delta) < 1e-11) break;
  }
  return E;
}

/**
 * Atmospheric refraction correction in degrees (Saemundsson / Meeus approximation).
 */
export function atmosphericRefractionDeg(trueAltitudeDeg: number): number {
  if (trueAltitudeDeg < -2.0) return 0;
  if (trueAltitudeDeg > 85.0) return 0;
  const h = Math.max(trueAltitudeDeg, -1.0);
  const refrArcmin = 1.02 / Math.tan((h + 10.3 / (h + 5.11)) * DEG2RAD);
  return Math.max(0, refrArcmin / 60);
}

/**
 * Compute full heliocentric & geocentric orbital state using Jean Meeus
 * ("Astronomical Algorithms", Ch. 25) Julian ephemeris equations for high-accuracy
 * daily Earth-Sun distance (within ~0.00005 AU / ~7,500 km), solar longitude (~0.01°),
 * Equation of Time, and Keplerian orbital speed.
 */
export function computeOrbitalState(
  dayOfYear: number,
  utcHours: number,
  obliquityDeg: number = EARTH_DEFAULT_OBLIQUITY_DEG,
  eccentricityOverride?: number,
): OrbitalState {
  // Exact Julian Date and Julian centuries T from J2000.0 (2000-01-01 12:00 TT)
  const jd = JD_2026_JAN_1_UTC + (dayOfYear - 1) + utcHours / 24;
  const T = (jd - JD_J2000) / 36525.0;

  // Geometric mean longitude of the Sun L0 (degrees) — Meeus Eq. 25.2
  const meanSolarLongitudeDeg = normalizeDeg(280.46646 + T * (36000.76983 + T * 0.0003032));

  // Mean anomaly of the Earth M (degrees) — Meeus Eq. 25.3
  const meanAnomalyDeg = normalizeDeg(357.52911 + T * (35999.05029 - T * 0.0001537));
  const meanAnomalyRad = meanAnomalyDeg * DEG2RAD;

  // True secular eccentricity of Earth's orbit e(T) — Meeus Eq. 25.4 (~0.016700 in 2026)
  const eccentricity = eccentricityOverride ?? (0.016708634 - T * (0.000042037 + 0.0000001267 * T));

  // Solve Kepler's equation M = E - e*sin(E) exactly for eccentric anomaly E
  const E = solveKepler(meanAnomalyRad, eccentricity);

  // True anomaly ν from exact eccentric anomaly E
  const sinNu = (Math.sqrt(1 - eccentricity * eccentricity) * Math.sin(E)) / (1 - eccentricity * Math.cos(E));
  const cosNu = (Math.cos(E) - eccentricity) / (1 - eccentricity * Math.cos(E));
  const trueAnomalyDeg = normalizeDeg(Math.atan2(sinNu, cosNu) * RAD2DEG);

  // Equation of the center C = ν - M (wrapped to [-180, 180])
  let eqOfCenterDeg = trueAnomalyDeg - meanAnomalyDeg;
  while (eqOfCenterDeg > 180) eqOfCenterDeg -= 360;
  while (eqOfCenterDeg < -180) eqOfCenterDeg += 360;

  // Apparent ecliptic longitude of the Sun λ☉ (including nutation/aberration correction)
  const omegaRad = (125.04 - 1934.136 * T) * DEG2RAD;
  const solarLongitudeDeg = normalizeDeg(meanSolarLongitudeDeg + eqOfCenterDeg - 0.00569 - 0.00478 * Math.sin(omegaRad));
  const lambdaRad = solarLongitudeDeg * DEG2RAD;

  // Exact Earth-Sun distance r (AU) from Kepler's orbit — Meeus Eq. 25.5
  const distanceAU = EARTH_SEMI_MAJOR_AXIS_AU * (1 - eccentricity * Math.cos(E));
  const distanceMillionKm = distanceAU * AU_IN_MILLION_KM;
  const distanceKm = distanceMillionKm * 1e6;
  const distanceInEarthDiameters = distanceKm / (EARTH_RADIUS_KM * 2);
  const distanceInSunDiameters = distanceKm / (SUN_RADIUS_KM * 2);
  const lightTravelSeconds = distanceKm / SPEED_OF_LIGHT_KM_S;
  const solarAngularDiameterDeg = 2 * Math.asin(Math.min(1, SUN_RADIUS_KM / distanceKm)) * RAD2DEG;
  // Standard gravitational parameter GM_sun / (1 AU) gives v_circ ≈ 29.7847 km/s
  const orbitalSpeedKmS = 29.7847 * Math.sqrt(2 / distanceAU - 1 / EARTH_SEMI_MAJOR_AXIS_AU);
  // Geocentric Moon sidereal longitude from J2000 epoch (Meeus Ch. 47 mean longitude)
  const moonOrbitAngleRad = normalizeDeg(218.3164477 + 481267.88123421 * T) * DEG2RAD;

  // Obliquity ε
  const epsRad = obliquityDeg * DEG2RAD;

  // Solar declination δ and Right Ascension α
  const sinDec = clamp(Math.sin(epsRad) * Math.sin(lambdaRad), -1, 1);
  const solarDeclinationRad = Math.asin(sinDec);
  const solarDeclinationDeg = solarDeclinationRad * RAD2DEG;

  const raRad = Math.atan2(Math.cos(epsRad) * Math.sin(lambdaRad), Math.cos(lambdaRad));
  const solarRightAscensionDeg = normalizeDeg(raRad * RAD2DEG);

  // Equation of Time: EoT = 4 * (MeanLongitude - RightAscension) in minutes
  let diffDeg = meanSolarLongitudeDeg - solarRightAscensionDeg;
  while (diffDeg > 180) diffDeg -= 360;
  while (diffDeg < -180) diffDeg += 360;
  const equationOfTimeMin = diffDeg * 4;

  // Subsolar point on Earth
  const subsolarLatDeg = solarDeclinationDeg;
  const subsolarLonDeg = wrapLonDeg(15 * (12 - utcHours) - equationOfTimeMin / 4);

  // 3D heliocentric coordinates (Three.js right-handed, +Y = North Ecliptic Pole)
  // At March Equinox (λ=0°): Earth at (-r, 0, 0), Sun direction (+1, 0, 0)
  // At June Solstice (λ=90°): Earth at (0, 0, +r), Sun direction (0, 0, -1)
  const earthPositionAU: Vec3 = {
    x: -distanceAU * Math.cos(lambdaRad),
    y: 0,
    z: distanceAU * Math.sin(lambdaRad),
  };

  const sunDirectionWorld: Vec3 = {
    x: Math.cos(lambdaRad),
    y: 0,
    z: -Math.sin(lambdaRad),
  };

  // Fixed inertial spin axis (points toward Polaris, tilted toward June Solstice Sun)
  const northPoleWorld: Vec3 = {
    x: 0,
    y: Math.cos(epsRad),
    z: -Math.sin(epsRad),
  };

  // Exact Y-rotation inside tilted Earth frame so subsolar geographic point aligns with Sun
  const earthSpinRotationRad = (solarRightAscensionDeg - subsolarLonDeg) * DEG2RAD;

  const { northSeasonLabel, southSeasonLabel } = getSeasonLabels(solarLongitudeDeg, obliquityDeg);

  return {
    dayOfYear,
    utcHours,
    obliquityDeg,
    eccentricity,
    solarLongitudeDeg,
    solarRightAscensionDeg,
    solarDeclinationDeg,
    equationOfTimeMin,
    distanceAU,
    distanceMillionKm,
    distanceInEarthDiameters,
    distanceInSunDiameters,
    lightTravelSeconds,
    solarAngularDiameterDeg,
    orbitalSpeedKmS,
    moonOrbitAngleRad,
    subsolarLatDeg,
    subsolarLonDeg,
    earthPositionAU,
    sunDirectionWorld,
    northPoleWorld,
    earthSpinRotationRad,
    northSeasonLabel,
    southSeasonLabel,
  };
}

export function getSeasonLabels(
  solarLongitudeDeg: number,
  obliquityDeg: number,
): { northSeasonLabel: string; southSeasonLabel: string } {
  if (Math.abs(obliquityDeg) < 1.0) {
    return {
      northSeasonLabel: 'Perpetual Equinox',
      southSeasonLabel: 'Perpetual Equinox',
    };
  }
  const lam = normalizeDeg(solarLongitudeDeg);
  if (lam >= 355 || lam < 5) {
    return { northSeasonLabel: 'March Equinox (Spring)', southSeasonLabel: 'March Equinox (Autumn)' };
  }
  if (lam >= 85 && lam < 95) {
    return { northSeasonLabel: 'June Solstice (Summer)', southSeasonLabel: 'June Solstice (Winter)' };
  }
  if (lam >= 175 && lam < 185) {
    return { northSeasonLabel: 'September Equinox (Autumn)', southSeasonLabel: 'September Equinox (Spring)' };
  }
  if (lam >= 265 && lam < 275) {
    return { northSeasonLabel: 'December Solstice (Winter)', southSeasonLabel: 'December Solstice (Summer)' };
  }
  if (lam < 90) {
    return { northSeasonLabel: 'Spring', southSeasonLabel: 'Autumn' };
  }
  if (lam < 180) {
    return { northSeasonLabel: 'Summer', southSeasonLabel: 'Winter' };
  }
  if (lam < 270) {
    return { northSeasonLabel: 'Autumn', southSeasonLabel: 'Spring' };
  }
  return { northSeasonLabel: 'Winter', southSeasonLabel: 'Summer' };
}

export function classifyTwilightPhase(altitudeDeg: number): {
  phase: TwilightPhase;
  phaseLabel: string;
} {
  if (altitudeDeg >= 6) return { phase: 'daylight', phaseLabel: 'Daylight' };
  if (altitudeDeg >= -0.833) return { phase: 'golden-hour', phaseLabel: 'Golden Hour' };
  if (altitudeDeg >= -6) return { phase: 'civil-twilight', phaseLabel: 'Civil Twilight' };
  if (altitudeDeg >= -12) return { phase: 'nautical-twilight', phaseLabel: 'Nautical Twilight' };
  if (altitudeDeg >= -18) return { phase: 'astronomical-twilight', phaseLabel: 'Astronomical Twilight' };
  return { phase: 'night', phaseLabel: 'Night' };
}

/**
 * Convert solar altitude & compass azimuth (0=N, 90=E, 180=S, 270=W)
 * into a unit vector in the local sky dome (Three.js: +X=East, +Y=Zenith, -Z=North).
 */
export function altAzToSkyVec3(altitudeDeg: number, azimuthDeg: number, radius = 1): Vec3 {
  const alt = altitudeDeg * DEG2RAD;
  const az = azimuthDeg * DEG2RAD;
  const cosAlt = Math.cos(alt);
  return {
    x: radius * cosAlt * Math.sin(az), // +X is East (az = 90°)
    y: radius * Math.sin(alt), // +Y is Zenith (alt = 90°)
    z: -radius * cosAlt * Math.cos(az), // -Z is North (az = 0°), +Z is South (az = 180°)
  };
}

/**
 * Compute exact local solar state for an observer at (latitudeDeg, longitudeDeg)
 * given the current OrbitalState.
 */
export function computeLocalSolarState(
  orbital: OrbitalState,
  latitudeDeg: number,
  longitudeDeg: number,
): LocalSolarState {
  const phi = clamp(latitudeDeg, -89.999, 89.999) * DEG2RAD;
  const delta = orbital.solarDeclinationDeg * DEG2RAD;

  // Local mean solar time based on longitude (approx solar timezone)
  const localMeanTimeHours = normalizeHours(orbital.utcHours + longitudeDeg / 15);
  // Apparent local solar time (includes Equation of Time)
  const localSolarTimeHours = normalizeHours(localMeanTimeHours + orbital.equationOfTimeMin / 60);

  // Hour angle H: 0° at solar noon, -90° at 06:00 solar, +90° at 18:00 solar
  const hourAngleDeg = wrapLonDeg((localSolarTimeHours - 12) * 15);
  const H = hourAngleDeg * DEG2RAD;

  // Solar altitude (elevation)
  const sinAlt = clamp(Math.sin(phi) * Math.sin(delta) + Math.cos(phi) * Math.cos(delta) * Math.cos(H), -1, 1);
  const altRad = Math.asin(sinAlt);
  const altitudeDeg = altRad * RAD2DEG;
  const apparentAltitudeDeg = altitudeDeg + atmosphericRefractionDeg(altitudeDeg);
  const zenithAngleDeg = 90 - altitudeDeg;

  // Solar azimuth (from North, clockwise: N=0°, E=90°, S=180°, W=270°)
  // Using stable two-argument atan2 formula valid at all latitudes & hemispheres
  const sinAzNum = -Math.cos(delta) * Math.sin(H);
  const cosAzNum = Math.sin(delta) * Math.cos(phi) - Math.cos(delta) * Math.sin(phi) * Math.cos(H);
  const azimuthDeg = normalizeDeg(Math.atan2(sinAzNum, cosAzNum) * RAD2DEG);

  const { phase, phaseLabel } = classifyTwilightPhase(altitudeDeg);

  // Relative solar intensity on a horizontal ground surface (accounts for inverse-square r^2 & sin(alt))
  const relativeInsolation = sinAlt > 0 ? sinAlt / (orbital.distanceAU * orbital.distanceAU) : 0;

  // Clear-sky ground irradiance estimate (Meinel / Kasten-Young air mass approximation)
  let clearSkyIrradianceWm2 = 0;
  if (altitudeDeg > 0) {
    const airMass = 1 / (sinAlt + 0.50572 * Math.pow(altitudeDeg + 6.07995, -1.6364));
    const directTransmittance = Math.pow(0.7, Math.pow(Math.min(airMass, 38), 0.678));
    clearSkyIrradianceWm2 =
      (SOLAR_CONSTANT_WM2 / (orbital.distanceAU * orbital.distanceAU)) *
      (directTransmittance * 0.88 + 0.12) *
      sinAlt;
  }

  // Beam spread factor: a 1m² beam spreads over (1 / sin(alt)) m² of ground
  const beamSpreadFactor = sinAlt > 0.01 ? 1 / sinAlt : Infinity;

  // Gnomon shadow length per unit height (1 / tan(alt))
  const shadowLengthRatio =
    apparentAltitudeDeg > 0.25 ? Math.min(30, 1 / Math.tan(apparentAltitudeDeg * DEG2RAD)) : null;
  const shadowAzimuthDeg = normalizeDeg(azimuthDeg + 180);

  return {
    latitudeDeg,
    longitudeDeg,
    altitudeDeg,
    apparentAltitudeDeg,
    azimuthDeg,
    zenithAngleDeg,
    hourAngleDeg,
    localSolarTimeHours,
    localMeanTimeHours,
    phase,
    phaseLabel,
    relativeInsolation,
    clearSkyIrradianceWm2,
    beamSpreadFactor,
    shadowLengthRatio,
    shadowAzimuthDeg,
  };
}

/**
 * Compute full 24-hour day summary (sunrise, sunset, daylight length, twilight segments,
 * solar noon altitude, polar day/night detection) for a given day & location.
 */
export function computeDaySummary(
  dayOfYear: number,
  latitudeDeg: number,
  longitudeDeg: number,
  obliquityDeg: number = EARTH_DEFAULT_OBLIQUITY_DEG,
  eccentricity: number = EARTH_ECCENTRICITY,
): DaySummary {
  // Evaluate orbital geometry at local solar noon of this day for peak accuracy
  const approxNoonUtc = normalizeHours(12 - longitudeDeg / 15);
  const orb = computeOrbitalState(dayOfYear, approxNoonUtc, obliquityDeg, eccentricity);

  const phi = clamp(latitudeDeg, -89.999, 89.999) * DEG2RAD;
  const delta = orb.solarDeclinationDeg * DEG2RAD;

  // Standard sunrise/sunset zenith angle = 90.833° (includes 34' refraction + 16' solar semi-diameter)
  const sinHorizon = Math.sin(-0.833 * DEG2RAD);
  const cosH0 = (sinHorizon - Math.sin(phi) * Math.sin(delta)) / (Math.cos(phi) * Math.cos(delta));

  const solarNoonUtcHours = normalizeHours(12 - longitudeDeg / 15 - orb.equationOfTimeMin / 60);
  const solarMidnightUtcHours = normalizeHours(solarNoonUtcHours + 12);
  const solarNoonAltitudeDeg = 90 - Math.abs(latitudeDeg - orb.solarDeclinationDeg);
  const solarMidnightAltitudeDeg = -(90 - Math.abs(latitudeDeg + orb.solarDeclinationDeg));

  let regime: DaylightRegime = 'normal';
  let daylightHours = 0;
  let sunriseLocalSolarHours: number | null = null;
  let sunsetLocalSolarHours: number | null = null;
  let sunriseUtcHours: number | null = null;
  let sunsetUtcHours: number | null = null;
  let civilDawnUtcHours: number | null = null;
  let civilDuskUtcHours: number | null = null;
  let sunriseAzimuthDeg: number | null = null;
  let sunsetAzimuthDeg: number | null = null;

  // Civil twilight threshold (-6° solar depression)
  const sinCivil = Math.sin(-6.0 * DEG2RAD);
  const cosHCivil = (sinCivil - Math.sin(phi) * Math.sin(delta)) / (Math.cos(phi) * Math.cos(delta));
  if (cosHCivil > -1 && cosHCivil < 1) {
    const halfCivilHours = (Math.acos(cosHCivil) * RAD2DEG) / 15;
    civilDawnUtcHours = normalizeHours(solarNoonUtcHours - halfCivilHours);
    civilDuskUtcHours = normalizeHours(solarNoonUtcHours + halfCivilHours);
  }

  if (cosH0 <= -1) {
    regime = 'polar-day';
    daylightHours = 24;
  } else if (cosH0 >= 1) {
    regime = 'polar-night';
    daylightHours = 0;
  } else {
    const H0Rad = Math.acos(cosH0);
    const halfDayHours = (H0Rad * RAD2DEG) / 15;
    daylightHours = halfDayHours * 2;
    sunriseLocalSolarHours = 12 - halfDayHours;
    sunsetLocalSolarHours = 12 + halfDayHours;
    sunriseUtcHours = normalizeHours(solarNoonUtcHours - halfDayHours);
    sunsetUtcHours = normalizeHours(solarNoonUtcHours + halfDayHours);

    const cosAzRise = clamp((Math.sin(delta) - Math.sin(phi) * sinHorizon) / (Math.cos(phi) * Math.cos(-0.833 * DEG2RAD)), -1, 1);
    sunriseAzimuthDeg = Math.acos(cosAzRise) * RAD2DEG;
    sunsetAzimuthDeg = 360 - sunriseAzimuthDeg;
  }

  // Sample 96 points (every 15 min of local solar day) to build smooth twilight strip segments
  const steps = 96;
  const twilightSegments: DaySummary['twilightSegments'] = [];
  for (let i = 0; i < steps; i++) {
    const hStart = (i / steps) * 24;
    const hMid = ((i + 0.5) / steps) * 24;
    const H = (hMid - 12) * 15 * DEG2RAD;
    const sinAlt = clamp(Math.sin(phi) * Math.sin(delta) + Math.cos(phi) * Math.cos(delta) * Math.cos(H), -1, 1);
    const altDeg = Math.asin(sinAlt) * RAD2DEG;
    const { phase } = classifyTwilightPhase(altDeg);
    const prev = twilightSegments[twilightSegments.length - 1];
    if (prev && prev.phase === phase) {
      prev.endHour = ((i + 1) / steps) * 24;
    } else {
      twilightSegments.push({
        startHour: hStart,
        endHour: ((i + 1) / steps) * 24,
        phase,
      });
    }
  }

  return {
    daylightHours,
    nightHours: 24 - daylightHours,
    regime,
    sunriseLocalSolarHours,
    sunsetLocalSolarHours,
    sunriseUtcHours,
    sunsetUtcHours,
    civilDawnUtcHours,
    civilDuskUtcHours,
    solarNoonUtcHours,
    solarMidnightUtcHours,
    solarNoonAltitudeDeg,
    solarMidnightAltitudeDeg,
    sunriseAzimuthDeg,
    sunsetAzimuthDeg,
    twilightSegments,
  };
}

/**
 * Resolve real UTC offset (including Daylight Saving Time when an IANA timezone is provided)
 * and short timezone abbreviation (e.g. CEST, CET, EDT, EST, JST, or UTC+2) for a given 2026 day.
 */
export function resolveTimeZoneInfo(
  dayOfYear: number,
  longitudeDeg: number,
  ianaTimeZone?: string,
): TimeZoneInfo {
  const approxNoonMs = Date.UTC(2026, 0, 1, 12, 0, 0) + (Math.floor(dayOfYear) - 1) * 86_400_000;
  const date = new Date(approxNoonMs);

  if (ianaTimeZone) {
    try {
      // Extract numeric UTC offset reliably using shortOffset ("GMT+2", "GMT-4", "GMT+5:30")
      const offsetParts = new Intl.DateTimeFormat('en-US', {
        timeZone: ianaTimeZone,
        timeZoneName: 'shortOffset',
      }).formatToParts(date);
      const rawOffset = offsetParts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
      let offsetHours = 0;
      const m = rawOffset.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
      if (m) {
        const sign = m[1] === '-' ? -1 : 1;
        offsetHours = sign * (parseInt(m[2], 10) + (m[3] ? parseInt(m[3], 10) / 60 : 0));
      }

      // Friendly short name ("CEST", "EDT", "JST", etc.; fallback to clean UTC±X)
      const shortParts = new Intl.DateTimeFormat('en-US', {
        timeZone: ianaTimeZone,
        timeZoneName: 'short',
      }).formatToParts(date);
      let label = shortParts.find((p) => p.type === 'timeZoneName')?.value ?? rawOffset;
      if (label.startsWith('GMT')) {
        label = label.replace('GMT', 'UTC');
      }
      return { offsetHours, label, isIana: true };
    } catch {
      // Fall through to standard longitude zone offset if runtime lacks the IANA zone
    }
  }

  const offsetHours = Math.round(longitudeDeg / 15);
  const label = offsetHours === 0 ? 'UTC' : `UTC${offsetHours > 0 ? '+' : ''}${offsetHours}`;
  return { offsetHours, label, isIana: false };
}

/**
 * Sample 24-hour local-clock twilight segments (00:00..24:00 in the location's real local timezone!)
 * so the Time Deck daylight bar aligns directly with local wall-clock sunrise/sunset times.
 */
export function computeClockTwilightSegments(
  dayOfYear: number,
  latitudeDeg: number,
  longitudeDeg: number,
  tzOffsetHours: number,
  obliquityDeg: number = EARTH_DEFAULT_OBLIQUITY_DEG,
): DaySummary['twilightSegments'] {
  const approxNoonUtc = normalizeHours(12 - longitudeDeg / 15);
  const orb = computeOrbitalState(dayOfYear, approxNoonUtc, obliquityDeg);
  const phi = clamp(latitudeDeg, -89.999, 89.999) * DEG2RAD;
  const delta = orb.solarDeclinationDeg * DEG2RAD;

  const steps = 96;
  const segments: DaySummary['twilightSegments'] = [];
  for (let i = 0; i < steps; i++) {
    const localStart = (i / steps) * 24;
    const localMid = ((i + 0.5) / steps) * 24;
    const utcMid = normalizeHours(localMid - tzOffsetHours);
    const solarMid = normalizeHours(utcMid + longitudeDeg / 15 + orb.equationOfTimeMin / 60);
    const H = (solarMid - 12) * 15 * DEG2RAD;
    const sinAlt = clamp(Math.sin(phi) * Math.sin(delta) + Math.cos(phi) * Math.cos(delta) * Math.cos(H), -1, 1);
    const altDeg = Math.asin(sinAlt) * RAD2DEG;
    const { phase } = classifyTwilightPhase(altDeg);
    const prev = segments[segments.length - 1];
    if (prev && prev.phase === phase) {
      prev.endHour = ((i + 1) / steps) * 24;
    } else {
      segments.push({
        startHour: localStart,
        endHour: ((i + 1) / steps) * 24,
        phase,
      });
    }
  }
  return segments;
}

/**
 * Sample the full 24-hour apparent Sun path across the local sky dome for a given day.
 */
export function computeDailySunPath(
  dayOfYear: number,
  latitudeDeg: number,
  longitudeDeg: number,
  obliquityDeg: number = EARTH_DEFAULT_OBLIQUITY_DEG,
  eccentricity: number = EARTH_ECCENTRICITY,
  samples = 96,
): SunPathPoint[] {
  const approxNoonUtc = normalizeHours(12 - longitudeDeg / 15);
  const orb = computeOrbitalState(dayOfYear, approxNoonUtc, obliquityDeg, eccentricity);
  const phi = clamp(latitudeDeg, -89.999, 89.999) * DEG2RAD;
  const delta = orb.solarDeclinationDeg * DEG2RAD;

  const pts: SunPathPoint[] = [];
  for (let i = 0; i <= samples; i++) {
    const localSolarHour = (i / samples) * 24;
    const H = (localSolarHour - 12) * 15 * DEG2RAD;
    const sinAlt = clamp(Math.sin(phi) * Math.sin(delta) + Math.cos(phi) * Math.cos(delta) * Math.cos(H), -1, 1);
    const altitudeDeg = Math.asin(sinAlt) * RAD2DEG;
    const sinAzNum = -Math.cos(delta) * Math.sin(H);
    const cosAzNum = Math.sin(delta) * Math.cos(phi) - Math.cos(delta) * Math.sin(phi) * Math.cos(H);
    const azimuthDeg = normalizeDeg(Math.atan2(sinAzNum, cosAzNum) * RAD2DEG);
    const utcHour = normalizeHours(localSolarHour - longitudeDeg / 15 - orb.equationOfTimeMin / 60);

    pts.push({
      localSolarHour,
      utcHour,
      altitudeDeg,
      azimuthDeg,
      skyPos: altAzToSkyVec3(altitudeDeg, azimuthDeg),
    });
  }
  return pts;
}

/**
 * Compute the Solar Analemma (the figure-8 path the Sun traces at the exact same
 * mean clock hour across all 365 days of the year).
 */
export function computeSolarAnalemma(
  localMeanHour: number,
  latitudeDeg: number,
  longitudeDeg: number,
  obliquityDeg: number = EARTH_DEFAULT_OBLIQUITY_DEG,
  eccentricity: number = EARTH_ECCENTRICITY,
  samples = 73,
): AnalemmaPoint[] {
  const utcHour = normalizeHours(localMeanHour - longitudeDeg / 15);
  const points: AnalemmaPoint[] = [];
  for (let i = 0; i <= samples; i++) {
    const doy = 1 + (i / samples) * DAYS_IN_YEAR;
    const orb = computeOrbitalState(doy, utcHour, obliquityDeg, eccentricity);
    const local = computeLocalSolarState(orb, latitudeDeg, longitudeDeg);
    points.push({
      dayOfYear: doy,
      altitudeDeg: local.altitudeDeg,
      azimuthDeg: local.azimuthDeg,
      skyPos: altAzToSkyVec3(local.altitudeDeg, local.azimuthDeg),
    });
  }
  return points;
}

function wrapDayOfYear(doy: number): number {
  const m = ((doy - 1) % DAYS_IN_YEAR + DAYS_IN_YEAR) % DAYS_IN_YEAR;
  return m + 1;
}

function wrapHourDiff(a: number, b: number): number {
  let d = a - b;
  if (d > 12) d -= 24;
  if (d < -12) d += 24;
  return d;
}

/**
 * Compute 365-day annual daylight, sunrise/noon/sunset times, Sun distance, & Solar Noon clock-shift profile.
 */
export function computeAnnualProfile(
  latitudeDeg: number,
  longitudeDeg: number,
  obliquityDeg: number = EARTH_DEFAULT_OBLIQUITY_DEG,
  eccentricity: number = EARTH_ECCENTRICITY,
  stepDays = 3,
  timeZone?: string,
): AnnualDayPoint[] {
  // Use standard (winter/reference) timezone offset across the year so curves show pure astronomical motion without artificial 1h DST cliffs
  const refTz = resolveTimeZoneInfo(15, longitudeDeg, timeZone);
  const result: AnnualDayPoint[] = [];
  for (let doy = 1; doy <= DAYS_IN_YEAR + 1; doy += stepDays) {
    const clampedDoy = Math.min(doy, DAYS_IN_YEAR);
    const orb = computeOrbitalState(clampedDoy, 12, obliquityDeg, eccentricity);
    const orbPrev = computeOrbitalState(wrapDayOfYear(clampedDoy - 1), 12, obliquityDeg, eccentricity);
    const orbNext = computeOrbitalState(wrapDayOfYear(clampedDoy + 1), 12, obliquityDeg, eccentricity);
    const sum = computeDaySummary(clampedDoy, latitudeDeg, longitudeDeg, obliquityDeg, eccentricity);
    // Solar Noon clock shift = -EoT; derivative (+sec/day) tells how fast Noon slides LATER on the clock!
    const noonDriftSecPerDay = (-(orbNext.equationOfTimeMin - orbPrev.equationOfTimeMin) / 2) * 60;
    const noonClockHours = normalizeHours(sum.solarNoonUtcHours + refTz.offsetHours);
    const sunriseClockHours =
      sum.sunriseUtcHours !== null ? normalizeHours(sum.sunriseUtcHours + refTz.offsetHours) : null;
    const sunsetClockHours =
      sum.sunsetUtcHours !== null ? normalizeHours(sum.sunsetUtcHours + refTz.offsetHours) : null;
    result.push({
      dayOfYear: clampedDoy,
      daylightHours: sum.daylightHours,
      sunriseClockHours,
      noonClockHours,
      sunsetClockHours,
      noonAltitudeDeg: sum.solarNoonAltitudeDeg,
      declinationDeg: orb.solarDeclinationDeg,
      equationOfTimeMin: orb.equationOfTimeMin,
      noonShiftMin: -orb.equationOfTimeMin,
      noonDriftSecPerDay,
      distanceAU: orb.distanceAU,
      distanceMillionKm: orb.distanceMillionKm,
      orbitalSpeedKmS: orb.orbitalSpeedKmS,
    });
  }
  return result;
}

/**
 * Compute a high-resolution daily window centered on the December or June Solstice
 * demonstrating why Earliest Sunset, Shortest Day, and Latest Sunrise occur on 3 different dates
 * due to the tug-of-war between daily daylight change and Solar Noon clock drift.
 */
export function computeSolsticeShiftWindow(
  solstice: 'dec' | 'jun',
  latitudeDeg: number,
  longitudeDeg: number,
  obliquityDeg: number = EARTH_DEFAULT_OBLIQUITY_DEG,
  timeZone?: string,
  eccentricity: number = EARTH_ECCENTRICITY,
): SolsticeShiftWindow {
  const centerDoy = solstice === 'dec' ? DECEMBER_SOLSTICE_DOY : JUNE_SOLSTICE_DOY;
  const tz = resolveTimeZoneInfo(centerDoy, longitudeDeg, timeZone);
  const startOffset = -26;
  const endOffset = 28;

  // Pre-compute raw summaries across [startOffset - 1 .. endOffset + 1] for exact central-difference rates
  const raw = new Map<
    number,
    {
      doy: number;
      sum: DaySummary;
      eotMin: number;
    }
  >();

  for (let off = startOffset - 1; off <= endOffset + 1; off++) {
    const doy = wrapDayOfYear(centerDoy + off);
    const sum = computeDaySummary(doy, latitudeDeg, longitudeDeg, obliquityDeg, eccentricity);
    const orb = computeOrbitalState(doy, 12, obliquityDeg, eccentricity);
    raw.set(off, { doy, sum, eotMin: orb.equationOfTimeMin });
  }

  // Reference clock hours at center solstice to unwrap curves smoothly across midnight if needed
  const centerRaw = raw.get(0)!;
  const refNoon = normalizeHours(centerRaw.sum.solarNoonUtcHours + tz.offsetHours);
  const refRise =
    centerRaw.sum.sunriseUtcHours !== null ? normalizeHours(centerRaw.sum.sunriseUtcHours + tz.offsetHours) : null;
  const refSet =
    centerRaw.sum.sunsetUtcHours !== null ? normalizeHours(centerRaw.sum.sunsetUtcHours + tz.offsetHours) : null;

  const unwrapNear = (rawH: number, refH: number) => refH + wrapHourDiff(rawH, refH);

  const points: SolsticeShiftPoint[] = [];
  let hasNormalSunEvents = true;

  for (let off = startOffset; off <= endOffset; off++) {
    const prev = raw.get(off - 1)!;
    const curr = raw.get(off)!;
    const next = raw.get(off + 1)!;

    const noonRaw = normalizeHours(curr.sum.solarNoonUtcHours + tz.offsetHours);
    const noonClockHours = unwrapNear(noonRaw, refNoon);

    let sunriseClockHours: number | null = null;
    let sunsetClockHours: number | null = null;
    let sunriseChangeSecPerDay: number | null = null;
    let sunsetChangeSecPerDay: number | null = null;

    const noonDriftSecPerDay = (wrapHourDiff(next.sum.solarNoonUtcHours, prev.sum.solarNoonUtcHours) / 2) * 3600;
    const halfDayChangeSecPerDay = ((next.sum.daylightHours - prev.sum.daylightHours) / 2) * 1800;

    if (
      curr.sum.sunriseUtcHours !== null &&
      curr.sum.sunsetUtcHours !== null &&
      refRise !== null &&
      refSet !== null
    ) {
      sunriseClockHours = unwrapNear(normalizeHours(curr.sum.sunriseUtcHours + tz.offsetHours), refRise);
      sunsetClockHours = unwrapNear(normalizeHours(curr.sum.sunsetUtcHours + tz.offsetHours), refSet);

      if (
        prev.sum.sunriseUtcHours !== null &&
        next.sum.sunriseUtcHours !== null &&
        prev.sum.sunsetUtcHours !== null &&
        next.sum.sunsetUtcHours !== null
      ) {
        sunriseChangeSecPerDay = (wrapHourDiff(next.sum.sunriseUtcHours, prev.sum.sunriseUtcHours) / 2) * 3600;
        sunsetChangeSecPerDay = (wrapHourDiff(next.sum.sunsetUtcHours, prev.sum.sunsetUtcHours) / 2) * 3600;
      }
    } else {
      hasNormalSunEvents = false;
    }

    points.push({
      offsetDays: off,
      dayOfYear: curr.doy,
      dateLabel: formatDayOfYear(curr.doy).label,
      sunriseClockHours,
      noonClockHours,
      sunsetClockHours,
      daylightHours: curr.sum.daylightHours,
      noonShiftMin: -curr.eotMin,
      noonDriftSecPerDay,
      halfDayChangeSecPerDay,
      sunsetChangeSecPerDay,
      sunriseChangeSecPerDay,
    });
  }

  let earliestSunset: SolsticeShiftPoint | null = null;
  let latestSunset: SolsticeShiftPoint | null = null;
  let earliestSunrise: SolsticeShiftPoint | null = null;
  let latestSunrise: SolsticeShiftPoint | null = null;

  if (hasNormalSunEvents) {
    for (const p of points) {
      if (p.sunsetClockHours !== null) {
        if (!earliestSunset || p.sunsetClockHours < earliestSunset.sunsetClockHours!) earliestSunset = p;
        if (!latestSunset || p.sunsetClockHours > latestSunset.sunsetClockHours!) latestSunset = p;
      }
      if (p.sunriseClockHours !== null) {
        if (!earliestSunrise || p.sunriseClockHours < earliestSunrise.sunriseClockHours!) earliestSunrise = p;
        if (!latestSunrise || p.sunriseClockHours > latestSunrise.sunriseClockHours!) latestSunrise = p;
      }
    }
  }

  const isWinterForObserver = (solstice === 'dec' && latitudeDeg >= 0) || (solstice === 'jun' && latitudeDeg < 0);
  // Pick the exact minimum-daylight or maximum-daylight day inside the window (usually offset 0 = Dec 21 / Jun 21)
  let solsticeDay = points.find((p) => p.offsetDays === 0) ?? points[0];
  for (const p of points) {
    if (isWinterForObserver) {
      if (p.daylightHours < solsticeDay.daylightHours) solsticeDay = p;
    } else {
      if (p.daylightHours > solsticeDay.daylightHours) solsticeDay = p;
    }
  }

  return {
    solstice,
    centerDoy,
    tzLabel: tz.label,
    hasNormalSunEvents,
    isWinterForObserver,
    points,
    earliestSunset,
    latestSunset,
    earliestSunrise,
    latestSunrise,
    solsticeDay,
  };
}

/**
 * Convert geographic (latitudeDeg, longitudeDeg) to local 3D point on a unit sphere
 * matching Three.js SphereGeometry UV mapping (u=0 -> -180°, u=0.5 -> 0°, u=1 -> +180°).
 */
export function latLonToSphereVec3(latitudeDeg: number, longitudeDeg: number, radius = 1): Vec3 {
  const lat = latitudeDeg * DEG2RAD;
  const lon = longitudeDeg * DEG2RAD;
  const cosLat = Math.cos(lat);
  return {
    x: radius * cosLat * Math.cos(lon),
    y: radius * Math.sin(lat),
    z: -radius * cosLat * Math.sin(lon),
  };
}

/**
 * Inverse of latLonToSphereVec3: convert local point on Earth sphere to (latitudeDeg, longitudeDeg).
 */
export function sphereVec3ToLatLon(v: Vec3): { latitudeDeg: number; longitudeDeg: number } {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  const nx = v.x / len;
  const ny = clamp(v.y / len, -1, 1);
  const nz = v.z / len;
  const latitudeDeg = Math.asin(ny) * RAD2DEG;
  const longitudeDeg = Math.atan2(-nz, nx) * RAD2DEG;
  return { latitudeDeg, longitudeDeg };
}

/**
 * Compute world-space unit zenith vector of a geographic spot (lat, lon) on the tilted, rotating Earth.
 * Useful for verifying 3D WebGL geometry matches analytical solar elevation!
 */
export function observerZenithWorld(orbital: OrbitalState, latitudeDeg: number, longitudeDeg: number): Vec3 {
  const local = latLonToSphereVec3(latitudeDeg, longitudeDeg, 1);
  // 1) Rotate around Y by earthSpinRotationRad
  const cosG = Math.cos(orbital.earthSpinRotationRad);
  const sinG = Math.sin(orbital.earthSpinRotationRad);
  const rx = local.x * cosG + local.z * sinG;
  const ry = local.y;
  const rz = -local.x * sinG + local.z * cosG;

  // 2) Rotate around X by -obliquityRad
  const eps = orbital.obliquityDeg * DEG2RAD;
  const cosE = Math.cos(-eps);
  const sinE = Math.sin(-eps);
  return {
    x: rx,
    y: ry * cosE - rz * sinE,
    z: ry * sinE + rz * cosE,
  };
}

/**
 * Format 1-based dayOfYear (1..365.999) into human-readable calendar date ("Jun 21").
 */
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_LENGTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function formatDayOfYear(dayOfYear: number): { month: string; monthIndex: number; day: number; label: string } {
  const d = ((Math.floor(dayOfYear) - 1) % DAYS_IN_YEAR + DAYS_IN_YEAR) % DAYS_IN_YEAR;
  let rem = d;
  for (let m = 0; m < 12; m++) {
    if (rem < MONTH_LENGTHS[m]) {
      return {
        month: MONTH_NAMES[m],
        monthIndex: m,
        day: rem + 1,
        label: `${MONTH_NAMES[m]} ${rem + 1}`,
      };
    }
    rem -= MONTH_LENGTHS[m];
  }
  return { month: 'Dec', monthIndex: 11, day: 31, label: 'Dec 31' };
}

export function formatHoursHHMM(hours: number | null): string {
  if (hours === null || !Number.isFinite(hours)) return '—';
  const norm = normalizeHours(hours);
  const totalMin = Math.round(norm * 60) % (24 * 60);
  const hh = Math.floor(totalMin / 60);
  const mm = totalMin % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function formatDurationHM(hours: number): string {
  const clamped = clamp(hours, 0, 24);
  const totalMin = Math.round(clamped * 60);
  const hh = Math.floor(totalMin / 60);
  const mm = totalMin % 60;
  if (hh === 24) return '24h 00m';
  return `${hh}h ${String(mm).padStart(2, '0')}m`;
}

export function formatLightTime(seconds: number): string {
  const totalSec = Math.round(seconds);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export function formatLatLon(lat: number, lon: number): string {
  const latDir = lat >= 0 ? 'N' : 'S';
  const lonDir = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(1)}°${latDir}, ${Math.abs(lon).toFixed(1)}°${lonDir}`;
}

export function azimuthToCompass(azDeg: number): string {
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const idx = Math.round(normalizeDeg(azDeg) / 22.5) % 16;
  return dirs[idx];
}
