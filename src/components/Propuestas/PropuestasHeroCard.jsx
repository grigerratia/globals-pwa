import { Palette, ChevronRight } from 'lucide-react';
import styles from './PropuestasHeroCard.module.scss';

export default function PropuestasHeroCard({ activas = 0, enRevision = 0, onClick }) {
  return (
    <button type="button" className={styles.hero} onClick={onClick}>
      <div className={styles.left}>
        <div className={styles.iconBox}>
          <Palette size={20} strokeWidth={1.8} />
        </div>
        <div className={styles.info}>
          <h2>Propuestas de Diseño</h2>
          <div className={styles.metaRow}>
            <span className={styles.stat}>
              {activas === 0
                ? 'Sin encargos activos'
                : `${activas} ${activas === 1 ? 'activa' : 'activas'}`}
            </span>
            {enRevision > 0 && (
              <span className={styles.alertTag}>
                {enRevision} por aprobar
              </span>
            )}
          </div>
        </div>
      </div>
      <ChevronRight size={20} className={styles.arrow} />
    </button>
  );
}
