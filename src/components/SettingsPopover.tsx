import { RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { EARTH_DEFAULT_OBLIQUITY_DEG } from '../astronomy/engine';
import type { SkyDomeOptions } from '../three/SkyDomeController';
import type { SpaceVisualOptions } from '../three/SpaceSceneController';

interface Props {
  open: boolean;
  onClose: () => void;
  obliquityDeg: number;
  onChangeObliquity: (deg: number) => void;
  spaceOptions: SpaceVisualOptions;
  onChangeSpaceOptions: (opts: Partial<SpaceVisualOptions>) => void;
  skyOptions: SkyDomeOptions;
  onChangeSkyOptions: (opts: Partial<SkyDomeOptions>) => void;
}

export function SettingsPopover({
  open,
  onClose,
  obliquityDeg,
  onChangeObliquity,
  spaceOptions,
  onChangeSpaceOptions,
  skyOptions,
  onChangeSkyOptions,
}: Props) {
  if (!open) return null;

  const tiltPresets = [
    { label: '0° None', val: 0 },
    { label: '23.4° Earth', val: EARTH_DEFAULT_OBLIQUITY_DEG },
    { label: '45° Extreme', val: 45 },
    { label: '82° Sideways', val: 82 },
  ];

  const isEarthDefault = Math.abs(obliquityDeg - EARTH_DEFAULT_OBLIQUITY_DEG) < 0.15;

  return (
    <div className="floating-panel settings-panel" role="dialog" aria-label="Observatory Layers & What-If Tilt Lab">
      <div className="panel-header">
        <div className="panel-title-group">
          <SlidersHorizontal size={16} aria-hidden="true" className="icon-cyan" />
          <h2>Layers & What-If Tilt Lab</h2>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close settings">
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      {/* What-If Axial Tilt Explorer */}
      <section className="settings-section">
        <div className="settings-section-head">
          <label htmlFor="tilt-slider">
            Axial Tilt (Obliquity): <strong className="mono-val">{obliquityDeg.toFixed(1)}°</strong>
          </label>
          {!isEarthDefault && (
            <button
              type="button"
              className="chip-btn"
              onClick={() => onChangeObliquity(EARTH_DEFAULT_OBLIQUITY_DEG)}
            >
              <RotateCcw size={12} aria-hidden="true" />
              <span>Reset Earth</span>
            </button>
          )}
        </div>
        <input
          id="tilt-slider"
          type="range"
          min={0}
          max={85}
          step={0.2}
          value={obliquityDeg}
          onChange={(e) => onChangeObliquity(parseFloat(e.target.value))}
          aria-valuetext={`${obliquityDeg.toFixed(1)} degrees axial tilt`}
        />
        <div className="tilt-presets">
          {tiltPresets.map((p) => (
            <button
              key={p.label}
              type="button"
              className={`season-chip ${Math.abs(obliquityDeg - p.val) < 0.6 ? 'is-active' : ''}`}
              onClick={() => onChangeObliquity(p.val)}
            >
              {p.label}
            </button>
          ))}
        </div>
        <p className="settings-note">
          Drag to <strong>0°</strong> to watch seasons &amp; Midnight Sun disappear completely, or crank up to{' '}
          <strong>45°+</strong> to see extreme planetary seasons!
        </p>
      </section>

      {/* Space View Layers */}
      <section className="settings-section">
        <h3>Space &amp; Globe Layers</h3>
        <div className="toggle-grid">
          <label className="check-row" htmlFor="opt-axis">
            <input
              id="opt-axis"
              type="checkbox"
              checked={spaceOptions.showAxis}
              onChange={(e) => onChangeSpaceOptions({ showAxis: e.target.checked })}
            />
            <span>Spin Axis &amp; Tilt Arc</span>
          </label>
          <label className="check-row" htmlFor="opt-lat">
            <input
              id="opt-lat"
              type="checkbox"
              checked={spaceOptions.showLatCircles}
              onChange={(e) => onChangeSpaceOptions({ showLatCircles: e.target.checked })}
            />
            <span>Tropics &amp; Polar Circles</span>
          </label>
          <label className="check-row" htmlFor="opt-rays">
            <input
              id="opt-rays"
              type="checkbox"
              checked={spaceOptions.showSunRays}
              onChange={(e) => onChangeSpaceOptions({ showSunRays: e.target.checked })}
            />
            <span>Parallel Sunlight Rays</span>
          </label>
          <label className="check-row" htmlFor="opt-clouds">
            <input
              id="opt-clouds"
              type="checkbox"
              checked={spaceOptions.showClouds}
              onChange={(e) => onChangeSpaceOptions({ showClouds: e.target.checked })}
            />
            <span>Cloud Layer</span>
          </label>
          <label className="check-row" htmlFor="opt-lights">
            <input
              id="opt-lights"
              type="checkbox"
              checked={spaceOptions.showNightLights}
              onChange={(e) => onChangeSpaceOptions({ showNightLights: e.target.checked })}
            />
            <span>Night City Lights</span>
          </label>
          <label className="check-row" htmlFor="opt-labels">
            <input
              id="opt-labels"
              type="checkbox"
              checked={spaceOptions.showOrbitLabels}
              onChange={(e) => onChangeSpaceOptions({ showOrbitLabels: e.target.checked })}
            />
            <span>Solstice &amp; Orbit Labels</span>
          </label>
          <label className="check-row" htmlFor="opt-ecc">
            <input
              id="opt-ecc"
              type="checkbox"
              checked={spaceOptions.exaggerateEccentricity}
              onChange={(e) => onChangeSpaceOptions({ exaggerateEccentricity: e.target.checked })}
            />
            <span>Exaggerate Ellipse (9×)</span>
          </label>
        </div>
      </section>

      {/* Local Sky Dome Layers */}
      <section className="settings-section">
        <h3>Local Sky Dome Layers</h3>
        <div className="toggle-grid">
          <label className="check-row" htmlFor="opt-seasonal">
            <input
              id="opt-seasonal"
              type="checkbox"
              checked={skyOptions.showSeasonalArcs}
              onChange={(e) => onChangeSkyOptions({ showSeasonalArcs: e.target.checked })}
            />
            <span>Solstice &amp; Equinox Arcs</span>
          </label>
          <label className="check-row" htmlFor="opt-analemma">
            <input
              id="opt-analemma"
              type="checkbox"
              checked={skyOptions.showAnalemma}
              onChange={(e) => onChangeSkyOptions({ showAnalemma: e.target.checked })}
            />
            <span>Solar Analemma (Figure-8)</span>
          </label>
          <label className="check-row" htmlFor="opt-below">
            <input
              id="opt-below"
              type="checkbox"
              checked={skyOptions.showBelowHorizon}
              onChange={(e) => onChangeSkyOptions({ showBelowHorizon: e.target.checked })}
            />
            <span>Below-Horizon Night Path</span>
          </label>
        </div>
      </section>
    </div>
  );
}
