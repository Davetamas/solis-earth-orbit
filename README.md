# Solis — 3D Earth Orbit, Axial Tilt & Local Sky Observatory

An interactive, astronomically accurate 3D web observatory built with **React 19, TypeScript, Vite, and Three.js** that makes Earth's orbit, 23.44° axial tilt, seasons, daylight cycles, and local sky geometry deeply intuitive.

## What You Can Explore

- **True 1:1 Astronomical Scale & Diagram Scale**:
  - Toggle seamlessly between **True 1:1 Scale** (`1 unit = 6,371 km` — exact `109.3×` Sun-to-Earth size ratio, `23,481` Earth radii to the Sun, `0.53°` apparent Sun width, `8m 20s` light travel time, Earth's Moon at its real `384,400 km` orbit, Mercury/Venus/Mars inner solar system rings, and the `2.5M km` Perihelion–Aphelion focal offset) and **Diagram Scale** (enlarged textbook proportions) using a logarithmic depth buffer and Powers-of-Ten camera fly-ins.
  - Dedicated **`Earth + Moon`** and **`Earth → Sun`** camera presets let you experience the real 384,400 km Earth–Moon separation and look past Earth's sunrise limb across 150 million km at the true `0.53°` solar disc.
- **Synchronized Split Observatory**: Watch Earth orbit and spin in 3D space side-by-side with a real-time 3D **Local Sky Dome & Sundial** from any spot on Earth.
- **Pick Any Spot on Earth**:
  - Click directly anywhere on the 3D Earth globe (raycast to exact Latitude & Longitude).
  - Click or drag anywhere on the live **2D World Day/Night Terminator Map**.
  - Jump to 14 curated latitude highlights (Budapest, New York, London, Tromsø, Reykjavík, Tokyo, Cairo, Quito, Singapore, Sydney, Cape Town, Ushuaia, North Pole, McMurdo Station), enter custom coordinates, or use your current GPS location.
- **Physically Accurate Astronomy Engine** (`src/astronomy/engine.ts`):
  - Keplerian elliptical orbit ($e = 0.0167086$) solved via Newton-Raphson iteration, tracking Perihelion (~Jan 3, 147.1M km, 30.29 km/s) and Aphelion (~Jul 4, 152.1M km, 29.29 km/s).
  - Exact solar declination ($\delta$), Equation of Time, subsolar zenith point, refraction-adjusted sunrise/sunset, twilight phases (Golden Hour, Civil, Nautical, Astronomical), Polar Day (Midnight Sun), Polar Night, and Solar Analemma (figure-8).
  - Real-time **Sunlight Concentration Beam Gauge** visually demonstrating why steep summer sunbeams concentrate energy per square meter compared to shallow winter beams ($1 / \sin\alpha$).
  - Interactive **365-Day Annual Daylight Curve** you can scrub directly.
- **Custom GLSL Shaders & Offline-Ready Natural Earth Globe**:
  - High-resolution procedural Earth maps generated directly from Natural Earth 50m coastline TopoJSON (`world-atlas`), featuring biome terrain, ocean specular glint, animated drifting clouds, Rayleigh Fresnel atmospheric scattering, copper twilight terminator glow, and night-side city lights.
- **What-If Axial Tilt Lab**: Slide Earth's obliquity from `0°` (seasons vanish completely!) to `85°` (extreme sideways seasons) and watch the Tropics, Polar Circles, terminator, and sky arcs dynamically adapt.
- **7-Chapter Interactive Learning Guide**: Non-blocking guided tour covering fixed axial tilt, solstices, equinoxes, hemisphere flipping, beam concentration physics, busting the distance myth, and the Midnight Sun.

## Keyboard Shortcuts

- `Space` — Play / Pause simulation
- `←` / `→` — Step ±1 day (`Shift` for ±15 days)
- `↑` / `↓` — Step ±30 minutes
- `1` / `2` / `3` — Switch Split View / Space Orbit / Local Sky
- `Esc` — Close open panels or guided tour

## Local Development

```bash
npm install
npm run dev
```

## Testing & Production Build

```bash
npm test
npm run build
```
