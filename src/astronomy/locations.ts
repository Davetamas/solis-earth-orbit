export interface ObserverLocation {
  id: string;
  name: string;
  region: string;
  latitude: number;
  longitude: number;
  timeZone: string;
  highlight: string;
}

export const PRESET_LOCATIONS: ObserverLocation[] = [
  {
    id: 'budapest',
    name: 'Budapest',
    region: 'Hungary · Mid-North',
    latitude: 47.4979,
    longitude: 19.0402,
    timeZone: 'Europe/Budapest',
    highlight: 'Classic 4-season mid-latitude swing (~8.5h winter to ~16h summer)',
  },
  {
    id: 'new-york',
    name: 'New York',
    region: 'USA · Mid-North',
    latitude: 40.7128,
    longitude: -74.006,
    timeZone: 'America/New_York',
    highlight: 'Strong summer/winter Sun height contrast (73° vs 26° at noon)',
  },
  {
    id: 'london',
    name: 'London',
    region: 'UK · Prime Meridian',
    latitude: 51.5072,
    longitude: -0.1276,
    timeZone: 'Europe/London',
    highlight: 'Right on 0° Prime Meridian — Solar Noon closely tracks 12:00 UTC',
  },
  {
    id: 'tromso',
    name: 'Tromsø',
    region: 'Norway · Arctic Circle',
    latitude: 69.6492,
    longitude: 18.9553,
    timeZone: 'Europe/Oslo',
    highlight: 'Midnight Sun in June (24h daylight) & Polar Night in December',
  },
  {
    id: 'reykjavik',
    name: 'Reykjavík',
    region: 'Iceland · Sub-Arctic',
    latitude: 64.1466,
    longitude: -21.9426,
    timeZone: 'Atlantic/Reykjavik',
    highlight: '21h bright nights in June; grazing 4h winter days in December',
  },
  {
    id: 'tokyo',
    name: 'Tokyo',
    region: 'Japan · East Asia',
    latitude: 35.6762,
    longitude: 139.6503,
    timeZone: 'Asia/Tokyo',
    highlight: 'Early sunrise in UTC; warm 78° summer Sun zenith',
  },
  {
    id: 'cairo',
    name: 'Cairo',
    region: 'Egypt · Subtropical',
    latitude: 30.0444,
    longitude: 31.2357,
    timeZone: 'Africa/Cairo',
    highlight: 'Near Tropic of Cancer — Sun nearly overhead in June (83°)',
  },
  {
    id: 'quito',
    name: 'Quito',
    region: 'Ecuador · Equator',
    latitude: -0.1807,
    longitude: -78.4678,
    timeZone: 'America/Guayaquil',
    highlight: 'Perpetual ~12h days year-round; Sun passes straight overhead at Equinoxes!',
  },
  {
    id: 'singapore',
    name: 'Singapore',
    region: 'Singapore · Tropical',
    latitude: 1.3521,
    longitude: 103.8198,
    timeZone: 'Asia/Singapore',
    highlight: 'Equatorial sky: Sun arcs North in June and South in December',
  },
  {
    id: 'sydney',
    name: 'Sydney',
    region: 'Australia · Mid-South',
    latitude: -33.8688,
    longitude: 151.2093,
    timeZone: 'Australia/Sydney',
    highlight: 'Flipped seasons! Sun peaks to the NORTH — Summer in December',
  },
  {
    id: 'cape-town',
    name: 'Cape Town',
    region: 'South Africa · Mid-South',
    latitude: -33.9249,
    longitude: 18.4241,
    timeZone: 'Africa/Johannesburg',
    highlight: 'Southern Hemisphere mid-latitude; Sun crosses northern sky',
  },
  {
    id: 'ushuaia',
    name: 'Ushuaia',
    region: 'Argentina · Far South',
    latitude: -54.8019,
    longitude: -68.303,
    timeZone: 'America/Argentina/Ushuaia',
    highlight: 'Southernmost city: 17h+ summer days in December, 7h winter days in June',
  },
  {
    id: 'north-pole',
    name: 'North Pole',
    region: 'Arctic · 90°N',
    latitude: 89.8,
    longitude: 0,
    timeZone: 'UTC',
    highlight: '1 sunrise & 1 sunset per year — Sun circles the horizon horizontally!',
  },
  {
    id: 'mcmurdo',
    name: 'McMurdo Station',
    region: 'Antarctica · 77.8°S',
    latitude: -77.8419,
    longitude: 166.6863,
    timeZone: 'Antarctica/McMurdo',
    highlight: 'Antarctic Midnight Sun in December & 4 months of winter darkness',
  },
];

/**
 * Find the nearest named preset if within a threshold distance (in degrees),
 * otherwise generate a descriptive geographic label.
 */
export function describeCoordinates(latitude: number, longitude: number): {
  name: string;
  region: string;
  timeZone?: string;
} {
  let closest: ObserverLocation | null = null;
  let bestDist = Infinity;
  for (const loc of PRESET_LOCATIONS) {
    const dLat = loc.latitude - latitude;
    const dLon = (((loc.longitude - longitude + 540) % 360) - 180) * Math.cos((latitude * Math.PI) / 180);
    const dist = Math.hypot(dLat, dLon);
    if (dist < bestDist) {
      bestDist = dist;
      closest = loc;
    }
  }
  if (closest && bestDist < 2.2) {
    return { name: closest.name, region: closest.region, timeZone: closest.timeZone };
  }

  let zone = 'Mid-Latitude';
  const absLat = Math.abs(latitude);
  if (absLat >= 66.56) {
    zone = latitude >= 0 ? 'Arctic Circle' : 'Antarctic Circle';
  } else if (absLat <= 23.44) {
    zone = absLat < 5 ? 'Equatorial Zone' : 'Tropical Zone';
  } else {
    zone = latitude >= 0 ? 'Northern Hemisphere' : 'Southern Hemisphere';
  }

  return {
    name: 'Custom Spot',
    region: zone,
  };
}
