import { useState, useEffect, useCallback, useMemo } from 'react';
import { Check, Plus, Pencil, Trash2, Calendar, X, AlignLeft } from 'lucide-react';
import { supabase } from '../../supabase';
import { useAuth } from '../../context/AuthContext';
import TopHeader from '../TopHeader/TopHeader';
import {
  fetchPendientes,
  createPendiente,
  updatePendiente,
  deletePendiente,
  dateInputToIso,
  isoToDateInput,
  getTaskVisualState,
  formatTaskDeadline,
  sortPendientes
} from '../../services/pendientesService';
import styles from './PendientesView.module.scss';

export default function PendientesView() {
  const { session } = useAuth();
  const userId = session?.user?.id;

  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('pendientes');

  const [newTitle, setNewTitle] = useState('');
  const [newDate, setNewDate] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [showDescInput, setShowDescInput] = useState(false);
  const [creating, setCreating] = useState(false);

  const [editingId, setEditingId] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editDate, setEditDate] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const loadTasks = useCallback(async () => {
    if (!userId) return;
    try {
      const data = await fetchPendientes(userId);
      setTasks(data);
      setError('');
    } catch (err) {
      if (err?.message?.includes('pendientes')) {
        setError('Falta crear la tabla "pendientes" en Supabase para activar este módulo.');
      } else {
        setError(err.message || 'No se pudieron cargar los pendientes.');
      }
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    let mounted = true;

    fetchPendientes(userId)
      .then((data) => {
        if (!mounted) return;
        setTasks(data);
        setError('');
      })
      .catch((err) => {
        if (!mounted) return;
        if (err?.message?.includes('pendientes')) {
          setError('Falta crear la tabla "pendientes" en Supabase para activar este módulo.');
        } else {
          setError(err.message || 'No se pudieron cargar los pendientes.');
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    const handleExternalChange = () => loadTasks();
    window.addEventListener('globals:pendientes-changed', handleExternalChange);
    window.addEventListener('globals:proyectos-changed', handleExternalChange);

    const channel = supabase
      .channel(`pendientes_user_${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'pendientes', filter: `user_id=eq.${userId}` },
        () => loadTasks()
      )
      .subscribe();

    return () => {
      mounted = false;
      window.removeEventListener('globals:pendientes-changed', handleExternalChange);
      window.removeEventListener('globals:proyectos-changed', handleExternalChange);
      supabase.removeChannel(channel);
    };
  }, [userId, loadTasks]);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newTitle.trim() || !userId || creating) return;

    setCreating(true);
    setError('');
    try {
      const created = await createPendiente({
        userId,
        titulo: newTitle,
        descripcion: newDesc,
        fechaLimite: dateInputToIso(newDate)
      });
      setTasks((prev) => sortPendientes([created, ...prev]));
      setNewTitle('');
      setNewDesc('');
      setNewDate('');
      setShowDescInput(false);
      window.dispatchEvent(new CustomEvent('globals:pendientes-changed'));
    } catch (err) {
      setError(err.message || 'No se pudo guardar el pendiente.');
    } finally {
      setCreating(false);
    }
  };

  const handleToggle = async (task) => {
    const nextDone = !task.completado;
    const optimistic = {
      ...task,
      completado: nextDone,
      completado_at: nextDone ? new Date().toISOString() : null
    };

    setTasks((prev) => sortPendientes(prev.map((t) => (t.id === task.id ? optimistic : t))));
    try {
      const updated = await updatePendiente(task.id, {
        completado: nextDone,
        completado_at: nextDone ? new Date().toISOString() : null
      });
      setTasks((prev) => sortPendientes(prev.map((t) => (t.id === task.id ? updated : t))));
      window.dispatchEvent(new CustomEvent('globals:pendientes-changed'));
    } catch (err) {
      setTasks((prev) => sortPendientes(prev.map((t) => (t.id === task.id ? task : t))));
      setError(err.message || 'No se pudo actualizar la tarea.');
    }
  };

  const startEdit = (task) => {
    setConfirmDeleteId(null);
    setEditingId(task.id);
    setEditTitle(task.titulo || '');
    setEditDesc(task.descripcion || '');
    setEditDate(isoToDateInput(task.fecha_limite));
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditTitle('');
    setEditDesc('');
    setEditDate('');
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingId || !editTitle.trim() || savingEdit) return;

    setSavingEdit(true);
    setError('');
    try {
      const updated = await updatePendiente(editingId, {
        titulo: editTitle.trim(),
        descripcion: editDesc.trim(),
        fecha_limite: dateInputToIso(editDate)
      });
      setTasks((prev) => sortPendientes(prev.map((t) => (t.id === editingId ? updated : t))));
      cancelEdit();
      window.dispatchEvent(new CustomEvent('globals:pendientes-changed'));
    } catch (err) {
      setError(err.message || 'No se pudo guardar los cambios.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (id) => {
    const prevTasks = tasks;
    setTasks((prev) => prev.filter((t) => t.id !== id));
    setConfirmDeleteId(null);
    try {
      await deletePendiente(id);
      window.dispatchEvent(new CustomEvent('globals:pendientes-changed'));
    } catch (err) {
      setTasks(prevTasks);
      setError(err.message || 'No se pudo eliminar la tarea.');
    }
  };

  const counts = useMemo(() => {
    const pending = tasks.filter((t) => !t.completado).length;
    const done = tasks.length - pending;
    return { pending, done, all: tasks.length };
  }, [tasks]);

  const visibleTasks = useMemo(() => {
    if (filter === 'pendientes') return tasks.filter((t) => !t.completado);
    if (filter === 'completadas') return tasks.filter((t) => t.completado);
    return tasks;
  }, [tasks, filter]);

  return (
    <div className={styles.page}>
      <TopHeader session={session} currentView="pendientes" />

      <main className={styles.main}>
        <header className={styles.header}>
          <h1>Pendientes</h1>
          <nav className={styles.tabs} aria-label="Filtrar pendientes">
            <button
              type="button"
              className={`${styles.tab} ${filter === 'pendientes' ? styles.activeTab : ''}`}
              onClick={() => setFilter('pendientes')}
            >
              Pendientes <span>{counts.pending}</span>
            </button>
            <button
              type="button"
              className={`${styles.tab} ${filter === 'completadas' ? styles.activeTab : ''}`}
              onClick={() => setFilter('completadas')}
            >
              Completadas <span>{counts.done}</span>
            </button>
            <button
              type="button"
              className={`${styles.tab} ${filter === 'todas' ? styles.activeTab : ''}`}
              onClick={() => setFilter('todas')}
            >
              Todas <span>{counts.all}</span>
            </button>
          </nav>
        </header>

        <form className={styles.composer} onSubmit={handleCreate}>
          <div className={styles.composerRow}>
            <input
              type="text"
              className={styles.titleInput}
              placeholder="Nueva tarea..."
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              disabled={creating}
            />

            <label className={styles.datePicker} title="Fecha límite">
              <Calendar size={15} />
              <input
                type="date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                disabled={creating}
                aria-label="Fecha límite"
              />
            </label>

            <button
              type="button"
              className={`${styles.noteToggle} ${showDescInput ? styles.activeNote : ''}`}
              onClick={() => setShowDescInput((v) => !v)}
              title="Agregar nota"
              aria-label="Agregar nota"
            >
              <AlignLeft size={16} />
            </button>

            <button
              type="submit"
              className={styles.addBtn}
              disabled={creating || !newTitle.trim()}
            >
              <Plus size={16} />
              <span>Agregar</span>
            </button>
          </div>

          {showDescInput && (
            <input
              type="text"
              className={styles.descInput}
              placeholder="Nota opcional..."
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              disabled={creating}
            />
          )}
        </form>

        {error && <p className={styles.errorMsg}>{error}</p>}

        {loading ? (
          <div className={styles.loadingState}>
            <div className={styles.spinner} />
          </div>
        ) : visibleTasks.length === 0 ? (
          <p className={styles.emptyState}>
            {filter === 'completadas'
              ? 'Sin tareas completadas.'
              : 'Sin pendientes.'}
          </p>
        ) : (
          <ul className={styles.list}>
            {visibleTasks.map((task) => {
              const visualState = getTaskVisualState(task);
              const deadlineLabel = formatTaskDeadline(task.fecha_limite, task.completado);
              const isEditing = editingId === task.id;
              const isConfirmingDel = confirmDeleteId === task.id;

              if (isEditing) {
                return (
                  <li key={task.id} className={`${styles.item} ${styles.editingItem}`}>
                    <form className={styles.editForm} onSubmit={handleSaveEdit}>
                      <input
                        type="text"
                        className={styles.editTitle}
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        autoFocus
                        required
                      />
                      <input
                        type="text"
                        className={styles.editDesc}
                        placeholder="Nota opcional..."
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                      />
                      <div className={styles.editFoot}>
                        <label className={styles.datePicker}>
                          <Calendar size={14} />
                          <input
                            type="date"
                            value={editDate}
                            onChange={(e) => setEditDate(e.target.value)}
                            aria-label="Fecha límite"
                          />
                        </label>
                        <div className={styles.editBtns}>
                          <button type="button" className={styles.btnCancel} onClick={cancelEdit}>
                            Cancelar
                          </button>
                          <button
                            type="submit"
                            className={styles.btnSave}
                            disabled={savingEdit || !editTitle.trim()}
                          >
                            Guardar
                          </button>
                        </div>
                      </div>
                    </form>
                  </li>
                );
              }

              return (
                <li key={task.id} className={`${styles.item} ${styles[visualState]}`}>
                  <button
                    type="button"
                    className={`${styles.checkBtn} ${task.completado ? styles.checked : ''}`}
                    onClick={() => handleToggle(task)}
                    aria-label={task.completado ? 'Marcar como pendiente' : 'Marcar como completada'}
                  >
                    {task.completado && <Check size={13} strokeWidth={2.6} />}
                  </button>

                  <div className={styles.body} onClick={() => handleToggle(task)}>
                    <span className={styles.title}>{task.titulo}</span>
                    {task.descripcion && <span className={styles.desc}>{task.descripcion}</span>}
                  </div>

                  {deadlineLabel && (
                    <span className={styles.deadline}>{deadlineLabel}</span>
                  )}

                  <div className={styles.actions}>
                    {isConfirmingDel ? (
                      <div className={styles.confirmRow}>
                        <button
                          type="button"
                          className={styles.confirmYes}
                          onClick={() => handleDelete(task.id)}
                        >
                          Eliminar
                        </button>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          onClick={() => setConfirmDeleteId(null)}
                          aria-label="Cancelar"
                        >
                          <X size={15} />
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          onClick={() => startEdit(task)}
                          aria-label="Editar"
                          title="Editar"
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          className={`${styles.iconBtn} ${styles.danger}`}
                          onClick={() => setConfirmDeleteId(task.id)}
                          aria-label="Eliminar"
                          title="Eliminar"
                        >
                          <Trash2 size={15} />
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </div>
  );
}
