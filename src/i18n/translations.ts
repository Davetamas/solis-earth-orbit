import {
  DAYS_IN_YEAR,
  clamp,
  formatDayOfYear,
  normalizeDeg,
  type TwilightPhase,
} from '../astronomy/engine';

export type Language = 'en' | 'hu';

export const MONTH_NAMES_SHORT: Record<Language, readonly string[]> = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  hu: ['Jan', 'Feb', 'Már', 'Ápr', 'Máj', 'Jún', 'Júl', 'Aug', 'Szep', 'Okt', 'Nov', 'Dec'],
};

export const MONTH_TICKS_SINGLE: Record<Language, readonly { label: string; doy: number }[]> = {
  en: [
    { label: 'J', doy: 15 },
    { label: 'M', doy: 74 },
    { label: 'M', doy: 135 },
    { label: 'J', doy: 196 },
    { label: 'S', doy: 258 },
    { label: 'N', doy: 319 },
  ],
  hu: [
    { label: 'J', doy: 15 },
    { label: 'M', doy: 74 },
    { label: 'M', doy: 135 },
    { label: 'J', doy: 196 },
    { label: 'Sz', doy: 258 },
    { label: 'N', doy: 319 },
  ],
};

export const MONTH_TICKS_CURTAIN: Record<Language, readonly { label: string; doy: number }[]> = {
  en: [
    { label: 'Jan', doy: 15 },
    { label: 'Mar', doy: 74 },
    { label: 'May', doy: 135 },
    { label: 'Jul', doy: 196 },
    { label: 'Sep', doy: 258 },
    { label: 'Nov', doy: 319 },
  ],
  hu: [
    { label: 'Jan', doy: 15 },
    { label: 'Már', doy: 74 },
    { label: 'Máj', doy: 135 },
    { label: 'Júl', doy: 196 },
    { label: 'Szep', doy: 258 },
    { label: 'Nov', doy: 319 },
  ],
};

export function formatDateLocalized(dayOfYear: number, lang: Language): string {
  const info = formatDayOfYear(dayOfYear);
  if (lang === 'en') return info.label;
  return `${MONTH_NAMES_SHORT.hu[info.monthIndex]}. ${info.day}.`;
}

export function formatDurationLocalized(hours: number, lang: Language): string {
  const clamped = clamp(hours, 0, 24);
  const totalMin = Math.round(clamped * 60);
  const hh = Math.floor(totalMin / 60);
  const mm = totalMin % 60;
  if (lang === 'hu') {
    if (hh === 24) return '24ó 00p';
    return `${hh}ó ${String(mm).padStart(2, '0')}p`;
  }
  if (hh === 24) return '24h 00m';
  return `${hh}h ${String(mm).padStart(2, '0')}m`;
}

export function formatLightTimeLocalized(seconds: number, lang: Language): string {
  const totalSec = Math.round(seconds);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (lang === 'hu') {
    return `${mins}p ${String(secs).padStart(2, '0')}mp`;
  }
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export function formatLatLonLocalized(lat: number, lon: number, lang: Language): string {
  const latDir = lat >= 0 ? (lang === 'hu' ? 'É' : 'N') : lang === 'hu' ? 'D' : 'S';
  const lonDir = lon >= 0 ? (lang === 'hu' ? 'K' : 'E') : lang === 'hu' ? 'Ny' : 'W';
  return `${Math.abs(lat).toFixed(1)}°${latDir}, ${Math.abs(lon).toFixed(1)}°${lonDir}`;
}

export function formatCompassLocalized(azDeg: number, lang: Language): string {
  const dirs =
    lang === 'hu'
      ? ['É', 'ÉÉK', 'ÉK', 'KÉK', 'K', 'KDK', 'DK', 'DDK', 'D', 'DDNy', 'DNy', 'NyDNy', 'Ny', 'NyÉNy', 'ÉNy', 'ÉÉNy']
      : ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const idx = Math.round(normalizeDeg(azDeg) / 22.5) % 16;
  return dirs[idx];
}

export function formatTwilightLocalized(phase: TwilightPhase, lang: Language): string {
  if (lang === 'en') {
    const enMap: Record<TwilightPhase, string> = {
      daylight: 'Daylight',
      'golden-hour': 'Golden Hour',
      'civil-twilight': 'Civil Twilight',
      'nautical-twilight': 'Nautical Twilight',
      'astronomical-twilight': 'Astronomical Twilight',
      night: 'Night',
    };
    return enMap[phase];
  }
  const huMap: Record<TwilightPhase, string> = {
    daylight: 'Nappal',
    'golden-hour': 'Aranyóra',
    'civil-twilight': 'Polgári szürkület',
    'nautical-twilight': 'Tengerészeti szürkület',
    'astronomical-twilight': 'Csillagászati szürkület',
    night: 'Éjszaka',
  };
  return huMap[phase];
}

export function formatSeasonLocalized(seasonLabel: string, lang: Language, short = false): string {
  if (lang === 'en') {
    return short ? seasonLabel.replace(/\s*\([^)]*\)/, '') : seasonLabel;
  }
  const map: Record<string, { full: string; short: string }> = {
    'Perpetual Equinox': { full: 'Állandó napéjegyenlőség', short: 'Napéjegyenlőség' },
    'March Equinox (Spring)': { full: 'Márciusi napéjegyenlőség (Tavasz)', short: 'Tavaszi napéjegyenl.' },
    'March Equinox (Autumn)': { full: 'Márciusi napéjegyenlőség (Ősz)', short: 'Márciusi napéjegyenl.' },
    'June Solstice (Summer)': { full: 'Júniusi napforduló (Nyár)', short: 'Nyári napforduló' },
    'June Solstice (Winter)': { full: 'Júniusi napforduló (Tél)', short: 'Júniusi napforduló' },
    'September Equinox (Autumn)': { full: 'Szeptemberi napéjegyenlőség (Ősz)', short: 'Őszi napéjegyenl.' },
    'September Equinox (Spring)': { full: 'Szeptemberi napéjegyenlőség (Tavasz)', short: 'Szept. napéjegyenl.' },
    'December Solstice (Winter)': { full: 'Decemberi napforduló (Tél)', short: 'Téli napforduló' },
    'December Solstice (Summer)': { full: 'Decemberi napforduló (Nyár)', short: 'Decemberi napforduló' },
    Spring: { full: 'Tavasz', short: 'Tavasz' },
    Summer: { full: 'Nyár', short: 'Nyár' },
    Autumn: { full: 'Ősz', short: 'Ősz' },
    Winter: { full: 'Tél', short: 'Tél' },
  };
  const found = map[seasonLabel];
  if (!found) return seasonLabel;
  return short ? found.short : found.full;
}

const HU_LOCATIONS_BY_ID: Record<string, { name: string; region: string; highlight: string }> = {
  budapest: {
    name: 'Budapest',
    region: 'Magyarország · É. közepes',
    highlight: 'Klasszikus 4 évszakos ingadozás (~8,5 óra télen → ~16 óra nyáron)',
  },
  'new-york': {
    name: 'New York',
    region: 'USA · É. közepes',
    highlight: 'Erős nyári/téli Nap-magasság kontraszt (73° vs 26° délben)',
  },
  london: {
    name: 'London',
    region: 'Egyesült Királyság · Kezdőmeridián',
    highlight: 'Közvetlenül a 0° hosszúsági körön — a valódi dél szorosan követi a 12:00 UTC-t',
  },
  tromso: {
    name: 'Tromsø',
    region: 'Norvégia · Északi sarkkör',
    highlight: 'Éjféli Nap júniusban (24ó nappal) és sarki éjszaka decemberben',
  },
  reykjavik: {
    name: 'Reykjavík',
    region: 'Izland · Szubarktikus',
    highlight: '21 órás világos éjszakák júniusban; mindössze 4 órás téli nappalok decemberben',
  },
  tokyo: {
    name: 'Tokió',
    region: 'Japán · Kelet-Ázsia',
    highlight: 'Korai napkelte UTC-ben; magas, 78°-os nyári Nap-kulmináció',
  },
  cairo: {
    name: 'Kairó',
    region: 'Egyiptom · Szubtrópusi',
    highlight: 'A Ráktérítő közelében — a Nap júniusban majdnem a zeniten áll (83°)',
  },
  quito: {
    name: 'Quito',
    region: 'Ecuador · Egyenlítő',
    highlight: 'Egész évben ~12 órás nappalok; napéjegyenlőségkor a Nap pontosan fej fölött halad át!',
  },
  singapore: {
    name: 'Szingapúr',
    region: 'Szingapúr · Trópusi',
    highlight: 'Egyenlítői égbolt: a Nap júniusban északra, decemberben délre ível',
  },
  sydney: {
    name: 'Sydney',
    region: 'Ausztrália · Déli közepes szélesség',
    highlight: 'Fordított évszakok! A Nap ÉSZAKON delel — decemberben van nyár',
  },
  'cape-town': {
    name: 'Fokváros',
    region: 'Dél-Afrika · Déli közepes szélesség',
    highlight: 'Déli félteke közepes szélessége; a Nap az északi égen vonul végig',
  },
  ushuaia: {
    name: 'Ushuaia',
    region: 'Argentína · Távoli Dél',
    highlight: 'A világ legdélibb városa: 17ó+ nyári nappal decemberben, 7ó télen júniusban',
  },
  'north-pole': {
    name: 'Északi-sark',
    region: 'Arktisz · 90°É',
    highlight: 'Évente 1 napkelte és 1 napnyugta — a Nap vízszintesen köröz a horizont mentén!',
  },
  mcmurdo: {
    name: 'McMurdo állomás',
    region: 'Antarktisz · 77,8°D',
    highlight: 'Antarktiszi éjféli Nap decemberben és 4 hónapos téli sötétség',
  },
};

const HU_NAME_MAP: Record<string, string> = {
  Budapest: 'Budapest',
  'New York': 'New York',
  London: 'London',
  'Tromsø': 'Tromsø',
  'Reykjavík': 'Reykjavík',
  Tokyo: 'Tokió',
  Cairo: 'Kairó',
  Quito: 'Quito',
  Singapore: 'Szingapúr',
  Sydney: 'Sydney',
  'Cape Town': 'Fokváros',
  Ushuaia: 'Ushuaia',
  'North Pole': 'Északi-sark',
  'McMurdo Station': 'McMurdo állomás',
  'Custom Spot': 'Egyéni pont',
  'Your Location': 'Saját helyzeted',
};

const HU_REGION_MAP: Record<string, string> = {
  'Hungary · Mid-North': 'Magyarország · É. közepes',
  'USA · Mid-North': 'USA · É. közepes',
  'UK · Prime Meridian': 'Egyesült Királyság · Kezdőmeridián',
  'Norway · Arctic Circle': 'Norvégia · Északi sarkkör',
  'Iceland · Sub-Arctic': 'Izland · Szubarktikus',
  'Japan · East Asia': 'Japán · Kelet-Ázsia',
  'Egypt · Subtropical': 'Egyiptom · Szubtrópusi',
  'Ecuador · Equator': 'Ecuador · Egyenlítő',
  'Singapore · Tropical': 'Szingapúr · Trópusi',
  'Australia · Mid-South': 'Ausztrália · Déli közepes szélesség',
  'South Africa · Mid-South': 'Dél-Afrika · Déli közepes szélesség',
  'Argentina · Far South': 'Argentína · Távoli Dél',
  'Arctic · 90°N': 'Arktisz · 90°É',
  'Antarctica · 77.8°S': 'Antarktisz · 77,8°D',
  'Arctic Circle': 'Északi sarkkör',
  'Antarctic Circle': 'Déli sarkkör',
  'Equatorial Zone': 'Egyenlítői öv',
  'Tropical Zone': 'Trópusi öv',
  'Northern Hemisphere': 'Északi félteke',
  'Southern Hemisphere': 'Déli félteke',
  'Mid-Latitude': 'Közepes szélesség',
  'Detected via GPS': 'GPS alapján meghatározva',
};

export function translatePresetMeta(
  id: string,
  fallback: { name: string; region: string; highlight: string },
  lang: Language,
) {
  if (lang === 'en') return fallback;
  return HU_LOCATIONS_BY_ID[id] ?? fallback;
}

export function translateLocationName(name: string, lang: Language): string {
  if (lang === 'en') return name;
  return HU_NAME_MAP[name] ?? name;
}

export function translateLocationRegion(region: string, lang: Language): string {
  if (lang === 'en') return region;
  return HU_REGION_MAP[region] ?? region;
}

export interface LessonCopy {
  title: string;
  tag: string;
  body: string;
  takeaway: string;
  experiment: string;
}

export const LESSON_COPY: Record<Language, Record<string, LessonCopy>> = {
  en: {
    'fixed-tilt': {
      title: '1. Earth’s Axis Never Wobbles',
      tag: 'Core Principle',
      body: 'Earth spins around an axis tilted 23.44° from upright. Crucially, as Earth orbits the Sun each year, that axis stays locked pointing in the exact same direction in space (toward Polaris, the North Star).',
      takeaway:
        'It is the constant tilt direction—not Earth flipping back and forth—that makes different hemispheres lean toward the Sun in June vs. December.',
      experiment: 'Watch the white Polaris axis arrow stay strictly parallel as Earth sweeps around the Sun!',
    },
    'june-solstice': {
      title: '2. June Solstice — Northern Summer',
      tag: 'Jun 21 · Declination +23.4°',
      body: 'On June 21, the Northern Hemisphere leans directly toward the Sun. Sunlight hits straight overhead at the Tropic of Cancer (23.4°N), and the entire Arctic Circle sits bathed in continuous 24-hour daylight.',
      takeaway:
        'Look at the Local Sky Dome on the right: the Sun climbs to its highest arc of the year, staying above the horizon far longer than 12 hours.',
      experiment: 'Try scrubbing Time of Day below—notice how the North Pole never crosses into Earth’s night shadow!',
    },
    'december-solstice': {
      title: '3. December Solstice — Flipped Seasons',
      tag: 'Dec 21 · Declination −23.4°',
      body: 'Six months later, Earth is on the opposite side of the Sun. Because the spin axis still points the exact same way in space, now the Southern Hemisphere leans into the sunlight while the North leans away!',
      takeaway:
        'Summer and winter are always mirror images across the Equator. In Sydney right now, the Sun soars high in the NORTHERN sky for 14h 25m of summer daylight.',
      experiment: 'Compare the tall summer arc in Sydney with the low winter arc back in Europe or New York.',
    },
    equinoxes: {
      title: '4. Equinoxes — Equal Day & Night',
      tag: 'Mar 20 & Sep 22 · Declination 0°',
      body: 'Twice a year, Earth’s tilt leans sideways relative to the Sun—neither toward nor away. The day/night terminator slices cleanly from North Pole to South Pole.',
      takeaway:
        'Every spot on Earth experiences ~12 hours of daylight and ~12 hours of night, and the Sun rises due East (90°) and sets due West (270°).',
      experiment: 'Look at the Subsolar gold beacon: right now the Sun sits directly overhead on the Equator (0°)!',
    },
    'sunlight-angle': {
      title: '5. Why Tilt Makes Summer Hot',
      tag: 'Beam Concentration Physics',
      body: 'Two effects combine to drive summer warmth: longer daylight hours AND steeper sunlight angles. Check the Sunlight Concentration gauge below the Sky Dome.',
      takeaway:
        'When the Sun is high (70°+), a beam concentrates onto a compact patch of ground (~1.06×). In winter at 20°, the exact same solar beam spreads across ~2.9× more area—delivering one-third the heating per square meter!',
      experiment:
        'Toggle between Jun Sol and Dec Sol on the bottom deck while watching the Sunlight Concentration gauge and Gnomon shadow length!',
    },
    'distance-myth': {
      title: '6. Busting the Distance & Oval Myth',
      tag: 'Jan 3 · Perihelion (147.1M km)',
      body: 'Textbooks often draw Earth’s orbit as a stretched oval, so it surprises almost everyone that Earth’s real orbit (eccentricity 0.0167) is 99.986% circular! Here we exaggerate it 9× so you can see the Sun sits off-center—making January 3 (Northern Winter!) our CLOSEST day to the Sun.',
      takeaway:
        'Earth swings from 147.1M km in January to 152.1M km in July (a 5.0M km shift). That tiny 3.3% distance change is completely outweighed by Earth’s 23.4° axial tilt.',
      experiment:
        'Click the “Dist” tab in the bottom-right chart to see the exact 365-day distance curve, or toggle “Exaggerate Ellipse (9×)” in Lab & Layers!',
    },
    'midnight-sun-what-if': {
      title: '7. Midnight Sun & What-If 0° Tilt',
      tag: 'Tromsø 69.6°N · Arctic Circle',
      body: 'Inside the Arctic Circle on June 21, the Sun glides right above the northern horizon at midnight without ever setting—24 continuous hours of daylight! In December, it stays below the horizon all day.',
      takeaway:
        'Watch Earth spin from straight above the North Pole: Tromsø’s emerald beacon stays inside the sunlit half of Earth through an entire 360° rotation!',
      experiment:
        'Open Lab & Layers (top right) and drag Axial Tilt to 0°—watch the Tropics, Polar Circles, Midnight Sun, and all seasons vanish instantly!',
    },
    'earliest-sunset-paradox': {
      title: '8. Why Earliest Sunset ≠ Dec 21',
      tag: 'Interactive Visual Proof',
      body: 'Compare Ideal 24h (No Drift) vs Real Earth below. In December, Solar Noon slides ~24 min later on your watch — shearing the entire golden daylight shape to the right.',
      takeaway:
        'Slide the Drift bar from 0% → 100% and watch the Sunset pinch glide up from Dec 21 to Dec 11 while the Sunrise bulge glides down to Jan 1!',
      experiment:
        'Toggle “Full Year” above to see Sunrise & Sunset across all 12 months, or drag up/down on the hourglass!',
    },
  },
  hu: {
    'fixed-tilt': {
      title: '1. A Föld tengelye nem billeg',
      tag: 'Alapelv',
      body: 'A Föld egy 23,44°-kal megdőlt tengely körül forog. A legfontosabb: miközben a Föld évente megkerüli a Napot, a tengelye végig pontosan ugyanabba az irányba mutat a világűrben (a Sarkcsillag, a Polaris felé).',
      takeaway:
        'Ez az állandó tengelyirány — nem pedig a Föld ide-oda billenése — okozza, hogy júniusban az északi, decemberben pedig a déli félteke dől a Nap felé.',
      experiment: 'Figyeld, ahogy a fehér Sarkcsillag-nyíl végig szigorúan párhuzamos marad keringés közben!',
    },
    'june-solstice': {
      title: '2. Júniusi napforduló — Északi nyár',
      tag: 'Jún. 21. · Deklináció +23,4°',
      body: 'Június 21-én az északi félteke közvetlenül a Nap felé dől. A napsugarak merőlegesen érik a Ráktérítőt (23,4°É), és a teljes Északi sarkkörön 24 órás folyamatos nappal uralkodik.',
      takeaway:
        'Nézd a jobb oldali Helyi Égbolt kupolát: a Nap az év legmagasabb ívén jár, és jóval 12 óránál tovább marad a horizont felett.',
      experiment: 'Húzd végig alul a Helyi idő csúszkát — lásd, hogy az Északi-sark sosem kerül az éjszakai árnyékba!',
    },
    'december-solstice': {
      title: '3. Decemberi napforduló — Fordított évszakok',
      tag: 'Dec. 21. · Deklináció −23,4°',
      body: 'Hat hónappal később a Föld a Nap túloldalára ér. Mivel a forgástengely továbbra is ugyanarra mutat az űrben, most a déli félteke dől a Nap felé, az északi pedig elfordul tőle!',
      takeaway:
        'A nyár és a tél mindig tükörképei egymásnak az Egyenlítő két oldalán. Sydney-ben most az ÉSZAKI égen magasan jár a Nap, 14ó 25p nyári nappallal.',
      experiment: 'Hasonlítsd össze Sydney magas nyári ívét az európai vagy New York-i alacsony téli ívvel!',
    },
    equinoxes: {
      title: '4. Napéjegyenlőségek — Egyenlő nappal és éjjel',
      tag: 'Már. 20. és Szep. 22. · Deklináció 0°',
      body: 'Évente kétszer a Föld dőlése „oldalirányú” a Naphoz képest — sem felé, sem tőle el nem dől. A nappal/éjszaka határvonala pontosan az Északi-sarktól a Déli-sarkig fut.',
      takeaway:
        'A Föld minden pontján ~12 óra a nappal és ~12 óra az éjszaka, a Nap pedig pontosan keleten (90°) kel és nyugaton (270°) nyugszik.',
      experiment: 'Nézd az arany szubszoláris sugarat: a Nap most pontosan merőlegesen süt az Egyenlítőre (0°)!',
    },
    'sunlight-angle': {
      title: '5. Miért forró a nyár a tengelyferdeség miatt?',
      tag: 'Sugárkoncentráció fizikája',
      body: 'Két hatás adódik össze nyáron: a hosszabb nappalok ÉS a meredekebb napsugárszög. Nézd a Napsugár koncentráció mérőt az Égbolt kupola alatt!',
      takeaway:
        'Magas Napállásnál (70°+) egy sugárnyaláb kis felületre összpontosul (~1,06×). Télen 20°-nál ugyanez a sugár ~2,9× akkora területen szétterül — négyzetméterenként harmadannyi hőt adva!',
      experiment: 'Válts alul a Jún. napf. és Dec. napf. gombok között, miközben figyeled a sugárkoncentrációt és az árnyék hosszát!',
    },
    'distance-myth': {
      title: '6. A távolság- és ovális pálya mítosz megcáfolása',
      tag: 'Jan. 3. · Napközel (147,1M km)',
      body: 'A tankönyvek gyakran elnyújtott oválisként rajzolják a Föld pályáját, pedig a valódi pálya (excentricitás 0,0167) 99,986%-ban kör! Itt 9×-esre nagyítjuk, hogy lásd: a Nap nincs pontosan középen — így január 3-án (északi télen!) vagyunk a LEGKÖZELEBB a Naphoz.',
      takeaway:
        'A Föld távolsága 147,1M km (január) és 152,1M km (július) között ingadozik. Ezt az apró, 3,3%-os változást messze felülírja a 23,4°-os tengelyferdeség.',
      experiment:
        'Kattints a „Távolság” fülre a jobb alsó grafikonon a 365 napos görbéhez, vagy kapcsold ki/be az „Ellipszis 9× nagyítása” opciót!',
    },
    'midnight-sun-what-if': {
      title: '7. Éjféli Nap és mi lenne 0° dőlésnél?',
      tag: 'Tromsø 69,6°É · Északi sarkkör',
      body: 'Az Északi sarkkörön belül június 21-én a Nap éjfélkor csak súrolja az északi horizontot anélkül, hogy lenyugodna — 24 órás folyamatos nappal! Decemberben viszont egész nap a horizont alatt marad.',
      takeaway:
        'Nézd a Föld forgását közvetlenül az Északi-sark fölül: Tromsø zöld jelzője egy teljes 360°-os fordulat alatt végig a napos féltekén marad!',
      experiment:
        'Nyisd meg a „Labor és rétegek” panelt (jobb felül), és húzd a Tengelyferdeséget 0°-ra — a térítők, sarkkörök, éjféli Nap és az évszakok azonnal eltűnnek!',
    },
    'earliest-sunset-paradox': {
      title: '8. Miért nem dec. 21. a legkorábbi napnyugta?',
      tag: 'Interaktív vizuális bizonyítás',
      body: 'Hasonlítsd össze alább az Ideális 24ó (0% eltolódás) és a Valódi Föld nézetet. Decemberben a valódi dél ~24 perccel KÉSŐBBRE csúszik az órádon — jobbra billentve az egész arany nappali sávot.',
      takeaway:
        'Húzd az Eltolódás csúszkát 0% → 100% között, és nézd, ahogy a legkorábbi napnyugta pontja dec. 21-ről dec. 11-re, a legkésőbbi napkelte pedig jan. 1-re csúszik!',
      experiment:
        'Válts a „Teljes év” fülre a 12 hónapos napkelte/napnyugta görbéhez, vagy húzd fel-le az ujjad a homokórán!',
    },
  },
};

export const UI_TEXT = {
  en: {
    brandSub: 'Earth Orbit · Axial Tilt · Local Sky',
    viewSplit: 'Split View',
    viewSpace: 'Space Orbit',
    viewSky: 'Local Sky',
    learn: 'Learn',
    enterVR: 'Enter VR',
    vrShort: 'VR',
    labLayers: 'Lab & Layers',
    camOrbit: 'Full Orbit',
    camEarth: 'Earth Focus',
    camTilt: 'Side Tilt',
    camNorthPole: 'North Pole',
    followingEarth: 'Following Earth',
    staticCamera: 'Static Camera',
    followingEarthTitle: 'Camera translates with Earth — click to make camera static',
    staticCameraTitle: 'Camera stays static as Earth orbits — click to follow Earth',
    hudDateUtc: 'Date · UTC',
    hudTiltDec: 'Tilt · Declination',
    hudDistSpeed: 'Sun Distance · Speed',
    hudLightSun: 'Light Time · Real Sun Size',
    hudScaleNote: 'Scroll over Earth to zoom right in · Double-click Earth/Sun to focus · Click Earth to pick spot',
    clickToObserve: 'Click to observe',
    skyDome: 'Dome',
    skyTerrace: 'Terrace',
    reset: 'Reset',
    resetSkyTitle: 'Reset sky dome camera angle',
    legendToday: 'Today',
    legendJunSol: 'Jun Sol',
    legendEquinox: 'Equinox',
    legendDecSol: 'Dec Sol',
    legendAnalemma: 'Analemma',
    sunrise: 'Sunrise',
    solarNoon: 'Solar Noon',
    sunset: 'Sunset',
    dawn: 'Dawn',
    dusk: 'Dusk',
    peak: 'Peak',
    jumpSunriseTitle: 'Jump simulation to exact Sunrise',
    jumpNoonTitle: 'Jump simulation to exact Solar Noon (highest Sun)',
    jumpSunsetTitle: 'Jump simulation to exact Sunset',
    highestSunNoSunset: 'Highest Sun (No Sunset)',
    brightestNoonNoSunrise: 'Brightest Noon (No Sunrise)',
    midnightSunLow: 'Midnight Sun Low Point',
    solarMidnightDeepest: 'Solar Midnight Deepest',
    daylightLength: 'Daylight Length',
    midnightSun24h: '24h · Midnight Sun',
    polarNight0h: '0h · Polar Night',
    nightLabel: 'Night',
    approx: 'approx',
    sunPositionNow: 'Sun Position Now',
    altAbbr: 'Alt',
    azAbbr: 'Az',
    sundialShadow: 'Sundial Shadow',
    heightSuffix: 'height',
    noShadow: 'No shadow',
    pointsTo: 'Points',
    vrPreviewBadgeTitle: 'VR Room Preview (Desktop)',
    vrPreviewBadgeRest: 'Drag Earth to pull it along orbit · Drag bottom bar to move UI · Click − to minimize',
    exitVRPreview: 'Exit VR Preview',

    // TimeDeck
    playAria: 'Play simulation',
    pauseAria: 'Pause simulation',
    daySpin: 'Day Spin',
    yearOrbit: 'Year Orbit',
    both: 'Both',
    dayPrefix: 'Day:',
    localTimePrefix: 'Local Time:',
    nowBtn: 'Now',
    jumpTodayTitle: "Jump to today's calendar date",
    marEq: 'Mar Eq',
    junSol: 'Jun Sol',
    sepEq: 'Sep Eq',
    decSol: 'Dec Sol',
    marEqTitle: 'March Equinox (~Mar 20)',
    junSolTitle: 'June Solstice (~Jun 21)',
    sepEqTitle: 'September Equinox (~Sep 23)',
    decSolTitle: 'December Solstice (~Dec 21)',

    // LocationPickerPopover & WorldTerminatorMap
    pickSpotTitle: 'Pick Any Spot on Earth',
    centerGlobe: 'Center Globe',
    closeLocationAria: 'Close location picker',
    latitudeLabel: 'Latitude (°)',
    longitudeLabel: 'Longitude (°)',
    mySpot: 'My Spot',
    geoUnavailable: 'Geolocation is unavailable in this browser.',
    geoLocating: 'Locating…',
    geoDeclined: 'Location permission declined — click on the map or 3D globe instead.',
    searchCitiesPlaceholder: 'Search cities or latitudes (e.g. Arctic, Equator, Sydney)…',
    activeLocation: 'Active:',
    yourSpot: 'Your Spot',
    sunOverhead: 'Sun Overhead (90°)',
    mapHint: 'Click or drag anywhere on map or 3D Earth',

    // SettingsPopover
    labTitle: 'Layers & What-If Tilt Lab',
    closeSettingsAria: 'Close settings',
    axialTiltLabel: 'Axial Tilt (Obliquity):',
    resetEarth: 'Reset Earth',
    tilt0: '0° None',
    tilt23: '23.4° Earth',
    tilt45: '45° Extreme',
    tilt82: '82° Sideways',
    tiltNote1: 'Drag to ',
    tiltNote2: ' to watch seasons & Midnight Sun disappear completely, or crank up to ',
    tiltNote3: ' to see extreme planetary seasons!',
    spaceLayersTitle: 'Space & Globe Layers',
    optAxis: 'Spin Axis & Tilt Arc',
    optLatCircles: 'Tropics & Polar Circles',
    optSunRays: 'Parallel Sunlight Rays',
    optClouds: 'Cloud Layer',
    optNightLights: 'Night City Lights',
    optOrbitLabels: 'Solstice & Orbit Labels',
    optExaggerate: 'Exaggerate Ellipse (9×)',
    skyLayersTitle: 'Local Sky Dome Layers',
    optSeasonalArcs: 'Solstice & Equinox Arcs',
    optAnalemma: 'Solar Analemma (Figure-8)',
    optBelowHorizon: 'Below-Horizon Night Path',

    // GuidedLessons
    prev: 'Prev',
    next: 'Next',
    exploreFree: 'Explore Free',
    closeGuideAria: 'Close learning guide',

    // InsolationBeamGauge
    sunlightConc: 'Sunlight Concentration',
    night0Pct: 'Night (0%)',
    spreadGt10: '>10× spread',
    areaSuffix: 'area',
    angleLabel: 'Angle:',
    intensityLabel: 'Intensity:',
    sameBeamCovers: 'Same beam covers',
    sunBelowHorizon: 'Sun below horizon',

    // AnnualDaylightChart
    tabDaylight: 'Daylight',
    tabSunTimes: 'Sun Times',
    tabDist: 'Dist',
    whyDec11: 'Why Dec 11? →',
    whyDec11Title: "Interactive visual: Why Earliest Sunset isn't Dec 21",

    // SolsticeShiftExplorer
    decZoom: 'Dec Zoom',
    junZoom: 'Jun Zoom',
    fullYear: 'Full Year',
    riseShort: 'Rise',
    noonShort: 'Noon',
    setShort: 'Set',
    earliestSet: 'Earliest Set',
    earliestRise: 'Earliest Rise',
    shortestDay: 'Shortest Day',
    longestDay: 'Longest Day',
    latestRise: 'Latest Rise',
    latestSet: 'Latest Set',
    colSunrise: 'SUNRISE →',
    colNoon: 'SOLAR NOON →',
    colSunset: 'SUNSET →',
    ideal24h: 'Ideal 24h (No Drift)',
    realEarth: 'Real Earth',
    minSuffix: 'm',
    yearCaption1:
      'Drag anywhere across the year to see the golden daylight band swell in summer and pinch in winter. Notice the dashed ',
    yearCaption2: ' spine wiggles up and down — click ',
    yearCaption3: ' to see how that wiggle tilts the winter pinch!',
    polarFallback1: 'has',
    polarFallbackDay: '24h Midnight Sun',
    polarFallbackNight: 'Polar Night',
    polarFallback2: 'around this solstice, so there is no daily sunrise/sunset edge to shear.',
    viewInBudapest: 'View in Budapest (47.5°N)',
    symCap1: 'Perfect symmetry:',
    symCap2: 'With no clock drift, Solar Noon stays straight vertical and',
    symCap3: 'is simultaneously',
    symCapAnd: 'and',
    realCap1: 'Real Earth leans right:',
    realCap2: 'Solar Noon slides',
    realCapLater: 'min later',
    realCap3: ', tilting the golden hourglass — pushing',
    realCapUpTo: 'up to',
    realCapDownTo: 'down to',
    midCap1: 'Watch the dots slide!',
    midCap2: 'Every day has the exact same daylight length — tilting Solar Noon sideways shifts the pinch points off',

    // VRLaunchPopover
    vrPopoverTitle: 'Solis VR Experience (WebXR)',
    vrReady: 'WebXR VR headset detected — ready for stereoscopic immersive VR!',
    vrNotDetected:
      'No WebXR headset detected on this browser — preview the VR room below or open the HTTPS link in your headset.',
    enterHeadsetVR: 'Enter Headset VR Now',
    previewDesktopVR: 'Preview 3D VR Room on Desktop',
    vrModesHeading: '3 Room-Scale Modes Inside VR',
    vrMode1Name: 'Orbit Orrery:',
    vrMode1Desc: 'Walk physically around a 3.4m Solar System hovering at eye height.',
    vrMode2Name: 'Giant Earth (1.35m):',
    vrMode2Desc: 'Inspect continents, twilight, & tilt up close; laser-click any spot on Earth.',
    vrMode3Name: '360° Local Sky Dome:',
    vrMode3Desc: 'Stand on the compass terrace under the live sky, stars, sun arcs, & gnomon shadow.',
    vrOpenHeading: 'Open in Your VR Headset (No Install Needed)',
    vrOpenNote1: 'Open this HTTPS URL in ',
    vrOpenNoteOr: ' or ',
    vrOpenNote2: ', then tap ',
    copy: 'Copy',
    copied: 'Copied',
    vrControlsTip:
      'Trigger/Grip on Earth: Pull Earth around its orbit · Bottom handle (or Grip UI): Move window · Tap −: Minimize · Trigger/Grip in space: Pan, rotate & 2-hand scale · A/X: Hide UI · B/Y: Reset',

    // VR Spatial 3D Console
    vrTabOrrery: 'Orbit Orrery',
    vrTabEarth: 'Giant Earth',
    vrTabSky: '360° Sky Dome',
    vrExit: 'Exit VR',
    vrSunriseKicker: 'SUNRISE · TAP TO JUMP',
    vrNoonKicker: 'SOLAR NOON · PEAK',
    vrSunsetKicker: 'SUNSET · TAP TO JUMP',
    vrDaylightKicker: 'DAYLIGHT & SKY NOW',
    vr24hSun: '24h Sun',
    vrPolarNight: 'Polar Night',
    vrNoSunset: 'No Sunset',
    vr0hDay: '0h Day',
    vrTilt234: '23.4° Tilt',
    vrDayOfYear: 'Day of Year',
    vrDayWord: 'Day',
    vrLocalTime: 'Local Time',
    vrAxialTilt: 'Axial Tilt (Obliquity)',
    vrFooterHint:
      'Grab Earth: Pull along orbit  ·  Bottom bar: Move UI  ·  −: Minimize  ·  Grip space: Pan, Rotate & 2-Hand Scale  ·  A/X: Hide UI',
    vrDragToMove: 'DRAG TO MOVE',
    vrMovingWindow: 'MOVING WINDOW',
    vrOpenUI: 'Open UI',
    vrMovingShort: 'Moving…',

    // 3D Orbit & Sky labels
    orbitMarEq: 'Mar Equinox',
    orbitJunSol: 'Jun Solstice',
    orbitSepEq: 'Sep Equinox',
    orbitDecSol: 'Dec Solstice',
    orbitPerihelion: 'Perihelion (Jan 3)',
    orbitAphelion: 'Aphelion (Jul 4)',
    cardinals: ['N', 'E', 'S', 'W'] as const,
  },
  hu: {
    brandSub: 'Földpálya · Tengelyferdeség · Helyi égbolt',
    viewSplit: 'Osztott',
    viewSpace: 'Űr és pálya',
    viewSky: 'Helyi égbolt',
    learn: 'Tanulás',
    enterVR: 'VR indítás',
    vrShort: 'VR',
    labLayers: 'Labor és rétegek',
    camOrbit: 'Teljes pálya',
    camEarth: 'Föld közelről',
    camTilt: 'Oldalnézet',
    camNorthPole: 'Északi-sark',
    followingEarth: 'Föld követése',
    staticCamera: 'Álló kamera',
    followingEarthTitle: 'A kamera a Földdel mozog — kattints az álló kamerához',
    staticCameraTitle: 'A kamera egy helyben áll — kattints a Föld követéséhez',
    hudDateUtc: 'Dátum · UTC',
    hudTiltDec: 'Dőlés · Deklináció',
    hudDistSpeed: 'Naptávolság · Sebesség',
    hudLightSun: 'Fényidő · Látszó Napméret',
    hudScaleNote: 'Görgess a Föld felett a ráközelítéshez · Dupla katt: Föld/Nap fókusz · Katt a Földre: hely választása',
    clickToObserve: 'Kattints a megfigyeléshez',
    skyDome: 'Kupola',
    skyTerrace: 'Terasz',
    reset: 'Alaphelyzet',
    resetSkyTitle: 'Égbolt kamera alaphelyzetbe állítása',
    legendToday: 'Ma',
    legendJunSol: 'Jún. napf.',
    legendEquinox: 'Napéjegyenl.',
    legendDecSol: 'Dec. napf.',
    legendAnalemma: 'Analemma',
    sunrise: 'Napkelte',
    solarNoon: 'Valódi dél',
    sunset: 'Napnyugta',
    dawn: 'Pirkadat',
    dusk: 'Alkonyat',
    peak: 'Csúcs',
    jumpSunriseTitle: 'Ugrás pontosan napkeltére',
    jumpNoonTitle: 'Ugrás a valódi délre (legmagasabb Napállás)',
    jumpSunsetTitle: 'Ugrás pontosan napnyugtára',
    highestSunNoSunset: 'Legmagasabb Nap (Nincs nyugta)',
    brightestNoonNoSunrise: 'Legvilágosabb dél (Nincs kelte)',
    midnightSunLow: 'Éjféli Nap mélypontja',
    solarMidnightDeepest: 'Éjféli mélypont',
    daylightLength: 'Nappal hossza',
    midnightSun24h: '24ó · Éjféli Nap',
    polarNight0h: '0ó · Sarki éjszaka',
    nightLabel: 'Éjszaka',
    approx: 'kb.',
    sunPositionNow: 'Nap állása most',
    altAbbr: 'Mag.',
    azAbbr: 'Ir.',
    sundialShadow: 'Napóra árnyék',
    heightSuffix: 'magasság',
    noShadow: 'Nincs árnyék',
    pointsTo: 'Iránya:',
    vrPreviewBadgeTitle: 'VR szoba előnézet (Asztali)',
    vrPreviewBadgeRest: 'Húzd a Földet a pályáján · Alsó fogantyú: panel mozgatása · −: kis méret',
    exitVRPreview: 'Kilépés a VR-ből',

    // TimeDeck
    playAria: 'Szimuláció indítása',
    pauseAria: 'Szimuláció megállítása',
    daySpin: 'Napi forgás',
    yearOrbit: 'Éves pálya',
    both: 'Mindkettő',
    dayPrefix: 'Nap:',
    localTimePrefix: 'Helyi idő:',
    nowBtn: 'Ma',
    jumpTodayTitle: 'Ugrás a mai dátumra',
    marEq: 'Már. néj.',
    junSol: 'Jún. nf.',
    sepEq: 'Szep. néj.',
    decSol: 'Dec. nf.',
    marEqTitle: 'Tavaszi napéjegyenlőség (~már. 20.)',
    junSolTitle: 'Nyári napforduló (~jún. 21.)',
    sepEqTitle: 'Őszi napéjegyenlőség (~szep. 23.)',
    decSolTitle: 'Téli napforduló (~dec. 21.)',

    // LocationPickerPopover & WorldTerminatorMap
    pickSpotTitle: 'Válassz bármely pontot a Földön',
    centerGlobe: 'Föld középre',
    closeLocationAria: 'Helyválasztó bezárása',
    latitudeLabel: 'Szélesség (°)',
    longitudeLabel: 'Hosszúság (°)',
    mySpot: 'Helyzetem',
    geoUnavailable: 'A helymeghatározás nem érhető el ebben a böngészőben.',
    geoLocating: 'Helymeghatározás…',
    geoDeclined: 'Helyhozzáférés megtagadva — kattints inkább a térképre vagy a 3D Földre.',
    searchCitiesPlaceholder: 'Város vagy szélesség keresése (pl. Sarkkör, Egyenlítő, Sydney)…',
    activeLocation: 'Aktív:',
    yourSpot: 'Kiválasztott pont',
    sunOverhead: 'Nap a zeniten (90°)',
    mapHint: 'Kattints vagy húzz a térképen vagy a 3D Földön',

    // SettingsPopover
    labTitle: 'Rétegek és dőlésszög labor',
    closeSettingsAria: 'Beállítások bezárása',
    axialTiltLabel: 'Tengelyferdeség (Dőlésszög):',
    resetEarth: 'Föld alapért.',
    tilt0: '0° Nincs',
    tilt23: '23,4° Föld',
    tilt45: '45° Extrém',
    tilt82: '82° Oldalt',
    tiltNote1: 'Húzd ',
    tiltNote2: '-ra, és nézd, ahogy az évszakok és az Éjféli Nap teljesen eltűnnek — vagy tekerd fel ',
    tiltNote3: '-ra az extrém bolygó-évszakokhoz!',
    spaceLayersTitle: 'Űr és földgömb rétegek',
    optAxis: 'Forgástengely és dőlésív',
    optLatCircles: 'Térítők és sarkkörök',
    optSunRays: 'Párhuzamos napsugarak',
    optClouds: 'Felhőréteg',
    optNightLights: 'Éjszakai városi fények',
    optOrbitLabels: 'Napforduló és pálya feliratok',
    optExaggerate: 'Ellipszis 9× nagyítása',
    skyLayersTitle: 'Helyi égbolt rétegei',
    optSeasonalArcs: 'Napforduló és napéjegyenl. ívek',
    optAnalemma: 'Nap-analemma (8-as görbe)',
    optBelowHorizon: 'Horizont alatti éjszakai ív',

    // GuidedLessons
    prev: 'Előző',
    next: 'Következő',
    exploreFree: 'Szabad felfedezés',
    closeGuideAria: 'Tanulási útmutató bezárása',

    // InsolationBeamGauge
    sunlightConc: 'Napsugár koncentráció',
    night0Pct: 'Éjszaka (0%)',
    spreadGt10: '>10× szórás',
    areaSuffix: 'terület',
    angleLabel: 'Szög:',
    intensityLabel: 'Intenzitás:',
    sameBeamCovers: 'Ugyanaz a nyaláb:',
    sunBelowHorizon: 'A Nap a horizont alatt van',

    // AnnualDaylightChart
    tabDaylight: 'Nappal',
    tabSunTimes: 'Kelte/Nyugta',
    tabDist: 'Táv.',
    whyDec11: 'Miért dec. 11.? →',
    whyDec11Title: 'Interaktív magyarázat: miért nem dec. 21. a legkorábbi napnyugta',

    // SolsticeShiftExplorer
    decZoom: 'Dec. nagyítás',
    junZoom: 'Jún. nagyítás',
    fullYear: 'Teljes év',
    riseShort: 'Kelte',
    noonShort: 'Dél',
    setShort: 'Nyugta',
    earliestSet: 'Legkor. nyugta',
    earliestRise: 'Legkor. kelte',
    shortestDay: 'Legröv. nap',
    longestDay: 'Leghossz. nap',
    latestRise: 'Legkés. kelte',
    latestSet: 'Legkés. nyugta',
    colSunrise: 'NAPKELTE →',
    colNoon: 'VALÓDI DÉL →',
    colSunset: 'NAPNYUGTA →',
    ideal24h: 'Ideális 24ó (0%)',
    realEarth: 'Valódi Föld',
    minSuffix: 'p',
    yearCaption1:
      'Húzd végig az éven, hogy lásd az arany nappali sáv nyári kiszélesedését és téli összeszűkülését. A szaggatott ',
    yearCaption2: ' gerinc fel-le hullámzik — kattints a ',
    yearCaption3: ' fülre, és lásd, hogyan billenti meg ez a téli szűkületet!',
    polarFallback1: 'területén',
    polarFallbackDay: '24 órás Éjféli Nap',
    polarFallbackNight: 'Sarki éjszaka',
    polarFallback2: 'van e napforduló körül, így nincs napi napkelte/napnyugta görbe.',
    viewInBudapest: 'Megtekintés Budapesten (47,5°É)',
    symCap1: 'Tökéletes szimmetria:',
    symCap2: 'Óraeltolódás nélkül a valódi dél függőleges marad, így',
    symCap3: 'egyszerre a',
    symCapAnd: 'és a',
    realCap1: 'A valódi Föld jobbra billen:',
    realCap2: 'a valódi dél',
    realCapLater: 'perccel későbbre csúszik',
    realCap3: ', megdöntve az arany homokórát — eltolva a(z)',
    realCapUpTo: 'dátumát erre:',
    realCapDownTo: 'dátumát pedig erre:',
    midCap1: 'Figyeld a pontok csúszását!',
    midCap2: 'Minden nap nappalhossza változatlan — a valódi dél oldalra billentése tolja el a szélsőértékeket innen:',

    // VRLaunchPopover
    vrPopoverTitle: 'Solis VR élmény (WebXR)',
    vrReady: 'WebXR VR headset észlelve — készen áll a térbeli VR nézetre!',
    vrNotDetected:
      'Nincs csatlakoztatott WebXR headset ebben a böngészőben — nézd meg az asztali VR szobát alább, vagy nyisd meg a linket a szemüvegben.',
    enterHeadsetVR: 'VR indítása a headsetben',
    previewDesktopVR: '3D VR szoba előnézet asztalin',
    vrModesHeading: '3 szobaméretű mód VR-ben',
    vrMode1Name: 'Naprendszer orrery:',
    vrMode1Desc: 'Sétálj körbe egy 3,4 m-es, szemmagasságban lebegő Naprendszert.',
    vrMode2Name: 'Óriás Föld (1,35 m):',
    vrMode2Desc: 'Vizsgáld közelről a kontinenseket, szürkületet és dőlést; lézerrel válassz bármely helyet.',
    vrMode3Name: '360° Helyi égbolt kupola:',
    vrMode3Desc: 'Állj a napóra teraszon az élő égbolt, csillagok, napívek és árnyék alatt.',
    vrOpenHeading: 'Megnyitás VR headsetben (telepítés nélkül)',
    vrOpenNote1: 'Nyisd meg ezt a HTTPS linket a ',
    vrOpenNoteOr: ' vagy ',
    vrOpenNote2: ' böngészőben, majd koppints a ',
    copy: 'Másolás',
    copied: 'Másolva',
    vrControlsTip:
      'Trigger/Grip a Földön: Föld húzása a pályáján · Alsó fogantyú (vagy Grip a panelen): Ablak mozgatása · −: Kis méret · Trigger/Grip a térben: Forgatás, mozgatás, 2 kezes nagyítás · A/X: UI elrejtése · B/Y: Alaphelyzet',

    // VR Spatial 3D Console
    vrTabOrrery: 'Naprendszer',
    vrTabEarth: 'Óriás Föld',
    vrTabSky: '360° Égbolt',
    vrExit: 'VR kilépés',
    vrSunriseKicker: 'NAPKELTE · UGRÁS',
    vrNoonKicker: 'VALÓDI DÉL · CSÚCS',
    vrSunsetKicker: 'NAPNYUGTA · UGRÁS',
    vrDaylightKicker: 'NAPPAL ÉS ÉGBOLT',
    vr24hSun: '24ó Nap',
    vrPolarNight: 'Sarki éj',
    vrNoSunset: 'Nincs nyugta',
    vr0hDay: '0ó nappal',
    vrTilt234: '23,4° Dőlés',
    vrDayOfYear: 'Év napja',
    vrDayWord: 'nap',
    vrLocalTime: 'Helyi idő',
    vrAxialTilt: 'Tengelyferdeség (Dőlésszög)',
    vrFooterHint:
      'Fogd meg a Földet: Húzd a pályáján  ·  Alsó fogantyú: Ablak mozgatása  ·  −: Kis méret  ·  Grip a térben: Mozgatás és 2 kezes nagyítás',
    vrDragToMove: 'HÚZD A MOZGATÁSHOZ',
    vrMovingWindow: 'ABLAK MOZGATÁSA',
    vrOpenUI: 'UI megnyitása',
    vrMovingShort: 'Mozgatás…',

    // 3D Orbit & Sky labels
    orbitMarEq: 'Tavaszi napéjegyenl.',
    orbitJunSol: 'Nyári napforduló',
    orbitSepEq: 'Őszi napéjegyenl.',
    orbitDecSol: 'Téli napforduló',
    orbitPerihelion: 'Napközel (Jan. 3.)',
    orbitAphelion: 'Naptávol (Júl. 4.)',
    cardinals: ['É', 'K', 'D', 'Ny'] as const,
  },
} as const;

export type UIText = (typeof UI_TEXT)[Language];

export function getText(lang: Language): UIText {
  return UI_TEXT[lang];
}

export function formatDayCount(dayOfYear: number, lang: Language): string {
  const d = Math.round(clamp(dayOfYear, 1, DAYS_IN_YEAR));
  return lang === 'hu' ? `${d}. nap` : `Day ${d}`;
}
