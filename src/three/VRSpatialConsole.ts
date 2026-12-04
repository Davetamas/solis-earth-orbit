import * as THREE from 'three';
import {
  DAYS_IN_YEAR,
  DECEMBER_SOLSTICE_DOY,
  EARTH_DEFAULT_OBLIQUITY_DEG,
  JUNE_SOLSTICE_DOY,
  MARCH_EQUINOX_DOY,
  SEPTEMBER_EQUINOX_DOY,
  formatHoursHHMM,
  normalizeHours,
  type DaySummary,
  type LocalSolarState,
  type OrbitalState,
  type TimeZoneInfo,
  type TwilightPhase,
} from '../astronomy/engine';
import {
  formatDateLocalized,
  formatDayCount,
  formatDurationLocalized,
  formatLatLonLocalized,
  formatSeasonLocalized,
  formatTwilightLocalized,
  getText,
  translateLocationName,
  type Language,
} from '../i18n/translations';

export type VREnvironmentMode = 'orrery' | 'giant-earth' | 'sky-dome';

export interface VRConsoleSnapshot {
  vrMode: VREnvironmentMode;
  playing: boolean;
  motionMode: 'day' | 'year' | 'both';
  dayOfYear: number;
  utcHours: number;
  obliquityDeg: number;
  latitude: number;
  longitude: number;
  locationName: string;
  orbital: OrbitalState;
  local: LocalSolarState;
  summary: DaySummary;
  tzInfo: TimeZoneInfo;
  clockSegments: DaySummary['twilightSegments'];
  language: Language;
}

export interface VRConsoleActions {
  setVRMode: (mode: VREnvironmentMode) => void;
  togglePlay: () => void;
  setMotionMode: (mode: 'day' | 'year' | 'both') => void;
  setDayOfYear: (doy: number) => void;
  setLocalClockHour: (hour: number) => void;
  setObliquity: (deg: number) => void;
  jumpSunrise: () => void;
  jumpNoon: () => void;
  jumpSunset: () => void;
  cycleCity: (delta: number) => void;
  resetView: () => void;
  toggleMinimized: () => void;
  exitVR: () => void;
}

type ButtonKind = 'segment' | 'pill' | 'circle' | 'bento' | 'danger' | 'play';

interface ButtonRect {
  id: string;
  label: string;
  sublabel?: string;
  meta?: string;
  kind: ButtonKind;
  x: number;
  y: number;
  w: number;
  h: number;
  active?: boolean;
  dotColor?: string;
  onClick: () => void;
}

interface SliderRect {
  id: 'day' | 'time' | 'tilt';
  x: number;
  y: number;
  w: number;
  h: number;
  onScrub: (t: number) => void;
}

// High-DPI Retina 2x canvas for razor-sharp Apple visionOS typography & vector icons in Quest 3
const CANVAS_W = 2048;
const CANVAS_H = 1140;
const PANEL_WIDTH_M = 1.14;
const PANEL_HEIGHT_M = PANEL_WIDTH_M * (CANVAS_H / CANVAS_W); // ~0.635m

// Compact floating dock pill when interface is put away / minimized
const DOCK_CANVAS_W = 760;
const DOCK_CANVAS_H = 168;
const DOCK_WIDTH_M = 0.42;
const DOCK_HEIGHT_M = DOCK_WIDTH_M * (DOCK_CANVAS_H / DOCK_CANVAS_W);

// Bottom visionOS window bar offset below main panel
const WINDOW_BAR_Y = -PANEL_HEIGHT_M / 2 - 0.052;

const PHASE_COLORS: Record<TwilightPhase, string> = {
  daylight: '#d9922b',
  'golden-hour': '#b5674c',
  'civil-twilight': '#524952',
  'nautical-twilight': '#2c2c33',
  'astronomical-twilight': '#1c1c21',
  night: '#121215',
};

const FONT_SANS = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif';
const FONT_DISPLAY = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", system-ui, sans-serif';
const FONT_MONO = '"SF Mono", "JetBrains Mono", ui-monospace, Menlo, monospace';

/**
 * Apple visionOS-grade interactive 3D spatial console with:
 * - Retina 2048×1140 frosted obsidian glass panel matching the web Obsidian Studio UI
 * - Physical floating bottom Grab Handle capsule for 6DoF repositioning anywhere in space
 * - Circular Minimize button that collapses the panel into a sleek unobtrusive floating Dock Pill
 */
export class VRSpatialConsole {
  public readonly group: THREE.Group;
  public readonly panelGroup: THREE.Group;
  public readonly hitMesh: THREE.Mesh;
  public readonly grabHandleHitMesh: THREE.Mesh;
  public readonly minimizeBtnHitMesh: THREE.Mesh;
  public readonly dockPillMesh: THREE.Mesh;

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;

  private dockCanvas: HTMLCanvasElement;
  private dockCtx: CanvasRenderingContext2D;
  private dockTexture: THREE.CanvasTexture;

  private handleCanvas: HTMLCanvasElement;
  private handleCtx: CanvasRenderingContext2D;
  private handleTexture: THREE.CanvasTexture;

  private minBtnCanvas: HTMLCanvasElement;
  private minBtnCtx: CanvasRenderingContext2D;
  private minBtnTexture: THREE.CanvasTexture;

  private actions: VRConsoleActions;
  private buttons: ButtonRect[] = [];
  private sliders: SliderRect[] = [];
  private hoveredId: string | null = null;
  private activeSlider: SliderRect | null = null;
  private lastRenderKey = '';
  private lastDockKey = '';
  private lastRedrawMs = 0;

  private minimized = false;
  private handleHovered = false;
  private handleGrabbed = false;
  private minBtnHovered = false;
  private dockHovered = false;
  private currentLang: Language = 'en';

  constructor(actions: VRConsoleActions) {
    this.actions = actions;
    this.group = new THREE.Group();
    this.panelGroup = new THREE.Group();
    this.group.add(this.panelGroup);

    // 1) Main high-DPI visionOS frosted glass panel
    this.canvas = document.createElement('canvas');
    this.canvas.width = CANVAS_W;
    this.canvas.height = CANVAS_H;
    this.ctx = this.canvas.getContext('2d')!;

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 16;

    const geom = new THREE.PlaneGeometry(PANEL_WIDTH_M, PANEL_HEIGHT_M);
    const mat = new THREE.MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      side: THREE.DoubleSide,
    });
    this.hitMesh = new THREE.Mesh(geom, mat);
    this.panelGroup.add(this.hitMesh);

    // 2) Signature visionOS Bottom Floating Grab Handle Capsule (reposition panel anywhere in 3D space!)
    this.handleCanvas = document.createElement('canvas');
    this.handleCanvas.width = 512;
    this.handleCanvas.height = 112;
    this.handleCtx = this.handleCanvas.getContext('2d')!;
    this.handleTexture = new THREE.CanvasTexture(this.handleCanvas);
    this.handleTexture.colorSpace = THREE.SRGBColorSpace;
    this.handleTexture.anisotropy = 8;

    const handleVisual = new THREE.Mesh(
      new THREE.PlaneGeometry(0.36, 0.078),
      new THREE.MeshBasicMaterial({ map: this.handleTexture, transparent: true, side: THREE.DoubleSide }),
    );
    handleVisual.position.set(0.032, WINDOW_BAR_Y, 0.004);
    this.panelGroup.add(handleVisual);

    // Slightly generous invisible collider so grabbing with a Quest laser or pinch feels effortless!
    this.grabHandleHitMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.42, 0.095),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.grabHandleHitMesh.position.set(0.032, WINDOW_BAR_Y, 0.006);
    this.panelGroup.add(this.grabHandleHitMesh);

    // 3) Signature visionOS Circular Minimize ("Put Away") Button right beside the grab handle
    this.minBtnCanvas = document.createElement('canvas');
    this.minBtnCanvas.width = 160;
    this.minBtnCanvas.height = 160;
    this.minBtnCtx = this.minBtnCanvas.getContext('2d')!;
    this.minBtnTexture = new THREE.CanvasTexture(this.minBtnCanvas);
    this.minBtnTexture.colorSpace = THREE.SRGBColorSpace;
    this.minBtnTexture.anisotropy = 8;

    const minBtnVisual = new THREE.Mesh(
      new THREE.PlaneGeometry(0.068, 0.068),
      new THREE.MeshBasicMaterial({ map: this.minBtnTexture, transparent: true, side: THREE.DoubleSide }),
    );
    minBtnVisual.position.set(-0.215, WINDOW_BAR_Y, 0.004);
    this.panelGroup.add(minBtnVisual);

    this.minimizeBtnHitMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.088, 0.088),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.minimizeBtnHitMesh.position.set(-0.215, WINDOW_BAR_Y, 0.006);
    this.panelGroup.add(this.minimizeBtnHitMesh);

    // 4) Compact Floating Dock Pill (shown when minimized so user has an unobstructed VR view + 1-tap expand!)
    this.dockCanvas = document.createElement('canvas');
    this.dockCanvas.width = DOCK_CANVAS_W;
    this.dockCanvas.height = DOCK_CANVAS_H;
    this.dockCtx = this.dockCanvas.getContext('2d')!;
    this.dockTexture = new THREE.CanvasTexture(this.dockCanvas);
    this.dockTexture.colorSpace = THREE.SRGBColorSpace;
    this.dockTexture.anisotropy = 16;

    this.dockPillMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(DOCK_WIDTH_M, DOCK_HEIGHT_M),
      new THREE.MeshBasicMaterial({ map: this.dockTexture, transparent: true, side: THREE.DoubleSide }),
    );
    this.dockPillMesh.position.set(0, WINDOW_BAR_Y, 0.004);
    this.dockPillMesh.visible = false;
    this.group.add(this.dockPillMesh);

    this.drawWindowBar();
  }

  public isMinimized(): boolean {
    return this.minimized;
  }

  public setMinimized(min: boolean) {
    if (this.minimized === min) return;
    this.minimized = min;
    this.panelGroup.visible = !min;
    this.dockPillMesh.visible = min;
    this.activeSlider = null;
    this.hoveredId = null;
    this.handleHovered = false;
    this.minBtnHovered = false;
    this.dockHovered = false;
    this.lastRenderKey = '';
    this.lastDockKey = '';
    this.drawWindowBar();
  }

  public setHandleState(hovered: boolean, grabbed: boolean) {
    if (this.handleHovered === hovered && this.handleGrabbed === grabbed) return;
    this.handleHovered = hovered;
    this.handleGrabbed = grabbed;
    this.drawWindowBar();
  }

  public setMinimizeHover(hovered: boolean) {
    if (this.minBtnHovered === hovered) return;
    this.minBtnHovered = hovered;
    this.drawWindowBar();
  }

  public setDockHover(hovered: boolean) {
    if (this.dockHovered === hovered) return;
    this.dockHovered = hovered;
    this.lastDockKey = '';
  }

  private drawWindowBar() {
    // Draw visionOS translucent floating pill grab handle
    const hctx = this.handleCtx;
    hctx.clearRect(0, 0, 512, 112);

    // Soft glass backdrop capsule behind handle when hovered/grabbed
    if (this.handleHovered || this.handleGrabbed) {
      hctx.fillStyle = this.handleGrabbed ? 'rgba(245, 166, 35, 0.24)' : 'rgba(255, 255, 255, 0.14)';
      hctx.strokeStyle = this.handleGrabbed ? 'rgba(245, 166, 35, 0.72)' : 'rgba(255, 255, 255, 0.35)';
      hctx.lineWidth = 3;
      hctx.beginPath();
      hctx.roundRect(14, 14, 484, 84, 42);
      hctx.fill();
      hctx.stroke();
    }

    // Main iconic visionOS horizontal grab bar pill
    const barW = this.handleHovered || this.handleGrabbed ? 340 : 300;
    const barH = this.handleHovered || this.handleGrabbed ? 22 : 18;
    const bx = (512 - barW) / 2;
    const by = (112 - barH) / 2;
    hctx.fillStyle = this.handleGrabbed
      ? '#f5a623'
      : this.handleHovered
        ? '#ffffff'
        : 'rgba(245, 245, 247, 0.56)';
    hctx.beginPath();
    hctx.roundRect(bx, by, barW, barH, barH / 2);
    hctx.fill();

    // Subtle micro label on hover
    if (this.handleHovered || this.handleGrabbed) {
      const tr = getText(this.currentLang);
      hctx.fillStyle = this.handleGrabbed ? '#fef3c7' : '#e4e4e7';
      hctx.font = `600 18px ${FONT_SANS}`;
      hctx.textAlign = 'center';
      hctx.textBaseline = 'middle';
      hctx.fillText(this.handleGrabbed ? tr.vrMovingWindow : tr.vrDragToMove, 256, 84);
    }
    this.handleTexture.needsUpdate = true;

    // Draw circular visionOS Minimize ("Put Away") button
    const mctx = this.minBtnCtx;
    mctx.clearRect(0, 0, 160, 160);
    mctx.fillStyle = this.minBtnHovered ? 'rgba(255, 255, 255, 0.28)' : 'rgba(24, 24, 28, 0.88)';
    mctx.strokeStyle = this.minBtnHovered ? 'rgba(255, 255, 255, 0.65)' : 'rgba(255, 255, 255, 0.22)';
    mctx.lineWidth = 4;
    mctx.beginPath();
    mctx.arc(80, 80, 56, 0, Math.PI * 2);
    mctx.fill();
    mctx.stroke();

    // Crisp horizontal minus bar icon
    mctx.strokeStyle = this.minBtnHovered ? '#ffffff' : '#d4d4d8';
    mctx.lineWidth = 7;
    mctx.lineCap = 'round';
    mctx.beginPath();
    mctx.moveTo(56, 80);
    mctx.lineTo(104, 80);
    mctx.stroke();
    this.minBtnTexture.needsUpdate = true;
  }

  private drawDockPill(snap: VRConsoleSnapshot, localClock: number) {
    const ctx = this.dockCtx;
    const W = DOCK_CANVAS_W;
    const H = DOCK_CANVAS_H;
    ctx.clearRect(0, 0, W, H);

    // Smoked obsidian visionOS floating pill
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, this.dockHovered ? 'rgba(42, 42, 48, 0.96)' : 'rgba(24, 24, 28, 0.92)');
    grad.addColorStop(1, this.dockHovered ? 'rgba(26, 26, 30, 0.96)' : 'rgba(14, 14, 17, 0.94)');
    ctx.fillStyle = grad;
    ctx.strokeStyle = this.handleGrabbed
      ? 'rgba(245, 166, 35, 0.85)'
      : this.dockHovered
        ? 'rgba(255, 255, 255, 0.42)'
        : 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = this.dockHovered || this.handleGrabbed ? 4 : 2.5;
    ctx.beginPath();
    ctx.roundRect(12, 14, W - 24, H - 28, (H - 28) / 2);
    ctx.fill();
    ctx.stroke();

    // Solar dot emblem
    ctx.fillStyle = '#f5a623';
    ctx.beginPath();
    ctx.arc(64, H / 2, 13, 0, Math.PI * 2);
    ctx.fill();

    // Brand + live time
    const tr = getText(snap.language);
    const cityDisplay = translateLocationName(snap.locationName, snap.language);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f5f5f7';
    ctx.font = `600 34px ${FONT_DISPLAY}`;
    ctx.fillText('Solis', 96, H / 2 - 14);

    ctx.fillStyle = '#a1a1aa';
    ctx.font = `500 24px ${FONT_MONO}`;
    ctx.fillText(`${cityDisplay} · ${formatHoursHHMM(localClock)}`, 96, H / 2 + 22);

    // Right expand badge
    ctx.fillStyle = this.dockHovered ? '#f5f5f7' : 'rgba(255, 255, 255, 0.12)';
    ctx.beginPath();
    ctx.roundRect(W - 236, H / 2 - 30, 196, 60, 30);
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.fillStyle = this.dockHovered ? '#09090b' : '#f5f5f7';
    ctx.font = `600 22px ${FONT_SANS}`;
    ctx.fillText(this.handleGrabbed ? tr.vrMovingShort : tr.vrOpenUI, W - 138, H / 2 + 1);

    this.dockTexture.needsUpdate = true;
  }

  private uvToCanvas(uv: THREE.Vector2): { px: number; py: number } {
    return {
      px: uv.x * CANVAS_W,
      py: (1 - uv.y) * CANVAS_H,
    };
  }

  public handleHover(uv: THREE.Vector2 | null): boolean {
    if (!uv || this.minimized) {
      if (this.hoveredId !== null) {
        this.hoveredId = null;
        this.lastRenderKey = '';
      }
      return false;
    }

    const { px, py } = this.uvToCanvas(uv);

    if (this.activeSlider) {
      const t = Math.max(0, Math.min(1, (px - this.activeSlider.x) / this.activeSlider.w));
      this.activeSlider.onScrub(t);
      return true;
    }

    let nextHover: string | null = null;
    for (const s of this.sliders) {
      if (px >= s.x - 24 && px <= s.x + s.w + 24 && py >= s.y - 26 && py <= s.y + s.h + 26) {
        nextHover = `slider:${s.id}`;
        break;
      }
    }
    if (!nextHover) {
      for (const b of this.buttons) {
        if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) {
          nextHover = b.id;
          break;
        }
      }
    }

    if (nextHover !== this.hoveredId) {
      this.hoveredId = nextHover;
      this.lastRenderKey = '';
    }
    return nextHover !== null;
  }

  public handleSelectStart(uv: THREE.Vector2): boolean {
    if (this.minimized) return false;
    const { px, py } = this.uvToCanvas(uv);

    for (const s of this.sliders) {
      if (px >= s.x - 28 && px <= s.x + s.w + 28 && py >= s.y - 32 && py <= s.y + s.h + 32) {
        this.activeSlider = s;
        const t = Math.max(0, Math.min(1, (px - s.x) / s.w));
        s.onScrub(t);
        this.lastRenderKey = '';
        return true;
      }
    }

    for (const b of this.buttons) {
      if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) {
        b.onClick();
        this.lastRenderKey = '';
        return true;
      }
    }
    return false;
  }

  public handleSelectEnd() {
    this.activeSlider = null;
  }

  public update(snap: VRConsoleSnapshot, nowMs: number) {
    if (snap.language !== this.currentLang) {
      this.currentLang = snap.language;
      this.lastRenderKey = '';
      this.lastDockKey = '';
      this.drawWindowBar();
    }
    const localClock = normalizeHours(snap.utcHours + snap.tzInfo.offsetHours);

    if (this.minimized) {
      const dockKey = `${snap.language}|${snap.locationName}|${Math.round(localClock * 30)}|${this.dockHovered ? 1 : 0}|${this.handleGrabbed ? 1 : 0}`;
      if (dockKey !== this.lastDockKey) {
        this.lastDockKey = dockKey;
        this.drawDockPill(snap, localClock);
      }
      return;
    }

    const key = [
      snap.language,
      snap.vrMode,
      snap.playing ? 1 : 0,
      snap.motionMode,
      Math.round(snap.dayOfYear * 2),
      Math.round(localClock * 30),
      Math.round(snap.obliquityDeg * 5),
      snap.locationName,
      snap.latitude.toFixed(1),
      snap.longitude.toFixed(1),
      this.hoveredId ?? '',
      this.activeSlider?.id ?? '',
    ].join('|');

    if (key === this.lastRenderKey) return;
    if (nowMs - this.lastRedrawMs < 45 && !this.activeSlider && this.lastRenderKey !== '') return;

    this.lastRenderKey = key;
    this.lastRedrawMs = nowMs;
    this.draw(snap, localClock);
  }

  private draw(snap: VRConsoleSnapshot, localClock: number) {
    const ctx = this.ctx;
    const W = CANVAS_W;
    const H = CANVAS_H;

    ctx.clearRect(0, 0, W, H);

    // 1) Apple visionOS Frosted Smoked-Obsidian Glass Window
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, 'rgba(26, 26, 30, 0.93)');
    bgGrad.addColorStop(0.5, 'rgba(17, 17, 20, 0.94)');
    bgGrad.addColorStop(1, 'rgba(12, 12, 14, 0.96)');

    ctx.fillStyle = bgGrad;
    ctx.beginPath();
    ctx.roundRect(10, 10, W - 20, H - 20, 56);
    ctx.fill();

    // Subtle top-down glass sheen reflection
    const sheen = ctx.createLinearGradient(0, 10, 0, 220);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.065)');
    sheen.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = sheen;
    ctx.beginPath();
    ctx.roundRect(10, 10, W - 20, 220, [56, 56, 0, 0]);
    ctx.fill();

    // Outer hairline glass edge + luminous top specular edge
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(10, 10, W - 20, H - 20, 56);
    ctx.stroke();

    const specStroke = ctx.createLinearGradient(120, 0, W - 120, 0);
    specStroke.addColorStop(0, 'rgba(255, 255, 255, 0.0)');
    specStroke.addColorStop(0.5, 'rgba(255, 255, 255, 0.34)');
    specStroke.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
    ctx.strokeStyle = specStroke;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(90, 11.5);
    ctx.lineTo(W - 90, 11.5);
    ctx.stroke();

    this.buttons = [];
    this.sliders = [];

    const padX = 52;
    const lang = snap.language;
    const tr = getText(lang);
    const dateLabel = formatDateLocalized(snap.dayOfYear, lang);
    const seasonRaw = snap.latitude >= 0 ? snap.orbital.northSeasonLabel : snap.orbital.southSeasonLabel;
    const seasonShort = formatSeasonLocalized(seasonRaw, lang, true);
    const cityDisplay = translateLocationName(snap.locationName, lang);

    // =========================================================================
    // HEADER ROW (y: 44..166) — Brand/City + Unified Mode Switcher + Actions
    // =========================================================================
    // Minimalist Solis sun emblem badge
    ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(padX, 54, 72, 72, 22);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f5a623';
    ctx.beginPath();
    ctx.arc(padX + 36, 90, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(245, 166, 35, 0.5)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(padX + 36, 90, 21, 0, Math.PI * 2);
    ctx.stroke();

    // City Name + Coords & Season
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f5f5f7';
    ctx.font = `600 44px ${FONT_DISPLAY}`;
    ctx.fillText(cityDisplay, padX + 94, 76);

    ctx.fillStyle = '#8e8e93';
    ctx.font = `500 24px ${FONT_MONO}`;
    ctx.fillText(`${formatLatLonLocalized(snap.latitude, snap.longitude, lang)}  ·  ${seasonShort}`, padX + 94, 116);

    // Compact Prev / Next City circular chevrons right beside city name
    this.buttons.push(
      {
        id: 'prev-city',
        label: '‹',
        kind: 'circle',
        x: 590,
        y: 62,
        w: 58,
        h: 58,
        onClick: () => this.actions.cycleCity(-1),
      },
      {
        id: 'next-city',
        label: '›',
        kind: 'circle',
        x: 658,
        y: 62,
        w: 58,
        h: 58,
        onClick: () => this.actions.cycleCity(1),
      },
    );

    // Center Unified visionOS Segmented Control (Orbit Orrery | Giant Earth | 360° Sky)
    const segX = 766;
    const segY = 52;
    const segW = 810;
    const segH = 78;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.055)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(segX, segY, segW, segH, 39);
    ctx.fill();
    ctx.stroke();

    const segPad = 7;
    const segBtnW = (segW - segPad * 2 - 10) / 3;
    this.buttons.push(
      {
        id: 'mode-orrery',
        label: tr.vrTabOrrery,
        kind: 'segment',
        x: segX + segPad,
        y: segY + segPad,
        w: segBtnW,
        h: segH - segPad * 2,
        active: snap.vrMode === 'orrery',
        onClick: () => this.actions.setVRMode('orrery'),
      },
      {
        id: 'mode-earth',
        label: tr.vrTabEarth,
        kind: 'segment',
        x: segX + segPad + segBtnW + 5,
        y: segY + segPad,
        w: segBtnW,
        h: segH - segPad * 2,
        active: snap.vrMode === 'giant-earth',
        onClick: () => this.actions.setVRMode('giant-earth'),
      },
      {
        id: 'mode-sky',
        label: tr.vrTabSky,
        kind: 'segment',
        x: segX + segPad + (segBtnW + 5) * 2,
        y: segY + segPad,
        w: segBtnW,
        h: segH - segPad * 2,
        active: snap.vrMode === 'sky-dome',
        onClick: () => this.actions.setVRMode('sky-dome'),
      },
    );

    // Right Actions: Reset View + Exit VR
    this.buttons.push(
      {
        id: 'reset-view',
        label: tr.reset,
        kind: 'pill',
        x: 1618,
        y: 56,
        w: 176,
        h: 70,
        onClick: () => this.actions.resetView(),
      },
      {
        id: 'exit-vr',
        label: tr.vrExit,
        kind: 'danger',
        x: 1810,
        y: 56,
        w: 186,
        h: 70,
        onClick: () => this.actions.exitVR(),
      },
    );

    // Hairline divider under header
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(padX, 162);
    ctx.lineTo(W - padX, 162);
    ctx.stroke();

    // =========================================================================
    // BENTO TELEMETRY & CLICKABLE SUN SCHEDULE STRIP (y: 192..342)
    // =========================================================================
    const bentoY = 192;
    const bentoH = 148;
    const bentoGap = 22;
    const bentoW = (W - padX * 2 - bentoGap * 3) / 4;

    const riseVal =
      snap.summary.regime === 'polar-day'
        ? tr.vr24hSun
        : snap.summary.regime === 'polar-night'
          ? tr.vrPolarNight
          : formatHoursHHMM((snap.summary.sunriseUtcHours ?? 0) + snap.tzInfo.offsetHours);
    const noonVal = formatHoursHHMM(snap.summary.solarNoonUtcHours + snap.tzInfo.offsetHours);
    const setVal =
      snap.summary.regime === 'polar-day'
        ? tr.vrNoSunset
        : snap.summary.regime === 'polar-night'
          ? tr.vr0hDay
          : formatHoursHHMM((snap.summary.sunsetUtcHours ?? 0) + snap.tzInfo.offsetHours);

    this.buttons.push(
      {
        id: 'jump-rise',
        label: riseVal,
        sublabel: tr.vrSunriseKicker,
        meta:
          snap.summary.civilDawnUtcHours !== null
            ? `${tr.dawn} ${formatHoursHHMM(snap.summary.civilDawnUtcHours + snap.tzInfo.offsetHours)} · ${snap.tzInfo.label}`
            : snap.tzInfo.label,
        kind: 'bento',
        dotColor: '#f5a623',
        x: padX,
        y: bentoY,
        w: bentoW,
        h: bentoH,
        onClick: () => this.actions.jumpSunrise(),
      },
      {
        id: 'jump-noon',
        label: noonVal,
        sublabel: tr.vrNoonKicker,
        meta: `${tr.peak} +${snap.summary.solarNoonAltitudeDeg.toFixed(1)}° · ${snap.tzInfo.label}`,
        kind: 'bento',
        dotColor: '#fde68a',
        x: padX + (bentoW + bentoGap),
        y: bentoY,
        w: bentoW,
        h: bentoH,
        onClick: () => this.actions.jumpNoon(),
      },
      {
        id: 'jump-set',
        label: setVal,
        sublabel: tr.vrSunsetKicker,
        meta:
          snap.summary.civilDuskUtcHours !== null
            ? `${tr.dusk} ${formatHoursHHMM(snap.summary.civilDuskUtcHours + snap.tzInfo.offsetHours)} · ${snap.tzInfo.label}`
            : snap.tzInfo.label,
        kind: 'bento',
        dotColor: '#e8795e',
        x: padX + (bentoW + bentoGap) * 2,
        y: bentoY,
        w: bentoW,
        h: bentoH,
        onClick: () => this.actions.jumpSunset(),
      },
    );

    // 4th Bento Card: Live Readout (Daylight, Sun Alt, Sun Distance)
    const card4X = padX + (bentoW + bentoGap) * 3;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(card4X, bentoY, bentoW, bentoH, 26);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#8e8e93';
    ctx.font = `600 20px ${FONT_SANS}`;
    ctx.fillText(tr.vrDaylightKicker, card4X + 28, bentoY + 34);

    ctx.fillStyle = '#f5f5f7';
    ctx.font = `600 40px ${FONT_MONO}`;
    ctx.fillText(formatDurationLocalized(snap.summary.daylightHours, lang), card4X + 28, bentoY + 78);

    ctx.fillStyle = '#a1a1aa';
    ctx.font = `500 22px ${FONT_MONO}`;
    ctx.fillText(
      `${tr.altAbbr} ${snap.local.altitudeDeg >= 0 ? '+' : ''}${snap.local.altitudeDeg.toFixed(1)}° · ${snap.orbital.distanceMillionKm.toFixed(1)}M km`,
      card4X + 28,
      bentoY + 118,
    );

    // =========================================================================
    // PLAYBACK + MOTION + SEASON CHIPS ROW (y: 376..464)
    // =========================================================================
    const ctrlY = 380;
    const ctrlH = 78;

    // Iconic circular Apple Play / Pause button
    this.buttons.push({
      id: 'play',
      label: snap.playing ? 'pause' : 'play',
      kind: 'play',
      x: padX,
      y: ctrlY,
      w: ctrlH,
      h: ctrlH,
      active: snap.playing,
      onClick: () => this.actions.togglePlay(),
    });

    // Motion Mode unified segmented capsule (Day Spin | Year Orbit)
    const motX = padX + ctrlH + 22;
    const motW = 360;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.055)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(motX, ctrlY, motW, ctrlH, 39);
    ctx.fill();
    ctx.stroke();

    const motBtnW = (motW - 18) / 2;
    this.buttons.push(
      {
        id: 'motion-day',
        label: tr.daySpin,
        kind: 'segment',
        x: motX + 7,
        y: ctrlY + 7,
        w: motBtnW,
        h: ctrlH - 14,
        active: snap.motionMode === 'day',
        onClick: () => this.actions.setMotionMode('day'),
      },
      {
        id: 'motion-year',
        label: tr.yearOrbit,
        kind: 'segment',
        x: motX + 11 + motBtnW,
        y: ctrlY + 7,
        w: motBtnW,
        h: ctrlH - 14,
        active: snap.motionMode === 'year',
        onClick: () => this.actions.setMotionMode('year'),
      },
    );

    // Season Quick-Snap Pills + Earth 23.4° Tilt Reset Pill
    const chipsStart = motX + motW + 30;
    const chipsAvailW = W - padX - chipsStart;
    const chipSpecs = [
      { id: 'mar-eq', label: tr.marEq, doy: MARCH_EQUINOX_DOY, active: Math.abs(snap.dayOfYear - MARCH_EQUINOX_DOY) < 4 },
      { id: 'jun-sol', label: tr.junSol, doy: JUNE_SOLSTICE_DOY, active: Math.abs(snap.dayOfYear - JUNE_SOLSTICE_DOY) < 4 },
      { id: 'sep-eq', label: tr.sepEq, doy: SEPTEMBER_EQUINOX_DOY, active: Math.abs(snap.dayOfYear - SEPTEMBER_EQUINOX_DOY) < 4 },
      { id: 'dec-sol', label: tr.decSol, doy: DECEMBER_SOLSTICE_DOY, active: Math.abs(snap.dayOfYear - DECEMBER_SOLSTICE_DOY) < 4 },
      {
        id: 'reset-tilt',
        label: tr.vrTilt234,
        doy: -1,
        active: Math.abs(snap.obliquityDeg - EARTH_DEFAULT_OBLIQUITY_DEG) < 0.25,
      },
    ];
    const chipGap = 14;
    const chipW = (chipsAvailW - chipGap * (chipSpecs.length - 1)) / chipSpecs.length;
    chipSpecs.forEach((c, idx) => {
      this.buttons.push({
        id: c.id,
        label: c.label,
        kind: 'pill',
        x: chipsStart + idx * (chipW + chipGap),
        y: ctrlY + 4,
        w: chipW,
        h: ctrlH - 8,
        active: c.active,
        onClick: () => {
          if (c.doy === -1) this.actions.setObliquity(EARTH_DEFAULT_OBLIQUITY_DEG);
          else this.actions.setDayOfYear(c.doy);
        },
      });
    });

    // Render all buttons with ultra-crisp visionOS styling
    for (const b of this.buttons) {
      this.renderButton(b);
    }

    // =========================================================================
    // PRECISION SLIDER DECK (y: 500..996) — Day · Local Time · Axial Tilt
    // =========================================================================
    const deckX = padX;
    const deckY = 498;
    const deckW = W - padX * 2;
    const deckH = 528;

    ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(deckX, deckY, deckW, deckH, 32);
    ctx.fill();
    ctx.stroke();

    const slX = deckX + 44;
    const slW = deckW - 88;
    const slH = 30;

    // 1) Day of Year Slider
    this.drawSliderRow(
      'day',
      tr.vrDayOfYear,
      `${dateLabel}  ·  ${formatDayCount(snap.dayOfYear, lang)}`,
      slX,
      deckY + 86,
      slW,
      slH,
      (snap.dayOfYear - 1) / (DAYS_IN_YEAR - 1),
      null,
      null,
      null,
      (t) => this.actions.setDayOfYear(1 + t * (DAYS_IN_YEAR - 1)),
    );

    // 2) Local Clock Time Slider (Apple Weather painted 24h daylight/twilight gradient + Sunrise/Sunset ticks)
    const timeGrad = ctx.createLinearGradient(slX, 0, slX + slW, 0);
    for (const seg of snap.clockSegments) {
      const col = PHASE_COLORS[seg.phase];
      timeGrad.addColorStop(Math.max(0, Math.min(1, seg.startHour / 24)), col);
      timeGrad.addColorStop(Math.max(0, Math.min(1, seg.endHour / 24)), col);
    }
    const riseTickNorm =
      snap.summary.sunriseUtcHours !== null
        ? normalizeHours(snap.summary.sunriseUtcHours + snap.tzInfo.offsetHours) / 24
        : null;
    const setTickNorm =
      snap.summary.sunsetUtcHours !== null
        ? normalizeHours(snap.summary.sunsetUtcHours + snap.tzInfo.offsetHours) / 24
        : null;

    this.drawSliderRow(
      'time',
      `${tr.vrLocalTime} (${snap.tzInfo.label})`,
      `${formatHoursHHMM(localClock)}  ·  ${formatTwilightLocalized(snap.local.phase, lang)}`,
      slX,
      deckY + 258,
      slW,
      slH,
      localClock / 24,
      timeGrad,
      riseTickNorm,
      setTickNorm,
      (t) => this.actions.setLocalClockHour(t * 23.98),
    );

    // 3) Axial Tilt Slider (0° to 60°, with subtle 23.4° Earth reference tick!)
    this.drawSliderRow(
      'tilt',
      tr.vrAxialTilt,
      `${snap.obliquityDeg.toFixed(1)}°`,
      slX,
      deckY + 430,
      slW,
      slH,
      Math.max(0, Math.min(1, snap.obliquityDeg / 60)),
      null,
      EARTH_DEFAULT_OBLIQUITY_DEG / 60,
      null,
      (t) => this.actions.setObliquity(t * 60),
    );

    // Understated quiet spatial interaction hint at very bottom
    ctx.fillStyle = '#71717a';
    ctx.font = `500 22px ${FONT_SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tr.vrFooterHint, W / 2, H - 54);

    this.texture.needsUpdate = true;
  }

  private renderButton(b: ButtonRect) {
    const ctx = this.ctx;
    const isHover = this.hoveredId === b.id;

    if (b.kind === 'play') {
      // Iconic circular Apple white Play / elevated Pause button
      const cx = b.x + b.w / 2;
      const cy = b.y + b.h / 2;
      const r = b.w / 2;
      ctx.fillStyle = b.active
        ? isHover
          ? 'rgba(255, 255, 255, 0.24)'
          : 'rgba(255, 255, 255, 0.14)'
        : isHover
          ? '#ffffff'
          : '#f5f5f7';
      ctx.strokeStyle = b.active ? 'rgba(255, 255, 255, 0.25)' : 'transparent';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      if (b.active) ctx.stroke();

      // Crisp geometric Play triangle or Pause twin bars
      ctx.fillStyle = b.active ? '#f5f5f7' : '#09090b';
      if (b.active) {
        ctx.beginPath();
        ctx.roundRect(cx - 12, cy - 14, 8, 28, 3);
        ctx.roundRect(cx + 4, cy - 14, 8, 28, 3);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(cx - 8, cy - 14);
        ctx.lineTo(cx + 15, cy);
        ctx.lineTo(cx - 8, cy + 14);
        ctx.closePath();
        ctx.fill();
      }
      return;
    }

    if (b.kind === 'bento') {
      ctx.fillStyle = isHover ? 'rgba(255, 255, 255, 0.095)' : 'rgba(255, 255, 255, 0.04)';
      ctx.strokeStyle = isHover ? 'rgba(255, 255, 255, 0.28)' : 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = isHover ? 2.5 : 2;
      ctx.beginPath();
      ctx.roundRect(b.x, b.y, b.w, b.h, 26);
      ctx.fill();
      ctx.stroke();

      // Tiny semantic dot + kicker
      if (b.dotColor) {
        ctx.fillStyle = b.dotColor;
        ctx.beginPath();
        ctx.arc(b.x + 34, b.y + 34, 7, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#8e8e93';
      ctx.font = `600 20px ${FONT_SANS}`;
      ctx.fillText(b.sublabel ?? '', b.x + 52, b.y + 34);

      ctx.fillStyle = '#f5f5f7';
      ctx.font = `600 44px ${FONT_MONO}`;
      ctx.fillText(b.label, b.x + 28, b.y + 80);

      if (b.meta) {
        ctx.fillStyle = '#a1a1aa';
        ctx.font = `500 22px ${FONT_MONO}`;
        ctx.fillText(b.meta, b.x + 28, b.y + 120);
      }
      return;
    }

    if (b.kind === 'circle') {
      const cx = b.x + b.w / 2;
      const cy = b.y + b.h / 2;
      ctx.fillStyle = isHover ? 'rgba(255, 255, 255, 0.18)' : 'rgba(255, 255, 255, 0.07)';
      ctx.strokeStyle = isHover ? 'rgba(255, 255, 255, 0.35)' : 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, b.w / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isHover ? '#ffffff' : '#e4e4e7';
      ctx.font = `500 38px ${FONT_DISPLAY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.label, cx, cy - 2);
      return;
    }

    // Segment, Pill, or Danger buttons
    const radius = b.kind === 'segment' ? b.h / 2 : 22;
    if (b.active) {
      ctx.fillStyle = '#f5f5f7';
      ctx.strokeStyle = 'transparent';
      ctx.lineWidth = 0;
    } else if (b.kind === 'danger') {
      ctx.fillStyle = isHover ? 'rgba(248, 113, 113, 0.26)' : 'rgba(255, 255, 255, 0.065)';
      ctx.strokeStyle = isHover ? 'rgba(248, 113, 113, 0.65)' : 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 2;
    } else if (b.kind === 'segment') {
      ctx.fillStyle = isHover ? 'rgba(255, 255, 255, 0.09)' : 'transparent';
      ctx.strokeStyle = 'transparent';
      ctx.lineWidth = 0;
    } else {
      ctx.fillStyle = isHover ? 'rgba(255, 255, 255, 0.16)' : 'rgba(255, 255, 255, 0.065)';
      ctx.strokeStyle = isHover ? 'rgba(255, 255, 255, 0.32)' : 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 2;
    }

    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, radius);
    ctx.fill();
    if (ctx.lineWidth > 0) ctx.stroke();

    ctx.fillStyle = b.active
      ? '#09090b'
      : b.kind === 'danger' && isHover
        ? '#fecaca'
        : isHover
          ? '#ffffff'
          : b.kind === 'segment'
            ? '#a1a1aa'
            : '#e4e4e7';
    ctx.font = `${b.active ? 600 : 500} 28px ${FONT_SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 1);
  }

  private drawSliderRow(
    id: 'day' | 'time' | 'tilt',
    title: string,
    valueText: string,
    x: number,
    y: number,
    w: number,
    h: number,
    normVal: number,
    customGradient: CanvasGradient | null,
    tickA: number | null,
    tickB: number | null,
    onScrub: (t: number) => void,
  ) {
    const ctx = this.ctx;
    this.sliders.push({ id, x, y, w, h, onScrub });

    const isHover = this.hoveredId === `slider:${id}` || this.activeSlider?.id === id;

    // Header row cleanly above track (modern iOS slider layout!)
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = isHover ? '#ffffff' : '#a1a1aa';
    ctx.font = `500 26px ${FONT_SANS}`;
    ctx.fillText(title, x, y - 34);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#f5f5f7';
    ctx.font = `600 28px ${FONT_MONO}`;
    ctx.fillText(valueText, x + w, y - 34);

    // Track pill
    ctx.fillStyle = customGradient ?? 'rgba(255, 255, 255, 0.11)';
    ctx.strokeStyle = isHover ? 'rgba(255, 255, 255, 0.36)' : 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = isHover ? 2.5 : 1.5;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, h / 2);
    ctx.fill();
    ctx.stroke();

    // Active fill bar for standard neutral sliders
    if (!customGradient) {
      const fillW = Math.max(h, Math.max(0, Math.min(1, normVal)) * w);
      ctx.fillStyle = 'rgba(245, 245, 247, 0.34)';
      ctx.beginPath();
      ctx.roundRect(x, y, fillW, h, h / 2);
      ctx.fill();
    }

    // Subtle reference ticks (Sunrise / Sunset or 23.4° Earth Tilt)
    if (tickA !== null) {
      const rx = x + Math.max(0, Math.min(1, tickA)) * w;
      ctx.fillStyle = customGradient ? '#fde68a' : 'rgba(255, 255, 255, 0.55)';
      ctx.fillRect(rx - 2, y - 6, 4, h + 12);
    }
    if (tickB !== null) {
      const sx = x + Math.max(0, Math.min(1, tickB)) * w;
      ctx.fillStyle = '#fda4af';
      ctx.fillRect(sx - 2, y - 6, 4, h + 12);
    }

    // Crisp iOS circular white thumb knob with soft drop shadow
    const tx = x + Math.max(0, Math.min(1, normVal)) * w;
    const ty = y + h / 2;
    const tr = isHover ? 26 : 22;

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(tx, ty, tr, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = 'rgba(9, 9, 11, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(tx, ty, tr, 0, Math.PI * 2);
    ctx.stroke();
  }

  public dispose() {
    this.texture.dispose();
    this.dockTexture.dispose();
    this.handleTexture.dispose();
    this.minBtnTexture.dispose();
    this.hitMesh.geometry.dispose();
    (this.hitMesh.material as THREE.Material).dispose();
    this.dockPillMesh.geometry.dispose();
    (this.dockPillMesh.material as THREE.Material).dispose();
  }
}
