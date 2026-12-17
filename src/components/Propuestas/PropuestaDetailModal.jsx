import { usePropuestaRoom } from './usePropuestaRoom';
import DesignerPropuestaModal from './DesignerPropuestaModal';
import RequesterPropuestaModal from './RequesterPropuestaModal';
import styles from './PropuestaDetailModal.module.scss';

export default function PropuestaDetailModal({
  propuestaId,
  initialOpenAssign = false,
  disenadores = [],
  onClose,
  onChanged
}) {
  const room = usePropuestaRoom({ propuestaId, disenadores, onClose, onChanged });

  if (room.loading || !room.propuesta) {
    return (
      <div className={styles.overlay} onClick={onClose}>
        <div
          style={{
            background: 'var(--bg-surface)',
            padding: '1.5rem 2rem',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-subtle)',
            color: 'var(--ink-secondary)'
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {room.error || 'Cargando propuesta...'}
        </div>
      </div>
    );
  }

  if (room.isDesignerRoleView) {
    return <DesignerPropuestaModal room={room} disenadores={disenadores} onClose={onClose} />;
  }

  return (
    <RequesterPropuestaModal
      room={room}
      initialOpenAssign={initialOpenAssign}
      disenadores={disenadores}
      onClose={onClose}
    />
  );
}
