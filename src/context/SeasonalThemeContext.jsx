import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { BACKEND_URL } from '../services/api';
import { SEASON_PRESETS, isHexColor } from '../utils/seasonalColors';

const STORAGE_KEY = 'globals_seasonal_theme';

const DEFAULT_THEME = {
  mode: 'none',
  message: '',
  effect: false,
  bg_style: 'gradient',
  color_1: '#B91C1C',
  color_2: '#15803D',
  custom_color: '#B91C1C',
  custom_emoji: ''
};

function sanitizeClientTheme(raw) {
  if (!raw || typeof raw !== 'object') return DEFAULT_THEME;
  const mode = ['none', 'navidad', 'ano_nuevo', 'personalizado'].includes(raw.mode) ? raw.mode : 'none';
  const preset = SEASON_PRESETS[mode] || SEASON_PRESETS.navidad;
  const color1 = isHexColor(raw.color_1)
    ? raw.color_1
    : isHexColor(raw.custom_color)
      ? raw.custom_color
      : preset.color_1;
  const color2 = isHexColor(raw.color_2) ? raw.color_2 : preset.color_2;
  return {
    mode,
    message: String(raw.message || '').trim(),
    effect: Boolean(raw.effect),
    bg_style: raw.bg_style === 'solid' ? 'solid' : 'gradient',
    color_1: color1,
    color_2: color2,
    custom_color: color1,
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
