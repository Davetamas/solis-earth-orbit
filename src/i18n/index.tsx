import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { UI_TEXT, type Language, type UIText } from './translations';

export * from './translations';

interface I18nContextValue {
  lang: Language;
  setLang: (lang: Language) => void;
  t: UIText;
}

const STORAGE_KEY = 'solis-ui-language';

function readInitialLanguage(): Language {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'hu') return saved;
  } catch {
    // Ignore storage access failures in strict/private environments
  }
  return 'en';
}

const I18nContext = createContext<I18nContextValue>({
  lang: 'en',
  setLang: () => undefined,
  t: UI_TEXT.en,
});

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Language>(readInitialLanguage);

  const setLang = (next: Language) => {
    setLangState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage errors safely
    }
  };

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const value = useMemo<I18nContextValue>(
    () => ({
      lang,
      setLang,
      t: UI_TEXT[lang],
    }),
    [lang],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

/** Crisp 16x11 rounded vector UK flag icon (consistent across macOS, Windows, Quest) */
export function FlagUK() {
  return (
    <svg
      className="lang-flag"
      viewBox="0 0 24 16"
      width="16"
      height="11"
      aria-hidden="true"
    >
      <clipPath id="uk-clip">
        <rect width="24" height="16" rx="2.2" />
      </clipPath>
      <g clipPath="url(#uk-clip)">
        <rect width="24" height="16" fill="#012169" />
        <path d="M0 0 L24 16 M24 0 L0 16" stroke="#ffffff" strokeWidth="3.2" />
        <path d="M0 0 L24 16 M24 0 L0 16" stroke="#C8102E" strokeWidth="1.5" />
        <path d="M12 0 V16 M0 8 H24" stroke="#ffffff" strokeWidth="5" />
        <path d="M12 0 V16 M0 8 H24" stroke="#C8102E" strokeWidth="2.8" />
      </g>
    </svg>
  );
}

/** Crisp 16x11 rounded vector Hungarian tricolour flag icon */
export function FlagHU() {
  return (
    <svg
      className="lang-flag"
      viewBox="0 0 24 16"
      width="16"
      height="11"
      aria-hidden="true"
    >
      <clipPath id="hu-clip">
        <rect width="24" height="16" rx="2.2" />
      </clipPath>
      <g clipPath="url(#hu-clip)">
        <rect y="0" width="24" height="5.35" fill="#CD2A3E" />
        <rect y="5.35" width="24" height="5.3" fill="#FFFFFF" />
        <rect y="10.65" width="24" height="5.35" fill="#436F4D" />
      </g>
    </svg>
  );
}

export function LanguageToggle() {
  const { lang, setLang } = useI18n();

  return (
    <div className="lang-switcher" role="group" aria-label="Language selector / Nyelvválasztó">
      <button
        type="button"
        className={`lang-btn ${lang === 'en' ? 'is-active' : ''}`}
        aria-pressed={lang === 'en'}
        title="English"
        onClick={() => setLang('en')}
      >
        <FlagUK />
        <span>Eng</span>
      </button>
      <button
        type="button"
        className={`lang-btn ${lang === 'hu' ? 'is-active' : ''}`}
        aria-pressed={lang === 'hu'}
        title="Magyar"
        onClick={() => setLang('hu')}
      >
        <FlagHU />
        <span>Hun</span>
      </button>
    </div>
  );
}
