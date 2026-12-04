import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  DECEMBER_SOLSTICE_DOY,
  DEG2RAD,
  JUNE_SOLSTICE_DOY,
  MARCH_EQUINOX_DOY,
  altAzToSkyVec3,
  computeDailySunPath,
  computeSolarAnalemma,
  type LocalSolarState,
  type OrbitalState,
} from '../astronomy/engine';
import { createSunCoronaTexture } from './earthShader';
import type { Language } from '../i18n/translations';

export interface SkyDomeOptions {
  showSeasonalArcs: boolean;
  showAnalemma: boolean;
  showBelowHorizon: boolean;
}

export type SkyCameraPreset = 'dome' | 'terrace';

const DOME_RADIUS = 10.0;
const GROUND_RADIUS = 9.9;
const GNOMON_HEIGHT = 2.1;

/**
 * Physically-inspired atmospheric sky dome GLSL shader:
 * - Rayleigh + Mie optical depth scattering driven by real solar elevation & azimuth
 * - Dual-layer perspective-foreshortened volumetric FBM clouds (cumulus + high cirrus)
 *   with directional self-shadowing, Mie silver lining, & golden-hour underside glow
 * - Limb-darkened radiant solar disc + atmospheric reddening near the horizon
 * - Belt of Venus anti-solar twilight arch
 * - Multi-temperature twinkling starfield & tilted Milky Way galactic band rotating with sidereal time
 */
export function createPhotorealisticSkyMaterial(transparent = true): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0, 0.5, 0.86) },
      uSunAlt: { value: 30.0 },
      uStarRot: { value: new THREE.Matrix3() },
      uTime: { value: 0.0 },
      uOpacityBoost: { value: 0.0 },
    },
    side: THREE.BackSide,
    transparent,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vLocalDir;
      void main() {
        vLocalDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform float uSunAlt;
      uniform mat3 uStarRot;
      uniform float uTime;
      uniform float uOpacityBoost;
      varying vec3 vLocalDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      float hash31(vec3 p) {
        p = fract(p * vec3(443.897, 441.423, 437.195));
        p += dot(p, p.yzx + 19.19);
        return fract((p.x + p.y) * p.z);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float amp = 0.52;
        mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
        for (int i = 0; i < 5; i++) {
          v += amp * noise2(p);
          p = rot * p * 2.04 + vec2(17.1, 31.7);
          amp *= 0.5;
        }
        return v;
      }

      float cloudDensity(vec2 uv, float t) {
        vec2 drift1 = vec2(t * 0.011, t * 0.004);
        vec2 drift2 = vec2(-t * 0.007, t * 0.008);
        float base = fbm(uv * 1.15 + drift1);
        float detail = fbm(uv * 2.65 + drift2);
        float cumulus = smoothstep(0.49, 0.84, base * 0.76 + detail * 0.28);
        // High wispy sheared cirrus layer
        vec2 cirrusUv = vec2(uv.x * 1.9 + uv.y * 0.6, uv.y * 0.7) + vec2(t * 0.016, 0.0);
        float cirrus = smoothstep(0.62, 0.90, fbm(cirrusUv * 1.6)) * 0.36;
        return clamp(cumulus * 0.86 + cirrus, 0.0, 1.0);
      }

      // Tangent-projected, continuous-derivative anti-aliased pinpoint star layer (zero cell-edge artifacts!)
      vec3 starLayer(vec3 dir, float scale, float density, float t) {
        vec3 sp = dir * scale;
        float cellPx = clamp(length(fwidth(sp)), 0.005, 0.055);
        vec3 id = floor(sp);
        vec3 f = fract(sp) - 0.5;
        float rnd = hash31(id);
        if (rnd < density) return vec3(0.0);
        vec3 offset = (vec3(
          hash31(id + 11.3),
          hash31(id + 27.9),
          hash31(id + 43.1)
        ) - 0.5) * 0.42;
        vec3 diff = f - offset;
        diff -= dir * dot(diff, dir);
        float d = length(diff);
        float rCore = max(mix(0.025, 0.058, pow(fract(rnd * 97.3), 2.0)), cellPx * 1.1);
        float core = exp(-pow(d / rCore, 2.0) * 3.2);
        float halo = exp(-d / (rCore * 2.2)) * 0.22;
        float edgeMask = 1.0 - smoothstep(0.12, 0.24, d);
        float twinkle = 0.86 + 0.14 * sin(t * 2.6 + rnd * 120.0);
        float temp = fract(rnd * 41.7);
        vec3 starCol = mix(vec3(0.72, 0.84, 1.0), vec3(1.0, 0.96, 0.88), smoothstep(0.12, 0.72, temp));
        starCol = mix(starCol, vec3(1.0, 0.72, 0.50), smoothstep(0.82, 0.99, temp));
        vec3 finalCol = mix(starCol, vec3(1.0), clamp(core * 0.75, 0.0, 1.0));
        float lum = mix(0.32, 1.35, pow(fract(rnd * 53.7), 2.2));
        return finalCol * (core * 1.2 + halo) * edgeMask * lum * twinkle;
      }

      void main() {
        vec3 dir = normalize(vLocalDir);
        vec3 sunDir = normalize(uSunDir);

        // Below horizon: subtle obsidian cutaway bowl so under-horizon Sun path remains legible
        if (dir.y < -0.008) {
          float depthFade = smoothstep(-0.008, -0.75, dir.y);
          vec3 subCol = mix(vec3(0.04, 0.045, 0.058), vec3(0.015, 0.016, 0.02), depthFade);
          gl_FragColor = vec4(subCol, ${transparent ? '0.22' : '1.0'});
          return;
        }

        float elev = clamp(dir.y, 0.0, 1.0);
        float sunCos = max(dot(dir, sunDir), 0.0);

        // Smooth physical atmospheric regime weights
        float dayT = smoothstep(-3.0, 15.0, uSunAlt);
        float highDayT = smoothstep(10.0, 42.0, uSunAlt);
        float goldenT = exp(-pow((uSunAlt - 2.2) / 8.5, 2.0));
        float twilightT = exp(-pow((uSunAlt + 2.8) / 7.2, 2.0));
        float nightT = smoothstep(0.0, -13.0, uSunAlt);

        // 1) Physically-inspired Rayleigh Zenith -> Horizon sky palette
        vec3 nightZenith = vec3(0.012, 0.017, 0.036);
        vec3 twilightZenith = vec3(0.055, 0.095, 0.22);
        vec3 dayZenith = mix(vec3(0.10, 0.28, 0.62), vec3(0.075, 0.24, 0.58), highDayT);

        vec3 zenithCol = mix(nightZenith, dayZenith, dayT);
        zenithCol = mix(zenithCol, twilightZenith, twilightT * 0.72);

        vec3 nightHorizon = vec3(0.032, 0.042, 0.072);
        vec3 twilightHorizon = vec3(0.76, 0.34, 0.21);
        vec3 goldenHorizon = vec3(0.92, 0.58, 0.32);
        vec3 dayHorizon = mix(vec3(0.62, 0.77, 0.90), vec3(0.54, 0.73, 0.90), highDayT);

        vec3 horizonCol = mix(nightHorizon, dayHorizon, dayT);
        horizonCol = mix(horizonCol, goldenHorizon, goldenT * 0.52);
        horizonCol = mix(horizonCol, twilightHorizon, twilightT * 0.85);

        // Optical airmass horizon brightening
        float horizonCurve = pow(1.0 - elev, 2.65);
        vec3 sky = mix(zenithCol, horizonCol, horizonCurve);

        // Azimuthal warm horizon sunset/sunrise band concentrated toward the Sun
        vec2 dirXZ = normalize(dir.xz + vec2(1e-5));
        vec2 sunXZ = normalize(sunDir.xz + vec2(1e-5));
        float sunAzMatch = max(dot(dirXZ, sunXZ), 0.0);
        float sunsetGlowBand = pow(sunAzMatch, 2.4) * pow(1.0 - elev, 4.2);
        sky += vec3(0.98, 0.44, 0.16) * sunsetGlowBand * (goldenT * 0.58 + twilightT * 0.62);

        // Belt of Venus (delicate rose-violet anti-solar band opposite the Sun at twilight)
        float antiSun = max(dot(dir, -sunDir), 0.0);
        sky += vec3(0.56, 0.27, 0.44) * pow(antiSun, 2.2) * pow(1.0 - elev, 3.0) * twilightT * 0.42;

        // Forward Mie scattering halo around the Sun
        float sunVisible = smoothstep(-7.0, 2.0, uSunAlt);
        vec3 mieCol = mix(vec3(1.0, 0.46, 0.18), vec3(1.0, 0.96, 0.88), smoothstep(-1.0, 18.0, uSunAlt));
        sky += mieCol * pow(sunCos, 7.0) * (0.22 * dayT + 0.55 * goldenT + 0.26 * twilightT) * sunVisible;
        sky += vec3(1.0, 0.95, 0.84) * pow(sunCos, 46.0) * (0.48 * dayT + 0.62 * goldenT) * sunVisible;

        // 2) Photographic night starfield + tilted Milky Way galactic dust lane
        if (nightT > 0.01) {
          vec3 cDir = normalize(uStarRot * dir);
          float horizonExt = smoothstep(0.015, 0.20, elev);

          // Rich tilted Milky Way galactic band with dark cosmic dust rifts
          vec3 galPole = normalize(vec3(0.45, 0.48, 0.75));
          float galLat = abs(dot(cDir, galPole));
          float galBand = exp(-galLat * 6.5);
          float galCore = exp(-galLat * 14.5);
          float galRift = fbm(cDir.xy * 4.8 + cDir.zz * 3.4);
          float darkDust = smoothstep(0.34, 0.70, fbm(cDir.xz * 7.8 + 4.1));
          vec3 milkyWay =
            (vec3(0.24, 0.30, 0.44) * galBand + vec3(0.42, 0.36, 0.30) * galCore * 0.52) *
            galRift * (1.0 - darkDust * 0.76) * 0.36;

          vec3 stars =
            starLayer(cDir, 62.0, 0.964, uTime) * 1.05 +
            starLayer(normalize(cDir + vec3(0.19, -0.31, 0.27)), 118.0, 0.970, uTime * 1.15) * 0.65 +
            starLayer(normalize(cDir + vec3(-0.41, 0.23, 0.13)), 205.0, 0.978, uTime * 0.85) * 0.36;

          sky += (stars * 0.92 + milkyWay) * nightT * horizonExt;
        }

        // 3) Perspective-foreshortened volumetric drifting clouds with directional sun lighting
        if (elev > 0.015) {
          vec2 cloudUv = dir.xz / (elev + 0.20);
          float c = cloudDensity(cloudUv, uTime);
          // Fade naturally into horizon mist so zero seams occur at horizon
          float cMask = c * smoothstep(0.018, 0.26, elev) * (1.0 - nightT * 0.58);

          if (cMask > 0.004) {
            // Sample density slightly toward the Sun for realistic directional cloud self-shadowing
            vec2 sunStep = sunDir.xz / max(abs(sunDir.y) + 0.35, 0.35);
            float cLitSample = cloudDensity(cloudUv + normalize(sunStep + vec2(1e-5)) * 0.09, uTime);
            float litFactor = clamp(0.62 + (c - cLitSample) * 1.9 + sunCos * 0.35, 0.08, 1.0);

            // Cloud albedo responds physically to Sun elevation (white/silver day -> coral/gold sunset -> indigo dusk)
            vec3 cloudBrightDay = vec3(0.97, 0.98, 1.0);
            vec3 cloudShadeDay = vec3(0.56, 0.66, 0.78);
            vec3 cloudBrightSunset = vec3(1.0, 0.66, 0.42);
            vec3 cloudShadeSunset = vec3(0.32, 0.26, 0.38);
            vec3 cloudNight = vec3(0.05, 0.065, 0.095);

            float sunsetWeight = clamp(goldenT * 0.85 + twilightT * 0.95, 0.0, 1.0);
            vec3 cBright = mix(cloudNight, mix(cloudBrightDay, cloudBrightSunset, sunsetWeight), max(dayT, sunsetWeight * 0.85));
            vec3 cShade = mix(cloudNight * 0.65, mix(cloudShadeDay, cloudShadeSunset, sunsetWeight), max(dayT, sunsetWeight * 0.75));

            vec3 cloudCol = mix(cShade, cBright, litFactor);
            // Mie forward-scattered silver/gold lining right around the Sun
            float silverLining = pow(sunCos, 10.0) * (1.0 - c * 0.55) * sunVisible;
            cloudCol += mieCol * silverLining * 0.78;

            // Blend cloud into aerial horizon haze
            float aerialFade = pow(1.0 - elev, 3.2) * 0.52;
            cloudCol = mix(cloudCol, horizonCol, aerialFade);
            sky = mix(sky, cloudCol, clamp(cMask * 0.88, 0.0, 0.92));
          }
        }

        // 4) Crisp radiant solar disc embedded directly in the sky for natural optical brilliance
        if (uSunAlt > -1.0) {
          float sunDisc = smoothstep(0.99925, 0.99968, sunCos);
          float sunCoreGlow = pow(sunCos, 240.0);
          vec3 discCol = mix(vec3(1.0, 0.58, 0.25), vec3(1.0, 0.98, 0.93), smoothstep(0.0, 16.0, uSunAlt));
          sky += discCol * (sunDisc * 2.4 + sunCoreGlow * 0.95) * smoothstep(-0.9, 1.2, uSunAlt);
        }

        float baseAlpha = ${transparent ? 'mix(0.93, 0.88, nightT * 0.35)' : '1.0'};
        float finalAlpha = clamp(baseAlpha + uOpacityBoost, 0.0, 1.0);
        gl_FragColor = vec4(sky, finalAlpha);
      }
    `,
  });
}

/**
 * High-resolution 1024x1024 procedural PBR texture suite for the architectural observatory terrace:
 * - Inner circular honed dark basalt stone plaza with mortar joints & inlaid brushed champagne-brass compass rings
 * - Outer organic natural meadow / hillside terrain transitioning seamlessly into the distant mountains
 */
function createArchitecturalTerraceTextures(): {
  albedoMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 1024;
  const half = size / 2;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const actx = albedoCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d')!;

  // Deterministic pseudo-random helper for crisp organic stone & grass micro-grain
  const hash = (x: number, y: number) => {
    const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return n - Math.floor(n);
  };

  // 1) Base outer natural hillside meadow (dark olive/alpine moss tones that respond realistically to daylight)
  const meadowGrad = actx.createRadialGradient(half, half, half * 0.44, half, half, half);
  meadowGrad.addColorStop(0, '#3a4635');
  meadowGrad.addColorStop(0.32, '#2f3d2d');
  meadowGrad.addColorStop(0.72, '#233025');
  meadowGrad.addColorStop(1.0, '#18211b');
  actx.fillStyle = meadowGrad;
  actx.fillRect(0, 0, size, size);

  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  // Outer meadow is natural matte roughness (~0.94 -> 240)
  rctx.fillStyle = '#f0f0f0';
  rctx.fillRect(0, 0, size, size);

  // Organic botanical / soil mottling across the meadow ring
  for (let i = 0; i < 4200; i++) {
    const a = hash(i, 1.3) * Math.PI * 2;
    const rad = half * (0.47 + hash(i, 2.7) * 0.52);
    const x = half + Math.cos(a) * rad;
    const y = half + Math.sin(a) * rad;
    const r = 3 + hash(i, 4.1) * 14;
    const v = hash(i, 7.9);
    actx.fillStyle =
      v > 0.62
        ? 'rgba(72, 90, 58, 0.14)'
        : v > 0.3
          ? 'rgba(30, 44, 28, 0.16)'
          : 'rgba(66, 62, 48, 0.12)';
    actx.beginPath();
    actx.arc(x, y, r, 0, Math.PI * 2);
    actx.fill();

    const bv = Math.round(112 + v * 36);
    bctx.fillStyle = `rgba(${bv},${bv},${bv},0.35)`;
    bctx.beginPath();
    bctx.arc(x, y, r * 0.75, 0, Math.PI * 2);
    bctx.fill();
  }

  // 2) Inner Architectural Honed Basalt Stone Sundial Plaza (radius = 49% of disc -> ~4.85 units)
  const plazaR = half * 0.49;
  const stoneGrad = actx.createRadialGradient(half, half, 14, half, half, plazaR);
  stoneGrad.addColorStop(0, '#3a3a3f');
  stoneGrad.addColorStop(0.55, '#2d2d32');
  stoneGrad.addColorStop(0.92, '#242428');
  stoneGrad.addColorStop(1.0, '#1b1b1f');

  actx.save();
  actx.beginPath();
  actx.arc(half, half, plazaR, 0, Math.PI * 2);
  actx.fillStyle = stoneGrad;
  actx.fill();
  actx.clip();

  // Architectural radial honed stone slab variations (concentric rings & staggered stone blocks)
  const ringRadii = [0.09, 0.17, 0.255, 0.34, 0.425, 0.49];
  for (let ri = 0; ri < ringRadii.length - 1; ri++) {
    const r0 = half * ringRadii[ri];
    const r1 = half * ringRadii[ri + 1];
    const blocks = 12 + ri * 6;
    for (let bi = 0; bi < blocks; bi++) {
      const a0 = (bi / blocks) * Math.PI * 2 + (ri % 2) * (Math.PI / blocks);
      const a1 = ((bi + 1) / blocks) * Math.PI * 2 + (ri % 2) * (Math.PI / blocks);
      const shade = (hash(ri * 31 + bi, 9.1) - 0.5) * 18;
      const c = Math.round(45 + shade);
      actx.fillStyle = `rgba(${c}, ${c}, ${c + 2}, 0.45)`;
      actx.beginPath();
      actx.arc(half, half, r1, a0, a1);
      actx.arc(half, half, r0, a1, a0, true);
      actx.closePath();
      actx.fill();
      // Fine architectural stone joint groove
      actx.strokeStyle = 'rgba(10, 10, 12, 0.55)';
      actx.lineWidth = 1.6;
      actx.stroke();
    }
  }

  // Fine mineral grain speckle across honed stone slabs
  for (let i = 0; i < 3200; i++) {
    const a = hash(i, 12.1) * Math.PI * 2;
    const rad = Math.sqrt(hash(i, 15.7)) * plazaR;
    const x = half + Math.cos(a) * rad;
    const y = half + Math.sin(a) * rad;
    const bright = hash(i, 19.3) > 0.5 ? 255 : 0;
    actx.fillStyle = `rgba(${bright},${bright},${bright},0.035)`;
    actx.fillRect(x, y, 2, 2);
  }
  actx.restore();

  // Honed basalt stone roughness (~0.60 -> 154) & stone joint grooves in bump map
  rctx.save();
  rctx.beginPath();
  rctx.arc(half, half, plazaR, 0, Math.PI * 2);
  rctx.fillStyle = '#9c9c9c';
  rctx.fill();
  rctx.restore();

  bctx.save();
  for (const frac of ringRadii) {
    bctx.strokeStyle = '#383838';
    bctx.lineWidth = 2.4;
    bctx.beginPath();
    bctx.arc(half, half, half * frac, 0, Math.PI * 2);
    bctx.stroke();
  }
  bctx.restore();

  // 3) Stone curb rim border around plaza
  actx.strokeStyle = '#52525b';
  actx.lineWidth = 6;
  actx.beginPath();
  actx.arc(half, half, plazaR, 0, Math.PI * 2);
  actx.stroke();

  // 4) Inlaid Brushed Champagne-Brass Sundial Rings, Cardinal Rays & Azimuth Ticks
  const drawBrassRing = (radiusPx: number, widthPx: number, alpha = 0.85) => {
    actx.strokeStyle = `rgba(212, 178, 122, ${alpha})`;
    actx.lineWidth = widthPx;
    actx.beginPath();
    actx.arc(half, half, radiusPx, 0, Math.PI * 2);
    actx.stroke();

    // Brass inlays are smooth metallic (~0.26 roughness -> #424242) so golden hour sunlight glints off them!
    rctx.strokeStyle = '#424242';
    rctx.lineWidth = widthPx + 1;
    rctx.beginPath();
    rctx.arc(half, half, radiusPx, 0, Math.PI * 2);
    rctx.stroke();

    bctx.strokeStyle = '#b4b4b4';
    bctx.lineWidth = widthPx;
    bctx.beginPath();
    bctx.arc(half, half, radiusPx, 0, Math.PI * 2);
    bctx.stroke();
  };

  drawBrassRing(half * 0.255, 2.2, 0.72);
  drawBrassRing(half * 0.476, 3.2, 0.9);
  drawBrassRing(half * 0.76, 1.8, 0.32);

  // Subtle architectural stone footpaths extending toward N / E / S / W
  actx.save();
  actx.translate(half, half);
  rctx.save();
  rctx.translate(half, half);
  for (let deg = 0; deg < 360; deg += 5) {
    const a = (deg * Math.PI) / 180;
    const isCard = deg % 90 === 0;
    const isMajor = deg % 15 === 0;
    const r0 = isCard ? half * 0.11 : isMajor ? half * 0.43 : half * 0.452;
    const r1 = isCard ? half * 0.96 : half * 0.474;

    actx.strokeStyle = isCard
      ? 'rgba(212, 178, 122, 0.58)'
      : isMajor
        ? 'rgba(212, 178, 122, 0.65)'
        : 'rgba(212, 178, 122, 0.28)';
    actx.lineWidth = isCard ? 2.4 : isMajor ? 1.8 : 1.0;
    actx.beginPath();
    actx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    actx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
    actx.stroke();

    if (isCard || isMajor) {
      rctx.strokeStyle = '#484848';
      rctx.lineWidth = isCard ? 3 : 2;
      rctx.beginPath();
      rctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      rctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
      rctx.stroke();
    }
  }
  actx.restore();
  rctx.restore();

  const albedoMap = new THREE.CanvasTexture(albedoCanvas);
  albedoMap.colorSpace = THREE.SRGBColorSpace;
  albedoMap.anisotropy = 16;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = 8;

  return { albedoMap, bumpMap, roughnessMap };
}

/**
 * 360° sculpted distant mountain & rolling hills horizon ring with custom aerial-perspective
 * sunlight & twilight haze GLSL shader so the horizon feels truly atmospheric and grounded!
 */
function buildHorizonMountainsRing(
  innerR: number,
  outerR: number,
  maxPeakH: number,
): { mesh: THREE.Mesh; material: THREE.ShaderMaterial } {
  const radialSegs = 220;
  const ringSteps = 5; // Smooth foothills -> mid slopes -> sharp mountain ridges -> outer taper
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Multi-harmonic organic mountain elevation profile around 360° (alpine range + valley vista!)
  const ridgeProfile = (theta: number) => {
    const broad =
      0.46 +
      0.32 * Math.sin(theta * 2.0 + 0.65) +
      0.24 * Math.cos(theta * 3.0 - 0.9) +
      0.16 * Math.sin(theta * 5.0 + 2.1);
    const crags =
      0.15 * Math.sin(theta * 9.0 + 1.4) +
      0.10 * Math.cos(theta * 15.0 - 0.4) +
      0.06 * Math.sin(theta * 23.0 + 3.1) +
      0.035 * Math.cos(theta * 37.0 + 0.8);
    // Keep a gentle lower valley notch toward South-East so low winter sunrise/sunset shines clearly over the ridge!
    const valley = 1.0 - 0.34 * Math.exp(-Math.pow(Math.sin((theta - 0.55) * 0.5), 2.0) * 6.0);
    return Math.max(0.08, (broad + crags) * valley) * maxPeakH;
  };

  for (let ri = 0; ri <= ringSteps; ri++) {
    const t = ri / ringSteps; // 0 = inner foothill on terrace, 0.72 = peak crest, 1.0 = outer rim edge
    const r = innerR + (outerR - innerR) * t;
    // Smooth architectural ridge cross-section rising organically to crest then dropping to outer rim
    const slopeEnvelope =
      t < 0.75 ? Math.pow(Math.sin((t / 0.75) * Math.PI * 0.5), 1.45) : Math.cos(((t - 0.75) / 0.25) * Math.PI * 0.5) * 0.92;

    for (let si = 0; si <= radialSegs; si++) {
      const u = si / radialSegs;
      const theta = u * Math.PI * 2;
      const h = ri === 0 || ri === ringSteps ? 0.0 : ridgeProfile(theta) * slopeEnvelope;
      positions.push(Math.cos(theta) * r, h, Math.sin(theta) * r);
      uvs.push(u, t);
    }
  }

  const stride = radialSegs + 1;
  for (let ri = 0; ri < ringSteps; ri++) {
    for (let si = 0; si < radialSegs; si++) {
      const a = ri * stride + si;
      const b = a + 1;
      const c = (ri + 1) * stride + si;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0, 0.5, 0.86) },
      uSunAlt: { value: 30.0 },
      uMaxPeakH: { value: maxPeakH },
    },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vNormal = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform float uSunAlt;
      uniform float uMaxPeakH;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      void main() {
        vec3 N = normalize(vNormal);
        vec3 L = normalize(uSunDir);
        float elevFrac = clamp(vWorldPos.y / max(uMaxPeakH, 0.01), 0.0, 1.0);

        float dayT = smoothstep(-3.0, 15.0, uSunAlt);
        float goldenT = exp(-pow((uSunAlt - 2.2) / 8.5, 2.0));
        float twilightT = exp(-pow((uSunAlt + 2.8) / 7.2, 2.0));

        // Base natural pine-foothill -> weathered alpine stone gradient
        vec3 forestCol = vec3(0.11, 0.16, 0.12);
        vec3 rockCol = vec3(0.24, 0.25, 0.27);
        vec3 baseCol = mix(forestCol, rockCol, smoothstep(0.22, 0.82, elevFrac));

        // Real directional mountain slope shading
        float ndotl = max(dot(N, L), 0.0);
        vec3 sunCol = mix(vec3(1.0, 0.52, 0.24), vec3(1.0, 0.96, 0.88), smoothstep(-1.0, 18.0, uSunAlt));
        vec3 ambientCol = mix(vec3(0.035, 0.045, 0.075), vec3(0.22, 0.30, 0.42), dayT);
        ambientCol = mix(ambientCol, vec3(0.26, 0.16, 0.22), twilightT * 0.65);

        vec3 lit = baseCol * (ambientCol * 1.15 + sunCol * ndotl * (0.92 * dayT + 0.72 * goldenT) * smoothstep(-3.0, 4.0, uSunAlt));

        // Warm golden-hour rim light catching the mountain crest ridges facing the Sun
        vec3 dirXZ = normalize(vec3(vWorldPos.x, 0.0, vWorldPos.z));
        vec3 sunXZ = normalize(vec3(L.x, 0.0, L.z) + vec3(1e-5));
        float sunSide = max(dot(dirXZ, sunXZ), 0.0);
        lit += vec3(0.95, 0.48, 0.20) * pow(sunSide, 2.5) * elevFrac * (goldenT * 0.32 + twilightT * 0.28);

        // Authentic atmospheric aerial perspective haze matching the sky horizon color!
        vec3 nightFog = vec3(0.032, 0.042, 0.072);
        vec3 dayFog = vec3(0.56, 0.74, 0.89);
        vec3 goldenFog = vec3(0.88, 0.52, 0.30);
        vec3 twilightFog = vec3(0.68, 0.32, 0.24);

        vec3 fogCol = mix(nightFog, dayFog, dayT);
        fogCol = mix(fogCol, goldenFog, goldenT * 0.50);
        fogCol = mix(fogCol, twilightFog, twilightT * 0.80);

        // Keep atmospheric mist on the inner scenic mountain faces; blend outer cutaway rim smoothly into dark obsidian base!
        float innerMask = 1.0 - smoothstep(0.72, 0.92, vUv.y);
        float hazeAmount = mix(0.08, 0.50, clamp(vUv.y / 0.76, 0.0, 1.0)) * (0.35 + 0.65 * max(dayT, goldenT * 0.8)) * innerMask;
        vec3 finalCol = mix(lit, fogCol, hazeAmount);
        vec3 obsidianRim = vec3(0.055, 0.058, 0.068);
        finalCol = mix(obsidianRim, finalCol, smoothstep(0.98, 0.78, vUv.y));

        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geom, material);
  mesh.receiveShadow = true;
  return { mesh, material };
}

function makeCompassLabel(text: string, color: string, scale = 1.32): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);

  ctx.fillStyle = 'rgba(14, 14, 17, 0.82)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(64, 64, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = color === '#38bdf8' ? '#f5f5f7' : color;
  ctx.font = '600 42px -apple-system, BlinkMacSystemFont, "SF Pro Display", Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sprite.scale.set(scale, scale, 1);
  return sprite;
}

export class SkyDomeController {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;

  private skyMat: THREE.ShaderMaterial;
  private mountainMat: THREE.ShaderMaterial;
  private groundMat: THREE.MeshStandardMaterial;
  private groundTextures: {
    albedoMap: THREE.CanvasTexture;
    bumpMap: THREE.CanvasTexture;
    roughnessMap: THREE.CanvasTexture;
  };
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private nightAccentLight: THREE.PointLight;
  private bollardMats: THREE.MeshBasicMaterial[] = [];

  private starRotEuler = new THREE.Euler();
  private starRotMat4 = new THREE.Matrix4();
  private starRotMat3 = new THREE.Matrix3();
  private clock = new THREE.Clock();

  // Dynamic solar geometry objects
  private sunOrbGroup: THREE.Group;
  private sunOrbMat: THREE.MeshBasicMaterial;
  private sunHaloMat: THREE.SpriteMaterial;
  private sunRayLine: THREE.Line;
  private shadowAxisLine: THREE.Line;
  private elevationArcLine: THREE.Line;

  // Path curves
  private todayAboveLine: THREE.Line;
  private todayBelowLine: THREE.Line;
  private seasonalArcsGroup: THREE.Group;
  private analemmaLine: THREE.Line;
  private celestialPoleIndicator: THREE.Group;

  private options: SkyDomeOptions = {
    showSeasonalArcs: true,
    showAnalemma: false,
    showBelowHorizon: true,
  };

  private cameraPreset: SkyCameraPreset = 'dome';
  private language: Language = 'en';
  private cardinalGroup = new THREE.Group();
  private lastPathKey = '';
  private lastAnalemmaKey = '';
  private lastHemisphereSign = 1;
  private currentLatitude = 47.4979;
  private rafId = 0;
  private resizeObserver: ResizeObserver;
  private disposed = false;

  constructor(container: HTMLElement) {
    this.container = container;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#070709');

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    this.camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 200);
    // Cinematic observatory angle framing sky, sunlit clouds, horizon mountains, & stone sundial terrace!
    this.camera.position.set(-13.6, 7.2, -13.6);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    // Real soft PCF shadows cast by the architectural brass/titanium gnomon across the stone plaza!
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.target.set(0, 1.45, 0);
    this.controls.minDistance = 2.0;
    this.controls.maxDistance = 30;
    this.controls.maxPolarAngle = Math.PI * 0.62;

    // Physical lighting: sky hemisphere fill + shadow-casting directional Sun + warm night plaza uplight
    this.hemiLight = new THREE.HemisphereLight(0x9ec5e8, 0x26262a, 0.72);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5dc, 2.4);
    this.sunLight.position.set(8, 12, 8);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 1.0;
    this.sunLight.shadow.camera.far = 42.0;
    const sc = 10.6;
    this.sunLight.shadow.camera.left = -sc;
    this.sunLight.shadow.camera.right = sc;
    this.sunLight.shadow.camera.top = sc;
    this.sunLight.shadow.camera.bottom = -sc;
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.025;
    this.sunLight.shadow.radius = 2.6;
    this.scene.add(this.sunLight);

    // Subtle warm architectural uplight at the gnomon base that turns on gently at twilight & night
    this.nightAccentLight = new THREE.PointLight(0xf5a623, 0.0, 9.5, 1.8);
    this.nightAccentLight.position.set(0, 0.55, 0);
    this.scene.add(this.nightAccentLight);

    // 1) Photorealistic Atmospheric Sky Dome (Rayleigh/Mie + Volumetric Clouds + Solar Disc + Milky Way)
    this.skyMat = createPhotorealisticSkyMaterial(true);
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(DOME_RADIUS, 72, 56), this.skyMat);
    this.scene.add(skyDome);

    // 2) Whisper-subtle celestial reference wireframe (30°, 60° altitude rings + meridians)
    this.buildDomeGrid();

    // 3) Photorealistic PBR Honed Basalt & Brass Sundial Plaza + Natural Hillside Meadow
    this.groundTextures = createArchitecturalTerraceTextures();
    this.groundMat = new THREE.MeshStandardMaterial({
      map: this.groundTextures.albedoMap,
      bumpMap: this.groundTextures.bumpMap,
      bumpScale: 0.045,
      roughnessMap: this.groundTextures.roughnessMap,
      roughness: 1.0,
      metalness: 0.14,
    });
    this.buildGroundObservatory();

    // 4) 360° Sculpted Distant Mountain & Hills Horizon Rim with Aerial Perspective Haze
    const mountains = buildHorizonMountainsRing(8.45, GROUND_RADIUS, 1.32);
    this.mountainMat = mountains.material;
    this.scene.add(mountains.mesh);

    // 5) Sculpted Architectural Basalt, Brushed Titanium & Brass Sundial Gnomon (casts real PCF shadow!)
    this.buildGnomon();

    // Subtle precision shadow-reading hairline along the exact analytical shadow azimuth
    this.shadowAxisLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineBasicMaterial({ color: 0xf5a623, transparent: true, opacity: 0.28 }),
    );
    this.scene.add(this.shadowAxisLine);

    // 6) Sunbeam ray from Sun to Gnomon oculus & elevation angle arc
    this.sunRayLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineDashedMaterial({
        color: 0xfde68a,
        transparent: true,
        opacity: 0.48,
        dashSize: 0.35,
        gapSize: 0.24,
      }),
    );
    this.scene.add(this.sunRayLine);

    this.elevationArcLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.72 }),
    );
    this.scene.add(this.elevationArcLine);

    // 7) Celestial Pole direction indicator (Polaris / South Celestial Pole)
    this.celestialPoleIndicator = this.buildCelestialPoleMarker();
    this.scene.add(this.celestialPoleIndicator);

    // 8) Sun path curves (Today above/below horizon + Seasonal comparison arcs + Analemma)
    this.todayAboveLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xf5a623, transparent: true, opacity: 0.88 }),
    );
    this.scene.add(this.todayAboveLine);

    this.todayBelowLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineDashedMaterial({
        color: 0x71717a,
        transparent: true,
        opacity: 0.42,
        dashSize: 0.3,
        gapSize: 0.25,
      }),
    );
    this.scene.add(this.todayBelowLine);

    this.seasonalArcsGroup = new THREE.Group();
    this.scene.add(this.seasonalArcsGroup);

    this.analemmaLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xf472b6, transparent: true, opacity: 0.82 }),
    );
    this.analemmaLine.visible = false;
    this.scene.add(this.analemmaLine);

    // 9) Subtle radiant 3D Sun marker + atmospheric optical bloom synced to sky shader disc
    this.sunOrbGroup = new THREE.Group();
    this.sunOrbMat = new THREE.MeshBasicMaterial({ color: 0xfff9e6, transparent: true, opacity: 0.92 });
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 24, 24), this.sunOrbMat);
    this.sunOrbGroup.add(orb);

    const haloTex = createSunCoronaTexture();
    this.sunHaloMat = new THREE.SpriteMaterial({
      map: haloTex,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      opacity: 0.82,
    });
    const halo = new THREE.Sprite(this.sunHaloMat);
    halo.scale.set(3.4, 3.4, 1);
    this.sunOrbGroup.add(halo);
    this.scene.add(this.sunOrbGroup);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.animate();
  }

  private buildDomeGrid() {
    const group = new THREE.Group();
    const makeAltRing = (altDeg: number, color: number, opacity: number) => {
      const rad = altDeg * DEG2RAD;
      const r = DOME_RADIUS * Math.cos(rad);
      const y = DOME_RADIUS * Math.sin(rad);
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 96; i++) {
        const a = (i / 96) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
      }
      return new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color, transparent: true, opacity }),
      );
    };

    group.add(makeAltRing(0, 0xffffff, 0.22));
    group.add(makeAltRing(30, 0xffffff, 0.08));
    group.add(makeAltRing(60, 0xffffff, 0.08));

    const makeMeridian = (azDeg: number) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 48; i++) {
        const alt = (i / 48) * 180;
        const rad = alt * DEG2RAD;
        const a = azDeg * DEG2RAD;
        pts.push(
          new THREE.Vector3(
            DOME_RADIUS * Math.cos(rad) * Math.sin(a),
            DOME_RADIUS * Math.sin(rad),
            -DOME_RADIUS * Math.cos(rad) * Math.cos(a),
          ),
        );
      }
      return new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.09 }),
      );
    };

    group.add(makeMeridian(0));
    group.add(makeMeridian(90));
    this.scene.add(group);
  }

  private buildGroundObservatory() {
    // Main PBR sundial terrace & surrounding natural hillside meadow (receives real soft PCF shadows!)
    const disc = new THREE.Mesh(new THREE.CircleGeometry(GROUND_RADIUS, 96), this.groundMat);
    disc.rotation.x = -Math.PI / 2;
    disc.receiveShadow = true;
    this.scene.add(disc);

    // Sleek dark anodized obsidian architectural base bezel rim under the floating diorama edge
    const plinthRim = new THREE.Mesh(
      new THREE.CylinderGeometry(GROUND_RADIUS + 0.02, GROUND_RADIUS - 0.14, 0.42, 96, 1, true),
      new THREE.MeshStandardMaterial({
        color: 0x141417,
        roughness: 0.55,
        metalness: 0.5,
        side: THREE.DoubleSide,
      }),
    );
    plinthRim.position.y = -0.21;
    this.scene.add(plinthRim);

    // Subtle warm recessed architectural perimeter lights around the stone plaza (glow gently after dusk!)
    const bollardR = 4.78;
    const bollardGeom = new THREE.CylinderGeometry(0.055, 0.065, 0.16, 12);
    const bollardCapGeom = new THREE.SphereGeometry(0.042, 10, 10);
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.4, metalness: 0.72 });

    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) / 8) * Math.PI * 2;
      const x = Math.cos(a) * bollardR;
      const z = Math.sin(a) * bollardR;

      const post = new THREE.Mesh(bollardGeom, bodyMat);
      post.position.set(x, 0.08, z);
      post.castShadow = true;
      post.receiveShadow = true;
      this.scene.add(post);

      const glowMat = new THREE.MeshBasicMaterial({ color: 0xf5a623, transparent: true, opacity: 0.0 });
      this.bollardMats.push(glowMat);
      const cap = new THREE.Mesh(bollardCapGeom, glowMat);
      cap.position.set(x, 0.16, z);
      this.scene.add(cap);
    }

    // Minimalist frosted obsidian Compass Rose markers (+X=E, -X=W, -Z=N, +Z=S)
    this.scene.add(this.cardinalGroup);
    this.rebuildCardinals();
  }

  private rebuildCardinals() {
    while (this.cardinalGroup.children.length > 0) {
      const c = this.cardinalGroup.children[0];
      this.cardinalGroup.remove(c);
      if (c instanceof THREE.Sprite) {
        c.material.map?.dispose();
        c.material.dispose();
      }
    }
    const rimR = GROUND_RADIUS + 0.52;
    const isHu = this.language === 'hu';
    const labels: Array<[string, number, number, string]> = [
      [isHu ? 'É' : 'N', 0, -rimR, '#f5f5f7'],
      [isHu ? 'D' : 'S', 0, rimR, '#f5a623'],
      [isHu ? 'K' : 'E', rimR, 0, '#d4d4d8'],
      [isHu ? 'Ny' : 'W', -rimR, 0, '#d4d4d8'],
    ];
    for (const [text, x, z, color] of labels) {
      const sp = makeCompassLabel(text, color, 1.32);
      sp.position.set(x, 0.78, z);
      this.cardinalGroup.add(sp);
    }
  }

  public setLanguage(lang: Language) {
    if (this.language === lang) return;
    this.language = lang;
    this.rebuildCardinals();
  }

  private buildGnomon() {
    const group = new THREE.Group();

    const basaltMat = new THREE.MeshStandardMaterial({
      color: 0x26262b,
      roughness: 0.62,
      metalness: 0.22,
    });
    const titaniumMat = new THREE.MeshStandardMaterial({
      color: 0xd4d4d8,
      roughness: 0.26,
      metalness: 0.84,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd4b27a,
      roughness: 0.24,
      metalness: 0.88,
    });

    // Lower wide architectural basalt step
    const step1 = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.76, 0.08, 36), basaltMat);
    step1.position.y = 0.04;
    step1.castShadow = true;
    step1.receiveShadow = true;
    group.add(step1);

    // Upper honed basalt plinth
    const step2 = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.12, 36), basaltMat);
    step2.position.y = 0.14;
    step2.castShadow = true;
    step2.receiveShadow = true;
    group.add(step2);

    // Brushed champagne-brass collar ring around pedestal base
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.02, 14, 42), brassMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.205;
    collar.castShadow = true;
    group.add(collar);

    // Tapered architectural brushed-titanium sundial obelisk spire
    const shaftH = GNOMON_HEIGHT - 0.16;
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.115, shaftH, 24), titaniumMat);
    pillar.position.y = 0.16 + shaftH / 2;
    pillar.castShadow = true;
    pillar.receiveShadow = true;
    group.add(pillar);

    // Subtle mid-shaft brass calibration band
    const midBand = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.082, 0.045, 24), brassMat);
    midBand.position.y = GNOMON_HEIGHT * 0.5;
    group.add(midBand);

    // Open brushed-brass precision solar sighting oculus ring right at GNOMON_HEIGHT
    const oculus = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.018, 14, 32), brassMat);
    oculus.position.y = GNOMON_HEIGHT;
    oculus.castShadow = true;
    group.add(oculus);

    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.032, 14, 14), brassMat);
    finial.position.y = GNOMON_HEIGHT + 0.115;
    finial.castShadow = true;
    group.add(finial);

    this.scene.add(group);
  }

  private buildCelestialPoleMarker(): THREE.Group {
    const g = new THREE.Group();
    const star = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xf5f5f7 }),
    );
    g.add(star);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.24, 0.3, 24),
      new THREE.MeshBasicMaterial({ color: 0xe4e4e7, transparent: true, opacity: 0.52, side: THREE.DoubleSide }),
    );
    g.add(ring);

    return g;
  }

  public setOptions(opts: Partial<SkyDomeOptions>) {
    this.options = { ...this.options, ...opts };
    this.seasonalArcsGroup.visible = this.options.showSeasonalArcs;
    this.analemmaLine.visible = this.options.showAnalemma;
    this.todayBelowLine.visible = this.options.showBelowHorizon;
  }

  public setCameraPreset(preset: SkyCameraPreset, latitudeDeg = this.currentLatitude) {
    this.cameraPreset = preset;
    this.resetCameraForHemisphere(latitudeDeg);
  }

  public resetCameraForHemisphere(latitudeDeg: number) {
    this.currentLatitude = latitudeDeg;
    const isNorth = latitudeDeg >= 0;

    if (this.cameraPreset === 'terrace') {
      // Eye-level architectural terrace viewpoint standing on the basalt plaza looking past the sundial toward the Sun & mountains!
      this.camera.fov = 56;
      this.camera.updateProjectionMatrix();
      this.skyMat.uniforms.uOpacityBoost.value = 0.09;
      if (isNorth) {
        this.camera.position.set(-1.35, 1.55, -4.55);
        this.controls.target.set(0.15, 2.25, 3.2);
      } else {
        this.camera.position.set(-1.35, 1.55, 4.55);
        this.controls.target.set(0.15, 2.25, -3.2);
      }
      this.controls.minDistance = 1.6;
      this.controls.maxDistance = 16;
      this.controls.maxPolarAngle = Math.PI * 0.54;
    } else {
      // Elevated architectural diorama viewpoint framing full 360° sky dome, clouds, mountains, & stone sundial plaza
      this.camera.fov = 44;
      this.camera.updateProjectionMatrix();
      this.skyMat.uniforms.uOpacityBoost.value = 0.0;
      if (isNorth) {
        this.camera.position.set(-13.6, 7.2, -13.6);
      } else {
        this.camera.position.set(-13.6, 7.2, 13.6);
      }
      this.controls.target.set(0, 1.45, 0);
      this.controls.minDistance = 2.0;
      this.controls.maxDistance = 30;
      this.controls.maxPolarAngle = Math.PI * 0.62;
    }

    this.controls.update();
  }

  public updateState(orbital: OrbitalState, local: LocalSolarState) {
    const altDeg = local.altitudeDeg;
    const azDeg = local.azimuthDeg;
    this.currentLatitude = local.latitudeDeg;

    // Auto-orient camera neatly only when user crosses equator (NH <-> SH)
    const hemiSign = local.latitudeDeg >= 0 ? 1 : -1;
    if (Math.abs(local.latitudeDeg) > 10 && hemiSign !== this.lastHemisphereSign) {
      this.lastHemisphereSign = hemiSign;
      this.resetCameraForHemisphere(local.latitudeDeg);
    }

    // 1) Update Sun 3D position on the sky dome
    const sunUnit = altAzToSkyVec3(altDeg, azDeg, 1);
    const sunVec = new THREE.Vector3(sunUnit.x, sunUnit.y, sunUnit.z);
    const sunPos = sunVec.clone().multiplyScalar(DOME_RADIUS * 0.96);

    this.sunOrbGroup.position.copy(sunPos);
    const aboveHorizon = altDeg > -0.833;

    // Keep 3D Sun marker refined so the sky shader's optical solar disc & Mie flare look photorealistic
    if (aboveHorizon) {
      const golden = Math.max(0, Math.min(1, 1 - altDeg / 16));
      this.sunOrbMat.color.setRGB(1.0, 0.98 - golden * 0.34, 0.90 - golden * 0.58);
      this.sunOrbMat.opacity = 0.88;
      this.sunHaloMat.opacity = 0.78;
      this.sunOrbGroup.visible = true;
    } else {
      this.sunOrbMat.color.setHex(0x71717a);
      this.sunOrbMat.opacity = 0.55;
      this.sunHaloMat.opacity = 0.16;
      this.sunOrbGroup.visible = this.options.showBelowHorizon;
    }

    // 2) Update atmospheric sky shader, horizon mountains aerial perspective, & physical PBR lighting
    this.skyMat.uniforms.uSunDir.value.copy(sunVec);
    this.skyMat.uniforms.uSunAlt.value = altDeg;
    this.mountainMat.uniforms.uSunDir.value.copy(sunVec);
    this.mountainMat.uniforms.uSunAlt.value = altDeg;

    const dayLightMix = Math.max(0, Math.min(1, (altDeg + 3.5) / 18));
    const goldenMix = Math.exp(-Math.pow((altDeg - 2.5) / 8.0, 2));
    const nightGlow = Math.max(0, Math.min(1, (3.0 - altDeg) / 10.0));

    // Position shadow-casting Sun far along sunVec so parallel rays & PCF shadows stay exact to horizon!
    const shadowElevDeg = Math.max(altDeg, 1.4);
    const shadowDir = altAzToSkyVec3(shadowElevDeg, azDeg, 1);
    this.sunLight.position.set(shadowDir.x * 18, shadowDir.y * 18, shadowDir.z * 18);
    this.sunLight.castShadow = altDeg > 0.6;
    this.sunLight.intensity = aboveHorizon ? 0.55 + dayLightMix * 2.35 + goldenMix * 0.35 : 0.06;
    this.sunLight.color.setRGB(1.0, 0.96 - goldenMix * 0.32, 0.89 - goldenMix * 0.56);

    // Dynamic ambient sky fill shifts smoothly: sapphire day -> warm dusk -> cool starlit obsidian night
    this.hemiLight.intensity = 0.24 + dayLightMix * 0.68 + goldenMix * 0.14;
    this.hemiLight.color.setRGB(
      0.24 + dayLightMix * 0.42 + goldenMix * 0.34,
      0.28 + dayLightMix * 0.50 + goldenMix * 0.14,
      0.42 + dayLightMix * 0.48 - goldenMix * 0.12,
    );
    this.hemiLight.groundColor.setRGB(
      0.08 + dayLightMix * 0.14 + goldenMix * 0.08,
      0.09 + dayLightMix * 0.14 + goldenMix * 0.03,
      0.10 + dayLightMix * 0.11,
    );

    // Subtle warm architectural terrace lighting turns on automatically after sunset!
    this.nightAccentLight.intensity = nightGlow * 1.45;
    for (const bm of this.bollardMats) {
      bm.opacity = nightGlow * 0.92;
    }

    // 3) Rotate procedural BackSide celestial starfield & Milky Way accurately around local Celestial Pole
    this.starRotEuler.set(
      (90 - local.latitudeDeg) * DEG2RAD,
      -(orbital.earthSpinRotationRad + local.longitudeDeg * DEG2RAD),
      0,
      'YXZ',
    );
    this.starRotMat4.makeRotationFromEuler(this.starRotEuler);
    this.starRotMat3.setFromMatrix4(this.starRotMat4);
    this.skyMat.uniforms.uStarRot.value.copy(this.starRotMat3);

    // Position celestial pole marker (Polaris in NH, South Celestial Pole in SH)
    const poleAlt = Math.abs(local.latitudeDeg);
    const poleAz = local.latitudeDeg >= 0 ? 0 : 180;
    const poleVec = altAzToSkyVec3(poleAlt, poleAz, DOME_RADIUS * 0.95);
    this.celestialPoleIndicator.position.set(poleVec.x, poleVec.y, poleVec.z);
    this.celestialPoleIndicator.lookAt(0, 0, 0);

    // 4) Update Sunbeam ray, Elevation angle arc & subtle analytical shadow axis guide
    if (aboveHorizon) {
      this.sunRayLine.visible = true;
      const rayAttr = this.sunRayLine.geometry.attributes.position as THREE.BufferAttribute;
      rayAttr.setXYZ(0, 0, GNOMON_HEIGHT, 0);
      rayAttr.setXYZ(1, sunPos.x, sunPos.y, sunPos.z);
      rayAttr.needsUpdate = true;
      this.sunRayLine.computeLineDistances();

      const arcPts: THREE.Vector3[] = [];
      const arcR = 3.1;
      const steps = 20;
      const clampedAlt = Math.max(1, altDeg);
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * clampedAlt;
        const p = altAzToSkyVec3(a, azDeg, arcR);
        arcPts.push(new THREE.Vector3(p.x, p.y, p.z));
      }
      this.elevationArcLine.geometry.dispose();
      this.elevationArcLine.geometry = new THREE.BufferGeometry().setFromPoints(arcPts);
      this.elevationArcLine.visible = true;

      if (local.shadowLengthRatio !== null) {
        const shadowLen = Math.min(GROUND_RADIUS - 0.5, GNOMON_HEIGHT * local.shadowLengthRatio);
        const shAz = local.shadowAzimuthDeg * DEG2RAD;
        const shAttr = this.shadowAxisLine.geometry.attributes.position as THREE.BufferAttribute;
        shAttr.setXYZ(0, 0, 0.025, 0);
        shAttr.setXYZ(1, Math.sin(shAz) * shadowLen, 0.025, -Math.cos(shAz) * shadowLen);
        shAttr.needsUpdate = true;
        this.shadowAxisLine.visible = true;
      } else {
        this.shadowAxisLine.visible = false;
      }
    } else {
      this.sunRayLine.visible = false;
      this.elevationArcLine.visible = false;
      this.shadowAxisLine.visible = false;
    }

    // 5) Rebuild today's Sun path & seasonal reference arcs only when day, lat, lon, or obliquity changes
    const pathKey = `${Math.round(orbital.dayOfYear * 2)}|${local.latitudeDeg.toFixed(2)}|${local.longitudeDeg.toFixed(2)}|${orbital.obliquityDeg.toFixed(1)}`;
    if (pathKey !== this.lastPathKey) {
      this.rebuildSunPaths(orbital, local.latitudeDeg, local.longitudeDeg);
      this.lastPathKey = pathKey;
    }

    // 6) Rebuild Solar Analemma only when enabled and hour/location/obliquity changes
    if (this.options.showAnalemma) {
      const analemmaKey = `${Math.round(local.localMeanTimeHours * 6)}|${local.latitudeDeg.toFixed(1)}|${orbital.obliquityDeg.toFixed(1)}`;
      if (analemmaKey !== this.lastAnalemmaKey) {
        this.rebuildAnalemma(local.localMeanTimeHours, local.latitudeDeg, local.longitudeDeg, orbital.obliquityDeg);
        this.lastAnalemmaKey = analemmaKey;
      }
    }
  }

  private rebuildSunPaths(orbital: OrbitalState, lat: number, lon: number) {
    const r = DOME_RADIUS * 0.965;
    const todayPts = computeDailySunPath(orbital.dayOfYear, lat, lon, orbital.obliquityDeg, orbital.eccentricity, 96);

    const buildFilteredSegments = (pts: typeof todayPts, predicate: (alt: number) => boolean) => {
      const segVerts: THREE.Vector3[] = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        if (predicate(a.altitudeDeg) && predicate(b.altitudeDeg)) {
          segVerts.push(
            new THREE.Vector3(a.skyPos.x * r, a.skyPos.y * r, a.skyPos.z * r),
            new THREE.Vector3(b.skyPos.x * r, b.skyPos.y * r, b.skyPos.z * r),
          );
        }
      }
      return segVerts;
    };

    const aboveSegs = buildFilteredSegments(todayPts, (alt) => alt >= -0.5);
    const belowSegs = buildFilteredSegments(todayPts, (alt) => alt < -0.5);

    this.scene.remove(this.todayAboveLine);
    this.todayAboveLine.geometry.dispose();
    this.todayAboveLine = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(aboveSegs.length ? aboveSegs : [new THREE.Vector3()]),
      this.todayAboveLine.material,
    ) as unknown as THREE.Line;
    this.scene.add(this.todayAboveLine);

    this.scene.remove(this.todayBelowLine);
    this.todayBelowLine.geometry.dispose();
    const belowObj = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(belowSegs.length ? belowSegs : [new THREE.Vector3()]),
      this.todayBelowLine.material,
    );
    belowObj.computeLineDistances();
    belowObj.visible = this.options.showBelowHorizon;
    this.todayBelowLine = belowObj as unknown as THREE.Line;
    this.scene.add(this.todayBelowLine);

    while (this.seasonalArcsGroup.children.length > 0) {
      const child = this.seasonalArcsGroup.children[0];
      this.seasonalArcsGroup.remove(child);
      if (child instanceof THREE.LineSegments) {
        child.geometry.dispose();
        (child.material as THREE.Material).dispose();
      }
    }

    const refs: Array<{ doy: number; color: number; opacity: number }> = [
      { doy: JUNE_SOLSTICE_DOY, color: 0xf5a623, opacity: 0.36 },
      { doy: MARCH_EQUINOX_DOY, color: 0xe4e4e7, opacity: 0.28 },
      { doy: DECEMBER_SOLSTICE_DOY, color: 0xa1a1aa, opacity: 0.32 },
    ];

    for (const ref of refs) {
      const pts = computeDailySunPath(ref.doy, lat, lon, orbital.obliquityDeg, orbital.eccentricity, 72);
      const segs = buildFilteredSegments(pts, (alt) => alt >= -0.3);
      if (segs.length === 0) continue;
      const line = new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints(segs),
        new THREE.LineDashedMaterial({
          color: ref.color,
          transparent: true,
          opacity: ref.opacity,
          dashSize: 0.28,
          gapSize: 0.24,
        }),
      );
      line.computeLineDistances();
      this.seasonalArcsGroup.add(line);
    }
    this.seasonalArcsGroup.visible = this.options.showSeasonalArcs;
  }

  private rebuildAnalemma(localMeanHour: number, lat: number, lon: number, obliquityDeg: number) {
    const r = DOME_RADIUS * 0.968;
    const pts = computeSolarAnalemma(localMeanHour, lat, lon, obliquityDeg);
    const vecs = pts.map((p) => new THREE.Vector3(p.skyPos.x * r, p.skyPos.y * r, p.skyPos.z * r));
    this.analemmaLine.geometry.dispose();
    this.analemmaLine.geometry = new THREE.BufferGeometry().setFromPoints(vecs);
  }

  public handleResize() {
    if (this.disposed) return;
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  private animate = () => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);
    this.skyMat.uniforms.uTime.value = this.clock.getElapsedTime();
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.groundTextures.albedoMap.dispose();
    this.groundTextures.bumpMap.dispose();
    this.groundTextures.roughnessMap.dispose();
    this.renderer.dispose();
    const dom = this.renderer.domElement;
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
