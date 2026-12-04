import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  APHELION_DOY,
  DECEMBER_SOLSTICE_DOY,
  DEG2RAD,
  JUNE_SOLSTICE_DOY,
  MARCH_EQUINOX_DOY,
  PERIHELION_DOY,
  SEPTEMBER_EQUINOX_DOY,
  TRUE_AU_IN_RE,
  TRUE_MOON_ORBIT_IN_RE,
  TRUE_MOON_RADIUS_IN_RE,
  TRUE_SUN_RADIUS_IN_RE,
  computeOrbitalState,
  latLonToSphereVec3,
  sphereVec3ToLatLon,
  type OrbitalState,
} from '../astronomy/engine';
import {
  createAtmosphereShaderMaterial,
  createCloudsShaderMaterial,
  createEarthShaderMaterial,
  createMoonShaderMaterial,
  createReticleTexture,
  createSunCoronaTexture,
  createSunShaderMaterial,
} from './earthShader';
import { createEarthTextures, type EarthTextureBundle } from './earthTextures';

export type SpaceCameraMode = 'orbit' | 'earth-moon' | 'sun-view' | 'earth' | 'tilt' | 'north-pole';
export type SpaceScaleMode = 'true' | 'diagram';

export interface SpaceVisualOptions {
  showClouds: boolean;
  showAxis: boolean;
  showLatCircles: boolean;
  showSunRays: boolean;
  showOrbitLabels: boolean;
  showNightLights: boolean;
  exaggerateEccentricity: boolean;
}

export interface SpaceSceneCallbacks {
  onPickLocation: (lat: number, lon: number) => void;
  onHoverCoords?: (coords: { lat: number; lon: number; clientX: number; clientY: number } | null) => void;
}

const DIAGRAM_ORBIT_AU = 23.0;
const DIAGRAM_EARTH_SCALE = 1.85;
const DIAGRAM_SUN_RADIUS = 2.65;

const EARTH_BASE_RADIUS = 1.0;

// Inner Solar System semi-major axes in AU for true-scale context
const INNER_PLANET_ORBITS = [
  { name: 'Mercury · 0.39 AU', au: 0.3871, color: 0x94a3b8, labelColor: '#94a3b8', angleDeg: 215 },
  { name: 'Venus · 0.72 AU', au: 0.7233, color: 0xfde68a, labelColor: '#fde68a', angleDeg: 145 },
  { name: 'Mars · 1.52 AU', au: 1.5237, color: 0xf87171, labelColor: '#fca5a5', angleDeg: 35 },
];

function makeTextSprite(text: string, subtext: string | null, accentColor: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 340;
  canvas.height = subtext ? 96 : 62;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const pad = 8;
  const r = 14;
  ctx.fillStyle = 'rgba(7, 12, 24, 0.84)';
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(pad, pad, canvas.width - pad * 2, canvas.height - pad * 2, r);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '600 22px "Space Grotesk", Inter, system-ui, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(text, canvas.width / 2, subtext ? 34 : canvas.height / 2);

  if (subtext) {
    ctx.font = '500 16px "JetBrains Mono", monospace';
    ctx.fillStyle = accentColor;
    ctx.fillText(subtext, canvas.width / 2, 65);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  return new THREE.Sprite(mat);
}

function createLatitudeRing(latDeg: number, radius: number, color: number, opacity: number, dashed = false): THREE.Line {
  const latRad = latDeg * DEG2RAD;
  const r = radius * Math.cos(latRad);
  const y = radius * Math.sin(latRad);
  const segments = 128;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    pts.push(new THREE.Vector3(r * Math.cos(theta), y, -r * Math.sin(theta)));
  }
  const geom = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = dashed
    ? new THREE.LineDashedMaterial({ color, transparent: true, opacity, dashSize: 0.08, gapSize: 0.06 })
    : new THREE.LineBasicMaterial({ color, transparent: true, opacity });
  const line = new THREE.Line(geom, mat);
  if (dashed) line.computeLineDistances();
  return line;
}

interface CameraFlight {
  active: boolean;
  elapsed: number;
  duration: number;
  startTarget: THREE.Vector3;
  endTarget: THREE.Vector3;
  targetOffsetFromEarth: THREE.Vector3;
  startDir: THREE.Vector3;
  endDir: THREE.Vector3;
  startDist: number;
  endDist: number;
  trackEarthAtEnd: boolean;
}

export class SpaceSceneController {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private callbacks: SpaceSceneCallbacks;

  private textures: EarthTextureBundle;
  private earthMat: THREE.ShaderMaterial;
  private cloudsMat: THREE.ShaderMaterial;
  private atmoMat: THREE.ShaderMaterial;
  private moonMat: THREE.ShaderMaterial;
  private sunMat: THREE.ShaderMaterial;

  // Scene hierarchy
  private starfield: THREE.Points;
  private sunMesh: THREE.Mesh;
  private coronaSprite: THREE.Sprite;
  private eclipticGridGroup: THREE.Group;
  private orbitRingGroup: THREE.Group;
  private orbitMilestonesGroup: THREE.Group;
  private orbitLabelsGroup: THREE.Group;
  private innerPlanetsGroup: THREE.Group;
  private earthToSunLine: THREE.Line;

  private earthOrbitCarrier: THREE.Group;
  private earthBodyScaleGroup: THREE.Group;
  private earthTiltGroup: THREE.Group;
  private earthSpinGroup: THREE.Group;
  private earthMesh: THREE.Mesh;
  private cloudsMesh: THREE.Mesh;
  private axisGroup: THREE.Group;
  private northPoleLabelSprite!: THREE.Sprite;
  private eclipticNormalGroup: THREE.Group;
  private tiltArcMesh: THREE.Line;
  private latCirclesGroup: THREE.Group;
  private sunRaysGroup: THREE.Group;
  private observerPinGroup: THREE.Group;
  private subsolarGroup: THREE.Group;

  // True 1:1 Scale Moon & distance-adaptive reticles
  private moonSystemGroup: THREE.Group;
  private moonMesh: THREE.Mesh;
  private earthReticleSprite: THREE.Sprite;
  private moonReticleSprite: THREE.Sprite;

  private currentOrbital: OrbitalState;
  private currentLat = 47.4979;
  private currentLon = 19.0402;
  private currentObliquityBuilt = -999;
  private lastOrbitBuildKey = '';
  private cameraMode: SpaceCameraMode = 'earth';
  private scaleMode: SpaceScaleMode = 'true';
  private options: SpaceVisualOptions = {
    showClouds: true,
    showAxis: true,
    showLatCircles: true,
    showSunRays: true,
    showOrbitLabels: true,
    showNightLights: true,
    exaggerateEccentricity: false,
  };

  // Camera tracking & logarithmic Powers-of-Ten flight
  private prevEarthPos = new THREE.Vector3();
  private isUserDragging = false;
  private flight: CameraFlight = {
    active: false,
    elapsed: 0,
    duration: 0.9,
    startTarget: new THREE.Vector3(),
    endTarget: new THREE.Vector3(),
    targetOffsetFromEarth: new THREE.Vector3(),
    startDir: new THREE.Vector3(0, 0, 1),
    endDir: new THREE.Vector3(0, 0, 1),
    startDist: 10,
    endDist: 10,
    trackEarthAtEnd: false,
  };

  // Pointer picking state
  private raycaster = new THREE.Raycaster();
  private pointerDownPos = { x: 0, y: 0 };
  private rafId = 0;
  private clock = new THREE.Clock();
  private resizeObserver: ResizeObserver;
  private disposed = false;

  constructor(
    container: HTMLElement,
    initialOrbital: OrbitalState,
    initialScaleMode: SpaceScaleMode,
    callbacks: SpaceSceneCallbacks,
  ) {
    this.container = container;
    this.callbacks = callbacks;
    this.currentOrbital = initialOrbital;
    this.scaleMode = initialScaleMode;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#040711');

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    // Wide frustum paired with logarithmicDepthBuffer handles 0.05 -> 600,000 units with zero z-fighting!
    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.05, 650_000);
    this.camera.position.set(14, 24, 38);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      logarithmicDepthBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.zoomSpeed = 1.15;
    this.controls.addEventListener('start', () => {
      this.isUserDragging = true;
      this.flight.active = false;
    });
    this.controls.addEventListener('end', () => {
      this.isUserDragging = false;
    });

    // 1) Deep space starfield (follows camera at infinity so it stays crisp at every zoom scale!)
    this.starfield = this.buildStarfield();
    this.scene.add(this.starfield);

    // 2) Sun + volumetric corona (built at unit radius 1.0 and scaled per mode)
    this.sunMat = createSunShaderMaterial();
    this.sunMesh = new THREE.Mesh(new THREE.SphereGeometry(1.0, 56, 56), this.sunMat);
    this.scene.add(this.sunMesh);

    const coronaTex = createSunCoronaTexture();
    this.coronaSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: coronaTex,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.scene.add(this.coronaSprite);

    // 3) Orbit tracks, ecliptic plane rings, inner planets, milestones, labels
    this.eclipticGridGroup = new THREE.Group();
    this.orbitRingGroup = new THREE.Group();
    this.orbitMilestonesGroup = new THREE.Group();
    this.orbitLabelsGroup = new THREE.Group();
    this.innerPlanetsGroup = new THREE.Group();
    this.scene.add(this.eclipticGridGroup);
    this.scene.add(this.innerPlanetsGroup);
    this.scene.add(this.orbitRingGroup);
    this.scene.add(this.orbitMilestonesGroup);
    this.scene.add(this.orbitLabelsGroup);

    // Earth-to-Sun dashed reference vector line
    const lineGeom = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    this.earthToSunLine = new THREE.Line(
      lineGeom,
      new THREE.LineDashedMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.34,
        dashSize: 0.6,
        gapSize: 0.45,
      }),
    );
    this.scene.add(this.earthToSunLine);

    // 4) Earth orbital carrier + scaleable body hierarchy (unit radius = 1.0)
    this.earthOrbitCarrier = new THREE.Group();
    this.scene.add(this.earthOrbitCarrier);

    this.earthBodyScaleGroup = new THREE.Group();
    this.earthOrbitCarrier.add(this.earthBodyScaleGroup);

    // Ecliptic perpendicular (0° tilt reference rod)
    this.eclipticNormalGroup = new THREE.Group();
    const perpGeom = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, -1.45, 0),
      new THREE.Vector3(0, 1.65, 0),
    ]);
    const perpLine = new THREE.Line(
      perpGeom,
      new THREE.LineDashedMaterial({ color: 0x64748b, transparent: true, opacity: 0.55, dashSize: 0.08, gapSize: 0.06 }),
    );
    perpLine.computeLineDistances();
    this.eclipticNormalGroup.add(perpLine);
    this.earthBodyScaleGroup.add(this.eclipticNormalGroup);

    this.tiltArcMesh = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.92 }),
    );
    this.eclipticNormalGroup.add(this.tiltArcMesh);

    // Tilted Earth frame (rotation.x = -obliquityRad)
    this.earthTiltGroup = new THREE.Group();
    this.earthBodyScaleGroup.add(this.earthTiltGroup);

    this.axisGroup = this.buildAxisIndicators();
    this.earthTiltGroup.add(this.axisGroup);

    this.latCirclesGroup = new THREE.Group();
    this.earthTiltGroup.add(this.latCirclesGroup);

    this.earthSpinGroup = new THREE.Group();
    this.earthTiltGroup.add(this.earthSpinGroup);

    // Earth procedural textures & log-depth shaders
    this.textures = createEarthTextures();
    this.earthMat = createEarthShaderMaterial(
      this.textures.dayMap,
      this.textures.nightMap,
      this.textures.specularMap,
    );
    this.cloudsMat = createCloudsShaderMaterial(this.textures.cloudsMap);
    this.atmoMat = createAtmosphereShaderMaterial();

    this.earthMesh = new THREE.Mesh(new THREE.SphereGeometry(EARTH_BASE_RADIUS, 72, 72), this.earthMat);
    this.earthSpinGroup.add(this.earthMesh);

    this.cloudsMesh = new THREE.Mesh(new THREE.SphereGeometry(EARTH_BASE_RADIUS * 1.013, 64, 64), this.cloudsMat);
    this.earthSpinGroup.add(this.cloudsMesh);

    const atmoMesh = new THREE.Mesh(new THREE.SphereGeometry(EARTH_BASE_RADIUS * 1.065, 64, 64), this.atmoMat);
    this.earthTiltGroup.add(atmoMesh);

    this.observerPinGroup = this.buildObserverPin();
    this.earthSpinGroup.add(this.observerPinGroup);

    this.subsolarGroup = this.buildSubsolarMarker();
    this.earthSpinGroup.add(this.subsolarGroup);

    this.sunRaysGroup = this.buildParallelSunRays();
    this.earthBodyScaleGroup.add(this.sunRaysGroup);

    // 5) Earth's Moon at exact 1:1 True Scale (R = 0.2727 R_E, orbit = 60.34 R_E, inclination = 5.14°)
    this.moonMat = createMoonShaderMaterial();
    this.moonSystemGroup = new THREE.Group();
    this.moonSystemGroup.rotation.z = 5.14 * DEG2RAD;
    this.earthOrbitCarrier.add(this.moonSystemGroup);

    const moonRingPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 128; i++) {
      const a = (i / 128) * Math.PI * 2;
      moonRingPts.push(
        new THREE.Vector3(Math.cos(a) * TRUE_MOON_ORBIT_IN_RE, 0, -Math.sin(a) * TRUE_MOON_ORBIT_IN_RE),
      );
    }
    const moonOrbitRing = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(moonRingPts),
      new THREE.LineDashedMaterial({
        color: 0x94a3b8,
        transparent: true,
        opacity: 0.42,
        dashSize: 1.8,
        gapSize: 1.2,
      }),
    );
    moonOrbitRing.computeLineDistances();
    this.moonSystemGroup.add(moonOrbitRing);

    this.moonMesh = new THREE.Mesh(new THREE.SphereGeometry(TRUE_MOON_RADIUS_IN_RE, 36, 36), this.moonMat);
    this.moonSystemGroup.add(this.moonMesh);

    // 6) Distance-adaptive targeting reticles so Earth (12,742 km) & Moon (3,474 km) stay legible across 150M km!
    const earthReticleTex = createReticleTexture('#38bdf8', 'Earth · 12,742 km');
    this.earthReticleSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: earthReticleTex, transparent: true, depthTest: false }),
    );
    this.earthOrbitCarrier.add(this.earthReticleSprite);

    const moonReticleTex = createReticleTexture('#cbd5e1', 'Moon · 384,400 km');
    this.moonReticleSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: moonReticleTex, transparent: true, depthTest: false }),
    );
    this.moonSystemGroup.add(this.moonReticleSprite);

    // Apply initial scale & state
    this.applyScaleGeometry();
    this.updateState(initialOrbital, this.currentLat, this.currentLon);
    this.prevEarthPos.copy(this.earthOrbitCarrier.position);
    this.snapCameraForMode(this.cameraMode, true);

    // Pointer interaction listeners
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.handlePointerDown);
    dom.addEventListener('pointerup', this.handlePointerUp);
    dom.addEventListener('pointermove', this.handlePointerMove);
    dom.addEventListener('pointerleave', this.handlePointerLeave);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.animate();
  }

  private getOrbitAU(): number {
    return this.scaleMode === 'true' ? TRUE_AU_IN_RE : DIAGRAM_ORBIT_AU;
  }

  private getEarthScale(): number {
    return this.scaleMode === 'true' ? 1.0 : DIAGRAM_EARTH_SCALE;
  }

  private getSunRadius(): number {
    return this.scaleMode === 'true' ? TRUE_SUN_RADIUS_IN_RE : DIAGRAM_SUN_RADIUS;
  }

  private buildStarfield(): THREE.Points {
    const count = 2800;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const radius = 260_000;
    for (let i = 0; i < count; i++) {
      const u = Math.random();
      const v = Math.random();
      const theta = u * 2 * Math.PI;
      const phi = Math.acos(2 * v - 1);
      positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = radius * Math.cos(phi);
      positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);

      const tint = Math.random();
      let cr = 0.86;
      let cg = 0.91;
      let cb = 1.0;
      if (tint < 0.25) {
        cr = 1.0;
        cg = 0.85;
        cb = 0.68;
      } else if (tint < 0.55) {
        cr = 0.97;
        cg = 0.98;
        cb = 1.0;
      }
      const brightness = 0.45 + Math.random() * 0.55;
      colors[i * 3] = cr * brightness;
      colors[i * 3 + 1] = cg * brightness;
      colors[i * 3 + 2] = cb * brightness;
    }

    const starCanvas = document.createElement('canvas');
    starCanvas.width = 32;
    starCanvas.height = 32;
    const sCtx = starCanvas.getContext('2d')!;
    const sGrad = sCtx.createRadialGradient(16, 16, 0, 16, 16, 16);
    sGrad.addColorStop(0, 'rgba(255,255,255,1)');
    sGrad.addColorStop(0.35, 'rgba(255,255,255,0.85)');
    sGrad.addColorStop(1, 'rgba(255,255,255,0)');
    sCtx.fillStyle = sGrad;
    sCtx.fillRect(0, 0, 32, 32);
    const starTex = new THREE.CanvasTexture(starCanvas);

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 3.1,
      map: starTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      sizeAttenuation: false, // Crisp fixed-pixel stars at infinite distance across all zoom levels!
    });
    const pts = new THREE.Points(geom, mat);
    pts.frustumCulled = false;
    return pts;
  }

  private buildAxisIndicators(): THREE.Group {
    const g = new THREE.Group();
    const len = 1.72;

    const rod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.015, len * 2, 16),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9 }),
    );
    g.add(rod);

    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.06, 0.18, 20),
      new THREE.MeshBasicMaterial({ color: 0x7dd3fc }),
    );
    cone.position.y = len + 0.08;
    g.add(cone);

    const nLabel = makeTextSprite('N · Polaris Axis', null, '#38bdf8');
    nLabel.scale.set(1.3, 0.26, 1);
    nLabel.position.set(0, len + 0.36, 0);
    this.northPoleLabelSprite = nLabel;
    g.add(nLabel);

    const eqRingPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      eqRingPts.push(new THREE.Vector3(Math.cos(a) * 1.24, 0, Math.sin(a) * 1.24));
    }
    const eqPlaneRing = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(eqRingPts),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.25 }),
    );
    g.add(eqPlaneRing);

    return g;
  }

  private buildObserverPin(): THREE.Group {
    const group = new THREE.Group();
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(0.036, 20, 20),
      new THREE.MeshBasicMaterial({ color: 0x10b981 }),
    );
    group.add(dot);

    const horizonDisc = new THREE.Mesh(
      new THREE.RingGeometry(0.065, 0.14, 36),
      new THREE.MeshBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0.44,
        side: THREE.DoubleSide,
      }),
    );
    horizonDisc.rotation.x = -Math.PI / 2;
    horizonDisc.position.y = 0.008;
    group.add(horizonDisc);

    const zenithShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, 0.3, 12),
      new THREE.MeshBasicMaterial({ color: 0x6ee7b7 }),
    );
    zenithShaft.position.y = 0.15;
    group.add(zenithShaft);

    const zenithTip = new THREE.Mesh(
      new THREE.ConeGeometry(0.028, 0.075, 16),
      new THREE.MeshBasicMaterial({ color: 0x34d399 }),
    );
    zenithTip.position.y = 0.31;
    group.add(zenithTip);

    return group;
  }

  private buildSubsolarMarker(): THREE.Group {
    const group = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.05, 0.088, 32),
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.014;
    group.add(ring);

    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.007, 0.015, 0.38, 12),
      new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.8 }),
    );
    beam.position.y = 0.19;
    group.add(beam);

    return group;
  }

  private buildParallelSunRays(): THREE.Group {
    const g = new THREE.Group();
    const offsets = [-0.76, -0.42, 0, 0.42, 0.76];
    const startX = 2.95;
    const endX = 1.14;

    for (const oy of offsets) {
      const mat = new THREE.LineBasicMaterial({
        color: oy === 0 ? 0xfde047 : 0xf59e0b,
        transparent: true,
        opacity: oy === 0 ? 0.76 : 0.46,
      });
      const geom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(startX, oy, 0),
        new THREE.Vector3(endX, oy, 0),
      ]);
      g.add(new THREE.Line(geom, mat));

      const tip = new THREE.Mesh(
        new THREE.ConeGeometry(0.038, 0.12, 12),
        new THREE.MeshBasicMaterial({
          color: oy === 0 ? 0xfde047 : 0xf59e0b,
          transparent: true,
          opacity: oy === 0 ? 0.86 : 0.58,
        }),
      );
      tip.rotation.z = Math.PI / 2;
      tip.position.set(endX, oy, 0);
      g.add(tip);
    }

    return g;
  }

  private rebuildLatitudeCircles(obliquityDeg: number) {
    while (this.latCirclesGroup.children.length > 0) {
      const c = this.latCirclesGroup.children[0];
      this.latCirclesGroup.remove(c);
      if (c instanceof THREE.Line) {
        c.geometry.dispose();
        (c.material as THREE.Material).dispose();
      }
    }

    const r = EARTH_BASE_RADIUS * 1.006;
    this.latCirclesGroup.add(createLatitudeRing(0, r, 0x38bdf8, 0.85, false));

    const eps = Math.abs(obliquityDeg);
    if (eps > 1.5 && eps < 88.5) {
      this.latCirclesGroup.add(createLatitudeRing(eps, r, 0xfbbf24, 0.74, true));
      this.latCirclesGroup.add(createLatitudeRing(-eps, r, 0xfbbf24, 0.74, true));
      const polarLat = 90 - eps;
      this.latCirclesGroup.add(createLatitudeRing(polarLat, r, 0x67e8f9, 0.74, true));
      this.latCirclesGroup.add(createLatitudeRing(-polarLat, r, 0x67e8f9, 0.74, true));
    }

    const arcPts: THREE.Vector3[] = [];
    const arcR = 1.38;
    const steps = 24;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * obliquityDeg * DEG2RAD;
      arcPts.push(new THREE.Vector3(0, arcR * Math.cos(a), -arcR * Math.sin(a)));
    }
    this.tiltArcMesh.geometry.dispose();
    this.tiltArcMesh.geometry = new THREE.BufferGeometry().setFromPoints(arcPts);

    this.currentObliquityBuilt = obliquityDeg;
  }

  private getOrbitVisualPos(orb: OrbitalState, exaggerateEcc: boolean): THREE.Vector3 {
    const auScale = this.getOrbitAU();
    if (!exaggerateEcc) {
      return new THREE.Vector3(
        orb.earthPositionAU.x * auScale,
        orb.earthPositionAU.y * auScale,
        orb.earthPositionAU.z * auScale,
      );
    }
    // Exaggerate eccentricity by 9× strictly when the user enables Exaggerate Ellipse in Lab settings
    const dr = (orb.distanceAU - 1.0) * 9.0;
    const rVis = (1.0 + dr) * auScale;
    const len = Math.hypot(orb.earthPositionAU.x, orb.earthPositionAU.z) || 1;
    return new THREE.Vector3(
      (orb.earthPositionAU.x / len) * rVis,
      0,
      (orb.earthPositionAU.z / len) * rVis,
    );
  }

  private clearGroup(g: THREE.Group) {
    while (g.children.length > 0) {
      const c = g.children[0];
      g.remove(c);
      if (c instanceof THREE.Mesh || c instanceof THREE.Line) {
        c.geometry.dispose();
        if (Array.isArray(c.material)) {
          c.material.forEach((m) => m.dispose());
        } else {
          c.material.dispose();
        }
      } else if (c instanceof THREE.Sprite) {
        c.material.map?.dispose();
        c.material.dispose();
      }
    }
  }

  private applyScaleGeometry() {
    const au = this.getOrbitAU();
    const sunR = this.getSunRadius();
    const earthScale = this.getEarthScale();

    this.sunMesh.scale.setScalar(sunR);
    this.earthBodyScaleGroup.scale.setScalar(earthScale);
    this.moonSystemGroup.visible = this.scaleMode === 'true';

    // Adjust OrbitControls bounds cleanly for each scale
    if (this.scaleMode === 'true') {
      this.controls.minDistance = 1.75;
      this.controls.maxDistance = au * 4.5;
    } else {
      this.controls.minDistance = 3.1;
      this.controls.maxDistance = 135;
    }

    // Update Earth-to-Sun dashed radial line dash sizes proportionally to AU scale
    const lineMat = this.earthToSunLine.material as THREE.LineDashedMaterial;
    lineMat.dashSize = au * 0.025;
    lineMat.gapSize = au * 0.018;

    this.rebuildOrbitTrack();
  }

  private rebuildOrbitTrack() {
    const key = `${this.scaleMode}|${this.options.exaggerateEccentricity}`;
    if (key === this.lastOrbitBuildKey) return;
    this.lastOrbitBuildKey = key;

    this.clearGroup(this.eclipticGridGroup);
    this.clearGroup(this.orbitRingGroup);
    this.clearGroup(this.orbitMilestonesGroup);
    this.clearGroup(this.orbitLabelsGroup);
    this.clearGroup(this.innerPlanetsGroup);

    const au = this.getOrbitAU();
    const exaggerateEcc = this.options.exaggerateEccentricity;

    // 1) Ecliptic concentric subtle reference grid & cardinal axes
    const gridFactors = this.scaleMode === 'true' ? [0.5, 1.0, 1.5] : [0.52, 1.0, 1.48];
    for (const f of gridFactors) {
      const r = au * f;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 128; i++) {
        const a = (i / 128) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * r, -au * 0.001, Math.sin(a) * r));
      }
      this.eclipticGridGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: 0x334155, transparent: true, opacity: f === 1.0 ? 0.12 : 0.18 }),
        ),
      );
    }

    const axisSpan = au * 1.55;
    for (const [a, b] of [
      [new THREE.Vector3(-axisSpan, -au * 0.001, 0), new THREE.Vector3(axisSpan, -au * 0.001, 0)],
      [new THREE.Vector3(0, -au * 0.001, -axisSpan), new THREE.Vector3(0, -au * 0.001, axisSpan)],
    ]) {
      this.eclipticGridGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([a, b]),
          new THREE.LineBasicMaterial({ color: 0x1e293b, transparent: true, opacity: 0.45 }),
        ),
      );
    }

    // 2) Inner Solar System context rings (Mercury, Venus, Mars) in True 1:1 Scale!
    if (this.scaleMode === 'true') {
      for (const p of INNER_PLANET_ORBITS) {
        const r = au * p.au;
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i <= 144; i++) {
          const a = (i / 144) * Math.PI * 2;
          pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
        }
        const ring = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: p.color, transparent: true, opacity: 0.24 }),
        );
        this.innerPlanetsGroup.add(ring);

        const label = makeTextSprite(p.name, null, p.labelColor);
        const rad = p.angleDeg * DEG2RAD;
        label.position.set(Math.cos(rad) * r, au * 0.02, Math.sin(rad) * r);
        label.scale.set(au * 0.18, au * 0.036, 1);
        this.innerPlanetsGroup.add(label);
      }
    }

    // 3) Earth's actual Keplerian elliptical orbit curve
    const pts: THREE.Vector3[] = [];
    const samples = 260;
    for (let i = 0; i <= samples; i++) {
      const doy = 1 + (i / samples) * 365;
      const st = computeOrbitalState(doy, 12);
      pts.push(this.getOrbitVisualPos(st, exaggerateEcc));
    }

    const trackLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.65 }),
    );
    this.orbitRingGroup.add(trackLine);

    // Apsidal Line connecting Perihelion (Jan 3) <-> Sun <-> Ellipse Center <-> Aphelion (Jul 4)
    const periPos = this.getOrbitVisualPos(computeOrbitalState(PERIHELION_DOY, 12), exaggerateEcc);
    const aphPos = this.getOrbitVisualPos(computeOrbitalState(APHELION_DOY, 12), exaggerateEcc);
    const apsidalLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([periPos, aphPos]),
      new THREE.LineDashedMaterial({
        color: 0xf472b6,
        transparent: true,
        opacity: 0.32,
        dashSize: au * 0.02,
        gapSize: au * 0.015,
      }),
    );
    apsidalLine.computeLineDistances();
    this.orbitRingGroup.add(apsidalLine);

    // Geometric Ellipse Center Crosshair (+) showing the real 2.50M km offset from the Sun!
    const ellipseCenter = periPos.clone().add(aphPos).multiplyScalar(0.5);
    const crossSize = au * 0.016;
    const crossGeom = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(ellipseCenter.x - crossSize, 0, ellipseCenter.z),
      new THREE.Vector3(ellipseCenter.x + crossSize, 0, ellipseCenter.z),
      new THREE.Vector3(ellipseCenter.x, 0, ellipseCenter.z - crossSize),
      new THREE.Vector3(ellipseCenter.x, 0, ellipseCenter.z + crossSize),
    ]);
    this.orbitMilestonesGroup.add(
      new THREE.LineSegments(
        crossGeom,
        new THREE.LineBasicMaterial({ color: 0xf472b6, transparent: true, opacity: 0.72 }),
      ),
    );

    // Direction arrows along Earth's orbit
    const arrowDays = [35, 125, 220, 310];
    for (const d of arrowDays) {
      const p0 = this.getOrbitVisualPos(computeOrbitalState(d, 12), exaggerateEcc);
      const p1 = this.getOrbitVisualPos(computeOrbitalState(d + 2, 12), exaggerateEcc);
      const dir = p1.clone().sub(p0).normalize();
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(au * 0.012, au * 0.036, 12),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.72 }),
      );
      cone.position.copy(p0);
      cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      this.orbitMilestonesGroup.add(cone);
    }

    // Seasonal & Apsidal milestones scaled cleanly to AU
    const milestones: Array<{ doy: number; title: string; sub: string; color: string; hex: number; yFactor: number }> = [
      { doy: MARCH_EQUINOX_DOY, title: 'March Equinox', sub: 'Mar 20 · 12h Day', color: '#34d399', hex: 0x34d399, yFactor: 0.095 },
      { doy: JUNE_SOLSTICE_DOY, title: 'June Solstice', sub: 'Jun 21 · N. Summer', color: '#fbbf24', hex: 0xfbbf24, yFactor: 0.095 },
      { doy: SEPTEMBER_EQUINOX_DOY, title: 'Sept Equinox', sub: 'Sep 22 · 12h Day', color: '#f97316', hex: 0xf97316, yFactor: 0.095 },
      { doy: DECEMBER_SOLSTICE_DOY, title: 'Dec Solstice', sub: 'Dec 21 · S. Summer', color: '#60a5fa', hex: 0x60a5fa, yFactor: 0.095 },
      { doy: PERIHELION_DOY, title: 'Perihelion', sub: 'Jan 3 · 147.1M km', color: '#f472b6', hex: 0xf472b6, yFactor: -0.09 },
      { doy: APHELION_DOY, title: 'Aphelion', sub: 'Jul 4 · 152.1M km', color: '#a78bfa', hex: 0xa78bfa, yFactor: -0.09 },
    ];

    for (const m of milestones) {
      const pos = this.getOrbitVisualPos(computeOrbitalState(m.doy, 12), exaggerateEcc);
      const marker = new THREE.Mesh(
        new THREE.SphereGeometry(au * 0.012, 16, 16),
        new THREE.MeshBasicMaterial({ color: m.hex }),
      );
      marker.position.copy(pos);
      this.orbitMilestonesGroup.add(marker);

      const sprite = makeTextSprite(m.title, m.sub, m.color);
      sprite.scale.set(au * 0.21, au * 0.062, 1);
      sprite.position.copy(pos).multiplyScalar(1.11);
      sprite.position.y = au * m.yFactor;
      this.orbitLabelsGroup.add(sprite);
    }

    // Label true Sun scale in True 1:1 Orbit View
    if (this.scaleMode === 'true') {
      const sunLbl = makeTextSprite('Sun · 1.39M km', '109× Earth width', '#fbbf24');
      sunLbl.scale.set(au * 0.18, au * 0.052, 1);
      sunLbl.position.set(0, -au * 0.075, 0);
      this.orbitLabelsGroup.add(sunLbl);
    }

    this.syncOverlayVisibility();
  }

  private syncOverlayVisibility() {
    const isOrbitView = this.cameraMode === 'orbit';
    this.orbitLabelsGroup.visible = isOrbitView && this.options.showOrbitLabels;
    this.orbitMilestonesGroup.visible = isOrbitView;
    this.innerPlanetsGroup.visible = this.scaleMode === 'true' && isOrbitView;
    if (this.northPoleLabelSprite) {
      this.northPoleLabelSprite.visible = this.cameraMode !== 'north-pole' && this.cameraMode !== 'sun-view';
    }
  }

  public updateState(orbital: OrbitalState, latitudeDeg: number, longitudeDeg: number) {
    this.currentOrbital = orbital;
    this.currentLat = latitudeDeg;
    this.currentLon = longitudeDeg;

    if (Math.abs(orbital.obliquityDeg - this.currentObliquityBuilt) > 0.05) {
      this.rebuildLatitudeCircles(orbital.obliquityDeg);
    }

    // 1) Move Earth along orbit
    const newEarthPos = this.getOrbitVisualPos(orbital, this.options.exaggerateEccentricity);
    const deltaMove = newEarthPos.clone().sub(this.prevEarthPos);
    this.earthOrbitCarrier.position.copy(newEarthPos);

    // Keep camera smoothly riding along with Earth in Earth-centered modes
    if (this.cameraMode !== 'orbit' && !this.flight.active) {
      this.controls.target.add(deltaMove);
      this.camera.position.add(deltaMove);
    }
    this.prevEarthPos.copy(newEarthPos);

    // 2) Apply Earth axial tilt (fixed inertial orientation in world space!)
    this.earthTiltGroup.rotation.x = -orbital.obliquityDeg * DEG2RAD;

    // 3) Apply exact daily spin rotation
    this.earthSpinGroup.rotation.y = orbital.earthSpinRotationRad;

    // 4) Update Moon along its true 384,400 km orbit
    const moonX = Math.cos(orbital.moonOrbitAngleRad) * TRUE_MOON_ORBIT_IN_RE;
    const moonZ = -Math.sin(orbital.moonOrbitAngleRad) * TRUE_MOON_ORBIT_IN_RE;
    this.moonMesh.position.set(moonX, 0, moonZ);
    this.moonReticleSprite.position.set(moonX, 0, moonZ);

    // 5) Update shader Sun direction (exact parallel far-field solar ray direction!)
    const sunDir = new THREE.Vector3(
      orbital.sunDirectionWorld.x,
      orbital.sunDirectionWorld.y,
      orbital.sunDirectionWorld.z,
    ).normalize();
    this.earthMat.uniforms.uSunDir.value.copy(sunDir);
    this.cloudsMat.uniforms.uSunDir.value.copy(sunDir);
    this.atmoMat.uniforms.uSunDir.value.copy(sunDir);
    this.moonMat.uniforms.uSunDir.value.copy(sunDir);

    // 6) Orient parallel sunbeams toward Sun direction
    const sunAngle = Math.atan2(-sunDir.z, sunDir.x);
    this.sunRaysGroup.rotation.y = sunAngle;

    // 7) Update Earth-to-Sun dashed radial line
    const linePos = this.earthToSunLine.geometry.attributes.position as THREE.BufferAttribute;
    linePos.setXYZ(0, 0, 0, 0);
    linePos.setXYZ(1, newEarthPos.x, newEarthPos.y, newEarthPos.z);
    linePos.needsUpdate = true;
    this.earthToSunLine.computeLineDistances();

    // 8) Position observer pin & subsolar marker on unit Earth surface
    const pinVec = latLonToSphereVec3(latitudeDeg, longitudeDeg, EARTH_BASE_RADIUS * 1.008);
    const pinPos = new THREE.Vector3(pinVec.x, pinVec.y, pinVec.z);
    this.observerPinGroup.position.copy(pinPos);
    this.observerPinGroup.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      pinPos.clone().normalize(),
    );

    const subVec = latLonToSphereVec3(orbital.subsolarLatDeg, orbital.subsolarLonDeg, EARTH_BASE_RADIUS * 1.008);
    const subPos = new THREE.Vector3(subVec.x, subVec.y, subVec.z);
    this.subsolarGroup.position.copy(subPos);
    this.subsolarGroup.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      subPos.clone().normalize(),
    );

    // Maintain perpendicular side-on orientation smoothly in Side Tilt mode
    if (this.cameraMode === 'tilt' && !this.isUserDragging && !this.flight.active) {
      const dist = this.camera.position.distanceTo(newEarthPos);
      const minD = 3.85 * this.getEarthScale();
      const sideDir = new THREE.Vector3(-sunDir.z, 0.08, sunDir.x).normalize();
      const targetCam = newEarthPos.clone().add(sideDir.multiplyScalar(Math.max(dist, minD)));
      this.camera.position.lerp(targetCam, 0.08);
      this.controls.target.lerp(newEarthPos, 0.14);
    }
  }

  public setScaleMode(mode: SpaceScaleMode) {
    if (mode === this.scaleMode) return;
    this.scaleMode = mode;
    this.applyScaleGeometry();
    this.updateState(this.currentOrbital, this.currentLat, this.currentLon);
    this.prevEarthPos.copy(this.earthOrbitCarrier.position);
    // Re-frame camera cleanly for the new scale instantly so the transition never clips across 20,000 units unexpectedly
    this.snapCameraForMode(this.cameraMode, true);
  }

  public setOptions(opts: Partial<SpaceVisualOptions>) {
    this.options = { ...this.options, ...opts };
    this.cloudsMesh.visible = this.options.showClouds;
    this.axisGroup.visible = this.options.showAxis;
    this.eclipticNormalGroup.visible = this.options.showAxis;
    this.latCirclesGroup.visible = this.options.showLatCircles;
    this.sunRaysGroup.visible = this.options.showSunRays;
    this.earthMat.uniforms.uShowNightLights.value = this.options.showNightLights ? 1.0 : 0.0;
    this.syncOverlayVisibility();

    const wantKey = `${this.scaleMode}|${this.options.exaggerateEccentricity}`;
    if (wantKey !== this.lastOrbitBuildKey) {
      this.rebuildOrbitTrack();
      this.updateState(this.currentOrbital, this.currentLat, this.currentLon);
    }
  }

  public setCameraMode(mode: SpaceCameraMode) {
    this.cameraMode = mode;
    this.syncOverlayVisibility();
    this.snapCameraForMode(mode, false);
  }

  public focusOnObserver() {
    this.cameraMode = 'earth';
    this.syncOverlayVisibility();
    const earthPos = this.earthOrbitCarrier.position.clone();
    const pinWorld = new THREE.Vector3();
    this.observerPinGroup.getWorldPosition(pinWorld);
    const outward = pinWorld.sub(earthPos).normalize();
    this.startCameraFlight(earthPos, outward, 3.6 * this.getEarthScale(), true, false);
  }

  private snapCameraForMode(mode: SpaceCameraMode, instant: boolean) {
    const earthPos = this.earthOrbitCarrier.position.clone();
    const sunDir = new THREE.Vector3(
      this.currentOrbital.sunDirectionWorld.x,
      0,
      this.currentOrbital.sunDirectionWorld.z,
    ).normalize();
    const eScale = this.getEarthScale();
    const au = this.getOrbitAU();

    let target = new THREE.Vector3();
    let dir = new THREE.Vector3(0, 0.5, 1).normalize();
    let dist = 10;
    let trackEarth = true;

    if (mode === 'orbit') {
      trackEarth = false;
      const aspect = Math.max(this.camera.aspect || 1.1, 0.72);
      // Scale distance smoothly with aspect ratio so March/Sept Equinox labels & Mars ring fit cleanly inside Split View
      const zoomFactor = Math.max(1.12, 1.62 / aspect);
      target.set(0, -au * 0.08, au * 0.08);
      const camVec = new THREE.Vector3(0.18, 1.78, 2.42).multiplyScalar(au * zoomFactor);
      dir.copy(camVec).normalize();
      dist = camVec.length();
    } else if (mode === 'earth-moon') {
      // Frame the ENTIRE true 384,400 km (60.34 R_E radius -> 120.7 R_E diameter) Earth-Moon orbit + Moon reticle!
      const aspect = Math.max(this.camera.aspect || 1.1, 0.72);
      const side = new THREE.Vector3(-sunDir.z, 0, sunDir.x).normalize();
      target.copy(earthPos);
      dir = side
        .multiplyScalar(0.38)
        .add(new THREE.Vector3(0, 0.85, 0))
        .add(sunDir.clone().multiplyScalar(0.36))
        .normalize();
      dist = this.scaleMode === 'true' ? Math.max(210, 235 / aspect) : 14.5;
    } else if (mode === 'sun-view') {
      // Exact Apollo-style limb framing: Earth's glowing blue sunrise limb fills the lower-left foreground
      // while the real 0.53° blazing Sun shines cleanly in the upper-right across 150M km!
      const side = new THREE.Vector3(-sunDir.z, 0, sunDir.x).normalize();
      const targetOffset = sunDir
        .clone()
        .multiplyScalar(eScale * 1.34)
        .add(side.clone().multiplyScalar(eScale * 0.66))
        .add(new THREE.Vector3(0, eScale * 0.25, 0));
      target.copy(earthPos).add(targetOffset);
      dir = sunDir
        .clone()
        .multiplyScalar(-1.0)
        .add(side.multiplyScalar(0.14))
        .add(new THREE.Vector3(0, 0.06, 0))
        .normalize();
      dist = 5.0 * eScale;
      this.startCameraFlight(target, dir, dist, true, instant, targetOffset);
      return;
    } else if (mode === 'earth') {
      const side = new THREE.Vector3(-sunDir.z, 0, sunDir.x).normalize();
      target.copy(earthPos);
      dir = sunDir
        .clone()
        .multiplyScalar(0.48)
        .add(side.multiplyScalar(0.8))
        .add(new THREE.Vector3(0, 0.34, 0))
        .normalize();
      dist = 3.9 * eScale;
    } else if (mode === 'tilt') {
      const side = new THREE.Vector3(-sunDir.z, 0.08, sunDir.x).normalize();
      target.copy(earthPos);
      dir.copy(side);
      dist = 4.05 * eScale;
    } else if (mode === 'north-pole') {
      const pole = new THREE.Vector3(
        this.currentOrbital.northPoleWorld.x,
        this.currentOrbital.northPoleWorld.y,
        this.currentOrbital.northPoleWorld.z,
      ).normalize();
      target.copy(earthPos);
      dir = pole.add(new THREE.Vector3(0.03, 0, 0.03)).normalize();
      dist = 4.0 * eScale;
    }

    this.startCameraFlight(target, dir, dist, trackEarth, instant);
  }

  private startCameraFlight(
    endTarget: THREE.Vector3,
    endDir: THREE.Vector3,
    endDist: number,
    trackEarthAtEnd: boolean,
    instant: boolean,
    targetOffsetFromEarth: THREE.Vector3 = new THREE.Vector3(),
  ) {
    if (instant) {
      this.flight.active = false;
      this.controls.target.copy(endTarget);
      this.camera.position.copy(endTarget).add(endDir.clone().multiplyScalar(endDist));
      this.controls.update();
      return;
    }

    const startTarget = this.controls.target.clone();
    const offset = this.camera.position.clone().sub(startTarget);
    const startDist = Math.max(offset.length(), 0.5);
    const startDir = offset.clone().divideScalar(startDist);

    const scaleRatio = Math.max(startDist / endDist, endDist / startDist);
    const duration = scaleRatio > 20 ? 1.25 : 0.72;

    this.flight = {
      active: true,
      elapsed: 0,
      duration,
      startTarget,
      endTarget: endTarget.clone(),
      targetOffsetFromEarth: targetOffsetFromEarth.clone(),
      startDir,
      endDir: endDir.clone().normalize(),
      startDist,
      endDist,
      trackEarthAtEnd,
    };
  }

  private raycastEarth(clientX: number, clientY: number): { lat: number; lon: number } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);

    const hits = this.raycaster.intersectObject(this.earthMesh, false);
    if (hits.length === 0) return null;

    const localPoint = this.earthSpinGroup.worldToLocal(hits[0].point.clone());
    const { latitudeDeg, longitudeDeg } = sphereVec3ToLatLon(localPoint);
    return { lat: latitudeDeg, lon: longitudeDeg };
  }

  private handlePointerDown = (e: PointerEvent) => {
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
  };

  private handlePointerUp = (e: PointerEvent) => {
    const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (dist > 6) return;

    const hit = this.raycastEarth(e.clientX, e.clientY);
    if (hit) {
      this.callbacks.onPickLocation(hit.lat, hit.lon);
    }
  };

  private handlePointerMove = (e: PointerEvent) => {
    const hit = this.raycastEarth(e.clientX, e.clientY);
    this.renderer.domElement.style.cursor = hit ? 'crosshair' : 'grab';
    if (this.callbacks.onHoverCoords) {
      this.callbacks.onHoverCoords(hit ? { ...hit, clientX: e.clientX, clientY: e.clientY } : null);
    }
  };

  private handlePointerLeave = () => {
    if (this.callbacks.onHoverCoords) {
      this.callbacks.onHoverCoords(null);
    }
  };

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

    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;

    this.sunMat.uniforms.uTime.value = elapsed;
    this.cloudsMesh.rotation.y += dt * 0.012;

    // Smooth logarithmic Powers-of-Ten camera flight
    if (this.flight.active) {
      this.flight.elapsed += dt;
      const t = Math.min(1, this.flight.elapsed / this.flight.duration);
      const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

      // Dynamically follow Earth (including offset for Earth → Sun sightline!) while flying in
      if (this.flight.trackEarthAtEnd) {
        this.flight.endTarget.copy(this.earthOrbitCarrier.position).add(this.flight.targetOffsetFromEarth);
      }

      const logDist = THREE.MathUtils.lerp(Math.log(this.flight.startDist), Math.log(this.flight.endDist), ease);
      const curDist = Math.exp(logDist);

      // Move target faster when zooming IN so Earth centers cleanly before arrival
      const targetEase = this.flight.endDist < this.flight.startDist ? Math.pow(ease, 0.45) : Math.pow(ease, 1.4);
      const curTarget = new THREE.Vector3().lerpVectors(this.flight.startTarget, this.flight.endTarget, targetEase);

      const curDir = new THREE.Vector3().lerpVectors(this.flight.startDir, this.flight.endDir, ease).normalize();

      this.controls.target.copy(curTarget);
      this.camera.position.copy(curTarget).add(curDir.multiplyScalar(curDist));

      if (t >= 1) {
        this.flight.active = false;
      }
    }

    this.controls.update();

    // Keep starfield infinitely distant around camera
    this.starfield.position.copy(this.camera.position);

    // Distance-adaptive visual scaling (Sun corona & Earth/Moon targeting reticles across 150M km)
    const earthPos = this.earthOrbitCarrier.position;
    const camDistEarth = this.camera.position.distanceTo(earthPos);
    const camDistSun = this.camera.position.length();
    const sunR = this.getSunRadius();

    if (this.scaleMode === 'true') {
      // At Earth (23,481 R_E away), show natural tight solar glare (~4.2× photosphere) so true 0.53° size shines!
      // When pulled way out to Full Orbit (>35,000 R_E), ensure the tiny true-size Sun remains clearly gleaming.
      const coronaScale = camDistSun > 32_000 ? Math.max(sunR * 4.5, camDistSun * 0.055) : sunR * 4.2;
      this.coronaSprite.scale.set(coronaScale, coronaScale, 1);

      // Earth locator reticle fades in cleanly whenever zoomed beyond ~30 Earth radii
      const showEarthReticle = camDistEarth > 28;
      this.earthReticleSprite.visible = showEarthReticle;
      if (showEarthReticle) {
        const s = camDistEarth * 0.145;
        this.earthReticleSprite.scale.set(s, s * (112 / 256), 1);
        (this.earthReticleSprite.material as THREE.SpriteMaterial).opacity = Math.min(
          0.95,
          (camDistEarth - 28) / 40,
        );
      }

      // Moon locator reticle visible at Earth-Moon distances (25..1800 R_E)
      const showMoonReticle = camDistEarth > 22 && camDistEarth < 1800;
      this.moonReticleSprite.visible = showMoonReticle;
      if (showMoonReticle) {
        const moonWorld = new THREE.Vector3();
        this.moonMesh.getWorldPosition(moonWorld);
        const camDistMoon = this.camera.position.distanceTo(moonWorld);
        const ms = camDistMoon * 0.12;
        this.moonReticleSprite.scale.set(ms, ms * (112 / 256), 1);
        (this.moonReticleSprite.material as THREE.SpriteMaterial).opacity =
          Math.min(0.92, (camDistEarth - 22) / 30) * Math.min(1, (1800 - camDistEarth) / 600);
      }

      // Hide tiny Earth-surface parallel rays & axis when zoomed out thousands of radii in True 1:1 Scale
      const closeToEarth = camDistEarth < 120;
      this.axisGroup.visible = this.options.showAxis && closeToEarth;
      this.eclipticNormalGroup.visible = this.options.showAxis && closeToEarth;
      this.sunRaysGroup.visible = this.options.showSunRays && closeToEarth && this.cameraMode !== 'sun-view';
    } else {
      this.coronaSprite.scale.set(sunR * 5.8, sunR * 5.8, 1);
      this.earthReticleSprite.visible = false;
      this.moonReticleSprite.visible = false;
      this.axisGroup.visible = this.options.showAxis;
      this.eclipticNormalGroup.visible = this.options.showAxis;
      this.sunRaysGroup.visible = this.options.showSunRays && this.cameraMode !== 'sun-view';
    }

    this.renderer.render(this.scene, this.camera);
  };

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    dom.removeEventListener('pointerup', this.handlePointerUp);
    dom.removeEventListener('pointermove', this.handlePointerMove);
    dom.removeEventListener('pointerleave', this.handlePointerLeave);
    this.controls.dispose();
    this.textures.dispose();
    this.renderer.dispose();
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
