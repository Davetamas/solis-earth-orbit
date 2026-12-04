import * as THREE from 'three';
import * as topojson from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import landAtlas from 'world-atlas/land-50m.json';

export interface EarthTextureBundle {
  dayMap: THREE.Texture;
  nightMap: THREE.Texture;
  specularMap: THREE.Texture;
  normalMap: THREE.Texture;
  cloudsMap: THREE.Texture;
  landPaths: Array<Array<[number, number]>>; // outer rings in [lon, lat] for 2D mini-map reuse
  applyToMaterials: (earthMat: THREE.ShaderMaterial, cloudsMat: THREE.ShaderMaterial) => void;
  dispose: () => void;
}

// Deterministic pseudo-random / value noise for crisp procedural terrain & clouds
function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function smoothNoise(x: number, y: number, periodX: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);

  const x0 = ((xi % periodX) + periodX) % periodX;
  const x1 = (x0 + 1) % periodX;

  const a = hash2(x0, yi);
  const b = hash2(x1, yi);
  const c = hash2(x0, yi + 1);
  const d = hash2(x1, yi + 1);

  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbmPeriodic(nx: number, ny: number, baseFreqX: number, baseFreqY: number, octaves = 4): number {
  let value = 0;
  let amp = 0.5;
  let fx = baseFreqX;
  let fy = baseFreqY;
  for (let i = 0; i < octaves; i++) {
    value += amp * smoothNoise(nx * fx, ny * fy, Math.round(fx));
    fx *= 2;
    fy *= 2;
    amp *= 0.5;
  }
  return value;
}

function extractLandRings(): Array<Array<[number, number]>> {
  const topology = landAtlas as unknown as Topology<{ land: GeometryCollection }>;
  const feature = topojson.feature(topology, topology.objects.land) as unknown as
    | GeoJSON.FeatureCollection
    | GeoJSON.Feature;
  const rings: Array<Array<[number, number]>> = [];

  const collectCoords = (geom: GeoJSON.Geometry) => {
    if (geom.type === 'Polygon') {
      for (const ring of geom.coordinates) {
        rings.push(ring as Array<[number, number]>);
      }
    } else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates) {
        for (const ring of poly) {
          rings.push(ring as Array<[number, number]>);
        }
      }
    } else if (geom.type === 'GeometryCollection') {
      for (const g of geom.geometries) collectCoords(g);
    }
  };

  if (feature.type === 'FeatureCollection') {
    for (const f of feature.features) {
      if (f.geometry) collectCoords(f.geometry);
    }
  } else if (feature.type === 'Feature' && feature.geometry) {
    collectCoords(feature.geometry);
  }

  return rings;
}

function drawLandPolygons(
  ctx: CanvasRenderingContext2D,
  rings: Array<Array<[number, number]>>,
  w: number,
  h: number,
) {
  ctx.beginPath();
  for (const ring of rings) {
    if (ring.length < 3) continue;
    let prevX = ((ring[0][0] + 180) / 360) * w;
    let prevY = ((90 - ring[0][1]) / 180) * h;
    ctx.moveTo(prevX, prevY);
    for (let i = 1; i < ring.length; i++) {
      const x = ((ring[i][0] + 180) / 360) * w;
      const y = ((90 - ring[i][1]) / 180) * h;
      // Avoid drawing horizontal streaks across the antimeridian seam
      if (Math.abs(x - prevX) > w * 0.5) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
      prevX = x;
      prevY = y;
    }
    ctx.closePath();
  }
}

// Major metropolitan clusters [lon, lat, intensity 0.3..1.0, radiusPx]
const CITY_CLUSTERS: Array<[number, number, number, number]> = [
  // Europe
  [-0.1, 51.5, 1.0, 14], [2.35, 48.85, 1.0, 14], [4.9, 52.37, 0.9, 12], [13.4, 52.5, 0.9, 13],
  [9.2, 45.46, 0.95, 14], [12.5, 41.9, 0.85, 11], [-3.7, 40.4, 0.9, 11], [19.04, 47.5, 0.85, 12],
  [16.37, 48.2, 0.85, 10], [21.0, 52.23, 0.85, 12], [14.4, 50.08, 0.8, 10], [37.6, 55.75, 1.0, 15],
  [30.3, 59.9, 0.75, 10], [28.97, 41.0, 0.95, 12], [23.7, 38.0, 0.75, 9], [18.06, 59.33, 0.7, 9],
  [10.75, 59.9, 0.65, 8], [24.94, 60.17, 0.6, 8], [-9.14, 38.7, 0.75, 9], [30.5, 50.45, 0.8, 11],
  // North America
  [-74.0, 40.71, 1.0, 18], [-71.06, 42.36, 0.9, 12], [-77.04, 38.9, 0.95, 13], [-87.6, 41.88, 0.95, 15],
  [-79.38, 43.65, 0.9, 12], [-73.56, 45.5, 0.8, 10], [-80.2, 25.76, 0.9, 11], [-84.38, 33.75, 0.85, 12],
  [-95.37, 29.76, 0.95, 13], [-96.8, 32.78, 0.9, 13], [-118.24, 34.05, 1.0, 16], [-122.4, 37.77, 0.95, 13],
  [-122.33, 47.6, 0.85, 10], [-104.99, 39.74, 0.75, 10], [-112.07, 33.45, 0.85, 11], [-99.13, 19.43, 0.95, 13],
  [-103.3, 20.67, 0.75, 9], [-100.3, 25.68, 0.75, 9], [-123.12, 49.28, 0.75, 9],
  // South America
  [-46.63, -23.55, 1.0, 15], [-43.17, -22.9, 0.9, 12], [-58.38, -34.6, 0.95, 13], [-70.66, -33.45, 0.8, 10],
  [-77.04, -12.04, 0.75, 9], [-74.07, 4.71, 0.8, 10], [-66.9, 10.48, 0.75, 9], [-38.5, -12.97, 0.7, 9],
  // Africa & Middle East
  [31.23, 30.04, 1.0, 14], [32.6, 25.7, 0.7, 8], [35.5, 33.89, 0.8, 9], [34.8, 32.08, 0.85, 9],
  [46.7, 24.71, 0.85, 11], [55.27, 25.2, 0.95, 11], [51.4, 35.69, 0.9, 12], [44.36, 33.3, 0.8, 10],
  [28.04, -26.2, 0.9, 12], [18.42, -33.92, 0.75, 9], [3.38, 6.52, 0.85, 10], [-7.59, 33.57, 0.75, 9],
  [3.05, 36.75, 0.75, 9], [36.82, -1.29, 0.65, 8], [38.75, 9.0, 0.6, 8],
  // South & East Asia
  [77.2, 28.61, 1.0, 17], [72.88, 19.07, 1.0, 15], [88.36, 22.57, 0.95, 14], [77.59, 12.97, 0.9, 13],
  [80.27, 13.08, 0.85, 11], [78.48, 17.38, 0.85, 11], [67.0, 24.86, 0.85, 11], [74.35, 31.52, 0.9, 12],
  [90.4, 23.8, 0.85, 11], [116.4, 39.9, 1.0, 17], [121.47, 31.23, 1.0, 18], [113.26, 23.13, 1.0, 16],
  [114.17, 22.32, 0.95, 12], [104.06, 30.67, 0.9, 13], [114.3, 30.59, 0.9, 13], [123.4, 41.8, 0.85, 12],
  [139.69, 35.69, 1.0, 16], [135.5, 34.69, 0.95, 13], [126.98, 37.57, 1.0, 13], [121.56, 25.03, 0.9, 10],
  [100.5, 13.75, 0.9, 12], [103.82, 1.35, 0.9, 10], [106.85, -6.2, 0.9, 12], [120.98, 14.6, 0.85, 10],
  [106.7, 10.82, 0.8, 10], [105.85, 21.03, 0.8, 10],
  // Oceania
  [151.21, -33.87, 0.9, 11], [144.96, -37.81, 0.85, 10], [153.02, -27.47, 0.75, 9],
  [115.86, -31.95, 0.7, 8], [174.76, -36.85, 0.7, 8],
];

// Desert ellipses [lonCenter, latCenter, radiusLon, radiusLat, strength]
const DESERT_REGIONS: Array<[number, number, number, number, number]> = [
  [14, 23, 32, 11, 1.0], // Sahara
  [46, 23, 14, 10, 0.95], // Arabian Peninsula
  [60, 34, 16, 10, 0.75], // Iran / Central Asia
  [98, 41, 18, 7, 0.72], // Gobi / Taklamakan
  [133, -24, 17, 10, 0.92], // Australian Outback
  [-110, 31, 11, 9, 0.75], // Sonoran / Mojave
  [-70, -23, 4.5, 11, 0.8], // Atacama
  [19, -24, 7, 7, 0.7], // Kalahari / Namib
  [-69, -43, 5, 8, 0.55], // Patagonia
];

let cachedLandRings: Array<Array<[number, number]>> | null = null;
let cachedCanvases: {
  dayCanvas: HTMLCanvasElement;
  nightCanvas: HTMLCanvasElement;
  specCanvas: HTMLCanvasElement;
  cloudCanvas: HTMLCanvasElement;
} | null = null;

export function getLandRings(): Array<Array<[number, number]>> {
  if (!cachedLandRings) {
    cachedLandRings = extractLandRings();
  }
  return cachedLandRings;
}

function createFlatNormalTexture(): THREE.DataTexture {
  const data = new Uint8Array([128, 128, 255, 255]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createEarthTextures(maxAnisotropy = 16): EarthTextureBundle {
  const rings = getLandRings();

  if (!cachedCanvases) {
    cachedCanvases = synthesizeEarthCanvases(rings);
  }
  const { dayCanvas, nightCanvas, specCanvas, cloudCanvas } = cachedCanvases;

  const aniso = Math.max(4, Math.min(16, maxAnisotropy));

  const makeFallbackTex = (canvas: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = aniso;
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  // Instant 0ms offline-safe fallback maps
  const fallbackDay = makeFallbackTex(dayCanvas, true);
  const fallbackNight = makeFallbackTex(nightCanvas, true);
  const fallbackSpec = makeFallbackTex(specCanvas, false);
  const fallbackClouds = makeFallbackTex(cloudCanvas, true);
  const fallbackNormal = createFlatNormalTexture();

  const bundle: EarthTextureBundle = {
    dayMap: fallbackDay,
    nightMap: fallbackNight,
    specularMap: fallbackSpec,
    normalMap: fallbackNormal,
    cloudsMap: fallbackClouds,
    landPaths: rings,
    applyToMaterials: () => {},
    dispose: () => {},
  };

  const extraLoadedTextures: THREE.Texture[] = [];
  let boundEarthMat: THREE.ShaderMaterial | null = null;
  let boundCloudsMat: THREE.ShaderMaterial | null = null;
  let isDisposed = false;
  let nasaNormalLoaded = false;

  const baseUrl = import.meta.env.BASE_URL || './';
  const loader = new THREE.TextureLoader();

  const configureTex = (tex: THREE.Texture, isColor: boolean) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = aniso;
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.needsUpdate = true;
  };

  const syncUniforms = () => {
    if (isDisposed) return;
    if (boundEarthMat) {
      boundEarthMat.uniforms.uDayMap.value = bundle.dayMap;
      boundEarthMat.uniforms.uNightMap.value = bundle.nightMap;
      boundEarthMat.uniforms.uSpecMap.value = bundle.specularMap;
      boundEarthMat.uniforms.uNormalMap.value = bundle.normalMap;
      boundEarthMat.uniforms.uCloudsMap.value = bundle.cloudsMap;
      boundEarthMat.uniforms.uNormalScale.value = nasaNormalLoaded ? 1.45 : 0.0;
      boundEarthMat.uniforms.uCloudUseLuma.value = 0.0;
    }
    if (boundCloudsMat) {
      boundCloudsMat.uniforms.uCloudsMap.value = bundle.cloudsMap;
      boundCloudsMat.uniforms.uCloudUseLuma.value = 0.0;
    }
  };

  bundle.applyToMaterials = (earthMat, cloudsMat) => {
    boundEarthMat = earthMat;
    boundCloudsMat = cloudsMat;
    syncUniforms();
  };

  // Progressively swap in bundled NASA Blue Marble, SRTM Normal, Specular, Black Marble Lights, & Satellite Clouds
  const loadMap = (
    filename: string,
    isColor: boolean,
    onReady: (tex: THREE.Texture) => void,
  ) => {
    loader.load(
      `${baseUrl}textures/${filename}`,
      (tex) => {
        if (isDisposed) {
          tex.dispose();
          return;
        }
        configureTex(tex, isColor);
        extraLoadedTextures.push(tex);
        onReady(tex);
        syncUniforms();
      },
      undefined,
      () => {
        // Silently keep offline procedural canvas fallback if asset unavailable
      },
    );
  };

  loadMap('earth-day.jpg', true, (t) => {
    bundle.dayMap = t;
  });
  loadMap('earth-normal.jpg', false, (t) => {
    bundle.normalMap = t;
    nasaNormalLoaded = true;
  });
  loadMap('earth-specular.jpg', false, (t) => {
    bundle.specularMap = t;
  });
  loadMap('earth-lights.png', true, (t) => {
    bundle.nightMap = t;
  });
  loadMap('earth-clouds.png', false, (t) => {
    bundle.cloudsMap = t;
  });

  bundle.dispose = () => {
    isDisposed = true;
    fallbackDay.dispose();
    fallbackNight.dispose();
    fallbackSpec.dispose();
    fallbackClouds.dispose();
    fallbackNormal.dispose();
    for (const t of extraLoadedTextures) t.dispose();
  };

  return bundle;
}

function synthesizeEarthCanvases(rings: Array<Array<[number, number]>>) {
  const W = 2048;
  const H = 1024;

  // 1) Render crisp land mask canvas (white land on black ocean)
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = W;
  maskCanvas.height = H;
  const maskCtx = maskCanvas.getContext('2d')!;
  maskCtx.fillStyle = '#000000';
  maskCtx.fillRect(0, 0, W, H);
  maskCtx.fillStyle = '#ffffff';
  drawLandPolygons(maskCtx, rings, W, H);
  maskCtx.fill('evenodd');

  // 2) Render soft blurred land mask for turquoise coastal continental shelves
  const shelfCanvas = document.createElement('canvas');
  shelfCanvas.width = W / 2;
  shelfCanvas.height = H / 2;
  const shelfCtx = shelfCanvas.getContext('2d')!;
  shelfCtx.filter = 'blur(7px)';
  shelfCtx.drawImage(maskCanvas, 0, 0, shelfCanvas.width, shelfCanvas.height);

  // 3) Day Albedo & Specular canvases synthesized pixel-wise for rich natural detail
  const dayCanvas = document.createElement('canvas');
  dayCanvas.width = W;
  dayCanvas.height = H;
  const dayCtx = dayCanvas.getContext('2d')!;
  const dayImg = dayCtx.createImageData(W, H);

  const specCanvas = document.createElement('canvas');
  specCanvas.width = W;
  specCanvas.height = H;
  const specCtx = specCanvas.getContext('2d')!;
  const specImg = specCtx.createImageData(W, H);

  const maskData = maskCtx.getImageData(0, 0, W, H).data;
  const shelfData = shelfCtx.getImageData(0, 0, shelfCanvas.width, shelfCanvas.height).data;
  const dPixels = dayImg.data;
  const sPixels = specImg.data;

  for (let y = 0; y < H; y++) {
    const ny = y / H;
    const lat = 90 - ny * 180; // +90 (top) to -90 (bottom)
    const absLat = Math.abs(lat);
    const sy = Math.min(shelfCanvas.height - 1, y >> 1);

    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      const landAlpha = maskData[idx] / 255;
      const nx = x / W;
      const lon = nx * 360 - 180;

      // Multi-scale coherent noise
      const nLow = fbmPeriodic(nx, ny, 8, 4, 3);
      const nMid = fbmPeriodic(nx, ny, 24, 12, 3);
      const nHi = smoothNoise(nx * 96, ny * 48, 96);

      // Ocean color (deep bathymetry + coastal turquoise shelf)
      const sIdx = (sy * shelfCanvas.width + (x >> 1)) * 4;
      const shelfFactor = shelfData[sIdx] / 255;
      const oceanDepthNoise = (nLow - 0.5) * 14 + (nMid - 0.5) * 6;
      const latCool = Math.max(0, (absLat - 55) / 35);

      let oR = 8 + shelfFactor * 22 + oceanDepthNoise * 0.35 + latCool * 12;
      let oG = 34 + shelfFactor * 62 + oceanDepthNoise * 0.6 + latCool * 14;
      let oB = 74 + shelfFactor * 66 + oceanDepthNoise * 0.9 + latCool * 18;

      // Polar sea ice hint right around poles
      const arcticSeaIce = lat > 82 + (nLow - 0.5) * 4 ? (lat - 82) / 8 : 0;
      if (arcticSeaIce > 0) {
        const t = Math.min(1, arcticSeaIce);
        oR = oR * (1 - t) + 205 * t;
        oG = oG * (1 - t) + 220 * t;
        oB = oB * (1 - t) + 234 * t;
      }

      if (landAlpha < 0.02) {
        dPixels[idx] = Math.max(0, Math.min(255, oR));
        dPixels[idx + 1] = Math.max(0, Math.min(255, oG));
        dPixels[idx + 2] = Math.max(0, Math.min(255, oB));
        dPixels[idx + 3] = 255;

        const oceanSpec = arcticSeaIce > 0.4 ? 40 : 215;
        sPixels[idx] = oceanSpec;
        sPixels[idx + 1] = oceanSpec;
        sPixels[idx + 2] = oceanSpec;
        sPixels[idx + 3] = 255;
        continue;
      }

      // Compute land biome colors
      // 1) Ice sheets (Antarctica + Greenland + extreme northern islands)
      const inGreenland = lat > 60 && lat < 84 && lon > -62 && lon < -15;
      let iceWeight = 0;
      if (lat < -62) {
        iceWeight = Math.min(1, (-62 - lat) / 6 + 0.55);
      } else if (inGreenland) {
        iceWeight = Math.min(1, 0.55 + (lat - 60) / 14 + (nLow - 0.4) * 0.4);
      } else if (lat > 74) {
        iceWeight = Math.min(1, (lat - 74) / 10);
      }

      // 2) Desert factor from realistic arid regions
      let desertWeight = 0;
      for (let i = 0; i < DESERT_REGIONS.length; i++) {
        const [dLon, dLat, rLon, rLat, str] = DESERT_REGIONS[i];
        const dx = (lon - dLon) / rLon;
        const dy = (lat - dLat) / rLat;
        const dist2 = dx * dx + dy * dy;
        if (dist2 < 1.8) {
          const w = Math.exp(-dist2 * 1.45) * str;
          if (w > desertWeight) desertWeight = w;
        }
      }
      desertWeight = Math.max(0, Math.min(1, desertWeight + (nLow - 0.5) * 0.25));

      // 3) Vegetation base by latitude (tropical rainforest -> temperate forest -> boreal -> tundra)
      const tropical = Math.exp(-Math.pow(absLat / 16, 2));
      const boreal = Math.exp(-Math.pow((absLat - 58) / 12, 2));
      const tundra = Math.max(0, Math.min(1, (absLat - 65) / 12));

      let lR = 54 - tropical * 20 - boreal * 14 + tundra * 52;
      let lG = 104 - tropical * 10 - boreal * 24 + tundra * 12;
      let lB = 56 - tropical * 16 - boreal * 10 + tundra * 36;

      // Mix in arid savanna/desert tones
      const sandR = 194 + (nMid - 0.5) * 28;
      const sandG = 160 + (nMid - 0.5) * 24;
      const sandB = 112 + (nMid - 0.5) * 20;
      lR = lR * (1 - desertWeight) + sandR * desertWeight;
      lG = lG * (1 - desertWeight) + sandG * desertWeight;
      lB = lB * (1 - desertWeight) + sandB * desertWeight;

      // Terrain elevation relief & subtle mountain highlights
      const relief = (nMid - 0.48) * 34 + (nHi - 0.5) * 14;
      const mountainRidge = nMid > 0.67 ? (nMid - 0.67) * 2.4 : 0;
      lR += relief + mountainRidge * 65;
      lG += relief * 0.95 + mountainRidge * 62;
      lB += relief * 0.8 + mountainRidge * 58;

      // Mix polar ice sheets
      if (iceWeight > 0) {
        const iw = Math.min(1, iceWeight);
        const iceShade = 228 + (nMid - 0.5) * 18;
        lR = lR * (1 - iw) + (iceShade - 6) * iw;
        lG = lG * (1 - iw) + (iceShade + 2) * iw;
        lB = lB * (1 - iw) + (iceShade + 12) * iw;
      }

      // Blend coastline antialiasing smoothly with ocean
      const r = oR * (1 - landAlpha) + lR * landAlpha;
      const g = oG * (1 - landAlpha) + lG * landAlpha;
      const b = oB * (1 - landAlpha) + lB * landAlpha;

      dPixels[idx] = Math.max(0, Math.min(255, r));
      dPixels[idx + 1] = Math.max(0, Math.min(255, g));
      dPixels[idx + 2] = Math.max(0, Math.min(255, b));
      dPixels[idx + 3] = 255;

      const landSpec = iceWeight > 0.5 ? 55 : 14;
      const sp = 215 * (1 - landAlpha) + landSpec * landAlpha;
      sPixels[idx] = sp;
      sPixels[idx + 1] = sp;
      sPixels[idx + 2] = sp;
      sPixels[idx + 3] = 255;
    }
  }

  dayCtx.putImageData(dayImg, 0, 0);
  specCtx.putImageData(specImg, 0, 0);

  // Subtle crisp coastline stroke so continents pop cleanly even from orbital overview
  dayCtx.strokeStyle = 'rgba(180, 224, 245, 0.22)';
  dayCtx.lineWidth = 1.0;
  drawLandPolygons(dayCtx, rings, W, H);
  dayCtx.stroke();

  // 4) Night City Lights texture (masked strictly to land!)
  const nightCanvas = document.createElement('canvas');
  nightCanvas.width = W;
  nightCanvas.height = H;
  const nightCtx = nightCanvas.getContext('2d')!;
  nightCtx.fillStyle = '#000000';
  nightCtx.fillRect(0, 0, W, H);

  // Draw glowing urban hubs
  for (let i = 0; i < CITY_CLUSTERS.length; i++) {
    const [lon, lat, intensity, rad] = CITY_CLUSTERS[i];
    const cx = ((lon + 180) / 360) * W;
    const cy = ((90 - lat) / 180) * H;

    const grad = nightCtx.createRadialGradient(cx, cy, 0.5, cx, cy, rad * 1.45);
    grad.addColorStop(0, `rgba(255, 228, 155, ${intensity * 0.95})`);
    grad.addColorStop(0.35, `rgba(255, 178, 72, ${intensity * 0.55})`);
    grad.addColorStop(1, 'rgba(255, 130, 30, 0)');
    nightCtx.fillStyle = grad;
    nightCtx.beginPath();
    nightCtx.arc(cx, cy, rad * 1.45, 0, Math.PI * 2);
    nightCtx.fill();

    // Fine urban sprawl speckles around each hub
    const dots = Math.round(intensity * 22);
    for (let k = 0; k < dots; k++) {
      const a = hash2(i * 19.3 + k, k * 7.1) * Math.PI * 2;
      const rDist = Math.pow(hash2(k * 13.7, i * 3.9), 0.7) * rad * 1.8;
      const px = cx + Math.cos(a) * rDist;
      const py = cy + Math.sin(a) * rDist * 0.78;
      const br = 0.35 + hash2(px, py) * 0.65;
      nightCtx.fillStyle = `rgba(255, 206, 118, ${br * intensity})`;
      nightCtx.fillRect(px, py, 1.8, 1.8);
    }
  }

  // Mask city lights cleanly onto land polygons so lights never spill into oceans
  nightCtx.globalCompositeOperation = 'destination-in';
  nightCtx.drawImage(maskCanvas, 0, 0);
  nightCtx.globalCompositeOperation = 'source-over';

  // 5) Procedural Dynamic Cloud Layer
  const cloudW = 1024;
  const cloudH = 512;
  const cloudCanvas = document.createElement('canvas');
  cloudCanvas.width = cloudW;
  cloudCanvas.height = cloudH;
  const cloudCtx = cloudCanvas.getContext('2d')!;
  const cloudImg = cloudCtx.createImageData(cloudW, cloudH);
  const cPixels = cloudImg.data;

  for (let y = 0; y < cloudH; y++) {
    const ny = y / cloudH;
    const latRad = (0.5 - ny) * Math.PI;
    // Cloud bands stronger around ITCZ (equator) and mid-latitude storm tracks (~50°)
    const bandBoost =
      0.12 * Math.exp(-Math.pow(latRad / 0.18, 2)) +
      0.1 * Math.exp(-Math.pow((Math.abs(latRad) - 0.85) / 0.25, 2));

    for (let x = 0; x < cloudW; x++) {
      const nx = x / cloudW;
      // Slight domain warp for realistic swirling trade-wind streaks
      const warpX = nx + (fbmPeriodic(nx, ny, 4, 2, 2) - 0.5) * 0.08;
      const warpY = ny + (fbmPeriodic(nx + 0.37, ny + 0.19, 6, 3, 2) - 0.5) * 0.06;
      const n = fbmPeriodic((warpX + 1) % 1, Math.max(0, Math.min(1, warpY)), 10, 6, 4) + bandBoost;
      const alpha = Math.max(0, Math.min(1, (n - 0.55) * 3.1));
      const idx = (y * cloudW + x) * 4;
      cPixels[idx] = 248;
      cPixels[idx + 1] = 252;
      cPixels[idx + 2] = 255;
      cPixels[idx + 3] = Math.round(alpha * 185);
    }
  }
  cloudCtx.putImageData(cloudImg, 0, 0);

  return { dayCanvas, nightCanvas, specCanvas, cloudCanvas };
}
