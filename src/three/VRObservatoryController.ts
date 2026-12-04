import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { XRControllerModelFactory } from 'three/examples/jsm/webxr/XRControllerModelFactory.js';
import {
  APHELION_DOY,
  DAYS_IN_YEAR,
  DECEMBER_SOLSTICE_DOY,
  DEG2RAD,
  JUNE_SOLSTICE_DOY,
  MARCH_EQUINOX_DOY,
  PERIHELION_DOY,
  SEPTEMBER_EQUINOX_DOY,
  altAzToSkyVec3,
  computeClockTwilightSegments,
  computeDailySunPath,
  computeDaySummary,
  computeLocalSolarState,
  computeOrbitalState,
  latLonToSphereVec3,
  normalizeHours,
  resolveTimeZoneInfo,
  sphereVec3ToLatLon,
  type OrbitalState,
} from '../astronomy/engine';
import { PRESET_LOCATIONS, describeCoordinates } from '../astronomy/locations';
import {
  createAtmosphereShaderMaterial,
  createCloudsShaderMaterial,
  createEarthShaderMaterial,
  createSunCoronaTexture,
  createSunShaderMaterial,
} from './earthShader';
import { createEarthTextures, type EarthTextureBundle } from './earthTextures';
import { createDeepSpaceSky, type DeepSpaceSkyRig } from './deepSpaceSky';
import { createPhotorealisticSkyMaterial } from './SkyDomeController';
import { VRSpatialConsole, type VREnvironmentMode } from './VRSpatialConsole';
import { getText, type Language } from '../i18n/translations';

export interface VRSimState {
  dayOfYear: number;
  utcHours: number;
  obliquityDeg: number;
  latitude: number;
  longitude: number;
  locationName: string;
  locationRegion: string;
  timeZone?: string;
  playing: boolean;
  motionMode: 'day' | 'year' | 'both';
  language: Language;
}

export interface VRObservatoryCallbacks {
  onStateChange: (state: VRSimState) => void;
  onExit: () => void;
}

const ORRERY_ORBIT_R = 1.52; // 3.04m room-scale orbit diameter cleanly beyond console
const SKY_DOME_R = 45.0;
const SKY_GROUND_R = 45.2; // Seamless full horizon meeting the 45m sky dome with zero gap
const SKY_RING_MAX_R = 11.5;
const SKY_GNOMON_H = 2.15;
const SKY_GNOMON_POS = new THREE.Vector3(1.15, 0, -3.4);

function makeMiniLabel(text: string, color: string, widthM: number): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 64);

  ctx.fillStyle = 'rgba(14, 14, 17, 0.88)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(6, 6, 244, 52, 16);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = color === '#60a5fa' ? '#e4e4e7' : '#f5f5f7';
  ctx.font = '600 22px -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
  sp.scale.set(widthM, widthM * 0.25, 1);
  return sp;
}

function makeCompassBadge(letter: string, color: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(14, 14, 17, 0.88)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(64, 64, 48, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = color === '#38bdf8' ? '#f5f5f7' : color;
  ctx.font = '600 48px -apple-system, BlinkMacSystemFont, "SF Pro Display", Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(letter, 64, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
  sp.scale.set(1.15, 1.15, 1);
  return sp;
}

function makeVRAngleBadge(deg: number): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 160, 64);

  ctx.fillStyle = 'rgba(14, 14, 17, 0.90)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(8, 8, 144, 48, 22);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f5f5f7';
  ctx.font = '600 26px "SF Mono", "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${deg.toFixed(1)}°`, 80, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
  sprite.scale.set(0.55, 0.22, 1);
  return sprite;
}

function buildVRTiltWedge(obliquityDeg: number, innerR: number, outerR: number, segs = 24): THREE.BufferGeometry {
  const epsRad = obliquityDeg * DEG2RAD;
  const pos: number[] = [];
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * epsRad;
    const a1 = ((i + 1) / segs) * epsRad;
    const iy0 = innerR * Math.cos(a0);
    const iz0 = -innerR * Math.sin(a0);
    const iy1 = innerR * Math.cos(a1);
    const iz1 = -innerR * Math.sin(a1);
    const oy0 = outerR * Math.cos(a0);
    const oz0 = -outerR * Math.sin(a0);
    const oy1 = outerR * Math.cos(a1);
    const oz1 = -outerR * Math.sin(a1);
    pos.push(0, iy0, iz0, 0, oy0, oz0, 0, oy1, oz1);
    pos.push(0, iy0, iz0, 0, oy1, oz1, 0, iy1, iz1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

function createVRLatRing(latDeg: number, rSphere: number, color: number, opacity: number, dashed = false): THREE.Line {
  const latRad = latDeg * DEG2RAD;
  const r = rSphere * Math.cos(latRad);
  const y = rSphere * Math.sin(latRad);
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 96; i++) {
    const a = (i / 96) * Math.PI * 2;
    pts.push(new THREE.Vector3(r * Math.cos(a), y, -r * Math.sin(a)));
  }
  const geom = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = dashed
    ? new THREE.LineDashedMaterial({ color, transparent: true, opacity, dashSize: 0.07, gapSize: 0.05 })
    : new THREE.LineBasicMaterial({ color, transparent: true, opacity });
  const line = new THREE.Line(geom, mat);
  if (dashed) line.computeLineDistances();
  return line;
}

interface XRControllerSlot {
  index: number;
  controller: THREE.XRTargetRaySpace;
  laser: THREE.Line;
  laserMat: THREE.LineBasicMaterial;
  inputSource: XRInputSource | null;
  draggingConsole: boolean;
  pendingEarthPick: boolean;
  pendingEarthPoint: THREE.Vector3;
  pendingStartPos: THREE.Vector3;
  pendingStartQuat: THREE.Quaternion;
  grabbingByGrip: boolean;
  grabbingByTrigger: boolean;
  pendingDockTap: boolean;
  pendingDockHit: THREE.Vector3;
  prevWorldPos: THREE.Vector3;
  prevWorldQuat: THREE.Quaternion;
  prevLocalPos: THREE.Vector3;
}

/**
 * Full WebXR ('immersive-vr') + Desktop VR Preview Observatory.
 * Lets users stand inside a room-scale Solar System Orrery, inspect a 1.35m floating Earth,
 * or teleport into a 360° Local Sky Dome at any spot on Earth.
 */
export class VRObservatoryController {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private viewerRig: THREE.Group;
  private desktopControls: OrbitControls | null = null;
  private callbacks: VRObservatoryCallbacks;

  private sim: VRSimState;
  private vrMode: VREnvironmentMode = 'orrery';
  private orreryUserScale = 1.0;

  // Floating 3D spatial console inside viewerRig
  private consoleUI: VRSpatialConsole;

  // Space environment (Orbit Orrery & Giant Earth)
  private spaceGroup: THREE.Group;
  private deepSpaceSky!: DeepSpaceSkyRig;
  private orreryRoot: THREE.Group;
  private orreryOrbitLinesGroup: THREE.Group;
  private sunMesh: THREE.Mesh;
  private coronaSprite: THREE.Sprite;
  private earthCarrier: THREE.Group;
  private earthBodyGroup: THREE.Group;
  private vrNormalGroup: THREE.Group;
  private vrTiltArc: THREE.Line;
  private vrTiltWedge: THREE.Mesh;
  private vrTiltBadge: THREE.Sprite | null = null;
  private earthTiltGroup: THREE.Group;
  private earthSpinGroup: THREE.Group;
  private earthMesh: THREE.Mesh;
  private earthOrbitHitMesh: THREE.Mesh;
  private earthOrbitGrabHalo: THREE.Mesh;
  private earthOrbitGrabHaloMat: THREE.MeshBasicMaterial;
  private cloudsMesh: THREE.Mesh;
  private latCirclesGroup: THREE.Group;
  private sunRaysGroup: THREE.Group;
  private observerPinGroup: THREE.Group;
  private subsolarGroup: THREE.Group;

  private textures: EarthTextureBundle;
  private earthMat: THREE.ShaderMaterial;
  private cloudsMat: THREE.ShaderMaterial;
  private atmoMat: THREE.ShaderMaterial;
  private sunMat: THREE.ShaderMaterial;
  private lastObliquityBuilt = -999;

  // 360° Local Sky Dome environment
  private skyGroup: THREE.Group;
  private skyMat: THREE.ShaderMaterial;
  private skyGroundMat: THREE.MeshStandardMaterial;
  private skySunLight: THREE.DirectionalLight;
  private skyHemiLight: THREE.HemisphereLight;
  private skySunOrb: THREE.Group;
  private skyShadowMesh: THREE.Mesh;
  private skyTodayArc: THREE.LineSegments;
  private skySeasonalGroup: THREE.Group;
  private lastSkyPathKey = '';
  private starRotEuler = new THREE.Euler();
  private starRotMat4 = new THREE.Matrix4();
  private starRotMat3 = new THREE.Matrix3();

  // WebXR controllers + laser pointers + 1-hand / 2-hand spatial grab state
  private controllerSlots: XRControllerSlot[] = [];
  private activeControllerIndex = 0;
  private consoleVisible = true;
  private consoleGrabSlot: XRControllerSlot | null = null;
  private consoleGrabDistance = 1.0;
  private consoleGrabLocalAnchor = new THREE.Vector3();
  private earthOrbitDragSlot: XRControllerSlot | null = null;
  private earthOrbitDirectHand = false;
  private earthOrbitGrabDist = 2.0;
  private earthOrbitAngleOffsetRad = 0;
  private earthOrbitLastQuadrant = -1;
  private prevFaceButtons: Record<string, { primary: boolean; secondary: boolean }> = {};
  private hitDot: THREE.Mesh;
  private raycaster = new THREE.Raycaster();
  private tempMatrix = new THREE.Matrix4();
  private tempVecA = new THREE.Vector3();
  private tempVecB = new THREE.Vector3();
  private tempVecC = new THREE.Vector3();
  private tempVecD = new THREE.Vector3();
  private tempQuatA = new THREE.Quaternion();
  private tempQuatB = new THREE.Quaternion();
  private tempEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private snapTurnCooldown = 0;

  // Desktop preview pointer state
  private isDesktopPreview = false;
  private desktopDraggingConsole = false;
  private desktopDraggingWindow = false;
  private desktopDraggingEarthOrbit = false;
  private desktopPendingDockTap = false;
  private desktopWindowDragPlane = new THREE.Plane();
  private desktopWindowDragAnchorLocal = new THREE.Vector3();
  private pointerDownXY = { x: 0, y: 0 };

  private clock = new THREE.Clock();
  private lastSyncToReactMs = 0;
  private xrSession: XRSession | null = null;
  private resizeObserver: ResizeObserver;
  private disposed = false;

  constructor(container: HTMLElement, initialState: VRSimState, callbacks: VRObservatoryCallbacks) {
    this.container = container;
    this.sim = { ...initialState };
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#050506');

    const w = Math.max(container.clientWidth, 1);
    const h = Math.max(container.clientHeight, 1);
    this.camera = new THREE.PerspectiveCamera(62, w / h, 0.05, 420);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    this.renderer.xr.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    container.appendChild(this.renderer.domElement);

    // Viewer Rig holds XR camera, hand controllers, and the floating spatial cockpit console
    this.viewerRig = new THREE.Group();
    this.scene.add(this.viewerRig);
    this.viewerRig.add(this.camera);

    // Floating 3D Spatial Control Console anchored comfortably in front/below eye line
    this.consoleUI = new VRSpatialConsole({
      setVRMode: (mode) => this.setVRMode(mode),
      togglePlay: () => {
        this.sim.playing = !this.sim.playing;
        this.emitState(true);
      },
      setMotionMode: (m) => {
        this.sim.motionMode = m;
        this.emitState(true);
      },
      setDayOfYear: (d) => {
        this.sim.dayOfYear = Math.max(1, Math.min(DAYS_IN_YEAR, d));
        this.emitState(true);
      },
      setLocalClockHour: (hClock) => {
        const tz = resolveTimeZoneInfo(this.sim.dayOfYear, this.sim.longitude, this.sim.timeZone);
        this.sim.utcHours = normalizeHours(hClock - tz.offsetHours);
        this.emitState(true);
      },
      setObliquity: (deg) => {
        this.sim.obliquityDeg = Math.max(0, Math.min(60, deg));
        this.emitState(true);
      },
      jumpSunrise: () => {
        const sum = computeDaySummary(this.sim.dayOfYear, this.sim.latitude, this.sim.longitude, this.sim.obliquityDeg);
        if (sum.sunriseUtcHours !== null) {
          this.sim.playing = false;
          this.sim.utcHours = sum.sunriseUtcHours;
          this.emitState(true);
        }
      },
      jumpNoon: () => {
        const sum = computeDaySummary(this.sim.dayOfYear, this.sim.latitude, this.sim.longitude, this.sim.obliquityDeg);
        this.sim.playing = false;
        this.sim.utcHours = sum.solarNoonUtcHours;
        this.emitState(true);
      },
      jumpSunset: () => {
        const sum = computeDaySummary(this.sim.dayOfYear, this.sim.latitude, this.sim.longitude, this.sim.obliquityDeg);
        if (sum.sunsetUtcHours !== null) {
          this.sim.playing = false;
          this.sim.utcHours = sum.sunsetUtcHours;
          this.emitState(true);
        }
      },
      cycleCity: (delta) => this.cyclePresetCity(delta),
      resetView: () => this.resetView(),
      toggleMinimized: () => this.consoleUI.setMinimized(!this.consoleUI.isMinimized()),
      exitVR: () => this.exit(),
    });
    this.resetConsolePose();
    this.viewerRig.add(this.consoleUI.group);

    // Laser hit dot (crisp neutral white)
    this.hitDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.011, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0xf5f5f7 }),
    );
    this.hitDot.visible = false;
    this.scene.add(this.hitDot);

    // Build WebXR controllers & laser pointers
    this.setupXRControllers();

    // Build Environment 1: Room-Scale Space Orrery + Giant Earth (with photorealistic NASA maps)
    this.textures = createEarthTextures(this.renderer.capabilities.getMaxAnisotropy());
    this.earthMat = createEarthShaderMaterial(
      this.textures.dayMap,
      this.textures.nightMap,
      this.textures.specularMap,
      this.textures.normalMap,
      this.textures.cloudsMap,
    );
    this.cloudsMat = createCloudsShaderMaterial(this.textures.cloudsMap);
    this.textures.applyToMaterials(this.earthMat, this.cloudsMat);
    this.atmoMat = createAtmosphereShaderMaterial();
    this.sunMat = createSunShaderMaterial();

    this.spaceGroup = new THREE.Group();
    this.scene.add(this.spaceGroup);

    this.buildSpaceStarfield();
    this.buildObservatoryFloor();

    this.orreryRoot = new THREE.Group();
    this.orreryRoot.position.set(0, 1.72, -3.35);
    this.spaceGroup.add(this.orreryRoot);

    this.orreryOrbitLinesGroup = new THREE.Group();
    this.orreryRoot.add(this.orreryOrbitLinesGroup);

    this.sunMesh = new THREE.Mesh(new THREE.SphereGeometry(1.0, 40, 40), this.sunMat);
    this.orreryRoot.add(this.sunMesh);

    const coronaTex = createSunCoronaTexture();
    this.coronaSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: coronaTex,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.orreryRoot.add(this.coronaSprite);

    this.earthCarrier = new THREE.Group();
    this.orreryRoot.add(this.earthCarrier);

    this.earthBodyGroup = new THREE.Group();
    this.earthCarrier.add(this.earthBodyGroup);

    // 0° Vertical Orbital Normal reference line + shaded cyan tilt wedge + live degree badge
    this.vrNormalGroup = new THREE.Group();
    const vPerp = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -1.45, 0), new THREE.Vector3(0, 1.72, 0)]),
      new THREE.LineDashedMaterial({ color: 0xa1a1aa, transparent: true, opacity: 0.65, dashSize: 0.09, gapSize: 0.06 }),
    );
    vPerp.computeLineDistances();
    this.vrNormalGroup.add(vPerp);

    this.vrTiltWedge = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.vrNormalGroup.add(this.vrTiltWedge);

    this.vrTiltArc = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xf5f5f7, transparent: true, opacity: 0.9 }),
    );
    this.vrNormalGroup.add(this.vrTiltArc);
    this.earthBodyGroup.add(this.vrNormalGroup);

    this.earthTiltGroup = new THREE.Group();
    this.earthBodyGroup.add(this.earthTiltGroup);

    this.buildVRAxis(this.earthTiltGroup);

    this.latCirclesGroup = new THREE.Group();
    this.earthTiltGroup.add(this.latCirclesGroup);

    this.earthSpinGroup = new THREE.Group();
    this.earthTiltGroup.add(this.earthSpinGroup);

    this.earthMesh = new THREE.Mesh(new THREE.SphereGeometry(1.0, 112, 84), this.earthMat);
    this.earthSpinGroup.add(this.earthMesh);

    // Generous invisible grab sphere + crisp orbital-plane hover/drag ring around Earth in Orrery mode
    this.earthOrbitHitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1.68, 16, 16),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    this.earthBodyGroup.add(this.earthOrbitHitMesh);

    this.earthOrbitGrabHaloMat = new THREE.MeshBasicMaterial({
      color: 0xf5f5f7,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    this.earthOrbitGrabHalo = new THREE.Mesh(
      new THREE.TorusGeometry(1.38, 0.032, 12, 64),
      this.earthOrbitGrabHaloMat,
    );
    this.earthOrbitGrabHalo.rotation.x = Math.PI / 2;
    this.earthOrbitGrabHalo.visible = false;
    this.earthBodyGroup.add(this.earthOrbitGrabHalo);

    this.cloudsMesh = new THREE.Mesh(new THREE.SphereGeometry(1.011, 84, 64), this.cloudsMat);
    this.earthSpinGroup.add(this.cloudsMesh);

    const atmoMesh = new THREE.Mesh(new THREE.SphereGeometry(1.06, 64, 48), this.atmoMat);
    this.earthTiltGroup.add(atmoMesh);

    this.observerPinGroup = this.buildVRObserverPin();
    this.earthSpinGroup.add(this.observerPinGroup);

    this.subsolarGroup = this.buildVRSubsolarPin();
    this.earthSpinGroup.add(this.subsolarGroup);

    this.sunRaysGroup = this.buildVRSunRays();
    this.earthBodyGroup.add(this.sunRaysGroup);

    this.buildOrreryTrack();

    // Build Environment 2: Stand-Inside 360° Local Sky Dome & Sundial Terrace
    this.skyGroup = new THREE.Group();
    this.skyGroup.visible = false;
    this.scene.add(this.skyGroup);

    this.skyMat = createPhotorealisticSkyMaterial(false);
    const skySphere = new THREE.Mesh(new THREE.SphereGeometry(SKY_DOME_R, 64, 48), this.skyMat);
    this.skyGroup.add(skySphere);

    this.skyHemiLight = new THREE.HemisphereLight(0x7dd3fc, 0x1e293b, 0.8);
    this.skyGroup.add(this.skyHemiLight);

    this.skySunLight = new THREE.DirectionalLight(0xfff5d6, 2.0);
    this.skyGroup.add(this.skySunLight);

    this.skyGroundMat = new THREE.MeshStandardMaterial({
      color: 0x253e38,
      roughness: 0.9,
      metalness: 0.08,
    });
    this.buildSkyTerrace();

    // Sundial shadow mesh centered at gnomon base (0, 0.03, -2.6)
    const shShape = new THREE.Shape();
    shShape.moveTo(-0.14, 0);
    shShape.lineTo(0.14, 0);
    shShape.lineTo(0.05, 1.0);
    shShape.lineTo(-0.05, 1.0);
    shShape.closePath();
    const shGeom = new THREE.ShapeGeometry(shShape);
    shGeom.rotateX(Math.PI / 2);
    this.skyShadowMesh = new THREE.Mesh(
      shGeom,
      new THREE.MeshBasicMaterial({ color: 0x020617, transparent: true, opacity: 0.58, side: THREE.DoubleSide }),
    );
    this.skyShadowMesh.position.set(SKY_GNOMON_POS.x, 0.025, SKY_GNOMON_POS.z);
    this.skyGroup.add(this.skyShadowMesh);

    // 3D Sun orb + corona in the 360° sky dome
    this.skySunOrb = new THREE.Group();
    this.skySunOrb.add(new THREE.Mesh(new THREE.SphereGeometry(1.15, 24, 24), new THREE.MeshBasicMaterial({ color: 0xfff7cc })));
    const skyHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: coronaTex,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    );
    skyHalo.scale.set(9.5, 9.5, 1);
    this.skySunOrb.add(skyHalo);
    this.skyGroup.add(this.skySunOrb);

    this.skyTodayArc = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.92 }),
    );
    this.skyGroup.add(this.skyTodayArc);

    this.skySeasonalGroup = new THREE.Group();
    this.skyGroup.add(this.skySeasonalGroup);

    this.applyVRModeLayout();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
  }

  public async startXRSession(): Promise<void> {
    if (!navigator.xr) {
      throw new Error('WebXR is not supported in this browser.');
    }

    const sessionInit: XRSessionInit = {
      optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
    };

    const session = await navigator.xr.requestSession('immersive-vr', sessionInit);
    this.xrSession = session;
    this.isDesktopPreview = false;

    session.addEventListener('end', () => {
      this.xrSession = null;
      this.callbacks.onExit();
    });

    this.renderer.xr.setReferenceSpaceType('local-floor');
    await this.renderer.xr.setSession(session);
    this.renderer.setAnimationLoop(this.renderFrame);
  }

  public startDesktopPreview(): void {
    this.isDesktopPreview = true;
    this.camera.position.set(0, 1.88, 0.68);

    const dom = this.renderer.domElement;
    // Register pointerdown BEFORE OrbitControls so clicking/dragging the 3D console,
    // Grab Handle, Minimize button, or Dock Pill never initiates an accidental camera orbit.
    dom.addEventListener('pointerdown', this.onDesktopPointerDown, { capture: true });
    dom.addEventListener('pointermove', this.onDesktopPointerMove);
    dom.addEventListener('pointerup', this.onDesktopPointerUp);

    this.desktopControls = new OrbitControls(this.camera, dom);
    this.desktopControls.enableDamping = true;
    this.desktopControls.dampingFactor = 0.08;
    this.desktopControls.target.set(0, 1.18, -2.45);
    this.desktopControls.minDistance = 0.25;
    this.desktopControls.maxDistance = 12;
    this.desktopControls.update();

    this.renderer.setAnimationLoop(this.renderFrame);
  }

  private setupXRControllers() {
    const modelFactory = new XRControllerModelFactory();

    for (let i = 0; i < 2; i++) {
      const controller = this.renderer.xr.getController(i);
      const lineGeom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 0, -5),
      ]);
      const laserMat = new THREE.LineBasicMaterial({ color: 0xf5f5f7, transparent: true, opacity: 0.72 });
      const laser = new THREE.Line(lineGeom, laserMat);
      controller.add(laser);

      const slot: XRControllerSlot = {
        index: i,
        controller,
        laser,
        laserMat,
        inputSource: null,
        draggingConsole: false,
        pendingEarthPick: false,
        pendingEarthPoint: new THREE.Vector3(),
        pendingStartPos: new THREE.Vector3(),
        pendingStartQuat: new THREE.Quaternion(),
        grabbingByGrip: false,
        grabbingByTrigger: false,
        pendingDockTap: false,
        pendingDockHit: new THREE.Vector3(),
        prevWorldPos: new THREE.Vector3(),
        prevWorldQuat: new THREE.Quaternion(),
        prevLocalPos: new THREE.Vector3(),
      };

      controller.addEventListener('connected', (event) => {
        slot.inputSource = (event as unknown as { data?: XRInputSource }).data ?? null;
      });
      controller.addEventListener('disconnected', () => {
        slot.inputSource = null;
        if (slot.draggingConsole) {
          this.consoleUI.handleSelectEnd();
        }
        if (this.consoleGrabSlot === slot) {
          this.endConsoleGrab();
        }
        if (this.earthOrbitDragSlot === slot) {
          this.endXREarthOrbitDrag();
        }
        slot.draggingConsole = false;
        slot.pendingEarthPick = false;
        slot.pendingDockTap = false;
        slot.grabbingByGrip = false;
        slot.grabbingByTrigger = false;
        this.snapshotAllGrabbers();
      });

      controller.addEventListener('selectstart', () => {
        this.activeControllerIndex = i;
        this.handleControllerSelectStart(slot);
      });
      controller.addEventListener('selectend', () => {
        this.handleControllerSelectEnd(slot);
      });

      controller.addEventListener('squeezestart', () => {
        this.activeControllerIndex = i;
        this.handleControllerSqueezeStart(slot);
      });
      controller.addEventListener('squeezeend', () => {
        this.handleControllerSqueezeEnd(slot);
      });

      this.viewerRig.add(controller);
      this.controllerSlots.push(slot);

      const grip = this.renderer.xr.getControllerGrip(i);
      grip.add(modelFactory.createControllerModel(grip));
      this.viewerRig.add(grip);
    }
  }

  private buildSpaceStarfield() {
    this.deepSpaceSky = createDeepSpaceSky(165, 9200);
    this.spaceGroup.add(this.deepSpaceSky.group);
  }

  private buildObservatoryFloor() {
    // Subtle translucent holographic observatory deck floor at y = 0 for grounded VR comfort
    for (const r of [1.4, 2.8, 4.4]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 96; i++) {
        const a = (i / 96) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * r, 0.005, Math.sin(a) * r));
      }
      this.spaceGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: r === 4.4 ? 0.14 : 0.07 }),
        ),
      );
    }
  }

  private buildVRAxis(parent: THREE.Group) {
    const len = 1.65;
    parent.add(
      new THREE.Mesh(
        new THREE.CylinderGeometry(0.016, 0.016, len * 2, 16),
        new THREE.MeshBasicMaterial({ color: 0xe4e4e7, transparent: true, opacity: 0.88 }),
      ),
    );
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.18, 16), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    cone.position.y = len + 0.08;
    parent.add(cone);
  }

  private buildVRObserverPin(): THREE.Group {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 16), new THREE.MeshBasicMaterial({ color: 0x10b981 })));
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.08, 0.15, 28),
      new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.01;
    g.add(ring);
    const spike = new THREE.Mesh(
      new THREE.CylinderGeometry(0.01, 0.01, 0.34, 10),
      new THREE.MeshBasicMaterial({ color: 0x6ee7b7 }),
    );
    spike.position.y = 0.17;
    g.add(spike);
    return g;
  }

  private buildVRSubsolarPin(): THREE.Group {
    const g = new THREE.Group();
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.018, 0.42, 10),
      new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.85 }),
    );
    beam.position.y = 0.21;
    g.add(beam);
    return g;
  }

  private buildVRSunRays(): THREE.Group {
    const g = new THREE.Group();
    for (const oy of [-0.72, -0.36, 0, 0.36, 0.72]) {
      const mat = new THREE.LineBasicMaterial({
        color: oy === 0 ? 0xfde047 : 0xf59e0b,
        transparent: true,
        opacity: oy === 0 ? 0.78 : 0.48,
      });
      g.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(2.5, oy, 0), new THREE.Vector3(1.14, oy, 0)]),
          mat,
        ),
      );
      const tip = new THREE.Mesh(
        new THREE.ConeGeometry(0.04, 0.13, 12),
        new THREE.MeshBasicMaterial({ color: oy === 0 ? 0xfde047 : 0xf59e0b }),
      );
      tip.rotation.z = Math.PI / 2;
      tip.position.set(1.14, oy, 0);
      g.add(tip);
    }
    return g;
  }

  private buildOrreryTrack() {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 180; i++) {
      const doy = 1 + (i / 180) * DAYS_IN_YEAR;
      const orb = computeOrbitalState(doy, 12);
      pts.push(new THREE.Vector3(orb.earthPositionAU.x * ORRERY_ORBIT_R, 0, orb.earthPositionAU.z * ORRERY_ORBIT_R));
    }
    this.orreryOrbitLinesGroup.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: 0xe4e4e7, transparent: true, opacity: 0.44 }),
      ),
    );

    // Perihelion - Aphelion apsidal line
    const pOrb = computeOrbitalState(PERIHELION_DOY, 17);
    const aOrb = computeOrbitalState(APHELION_DOY, 20);
    const apLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(pOrb.earthPositionAU.x * ORRERY_ORBIT_R, 0, pOrb.earthPositionAU.z * ORRERY_ORBIT_R),
        new THREE.Vector3(aOrb.earthPositionAU.x * ORRERY_ORBIT_R, 0, aOrb.earthPositionAU.z * ORRERY_ORBIT_R),
      ]),
      new THREE.LineDashedMaterial({ color: 0xa1a1aa, transparent: true, opacity: 0.24, dashSize: 0.08, gapSize: 0.06 }),
    );
    apLine.computeLineDistances();
    this.orreryOrbitLinesGroup.add(apLine);

    const tr = getText(this.sim.language);
    const marks = [
      { doy: MARCH_EQUINOX_DOY, text: tr.orbitMarEq, col: '#34d399', hex: 0x34d399 },
      { doy: JUNE_SOLSTICE_DOY, text: tr.orbitJunSol, col: '#fbbf24', hex: 0xfbbf24 },
      { doy: SEPTEMBER_EQUINOX_DOY, text: tr.orbitSepEq, col: '#f97316', hex: 0xf97316 },
      { doy: DECEMBER_SOLSTICE_DOY, text: tr.orbitDecSol, col: '#60a5fa', hex: 0x60a5fa },
    ];
    for (const m of marks) {
      const o = computeOrbitalState(m.doy, 12);
      const pos = new THREE.Vector3(o.earthPositionAU.x * ORRERY_ORBIT_R, 0, o.earthPositionAU.z * ORRERY_ORBIT_R);
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 12), new THREE.MeshBasicMaterial({ color: m.hex }));
      dot.position.copy(pos);
      this.orreryOrbitLinesGroup.add(dot);

      const sp = makeMiniLabel(m.text, m.col, 0.36);
      sp.position.copy(pos).multiplyScalar(1.18);
      sp.position.y = 0.24;
      this.orreryOrbitLinesGroup.add(sp);
    }
  }

  private buildSkyTerrace() {
    // Full-horizon ground floor (45m radius) meeting the 360° sky dome seamlessly with zero gap
    const floor = new THREE.Mesh(new THREE.CircleGeometry(SKY_GROUND_R, 72), this.skyGroundMat);
    floor.rotation.x = -Math.PI / 2;
    this.skyGroup.add(floor);

    for (const r of [3.0, 6.0, 9.0, SKY_RING_MAX_R]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 96; i++) {
        const a = (i / 96) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * r, 0.015, Math.sin(a) * r));
      }
      this.skyGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({
            color: r === SKY_RING_MAX_R ? 0x38bdf8 : 0x94a3b8,
            transparent: true,
            opacity: r === SKY_RING_MAX_R ? 0.58 : 0.26,
          }),
        ),
      );
    }

    // 2.15m sundial gnomon obelisk slightly right of center so horizon view & compass pillars stay unobstructed
    const gnomonBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.42, 0.14, 24),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.65 }),
    );
    gnomonBase.position.set(SKY_GNOMON_POS.x, 0.07, SKY_GNOMON_POS.z);
    this.skyGroup.add(gnomonBase);

    const gnomonRod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.1, SKY_GNOMON_H, 16),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.28, metalness: 0.78 }),
    );
    gnomonRod.position.set(SKY_GNOMON_POS.x, SKY_GNOMON_H / 2, SKY_GNOMON_POS.z);
    this.skyGroup.add(gnomonRod);

    const gnomonTip = new THREE.Mesh(
      new THREE.SphereGeometry(0.09, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0x34d399 }),
    );
    gnomonTip.position.set(SKY_GNOMON_POS.x, SKY_GNOMON_H + 0.04, SKY_GNOMON_POS.z);
    this.skyGroup.add(gnomonTip);

    // Compass rose floating beacons around the 11.2m observatory terrace ring
    const rim = 11.2;
    const isHu = this.sim.language === 'hu';
    const dirs: Array<[string, number, number, string]> = [
      [isHu ? 'É' : 'N', 0, -rim, '#f5f5f7'],
      [isHu ? 'D' : 'S', 0, rim, '#f5a623'],
      [isHu ? 'K' : 'E', rim, 0, '#d4d4d8'],
      [isHu ? 'Ny' : 'W', -rim, 0, '#d4d4d8'],
    ];
    for (const [l, x, z, col] of dirs) {
      const sp = makeCompassBadge(l, col);
      sp.position.set(x, 1.55, z);
      this.skyGroup.add(sp);
    }
  }

  private rebuildVRLatCircles(obliquityDeg: number) {
    while (this.latCirclesGroup.children.length > 0) {
      const c = this.latCirclesGroup.children[0];
      this.latCirclesGroup.remove(c);
    }
    this.latCirclesGroup.add(createVRLatRing(0, 1.007, 0xffffff, 0.5, false));
    const eps = Math.abs(obliquityDeg);
    if (eps > 1.5 && eps < 88.5) {
      this.latCirclesGroup.add(createVRLatRing(eps, 1.007, 0xf5a623, 0.58, true));
      this.latCirclesGroup.add(createVRLatRing(-eps, 1.007, 0xf5a623, 0.58, true));
      this.latCirclesGroup.add(createVRLatRing(90 - eps, 1.007, 0xe4e4e7, 0.5, true));
      this.latCirclesGroup.add(createVRLatRing(-(90 - eps), 1.007, 0xe4e4e7, 0.5, true));
    }

    // Update VR 0° -> obliquityDeg angle arc, shaded sector wedge, and live degree badge
    const innerR = 1.04;
    const outerR = 1.46;
    const steps = 24;
    const arcPts: THREE.Vector3[] = [];
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * obliquityDeg * DEG2RAD;
      arcPts.push(new THREE.Vector3(0, outerR * Math.cos(a), -outerR * Math.sin(a)));
    }
    this.vrTiltArc.geometry.dispose();
    this.vrTiltArc.geometry = new THREE.BufferGeometry().setFromPoints(arcPts);

    this.vrTiltWedge.geometry.dispose();
    this.vrTiltWedge.geometry =
      eps > 0.4 ? buildVRTiltWedge(obliquityDeg, innerR, outerR, steps) : new THREE.BufferGeometry();

    if (this.vrTiltBadge) {
      this.vrNormalGroup.remove(this.vrTiltBadge);
      this.vrTiltBadge.material.map?.dispose();
      this.vrTiltBadge.material.dispose();
      this.vrTiltBadge = null;
    }
    if (eps > 0.5) {
      const badge = makeVRAngleBadge(obliquityDeg);
      const midA = (obliquityDeg * 0.5) * DEG2RAD;
      badge.position.set(0, 1.62 * Math.cos(midA), -1.62 * Math.sin(midA));
      this.vrTiltBadge = badge;
      this.vrNormalGroup.add(badge);
    }

    this.lastObliquityBuilt = obliquityDeg;
  }

  private resetConsolePose() {
    this.consoleVisible = true;
    this.consoleUI.group.visible = true;
    this.consoleUI.setMinimized(false);
    this.consoleUI.group.position.set(0, 0.9, -0.98);
    this.consoleUI.group.scale.setScalar(0.76);
    this.consoleUI.group.rotation.set(-28 * DEG2RAD, 0, 0, 'YXZ');
  }

  public setVRMode(mode: VREnvironmentMode) {
    this.endXREarthOrbitDrag();
    this.desktopDraggingEarthOrbit = false;
    this.setEarthOrbitHaloState(false, false);
    this.vrMode = mode;
    this.resetView();
  }

  public setLanguage(lang: Language) {
    this.sim.language = lang;
  }

  public resetView() {
    this.orreryUserScale = 1.0;
    this.viewerRig.position.set(0, 0, 0);
    // In 360° Sky Dome, face South in Northern Hemisphere or North in Southern Hemisphere so Sun arcs right ahead!
    if (this.vrMode === 'sky-dome') {
      this.viewerRig.rotation.y = this.sim.latitude >= 0 ? Math.PI : 0;
    } else {
      this.viewerRig.rotation.y = 0;
    }
    this.resetConsolePose();
    this.applyVRModeLayout();

    if (this.desktopControls) {
      if (this.vrMode === 'sky-dome') {
        this.camera.position.set(0, 1.66, 0.66);
        this.desktopControls.target.set(0, 1.24, -3.4);
      } else if (this.vrMode === 'giant-earth') {
        this.camera.position.set(0, 1.78, 0.86);
        this.desktopControls.target.set(0, 1.44, -2.28);
      } else {
        this.camera.position.set(0, 1.88, 0.68);
        this.desktopControls.target.set(0, 1.18, -2.45);
      }
      this.desktopControls.update();
    }
  }

  private applyVRModeLayout() {
    const isSky = this.vrMode === 'sky-dome';
    this.spaceGroup.visible = !isSky;
    this.skyGroup.visible = isSky;

    if (this.vrMode === 'orrery') {
      this.orreryOrbitLinesGroup.visible = true;
      // Positioned cleanly beyond & slightly above the waist-level console; rotated -90° around Y so
      // June Solstice sits LEFT, Dec Solstice sits RIGHT, and Earth's 23.4° tilt shows zero foreshortening!
      this.orreryRoot.position.set(0, 1.72, -3.35);
      this.orreryRoot.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2);
      this.orreryRoot.scale.setScalar(this.orreryUserScale);
      this.sunMesh.scale.setScalar(0.24);
      this.coronaSprite.scale.set(1.4, 1.4, 1);
      this.sunMesh.position.set(0, 0, 0);
      this.coronaSprite.position.set(0, 0, 0);
      this.earthBodyGroup.scale.setScalar(0.18);
    } else if (this.vrMode === 'giant-earth') {
      // Massive 1.24m holographic Earth floating cleanly ABOVE the 3D cockpit console,
      // angled initially across the twilight terminator so both sunlit continents & night city lights shine!
      const orb = computeOrbitalState(this.sim.dayOfYear, this.sim.utcHours, this.sim.obliquityDeg);
      const sunAngle = Math.atan2(-orb.sunDirectionWorld.z, orb.sunDirectionWorld.x);
      this.orreryOrbitLinesGroup.visible = false;
      this.orreryRoot.position.set(0, 1.92, -2.28);
      this.orreryRoot.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -sunAngle + 0.35);
      this.orreryRoot.scale.setScalar(this.orreryUserScale);
      this.earthBodyGroup.scale.setScalar(0.62);
      this.sunMesh.scale.setScalar(0.95);
      this.coronaSprite.scale.set(5.2, 5.2, 1);
    }
  }

  private cyclePresetCity(delta: number) {
    const idx = PRESET_LOCATIONS.findIndex(
      (p) => Math.abs(p.latitude - this.sim.latitude) < 0.25 && Math.abs(p.longitude - this.sim.longitude) < 0.25,
    );
    const nextIdx =
      idx === -1
        ? 0
        : (idx + delta + PRESET_LOCATIONS.length) % PRESET_LOCATIONS.length;
    const loc = PRESET_LOCATIONS[nextIdx];
    this.sim.latitude = loc.latitude;
    this.sim.longitude = loc.longitude;
    this.sim.locationName = loc.name;
    this.sim.locationRegion = loc.region;
    this.sim.timeZone = loc.timeZone;
    this.emitState(true);
  }

  private pickLocationFromEarthHit(worldHit: THREE.Vector3) {
    const localPt = this.earthSpinGroup.worldToLocal(worldHit.clone());
    const { latitudeDeg, longitudeDeg } = sphereVec3ToLatLon(localPt);
    const desc = describeCoordinates(latitudeDeg, longitudeDeg);
    this.sim.latitude = Math.max(-89.8, Math.min(89.8, latitudeDeg));
    this.sim.longitude = longitudeDeg;
    this.sim.locationName = desc.name;
    this.sim.locationRegion = desc.region;
    this.sim.timeZone = desc.timeZone;
    this.emitState(true);
  }

  private setRayFromController(controller: THREE.XRTargetRaySpace) {
    this.tempMatrix.identity().extractRotation(controller.matrixWorld);
    this.raycaster.ray.origin.setFromMatrixPosition(controller.matrixWorld);
    this.raycaster.ray.direction.set(0, 0, -1).applyMatrix4(this.tempMatrix);
  }

  private isSlotGrabbing(slot: XRControllerSlot): boolean {
    return slot.grabbingByGrip || slot.grabbingByTrigger;
  }

  private snapshotSlotPose(slot: XRControllerSlot) {
    slot.controller.updateMatrixWorld(true);
    slot.controller.getWorldPosition(slot.prevWorldPos);
    slot.controller.getWorldQuaternion(slot.prevWorldQuat);
    slot.prevLocalPos.copy(slot.controller.position);
  }

  private snapshotAllGrabbers() {
    for (const s of this.controllerSlots) {
      if (this.isSlotGrabbing(s)) {
        this.snapshotSlotPose(s);
      }
    }
  }

  private triggerHaptic(source: XRInputSource | null, intensity = 0.3, durationMs = 22) {
    try {
      const gp = source?.gamepad as
        | (Gamepad & { hapticActuators?: Array<{ pulse?: (value: number, duration: number) => Promise<boolean> | void }> })
        | undefined;
      gp?.hapticActuators?.[0]?.pulse?.(intensity, durationMs);
    } catch {
      // Haptics are optional across WebXR runtimes
    }
  }

  private startConsoleGrab(slot: XRControllerSlot, worldHitPoint: THREE.Vector3) {
    this.consoleGrabSlot = slot;
    this.setRayFromController(slot.controller);
    this.consoleGrabDistance = THREE.MathUtils.clamp(
      this.raycaster.ray.origin.distanceTo(worldHitPoint),
      0.42,
      2.4,
    );
    this.consoleGrabLocalAnchor.copy(worldHitPoint);
    this.consoleUI.group.worldToLocal(this.consoleGrabLocalAnchor);
    this.consoleUI.setHandleState(true, true);
    this.triggerHaptic(slot.inputSource, 0.32, 24);
  }

  private endConsoleGrab() {
    this.consoleGrabSlot = null;
    this.consoleUI.setHandleState(false, false);
  }

  private orientConsoleTowardViewer(dt: number, instant = false) {
    const headCam = this.renderer.xr.isPresenting ? this.renderer.xr.getCamera() : this.camera;
    headCam.getWorldPosition(this.tempVecC);
    this.viewerRig.worldToLocal(this.tempVecC);

    const toHead = this.tempVecD.subVectors(this.tempVecC, this.consoleUI.group.position);
    const horizDist = Math.max(0.25, Math.hypot(toHead.x, toHead.z));
    const yaw = Math.atan2(toHead.x, toHead.z);
    const rawPitch = -Math.atan2(toHead.y, horizDist);
    const pitch = THREE.MathUtils.clamp(rawPitch, -42 * DEG2RAD, 24 * DEG2RAD);
    this.tempEuler.set(pitch, yaw, 0, 'YXZ');
    this.tempQuatB.setFromEuler(this.tempEuler);
    if (instant) {
      this.consoleUI.group.quaternion.copy(this.tempQuatB);
    } else {
      const alpha = 1 - Math.exp(-15 * dt);
      this.consoleUI.group.quaternion.slerp(this.tempQuatB, alpha);
    }
  }

  private updateXRConsoleGrab(dt: number) {
    // Promote a minimized Dock Pill press into 6DoF reposition drag if user moves hand > 2.6cm
    for (const slot of this.controllerSlots) {
      if (!slot.pendingDockTap) continue;
      slot.controller.updateMatrixWorld(true);
      slot.controller.getWorldPosition(this.tempVecA);
      if (this.tempVecA.distanceTo(slot.pendingStartPos) > 0.026) {
        slot.pendingDockTap = false;
        this.startConsoleGrab(slot, slot.pendingDockHit);
      }
    }

    if (!this.consoleGrabSlot) return;

    const slot = this.consoleGrabSlot;
    // Allow pushing/pulling window depth smoothly with the grabbing hand's thumbstick Y!
    const gp = slot.inputSource?.gamepad;
    if (gp && gp.axes.length >= 4) {
      const stickY = gp.axes[3] ?? 0;
      if (Math.abs(stickY) > 0.18) {
        this.consoleGrabDistance = THREE.MathUtils.clamp(this.consoleGrabDistance - stickY * dt * 1.35, 0.42, 2.4);
      }
    }

    this.setRayFromController(slot.controller);
    const targetAnchorWorld = this.tempVecA
      .copy(this.raycaster.ray.origin)
      .addScaledVector(this.raycaster.ray.direction, this.consoleGrabDistance);

    const targetAnchorLocal = this.viewerRig.worldToLocal(targetAnchorWorld.clone());
    const rotatedOffset = this.consoleGrabLocalAnchor
      .clone()
      .multiplyScalar(this.consoleUI.group.scale.x)
      .applyQuaternion(this.consoleUI.group.quaternion);
    const desiredCenter = targetAnchorLocal.sub(rotatedOffset);
    desiredCenter.x = THREE.MathUtils.clamp(desiredCenter.x, -2.4, 2.4);
    desiredCenter.y = THREE.MathUtils.clamp(desiredCenter.y, 0.35, 2.35);
    desiredCenter.z = THREE.MathUtils.clamp(desiredCenter.z, -2.4, 2.4);

    const smoothAlpha = 1 - Math.exp(-16 * dt);
    this.consoleUI.group.position.lerp(desiredCenter, smoothAlpha);
    this.orientConsoleTowardViewer(dt, false);
  }

  private setEarthOrbitHaloState(hovered: boolean, dragging: boolean) {
    if (this.vrMode !== 'orrery') {
      this.earthOrbitGrabHalo.visible = false;
      return;
    }
    if (!hovered && !dragging) {
      this.earthOrbitGrabHalo.visible = false;
      this.earthOrbitGrabHaloMat.opacity = 0;
      return;
    }
    this.earthOrbitGrabHalo.visible = true;
    this.earthOrbitGrabHaloMat.color.setHex(dragging ? 0xf5a623 : 0xf5f5f7);
    this.earthOrbitGrabHaloMat.opacity = dragging ? 0.92 : 0.56;
  }

  /**
   * Solve exact dayOfYear (1..365) whose real elliptical solar longitude matches targetLambdaDeg (< 0.002° error).
   */
  private solveDayOfYearForLambda(targetLambdaDeg: number): number {
    const target = ((targetLambdaDeg % 360) + 360) % 360;
    let doy = MARCH_EQUINOX_DOY + (target / 360) * DAYS_IN_YEAR;
    doy = ((((doy - 1) % DAYS_IN_YEAR) + DAYS_IN_YEAR) % DAYS_IN_YEAR) + 1;

    for (let i = 0; i < 4; i++) {
      const orb = computeOrbitalState(doy, this.sim.utcHours, this.sim.obliquityDeg);
      let err = target - orb.solarLongitudeDeg;
      while (err > 180) err -= 360;
      while (err < -180) err += 360;
      if (Math.abs(err) < 0.002) break;
      doy += err / 0.9856;
      doy = ((((doy - 1) % DAYS_IN_YEAR) + DAYS_IN_YEAR) % DAYS_IN_YEAR) + 1;
    }
    return doy;
  }

  /**
   * Project either a physical VR hand or a laser/mouse ray onto orreryRoot's 3D ecliptic plane (even when tilted!)
   * and return the corresponding heliocentric orbital longitude λ in radians.
   */
  private computeOrbitLambdaRadFromRay(
    ray: THREE.Ray,
    fallbackDist: number,
    directWorldPoint?: THREE.Vector3,
  ): number | null {
    this.orreryRoot.updateMatrixWorld(true);
    let worldPt: THREE.Vector3 | null = null;

    if (directWorldPoint) {
      worldPt = directWorldPoint;
    } else {
      const planeOrigin = this.orreryRoot.getWorldPosition(this.tempVecC);
      const planeNormal = this.tempVecD
        .set(0, 1, 0)
        .applyQuaternion(this.orreryRoot.getWorldQuaternion(this.tempQuatB))
        .normalize();
      const denom = ray.direction.dot(planeNormal);
      if (Math.abs(denom) > 0.14) {
        const t = planeOrigin.clone().sub(ray.origin).dot(planeNormal) / denom;
        if (t > 0.08 && t < 18.0) {
          worldPt = this.tempVecA.copy(ray.origin).addScaledVector(ray.direction, t);
        }
      }
      if (!worldPt) {
        worldPt = this.tempVecA.copy(ray.origin).addScaledVector(ray.direction, fallbackDist);
      }
    }

    const localPt = this.orreryRoot.worldToLocal(worldPt.clone());
    if (Math.hypot(localPt.x, localPt.z) < 0.08) return null;
    // Exact inverse of engine.ts: x = -r*cos(λ), z = +r*sin(λ) -> λ = atan2(z, -x)
    return Math.atan2(localPt.z, -localPt.x);
  }

  private applyEarthOrbitDragFromRay(
    ray: THREE.Ray,
    fallbackDist: number,
    directWorldPoint?: THREE.Vector3,
    hapticSource?: XRInputSource | null,
  ) {
    const ptrLambda = this.computeOrbitLambdaRadFromRay(ray, fallbackDist, directWorldPoint);
    if (ptrLambda === null) return;

    const desiredLambdaRad = ptrLambda + this.earthOrbitAngleOffsetRad;
    const desiredLambdaDeg = ((desiredLambdaRad * 180) / Math.PI + 360) % 360;
    this.sim.dayOfYear = this.solveDayOfYearForLambda(desiredLambdaDeg);

    // Subtle haptic tick whenever user sweeps Earth past a Solstice or Equinox!
    const quadrant = Math.floor(desiredLambdaDeg / 90) % 4;
    if (this.earthOrbitLastQuadrant !== -1 && quadrant !== this.earthOrbitLastQuadrant && hapticSource) {
      this.triggerHaptic(hapticSource, 0.28, 18);
    }
    this.earthOrbitLastQuadrant = quadrant;
    this.emitState(false);
  }

  private startXREarthOrbitDrag(slot: XRControllerSlot, worldHitPoint: THREE.Vector3, directHand: boolean) {
    this.earthOrbitDragSlot = slot;
    this.earthOrbitDirectHand = directHand;
    this.setRayFromController(slot.controller);
    this.earthOrbitGrabDist = THREE.MathUtils.clamp(
      this.raycaster.ray.origin.distanceTo(worldHitPoint),
      0.3,
      8.0,
    );

    const orb = computeOrbitalState(this.sim.dayOfYear, this.sim.utcHours, this.sim.obliquityDeg);
    const currLambdaRad = orb.solarLongitudeDeg * DEG2RAD;
    const directPt = directHand ? slot.controller.getWorldPosition(this.tempVecB) : undefined;
    const ptrLambda = this.computeOrbitLambdaRadFromRay(this.raycaster.ray, this.earthOrbitGrabDist, directPt);
    if (ptrLambda !== null) {
      let diff = currLambdaRad - ptrLambda;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.earthOrbitAngleOffsetRad = diff;
    } else {
      this.earthOrbitAngleOffsetRad = 0;
    }

    this.earthOrbitLastQuadrant = Math.floor(orb.solarLongitudeDeg / 90) % 4;
    // Pause orbital year-motion so Earth stays right where the user pulls & releases it
    if (this.sim.motionMode !== 'day') {
      this.sim.playing = false;
    }
    this.setEarthOrbitHaloState(true, true);
    this.triggerHaptic(slot.inputSource, 0.34, 24);
    this.emitState(true);
  }

  private endXREarthOrbitDrag() {
    if (!this.earthOrbitDragSlot) return;
    this.earthOrbitDragSlot = null;
    this.earthOrbitDirectHand = false;
    this.earthOrbitLastQuadrant = -1;
    this.setEarthOrbitHaloState(false, false);
    this.emitState(true);
  }

  private updateXREarthOrbitDrag() {
    if (!this.earthOrbitDragSlot) return;
    if (this.vrMode !== 'orrery') {
      this.endXREarthOrbitDrag();
      return;
    }
    const slot = this.earthOrbitDragSlot;
    slot.controller.updateMatrixWorld(true);
    this.setRayFromController(slot.controller);
    const directPt = this.earthOrbitDirectHand ? slot.controller.getWorldPosition(this.tempVecB) : undefined;
    this.applyEarthOrbitDragFromRay(this.raycaster.ray, this.earthOrbitGrabDist, directPt, slot.inputSource);
  }

  private testXREarthOrbitHit(slot: XRControllerSlot): { point: THREE.Vector3; directHand: boolean } | null {
    if (this.vrMode !== 'orrery') return null;
    slot.controller.updateMatrixWorld(true);
    const handPos = slot.controller.getWorldPosition(this.tempVecA);
    const earthPos = this.earthBodyGroup.getWorldPosition(this.tempVecB);
    const directReachR = Math.max(0.42, 0.36 * this.orreryUserScale);
    if (handPos.distanceTo(earthPos) < directReachR) {
      return { point: handPos.clone(), directHand: true };
    }
    this.setRayFromController(slot.controller);
    const hits = this.raycaster.intersectObject(this.earthOrbitHitMesh, false);
    if (hits.length > 0) {
      return { point: hits[0].point.clone(), directHand: false };
    }
    return null;
  }

  private handleControllerSqueezeStart(slot: XRControllerSlot) {
    slot.pendingEarthPick = false;
    slot.pendingDockTap = false;

    // Squeezing Grip while aiming at the console or its grab bar immediately grabs & repositions the VR UI!
    if (this.consoleVisible) {
      this.setRayFromController(slot.controller);
      const targets = this.consoleUI.isMinimized()
        ? [this.consoleUI.dockPillMesh]
        : [this.consoleUI.grabHandleHitMesh, this.consoleUI.hitMesh];
      const hits = this.raycaster.intersectObjects(targets, false);
      if (hits.length > 0) {
        this.startConsoleGrab(slot, hits[0].point);
        return;
      }
    }

    // Squeezing Grip directly on Earth in Orbit Orrery grabs & pulls Earth along its orbital track!
    const earthOrbitHit = this.testXREarthOrbitHit(slot);
    if (earthOrbitHit) {
      this.startXREarthOrbitDrag(slot, earthOrbitHit.point, earthOrbitHit.directHand);
      return;
    }

    slot.grabbingByGrip = true;
    this.snapshotAllGrabbers();
    this.triggerHaptic(slot.inputSource, 0.28, 22);
  }

  private handleControllerSqueezeEnd(slot: XRControllerSlot) {
    if (this.consoleGrabSlot === slot) {
      this.endConsoleGrab();
    }
    if (this.earthOrbitDragSlot === slot) {
      this.endXREarthOrbitDrag();
    }
    slot.grabbingByGrip = false;
    this.snapshotAllGrabbers();
  }

  private handleControllerSelectStart(slot: XRControllerSlot) {
    this.setRayFromController(slot.controller);

    // 1) Check spatial VR console & floating window bar first (when visible)
    if (this.consoleVisible) {
      if (this.consoleUI.isMinimized()) {
        const dockHits = this.raycaster.intersectObject(this.consoleUI.dockPillMesh, false);
        if (dockHits.length > 0) {
          slot.pendingDockTap = true;
          slot.pendingDockHit.copy(dockHits[0].point);
          this.snapshotSlotPose(slot);
          slot.pendingStartPos.copy(slot.prevWorldPos);
          return;
        }
      } else {
        // Minimize ("Put Away") circular button beside the grab handle
        const minHits = this.raycaster.intersectObject(this.consoleUI.minimizeBtnHitMesh, false);
        if (minHits.length > 0) {
          this.consoleUI.setMinimized(true);
          this.triggerHaptic(slot.inputSource, 0.3, 22);
          return;
        }

        // Bottom visionOS Grab Handle capsule -> 6DoF reposition window!
        const handleHits = this.raycaster.intersectObject(this.consoleUI.grabHandleHitMesh, false);
        if (handleHits.length > 0) {
          this.startConsoleGrab(slot, handleHits[0].point);
          return;
        }

        // Main console surface: click buttons/sliders, or drag empty glass margin to reposition!
        const uiHits = this.raycaster.intersectObject(this.consoleUI.hitMesh, false);
        if (uiHits.length > 0 && uiHits[0].uv) {
          if (this.consoleUI.handleSelectStart(uiHits[0].uv)) {
            slot.draggingConsole = true;
            this.triggerHaptic(slot.inputSource, 0.24, 18);
            return;
          }
          // Trigger pressed on non-interactive glass margin -> grab & reposition window naturally!
          this.startConsoleGrab(slot, uiHits[0].point);
          return;
        }
      }
    }

    // 2) Pointing at Earth:
    // - In Orbit Orrery: Trigger grabs & pulls Earth smoothly along its orbital path around the Sun!
    // - In Giant Earth: quick click pins a new observer city; hold & drag rotates/moves Giant Earth.
    if (this.vrMode === 'orrery') {
      const earthOrbitHit = this.testXREarthOrbitHit(slot);
      if (earthOrbitHit) {
        this.startXREarthOrbitDrag(slot, earthOrbitHit.point, earthOrbitHit.directHand);
        return;
      }
    } else if (this.vrMode === 'giant-earth') {
      const earthHits = this.raycaster.intersectObject(this.earthMesh, false);
      if (earthHits.length > 0) {
        slot.pendingEarthPick = true;
        slot.pendingEarthPoint.copy(earthHits[0].point);
        this.snapshotSlotPose(slot);
        slot.pendingStartPos.copy(slot.prevWorldPos);
        slot.pendingStartQuat.copy(slot.prevWorldQuat);
        return;
      }
    }

    // 3) Trigger pulled in open space: immediately grab to pan & rotate (or drag sky horizon in Sky Dome)!
    slot.grabbingByTrigger = true;
    this.snapshotAllGrabbers();
    this.triggerHaptic(slot.inputSource, 0.28, 22);
  }

  private handleControllerSelectEnd(slot: XRControllerSlot) {
    if (this.consoleGrabSlot === slot) {
      this.endConsoleGrab();
    }
    if (this.earthOrbitDragSlot === slot) {
      this.endXREarthOrbitDrag();
    }

    if (slot.pendingDockTap) {
      slot.pendingDockTap = false;
      this.consoleUI.setMinimized(false);
      this.triggerHaptic(slot.inputSource, 0.3, 22);
    }

    if (slot.draggingConsole) {
      slot.draggingConsole = false;
      this.consoleUI.handleSelectEnd();
    }

    if (slot.pendingEarthPick) {
      slot.pendingEarthPick = false;
      this.pickLocationFromEarthHit(slot.pendingEarthPoint);
      this.triggerHaptic(slot.inputSource, 0.35, 24);
    }

    if (slot.grabbingByTrigger) {
      slot.grabbingByTrigger = false;
      this.snapshotAllGrabbers();
    }
  }

  private clampOrreryPosition() {
    // Keep Orrery / Giant Earth comfortably within reach of the observatory deck
    const rx = this.viewerRig.position.x;
    const rz = this.viewerRig.position.z;
    this.orreryRoot.position.x = THREE.MathUtils.clamp(this.orreryRoot.position.x, rx - 10, rx + 10);
    this.orreryRoot.position.y = THREE.MathUtils.clamp(this.orreryRoot.position.y, -0.6, 7.5);
    this.orreryRoot.position.z = THREE.MathUtils.clamp(this.orreryRoot.position.z, rz - 10, rz + 10);
  }

  private updateXRGrabbing() {
    // 1) Promote pending Earth click into a smooth 1-hand grab if user moves/twists hand while holding trigger
    for (const slot of this.controllerSlots) {
      if (!slot.pendingEarthPick) continue;
      slot.controller.updateMatrixWorld(true);
      slot.controller.getWorldPosition(this.tempVecA);
      slot.controller.getWorldQuaternion(this.tempQuatA);
      const movedM = this.tempVecA.distanceTo(slot.pendingStartPos);
      const turnedRad = this.tempQuatA.angleTo(slot.pendingStartQuat);
      if (movedM > 0.032 || turnedRad > 11 * DEG2RAD) {
        slot.pendingEarthPick = false;
        slot.grabbingByTrigger = true;
        this.snapshotAllGrabbers();
        this.triggerHaptic(slot.inputSource, 0.28, 22);
      }
    }

    const grabbers = this.controllerSlots.filter((s) => this.isSlotGrabbing(s));

    // Update tactile laser color feedback per controller
    for (const slot of this.controllerSlots) {
      if (this.consoleGrabSlot === slot || this.earthOrbitDragSlot === slot) {
        slot.laserMat.color.setHex(0xf5a623);
        slot.laserMat.opacity = 0.95;
      } else if (this.isSlotGrabbing(slot)) {
        slot.laserMat.color.setHex(grabbers.length >= 2 ? 0x4ade80 : 0xf5a623);
        slot.laserMat.opacity = 0.92;
      } else {
        slot.laserMat.color.setHex(0xf5f5f7);
        slot.laserMat.opacity = 0.72;
      }
    }

    if (grabbers.length === 0) return;

    // In 360° Local Sky Dome mode, 1-hand drag smoothly yaws the horizon (keeping level to prevent motion sickness)
    if (this.vrMode === 'sky-dome') {
      const s = grabbers[0];
      const currLocal = s.controller.position;
      const headCam = this.renderer.xr.isPresenting ? this.renderer.xr.getCamera() : this.camera;
      headCam.getWorldPosition(this.tempVecC);
      this.viewerRig.worldToLocal(this.tempVecC);
      const dx0 = s.prevLocalPos.x - this.tempVecC.x;
      const dz0 = s.prevLocalPos.z - this.tempVecC.z;
      const dx1 = currLocal.x - this.tempVecC.x;
      const dz1 = currLocal.z - this.tempVecC.z;
      if (Math.hypot(dx0, dz0) > 0.08 && Math.hypot(dx1, dz1) > 0.08) {
        const a0 = Math.atan2(dx0, dz0);
        const a1 = Math.atan2(dx1, dz1);
        const da = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
        this.viewerRig.rotation.y -= da * 1.45;
      }
      for (const g of grabbers) this.snapshotSlotPose(g);
      return;
    }

    // Distance-adaptive pan gain so pulling a 3m-away Orrery closer feels effortless, while close-up grabs feel 1:1
    const headCam = this.renderer.xr.isPresenting ? this.renderer.xr.getCamera() : this.camera;
    headCam.getWorldPosition(this.tempVecD);
    const distToObj = this.tempVecD.distanceTo(this.orreryRoot.position);
    const panGain = THREE.MathUtils.clamp(0.85 + distToObj * 0.48, 1.0, 2.8);

    if (grabbers.length === 1) {
      // 1-HAND GRAB: Move hand to pan/pull in 3D + twist/tilt wrist to rotate Orrery / Giant Earth around its center!
      const s = grabbers[0];
      s.controller.updateMatrixWorld(true);
      s.controller.getWorldPosition(this.tempVecA);
      s.controller.getWorldQuaternion(this.tempQuatA);

      this.tempVecB.subVectors(this.tempVecA, s.prevWorldPos);
      this.orreryRoot.position.addScaledVector(this.tempVecB, panGain);
      this.clampOrreryPosition();

      // World-space delta wrist rotation applied cleanly around orreryRoot's own center
      this.tempQuatB.copy(s.prevWorldQuat).invert();
      this.tempQuatB.premultiply(this.tempQuatA);
      this.orreryRoot.quaternion.premultiply(this.tempQuatB).normalize();

      s.prevWorldPos.copy(this.tempVecA);
      s.prevWorldQuat.copy(this.tempQuatA);
      s.prevLocalPos.copy(s.controller.position);
    } else {
      // 2-HAND GRAB: Spread/pinch hands to scale, move midpoint to pan, steer both hands to rotate in 3D!
      const a = grabbers[0];
      const b = grabbers[1];
      a.controller.updateMatrixWorld(true);
      b.controller.updateMatrixWorld(true);
      a.controller.getWorldPosition(this.tempVecA);
      b.controller.getWorldPosition(this.tempVecB);

      // Midpoint pan
      const prevMidX = (a.prevWorldPos.x + b.prevWorldPos.x) * 0.5;
      const prevMidY = (a.prevWorldPos.y + b.prevWorldPos.y) * 0.5;
      const prevMidZ = (a.prevWorldPos.z + b.prevWorldPos.z) * 0.5;
      const currMidX = (this.tempVecA.x + this.tempVecB.x) * 0.5;
      const currMidY = (this.tempVecA.y + this.tempVecB.y) * 0.5;
      const currMidZ = (this.tempVecA.z + this.tempVecB.z) * 0.5;

      this.orreryRoot.position.x += (currMidX - prevMidX) * panGain;
      this.orreryRoot.position.y += (currMidY - prevMidY) * panGain;
      this.orreryRoot.position.z += (currMidZ - prevMidZ) * panGain;
      this.clampOrreryPosition();

      // Pinch / spread scale
      const sep0 = a.prevWorldPos.distanceTo(b.prevWorldPos);
      const sep1 = this.tempVecA.distanceTo(this.tempVecB);
      if (sep0 > 0.045 && sep1 > 0.045) {
        const ratio = THREE.MathUtils.clamp(sep1 / sep0, 0.85, 1.18);
        this.orreryUserScale = THREE.MathUtils.clamp(this.orreryUserScale * ratio, 0.35, 3.6);
        this.orreryRoot.scale.setScalar(this.orreryUserScale);

        // 2-hand 3D steering rotation
        this.tempVecC.subVectors(b.prevWorldPos, a.prevWorldPos).normalize();
        this.tempVecD.subVectors(this.tempVecB, this.tempVecA).normalize();
        if (this.tempVecC.dot(this.tempVecD) > -0.98) {
          this.tempQuatA.setFromUnitVectors(this.tempVecC, this.tempVecD);
          this.orreryRoot.quaternion.premultiply(this.tempQuatA).normalize();
        }
      }

      a.prevWorldPos.copy(this.tempVecA);
      b.prevWorldPos.copy(this.tempVecB);
      a.controller.getWorldQuaternion(a.prevWorldQuat);
      b.controller.getWorldQuaternion(b.prevWorldQuat);
      a.prevLocalPos.copy(a.controller.position);
      b.prevLocalPos.copy(b.controller.position);
    }
  }

  private updateXRInput(dt: number) {
    const session = this.renderer.xr.getSession();
    if (!session) return;

    // 1) Process 6DoF Console Repositioning + Orbital Earth Drag + 1-hand / 2-hand world grab
    this.updateXRConsoleGrab(dt);
    this.updateXREarthOrbitDrag();
    this.updateXRGrabbing();
    const anyGrabbing =
      this.consoleGrabSlot !== null ||
      this.earthOrbitDragSlot !== null ||
      this.controllerSlots.some((s) => this.isSlotGrabbing(s));

    // 2) Laser hover feedback on spatial console, grab handle, minimize pill, dock pill & Earth
    const activeSlot =
      this.controllerSlots.find((s) => s.draggingConsole) ?? this.controllerSlots[this.activeControllerIndex];
    if (activeSlot && !anyGrabbing) {
      this.setRayFromController(activeSlot.controller);
      let hitHandled = false;

      if (this.consoleVisible) {
        if (this.consoleUI.isMinimized()) {
          const dockHits = this.raycaster.intersectObject(this.consoleUI.dockPillMesh, false);
          if (dockHits.length > 0) {
            this.consoleUI.setDockHover(true);
            this.hitDot.position.copy(dockHits[0].point);
            this.hitDot.visible = true;
            hitHandled = true;
          } else {
            this.consoleUI.setDockHover(false);
          }
        } else {
          const minHits = this.raycaster.intersectObject(this.consoleUI.minimizeBtnHitMesh, false);
          const handleHits = this.raycaster.intersectObject(this.consoleUI.grabHandleHitMesh, false);
          this.consoleUI.setMinimizeHover(minHits.length > 0);
          this.consoleUI.setHandleState(handleHits.length > 0, false);

          if (minHits.length > 0) {
            this.consoleUI.handleHover(null);
            this.hitDot.position.copy(minHits[0].point);
            this.hitDot.visible = true;
            hitHandled = true;
          } else if (handleHits.length > 0) {
            this.consoleUI.handleHover(null);
            this.hitDot.position.copy(handleHits[0].point);
            this.hitDot.visible = true;
            hitHandled = true;
          } else {
            const uiHits = this.raycaster.intersectObject(this.consoleUI.hitMesh, false);
            if (uiHits.length > 0 && uiHits[0].uv) {
              this.consoleUI.handleHover(uiHits[0].uv);
              this.hitDot.position.copy(uiHits[0].point);
              this.hitDot.visible = true;
              hitHandled = true;
            } else {
              this.consoleUI.handleHover(null);
            }
          }
        }
      }

      if (!hitHandled) {
        if (this.vrMode === 'orrery') {
          const eHits = this.raycaster.intersectObject(this.earthOrbitHitMesh, false);
          const overEarth = eHits.length > 0;
          this.setEarthOrbitHaloState(overEarth, false);
          if (overEarth) {
            this.hitDot.position.copy(eHits[0].point);
            this.hitDot.visible = true;
          } else {
            this.hitDot.visible = false;
          }
        } else if (this.vrMode === 'giant-earth') {
          this.setEarthOrbitHaloState(false, false);
          const eHits = this.raycaster.intersectObject(this.earthMesh, false);
          if (eHits.length > 0) {
            this.hitDot.position.copy(eHits[0].point);
            this.hitDot.visible = true;
          } else {
            this.hitDot.visible = false;
          }
        } else {
          this.setEarthOrbitHaloState(false, false);
          this.hitDot.visible = false;
        }
      } else {
        this.setEarthOrbitHaloState(false, false);
      }
    } else {
      this.hitDot.visible = false;
      if (this.consoleGrabSlot === null) {
        this.consoleUI.setMinimizeHover(false);
        this.consoleUI.setHandleState(false, false);
        this.consoleUI.setDockHover(false);
      }
      if (this.earthOrbitDragSlot === null) {
        this.setEarthOrbitHaloState(false, false);
      }
    }

    // 3) Thumbsticks (move, snap-turn, scale) + Quest A/X (toggle console) & B/Y (reset view)
    this.snapTurnCooldown = Math.max(0, this.snapTurnCooldown - dt);
    for (const source of session.inputSources) {
      const gp = source.gamepad;
      if (!gp) continue;

      // Skip world locomotion/scaling on the specific hand currently adjusting console grab depth!
      if (this.consoleGrabSlot && this.consoleGrabSlot.inputSource === source) {
        continue;
      }

      // Face buttons: xr-standard buttons[4] = A/X (toggle 3D console), buttons[5] = B/Y (reset view)
      const handKey = source.handedness || 'none';
      const prev = this.prevFaceButtons[handKey] ?? { primary: false, secondary: false };
      const primaryDown = Boolean(gp.buttons[4]?.pressed);
      const secondaryDown = Boolean(gp.buttons[5]?.pressed);

      if (primaryDown && !prev.primary) {
        if (this.consoleVisible && this.consoleUI.isMinimized()) {
          // Clicking A/X when minimized re-opens full UI immediately
          this.consoleUI.setMinimized(false);
        } else {
          this.consoleVisible = !this.consoleVisible;
          this.consoleUI.group.visible = this.consoleVisible;
          if (!this.consoleVisible) {
            this.consoleUI.handleSelectEnd();
            this.endConsoleGrab();
            for (const s of this.controllerSlots) s.draggingConsole = false;
          }
        }
        this.triggerHaptic(source, 0.3, 25);
      }
      if (secondaryDown && !prev.secondary) {
        this.resetView();
        this.triggerHaptic(source, 0.4, 35);
      }
      this.prevFaceButtons[handKey] = { primary: primaryDown, secondary: secondaryDown };

      if (gp.axes.length < 4) continue;
      const axX = gp.axes[2] ?? 0;
      const axY = gp.axes[3] ?? 0;

      if (source.handedness === 'left') {
        if (Math.hypot(axX, axY) > 0.16) {
          const forward = new THREE.Vector3();
          this.camera.getWorldDirection(forward);
          forward.y = 0;
          forward.normalize();
          const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
          const moveSpeed = 1.75 * dt;
          this.viewerRig.position.addScaledVector(forward, -axY * moveSpeed);
          this.viewerRig.position.addScaledVector(right, axX * moveSpeed);
        }
      } else if (source.handedness === 'right') {
        // Comfortable 30° snap-turn on right stick horizontal
        if (Math.abs(axX) > 0.65 && this.snapTurnCooldown <= 0) {
          this.viewerRig.rotation.y -= Math.sign(axX) * 30 * DEG2RAD;
          this.snapTurnCooldown = 0.34;
        }
        // Smooth room-scale size zoom on right stick vertical (in Space modes)
        if (Math.abs(axY) > 0.18 && this.vrMode !== 'sky-dome') {
          this.orreryUserScale = THREE.MathUtils.clamp(this.orreryUserScale - axY * dt * 1.05, 0.35, 3.6);
          this.orreryRoot.scale.setScalar(this.orreryUserScale);
        }
      }
    }
  }

  // Desktop VR Preview pointer interaction on the exact same visionOS 3D Console, Grab Handle, Dock Pill & Earth globe
  private setRayFromMouse(e: PointerEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(x, y), this.camera);
  }

  private startDesktopWindowDrag(worldHit: THREE.Vector3) {
    this.desktopDraggingWindow = true;
    this.consoleUI.setHandleState(true, true);
    if (this.desktopControls) this.desktopControls.enabled = false;
    const camNormal = new THREE.Vector3();
    this.camera.getWorldDirection(camNormal).negate();
    this.desktopWindowDragPlane.setFromNormalAndCoplanarPoint(camNormal, worldHit);
    this.desktopWindowDragAnchorLocal.copy(worldHit);
    this.consoleUI.group.worldToLocal(this.desktopWindowDragAnchorLocal);
    this.renderer.domElement.style.cursor = 'grabbing';
  }

  private onDesktopPointerMove = (e: PointerEvent) => {
    this.setRayFromMouse(e);

    // Promote a Dock Pill drag into repositioning if pointer moved > 6px
    if (this.desktopPendingDockTap) {
      const moved = Math.hypot(e.clientX - this.pointerDownXY.x, e.clientY - this.pointerDownXY.y);
      if (moved > 6) {
        this.desktopPendingDockTap = false;
        const dockHits = this.raycaster.intersectObject(this.consoleUI.dockPillMesh, false);
        const anchorPt =
          dockHits.length > 0
            ? dockHits[0].point
            : this.consoleUI.dockPillMesh.getWorldPosition(new THREE.Vector3());
        this.startDesktopWindowDrag(anchorPt);
      }
      return;
    }

    // Active Desktop Orbital Earth Drag (in Orbit Orrery mode)
    if (this.desktopDraggingEarthOrbit) {
      this.applyEarthOrbitDragFromRay(this.raycaster.ray, this.earthOrbitGrabDist);
      return;
    }

    // Active Desktop 3D Window Repositioning
    if (this.desktopDraggingWindow) {
      const hitPt = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(this.desktopWindowDragPlane, hitPt)) {
        const localHit = this.viewerRig.worldToLocal(hitPt.clone());
        const rotatedOffset = this.desktopWindowDragAnchorLocal
          .clone()
          .multiplyScalar(this.consoleUI.group.scale.x)
          .applyQuaternion(this.consoleUI.group.quaternion);
        const desired = localHit.sub(rotatedOffset);
        desired.x = THREE.MathUtils.clamp(desired.x, -2.2, 2.2);
        desired.y = THREE.MathUtils.clamp(desired.y, 0.4, 2.3);
        desired.z = THREE.MathUtils.clamp(desired.z, -2.2, 1.5);
        this.consoleUI.group.position.copy(desired);
        this.orientConsoleTowardViewer(0.016, true);
      }
      return;
    }

    if (this.consoleVisible) {
      if (this.consoleUI.isMinimized()) {
        const dockHits = this.raycaster.intersectObject(this.consoleUI.dockPillMesh, false);
        const hit = dockHits.length > 0;
        this.consoleUI.setDockHover(hit);
        if (hit) {
          this.setEarthOrbitHaloState(false, false);
          this.renderer.domElement.style.cursor = 'pointer';
          return;
        }
      } else {
        const minHits = this.raycaster.intersectObject(this.consoleUI.minimizeBtnHitMesh, false);
        const handleHits = this.raycaster.intersectObject(this.consoleUI.grabHandleHitMesh, false);
        this.consoleUI.setMinimizeHover(minHits.length > 0);
        this.consoleUI.setHandleState(handleHits.length > 0, false);

        if (minHits.length > 0) {
          this.consoleUI.handleHover(null);
          this.setEarthOrbitHaloState(false, false);
          this.renderer.domElement.style.cursor = 'pointer';
          return;
        }
        if (handleHits.length > 0) {
          this.consoleUI.handleHover(null);
          this.setEarthOrbitHaloState(false, false);
          this.renderer.domElement.style.cursor = 'grab';
          return;
        }

        const uiHits = this.raycaster.intersectObject(this.consoleUI.hitMesh, false);
        if (uiHits.length > 0 && uiHits[0].uv) {
          const overCtrl = this.consoleUI.handleHover(uiHits[0].uv);
          this.setEarthOrbitHaloState(false, false);
          this.renderer.domElement.style.cursor = overCtrl ? 'pointer' : 'grab';
          return;
        }
      }
    }

    this.consoleUI.handleHover(null);
    if (this.vrMode === 'orrery') {
      const eHits = this.raycaster.intersectObject(this.earthOrbitHitMesh, false);
      const overEarth = eHits.length > 0;
      this.setEarthOrbitHaloState(overEarth, false);
      this.renderer.domElement.style.cursor = overEarth ? 'grab' : 'default';
    } else if (this.vrMode === 'giant-earth') {
      this.setEarthOrbitHaloState(false, false);
      const eHits = this.raycaster.intersectObject(this.earthMesh, false);
      this.renderer.domElement.style.cursor = eHits.length > 0 ? 'crosshair' : 'grab';
    } else {
      this.setEarthOrbitHaloState(false, false);
      this.renderer.domElement.style.cursor = 'grab';
    }
  };

  private onDesktopPointerDown = (e: PointerEvent) => {
    this.pointerDownXY = { x: e.clientX, y: e.clientY };
    this.setRayFromMouse(e);

    if (this.consoleVisible) {
      if (this.consoleUI.isMinimized()) {
        const dockHits = this.raycaster.intersectObject(this.consoleUI.dockPillMesh, false);
        if (dockHits.length > 0) {
          e.stopImmediatePropagation();
          this.desktopPendingDockTap = true;
          if (this.desktopControls) this.desktopControls.enabled = false;
          return;
        }
      } else {
        const minHits = this.raycaster.intersectObject(this.consoleUI.minimizeBtnHitMesh, false);
        if (minHits.length > 0) {
          e.stopImmediatePropagation();
          this.consoleUI.setMinimized(true);
          return;
        }

        const handleHits = this.raycaster.intersectObject(this.consoleUI.grabHandleHitMesh, false);
        if (handleHits.length > 0) {
          e.stopImmediatePropagation();
          this.startDesktopWindowDrag(handleHits[0].point);
          return;
        }

        const uiHits = this.raycaster.intersectObject(this.consoleUI.hitMesh, false);
        if (uiHits.length > 0 && uiHits[0].uv) {
          e.stopImmediatePropagation();
          if (this.consoleUI.handleSelectStart(uiHits[0].uv)) {
            this.desktopDraggingConsole = true;
            if (this.desktopControls) this.desktopControls.enabled = false;
            return;
          }
          // Clicking dead margin on the glass panel lets you drag-reposition it too!
          this.startDesktopWindowDrag(uiHits[0].point);
          return;
        }
      }
    }

    // In Orbit Orrery mode, pressing on Earth grabs & pulls Earth smoothly along its orbit!
    if (this.vrMode === 'orrery') {
      const eHits = this.raycaster.intersectObject(this.earthOrbitHitMesh, false);
      if (eHits.length > 0) {
        e.stopImmediatePropagation();
        this.desktopDraggingEarthOrbit = true;
        if (this.desktopControls) this.desktopControls.enabled = false;
        this.earthOrbitGrabDist = THREE.MathUtils.clamp(
          this.raycaster.ray.origin.distanceTo(eHits[0].point),
          0.3,
          12.0,
        );
        const orb = computeOrbitalState(this.sim.dayOfYear, this.sim.utcHours, this.sim.obliquityDeg);
        const currLambdaRad = orb.solarLongitudeDeg * DEG2RAD;
        const ptrLambda = this.computeOrbitLambdaRadFromRay(this.raycaster.ray, this.earthOrbitGrabDist);
        if (ptrLambda !== null) {
          let diff = currLambdaRad - ptrLambda;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          this.earthOrbitAngleOffsetRad = diff;
        } else {
          this.earthOrbitAngleOffsetRad = 0;
        }
        if (this.sim.motionMode !== 'day') {
          this.sim.playing = false;
        }
        this.setEarthOrbitHaloState(true, true);
        this.renderer.domElement.style.cursor = 'grabbing';
        return;
      }
    }
  };

  private onDesktopPointerUp = (e: PointerEvent) => {
    if (this.desktopDraggingEarthOrbit) {
      this.desktopDraggingEarthOrbit = false;
      this.setEarthOrbitHaloState(false, false);
      if (this.desktopControls) this.desktopControls.enabled = true;
      this.renderer.domElement.style.cursor = 'default';
      this.emitState(true);
      return;
    }
    if (this.desktopPendingDockTap) {
      this.desktopPendingDockTap = false;
      this.consoleUI.setMinimized(false);
      if (this.desktopControls) this.desktopControls.enabled = true;
      return;
    }
    if (this.desktopDraggingWindow) {
      this.desktopDraggingWindow = false;
      this.consoleUI.setHandleState(false, false);
      if (this.desktopControls) this.desktopControls.enabled = true;
      this.renderer.domElement.style.cursor = 'grab';
      return;
    }
    if (this.desktopDraggingConsole) {
      this.consoleUI.handleSelectEnd();
      this.desktopDraggingConsole = false;
      if (this.desktopControls) this.desktopControls.enabled = true;
      return;
    }
    const dist = Math.hypot(e.clientX - this.pointerDownXY.x, e.clientY - this.pointerDownXY.y);
    if (dist > 6) return;

    if (this.vrMode === 'giant-earth') {
      this.setRayFromMouse(e);
      const eHits = this.raycaster.intersectObject(this.earthMesh, false);
      if (eHits.length > 0) {
        this.pickLocationFromEarthHit(eHits[0].point);
      }
    }
  };

  private updateAstronomicalVisuals(orbital: OrbitalState) {
    if (Math.abs(orbital.obliquityDeg - this.lastObliquityBuilt) > 0.05) {
      this.rebuildVRLatCircles(orbital.obliquityDeg);
    }

    const sunDir = new THREE.Vector3(
      orbital.sunDirectionWorld.x,
      orbital.sunDirectionWorld.y,
      orbital.sunDirectionWorld.z,
    ).normalize();

    // Update Earth & Sun positions inside orreryRoot while preserving user 3D grab orientation!
    if (this.vrMode === 'orrery') {
      this.earthCarrier.position.set(
        orbital.earthPositionAU.x * ORRERY_ORBIT_R,
        0,
        orbital.earthPositionAU.z * ORRERY_ORBIT_R,
      );
      this.sunMesh.position.set(0, 0, 0);
      this.coronaSprite.position.set(0, 0, 0);
    } else if (this.vrMode === 'giant-earth') {
      this.earthCarrier.position.set(0, 0, 0);
      this.sunMesh.position.copy(sunDir).multiplyScalar(19);
      this.coronaSprite.position.copy(this.sunMesh.position);
    }

    this.earthTiltGroup.rotation.x = -orbital.obliquityDeg * DEG2RAD;
    this.earthSpinGroup.rotation.y = orbital.earthSpinRotationRad;

    // Transform parallel Sun direction through orreryRoot's full 3D world quaternion so daylight,
    // twilight, cloud shadows, & city lights stay 100% locked even when rotated/tilted freely in VR!
    this.orreryRoot.updateMatrixWorld(false);
    this.orreryRoot.getWorldQuaternion(this.tempQuatA);
    const worldSunDir = sunDir.clone().applyQuaternion(this.tempQuatA).normalize();
    this.earthMat.uniforms.uSunDir.value.copy(worldSunDir);
    this.cloudsMat.uniforms.uSunDir.value.copy(worldSunDir);
    this.atmoMat.uniforms.uSunDir.value.copy(worldSunDir);
    this.sunRaysGroup.rotation.y = Math.atan2(-sunDir.z, sunDir.x);

    const pinV = latLonToSphereVec3(this.sim.latitude, this.sim.longitude, 1.008);
    const pinPos = new THREE.Vector3(pinV.x, pinV.y, pinV.z);
    this.observerPinGroup.position.copy(pinPos);
    this.observerPinGroup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), pinPos.clone().normalize());

    const subV = latLonToSphereVec3(orbital.subsolarLatDeg, orbital.subsolarLonDeg, 1.008);
    const subPos = new THREE.Vector3(subV.x, subV.y, subV.z);
    this.subsolarGroup.position.copy(subPos);
    this.subsolarGroup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), subPos.clone().normalize());

    // Update 360° Sky Dome environment when active
    if (this.vrMode === 'sky-dome') {
      const local = computeLocalSolarState(orbital, this.sim.latitude, this.sim.longitude);
      const sunUnit = altAzToSkyVec3(local.altitudeDeg, local.azimuthDeg, 1);
      const sVec = new THREE.Vector3(sunUnit.x, sunUnit.y, sunUnit.z);
      const sPos = sVec.clone().multiplyScalar(SKY_DOME_R * 0.94);

      this.skySunOrb.position.copy(sPos);
      this.skySunOrb.visible = local.altitudeDeg > -1.0;

      this.skyMat.uniforms.uSunDir.value.copy(sVec);
      this.skyMat.uniforms.uSunAlt.value = local.altitudeDeg;

      this.starRotEuler.set(
        (90 - this.sim.latitude) * DEG2RAD,
        -(orbital.earthSpinRotationRad + this.sim.longitude * DEG2RAD),
        0,
        'YXZ',
      );
      this.starRotMat4.makeRotationFromEuler(this.starRotEuler);
      this.starRotMat3.setFromMatrix4(this.starRotMat4);
      this.skyMat.uniforms.uStarRot.value.copy(this.starRotMat3);

      const dayMix = Math.max(0, Math.min(1, (local.altitudeDeg + 4) / 18));
      this.skyGroundMat.color.setRGB(0.08 + dayMix * 0.16, 0.12 + dayMix * 0.24, 0.16 + dayMix * 0.14);
      this.skySunLight.position.copy(sPos);
      this.skySunLight.intensity = local.altitudeDeg > -0.8 ? 0.5 + dayMix * 2.1 : 0.08;
      this.skyHemiLight.intensity = 0.28 + dayMix * 0.65;

      // Cast shadow from 2.15m gnomon
      if (local.shadowLengthRatio !== null && local.altitudeDeg > -0.5) {
        this.skyShadowMesh.visible = true;
        const shLen = Math.min(SKY_RING_MAX_R - 2.5, SKY_GNOMON_H * local.shadowLengthRatio);
        this.skyShadowMesh.scale.set(1, 1, Math.max(0.2, shLen));
        const shAz = local.shadowAzimuthDeg * DEG2RAD;
        this.skyShadowMesh.rotation.y = Math.atan2(Math.sin(shAz), -Math.cos(shAz));
      } else {
        this.skyShadowMesh.visible = false;
      }

      // Rebuild overhead sun arcs when day/location/tilt changes
      const pathKey = `${Math.round(this.sim.dayOfYear * 2)}|${this.sim.latitude.toFixed(1)}|${this.sim.obliquityDeg.toFixed(1)}`;
      if (pathKey !== this.lastSkyPathKey) {
        this.rebuildVRSkyArcs(orbital);
        this.lastSkyPathKey = pathKey;
      }
    }
  }

  private rebuildVRSkyArcs(orbital: OrbitalState) {
    const r = SKY_DOME_R * 0.945;
    const makeSegs = (doy: number) => {
      const pts = computeDailySunPath(doy, this.sim.latitude, this.sim.longitude, orbital.obliquityDeg, undefined, 72);
      const verts: THREE.Vector3[] = [];
      for (let i = 0; i < pts.length - 1; i++) {
        if (pts[i].altitudeDeg >= -0.3 && pts[i + 1].altitudeDeg >= -0.3) {
          verts.push(
            new THREE.Vector3(pts[i].skyPos.x * r, pts[i].skyPos.y * r, pts[i].skyPos.z * r),
            new THREE.Vector3(pts[i + 1].skyPos.x * r, pts[i + 1].skyPos.y * r, pts[i + 1].skyPos.z * r),
          );
        }
      }
      return verts;
    };

    const todayVerts = makeSegs(orbital.dayOfYear);
    this.skyTodayArc.geometry.dispose();
    this.skyTodayArc.geometry = new THREE.BufferGeometry().setFromPoints(
      todayVerts.length ? todayVerts : [new THREE.Vector3()],
    );

    while (this.skySeasonalGroup.children.length > 0) {
      const c = this.skySeasonalGroup.children[0];
      this.skySeasonalGroup.remove(c);
    }

    for (const ref of [
      { doy: JUNE_SOLSTICE_DOY, col: 0xf59e0b },
      { doy: MARCH_EQUINOX_DOY, col: 0x34d399 },
      { doy: DECEMBER_SOLSTICE_DOY, col: 0x60a5fa },
    ]) {
      const segs = makeSegs(ref.doy);
      if (segs.length === 0) continue;
      const line = new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints(segs),
        new THREE.LineDashedMaterial({ color: ref.col, transparent: true, opacity: 0.44, dashSize: 1.0, gapSize: 0.8 }),
      );
      line.computeLineDistances();
      this.skySeasonalGroup.add(line);
    }
  }

  private emitState(force = false) {
    const now = performance.now();
    if (!force && now - this.lastSyncToReactMs < 350) return;
    this.lastSyncToReactMs = now;
    this.callbacks.onStateChange({ ...this.sim });
  }

  private renderFrame = () => {
    if (this.disposed) return;

    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;
    const nowMs = performance.now();

    // Advance simulation clock when playing
    if (this.sim.playing) {
      if (this.sim.motionMode === 'day') {
        const nextUtc = this.sim.utcHours + dt * 1.6;
        if (nextUtc >= 24) {
          this.sim.dayOfYear = ((this.sim.dayOfYear - 1 + Math.floor(nextUtc / 24)) % DAYS_IN_YEAR) + 1;
          this.sim.utcHours = nextUtc % 24;
        } else {
          this.sim.utcHours = nextUtc;
        }
      } else if (this.sim.motionMode === 'year') {
        const nextDoy = this.sim.dayOfYear + dt * 22;
        this.sim.dayOfYear = nextDoy > DAYS_IN_YEAR ? ((nextDoy - 1) % DAYS_IN_YEAR) + 1 : nextDoy;
      } else {
        this.sim.utcHours = (this.sim.utcHours + dt * 8.0) % 24;
        const nextDoy = this.sim.dayOfYear + dt * 12;
        this.sim.dayOfYear = nextDoy > DAYS_IN_YEAR ? ((nextDoy - 1) % DAYS_IN_YEAR) + 1 : nextDoy;
      }
      this.emitState(false);
    }

    // Process XR grab / thumbstick / console inputs BEFORE updating astronomical visuals so
    // rotated lighting & slider changes reflect on the exact same 90Hz/120Hz frame with zero lag!
    if (!this.isDesktopPreview) {
      this.updateXRInput(dt);
    } else if (this.desktopControls) {
      this.desktopControls.update();
    }

    this.sunMat.uniforms.uTime.value = elapsed;
    this.skyMat.uniforms.uTime.value = elapsed;
    if (this.vrMode !== 'sky-dome') {
      // Lock the celestial sphere to viewer position (zero rotation) so stars & Milky Way sit at true infinity!
      this.deepSpaceSky.group.position.copy(this.viewerRig.position);
      this.deepSpaceSky.update(this.renderer, elapsed);
    }
    this.cloudsMesh.rotation.y += dt * 0.008;
    this.earthMat.uniforms.uCloudOffsetU.value = (this.cloudsMesh.rotation.y / (Math.PI * 2)) % 1;

    const orbital = computeOrbitalState(this.sim.dayOfYear, this.sim.utcHours, this.sim.obliquityDeg);
    const local = computeLocalSolarState(orbital, this.sim.latitude, this.sim.longitude);
    const summary = computeDaySummary(this.sim.dayOfYear, this.sim.latitude, this.sim.longitude, this.sim.obliquityDeg);
    const tzInfo = resolveTimeZoneInfo(this.sim.dayOfYear, this.sim.longitude, this.sim.timeZone);
    const clockSegments = computeClockTwilightSegments(
      this.sim.dayOfYear,
      this.sim.latitude,
      this.sim.longitude,
      tzInfo.offsetHours,
      this.sim.obliquityDeg,
    );

    this.updateAstronomicalVisuals(orbital);

    this.consoleUI.update(
      {
        vrMode: this.vrMode,
        playing: this.sim.playing,
        motionMode: this.sim.motionMode,
        dayOfYear: this.sim.dayOfYear,
        utcHours: this.sim.utcHours,
        obliquityDeg: this.sim.obliquityDeg,
        latitude: this.sim.latitude,
        longitude: this.sim.longitude,
        locationName: this.sim.locationName,
        orbital,
        local,
        summary,
        tzInfo,
        clockSegments,
        language: this.sim.language,
      },
      nowMs,
    );

    this.renderer.render(this.scene, this.camera);
  };

  public handleResize() {
    if (this.disposed || this.renderer.xr.isPresenting) return;
    const w = Math.max(this.container.clientWidth, 1);
    const h = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  public exit() {
    this.emitState(true);
    if (this.xrSession) {
      void this.xrSession.end();
    } else {
      this.callbacks.onExit();
    }
  }

  public dispose() {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    if (this.xrSession) {
      void this.xrSession.end();
      this.xrSession = null;
    }
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointermove', this.onDesktopPointerMove);
    dom.removeEventListener('pointerdown', this.onDesktopPointerDown, { capture: true });
    dom.removeEventListener('pointerup', this.onDesktopPointerUp);
    this.desktopControls?.dispose();
    this.consoleUI.dispose();
    this.deepSpaceSky.dispose();
    this.textures.dispose();
    this.renderer.dispose();
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
