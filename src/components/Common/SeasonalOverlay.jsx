import { useSeasonalTheme } from '../../context/SeasonalThemeContext';
import styles from './SeasonalOverlay.module.scss';

// Posiciones y tiempos determinísticos para render puro y ligero en CSS
const PARTICLES = [
  { id: 1, left: '6%', size: 11, duration: '13s', delay: '-2s', opacity: 0.34, charIdx: 0 },
  { id: 2, left: '14%', size: 8, duration: '16s', delay: '-8s', opacity: 0.28, charIdx: 1 },
  { id: 3, left: '22%', size: 12, duration: '12s', delay: '-4s', opacity: 0.38, charIdx: 0 },
  { id: 4, left: '31%', size: 7, duration: '17s', delay: '-11s', opacity: 0.26, charIdx: 1 },
  { id: 5, left: '39%', size: 10, duration: '14s', delay: '-5s', opacity: 0.32, charIdx: 0 },
  { id: 6, left: '47%', size: 12, duration: '15s', delay: '-1s', opacity: 0.35, charIdx: 1 },
  { id: 7, left: '56%', size: 8, duration: '18s', delay: '-9s', opacity: 0.25, charIdx: 0 },
  { id: 8, left: '64%', size: 11, duration: '13s', delay: '-6s', opacity: 0.36, charIdx: 1 },
  { id: 9, left: '72%', size: 9, duration: '16s', delay: '-12s', opacity: 0.28, charIdx: 0 },
  { id: 10, left: '80%', size: 12, duration: '12.5s', delay: '-3s', opacity: 0.34, charIdx: 1 },
  { id: 11, left: '88%', size: 8, duration: '15s', delay: '-10s', opacity: 0.26, charIdx: 0 },
  { id: 12, left: '94%', size: 10, duration: '14s', delay: '-7s', opacity: 0.32, charIdx: 1 }
];

export default function SeasonalOverlay() {
  const { seasonalTheme } = useSeasonalTheme();

  if (!seasonalTheme || seasonalTheme.mode === 'none' || !seasonalTheme.effect) {
    return null;
  }

  const mode = seasonalTheme.mode;
  const customStyle =
    mode === 'personalizado'
      ? { '--season-particle-color': seasonalTheme.color_1 || seasonalTheme.custom_color || '#F29718' }
      : undefined;

  return (
    <div
      className={`${styles.overlay} ${styles[`mode_${mode}`] || ''}`}
      style={customStyle}
      aria-hidden="true"
    >
      {PARTICLES.map((p) => {
        const symbol =
          mode === 'navidad'
            ? p.charIdx === 0
              ? '❄'
              : '•'
            : mode === 'ano_nuevo'
              ? p.charIdx === 0
                ? '✦'
                : '•'
              : p.charIdx === 0
                ? seasonalTheme.custom_emoji || '•'
                : '•';

        return (
          <span
            key={p.id}
            className={styles.particle}
            style={{
              left: p.left,
              fontSize: `${p.size}px`,
              animationDuration: p.duration,
              animationDelay: p.delay,
              '--p-opacity': p.opacity
            }}
          >
            {symbol}
          </span>
        );
      })}
    </div>
  );
}
