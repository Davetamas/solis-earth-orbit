import * as THREE from 'three';
import {
  DAYS_IN_YEAR,
  DECEMBER_SOLSTICE_DOY,
  EARTH_DEFAULT_OBLIQUITY_DEG,
  JUNE_SOLSTICE_DOY,
  MARCH_EQUINOX_DOY,
  SEPTEMBER_EQUINOX_DOY,
  formatDayOfYear,
  formatDurationHM,
  formatHoursHHMM,
  formatLatLon,
  normalizeHours,
  type DaySummary,
  type LocalSolarState,
  type OrbitalState,
  type TimeZoneInfo,
  type TwilightPhase,
} from '../astronomy/engine';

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
  exitVR: () => void;
}

interface ButtonRect {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  active?: boolean;
  accent?: string;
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

const CANVAS_W = 1024;
const CANVAS_H = 640;
const PANEL_WIDTH_M = 1.12;
const PANEL_HEIGHT_M = PANEL_WIDTH_M * (CANVAS_H / CANVAS_W);

const PHASE_COLORS: Record<TwilightPhase, string> = {
  daylight: '#d9922b',
  'golden-hour': '#b5674c',
  'civil-twilight': '#524952',
  'nautical-twilight': '#2c2c33',
  'astronomical-twilight': '#1c1c21',
  night: '#121215',
};

/**
 * Interactive 3D spatial cockpit console rendered onto a crisp high-DPI canvas texture.
 * Supports WebXR controller laser hover, click, and continuous trigger-drag scrubbing.
 */
export class VRSpatialConsole {
  public readonly group: THREE.Group;
  public readonly hitMesh: THREE.Mesh;

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;
  private actions: VRConsoleActions;

  private buttons: ButtonRect[] = [];
  private sliders: SliderRect[] = [];
  private hoveredId: string | null = null;
  private activeSlider: SliderRect | null = null;
  private lastRenderKey = '';
  private lastRedrawMs = 0;

  constructor(actions: VRConsoleActions) {
    this.actions = actions;
    this.group = new THREE.Group();

    this.canvas = document.createElement('canvas');
    this.canvas.width = CANVAS_W;
    this.canvas.height = CANVAS_H;
    this.ctx = this.canvas.getContext('2d')!;

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;

    // Main interactive panel surface
    const geom = new THREE.PlaneGeometry(PANEL_WIDTH_M, PANEL_HEIGHT_M);
    const mat = new THREE.MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      side: THREE.DoubleSide,
    });
    this.hitMesh = new THREE.Mesh(geom, mat);
    this.group.add(this.hitMesh);

    // Subtle visionOS neutral silver bezel hairline around console
    const bw = PANEL_WIDTH_M / 2 + 0.01;
    const bh = PANEL_HEIGHT_M / 2 + 0.01;
    const borderPts = [
      new THREE.Vector3(-bw, -bh, -0.002),
      new THREE.Vector3(bw, -bh, -0.002),
      new THREE.Vector3(bw, bh, -0.002),
      new THREE.Vector3(-bw, bh, -0.002),
      new THREE.Vector3(-bw, -bh, -0.002),
    ];
    this.group.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(borderPts),
        new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16 }),
      ),
    );
  }

  private uvToCanvas(uv: THREE.Vector2): { px: number; py: number } {
    return {
      px: uv.x * CANVAS_W,
      py: (1 - uv.y) * CANVAS_H,
    };
  }

  public handleHover(uv: THREE.Vector2 | null): boolean {
    if (!uv) {
      if (this.hoveredId !== null) {
        this.hoveredId = null;
        this.lastRenderKey = '';
      }
      return false;
    }

    const { px, py } = this.uvToCanvas(uv);

    // If currently dragging a slider, update continuously!
    if (this.activeSlider) {
      const t = Math.max(0, Math.min(1, (px - this.activeSlider.x) / this.activeSlider.w));
      this.activeSlider.onScrub(t);
      return true;
    }

    let nextHover: string | null = null;
    for (const s of this.sliders) {
      if (px >= s.x - 10 && px <= s.x + s.w + 10 && py >= s.y - 12 && py <= s.y + s.h + 12) {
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
    const { px, py } = this.uvToCanvas(uv);

    for (const s of this.sliders) {
      if (px >= s.x - 12 && px <= s.x + s.w + 12 && py >= s.y - 16 && py <= s.y + s.h + 16) {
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
    const localClock = normalizeHours(snap.utcHours + snap.tzInfo.offsetHours);
    const key = [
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

    // Apple visionOS translucent obsidian neutral glass card
    ctx.fillStyle = 'rgba(15, 15, 18, 0.92)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(6, 6, W - 12, H - 12, 30);
    ctx.fill();
    ctx.stroke();

    // Header telemetry strip
    const dateInfo = formatDayOfYear(snap.dayOfYear);
    const riseStr =
      snap.summary.regime === 'polar-day'
        ? 'Midnight Sun (24h)'
        : snap.summary.regime === 'polar-night'
          ? 'Polar Night (0h)'
          : `Rise ${formatHoursHHMM((snap.summary.sunriseUtcHours ?? 0) + snap.tzInfo.offsetHours)} · Set ${formatHoursHHMM((snap.summary.sunsetUtcHours ?? 0) + snap.tzInfo.offsetHours)}`;

    ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(24, 22, W - 48, 108, 18);
    ctx.fill();
    ctx.stroke();

    // Brand + Active City
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#a1a1aa';
    ctx.font = '600 17px -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, sans-serif';
    ctx.fillText('SOLIS OBSERVATORY · VR', 44, 48);

    ctx.fillStyle = '#f5f5f7';
    ctx.font = '600 30px -apple-system, BlinkMacSystemFont, "SF Pro Display", Inter, sans-serif';
    ctx.fillText(`${snap.locationName}`, 44, 83);

    const seasonRaw = snap.latitude >= 0 ? snap.orbital.northSeasonLabel : snap.orbital.southSeasonLabel;
    const seasonShort = seasonRaw.replace(/\s*\([^)]*\)/, '');
    ctx.fillStyle = '#71717a';
    ctx.font = '500 16px "SF Mono", "JetBrains Mono", monospace';
    ctx.fillText(`${formatLatLon(snap.latitude, snap.longitude)} · ${seasonShort}`, 44, 113);

    // Right side of header: Date, Local Time, Sunrise/Sunset, Altitude
    ctx.textAlign = 'right';
    ctx.fillStyle = '#f5f5f7';
    ctx.font = '600 27px "SF Mono", "JetBrains Mono", monospace';
    ctx.fillText(`${dateInfo.label}  ·  ${formatHoursHHMM(localClock)} ${snap.tzInfo.label}`, W - 44, 54);

    ctx.fillStyle = '#a1a1aa';
    ctx.font = '500 18px "SF Mono", "JetBrains Mono", monospace';
    ctx.fillText(`${riseStr}  ·  Day ${formatDurationHM(snap.summary.daylightHours)}`, W - 44, 86);

    ctx.fillStyle = '#f5a623';
    ctx.font = '500 16px "SF Mono", "JetBrains Mono", monospace';
    ctx.fillText(
      `Alt ${snap.local.altitudeDeg >= 0 ? '+' : ''}${snap.local.altitudeDeg.toFixed(1)}° · ${snap.orbital.distanceMillionKm.toFixed(1)}M km · ${snap.local.phaseLabel}`,
      W - 44,
      113,
    );

    // Build interactive buttons
    this.buttons = [];
    this.sliders = [];

    const padX = 24;
    const gap = 12;

    // Row 1: 3 VR Modes + Reset View + Exit VR
    const r1Y = 148;
    const r1H = 56;
    const r1Buttons: Array<Omit<ButtonRect, 'x' | 'y' | 'w' | 'h'> & { weight: number }> = [
      {
        id: 'mode-orrery',
        label: 'Orbit Orrery',
        weight: 1.45,
        active: snap.vrMode === 'orrery',
        accent: '#38bdf8',
        onClick: () => this.actions.setVRMode('orrery'),
      },
      {
        id: 'mode-earth',
        label: 'Giant Earth (1.35m)',
        weight: 1.65,
        active: snap.vrMode === 'giant-earth',
        accent: '#34d399',
        onClick: () => this.actions.setVRMode('giant-earth'),
      },
      {
        id: 'mode-sky',
        label: '360° Sky Dome',
        weight: 1.5,
        active: snap.vrMode === 'sky-dome',
        accent: '#fbbf24',
        onClick: () => this.actions.setVRMode('sky-dome'),
      },
      {
        id: 'reset-view',
        label: '↺ Reset View',
        weight: 1.15,
        active: false,
        accent: '#7dd3fc',
        onClick: () => this.actions.resetView(),
      },
      {
        id: 'exit-vr',
        label: 'Exit VR',
        weight: 0.9,
        active: false,
        accent: '#fb7185',
        onClick: () => this.actions.exitVR(),
      },
    ];
    this.layoutRow(r1Buttons, padX, r1Y, W - padX * 2, r1H, gap);

    // Row 2: Playback & Solstices/Equinoxes
    const r2Y = 220;
    const r2H = 52;
    const r2Buttons: Array<Omit<ButtonRect, 'x' | 'y' | 'w' | 'h'> & { weight: number }> = [
      {
        id: 'play',
        label: snap.playing ? '❚❚ Pause' : '▶ Play',
        weight: 1.25,
        active: snap.playing,
        accent: '#fbbf24',
        onClick: () => this.actions.togglePlay(),
      },
      {
        id: 'motion-day',
        label: 'Day Spin',
        weight: 1.05,
        active: snap.motionMode === 'day',
        onClick: () => this.actions.setMotionMode('day'),
      },
      {
        id: 'motion-year',
        label: 'Year Orbit',
        weight: 1.15,
        active: snap.motionMode === 'year',
        onClick: () => this.actions.setMotionMode('year'),
      },
      {
        id: 'mar-eq',
        label: 'Mar Eq',
        weight: 0.9,
        active: Math.abs(snap.dayOfYear - MARCH_EQUINOX_DOY) < 4,
        accent: '#34d399',
        onClick: () => this.actions.setDayOfYear(MARCH_EQUINOX_DOY),
      },
      {
        id: 'jun-sol',
        label: 'Jun Sol',
        weight: 0.9,
        active: Math.abs(snap.dayOfYear - JUNE_SOLSTICE_DOY) < 4,
        accent: '#fbbf24',
        onClick: () => this.actions.setDayOfYear(JUNE_SOLSTICE_DOY),
      },
      {
        id: 'sep-eq',
        label: 'Sep Eq',
        weight: 0.9,
        active: Math.abs(snap.dayOfYear - SEPTEMBER_EQUINOX_DOY) < 4,
        accent: '#f97316',
        onClick: () => this.actions.setDayOfYear(SEPTEMBER_EQUINOX_DOY),
      },
      {
        id: 'dec-sol',
        label: 'Dec Sol',
        weight: 0.9,
        active: Math.abs(snap.dayOfYear - DECEMBER_SOLSTICE_DOY) < 4,
        accent: '#60a5fa',
        onClick: () => this.actions.setDayOfYear(DECEMBER_SOLSTICE_DOY),
      },
    ];
    this.layoutRow(r2Buttons, padX, r2Y, W - padX * 2, r2H, 10);

    // Row 3: Sunrise / Solar Noon / Sunset + City Cycler + Earth Tilt Reset
    const r3Y = 286;
    const r3H = 52;
    const r3Buttons: Array<Omit<ButtonRect, 'x' | 'y' | 'w' | 'h'> & { weight: number }> = [
      {
        id: 'jump-rise',
        label: '☀ Sunrise',
        weight: 1.1,
        accent: '#fbbf24',
        onClick: () => this.actions.jumpSunrise(),
      },
      {
        id: 'jump-noon',
        label: '☀ Solar Noon',
        weight: 1.25,
        accent: '#fde047',
        onClick: () => this.actions.jumpNoon(),
      },
      {
        id: 'jump-set',
        label: '☀ Sunset',
        weight: 1.1,
        accent: '#fb7185',
        onClick: () => this.actions.jumpSunset(),
      },
      {
        id: 'prev-city',
        label: '◀ Prev City',
        weight: 1.15,
        accent: '#34d399',
        onClick: () => this.actions.cycleCity(-1),
      },
      {
        id: 'next-city',
        label: 'Next City ▶',
        weight: 1.15,
        accent: '#34d399',
        onClick: () => this.actions.cycleCity(1),
      },
      {
        id: 'reset-tilt',
        label: '23.4° Earth Tilt',
        weight: 1.35,
        active: Math.abs(snap.obliquityDeg - EARTH_DEFAULT_OBLIQUITY_DEG) < 0.25,
        accent: '#38bdf8',
        onClick: () => this.actions.setObliquity(EARTH_DEFAULT_OBLIQUITY_DEG),
      },
    ];
    this.layoutRow(r3Buttons, padX, r3Y, W - padX * 2, r3H, 10);

    // Render all buttons with refined visionOS neutral frosted pills & inverted white active state
    for (const b of this.buttons) {
      const isHover = this.hoveredId === b.id;
      const isExit = b.id === 'exit-vr';

      if (b.active) {
        ctx.fillStyle = '#ebebef';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
      } else if (isExit && isHover) {
        ctx.fillStyle = 'rgba(248, 113, 113, 0.24)';
        ctx.strokeStyle = 'rgba(248, 113, 113, 0.55)';
        ctx.lineWidth = 1.8;
      } else if (isHover) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
        ctx.lineWidth = 1.8;
      } else {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.065)';
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
        ctx.lineWidth = 1.2;
      }

      ctx.beginPath();
      ctx.roundRect(b.x, b.y, b.w, b.h, 14);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = b.active ? '#050506' : isExit && isHover ? '#fecaca' : isHover ? '#ffffff' : '#e4e4e7';
      ctx.font = `${b.active ? 700 : 500} 19px -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 1);
    }

    // Row 4..6: Laser-Draggable Interactive Bars (Day of Year, Local Clock Time, Axial Tilt)
    const barX = 215;
    const barW = W - barX - 36;
    const barH = 22;

    // 1) Day of Year Slider
    this.drawSliderRow(
      'day',
      `DAY · ${dateInfo.label}`,
      barX,
      378,
      barW,
      barH,
      (snap.dayOfYear - 1) / (DAYS_IN_YEAR - 1),
      '#f5f5f7',
      null,
      (t) => this.actions.setDayOfYear(1 + t * (DAYS_IN_YEAR - 1)),
    );

    // 2) Local Clock Time Slider (painted with refined 24h daylight/twilight gradient)
    const timeGrad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    for (const seg of snap.clockSegments) {
      const col = PHASE_COLORS[seg.phase];
      timeGrad.addColorStop(Math.max(0, Math.min(1, seg.startHour / 24)), col);
      timeGrad.addColorStop(Math.max(0, Math.min(1, seg.endHour / 24)), col);
    }
    this.drawSliderRow(
      'time',
      `TIME · ${formatHoursHHMM(localClock)}`,
      barX,
      448,
      barW,
      barH,
      localClock / 24,
      '#f5a623',
      timeGrad,
      (t) => this.actions.setLocalClockHour(t * 23.98),
    );

    // 3) Axial Tilt What-If Slider (0° to 60°)
    this.drawSliderRow(
      'tilt',
      `TILT · ${snap.obliquityDeg.toFixed(1)}°`,
      barX,
      518,
      barW,
      barH,
      Math.max(0, Math.min(1, snap.obliquityDeg / 60)),
      '#f5f5f7',
      null,
      (t) => this.actions.setObliquity(t * 60),
    );

    // Helpful VR interaction hint footer
    ctx.fillStyle = '#71717a';
    ctx.font = '500 15.5px -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      '1-Hand Trigger/Grip: Pan & Rotate  ·  2-Hand Grab: Scale  ·  A/X: Console  ·  B/Y: Reset  ·  Sticks: Move & Turn',
      W / 2,
      596,
    );

    this.texture.needsUpdate = true;
  }

  private layoutRow(
    items: Array<Omit<ButtonRect, 'x' | 'y' | 'w' | 'h'> & { weight: number }>,
    startX: number,
    y: number,
    totalW: number,
    h: number,
    gap: number,
  ) {
    const totalWeight = items.reduce((acc, it) => acc + it.weight, 0);
    const availW = totalW - gap * (items.length - 1);
    let cursorX = startX;
    for (const it of items) {
      const w = (it.weight / totalWeight) * availW;
      this.buttons.push({
        id: it.id,
        label: it.label,
        x: cursorX,
        y,
        w,
        h,
        active: it.active,
        accent: it.accent,
        onClick: it.onClick,
      });
      cursorX += w + gap;
    }
  }

  private drawSliderRow(
    id: 'day' | 'time' | 'tilt',
    label: string,
    x: number,
    y: number,
    w: number,
    h: number,
    normVal: number,
    accent: string,
    customGradient: CanvasGradient | null,
    onScrub: (t: number) => void,
  ) {
    const ctx = this.ctx;
    this.sliders.push({ id, x, y, w, h, onScrub });

    const isHover = this.hoveredId === `slider:${id}` || this.activeSlider?.id === id;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isHover ? '#ffffff' : '#a1a1aa';
    ctx.font = '500 18px "SF Mono", "JetBrains Mono", monospace';
    ctx.fillText(label, 30, y + h / 2);

    // Track background
    ctx.fillStyle = customGradient ?? 'rgba(255, 255, 255, 0.10)';
    ctx.strokeStyle = isHover ? 'rgba(255, 255, 255, 0.35)' : 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = isHover ? 2 : 1.2;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 11);
    ctx.fill();
    ctx.stroke();

    // Fill progress for standard bars
    if (!customGradient) {
      const fillW = Math.max(12, normVal * w);
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.roundRect(x, y, fillW, h, 11);
      ctx.fill();
      ctx.globalAlpha = 1.0;
    }

    // Crisp iOS circular white thumb indicator
    const tx = x + Math.max(0, Math.min(1, normVal)) * w;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(tx, y + h / 2, isHover ? 15 : 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  public dispose() {
    this.texture.dispose();
    this.hitMesh.geometry.dispose();
    (this.hitMesh.material as THREE.Material).dispose();
  }
}
