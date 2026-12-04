import { useState } from 'react';
import { Compass, Crosshair, MapPin, Search, X } from 'lucide-react';
import { type OrbitalState } from '../astronomy/engine';
import { PRESET_LOCATIONS, type ObserverLocation } from '../astronomy/locations';
import { formatLatLonLocalized, translateLocationName, translatePresetMeta, useI18n } from '../i18n';
import { WorldTerminatorMap } from './WorldTerminatorMap';

interface Props {
  open: boolean;
  onClose: () => void;
  orbital: OrbitalState;
  latitude: number;
  longitude: number;
  locationName: string;
  onPickLocation: (
    lat: number,
    lon: number,
    customName?: string,
    customRegion?: string,
    customTimeZone?: string,
  ) => void;
  onFocusOnEarth: () => void;
}

export function LocationPickerPopover({
  open,
  onClose,
  orbital,
  latitude,
  longitude,
  locationName,
  onPickLocation,
  onFocusOnEarth,
}: Props) {
  const { lang, t } = useI18n();
  const [query, setQuery] = useState('');
  const [geoStatus, setGeoStatus] = useState<string | null>(null);

  if (!open) return null;

  const filtered = PRESET_LOCATIONS.filter((loc) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const locMeta = translatePresetMeta(loc.id, loc, lang);
    return (
      loc.name.toLowerCase().includes(q) ||
      loc.region.toLowerCase().includes(q) ||
      loc.highlight.toLowerCase().includes(q) ||
      locMeta.name.toLowerCase().includes(q) ||
      locMeta.region.toLowerCase().includes(q) ||
      locMeta.highlight.toLowerCase().includes(q)
    );
  });

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      setGeoStatus(t.geoUnavailable);
      return;
    }
    setGeoStatus(t.geoLocating);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const userTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        onPickLocation(pos.coords.latitude, pos.coords.longitude, 'Your Location', 'Detected via GPS', userTz);
        setGeoStatus(null);
      },
      () => {
        setGeoStatus(t.geoDeclined);
      },
      { timeout: 6000 },
    );
  };

  const selectPreset = (loc: ObserverLocation) => {
    onPickLocation(loc.latitude, loc.longitude, loc.name, loc.region, loc.timeZone);
  };

  return (
    <div className="floating-panel location-panel" role="dialog" aria-label="Pick Observer Location on Earth">
      <div className="panel-header">
        <div className="panel-title-group">
          <MapPin size={16} aria-hidden="true" className="icon-emerald" />
          <h2>{t.pickSpotTitle}</h2>
        </div>
        <div className="panel-header-actions">
          <button type="button" className="chip-btn" onClick={onFocusOnEarth}>
            <Crosshair size={13} aria-hidden="true" />
            <span>{t.centerGlobe}</span>
          </button>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t.closeLocationAria}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Live 2D World Terminator Map */}
      <WorldTerminatorMap
        orbital={orbital}
        latitude={latitude}
        longitude={longitude}
        onPickLocation={(lat, lon) => onPickLocation(lat, lon)}
      />

      {/* Exact Coordinate Inputs + My Location */}
      <div className="coord-row">
        <div className="coord-field">
          <label htmlFor="lat-input">{t.latitudeLabel}</label>
          <input
            id="lat-input"
            type="number"
            min={-89.8}
            max={89.8}
            step={0.5}
            value={Number(latitude.toFixed(2))}
            onChange={(e) => {
              const v = parseFloat(e.target.value);
              if (!Number.isNaN(v)) {
                onPickLocation(Math.max(-89.8, Math.min(89.8, v)), longitude);
              }
            }}
          />
        </div>
        <div className="coord-field">
          <label htmlFor="lon-input">{t.longitudeLabel}</label>
          <input
            id="lon-input"
            type="number"
            min={-180}
            max={180}
            step={0.5}
            value={Number(longitude.toFixed(2))}
            onChange={(e) => {
              const v = parseFloat(e.target.value);
              if (!Number.isNaN(v)) {
                onPickLocation(latitude, Math.max(-180, Math.min(180, v)));
              }
            }}
          />
        </div>
        <button type="button" className="geo-btn" onClick={handleUseMyLocation}>
          <Compass size={14} aria-hidden="true" />
          <span>{t.mySpot}</span>
        </button>
      </div>

      {geoStatus && (
        <p className="geo-status" role="status">
          {geoStatus}
        </p>
      )}

      {/* Searchable Preset Cities */}
      <div className="search-field">
        <Search size={14} aria-hidden="true" className="search-icon" />
        <label htmlFor="city-search" className="visually-hidden">
          {t.searchCitiesPlaceholder}
        </label>
        <input
          id="city-search"
          type="search"
          placeholder={t.searchCitiesPlaceholder}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <ul className="preset-list" role="list">
        {filtered.map((loc) => {
          const isSelected =
            Math.abs(loc.latitude - latitude) < 0.25 && Math.abs(loc.longitude - longitude) < 0.25;
          const meta = translatePresetMeta(loc.id, loc, lang);
          return (
            <li key={loc.id}>
              <button
                type="button"
                className={`preset-item ${isSelected ? 'is-active' : ''}`}
                onClick={() => selectPreset(loc)}
              >
                <div className="preset-item-top">
                  <strong>{meta.name}</strong>
                  <span className="mono-dim">{formatLatLonLocalized(loc.latitude, loc.longitude, lang)}</span>
                </div>
                <span className="preset-region">{meta.region}</span>
                <span className="preset-highlight">{meta.highlight}</span>
              </button>
            </li>
          );
        })}
      </ul>

      <div className="panel-footer-note">
        {t.activeLocation} <strong>{translateLocationName(locationName, lang)}</strong> (
        {formatLatLonLocalized(latitude, longitude, lang)})
      </div>
    </div>
  );
}
