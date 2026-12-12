import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { AlertCircle, Clock, Building, CircleDollarSign, PackageCheck } from 'lucide-react';
import styles from './KanbanCard.module.scss';
import { formatDateVE } from '../../utils/kanbanRules';

const SLA_LIMITS = {
  'Levantamiento Técnico': 2,
  'Diseño y Aprobación': 2,
  'Logística y Materiales': 2,
  'En Fabricación': 4,
  'Instalación y Montaje': 2,
  'Entregado y Cerrado': 999,
  Archivado: 999,
  'En pausa/espera': 999
};

export default function KanbanCard({ proyecto, isOverlay, onClick }) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({
    id: proyecto.id,
    data: { type: 'Card', proyecto }
  });

  const isClosed = [
    'Archivado',
    'Cancelado',
    'Cancelado_Oculto',
    'Entregado y Cerrado',
    'Entregado y cerrado',
    'Pagado y cerrado'
  ].includes(proyecto.estado);
  const limite = SLA_LIMITS[proyecto.estado] || 3;
  const isStalled = !isClosed && proyecto.dias > limite;

  let isOverdue = false;
  let daysOverdue = 0;
  if (proyecto.fecha_entrega && !isClosed) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const entrega = new Date(proyecto.fecha_entrega + 'T00:00:00');
    if (today > entrega) {
      isOverdue = true;
      daysOverdue = Math.floor((today - entrega) / 86400000);
    }
  }

  const cleanEmpresa = (proyecto.cliente_empresa || '').trim();
  const cleanNombre = (proyecto.cliente_nombre || '').trim();
  const ignoreNombre = !cleanNombre || cleanNombre.toLowerCase() === 'cliente' || cleanNombre.toLowerCase() === cleanEmpresa.toLowerCase();
  const clientLabel = cleanEmpresa
    ? (ignoreNombre ? cleanEmpresa : `${cleanEmpresa} · ${cleanNombre}`)
    : (ignoreNombre ? '' : cleanNombre);

  const mats = Array.isArray(proyecto.materiales) ? proyecto.materiales : [];
  const matsBought = mats.filter((m) => m?.comprado).length;

  const content = (
    <>
      <h4 className={styles.titulo}>{proyecto.titulo}</h4>

      {clientLabel && (
        <div className={styles.clientLine}>
          <Building size={13} style={{ flexShrink: 0 }} />
          <span>{clientLabel}</span>
        </div>
      )}

      <div className={styles.footer}>
        <span className={styles.dateText} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
          {proyecto.fecha_entrega
            ? formatDateVE(proyecto.fecha_entrega)
            : proyecto.fecha_creacion
            ? formatDateVE(proyecto.fecha_creacion)
            : ''}
          {mats.length > 0 && (
            <span
              title={`Materiales ${matsBought}/${mats.length}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '2px',
                color: matsBought === mats.length ? '#1E874B' : 'var(--gold-text)',
                fontWeight: 600
              }}
            >
              <PackageCheck size={12} /> {matsBought}/{mats.length}
            </span>
          )}
          {proyecto.pagado_completo && (
            <span title="Pago cancelado por completo" style={{ display: 'inline-flex', color: '#1E874B' }}>
              <CircleDollarSign size={13} />
            </span>
          )}
        </span>

        {!isClosed && (
          isOverdue ? (
            <span className={styles.statusAlert}>
              <AlertCircle size={12} />
              Vencido {daysOverdue}d
            </span>
          ) : isStalled ? (
            <span className={styles.statusAlert}>
              <AlertCircle size={12} />
              {proyecto.dias}d
            </span>
          ) : (
            <span className={styles.statusPlain}>
              <Clock size={12} />
              {proyecto.dias === 0 ? 'Hoy' : `${proyecto.dias}d`}
            </span>
          )
        )}
      </div>
    </>
  );

  const style = {
    transform: CSS.Translate.toString(transform),
    transition
  };

  if (isOverlay) {
    return (
      <div className={`${styles.card} ${styles.cardDragging}`} style={style}>
        <div className={styles.cardInner}>{content}</div>
      </div>
    );
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className={`${styles.card} ${isDragging ? styles.cardPlaceholder : ''}`}
      onClick={() => !isDragging && onClick && onClick(proyecto.id)}
    >
      <div className={isDragging ? styles.placeholderHidden : styles.cardInner}>
        {content}
      </div>
    </div>
  );
}
