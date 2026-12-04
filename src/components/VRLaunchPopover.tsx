import { useState } from 'react';
import { Check, Copy, Glasses, MonitorPlay, Sparkles, X } from 'lucide-react';

interface Props {
  open: boolean;
  xrSupported: boolean;
  vrError: string | null;
  onClose: () => void;
  onEnterHeadsetVR: () => void;
  onEnterDesktopPreview: () => void;
}

const LIVE_HTTPS_URL = 'https://davetamas.github.io/solis-earth-orbit/';

export function VRLaunchPopover({
  open,
  xrSupported,
  vrError,
  onClose,
  onEnterHeadsetVR,
  onEnterDesktopPreview,
}: Props) {
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(LIVE_HTTPS_URL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard fallback ignored safely
    }
  };

  return (
    <div className="floating-panel vr-panel" role="dialog" aria-label="Solis WebXR VR Observatory">
      <div className="panel-header">
        <div className="panel-title-group">
          <Glasses size={17} aria-hidden="true" className="icon-cyan" />
          <h2>Solis VR Experience (WebXR)</h2>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close VR menu">
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div className={`vr-status-banner ${xrSupported ? 'is-ready' : ''}`}>
        <span className={`dot ${xrSupported ? 'dot-emerald' : 'dot-gold'}`} aria-hidden="true" />
        <span>
          {xrSupported
            ? 'WebXR VR headset detected — ready for stereoscopic immersive VR!'
            : 'No WebXR headset detected on this browser — preview the VR room below or open the HTTPS link in your headset.'}
        </span>
      </div>

      {vrError && (
        <p className="geo-status" role="alert">
          {vrError}
        </p>
      )}

      <div className="vr-actions-stack">
        {xrSupported && (
          <button type="button" className="vr-primary-btn" onClick={onEnterHeadsetVR}>
            <Glasses size={17} aria-hidden="true" />
            <span>Enter Headset VR Now</span>
          </button>
        )}

        <button type="button" className="vr-preview-btn" onClick={onEnterDesktopPreview}>
          <MonitorPlay size={16} aria-hidden="true" />
          <span>Preview 3D VR Room on Desktop</span>
        </button>
      </div>

      <section className="settings-section">
        <h3>3 Room-Scale Modes Inside VR</h3>
        <ul className="vr-feature-list" role="list">
          <li>
            <strong>Orbit Orrery:</strong> Walk physically around a 3.4m Solar System hovering at eye height.
          </li>
          <li>
            <strong>Giant Earth (1.35m):</strong> Inspect continents, twilight, &amp; tilt up close; laser-click any spot on Earth.
          </li>
          <li>
            <strong>360° Local Sky Dome:</strong> Stand on the compass terrace under the live sky, stars, sun arcs, &amp; gnomon shadow.
          </li>
        </ul>
      </section>

      <section className="settings-section">
        <h3>Open in Your VR Headset (No Install Needed)</h3>
        <p className="settings-note">
          Open this HTTPS URL in <strong>Meta Quest Browser</strong>, <strong>Apple Vision Pro Safari</strong>,{' '}
          <strong>Pico Browser</strong>, or <strong>PCVR Chrome/Edge</strong>, then tap <strong>Enter VR</strong>:
        </p>
        <div className="vr-url-row">
          <code className="vr-url-code">{LIVE_HTTPS_URL}</code>
          <button type="button" className="chip-btn" onClick={handleCopy}>
            {copied ? <Check size={13} aria-hidden="true" className="icon-emerald" /> : <Copy size={13} aria-hidden="true" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
        <div className="vr-tip-row">
          <Sparkles size={13} aria-hidden="true" className="icon-gold" />
          <span>
            Grab bottom handle (or Grip UI): Move window anywhere · Tap −: Minimize to floating pill · Trigger/Grip
            in space: Pan, rotate &amp; 2-hand scale · A/X: Hide UI · B/Y: Reset
          </span>
        </div>
      </section>
    </div>
  );
}
