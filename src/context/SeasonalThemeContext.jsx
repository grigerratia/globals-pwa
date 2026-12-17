import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { BACKEND_URL } from '../services/api';

const STORAGE_KEY = 'globals_seasonal_theme';

const DEFAULT_THEME = {
  mode: 'none',
  message: '',
  effect: false,
  custom_color: '#F29718',
  custom_emoji: ''
};

function sanitizeClientTheme(raw) {
  if (!raw || typeof raw !== 'object') return DEFAULT_THEME;
  const mode = ['none', 'navidad', 'ano_nuevo', 'personalizado'].includes(raw.mode) ? raw.mode : 'none';
  return {
    mode,
    message: String(raw.message || '').trim(),
    effect: Boolean(raw.effect),
    custom_color: /^#[0-9a-fA-F]{6}$/.test(String(raw.custom_color || '')) ? raw.custom_color : '#F29718',
    custom_emoji: String(raw.custom_emoji || '').trim()
  };
}

function readCachedTheme() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? sanitizeClientTheme(JSON.parse(raw)) : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

const SeasonalThemeContext = createContext({
  seasonalTheme: DEFAULT_THEME,
  refreshSeasonalTheme: () => {}
});

export function SeasonalThemeProvider({ children }) {
  const [seasonalTheme, setSeasonalTheme] = useState(readCachedTheme);

  const refreshSeasonalTheme = useCallback(async () => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/seasonal-theme`);
      if (!res.ok) return;
      const data = await res.json();
      if (data?.seasonalTheme) {
        const clean = sanitizeClientTheme(data.seasonalTheme);
        setSeasonalTheme(clean);
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
        } catch {
          // Ignorar si localStorage no está disponible
        }
      }
    } catch {
      // Silencioso si el servidor está arrancando o sin red
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      refreshSeasonalTheme();
    }, 0);
    window.addEventListener('globals:ui-prefs-changed', refreshSeasonalTheme);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('globals:ui-prefs-changed', refreshSeasonalTheme);
    };
  }, [refreshSeasonalTheme]);

  return (
    <SeasonalThemeContext.Provider value={{ seasonalTheme, refreshSeasonalTheme }}>
      {children}
    </SeasonalThemeContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSeasonalTheme() {
  return useContext(SeasonalThemeContext);
}
