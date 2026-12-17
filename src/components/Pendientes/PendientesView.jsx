import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Check,
  Plus,
  Pencil,
  Trash2,
  Calendar,
  X,
  AlignLeft,
  ImagePlus,
  User,
  ClipboardList,
  Mic,
  Square,
  Loader2
} from 'lucide-react';
import { supabase } from '../../supabase';
import { useAuth } from '../../context/AuthContext';
import { ROLES, isSuperAdmin, canUseDinamo, isDesignerRole } from '../../config/roles';
import { useVoiceRecognition } from '../../hooks/useVoiceRecognition';
import { sendDinamoMessage } from '../../services/ai/dinamoService';
import TopHeader from '../TopHeader/TopHeader';
import ImageLightbox from '../Common/ImageLightbox';
import LevantamientoEditorModal from '../Levantamientos/LevantamientoEditorModal';
import { getCloudinaryThumbUrl } from '../../services/mediaService';
import {
  fetchPendientes,
  fetchPendientesContext,
  createPendiente,
  updatePendiente,
  deletePendiente,
  dateInputToIso,
  isoToDateInput,
  getTaskVisualState,
  formatTaskDeadline,
  formatLevantamientoLabel,
  sortPendientes
} from '../../services/pendientesService';
import styles from './PendientesView.module.scss';

const isAudioAttachment = (item) =>
  item?.kind === 'audio' || String(item?.mime || '').startsWith('audio/');

export default function PendientesView() {
  const { session, profile } = useAuth();
  const userId = session?.user?.id;
  const canAssignResponsable = isSuperAdmin(profile?.rol);
  const canConvertLev = isSuperAdmin(profile?.rol) || profile?.rol === ROLES.LIDER_CREATIVO;
  const showVoiceDinamo = canUseDinamo(profile?.rol);

  const [tasks, setTasks] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [levantamientos, setLevantamientos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('pendientes');

  // Composer state (progressive disclosure: clean single bar by default)
  const [newTitle, setNewTitle] = useState('');
  const [newDate, setNewDate] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newResponsableId, setNewResponsableId] = useState('');
  const [newLevId, setNewLevId] = useState('');
  const [newImages, setNewImages] = useState([]); // [{ file, previewUrl }]
  const [showDescInput, setShowDescInput] = useState(false);
  const [showAssignRow, setShowAssignRow] = useState(false);
  const [showLevRow, setShowLevRow] = useState(false);
  const [creating, setCreating] = useState(false);
  const newFileInputRef = useRef(null);

  // Inline edit state
  const [editingId, setEditingId] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editResponsableId, setEditResponsableId] = useState('');
  const [editLevId, setEditLevId] = useState('');
  const [editImages, setEditImages] = useState([]);
  const [editNewImages, setEditNewImages] = useState([]); // [{ file, previewUrl }]
  const [editRemovedImages, setEditRemovedImages] = useState([]);
  const [savingEdit, setSavingEdit] = useState(false);
  const editFileInputRef = useRef(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [confirmToggleId, setConfirmToggleId] = useState(null);
  const [voiceProcessing, setVoiceProcessing] = useState(false);
  const [voiceFeedback, setVoiceFeedback] = useState(null); // { heard, reply, isError }
  const [lightboxImage, setLightboxImage] = useState(null);
  const [activeLevModal, setActiveLevModal] = useState(null);

  const loadTasks = useCallback(async () => {
    if (!userId) return;
    try {
      const data = await fetchPendientes(userId);
      setTasks(data);
      setError('');
    } catch (err) {
      if (err?.message?.includes('pendientes')) {
        setError('Falta ejecutar supabase_pendientes.sql en Supabase para activar este módulo.');
      } else {
        setError(err.message || 'No se pudieron cargar los pendientes.');
      }
    } finally {
      setLoading(false);
    }
  }, [userId]);

  const loadContext = useCallback(async () => {
    if (!userId) return;
    try {
      const ctx = await fetchPendientesContext({
        includeProfiles: canAssignResponsable,
        userId,
        canSeeAll: canAssignResponsable
      });
      setLevantamientos(ctx.levantamientos);
      if (canAssignResponsable) setProfiles(ctx.profiles);
    } catch {
      // Contexto opcional; no bloquea los pendientes
    }
  }, [userId, canAssignResponsable]);

  useEffect(() => {
    if (!userId) return;
    let mounted = true;

    Promise.all([
      fetchPendientes(userId),
      fetchPendientesContext({
        includeProfiles: canAssignResponsable,
        userId,
        canSeeAll: canAssignResponsable
      })
    ])
      .then(([data, ctx]) => {
        if (!mounted) return;
        setTasks(data);
        setLevantamientos(ctx.levantamientos);
        if (canAssignResponsable) setProfiles(ctx.profiles);
        setError('');
      })
      .catch((err) => {
        if (!mounted) return;
        if (err?.message?.includes('pendientes')) {
          setError('Falta ejecutar supabase_pendientes.sql en Supabase para activar este módulo.');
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
      .channel(`pendientes_live_${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'pendientes' },
        () => loadTasks()
      )
      .subscribe();

    return () => {
      mounted = false;
      window.removeEventListener('globals:pendientes-changed', handleExternalChange);
      window.removeEventListener('globals:proyectos-changed', handleExternalChange);
      supabase.removeChannel(channel);
    };
  }, [userId, canAssignResponsable, loadTasks]);

  const handleSelectNewImages = (e) => {
    const picked = Array.from(e.target?.files || []);
    if (e.target) e.target.value = '';
    if (picked.length === 0) return;

    const mapped = picked.slice(0, 6).map((file) => ({
      file,
      previewUrl: URL.createObjectURL(file)
    }));
    setNewImages((prev) => [...prev, ...mapped].slice(0, 6));
  };

  const removeNewImage = (idx) => {
    setNewImages((prev) => {
      const target = prev[idx];
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((_, i) => i !== idx);
    });
  };

  const handleSelectEditImages = (e) => {
    const picked = Array.from(e.target?.files || []);
    if (e.target) e.target.value = '';
    if (picked.length === 0) return;

    const mapped = picked.slice(0, 6).map((file) => ({
      file,
      previewUrl: URL.createObjectURL(file)
    }));
    setEditNewImages((prev) => [...prev, ...mapped].slice(0, 6));
  };

  const removeEditQueuedImage = (idx) => {
    setEditNewImages((prev) => {
      const target = prev[idx];
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((_, i) => i !== idx);
    });
  };

  const removeEditExistingImage = (img) => {
    const key = img.url || img.path;
    setEditImages((prev) => prev.filter((item) => (item.url || item.path) !== key));
    setEditRemovedImages((prev) => [...prev, img]);
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newTitle.trim() || !userId || creating) return;

    setCreating(true);
    setError('');
    try {
      const targetRespId = canAssignResponsable && newResponsableId ? newResponsableId : userId;
      const respProfile = profiles.find((p) => p.id === targetRespId);
      const respNombre = targetRespId === userId
        ? (profile?.nombre || '')
        : (respProfile?.nombre || respProfile?.email || '');

      const linkedLev = newLevId ? levantamientos.find((l) => String(l.id) === String(newLevId)) : null;

      const created = await createPendiente({
        userId,
        creadoPorNombre: profile?.nombre || '',
        responsableId: targetRespId,
        responsableNombre: respNombre,
        titulo: newTitle,
        descripcion: newDesc,
        fechaLimite: dateInputToIso(newDate),
        levantamientoId: linkedLev ? linkedLev.id : null,
        levantamientoLabel: linkedLev ? formatLevantamientoLabel(linkedLev) : '',
        imageFiles: newImages.map((i) => i.file)
      });

      newImages.forEach((i) => i.previewUrl && URL.revokeObjectURL(i.previewUrl));
      setTasks((prev) => sortPendientes([created, ...prev]));
      setNewTitle('');
      setNewDesc('');
      setNewDate('');
      setNewResponsableId('');
      setNewLevId('');
      setNewImages([]);
      setShowDescInput(false);
      setShowAssignRow(false);
      setShowLevRow(false);
      window.dispatchEvent(new CustomEvent('globals:pendientes-changed'));
    } catch (err) {
      setError(err.message || 'No se pudo guardar el pendiente.');
    } finally {
      setCreating(false);
    }
  };

  const handleVoiceTranscript = useCallback(async (spokenText, audioMeta = null) => {
    const clean = String(spokenText || '').trim();
    if (!clean) return;
    setVoiceProcessing(true);
    setVoiceFeedback({ heard: clean, reply: 'Dinamo procesando...', isError: false });
    try {
      const reply = await sendDinamoMessage(
        `[Contexto: el usuario está en la vista Pendientes dictando una orden sobre pendientes] ${clean}`,
        { voiceTranscript: clean, audioMeta }
      );
      setVoiceFeedback({ heard: clean, reply, isError: false });
      await loadTasks();
    } catch (err) {
      setVoiceFeedback({
        heard: clean,
        reply: err.message || 'No se pudo procesar la orden por voz.',
        isError: true
      });
    } finally {
      setVoiceProcessing(false);
    }
  }, [loadTasks]);

  const {
    isListening: voiceListening,
    transcript: voiceStatusText,
    error: voiceError,
    elapsedSeconds: voiceElapsed,
    startListening: startVoice,
    stopListening: stopVoice
  } = useVoiceRecognition(handleVoiceTranscript);

  const formattedVoiceElapsed = `${String(Math.floor(voiceElapsed / 60)).padStart(2, '0')}:${String(voiceElapsed % 60).padStart(2, '0')}`;

  const handleToggle = async (task) => {
    setConfirmToggleId(null);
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
    if (!task || task.user_id !== userId) return;
    setConfirmDeleteId(null);
    setEditingId(task.id);
    setEditTitle(task.titulo || '');
    setEditDesc(task.descripcion || '');
    setEditDate(isoToDateInput(task.fecha_limite));
    setEditResponsableId(task.responsable_id || task.user_id || '');
    setEditLevId(task.levantamiento_id || '');
    setEditImages(Array.isArray(task.imagenes) ? task.imagenes : []);
    setEditNewImages([]);
    setEditRemovedImages([]);
  };

  const cancelEdit = () => {
    editNewImages.forEach((i) => i.previewUrl && URL.revokeObjectURL(i.previewUrl));
    setEditingId(null);
    setEditTitle('');
    setEditDesc('');
    setEditDate('');
    setEditResponsableId('');
    setEditLevId('');
    setEditImages([]);
    setEditNewImages([]);
    setEditRemovedImages([]);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingId || !editTitle.trim() || savingEdit) return;

    setSavingEdit(true);
    setError('');
    try {
      const updates = {
        titulo: editTitle.trim(),
        descripcion: editDesc.trim(),
        fecha_limite: dateInputToIso(editDate),
        imagenes: editImages
      };

      if (canAssignResponsable) {
        const targetRespId = editResponsableId || userId;
        const respProfile = profiles.find((p) => p.id === targetRespId);
        updates.responsable_id = targetRespId;
        updates.responsable_nombre =
          targetRespId === userId
            ? (profile?.nombre || '')
            : (respProfile?.nombre || respProfile?.email || '');
      }

      if (editLevId) {
        const linkedLev = levantamientos.find((l) => String(l.id) === String(editLevId));
        updates.levantamiento_id = editLevId;
        if (linkedLev) updates.levantamiento_label = formatLevantamientoLabel(linkedLev);
      } else {
        updates.levantamiento_id = null;
        updates.levantamiento_label = '';
      }

      const updated = await updatePendiente(editingId, updates, {
        newFiles: editNewImages.map((i) => i.file),
        removedImages: editRemovedImages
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

  const handleDelete = async (task) => {
    const prevTasks = tasks;
    setTasks((prev) => prev.filter((t) => t.id !== task.id));
    setConfirmDeleteId(null);
    try {
      await deletePendiente(task);
      window.dispatchEvent(new CustomEvent('globals:pendientes-changed'));
    } catch (err) {
      setTasks(prevTasks);
      setError(err.message || 'No se pudo eliminar la tarea.');
    }
  };

  const handleOpenLevantamiento = async (e, levId) => {
    e.stopPropagation();
    if (!levId) return;
    const found = levantamientos.find((l) => String(l.id) === String(levId));
    if (found) {
      setActiveLevModal(found);
      return;
    }
    try {
      const { data } = await supabase
        .from('levantamientos')
        .select('*')
        .eq('id', levId)
        .single();
      if (data) setActiveLevModal(data);
    } catch {
      setError('No se pudo abrir el levantamiento vinculado.');
    }
  };

  const myTasks = useMemo(
    () => tasks.filter((t) => t.user_id === userId || t.responsable_id === userId),
    [tasks, userId]
  );

  const delegatedTasks = useMemo(
    () => tasks.filter((t) => !t.completado && t.user_id === userId && t.responsable_id && t.responsable_id !== userId),
    [tasks, userId]
  );

  const counts = useMemo(() => {
    const pending = myTasks.filter((t) => !t.completado).length;
    const done = myTasks.length - pending;
    return { pending, done, all: myTasks.length, delegated: delegatedTasks.length };
  }, [myTasks, delegatedTasks]);

  const visibleTasks = useMemo(() => {
    if (filter === 'delegados') return delegatedTasks;
    if (filter === 'pendientes') return myTasks.filter((t) => !t.completado);
    if (filter === 'completadas') return myTasks.filter((t) => t.completado);
    return myTasks;
  }, [myTasks, delegatedTasks, filter]);

  const disenadores = useMemo(
    () => profiles.filter((p) => isDesignerRole(p.rol)),
    [profiles]
  );

  const showSecondarySelects = (canAssignResponsable && showAssignRow) || showLevRow;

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
            {canAssignResponsable && (
              <button
                type="button"
                className={`${styles.tab} ${filter === 'delegados' ? styles.activeTab : ''}`}
                onClick={() => setFilter('delegados')}
              >
                Delegados <span>{counts.delegated}</span>
              </button>
            )}
          </nav>
        </header>

        <form className={styles.composer} onSubmit={handleCreate}>
          <div className={styles.composerRow}>
            <input
              type="text"
              className={styles.titleInput}
              data-title-input="true"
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

            <input
              ref={newFileInputRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={handleSelectNewImages}
            />
            <button
              type="button"
              className={`${styles.toolToggle} ${newImages.length > 0 ? styles.activeTool : ''}`}
              onClick={() => newFileInputRef.current?.click()}
              title="Adjuntar imagen"
              aria-label="Adjuntar imagen"
              disabled={creating}
            >
              <ImagePlus size={16} />
              {newImages.length > 0 && <span className={styles.toolDot}>{newImages.length}</span>}
            </button>

            <button
              type="button"
              className={`${styles.toolToggle} ${showLevRow || newLevId ? styles.activeTool : ''}`}
              onClick={() => setShowLevRow((v) => !v)}
              title="Vincular levantamiento"
              aria-label="Vincular levantamiento"
              disabled={creating}
            >
              <ClipboardList size={16} />
            </button>

            {canAssignResponsable && (
              <button
                type="button"
                className={`${styles.toolToggle} ${showAssignRow || newResponsableId ? styles.activeTool : ''}`}
                onClick={() => setShowAssignRow((v) => !v)}
                title="Asignar responsable"
                aria-label="Asignar responsable"
                disabled={creating}
              >
                <User size={16} />
              </button>
            )}

            <button
              type="button"
              className={`${styles.toolToggle} ${showDescInput ? styles.activeTool : ''}`}
              onClick={() => setShowDescInput((v) => !v)}
              title="Agregar nota"
              aria-label="Agregar nota"
              disabled={creating}
            >
              <AlignLeft size={16} />
            </button>

            {showVoiceDinamo && (
              <button
                type="button"
                className={`${styles.voiceBtn} ${voiceListening ? styles.voiceRecording : ''}`}
                onClick={() => {
                  setVoiceFeedback(null);
                  if (voiceListening) stopVoice(false);
                  else startVoice();
                }}
                disabled={creating || voiceProcessing}
                title={voiceListening ? 'Detener y enviar a Dinamo' : 'Dictar pendiente con Dinamo'}
                aria-label={voiceListening ? 'Detener grabación' : 'Dictar pendiente con Dinamo'}
              >
                {voiceProcessing ? (
                  <Loader2 size={16} className={styles.spin} />
                ) : voiceListening ? (
                  <Square size={14} fill="currentColor" />
                ) : (
                  <Mic size={16} />
                )}
              </button>
            )}

            <button
              type="submit"
              className={styles.addBtn}
              disabled={creating || !newTitle.trim()}
            >
              <Plus size={16} />
              <span>{creating ? 'Guardando...' : 'Agregar'}</span>
            </button>
          </div>

          {showVoiceDinamo && (voiceListening || voiceProcessing || voiceFeedback || voiceError) && (
            <div className={styles.voiceBanner}>
              {voiceListening ? (
                <div className={styles.voiceBannerRow}>
                  <span className={styles.voiceRecDot} />
                  <span>Escuchando ({formattedVoiceElapsed})... dicta la tarea y toca detener al terminar.</span>
                  <button type="button" className={styles.voiceCancelBtn} onClick={() => stopVoice(true)}>
                    Cancelar
                  </button>
                </div>
              ) : voiceError ? (
                <div className={styles.voiceBannerRow}>
                  <span className={styles.voiceErrText}>{voiceError}</span>
                </div>
              ) : voiceProcessing ? (
                <div className={styles.voiceBannerRow}>
                  <Loader2 size={14} className={styles.spin} />
                  <span>{voiceFeedback?.heard ? `“${voiceFeedback.heard}” — procesando con Dinamo...` : voiceStatusText || 'Transcribiendo...'}</span>
                </div>
              ) : voiceFeedback ? (
                <div className={styles.voiceBannerRow}>
                  <div className={styles.voiceFeedbackText}>
                    <strong>{voiceFeedback.reply.replace(/\*\*/g, '')}</strong>
                    {voiceFeedback.heard && <span>Escuchado: &ldquo;{voiceFeedback.heard}&rdquo;</span>}
                  </div>
                  <button
                    type="button"
                    className={styles.iconBtn}
                    onClick={() => setVoiceFeedback(null)}
                    aria-label="Cerrar aviso"
                  >
                    <X size={14} />
                  </button>
                </div>
              ) : null}
            </div>
          )}

          {showSecondarySelects && (
            <div className={styles.extrasRow}>
              {canAssignResponsable && showAssignRow && (
                <label className={styles.inlineSelect}>
                  <User size={14} />
                  <select
                    value={newResponsableId}
                    onChange={(e) => setNewResponsableId(e.target.value)}
                    disabled={creating}
                    aria-label="Responsable"
                  >
                    <option value="">Para mí ({profile?.nombre || 'Yo'})</option>
                    {profiles
                      .filter((p) => p.id !== userId)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nombre || p.email}
                        </option>
                      ))}
                  </select>
                </label>
              )}

              {showLevRow && (
                <label className={styles.inlineSelect}>
                  <ClipboardList size={14} />
                  <select
                    value={newLevId}
                    onChange={(e) => setNewLevId(e.target.value)}
                    disabled={creating}
                    aria-label="Levantamiento"
                  >
                    <option value="">Sin levantamiento</option>
                    {levantamientos.map((lev) => (
                      <option key={lev.id} value={lev.id}>
                        {formatLevantamientoLabel(lev)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}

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

          {newImages.length > 0 && (
            <div className={styles.previewStrip}>
              {newImages.map((img, idx) => (
                <div key={img.previewUrl} className={styles.previewItem}>
                  <img src={img.previewUrl} alt="Vista previa" />
                  <button
                    type="button"
                    className={styles.previewRemove}
                    onClick={() => removeNewImage(idx)}
                    aria-label="Quitar imagen"
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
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
              : filter === 'delegados'
                ? 'Sin pendientes delegados.'
                : 'Sin pendientes.'}
          </p>
        ) : (
          <ul className={styles.list}>
            {visibleTasks.map((task) => {
              const visualState = getTaskVisualState(task);
              const deadlineLabel = formatTaskDeadline(task.fecha_limite, task.completado);
              const isEditing = editingId === task.id;
              const isConfirmingDel = confirmDeleteId === task.id;
              const isConfirmingToggle = confirmToggleId === task.id;
              const rawMedia = Array.isArray(task.imagenes) ? task.imagenes : [];
              const images = rawMedia.filter((m) => !isAudioAttachment(m));
              const audios = rawMedia.filter((m) => isAudioAttachment(m));
              const showAssignee =
                Boolean(task.responsable_nombre) &&
                (task.responsable_id !== userId || filter === 'delegados');
              const showCreator =
                Boolean(task.creado_por_nombre) &&
                task.user_id !== userId &&
                task.responsable_id === userId;
              const isCreator = task.user_id === userId;
              const hasMetaLine = showAssignee || showCreator || Boolean(task.levantamiento_id);

              if (isEditing) {
                return (
                  <li key={task.id} className={`${styles.item} ${styles.editingItem}`}>
                    <form className={styles.editForm} onSubmit={handleSaveEdit}>
                      <input
                        type="text"
                        className={styles.editTitle}
                        data-title-input="true"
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

                      <div className={styles.editExtras}>
                        {canAssignResponsable && isCreator && (
                          <label className={styles.inlineSelect}>
                            <User size={14} />
                            <select
                              value={editResponsableId}
                              onChange={(e) => setEditResponsableId(e.target.value)}
                              aria-label="Responsable"
                            >
                              <option value={userId}>Para mí ({profile?.nombre || 'Yo'})</option>
                              {profiles
                                .filter((p) => p.id !== userId)
                                .map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.nombre || p.email}
                                  </option>
                                ))}
                            </select>
                          </label>
                        )}

                        <label className={styles.inlineSelect}>
                          <ClipboardList size={14} />
                          <select
                            value={editLevId}
                            onChange={(e) => setEditLevId(e.target.value)}
                            aria-label="Levantamiento"
                          >
                            <option value="">Sin levantamiento</option>
                            {levantamientos.map((lev) => (
                              <option key={lev.id} value={lev.id}>
                                {formatLevantamientoLabel(lev)}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      {(editImages.length > 0 || editNewImages.length > 0) && (() => {
                        const editPhotos = editImages.filter((m) => !isAudioAttachment(m));
                        const editAudios = editImages.filter((m) => isAudioAttachment(m));
                        return (
                          <>
                            {editAudios.length > 0 && (
                              <div className={styles.audioRow}>
                                {editAudios.map((aud, idx) => (
                                  <div key={aud.url || aud.path || idx} className={styles.editAudioItem}>
                                    <audio
                                      controls
                                      preload="metadata"
                                      src={aud.url || aud.path}
                                      className={styles.audioPlayer}
                                    />
                                    <button
                                      type="button"
                                      className={styles.iconBtn}
                                      onClick={() => removeEditExistingImage(aud)}
                                      aria-label="Eliminar audio"
                                      title="Eliminar audio"
                                    >
                                      <X size={14} />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                            {(editPhotos.length > 0 || editNewImages.length > 0) && (
                              <div className={styles.previewStrip}>
                                {editPhotos.map((img) => (
                                  <div key={img.url || img.path} className={styles.previewItem}>
                                    <img src={getCloudinaryThumbUrl(img.url || img.path, 160)} alt={img.nombre || 'Imagen'} />
                                    <button
                                      type="button"
                                      className={styles.previewRemove}
                                      onClick={() => removeEditExistingImage(img)}
                                      aria-label="Eliminar imagen"
                                    >
                                      <X size={12} />
                                    </button>
                                  </div>
                                ))}
                                {editNewImages.map((img, idx) => (
                                  <div key={img.previewUrl} className={styles.previewItem}>
                                    <img src={img.previewUrl} alt="Nueva imagen" />
                                    <button
                                      type="button"
                                      className={styles.previewRemove}
                                      onClick={() => removeEditQueuedImage(idx)}
                                      aria-label="Quitar imagen"
                                    >
                                      <X size={12} />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </>
                        );
                      })()}

                      <div className={styles.editFoot}>
                        <div className={styles.editLeftControls}>
                          <label className={styles.datePicker}>
                            <Calendar size={14} />
                            <input
                              type="date"
                              value={editDate}
                              onChange={(e) => setEditDate(e.target.value)}
                              aria-label="Fecha límite"
                            />
                          </label>

                          <input
                            ref={editFileInputRef}
                            type="file"
                            accept="image/*"
                            multiple
                            hidden
                            onChange={handleSelectEditImages}
                          />
                          <button
                            type="button"
                            className={styles.editPhotoBtn}
                            onClick={() => editFileInputRef.current?.click()}
                          >
                            <ImagePlus size={14} />
                            <span>Imagen</span>
                          </button>
                        </div>

                        <div className={styles.editBtns}>
                          <button type="button" className={styles.btnCancel} onClick={cancelEdit}>
                            Cancelar
                          </button>
                          <button
                            type="submit"
                            className={styles.btnSave}
                            disabled={savingEdit || !editTitle.trim()}
                          >
                            {savingEdit ? 'Guardando...' : 'Guardar'}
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
                    onClick={() => {
                      setConfirmDeleteId(null);
                      setConfirmToggleId((prev) => (prev === task.id ? null : task.id));
                    }}
                    aria-label={task.completado ? 'Reabrir pendiente' : 'Marcar como completado'}
                  >
                    {task.completado && <Check size={13} strokeWidth={2.6} />}
                  </button>

                  <div className={styles.body}>
                    <span className={styles.title}>{task.titulo}</span>
                    {task.descripcion && <span className={styles.desc}>{task.descripcion}</span>}

                    {isConfirmingToggle && (
                      <div className={styles.toggleConfirmBar}>
                        <span>{task.completado ? '¿Marcar de nuevo como pendiente?' : '¿Confirmar que esta tarea está lista?'}</span>
                        <button
                          type="button"
                          className={styles.toggleConfirmYes}
                          onClick={() => handleToggle(task)}
                        >
                          Confirmar
                        </button>
                        <button
                          type="button"
                          className={styles.toggleConfirmNo}
                          onClick={() => setConfirmToggleId(null)}
                        >
                          Cancelar
                        </button>
                      </div>
                    )}

                    {hasMetaLine && (
                      <div className={styles.metaLine}>
                        {showAssignee && (
                          <span className={styles.metaText}>
                            <User size={12} />
                            {task.responsable_nombre}
                          </span>
                        )}
                        {showCreator && (
                          <span className={styles.metaText}>
                            De {task.creado_por_nombre}
                          </span>
                        )}
                        {task.levantamiento_id && (
                          <button
                            type="button"
                            className={styles.levLink}
                            onClick={(e) => handleOpenLevantamiento(e, task.levantamiento_id)}
                            title="Abrir levantamiento vinculado"
                          >
                            <ClipboardList size={12} />
                            <span>{task.levantamiento_label || 'Ver levantamiento'}</span>
                          </button>
                        )}
                      </div>
                    )}

                    {audios.length > 0 && (
                      <div className={styles.audioRow} onClick={(e) => e.stopPropagation()}>
                        {audios.map((aud, idx) => (
                          <audio
                            key={aud.url || aud.path || idx}
                            controls
                            preload="metadata"
                            src={aud.url || aud.path}
                            className={styles.audioPlayer}
                          />
                        ))}
                      </div>
                    )}

                    {images.length > 0 && (
                      <div className={styles.thumbRow} onClick={(e) => e.stopPropagation()}>
                        {images.map((img, idx) => {
                          const fullUrl = img.url || img.path;
                          return (
                            <button
                              key={fullUrl || idx}
                              type="button"
                              className={styles.thumbBtn}
                              onClick={() => setLightboxImage({ url: fullUrl, name: img.nombre || task.titulo })}
                              title="Ver imagen"
                            >
                              <img
                                src={getCloudinaryThumbUrl(fullUrl, 180)}
                                alt={img.nombre || 'Adjunto'}
                                loading="lazy"
                              />
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {deadlineLabel && (
                    <span className={styles.deadline}>{deadlineLabel}</span>
                  )}

                  {isCreator && (
                    <div className={styles.actions}>
                      {isConfirmingDel ? (
                        <div className={styles.confirmRow}>
                          <button
                            type="button"
                            className={styles.confirmYes}
                            onClick={() => handleDelete(task)}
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
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </main>

      {lightboxImage && (
        <ImageLightbox
          src={lightboxImage.url}
          alt={lightboxImage.name}
          downloadName={lightboxImage.name}
          onClose={() => setLightboxImage(null)}
        />
      )}

      {activeLevModal && (
        <LevantamientoEditorModal
          session={session}
          profile={profile}
          initialLev={activeLevModal}
          empleados={profiles}
          disenadores={disenadores}
          canConvert={canConvertLev}
          canDelete={false}
          isAdmin={canAssignResponsable}
          onClose={() => setActiveLevModal(null)}
          onSaved={() => {
            setActiveLevModal(null);
            loadContext();
          }}
        />
      )}
    </div>
  );
}
