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

export interface SkyDomeOptions {
  showSeasonalArcs: boolean;
  showAnalemma: boolean;
  showBelowHorizon: boolean;
}

const DOME_RADIUS = 10.0;
const GROUND_RADIUS = 9.92;
const GNOMON_HEIGHT = 2.1;

function createSkyDomeShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0, 0.5, 0.86) },
      uSunAlt: { value: 30.0 },
      uStarRot: { value: new THREE.Matrix3() },
    },
    side: THREE.BackSide,
    transparent: true,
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
      varying vec3 vLocalDir;

      float hash31(vec3 p) {
        p = fract(p * vec3(443.897, 441.423, 437.195));
        p += dot(p, p.yzx + 19.19);
        return fract((p.x + p.y) * p.z);
      }

      // Crisp procedural round celestial stars mapped onto the rotated celestial sphere
      float starLayer(vec3 p, float scale, float density) {
        vec3 sp = p * scale;
        vec3 id = floor(sp);
        vec3 f = fract(sp) - 0.5;
        float rnd = hash31(id);
        if (rnd < density) return 0.0;
        vec3 offset = vec3(
          hash31(id + 11.3) - 0.5,
          hash31(id + 27.9) - 0.5,
          hash31(id + 43.1) - 0.5
        ) * 0.62;
        float d = length(f - offset);
        float size = mix(0.055, 0.125, fract(rnd * 97.3));
        return smoothstep(size, 0.0, d) * mix(0.45, 1.0, fract(rnd * 53.7));
      }

      void main() {
        vec3 dir = normalize(vLocalDir);
        vec3 sunDir = normalize(uSunDir);

        // Below horizon: subtle translucent cutaway floor dome so under-horizon Sun path is readable
        if (dir.y < -0.005) {
          float depthFade = smoothstep(-0.005, -0.7, dir.y);
          vec3 subCol = mix(vec3(0.05, 0.08, 0.14), vec3(0.02, 0.03, 0.07), depthFade);
          gl_FragColor = vec4(subCol, 0.24);
          return;
        }

        float elev = clamp(dir.y, 0.0, 1.0);
        float sunCos = max(dot(dir, sunDir), 0.0);

        // Smooth atmospheric color blends driven by real solar altitude (degrees)
        float dayT = smoothstep(-4.0, 14.0, uSunAlt);
        float twilightT = exp(-pow((uSunAlt + 1.5) / 8.5, 2.0));
        float goldenT = exp(-pow((uSunAlt - 3.0) / 9.0, 2.0));
        float nightT = smoothstep(-1.0, -14.0, uSunAlt);

        // Zenith colors
        vec3 nightZenith = vec3(0.018, 0.035, 0.095);
        vec3 twilightZenith = vec3(0.08, 0.14, 0.34);
        vec3 dayZenith = vec3(0.11, 0.37, 0.78);

        vec3 zenithCol = mix(nightZenith, dayZenith, dayT);
        zenithCol = mix(zenithCol, twilightZenith, twilightT * 0.65);

        // Horizon colors
        vec3 nightHorizon = vec3(0.045, 0.08, 0.17);
        vec3 twilightHorizon = vec3(0.76, 0.34, 0.24);
        vec3 dayHorizon = vec3(0.56, 0.78, 0.96);

        vec3 horizonCol = mix(nightHorizon, dayHorizon, dayT);
        horizonCol = mix(horizonCol, twilightHorizon, twilightT * 0.82);

        // Vertical atmospheric gradient (Rayleigh horizon brightening)
        float horizonCurve = pow(1.0 - elev, 2.35);
        vec3 sky = mix(zenithCol, horizonCol, horizonCurve);

        // Forward Mie scattering warm solar glow near the Sun's azimuth
        float sunHaloWide = pow(sunCos, 6.0);
        float sunHaloTight = pow(sunCos, 48.0);
        float sunVisibleFactor = smoothstep(-10.0, 3.0, uSunAlt);

        vec3 mieDay = vec3(1.0, 0.96, 0.86);
        vec3 mieSunset = vec3(1.0, 0.45, 0.16);
        vec3 mieCol = mix(mieSunset, mieDay, smoothstep(-1.0, 18.0, uSunAlt));

        sky += mieCol * sunHaloWide * (0.26 * dayT + 0.52 * goldenT + 0.28 * twilightT) * sunVisibleFactor;
        sky += vec3(1.0, 0.95, 0.82) * sunHaloTight * 0.6 * smoothstep(-2.0, 6.0, uSunAlt);

        // Belt of Venus (soft rose-violet anti-solar band at twilight opposite the Sun)
        float antiSun = max(dot(dir, -sunDir), 0.0);
        sky += vec3(0.58, 0.26, 0.46) * pow(antiSun, 2.5) * horizonCurve * twilightT * 0.35;

        // Crisp celestial stars strictly on the BackSide sky vault (fade cleanly near horizon & during day)
        if (nightT > 0.01) {
          vec3 celestialDir = normalize(uStarRot * dir);
          float s1 = starLayer(celestialDir, 28.0, 0.935);
          float s2 = starLayer(celestialDir + 1.7, 52.0, 0.955) * 0.65;
          float horizonExtinction = smoothstep(0.02, 0.22, elev);
          sky += vec3(0.88, 0.94, 1.0) * (s1 + s2) * nightT * horizonExtinction * 1.15;
        }

        float alpha = mix(0.88, 0.82, nightT * 0.5);
        gl_FragColor = vec4(sky, alpha);
      }
    `,
  });
}

function createGroundTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;

  const radGrad = ctx.createRadialGradient(half, half, 12, half, half, half);
  radGrad.addColorStop(0, '#27272b');
  radGrad.addColorStop(0.55, '#1b1b1f');
  radGrad.addColorStop(0.88, '#131316');
  radGrad.addColorStop(1.0, '#0d0d10');
  ctx.fillStyle = radGrad;
  ctx.fillRect(0, 0, size, size);

  // Fine azimuth tick marks every 15 degrees around the observatory compass rim
  ctx.save();
  ctx.translate(half, half);
  for (let deg = 0; deg < 360; deg += 15) {
    const a = (deg * Math.PI) / 180;
    const isCard = deg % 90 === 0;
    const isInter = deg % 45 === 0;
    const r0 = isCard ? half * 0.82 : isInter ? half * 0.88 : half * 0.92;
    const r1 = half * 0.985;
    ctx.strokeStyle = isCard
      ? 'rgba(255, 255, 255, 0.45)'
      : isInter
        ? 'rgba(255, 255, 255, 0.24)'
        : 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = isCard ? 2.0 : 1.1;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
    ctx.stroke();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeCompassLabel(text: string, color: string, scale = 1.45): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);

  ctx.fillStyle = 'rgba(14, 14, 17, 0.86)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(64, 64, 46, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = color === '#38bdf8' ? '#f5f5f7' : color;
  ctx.font = '600 44px -apple-system, BlinkMacSystemFont, "SF Pro Display", Inter, sans-serif';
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
  private groundMat: THREE.MeshStandardMaterial;
  private groundTex: THREE.CanvasTexture;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private starRotEuler = new THREE.Euler();
  private starRotMat4 = new THREE.Matrix4();
  private starRotMat3 = new THREE.Matrix3();

  // Dynamic solar geometry objects
  private sunOrbGroup: THREE.Group;
  private sunOrbMat: THREE.MeshBasicMaterial;
  private sunHaloMat: THREE.SpriteMaterial;
  private sunRayLine: THREE.Line;
  private shadowMesh: THREE.Mesh;
  private shadowMat: THREE.MeshBasicMaterial;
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

  private lastPathKey = '';
  private lastAnalemmaKey = '';
  private lastHemisphereSign = 1;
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
    // Start outside-elevated looking gently from North-West toward South-East so entire solar arc is framed!
    this.camera.position.set(-14.5, 9.5, -14.5);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.target.set(0, 1.4, 0);
    this.controls.minDistance = 5.5;
    this.controls.maxDistance = 32;
    this.controls.maxPolarAngle = Math.PI * 0.62;

    // Lighting for 3D ground & gnomon
    this.hemiLight = new THREE.HemisphereLight(0x7dd3fc, 0x1e293b, 0.7);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5d6, 2.0);
    this.sunLight.position.set(6, 10, 6);
    this.scene.add(this.sunLight);

    // 1) Sky atmosphere dome (includes crisp BackSide procedural celestial stars)
    this.skyMat = createSkyDomeShaderMaterial();
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(DOME_RADIUS, 64, 48), this.skyMat);
    this.scene.add(skyDome);

    // 2) Subtle celestial dome wireframe (altitude rings 30°, 60° + N-S / E-W meridians)
    this.buildDomeGrid();

    // 3) Ground observatory plane + compass markings + concentric shadow scale rings
    this.groundTex = createGroundTexture();
    this.groundMat = new THREE.MeshStandardMaterial({
      map: this.groundTex,
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.06,
    });
    this.buildGroundObservatory();

    // 5) Central Gnomon (sundial pillar) & cast shadow plane
    this.buildGnomon();

    this.shadowMat = new THREE.MeshBasicMaterial({
      color: 0x030712,
      transparent: true,
      opacity: 0.56,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    // Tapered shadow polygon extending from origin along +Z in local space (scaled dynamically)
    const shadowShape = new THREE.Shape();
    shadowShape.moveTo(-0.14, 0);
    shadowShape.lineTo(0.14, 0);
    shadowShape.lineTo(0.05, 1.0);
    shadowShape.lineTo(-0.05, 1.0);
    shadowShape.closePath();
    const shadowGeom = new THREE.ShapeGeometry(shadowShape);
    shadowGeom.rotateX(Math.PI / 2); // Lie flat on XZ plane extending along +Z
    this.shadowMesh = new THREE.Mesh(shadowGeom, this.shadowMat);
    this.shadowMesh.position.y = 0.03;
    this.scene.add(this.shadowMesh);

    // 6) Sunbeam ray from Sun to Gnomon tip & elevation angle arc
    this.sunRayLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineDashedMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0.62,
        dashSize: 0.35,
        gapSize: 0.22,
      }),
    );
    this.scene.add(this.sunRayLine);

    this.elevationArcLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.85 }),
    );
    this.scene.add(this.elevationArcLine);

    // 7) Celestial Pole direction indicator (Polaris / South Celestial Pole)
    this.celestialPoleIndicator = this.buildCelestialPoleMarker();
    this.scene.add(this.celestialPoleIndicator);

    // 8) Sun path curves (Today above/below horizon + Seasonal comparison arcs + Analemma)
    this.todayAboveLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.95 }),
    );
    this.scene.add(this.todayAboveLine);

    this.todayBelowLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineDashedMaterial({
        color: 0x60a5fa,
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
      new THREE.LineBasicMaterial({ color: 0xf472b6, transparent: true, opacity: 0.85 }),
    );
    this.analemmaLine.visible = false;
    this.scene.add(this.analemmaLine);

    // 9) 3D Sun Orb + volumetric glow halo riding on the sky dome
    this.sunOrbGroup = new THREE.Group();
    this.sunOrbMat = new THREE.MeshBasicMaterial({ color: 0xfff7cc });
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 24), this.sunOrbMat);
    this.sunOrbGroup.add(orb);

    const haloTex = createSunCoronaTexture();
    this.sunHaloMat = new THREE.SpriteMaterial({
      map: haloTex,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      opacity: 0.95,
    });
    const halo = new THREE.Sprite(this.sunHaloMat);
    halo.scale.set(3.2, 3.2, 1);
    this.sunOrbGroup.add(halo);
    this.scene.add(this.sunOrbGroup);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.animate();
  }

  private buildDomeGrid() {
    const group = new THREE.Group();
    // Horizon ring (0° altitude)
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

    group.add(makeAltRing(0, 0x94a3b8, 0.5));
    group.add(makeAltRing(30, 0x64748b, 0.16));
    group.add(makeAltRing(60, 0x64748b, 0.16));

    // N-S Meridian & E-W Prime Vertical arcs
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
        new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.18 }),
      );
    };

    group.add(makeMeridian(0));
    group.add(makeMeridian(90));
    this.scene.add(group);
  }

  private buildGroundObservatory() {
    // Circular horizon platform
    const disc = new THREE.Mesh(new THREE.CircleGeometry(GROUND_RADIUS, 72), this.groundMat);
    disc.rotation.x = -Math.PI / 2;
    this.scene.add(disc);

    // Concentric sundial measurement rings on ground
    for (const r of [2.4, 5.0, 7.6, GROUND_RADIUS]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 96; i++) {
        const a = (i / 96) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * r, 0.02, Math.sin(a) * r));
      }
      this.scene.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({
            color: r === GROUND_RADIUS ? 0x38bdf8 : 0x94a3b8,
            transparent: true,
            opacity: r === GROUND_RADIUS ? 0.45 : 0.2,
          }),
        ),
      );
    }

    // Cardinal lines on ground (N-S, E-W)
    const cardMat = new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.25 });
    this.scene.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(0, 0.025, -GROUND_RADIUS),
          new THREE.Vector3(0, 0.025, GROUND_RADIUS),
        ]),
        cardMat,
      ),
    );
    this.scene.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(-GROUND_RADIUS, 0.025, 0),
          new THREE.Vector3(GROUND_RADIUS, 0.025, 0),
        ]),
        cardMat,
      ),
    );

    // Compass rose markers (+X=E, -X=W, -Z=N, +Z=S)
    const rimR = GROUND_RADIUS + 0.7;
    const labels: Array<[string, number, number, string]> = [
      ['N', 0, -rimR, '#38bdf8'],
      ['S', 0, rimR, '#fbbf24'],
      ['E', rimR, 0, '#34d399'],
      ['W', -rimR, 0, '#f472b6'],
    ];
    for (const [text, x, z, color] of labels) {
      const sp = makeCompassLabel(text, color, 1.55);
      sp.position.set(x, 0.72, z);
      this.scene.add(sp);
    }
  }

  private buildGnomon() {
    const group = new THREE.Group();

    // Base plinth
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.56, 0.16, 24),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.6 }),
    );
    base.position.y = 0.08;
    group.add(base);

    // Sleek tapered gnomon obelisk
    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.13, GNOMON_HEIGHT, 16),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.3, metalness: 0.75 }),
    );
    pillar.position.y = GNOMON_HEIGHT / 2;
    group.add(pillar);

    // Emerald beacon tip
    const tip = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0x34d399 }),
    );
    tip.position.y = GNOMON_HEIGHT + 0.05;
    group.add(tip);

    this.scene.add(group);
  }

  private buildCelestialPoleMarker(): THREE.Group {
    const g = new THREE.Group();
    const star = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0x7dd3fc }),
    );
    g.add(star);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.28, 0.36, 24),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.65, side: THREE.DoubleSide }),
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

  public resetCameraForHemisphere(latitudeDeg: number) {
    if (latitudeDeg >= 0) {
      // Looking from North-West toward South where the Sun arcs in the Northern Hemisphere
      this.camera.position.set(-14.5, 9.5, -14.5);
    } else {
      // Looking from South-West toward North where the Sun arcs in the Southern Hemisphere
      this.camera.position.set(-14.5, 9.5, 14.5);
    }
    this.controls.target.set(0, 1.4, 0);
    this.controls.update();
  }

  public updateState(orbital: OrbitalState, local: LocalSolarState) {
    const altDeg = local.altitudeDeg;
    const azDeg = local.azimuthDeg;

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

    // Color-shift Sun orb during golden hour / sunset and dim cleanly below horizon
    if (aboveHorizon) {
      const golden = Math.max(0, Math.min(1, 1 - altDeg / 16));
      this.sunOrbMat.color.setRGB(1.0, 0.97 - golden * 0.35, 0.84 - golden * 0.58);
      this.sunHaloMat.opacity = 0.96;
      this.sunOrbGroup.visible = true;
    } else {
      this.sunOrbMat.color.setHex(0x60a5fa);
      this.sunHaloMat.opacity = 0.25;
      this.sunOrbGroup.visible = this.options.showBelowHorizon;
    }

    // 2) Update sky atmosphere shader & ambient ground lighting
    this.skyMat.uniforms.uSunDir.value.copy(sunVec);
    this.skyMat.uniforms.uSunAlt.value = altDeg;

    const dayLightMix = Math.max(0, Math.min(1, (altDeg + 4) / 18));
    const goldenMix = Math.exp(-Math.pow((altDeg - 3) / 8, 2));
    // Modulate textured ground brightness smoothly from cool moonlit slate -> warm daylight
    this.groundMat.color.setRGB(
      0.24 + dayLightMix * 0.72 + goldenMix * 0.16,
      0.28 + dayLightMix * 0.72 + goldenMix * 0.05,
      0.38 + dayLightMix * 0.58,
    );
    this.sunLight.position.copy(sunPos);
    this.sunLight.intensity = aboveHorizon ? 0.5 + dayLightMix * 2.1 : 0.08;
    this.sunLight.color.setRGB(1.0, 0.96 - goldenMix * 0.25, 0.88 - goldenMix * 0.45);
    this.hemiLight.intensity = 0.28 + dayLightMix * 0.65;

    // 3) Rotate procedural BackSide celestial star dome accurately around the local Celestial Pole!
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

    // 4) Update Sunbeam ray, Elevation angle arc & Gnomon Cast Shadow
    if (aboveHorizon) {
      this.sunRayLine.visible = true;
      const rayAttr = this.sunRayLine.geometry.attributes.position as THREE.BufferAttribute;
      rayAttr.setXYZ(0, 0, GNOMON_HEIGHT, 0);
      rayAttr.setXYZ(1, sunPos.x, sunPos.y, sunPos.z);
      rayAttr.needsUpdate = true;
      this.sunRayLine.computeLineDistances();

      // Elevation arc from horizon along sun's azimuth up to sun's altitude
      const arcPts: THREE.Vector3[] = [];
      const arcR = 3.2;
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

      // Cast shadow on ground (exact opposite azimuth, length = GNOMON_HEIGHT / tan(alt))
      if (local.shadowLengthRatio !== null) {
        const shadowLen = Math.min(GROUND_RADIUS - 0.25, GNOMON_HEIGHT * local.shadowLengthRatio);
        this.shadowMesh.visible = true;
        this.shadowMesh.scale.set(1, 1, Math.max(0.15, shadowLen));
        // Shadow mesh extends along +Z when rotation.y = 0; +Z corresponds to South (az=180°)
        // Rotate so local +Z aligns with shadowAzimuthDeg (0=N(-Z), 90=E(+X), 180=S(+Z), 270=W(-X))
        const shAz = local.shadowAzimuthDeg * DEG2RAD;
        // Direction vector on XZ is (sin(shAz), -cos(shAz)); atan2(x, z) gives rotation.y for +Z
        this.shadowMesh.rotation.y = Math.atan2(Math.sin(shAz), -Math.cos(shAz));
        this.shadowMat.opacity = 0.22 + dayLightMix * 0.44;
      } else {
        this.shadowMesh.visible = false;
      }
    } else {
      this.sunRayLine.visible = false;
      this.elevationArcLine.visible = false;
      this.shadowMesh.visible = false;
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

    const abovePts: THREE.Vector3[] = [];
    const belowPts: THREE.Vector3[] = [];

    for (const p of todayPts) {
      const v = new THREE.Vector3(p.skyPos.x * r, p.skyPos.y * r, p.skyPos.z * r);
      if (p.altitudeDeg >= -0.5) {
        abovePts.push(v);
      } else {
        belowPts.push(v);
      }
    }

    // Use segmented line pairs for clean above/below separation (handles wrap-around cleanly)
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

    // Rebuild seasonal comparison arcs (June Solstice, Equinox, December Solstice) above horizon
    while (this.seasonalArcsGroup.children.length > 0) {
      const child = this.seasonalArcsGroup.children[0];
      this.seasonalArcsGroup.remove(child);
      if (child instanceof THREE.LineSegments) {
        child.geometry.dispose();
        (child.material as THREE.Material).dispose();
      }
    }

    const refs: Array<{ doy: number; color: number; opacity: number }> = [
      { doy: JUNE_SOLSTICE_DOY, color: 0xf59e0b, opacity: 0.42 },
      { doy: MARCH_EQUINOX_DOY, color: 0x34d399, opacity: 0.36 },
      { doy: DECEMBER_SOLSTICE_DOY, color: 0x60a5fa, opacity: 0.42 },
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
          gapSize: 0.22,
        }),
      );
      line.computeLineDistances();
      this.seasonalArcsGroup.add(line);
    }
    this.seasonalArcsGroup.visible = this.options.showSeasonalArcs;

    // Suppress unused local array warning
    void abovePts;
    void belowPts;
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
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.groundTex.dispose();
    this.renderer.dispose();
    const dom = this.renderer.domElement;
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
