import { useState } from 'react';
import { useSortable, SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Plus, GripHorizontal, Edit2, Check, X, Trash2, Sparkles } from 'lucide-react';
import styles from './KanbanColumn.module.scss';
import KanbanCard from '../KanbanCard/KanbanCard';

function getPhasePalette(titulo) {
  const t = String(titulo || '').toLowerCase();
  if (t.includes('levantamiento') || t.includes('conversaci') || t.includes('presupuesto')) {
    return { head: '#2563EB', accent: '#2563EB', body: '#F4F8FF', border: '#DCE7FD' };
  }
  if (t.includes('diseño') || t.includes('diseno')) {
    return { head: '#5856D6', accent: '#5856D6', body: '#F6F6FF', border: '#E1E1FD' };
  }
  if (t.includes('logística') || t.includes('logistica') || t.includes('material') || t.includes('compras')) {
    return { head: '#F29718', accent: '#F29718', body: '#FDF9F2', border: '#FAD59B' };
  }
  if (t.includes('fabricaci') || t.includes('taller')) {
    return { head: '#0F8A7E', accent: '#0F8A7E', body: '#F2FAF9', border: '#CBECE7' };
  }
  if (t.includes('instalaci') || t.includes('montaje')) {
    return { head: '#0B7AB8', accent: '#0B7AB8', body: '#F2F9FD', border: '#CEE7F7' };
  }
  if (t.includes('entregado') || t.includes('cerrado')) {
    return { head: '#1E9453', accent: '#1E9453', body: '#F3FAF6', border: '#CEECD9' };
  }
  if (t.includes('archivado')) {
    return { head: '#6B7280', accent: '#6B7280', body: '#F5F6F8', border: '#E2E5EB' };
  }
  return { head: '#F29718', accent: '#F29718', body: '#FDF9F2', border: '#FAD59B' };
}

export default function KanbanColumn({
  titulo,
  cantidad,
  proyectos,
  idEstado,
  isOverlay = false,
  canManageBoard = false,
  onAddProject,
  onCardClick,
  onRenameColumn,
  onDeleteColumn,
  onBotClick
}) {
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(titulo);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const isSystemArchived = String(titulo || '').toLowerCase() === 'archivado';
  const canDragColumn = Boolean(canManageBoard && !isSystemArchived && !isEditingTitle && !isOverlay);

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({
    id: idEstado,
    data: { type: 'Column', idEstado },
    disabled: !canDragColumn
  });

  const palette = getPhasePalette(titulo);
  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
    '--col-head': palette.head,
    '--col-accent': palette.accent,
    '--col-body': palette.body,
    '--col-border': palette.border
  };

  const columnaClases = `${styles.column} ${isDragging ? styles.columnDragging : ''} ${isOverlay ? styles.columnOverlay : ''}`;

  const handleSaveRename = (e) => {
    if (e) e.preventDefault();
    const clean = draftTitle.trim();
    setIsEditingTitle(false);
    if (clean && clean !== titulo && onRenameColumn) {
      onRenameColumn(idEstado, clean);
    } else {
      setDraftTitle(titulo);
    }
  };

  return (
    <div ref={setNodeRef} style={style} className={columnaClases}>
      <div
        className={`${styles.header} ${canDragColumn ? styles.headerDraggable : ''}`}
        {...(canDragColumn ? attributes : {})}
        {...(canDragColumn ? listeners : {})}
      >
        {isEditingTitle ? (
          <form
            className={styles.inlineEditForm}
            onSubmit={handleSaveRename}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <input
              type="text"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setDraftTitle(titulo);
                  setIsEditingTitle(false);
                }
              }}
            />
            <button type="submit" className={styles.headerIconBtn} title="Guardar nombre">
              <Check size={15} />
            </button>
            <button
              type="button"
              className={styles.headerIconBtn}
              onClick={() => {
                setDraftTitle(titulo);
                setIsEditingTitle(false);
              }}
              title="Cancelar"
            >
              <X size={15} />
            </button>
          </form>
        ) : (
          <>
            <div className={styles.headerLeft}>
              <h3
                className={styles.titulo}
                title={titulo}
                onDoubleClick={() => {
                  if (canManageBoard && !isSystemArchived && onRenameColumn) {
                    setDraftTitle(titulo);
                    setIsEditingTitle(true);
                  }
                }}
              >
                {titulo}
              </h3>
              <span className={styles.contador}>{cantidad}</span>
            </div>

            {canManageBoard && !isSystemArchived && (
              <div className={styles.headerActions} onPointerDown={(e) => e.stopPropagation()}>
                <GripHorizontal size={14} style={{ opacity: 0.75, marginRight: '2px' }} />
                {onRenameColumn && (
                  <button
                    type="button"
                    className={styles.headerIconBtn}
                    onClick={(e) => {
                      e.stopPropagation();
                      setConfirmDelete(false);
                      setDraftTitle(titulo);
                      setIsEditingTitle(true);
                    }}
                    title="Renombrar columna"
                  >
                    <Edit2 size={13} />
                  </button>
                )}
                {onDeleteColumn && (
                  <button
                    type="button"
                    className={styles.headerIconBtn}
                    onClick={(e) => {
                      e.stopPropagation();
                      setConfirmDelete((v) => !v);
                    }}
                    title="Eliminar columna"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {confirmDelete && canManageBoard && !isSystemArchived && (
        <div className={styles.deleteConfirmBar}>
          <span>{cantidad > 0 ? `¿Eliminar y mover ${cantidad}?` : '¿Eliminar columna?'}</span>
          <div>
            <button
              type="button"
              onClick={() => {
                setConfirmDelete(false);
                onDeleteColumn(idEstado);
              }}
            >
              Eliminar
            </button>
            <button type="button" onClick={() => setConfirmDelete(false)}>
              No
            </button>
          </div>
        </div>
      )}

      <div className={styles.listaTarjetas}>
        <SortableContext items={proyectos.map((p) => p.id)} strategy={verticalListSortingStrategy}>
          {proyectos.map((proyecto) => (
            <KanbanCard
              key={proyecto.id}
              proyecto={proyecto}
              onClick={() => onCardClick && onCardClick(proyecto.id)}
            />
          ))}
        </SortableContext>
      </div>

      <div className={styles.columnFooter}>
        <button type="button" className={styles.botonAgregar} onClick={onAddProject}>
          <Plus size={15} />
          <span>Crear</span>
        </button>
        <button
          type="button"
          className={styles.botonBot}
          onClick={() => onBotClick(idEstado)}
          title="Crear con IA"
        >
          <Sparkles size={15} />
        </button>
      </div>
    </div>
  );
}
