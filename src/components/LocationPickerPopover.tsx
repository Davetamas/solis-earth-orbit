import { useState } from 'react';
import { Compass, Crosshair, MapPin, Search, X } from 'lucide-react';
import { formatLatLon, type OrbitalState } from '../astronomy/engine';
import { PRESET_LOCATIONS, type ObserverLocation } from '../astronomy/locations';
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
  const [query, setQuery] = useState('');
  const [geoStatus, setGeoStatus] = useState<string | null>(null);

  if (!open) return null;

  const filtered = PRESET_LOCATIONS.filter((loc) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      loc.name.toLowerCase().includes(q) ||
      loc.region.toLowerCase().includes(q) ||
      loc.highlight.toLowerCase().includes(q)
    );
  });

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      setGeoStatus('Geolocation is unavailable in this browser.');
      return;
    }
    setGeoStatus('Locating…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const userTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        onPickLocation(pos.coords.latitude, pos.coords.longitude, 'Your Location', 'Detected via GPS', userTz);
        setGeoStatus(null);
      },
      () => {
        setGeoStatus('Location permission declined — click on the map or 3D globe instead.');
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
          <h2>Pick Any Spot on Earth</h2>
        </div>
        <div className="panel-header-actions">
          <button type="button" className="chip-btn" onClick={onFocusOnEarth}>
            <Crosshair size={13} aria-hidden="true" />
            <span>Center Globe</span>
          </button>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close location picker">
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
          <label htmlFor="lat-input">Latitude (°)</label>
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
          <label htmlFor="lon-input">Longitude (°)</label>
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
          <span>My Spot</span>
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
          Filter preset cities
        </label>
        <input
          id="city-search"
          type="search"
          placeholder="Search cities or latitudes (e.g. Arctic, Equator, Sydney)…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <ul className="preset-list" role="list">
        {filtered.map((loc) => {
          const isSelected =
            Math.abs(loc.latitude - latitude) < 0.25 && Math.abs(loc.longitude - longitude) < 0.25;
          return (
            <li key={loc.id}>
              <button
                type="button"
                className={`preset-item ${isSelected ? 'is-active' : ''}`}
                onClick={() => selectPreset(loc)}
              >
                <div className="preset-item-top">
                  <strong>{loc.name}</strong>
                  <span className="mono-dim">{formatLatLon(loc.latitude, loc.longitude)}</span>
                </div>
                <span className="preset-region">{loc.region}</span>
                <span className="preset-highlight">{loc.highlight}</span>
              </button>
            </li>
          );
        })}
      </ul>

      <div className="panel-footer-note">
        Active: <strong>{locationName}</strong> ({formatLatLon(latitude, longitude)})
      </div>
    </div>
  );
}
