export const SEASON_PRESETS = {
  navidad: {
    bg_style: 'gradient',
    color_1: '#B91C1C',
    color_2: '#15803D',
    message: "¡Feliz Navidad, equipo Global's!"
  },
  ano_nuevo: {
    bg_style: 'gradient',
    color_1: '#92400E',
    color_2: '#D97706',
    message: "¡Feliz Año Nuevo, equipo Global's!"
  },
  personalizado: {
    bg_style: 'solid',
    color_1: '#1E293B',
    color_2: '#F29718',
    message: ''
  }
};

export function isHexColor(v) {
  return /^#[0-9a-fA-F]{6}$/.test(String(v || '').trim());
}

function getLuminance(hex) {
  const clean = isHexColor(hex) ? hex.slice(1) : '1E293B';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

export function resolveSeasonColors(theme = {}) {
  const preset = SEASON_PRESETS[theme?.mode] || SEASON_PRESETS.navidad;
  const bgStyle = theme?.bg_style === 'solid' ? 'solid' : 'gradient';
  const color1 = isHexColor(theme?.color_1)
    ? theme.color_1
    : isHexColor(theme?.custom_color)
      ? theme.custom_color
      : preset.color_1;
  const color2 = isHexColor(theme?.color_2) ? theme.color_2 : preset.color_2;
  return { bgStyle, color1, color2 };
}

export function buildSeasonBackground(theme = {}) {
  const { bgStyle, color1, color2 } = resolveSeasonColors(theme);
  if (bgStyle === 'solid') return color1;
  return `linear-gradient(90deg, ${color1} 0%, ${color2} 100%)`;
}

export function getSeasonTextColor(theme = {}) {
  const { bgStyle, color1, color2 } = resolveSeasonColors(theme);
  const lum =
    bgStyle === 'solid' ? getLuminance(color1) : (getLuminance(color1) + getLuminance(color2)) / 2;
  return lum > 175 ? '#0F172A' : '#FFFFFF';
}
