import { useEffect, useRef, type PointerEvent } from 'react';
import { DEG2RAD, type OrbitalState } from '../astronomy/engine';
import { useI18n } from '../i18n';
import { getLandRings } from '../three/earthTextures';

interface Props {
  orbital: OrbitalState;
  latitude: number;
  longitude: number;
  onPickLocation: (lat: number, lon: number) => void;
}

/**
 * Interactive 2D equirectangular map displaying exact real-time day/night terminator wave,
 * subsolar zenith point, latitude circles, and click-to-place observer marker.
 */
export function WorldTerminatorMap({ orbital, latitude, longitude, onPickLocation }: Props) {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    const rings = getLandRings();

    // 1) Neutral obsidian ocean backdrop (Apple Maps dark style)
    ctx.fillStyle = '#111114';
    ctx.fillRect(0, 0, W, H);

    // 2) Matte graphite continents
    ctx.fillStyle = '#27272c';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (const ring of rings) {
      if (ring.length < 3) continue;
      let prevX = ((ring[0][0] + 180) / 360) * W;
      let prevY = ((90 - ring[0][1]) / 180) * H;
      ctx.moveTo(prevX, prevY);
      for (let i = 1; i < ring.length; i++) {
        const x = ((ring[i][0] + 180) / 360) * W;
        const y = ((90 - ring[i][1]) / 180) * H;
        if (Math.abs(x - prevX) > W * 0.5) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
        prevX = x;
        prevY = y;
      }
      ctx.closePath();
    }
    ctx.fill('evenodd');
    ctx.stroke();

    // 3) Day / Night shadow overlay computed accurately from subsolar (lat, lon)
    const decRad = orbital.solarDeclinationDeg * DEG2RAD;
    const subLonRad = orbital.subsolarLonDeg * DEG2RAD;
    const sinDec = Math.sin(decRad);
    const cosDec = Math.cos(decRad);

    // Render smooth terminator shading onto low-res grid for silky speed
    const step = 3;
    for (let py = 0; py < H; py += step) {
      const latRad = (90 - ((py + step * 0.5) / H) * 180) * DEG2RAD;
      const sinLat = Math.sin(latRad);
      const cosLat = Math.cos(latRad);
      for (let px = 0; px < W; px += step) {
        const lonRad = (((px + step * 0.5) / W) * 360 - 180) * DEG2RAD;
        const sinAlt = sinLat * sinDec + cosLat * cosDec * Math.cos(lonRad - subLonRad);
        if (sinAlt < 0.04) {
          if (sinAlt < -0.14) {
            ctx.fillStyle = 'rgba(4, 4, 5, 0.72)';
          } else if (sinAlt < -0.02) {
            ctx.fillStyle = 'rgba(12, 12, 14, 0.48)';
          } else {
            ctx.fillStyle = 'rgba(245, 166, 35, 0.14)';
          }
          ctx.fillRect(px, py, step, step);
        }
      }
    }

    // 4) Key latitude reference lines (Equator, Tropics, Polar Circles)
    const drawLatLine = (latDeg: number, color: string, dashed: boolean) => {
      const y = ((90 - latDeg) / 180) * H;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 0.8;
      if (dashed) ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
      ctx.restore();
    };
    drawLatLine(0, 'rgba(255, 255, 255, 0.22)', false);
    const eps = Math.abs(orbital.obliquityDeg);
    if (eps > 2 && eps < 88) {
      drawLatLine(eps, 'rgba(245, 166, 35, 0.26)', true);
      drawLatLine(-eps, 'rgba(245, 166, 35, 0.26)', true);
      drawLatLine(90 - eps, 'rgba(255, 255, 255, 0.16)', true);
      drawLatLine(-(90 - eps), 'rgba(255, 255, 255, 0.16)', true);
    }

    // 5) Subsolar zenith marker (warm amber Sun dot)
    const sx = ((orbital.subsolarLonDeg + 180) / 360) * W;
    const sy = ((90 - orbital.subsolarLatDeg) / 180) * H;
    ctx.beginPath();
    ctx.arc(sx, sy, 6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(245, 166, 35, 0.25)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(sx, sy, 3.1, 0, Math.PI * 2);
    ctx.fillStyle = '#f5a623';
    ctx.fill();

    // 6) Observer pin (crisp mint dot)
    const ox = ((longitude + 180) / 360) * W;
    const oy = ((90 - latitude) / 180) * H;
    ctx.beginPath();
    ctx.arc(ox, oy, 7.2, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.82)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ox, oy, 3.4, 0, Math.PI * 2);
    ctx.fillStyle = '#4ade80';
    ctx.fill();
  }, [orbital, latitude, longitude]);

  const updateFromPointer = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const u = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const v = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const lon = u * 360 - 180;
    const lat = 90 - v * 180;
    onPickLocation(Math.max(-89.8, Math.min(89.8, lat)), lon);
  };

  return (
    <div className="terminator-map-wrap">
      <canvas
        ref={canvasRef}
        width={420}
        height={210}
        className="terminator-map-canvas"
        aria-label="Interactive world day and night terminator map. Click or drag anywhere to pick an observer spot."
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          updateFromPointer(e);
        }}
        onPointerMove={(e) => {
          if (draggingRef.current) updateFromPointer(e);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
      />
      <div className="map-legend">
        <span>
          <i className="dot dot-emerald" aria-hidden="true" /> {t.yourSpot}
        </span>
        <span>
          <i className="dot dot-gold" aria-hidden="true" /> {t.sunOverhead}
        </span>
        <span className="map-hint">{t.mapHint}</span>
      </div>
    </div>
  );
}
