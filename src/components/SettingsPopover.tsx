import { RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { EARTH_DEFAULT_OBLIQUITY_DEG } from '../astronomy/engine';
import { useI18n } from '../i18n';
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
  const { t } = useI18n();
  if (!open) return null;

  const tiltPresets = [
    { label: t.tilt0, val: 0 },
    { label: t.tilt23, val: EARTH_DEFAULT_OBLIQUITY_DEG },
    { label: t.tilt45, val: 45 },
    { label: t.tilt82, val: 82 },
  ];

  const isEarthDefault = Math.abs(obliquityDeg - EARTH_DEFAULT_OBLIQUITY_DEG) < 0.15;

  return (
    <div className="floating-panel settings-panel" role="dialog" aria-label={t.labTitle}>
      <div className="panel-header">
        <div className="panel-title-group">
          <SlidersHorizontal size={16} aria-hidden="true" className="icon-cyan" />
          <h2>{t.labTitle}</h2>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label={t.closeSettingsAria}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      {/* What-If Axial Tilt Explorer */}
      <section className="settings-section">
        <div className="settings-section-head">
          <label htmlFor="tilt-slider">
            {t.axialTiltLabel} <strong className="mono-val">{obliquityDeg.toFixed(1)}°</strong>
          </label>
          {!isEarthDefault && (
            <button
              type="button"
              className="chip-btn"
              onClick={() => onChangeObliquity(EARTH_DEFAULT_OBLIQUITY_DEG)}
            >
              <RotateCcw size={12} aria-hidden="true" />
              <span>{t.resetEarth}</span>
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
          aria-valuetext={`${obliquityDeg.toFixed(1)}°`}
        />
        <div className="tilt-presets">
          {tiltPresets.map((p) => (
            <button
              key={p.val}
              type="button"
              className={`season-chip ${Math.abs(obliquityDeg - p.val) < 0.6 ? 'is-active' : ''}`}
              onClick={() => onChangeObliquity(p.val)}
            >
              {p.label}
            </button>
          ))}
        </div>
        <p className="settings-note">
          {t.tiltNote1}
          <strong>0°</strong>
          {t.tiltNote2}
          <strong>45°+</strong>
          {t.tiltNote3}
        </p>
      </section>

      {/* Space View Layers */}
      <section className="settings-section">
        <h3>{t.spaceLayersTitle}</h3>
        <div className="toggle-grid">
          <label className="check-row" htmlFor="opt-axis">
            <input
              id="opt-axis"
              type="checkbox"
              checked={spaceOptions.showAxis}
              onChange={(e) => onChangeSpaceOptions({ showAxis: e.target.checked })}
            />
            <span>{t.optAxis}</span>
          </label>
          <label className="check-row" htmlFor="opt-lat">
            <input
              id="opt-lat"
              type="checkbox"
              checked={spaceOptions.showLatCircles}
              onChange={(e) => onChangeSpaceOptions({ showLatCircles: e.target.checked })}
            />
            <span>{t.optLatCircles}</span>
          </label>
          <label className="check-row" htmlFor="opt-rays">
            <input
              id="opt-rays"
              type="checkbox"
              checked={spaceOptions.showSunRays}
              onChange={(e) => onChangeSpaceOptions({ showSunRays: e.target.checked })}
            />
            <span>{t.optSunRays}</span>
          </label>
          <label className="check-row" htmlFor="opt-clouds">
            <input
              id="opt-clouds"
              type="checkbox"
              checked={spaceOptions.showClouds}
              onChange={(e) => onChangeSpaceOptions({ showClouds: e.target.checked })}
            />
            <span>{t.optClouds}</span>
          </label>
          <label className="check-row" htmlFor="opt-lights">
            <input
              id="opt-lights"
              type="checkbox"
              checked={spaceOptions.showNightLights}
              onChange={(e) => onChangeSpaceOptions({ showNightLights: e.target.checked })}
            />
            <span>{t.optNightLights}</span>
          </label>
          <label className="check-row" htmlFor="opt-labels">
            <input
              id="opt-labels"
              type="checkbox"
              checked={spaceOptions.showOrbitLabels}
              onChange={(e) => onChangeSpaceOptions({ showOrbitLabels: e.target.checked })}
            />
            <span>{t.optOrbitLabels}</span>
          </label>
          <label className="check-row" htmlFor="opt-ecc">
            <input
              id="opt-ecc"
              type="checkbox"
              checked={spaceOptions.exaggerateEccentricity}
              onChange={(e) => onChangeSpaceOptions({ exaggerateEccentricity: e.target.checked })}
            />
            <span>{t.optExaggerate}</span>
          </label>
        </div>
      </section>

      {/* Local Sky Dome Layers */}
      <section className="settings-section">
        <h3>{t.skyLayersTitle}</h3>
        <div className="toggle-grid">
          <label className="check-row" htmlFor="opt-seasonal">
            <input
              id="opt-seasonal"
              type="checkbox"
              checked={skyOptions.showSeasonalArcs}
              onChange={(e) => onChangeSkyOptions({ showSeasonalArcs: e.target.checked })}
            />
            <span>{t.optSeasonalArcs}</span>
          </label>
          <label className="check-row" htmlFor="opt-analemma">
            <input
              id="opt-analemma"
              type="checkbox"
              checked={skyOptions.showAnalemma}
              onChange={(e) => onChangeSkyOptions({ showAnalemma: e.target.checked })}
            />
            <span>{t.optAnalemma}</span>
          </label>
          <label className="check-row" htmlFor="opt-below">
            <input
              id="opt-below"
              type="checkbox"
              checked={skyOptions.showBelowHorizon}
              onChange={(e) => onChangeSkyOptions({ showBelowHorizon: e.target.checked })}
            />
            <span>{t.optBelowHorizon}</span>
          </label>
        </div>
      </section>
    </div>
  );
}
