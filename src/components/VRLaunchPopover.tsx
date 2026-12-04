import { useState } from 'react';
import { Check, Copy, Glasses, MonitorPlay, Sparkles, X } from 'lucide-react';
import { useI18n } from '../i18n';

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
  const { t } = useI18n();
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
          <h2>{t.vrPopoverTitle}</h2>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close VR menu">
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div className={`vr-status-banner ${xrSupported ? 'is-ready' : ''}`}>
        <span className={`dot ${xrSupported ? 'dot-emerald' : 'dot-gold'}`} aria-hidden="true" />
        <span>{xrSupported ? t.vrReady : t.vrNotDetected}</span>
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
            <span>{t.enterHeadsetVR}</span>
          </button>
        )}

        <button type="button" className="vr-preview-btn" onClick={onEnterDesktopPreview}>
          <MonitorPlay size={16} aria-hidden="true" />
          <span>{t.previewDesktopVR}</span>
        </button>
      </div>

      <section className="settings-section">
        <h3>{t.vrModesHeading}</h3>
        <ul className="vr-feature-list" role="list">
          <li>
            <strong>{t.vrMode1Name}</strong> {t.vrMode1Desc}
          </li>
          <li>
            <strong>{t.vrMode2Name}</strong> {t.vrMode2Desc}
          </li>
          <li>
            <strong>{t.vrMode3Name}</strong> {t.vrMode3Desc}
          </li>
        </ul>
      </section>

      <section className="settings-section">
        <h3>{t.vrOpenHeading}</h3>
        <p className="settings-note">
          {t.vrOpenNote1}
          <strong>Meta Quest Browser</strong>, <strong>Apple Vision Pro Safari</strong>, <strong>Pico Browser</strong>
          {t.vrOpenNoteOr}
          <strong>PCVR Chrome/Edge</strong>
          {t.vrOpenNote2}
          <strong>{t.enterVR}</strong>:
        </p>
        <div className="vr-url-row">
          <code className="vr-url-code">{LIVE_HTTPS_URL}</code>
          <button type="button" className="chip-btn" onClick={handleCopy}>
            {copied ? <Check size={13} aria-hidden="true" className="icon-emerald" /> : <Copy size={13} aria-hidden="true" />}
            <span>{copied ? t.copied : t.copy}</span>
          </button>
        </div>
        <div className="vr-tip-row">
          <Sparkles size={13} aria-hidden="true" className="icon-gold" />
          <span>{t.vrControlsTip}</span>
        </div>
      </section>
    </div>
  );
}
