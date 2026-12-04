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
  computeOrbitalState,
  latLonToSphereVec3,
  sphereVec3ToLatLon,
  type OrbitalState,
} from '../astronomy/engine';
import {
  createAtmosphereShaderMaterial,
  createCloudsShaderMaterial,
  createEarthShaderMaterial,
  createSunCoronaTexture,
  createSunShaderMaterial,
} from './earthShader';
import { createEarthTextures, type EarthTextureBundle } from './earthTextures';

export type SpaceCameraMode = 'orbit' | 'earth' | 'tilt' | 'north-pole';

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
  onSelectDay?: (dayOfYear: number) => void;
}

const ORBIT_SCALE = 23.0; // 1 AU -> 23 scene units
const EARTH_RADIUS = 1.85;
const SUN_RADIUS = 2.65;

function makeTextSprite(text: string, subtext: string | null, accentColor: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = subtext ? 96 : 64;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Pill backdrop
  const pad = 8;
  const r = 14;
  ctx.fillStyle = 'rgba(7, 12, 24, 0.78)';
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
  ctx.fillText(text, canvas.width / 2, subtext ? 35 : canvas.height / 2);

  if (subtext) {
    ctx.font = '500 17px "JetBrains Mono", monospace';
    ctx.fillStyle = accentColor;
    ctx.fillText(subtext, canvas.width / 2, 65);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(5.6, subtext ? 1.68 : 1.12, 1);
  return sprite;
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
    ? new THREE.LineDashedMaterial({ color, transparent: true, opacity, dashSize: 0.14, gapSize: 0.1 })
    : new THREE.LineBasicMaterial({ color, transparent: true, opacity });
  const line = new THREE.Line(geom, mat);
  if (dashed) line.computeLineDistances();
  return line;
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
  private sunMat: THREE.ShaderMaterial;

  // Scene hierarchy
  private earthOrbitCarrier: THREE.Group;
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
  private orbitRingGroup: THREE.Group;
  private orbitMilestonesGroup: THREE.Group;
  private orbitLabelsGroup: THREE.Group;
  private observerPinGroup: THREE.Group;
  private subsolarGroup: THREE.Group;
  private earthToSunLine: THREE.Line;
  private sunMesh: THREE.Mesh;

  private currentOrbital: OrbitalState;
  private currentLat = 47.4979;
  private currentLon = 19.0402;
  private currentObliquityBuilt = -999;
  private currentExaggerateBuilt = false;
  private cameraMode: SpaceCameraMode = 'orbit';
  private options: SpaceVisualOptions = {
    showClouds: true,
    showAxis: true,
    showLatCircles: true,
    showSunRays: true,
    showOrbitLabels: true,
    showNightLights: true,
    exaggerateEccentricity: false,
  };

  // Camera tracking state
  private desiredTarget = new THREE.Vector3();
  private desiredCamPos = new THREE.Vector3(0, 26, 44);
  private cameraTransitionAlpha = 0;
  private prevEarthPos = new THREE.Vector3();
  private isUserDragging = false;

  // Pointer picking state
  private raycaster = new THREE.Raycaster();
  private pointerDownPos = { x: 0, y: 0 };
  private rafId = 0;
  private clock = new THREE.Clock();
  private resizeObserver: ResizeObserver;
  private disposed = false;

  constructor(container: HTMLElement, initialOrbital: OrbitalState, callbacks: SpaceSceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.currentOrbital = initialOrbital;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#040711');

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 600);
    this.camera.position.set(14, 24, 38);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.minDistance = 3.1;
    this.controls.maxDistance = 120;
    this.controls.addEventListener('start', () => {
      this.isUserDragging = true;
      this.cameraTransitionAlpha = 0;
    });
    this.controls.addEventListener('end', () => {
      this.isUserDragging = false;
    });

    // Build deep space starfield
    this.buildStarfield();

    // Build Sun + corona
    this.sunMat = createSunShaderMaterial();
    this.sunMesh = new THREE.Mesh(new THREE.SphereGeometry(SUN_RADIUS, 48, 48), this.sunMat);
    this.scene.add(this.sunMesh);

    const coronaTex = createSunCoronaTexture();
    const coronaSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: coronaTex,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    );
    coronaSprite.scale.set(SUN_RADIUS * 5.8, SUN_RADIUS * 5.8, 1);
    this.scene.add(coronaSprite);

    // Subtle ecliptic radial reference grid
    this.buildEclipticPlaneGrid();

    // Orbit ring, milestone markers & labels
    this.orbitRingGroup = new THREE.Group();
    this.orbitMilestonesGroup = new THREE.Group();
    this.orbitLabelsGroup = new THREE.Group();
    this.scene.add(this.orbitRingGroup);
    this.scene.add(this.orbitMilestonesGroup);
    this.scene.add(this.orbitLabelsGroup);

    // Earth-to-Sun connecting reference vector line
    const lineGeom = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    this.earthToSunLine = new THREE.Line(
      lineGeom,
      new THREE.LineDashedMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.35,
        dashSize: 0.6,
        gapSize: 0.45,
      }),
    );
    this.scene.add(this.earthToSunLine);

    // Earth hierarchy
    this.earthOrbitCarrier = new THREE.Group();
    this.scene.add(this.earthOrbitCarrier);

    // Ecliptic perpendicular (0° tilt reference rod)
    this.eclipticNormalGroup = new THREE.Group();
    const perpGeom = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, -EARTH_RADIUS * 1.45, 0),
      new THREE.Vector3(0, EARTH_RADIUS * 1.65, 0),
    ]);
    const perpLine = new THREE.Line(
      perpGeom,
      new THREE.LineDashedMaterial({ color: 0x64748b, transparent: true, opacity: 0.55, dashSize: 0.14, gapSize: 0.1 }),
    );
    perpLine.computeLineDistances();
    this.eclipticNormalGroup.add(perpLine);
    this.earthOrbitCarrier.add(this.eclipticNormalGroup);

    // Tilt angle arc between ecliptic normal and North Pole
    this.tiltArcMesh = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9 }),
    );
    this.eclipticNormalGroup.add(this.tiltArcMesh);

    // Tilted Earth frame (rotation.x = -obliquityRad)
    this.earthTiltGroup = new THREE.Group();
    this.earthOrbitCarrier.add(this.earthTiltGroup);

    // Axis rod & North/South pole indicators
    this.axisGroup = this.buildAxisIndicators();
    this.earthTiltGroup.add(this.axisGroup);

    // Latitude circles (Equator, Tropics, Polar Circles) inside tilted frame
    this.latCirclesGroup = new THREE.Group();
    this.earthTiltGroup.add(this.latCirclesGroup);

    // Spinning Earth frame
    this.earthSpinGroup = new THREE.Group();
    this.earthTiltGroup.add(this.earthSpinGroup);

    // Generate Earth textures & shader materials
    this.textures = createEarthTextures();
    this.earthMat = createEarthShaderMaterial(
      this.textures.dayMap,
      this.textures.nightMap,
      this.textures.specularMap,
    );
    this.cloudsMat = createCloudsShaderMaterial(this.textures.cloudsMap);
    this.atmoMat = createAtmosphereShaderMaterial();

    this.earthMesh = new THREE.Mesh(new THREE.SphereGeometry(EARTH_RADIUS, 72, 72), this.earthMat);
    this.earthSpinGroup.add(this.earthMesh);

    this.cloudsMesh = new THREE.Mesh(new THREE.SphereGeometry(EARTH_RADIUS * 1.013, 64, 64), this.cloudsMat);
    this.earthSpinGroup.add(this.cloudsMesh);

    const atmoMesh = new THREE.Mesh(new THREE.SphereGeometry(EARTH_RADIUS * 1.065, 64, 64), this.atmoMat);
    this.earthTiltGroup.add(atmoMesh);

    // Observer pin + local tangent horizon disc inside spinning frame
    this.observerPinGroup = this.buildObserverPin();
    this.earthSpinGroup.add(this.observerPinGroup);

    // Subsolar marker (where Sun is directly at 90° zenith) inside spinning frame
    this.subsolarGroup = this.buildSubsolarMarker();
    this.earthSpinGroup.add(this.subsolarGroup);

    // Parallel sunlight rays group centered on Earth, rotated toward Sun
    this.sunRaysGroup = this.buildParallelSunRays();
    this.earthOrbitCarrier.add(this.sunRaysGroup);

    // Initial state sync
    this.rebuildOrbitTrack(false);
    this.updateState(initialOrbital, this.currentLat, this.currentLon);
    this.prevEarthPos.copy(this.earthOrbitCarrier.position);
    this.snapCameraForMode('orbit', true);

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

  private buildStarfield() {
    const count = 2600;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      // Uniform random direction on sphere of radius 180..260
      const u = Math.random();
      const v = Math.random();
      const theta = u * 2 * Math.PI;
      const phi = Math.acos(2 * v - 1);
      const r = 180 + Math.random() * 80;
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      // Realistic stellar temperatures (blue-white, white, warm amber)
      const tint = Math.random();
      let cr = 0.85;
      let cg = 0.9;
      let cb = 1.0;
      if (tint < 0.25) {
        cr = 1.0;
        cg = 0.84;
        cb = 0.66;
      } else if (tint < 0.55) {
        cr = 0.96;
        cg = 0.97;
        cb = 1.0;
      }
      const brightness = 0.45 + Math.random() * 0.55;
      colors[i * 3] = cr * brightness;
      colors[i * 3 + 1] = cg * brightness;
      colors[i * 3 + 2] = cb * brightness;
    }

    // Circular soft star sprite texture so stars render as crisp round pinpoints, never squares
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
      size: 1.35,
      map: starTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.scene.add(new THREE.Points(geom, mat));
  }

  private buildEclipticPlaneGrid() {
    const group = new THREE.Group();
    // Subtle concentric ecliptic reference rings
    const radii = [12, 23, 34];
    for (const r of radii) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 128; i++) {
        const a = (i / 128) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * r, -0.02, Math.sin(a) * r));
      }
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({
          color: 0x334155,
          transparent: true,
          opacity: r === 23 ? 0.14 : 0.18,
        }),
      );
      group.add(line);
    }

    // Cardinal seasonal crosshairs on ecliptic plane
    const axes = [
      [new THREE.Vector3(-34, -0.02, 0), new THREE.Vector3(34, -0.02, 0)],
      [new THREE.Vector3(0, -0.02, -34), new THREE.Vector3(0, -0.02, 34)],
    ];
    for (const [a, b] of axes) {
      const l = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([a, b]),
        new THREE.LineBasicMaterial({ color: 0x1e293b, transparent: true, opacity: 0.55 }),
      );
      group.add(l);
    }

    this.scene.add(group);
  }

  private buildAxisIndicators(): THREE.Group {
    const g = new THREE.Group();
    const len = EARTH_RADIUS * 1.72;

    // Spin axis cylinder
    const rod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.028, len * 2, 16),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9 }),
    );
    g.add(rod);

    // North pole arrow cone pointing toward Polaris
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.11, 0.34, 20),
      new THREE.MeshBasicMaterial({ color: 0x7dd3fc }),
    );
    cone.position.y = len + 0.14;
    g.add(cone);

    // Tiny N label sprite above North Pole (hidden automatically in top-down North Pole view)
    const nLabel = makeTextSprite('N · Polaris Axis', null, '#38bdf8');
    nLabel.scale.set(2.4, 0.48, 1);
    nLabel.position.set(0, len + 0.65, 0);
    this.northPoleLabelSprite = nLabel;
    g.add(nLabel);

    // Equatorial plane subtle glass halo ring outside Earth
    const eqRingPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      eqRingPts.push(new THREE.Vector3(Math.cos(a) * EARTH_RADIUS * 1.24, 0, Math.sin(a) * EARTH_RADIUS * 1.24));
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

    // Glowing emerald beacon sphere on surface
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(0.068, 20, 20),
      new THREE.MeshBasicMaterial({ color: 0x10b981 }),
    );
    group.add(dot);

    // Outer pulsing ring lying flat on the local tangent horizon plane (XZ in pin local space, +Y = zenith)
    const horizonDisc = new THREE.Mesh(
      new THREE.RingGeometry(0.12, 0.26, 36),
      new THREE.MeshBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
      }),
    );
    horizonDisc.rotation.x = -Math.PI / 2;
    horizonDisc.position.y = 0.015;
    group.add(horizonDisc);

    // Local Zenith normal spike pointing straight up from the observer's feet
    const zenithShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.014, 0.56, 12),
      new THREE.MeshBasicMaterial({ color: 0x6ee7b7 }),
    );
    zenithShaft.position.y = 0.28;
    group.add(zenithShaft);

    const zenithTip = new THREE.Mesh(
      new THREE.ConeGeometry(0.052, 0.14, 16),
      new THREE.MeshBasicMaterial({ color: 0x34d399 }),
    );
    zenithTip.position.y = 0.58;
    group.add(zenithTip);

    return group;
  }

  private buildSubsolarMarker(): THREE.Group {
    const group = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.09, 0.16, 32),
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.025;
    group.add(ring);

    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.028, 0.72, 12),
      new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.8 }),
    );
    beam.position.y = 0.36;
    group.add(beam);

    return group;
  }

  private buildParallelSunRays(): THREE.Group {
    const g = new THREE.Group();
    // Rays travel along -X (from Sun at +X toward Earth at 0) in local group coordinates
    const offsets = [-1.42, -0.78, 0, 0.78, 1.42];
    const startX = EARTH_RADIUS * 3.1;
    const endX = EARTH_RADIUS * 1.14;

    for (const oy of offsets) {
      const mat = new THREE.LineBasicMaterial({
        color: oy === 0 ? 0xfde047 : 0xf59e0b,
        transparent: true,
        opacity: oy === 0 ? 0.75 : 0.45,
      });
      const geom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(startX, oy, 0),
        new THREE.Vector3(endX, oy, 0),
      ]);
      g.add(new THREE.Line(geom, mat));

      // Small arrowhead pointing toward Earth (-X)
      const tip = new THREE.Mesh(
        new THREE.ConeGeometry(0.07, 0.22, 12),
        new THREE.MeshBasicMaterial({
          color: oy === 0 ? 0xfde047 : 0xf59e0b,
          transparent: true,
          opacity: oy === 0 ? 0.85 : 0.58,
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

    const r = EARTH_RADIUS * 1.006;
    // Equator
    this.latCirclesGroup.add(createLatitudeRing(0, r, 0x38bdf8, 0.85, false));

    const eps = Math.abs(obliquityDeg);
    if (eps > 1.5 && eps < 88.5) {
      // Tropic of Cancer & Capricorn
      this.latCirclesGroup.add(createLatitudeRing(eps, r, 0xfbbf24, 0.72, true));
      this.latCirclesGroup.add(createLatitudeRing(-eps, r, 0xfbbf24, 0.72, true));
      // Arctic & Antarctic Circles
      const polarLat = 90 - eps;
      this.latCirclesGroup.add(createLatitudeRing(polarLat, r, 0x67e8f9, 0.72, true));
      this.latCirclesGroup.add(createLatitudeRing(-polarLat, r, 0x67e8f9, 0.72, true));
    }

    // Update tilt angle arc between ecliptic normal (0, 1, 0) and tilted pole (0, cos(ε), -sin(ε))
    const arcPts: THREE.Vector3[] = [];
    const arcR = EARTH_RADIUS * 1.38;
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
    const scale = ORBIT_SCALE;
    if (!exaggerateEcc) {
      return new THREE.Vector3(
        orb.earthPositionAU.x * scale,
        orb.earthPositionAU.y * scale,
        orb.earthPositionAU.z * scale,
      );
    }
    // Exaggerate radial deviation from 1 AU by 9x strictly when user enables visual eccentricity mode
    const dr = (orb.distanceAU - 1.0) * 9.0;
    const rVis = (1.0 + dr) * scale;
    const len = Math.hypot(orb.earthPositionAU.x, orb.earthPositionAU.z) || 1;
    return new THREE.Vector3(
      (orb.earthPositionAU.x / len) * rVis,
      0,
      (orb.earthPositionAU.z / len) * rVis,
    );
  }

  private rebuildOrbitTrack(exaggerateEcc: boolean) {
    while (this.orbitRingGroup.children.length > 0) {
      const c = this.orbitRingGroup.children[0];
      this.orbitRingGroup.remove(c);
    }
    while (this.orbitMilestonesGroup.children.length > 0) {
      const c = this.orbitMilestonesGroup.children[0];
      this.orbitMilestonesGroup.remove(c);
    }
    while (this.orbitLabelsGroup.children.length > 0) {
      const c = this.orbitLabelsGroup.children[0];
      this.orbitLabelsGroup.remove(c);
    }

    const pts: THREE.Vector3[] = [];
    const samples = 240;
    for (let i = 0; i <= samples; i++) {
      const doy = 1 + (i / samples) * 365;
      const st = computeOrbitalState(doy, 12);
      pts.push(this.getOrbitVisualPos(st, exaggerateEcc));
    }

    const trackLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.52 }),
    );
    this.orbitRingGroup.add(trackLine);

    // Direction arrows on orbit showing counter-clockwise orbital motion
    const arrowDays = [35, 125, 220, 310];
    for (const d of arrowDays) {
      const p0 = this.getOrbitVisualPos(computeOrbitalState(d, 12), exaggerateEcc);
      const p1 = this.getOrbitVisualPos(computeOrbitalState(d + 2, 12), exaggerateEcc);
      const dir = p1.clone().sub(p0).normalize();
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(0.28, 0.85, 14),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.72 }),
      );
      cone.position.copy(p0);
      cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      this.orbitRingGroup.add(cone);
    }

    // Seasonal & Apsidal milestones
    const milestones: Array<{ doy: number; title: string; sub: string; color: string; hex: number; yOff: number }> = [
      { doy: MARCH_EQUINOX_DOY, title: 'March Equinox', sub: 'Mar 20 · 12h Day', color: '#34d399', hex: 0x34d399, yOff: 2.3 },
      { doy: JUNE_SOLSTICE_DOY, title: 'June Solstice', sub: 'Jun 21 · N. Summer', color: '#fbbf24', hex: 0xfbbf24, yOff: 2.3 },
      { doy: SEPTEMBER_EQUINOX_DOY, title: 'Sept Equinox', sub: 'Sep 22 · 12h Day', color: '#f97316', hex: 0xf97316, yOff: 2.3 },
      { doy: DECEMBER_SOLSTICE_DOY, title: 'Dec Solstice', sub: 'Dec 21 · S. Summer', color: '#60a5fa', hex: 0x60a5fa, yOff: 2.3 },
      { doy: PERIHELION_DOY, title: 'Perihelion', sub: 'Jan 3 · Closest 147.1M km', color: '#f472b6', hex: 0xf472b6, yOff: -2.0 },
      { doy: APHELION_DOY, title: 'Aphelion', sub: 'Jul 4 · Farthest 152.1M km', color: '#a78bfa', hex: 0xa78bfa, yOff: -2.0 },
    ];

    for (const m of milestones) {
      const pos = this.getOrbitVisualPos(computeOrbitalState(m.doy, 12), exaggerateEcc);
      const marker = new THREE.Mesh(
        new THREE.SphereGeometry(0.28, 16, 16),
        new THREE.MeshBasicMaterial({ color: m.hex }),
      );
      marker.position.copy(pos);
      this.orbitMilestonesGroup.add(marker);

      const sprite = makeTextSprite(m.title, m.sub, m.color);
      sprite.scale.set(4.5, 1.35, 1);
      sprite.position.copy(pos).multiplyScalar(1.1);
      sprite.position.y = m.yOff;
      this.orbitLabelsGroup.add(sprite);
    }

    this.currentExaggerateBuilt = exaggerateEcc;
    this.syncOrbitOverlayVisibility();
  }

  private syncOrbitOverlayVisibility() {
    const isOrbitView = this.cameraMode === 'orbit';
    this.orbitLabelsGroup.visible = isOrbitView && this.options.showOrbitLabels;
    this.orbitMilestonesGroup.visible = isOrbitView;
    if (this.northPoleLabelSprite) {
      this.northPoleLabelSprite.visible = this.cameraMode !== 'north-pole';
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

    // Keep camera smoothly following Earth when in Earth/Tilt/Pole modes!
    if (this.cameraMode !== 'orbit' && this.cameraTransitionAlpha <= 0.001) {
      this.controls.target.add(deltaMove);
      this.camera.position.add(deltaMove);
    }
    this.prevEarthPos.copy(newEarthPos);

    // 2) Apply Earth axial tilt (fixed inertial orientation in world space!)
    this.earthTiltGroup.rotation.x = -orbital.obliquityDeg * DEG2RAD;

    // 3) Apply exact daily spin rotation
    this.earthSpinGroup.rotation.y = orbital.earthSpinRotationRad;

    // 4) Update shader Sun direction (exact parallel far-field solar ray direction!)
    const sunDir = new THREE.Vector3(
      orbital.sunDirectionWorld.x,
      orbital.sunDirectionWorld.y,
      orbital.sunDirectionWorld.z,
    ).normalize();
    this.earthMat.uniforms.uSunDir.value.copy(sunDir);
    this.cloudsMat.uniforms.uSunDir.value.copy(sunDir);
    this.atmoMat.uniforms.uSunDir.value.copy(sunDir);

    // 5) Orient parallel sunbeams to come straight from Sun direction onto Earth
    const sunAngle = Math.atan2(-sunDir.z, sunDir.x);
    this.sunRaysGroup.rotation.y = sunAngle;

    // 6) Update Earth-to-Sun dashed radial line
    const linePos = this.earthToSunLine.geometry.attributes.position as THREE.BufferAttribute;
    linePos.setXYZ(0, 0, 0, 0);
    linePos.setXYZ(1, newEarthPos.x, newEarthPos.y, newEarthPos.z);
    linePos.needsUpdate = true;
    this.earthToSunLine.computeLineDistances();

    // 7) Position user's observer pin & local zenith normal on Earth's surface
    const pinVec = latLonToSphereVec3(latitudeDeg, longitudeDeg, EARTH_RADIUS * 1.008);
    const pinPos = new THREE.Vector3(pinVec.x, pinVec.y, pinVec.z);
    this.observerPinGroup.position.copy(pinPos);
    this.observerPinGroup.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      pinPos.clone().normalize(),
    );

    // 8) Position subsolar zenith marker on Earth's surface
    const subVec = latLonToSphereVec3(orbital.subsolarLatDeg, orbital.subsolarLonDeg, EARTH_RADIUS * 1.008);
    const subPos = new THREE.Vector3(subVec.x, subVec.y, subVec.z);
    this.subsolarGroup.position.copy(subPos);
    this.subsolarGroup.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      subPos.clone().normalize(),
    );

    // If locked in 'tilt' mode and not currently dragging, subtly maintain side-on perpendicular orientation
    if (this.cameraMode === 'tilt' && !this.isUserDragging && this.cameraTransitionAlpha <= 0.001) {
      const dist = this.camera.position.distanceTo(newEarthPos);
      const sideDir = new THREE.Vector3(-sunDir.z, 0.08, sunDir.x).normalize();
      const targetCam = newEarthPos.clone().add(sideDir.multiplyScalar(Math.max(dist, 6.4)));
      this.camera.position.lerp(targetCam, 0.08);
      this.controls.target.lerp(newEarthPos, 0.14);
    }
  }

  public setOptions(opts: Partial<SpaceVisualOptions>) {
    this.options = { ...this.options, ...opts };
    this.cloudsMesh.visible = this.options.showClouds;
    this.axisGroup.visible = this.options.showAxis;
    this.eclipticNormalGroup.visible = this.options.showAxis;
    this.latCirclesGroup.visible = this.options.showLatCircles;
    this.sunRaysGroup.visible = this.options.showSunRays;
    this.syncOrbitOverlayVisibility();
    this.earthMat.uniforms.uShowNightLights.value = this.options.showNightLights ? 1.0 : 0.0;

    if (this.options.exaggerateEccentricity !== this.currentExaggerateBuilt) {
      this.rebuildOrbitTrack(this.options.exaggerateEccentricity);
      this.updateState(this.currentOrbital, this.currentLat, this.currentLon);
    }
  }

  public setCameraMode(mode: SpaceCameraMode) {
    this.cameraMode = mode;
    this.syncOrbitOverlayVisibility();
    this.snapCameraForMode(mode, false);
  }

  public focusOnObserver() {
    this.cameraMode = 'earth';
    this.syncOrbitOverlayVisibility();
    const earthPos = this.earthOrbitCarrier.position.clone();
    // World position of the observer pin
    const pinWorld = new THREE.Vector3();
    this.observerPinGroup.getWorldPosition(pinWorld);
    const outward = pinWorld.sub(earthPos).normalize();
    this.desiredTarget.copy(earthPos);
    this.desiredCamPos.copy(earthPos).add(outward.multiplyScalar(6.5));
    this.cameraTransitionAlpha = 1.0;
  }

  private snapCameraForMode(mode: SpaceCameraMode, instant: boolean) {
    const earthPos = this.earthOrbitCarrier.position.clone();
    const sunDir = new THREE.Vector3(
      this.currentOrbital.sunDirectionWorld.x,
      0,
      this.currentOrbital.sunDirectionWorld.z,
    ).normalize();

    if (mode === 'orbit') {
      // Frame the entire orbital ellipse comfortably inside both Split View and Fullscreen View,
      // lifted gently upward so the bottom HUD card never overlaps June Solstice Earth
      const aspect = this.camera.aspect || 1.2;
      const zoomFactor = aspect < 1.25 ? 1.4 : aspect < 1.55 ? 1.2 : 1.04;
      this.desiredTarget.set(0, -2.4, 2.2);
      this.desiredCamPos.set(6 * zoomFactor, 39 * zoomFactor, 55 * zoomFactor);
    } else if (mode === 'earth') {
      // Positioned slightly off the terminator so both day & night hemispheres are dramatically visible!
      const side = new THREE.Vector3(-sunDir.z, 0, sunDir.x).normalize();
      const offset = sunDir
        .clone()
        .multiplyScalar(3.4)
        .add(side.multiplyScalar(5.6))
        .add(new THREE.Vector3(0, 2.3, 0));
      this.desiredTarget.copy(earthPos);
      this.desiredCamPos.copy(earthPos).add(offset);
    } else if (mode === 'tilt') {
      // Side-on view strictly perpendicular to Sun-Earth line so axial tilt & terminator lean are crystal clear
      const side = new THREE.Vector3(-sunDir.z, 0.08, sunDir.x).normalize();
      this.desiredTarget.copy(earthPos);
      this.desiredCamPos.copy(earthPos).add(side.multiplyScalar(7.2));
    } else if (mode === 'north-pole') {
      // Directly above the tilted North Pole looking straight down at the Arctic Circle
      const pole = new THREE.Vector3(
        this.currentOrbital.northPoleWorld.x,
        this.currentOrbital.northPoleWorld.y,
        this.currentOrbital.northPoleWorld.z,
      ).normalize();
      // Tiny horizontal offset avoids OrbitControls polar gimbal lock
      const offset = pole.multiplyScalar(7.2).add(new THREE.Vector3(0.15, 0, 0.15));
      this.desiredTarget.copy(earthPos);
      this.desiredCamPos.copy(earthPos).add(offset);
    }

    if (instant) {
      this.camera.position.copy(this.desiredCamPos);
      this.controls.target.copy(this.desiredTarget);
      this.controls.update();
      this.cameraTransitionAlpha = 0;
    } else {
      this.cameraTransitionAlpha = 1.0;
    }
  }

  private raycastEarth(clientX: number, clientY: number): { lat: number; lon: number } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);

    const hits = this.raycaster.intersectObject(this.earthMesh, false);
    if (hits.length === 0) return null;

    // Convert world hit point into earthSpinGroup local coordinates!
    const localPoint = this.earthSpinGroup.worldToLocal(hits[0].point.clone());
    const { latitudeDeg, longitudeDeg } = sphereVec3ToLatLon(localPoint);
    return { lat: latitudeDeg, lon: longitudeDeg };
  }

  private handlePointerDown = (e: PointerEvent) => {
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
  };

  private handlePointerUp = (e: PointerEvent) => {
    const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (dist > 6) return; // User dragged camera rather than clicking a spot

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

    // Animate solar plasma & gentle cloud drift
    this.sunMat.uniforms.uTime.value = elapsed;
    this.cloudsMesh.rotation.y += dt * 0.012;

    // Smooth camera preset transition
    if (this.cameraTransitionAlpha > 0.001) {
      const factor = 1 - Math.exp(-dt * 6.5);
      // Track moving Earth dynamically during transition
      if (this.cameraMode !== 'orbit') {
        const deltaTarget = this.earthOrbitCarrier.position.clone().sub(this.desiredTarget);
        this.desiredTarget.add(deltaTarget);
        this.desiredCamPos.add(deltaTarget);
      }
      this.camera.position.lerp(this.desiredCamPos, factor);
      this.controls.target.lerp(this.desiredTarget, factor);
      this.cameraTransitionAlpha *= Math.exp(-dt * 3.8);
      if (
        this.camera.position.distanceTo(this.desiredCamPos) < 0.04 &&
        this.controls.target.distanceTo(this.desiredTarget) < 0.04
      ) {
        this.cameraTransitionAlpha = 0;
      }
    }

    this.controls.update();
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
