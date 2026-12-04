import { describe, expect, it } from 'vitest';
import {
  APHELION_DOY,
  DECEMBER_SOLSTICE_DOY,
  JUNE_SOLSTICE_DOY,
  MARCH_EQUINOX_DOY,
  PERIHELION_DOY,
  SEPTEMBER_EQUINOX_DOY,
  computeAnnualProfile,
  computeDaySummary,
  computeLocalSolarState,
  computeOrbitalState,
  computeSolsticeShiftWindow,
  formatHoursHHMM,
  latLonToSphereVec3,
  normalizeHours,
  observerZenithWorld,
  resolveTimeZoneInfo,
  sphereVec3ToLatLon,
} from './engine';

describe('Solis Astronomical Physics Engine', () => {
  it('computes accurate solar declination and exact 2026 solstice/equinox dates via Meeus ephemeris', () => {
    const marEq = computeOrbitalState(MARCH_EQUINOX_DOY, 14.77);
    const junSol = computeOrbitalState(JUNE_SOLSTICE_DOY, 8.4);
    const sepEq = computeOrbitalState(SEPTEMBER_EQUINOX_DOY, 0.1);
    const decSol = computeOrbitalState(DECEMBER_SOLSTICE_DOY, 20.8);

    expect(Math.abs(marEq.solarDeclinationDeg)).toBeLessThan(0.15);
    expect(junSol.solarDeclinationDeg).toBeCloseTo(23.44, 1);
    expect(Math.abs(sepEq.solarDeclinationDeg)).toBeLessThan(0.15);
    expect(decSol.solarDeclinationDeg).toBeCloseTo(-23.44, 1);
  });

  it('places perihelion near Jan 3 (~147.10M km / 0.9833 AU) and aphelion near Jul 4 (~152.10M km / 1.0167 AU)', () => {
    const peri = computeOrbitalState(PERIHELION_DOY, 17.25);
    const aph = computeOrbitalState(APHELION_DOY, 19.9);
    const marEq = computeOrbitalState(MARCH_EQUINOX_DOY, 14.75);

    expect(peri.distanceAU).toBeCloseTo(0.9833, 3);
    expect(peri.distanceMillionKm).toBeCloseTo(147.1, 1);
    expect(aph.distanceAU).toBeCloseTo(1.0167, 3);
    expect(aph.distanceMillionKm).toBeCloseTo(152.1, 1);
    expect(marEq.distanceAU).toBeCloseTo(0.996, 2);
    expect(peri.orbitalSpeedKmS).toBeCloseTo(30.29, 1);
    expect(aph.orbitalSpeedKmS).toBeCloseTo(29.29, 1);
    expect(peri.lightTravelSeconds).toBeCloseTo(490.7, 0);
    expect(aph.lightTravelSeconds).toBeCloseTo(507.3, 0);
    expect(peri.solarAngularDiameterDeg).toBeCloseTo(0.542, 2);
    expect(aph.solarAngularDiameterDeg).toBeCloseTo(0.524, 2);
    expect(peri.distanceInSunDiameters).toBeCloseTo(105.6, 0);
    expect(aph.distanceInSunDiameters).toBeCloseTo(109.2, 0);
  });

  it('aligns 3D world-space observer zenith dot Sun direction identically with analytical solar elevation', () => {
    const testCases = [
      { doy: MARCH_EQUINOX_DOY, utc: 12, lat: 51.5, lon: 0 },
      { doy: JUNE_SOLSTICE_DOY, utc: 4.5, lat: 35.68, lon: 139.65 },
      { doy: DECEMBER_SOLSTICE_DOY, utc: 17.25, lat: -33.87, lon: 151.21 },
      { doy: 125, utc: 21.0, lat: 69.65, lon: 18.96 },
      { doy: 290, utc: 8.3, lat: -0.18, lon: -78.47 },
    ];

    for (const tc of testCases) {
      const orb = computeOrbitalState(tc.doy, tc.utc);
      const local = computeLocalSolarState(orb, tc.lat, tc.lon);
      const zenith = observerZenithWorld(orb, tc.lat, tc.lon);
      const dot =
        zenith.x * orb.sunDirectionWorld.x +
        zenith.y * orb.sunDirectionWorld.y +
        zenith.z * orb.sunDirectionWorld.z;
      const altFrom3D = Math.asin(Math.max(-1, Math.min(1, dot))) * (180 / Math.PI);

      expect(altFrom3D).toBeCloseTo(local.altitudeDeg, 4);
    }
  });

  it('produces Midnight Sun (24h) in June and Polar Night (0h) in December at Tromsø (69.65°N)', () => {
    const junTromso = computeDaySummary(JUNE_SOLSTICE_DOY, 69.65, 18.96);
    const decTromso = computeDaySummary(DECEMBER_SOLSTICE_DOY, 69.65, 18.96);

    expect(junTromso.regime).toBe('polar-day');
    expect(junTromso.daylightHours).toBe(24);
    expect(decTromso.regime).toBe('polar-night');
    expect(decTromso.daylightHours).toBe(0);
  });

  it('flips seasons properly between Northern and Southern Hemispheres', () => {
    const nyJune = computeDaySummary(JUNE_SOLSTICE_DOY, 40.71, -74.0);
    const sydneyJune = computeDaySummary(JUNE_SOLSTICE_DOY, -33.87, 151.21);
    const sydneyDec = computeDaySummary(DECEMBER_SOLSTICE_DOY, -33.87, 151.21);

    expect(nyJune.daylightHours).toBeGreaterThan(14.5);
    expect(sydneyJune.daylightHours).toBeLessThan(10.5);
    expect(sydneyDec.daylightHours).toBeGreaterThan(14.0);

    // At solar noon in Sydney (33.87°S), Sun is in the NORTH (~0°/360° azimuth)
    const orbNoonSyd = computeOrbitalState(JUNE_SOLSTICE_DOY, 2.0); // ~12:00 local at 151°E
    const sydLocal = computeLocalSolarState(orbNoonSyd, -33.87, 151.21);
    const distFromNorth = Math.min(sydLocal.azimuthDeg, 360 - sydLocal.azimuthDeg);
    expect(distFromNorth).toBeLessThan(10);
  });

  it('eliminates seasonal daylight variation when obliquity is set to 0°', () => {
    const junZeroTilt = computeDaySummary(JUNE_SOLSTICE_DOY, 55, 10, 0);
    const decZeroTilt = computeDaySummary(DECEMBER_SOLSTICE_DOY, 55, 10, 0);

    expect(Math.abs(junZeroTilt.daylightHours - decZeroTilt.daylightHours)).toBeLessThan(0.05);
    expect(junZeroTilt.solarNoonAltitudeDeg).toBeCloseTo(35, 1);
  });

  it('round-trips lat/lon <-> 3D unit sphere coordinates accurately', () => {
    const pts = [
      { lat: 47.5, lon: 19.04 },
      { lat: -33.87, lon: 151.21 },
      { lat: 40.71, lon: -74.01 },
      { lat: -54.8, lon: -68.3 },
      { lat: 0, lon: 0 },
    ];
    for (const p of pts) {
      const v = latLonToSphereVec3(p.lat, p.lon);
      const back = sphereVec3ToLatLon(v);
      expect(back.latitudeDeg).toBeCloseTo(p.lat, 5);
      expect(back.longitudeDeg).toBeCloseTo(p.lon, 5);
    }
  });

  it('generates valid annual profile across 365 days', () => {
    const profile = computeAnnualProfile(47.5, 19.04);
    expect(profile.length).toBeGreaterThan(100);
    const minDay = Math.min(...profile.map((p) => p.daylightHours));
    const maxDay = Math.max(...profile.map((p) => p.daylightHours));
    expect(minDay).toBeGreaterThan(7.5);
    expect(minDay).toBeLessThan(9.0);
    expect(maxDay).toBeGreaterThan(15.5);
    expect(maxDay).toBeLessThan(16.5);
  });

  it('computes accurate local wall-clock sunrise and sunset with DST across timezones', () => {
    // Budapest June 21 (CEST = UTC+2): Sunrise ~04:46, Sunset ~20:45
    const bpJun = computeDaySummary(JUNE_SOLSTICE_DOY, 47.4979, 19.0402);
    const bpJunTz = resolveTimeZoneInfo(JUNE_SOLSTICE_DOY, 19.0402, 'Europe/Budapest');
    expect(bpJunTz.offsetHours).toBe(2);
    const bpJunRise = normalizeHours((bpJun.sunriseUtcHours ?? 0) + bpJunTz.offsetHours);
    const bpJunSet = normalizeHours((bpJun.sunsetUtcHours ?? 0) + bpJunTz.offsetHours);
    expect(bpJunRise).toBeCloseTo(4.76, 1); // ~04:46
    expect(bpJunSet).toBeCloseTo(20.75, 1); // ~20:45

    // Budapest Dec 21 (CET = UTC+1): Sunrise ~07:28, Sunset ~15:56
    const bpDec = computeDaySummary(DECEMBER_SOLSTICE_DOY, 47.4979, 19.0402);
    const bpDecTz = resolveTimeZoneInfo(DECEMBER_SOLSTICE_DOY, 19.0402, 'Europe/Budapest');
    expect(bpDecTz.offsetHours).toBe(1);
    const bpDecRise = normalizeHours((bpDec.sunriseUtcHours ?? 0) + bpDecTz.offsetHours);
    const bpDecSet = normalizeHours((bpDec.sunsetUtcHours ?? 0) + bpDecTz.offsetHours);
    expect(bpDecRise).toBeCloseTo(7.47, 1); // ~07:28
    expect(bpDecSet).toBeCloseTo(15.94, 1); // ~15:56
    expect(formatHoursHHMM(bpDecRise)).toMatch(/^07:2[6-9]|07:30$/);

    // New York June 21 (EDT = UTC-4): Sunrise ~05:25, Sunset ~20:31
    const nyJun = computeDaySummary(JUNE_SOLSTICE_DOY, 40.7128, -74.006);
    const nyJunTz = resolveTimeZoneInfo(JUNE_SOLSTICE_DOY, -74.006, 'America/New_York');
    expect(nyJunTz.offsetHours).toBe(-4);
    expect(normalizeHours((nyJun.sunriseUtcHours ?? 0) + nyJunTz.offsetHours)).toBeCloseTo(5.42, 1);
    expect(normalizeHours((nyJun.sunsetUtcHours ?? 0) + nyJunTz.offsetHours)).toBeCloseTo(20.51, 1);
  });

  it('captures Earliest Sunset (~Dec 11), Shortest Day (Dec 21), and Latest Sunrise (~Jan 1) offset in Budapest', () => {
    const win = computeSolsticeShiftWindow('dec', 47.4979, 19.0402, undefined, 'Europe/Budapest');
    expect(win.hasNormalSunEvents).toBe(true);
    expect(win.isWinterForObserver).toBe(true);
    expect(win.earliestSunset).not.toBeNull();
    expect(win.latestSunrise).not.toBeNull();

    // Earliest sunset precedes Dec 21 by ~9–11 days; latest sunrise follows Dec 21 by ~10–12 days
    expect(win.earliestSunset!.offsetDays).toBeLessThanOrEqual(-8);
    expect(win.earliestSunset!.offsetDays).toBeGreaterThanOrEqual(-13);
    expect(win.solsticeDay.dayOfYear).toBe(DECEMBER_SOLSTICE_DOY);
    expect(win.latestSunrise!.offsetDays).toBeGreaterThanOrEqual(9);
    expect(win.latestSunrise!.offsetDays).toBeLessThanOrEqual(14);

    // Solar Noon slides ~+30 sec/day later right across Dec 21
    expect(win.solsticeDay.noonDriftSecPerDay).toBeGreaterThan(26);
    expect(win.solsticeDay.noonDriftSecPerDay).toBeLessThan(33);
  });
});
