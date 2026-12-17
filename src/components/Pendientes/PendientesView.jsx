import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Check,
  Plus,
  Pencil,
  Trash2,
  Calendar,
  X,
  ImagePlus,
  Camera,
  User,
  ClipboardList,
  Mic,
  Square,
  Loader2,
  RotateCcw,
  CheckCircle2
} from 'lucide-react';
import { supabase } from '../../supabase';
import { useAuth } from '../../context/AuthContext';
import { ROLES, isSuperAdmin, isDesignerRole, canCreateLevantamientos } from '../../config/roles';
import { useVoiceRecognition } from '../../hooks/useVoiceRecognition';
import { apiFetch } from '../../services/api';
import TopHeader from '../TopHeader/TopHeader';
import ImageLightbox from '../Common/ImageLightbox';
import CameraCaptureModal from '../Common/CameraCaptureModal';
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

function isLevantamientoTask(task) {
  if (!task || task.completado || task.levantamiento_id) return false;
  return /\blevantamiento\b/i.test(`${task.titulo || ''} ${task.descripcion || ''}`);
}

function buildPrefillFromPendiente(task, fallbackUserId = '', fallbackUserName = '') {
  if (!task) return null;
  const cleanedTitle = String(task.titulo || '')
    .replace(/^(?:hacer|ir\s+a\s+hacer|realizar)?\s*levantamiento\s*(?:t[eé]cnico)?\s*(?:en|de|para)?\s*[:\-–—]?\s*/i, '')
    .trim();
  const parts = cleanedTitle
    .split(/\s*[·|]\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    cliente_empresa: parts[0] || '',
    tipo_trabajo: parts.slice(1).join(' · '),
    fecha_limite: task.fecha_limite || null,
    responsable_id: task.responsable_id || fallbackUserId || '',
    responsable_nombre: task.responsable_nombre || fallbackUserName || ''
  };
}

function getCaracasDateInput(offsetDays = 0) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date(Date.now() + offsetDays * 86400000));
}

export default function PendientesView() {
  const { session, profile } = useAuth();
  const userId = session?.user?.id;
  const canAssignResponsable = isSuperAdmin(profile?.rol);
  const canConvertLev = isSuperAdmin(profile?.rol) || profile?.rol === ROLES.LIDER_CREATIVO;
  const canCreateLev = canCreateLevantamientos(profile?.rol);

  const [tasks, setTasks] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [levantamientos, setLevantamientos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('pendientes');

  // Modal de creación manual
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDate, setNewDate] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newResponsableId, setNewResponsableId] = useState('');
  const [newLevId, setNewLevId] = useState('');
  const [newImages, setNewImages] = useState([]); // [{ file, previewUrl }]
  const [creating, setCreating] = useState(false);
  const newFileInputRef = useRef(null);

  // Flujo dedicado de creación por voz
  const [voiceProcessing, setVoiceProcessing] = useState(false);
  const [voiceDraft, setVoiceDraft] = useState(null);
  const [savingVoiceDraft, setSavingVoiceDraft] = useState(false);
  const [voiceToast, setVoiceToast] = useState('');
  const voiceFileInputRef = useRef(null);
  const voiceToastTimerRef = useRef(null);

  // Edición inline de tarjeta existente
  const [editingId, setEditingId] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editResponsableId, setEditResponsableId] = useState('');
  const [editLevId, setEditLevId] = useState('');
  const [editImages, setEditImages] = useState([]);
  const [editNewImages, setEditNewImages] = useState([]);
  const [editRemovedImages, setEditRemovedImages] = useState([]);
  const [savingEdit, setSavingEdit] = useState(false);
  const editFileInputRef = useRef(null);

  // Fotos directas sobre tarjetas ya creadas
  const [uploadingTaskPhotoId, setUploadingTaskPhotoId] = useState(null);
  const cardFileInputRef = useRef(null);
  const cardPhotoTargetRef = useRef(null);

  // Cámara compartida ({ mode: 'create' | 'voice' | 'edit' | 'task', task? })
  const [cameraTarget, setCameraTarget] = useState(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [confirmToggleId, setConfirmToggleId] = useState(null);
  const [lightboxImage, setLightboxImage] = useState(null);
  const [activeLevModal, setActiveLevModal] = useState(null);
  const [levFromPendienteTask, setLevFromPendienteTask] = useState(null);

  const showTimedToast = useCallback((msg) => {
    clearTimeout(voiceToastTimerRef.current);
    setVoiceToast(msg);
    voiceToastTimerRef.current = setTimeout(() => setVoiceToast(''), 4200);
  }, []);

  useEffect(() => {
    return () => clearTimeout(voiceToastTimerRef.current);
  }, []);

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

  // --- Creación manual (Modal + Nuevo) ---
  const resetCreateModal = () => {
    newImages.forEach((i) => i.previewUrl && URL.revokeObjectURL(i.previewUrl));
    setShowCreateModal(false);
    setNewTitle('');
    setNewDesc('');
    setNewDate('');
    setNewResponsableId('');
    setNewLevId('');
    setNewImages([]);
  };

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

  const addCreateCameraFile = (file) => {
    if (!file) return;
    setNewImages((prev) => [...prev, { file, previewUrl: URL.createObjectURL(file) }].slice(0, 6));
  };

  const removeNewImage = (idx) => {
    setNewImages((prev) => {
      const target = prev[idx];
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((_, i) => i !== idx);
    });
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newTitle.trim() || !userId || creating) return;

    setCreating(true);
    setError('');
    try {
      const targetRespId = canAssignResponsable && newResponsableId ? newResponsableId : userId;
      const respProfile = profiles.find((p) => p.id === targetRespId);
      const respNombre =
        targetRespId === userId
          ? profile?.nombre || ''
          : respProfile?.nombre || respProfile?.email || '';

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

      setTasks((prev) => sortPendientes([created, ...prev]));
      resetCreateModal();
      window.dispatchEvent(new CustomEvent('globals:pendientes-changed'));
    } catch (err) {
      setError(err.message || 'No se pudo guardar el pendiente.');
    } finally {
      setCreating(false);
    }
  };

  // --- Creación dedicada por Voz ---
  const discardVoiceDraft = () => {
    setVoiceDraft((prev) => {
      if (prev?.images) {
        prev.images.forEach((img) => img.previewUrl && URL.revokeObjectURL(img.previewUrl));
      }
      return null;
    });
  };

  const handleVoiceTranscript = useCallback(
    async (spokenText, audioMeta = null) => {
      const clean = String(spokenText || '').trim();
      if (!clean || !userId) return;

      setVoiceProcessing(true);
      setError('');
      setVoiceToast('');

      let parsed;
      try {
        parsed = await apiFetch('/api/ai/parse-pendiente', {
          method: 'POST',
          timeoutMs: 25000,
          body: JSON.stringify({ transcript: clean })
        });
      } catch {
        parsed = null;
      }

      const titulo =
        String(parsed?.titulo || '').trim() ||
        (clean.length > 72 ? `${clean.slice(0, 69).trim()}...` : clean);
      const nota = String(parsed?.nota || '').trim() || clean;
      const fechaLimite = parsed?.fecha_limite || null;
      const respId = canAssignResponsable && parsed?.responsable_id ? parsed.responsable_id : '';
      const respNombre = canAssignResponsable && parsed?.responsable_nombre ? parsed.responsable_nombre : '';

      if (fechaLimite) {
        try {
          const targetRespId = respId || userId;
          const finalRespName =
            targetRespId === userId
              ? profile?.nombre || ''
              : respNombre || profiles.find((p) => p.id === targetRespId)?.nombre || '';

          const created = await createPendiente({
            userId,
            creadoPorNombre: profile?.nombre || '',
            responsableId: targetRespId,
            responsableNombre: finalRespName,
            titulo,
            descripcion: nota,
            fechaLimite: dateInputToIso(fechaLimite),
            audioMeta
          });

          setTasks((prev) => sortPendientes([created, ...prev]));
          window.dispatchEvent(new CustomEvent('globals:pendientes-changed'));
          showTimedToast(
            `Pendiente creado${finalRespName && targetRespId !== userId ? ` para ${finalRespName}` : ''}.`
          );
        } catch (err) {
          setError(err.message || 'No se pudo guardar el pendiente dictado.');
        } finally {
          setVoiceProcessing(false);
        }
        return;
      }

      // No se especificó fecha: preguntar si necesita fecha y permitir ajustar nota o responsable
      setVoiceDraft({
        titulo,
        nota,
        fecha: '',
        responsableId: respId,
        images: [],
        audioMeta,
        transcript: clean
      });
      setVoiceProcessing(false);
    },
    [userId, canAssignResponsable, profile, profiles, showTimedToast]
  );

  const handleSaveVoiceDraft = async (e) => {
    if (e) e.preventDefault();
    if (!voiceDraft || !voiceDraft.titulo.trim() || !userId || savingVoiceDraft) return;

    setSavingVoiceDraft(true);
    setError('');
    try {
      const targetRespId = canAssignResponsable && voiceDraft.responsableId ? voiceDraft.responsableId : userId;
      const respProfile = profiles.find((p) => p.id === targetRespId);
      const respNombre =
        targetRespId === userId
          ? profile?.nombre || ''
          : respProfile?.nombre || respProfile?.email || '';

      const created = await createPendiente({
        userId,
        creadoPorNombre: profile?.nombre || '',
        responsableId: targetRespId,
        responsableNombre: respNombre,
        titulo: voiceDraft.titulo,
        descripcion: voiceDraft.nota,
        fechaLimite: dateInputToIso(voiceDraft.fecha),
        imageFiles: (voiceDraft.images || []).map((i) => i.file),
        audioMeta: voiceDraft.audioMeta || null
      });

      setTasks((prev) => sortPendientes([created, ...prev]));
      discardVoiceDraft();
      window.dispatchEvent(new CustomEvent('globals:pendientes-changed'));
      showTimedToast(
        `Pendiente guardado${respNombre && targetRespId !== userId ? ` para ${respNombre}` : ''}.`
      );
    } catch (err) {
      setError(err.message || 'No se pudo guardar el pendiente.');
    } finally {
      setSavingVoiceDraft(false);
    }
  };

  const handleSelectVoiceImages = (e) => {
    const picked = Array.from(e.target?.files || []);
    if (e.target) e.target.value = '';
    if (picked.length === 0) return;

    setVoiceDraft((prev) => {
      if (!prev) return prev;
      const mapped = picked.slice(0, 6).map((file) => ({
        file,
        previewUrl: URL.createObjectURL(file)
      }));
      return { ...prev, images: [...(prev.images || []), ...mapped].slice(0, 6) };
    });
  };

  const addVoiceCameraFile = (file) => {
    if (!file) return;
    setVoiceDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        images: [...(prev.images || []), { file, previewUrl: URL.createObjectURL(file) }].slice(0, 6)
      };
    });
  };

  const removeVoiceImage = (idx) => {
    setVoiceDraft((prev) => {
      if (!prev) return prev;
      const target = prev.images?.[idx];
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return { ...prev, images: (prev.images || []).filter((_, i) => i !== idx) };
    });
  };

  const {
    isListening: voiceListening,
    error: voiceError,
    elapsedSeconds: voiceElapsed,
    startListening: startVoice,
    stopListening: stopVoice
  } = useVoiceRecognition(handleVoiceTranscript);

  const formattedVoiceElapsed = `${String(Math.floor(voiceElapsed / 60)).padStart(2, '0')}:${String(
    voiceElapsed % 60
  ).padStart(2, '0')}`;

  // --- Fotos directas en tarjeta creada ---
  const handleQuickAttachPhotos = async (task, files = []) => {
    if (!task?.id || !files.length) return;
    setUploadingTaskPhotoId(task.id);
    setError('');
    try {
      const updated = await updatePendiente(
        task.id,
        { imagenes: Array.isArray(task.imagenes) ? task.imagenes : [] },
        { newFiles: files }
      );
      setTasks((prev) => sortPendientes(prev.map((t) => (t.id === task.id ? updated : t))));
      window.dispatchEvent(new CustomEvent('globals:pendientes-changed'));
    } catch (err) {
      setError(err.message || 'No se pudieron subir las fotos.');
    } finally {
      setUploadingTaskPhotoId(null);
    }
  };

  const handleCardFileChange = async (e) => {
    const picked = Array.from(e.target?.files || []);
    if (e.target) e.target.value = '';
    const targetTask = cardPhotoTargetRef.current;
    cardPhotoTargetRef.current = null;
    if (!targetTask || picked.length === 0) return;
    await handleQuickAttachPhotos(targetTask, picked.slice(0, 6));
  };

  // --- Completar / Reabrir / Editar / Eliminar ---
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

  const startEdit = (task) => {
    if (!task || task.user_id !== userId) return;
    setConfirmDeleteId(null);
    setConfirmToggleId(null);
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
            ? profile?.nombre || ''
            : respProfile?.nombre || respProfile?.email || '';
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
    () =>
      tasks.filter(
        (t) => !t.completado && t.user_id === userId && t.responsable_id && t.responsable_id !== userId
      ),
    [tasks, userId]
  );

  const counts = useMemo(() => {
    const pending = myTasks.filter((t) => !t.completado).length;
    const done = myTasks.length - pending;
    return { pending, done, delegated: delegatedTasks.length };
  }, [myTasks, delegatedTasks]);

  const visibleTasks = useMemo(() => {
    if (filter === 'delegados') return delegatedTasks;
    if (filter === 'completadas') return myTasks.filter((t) => t.completado);
    return myTasks.filter((t) => !t.completado);
  }, [myTasks, delegatedTasks, filter]);

  const disenadores = useMemo(
    () => profiles.filter((p) => isDesignerRole(p.rol)),
    [profiles]
  );

  const todayCaracas = getCaracasDateInput(0);
  const tomorrowCaracas = getCaracasDateInput(1);

  return (
    <div className={styles.page}>
      <TopHeader session={session} currentView="pendientes" />

      <main className={styles.main}>
        <header className={styles.header}>
          <div className={styles.topBar}>
            <h1>Pendientes</h1>

            <div className={styles.headerActions}>
              <button
                type="button"
                className={`${styles.micActionBtn} ${voiceListening ? styles.voiceRecording : ''}`}
                onClick={() => {
                  setError('');
                  if (voiceListening) stopVoice(false);
                  else startVoice();
                }}
                disabled={voiceProcessing}
                title={voiceListening ? 'Detener y crear pendiente' : 'Dictar pendiente por voz'}
              >
                {voiceProcessing ? (
                  <>
                    <Loader2 size={16} className={styles.spin} />
                    <span>Procesando...</span>
                  </>
                ) : voiceListening ? (
                  <>
                    <Square size={14} fill="currentColor" />
                    <span>{formattedVoiceElapsed}</span>
                  </>
                ) : (
                  <>
                    <Mic size={17} />
                    <span>Dictar</span>
                  </>
                )}
              </button>

              <button
                type="button"
                className={styles.plusActionBtn}
                onClick={() => {
                  setError('');
                  setShowCreateModal(true);
                }}
                title="Nuevo pendiente manual"
              >
                <Plus size={18} />
                <span>Nuevo</span>
              </button>
            </div>
          </div>

          <nav className={styles.tabs} aria-label="Filtrar pendientes">
            <button
              type="button"
              className={`${styles.tab} ${filter === 'pendientes' ? styles.activeTab : ''}`}
              onClick={() => setFilter('pendientes')}
            >
              Pendientes <span>{counts.pending}</span>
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
            <button
              type="button"
              className={`${styles.tab} ${filter === 'completadas' ? styles.activeTab : ''}`}
              onClick={() => setFilter('completadas')}
            >
              Listas <span>{counts.done}</span>
            </button>
          </nav>
        </header>

        {/* Estado de grabación / transcripción de voz */}
        {(voiceListening || voiceProcessing || voiceError) && (
          <div className={styles.voiceBanner}>
            {voiceListening ? (
              <div className={styles.voiceBannerRow}>
                <span className={styles.voiceRecDot} />
                <span>Escuchando ({formattedVoiceElapsed})... habla y toca el botón rojo para guardar.</span>
                <button type="button" className={styles.voiceCancelBtn} onClick={() => stopVoice(true)}>
                  Cancelar
                </button>
              </div>
            ) : voiceError ? (
              <div className={styles.voiceBannerRow}>
                <span className={styles.voiceErrText}>{voiceError}</span>
              </div>
            ) : (
              <div className={styles.voiceBannerRow}>
                <Loader2 size={15} className={styles.spin} />
                <span>Transcribiendo y preparando el pendiente...</span>
              </div>
            )}
          </div>
        )}

        {voiceToast && (
          <div className={styles.voiceDoneToast}>
            <CheckCircle2 size={16} />
            <span>{voiceToast}</span>
          </div>
        )}

        {/* Pregunta rápida cuando se dictó por voz sin fecha límite */}
        {voiceDraft && (
          <form className={styles.voiceDraftCard} onSubmit={handleSaveVoiceDraft}>
            <div className={styles.voiceDraftHead}>
              <strong>¿Necesita fecha límite?</strong>
              <button type="button" className={styles.iconBtn} onClick={discardVoiceDraft} aria-label="Cancelar">
                <X size={16} />
              </button>
            </div>

            <input
              type="text"
              className={styles.fieldInput}
              data-title-input="true"
              value={voiceDraft.titulo}
              onChange={(e) => setVoiceDraft((p) => ({ ...p, titulo: e.target.value }))}
              placeholder="Título del pendiente"
              required
            />

            <textarea
              rows={2}
              className={styles.fieldTextarea}
              value={voiceDraft.nota}
              onChange={(e) => setVoiceDraft((p) => ({ ...p, nota: e.target.value }))}
              placeholder="Nota adicional..."
            />

            <div className={styles.quickDateRow}>
              <button
                type="button"
                className={`${styles.quickDateBtn} ${voiceDraft.fecha === todayCaracas ? styles.quickActive : ''}`}
                onClick={() => setVoiceDraft((p) => ({ ...p, fecha: todayCaracas }))}
              >
                Hoy
              </button>
              <button
                type="button"
                className={`${styles.quickDateBtn} ${voiceDraft.fecha === tomorrowCaracas ? styles.quickActive : ''}`}
                onClick={() => setVoiceDraft((p) => ({ ...p, fecha: tomorrowCaracas }))}
              >
                Mañana
              </button>
              <label className={styles.datePicker}>
                <Calendar size={14} />
                <input
                  type="date"
                  value={voiceDraft.fecha}
                  onChange={(e) => setVoiceDraft((p) => ({ ...p, fecha: e.target.value }))}
                  aria-label="Elegir fecha"
                />
              </label>
              <button
                type="button"
                className={`${styles.quickDateBtn} ${voiceDraft.fecha === '' ? styles.quickActive : ''}`}
                onClick={() => setVoiceDraft((p) => ({ ...p, fecha: '' }))}
              >
                Sin fecha
              </button>
            </div>

            {canAssignResponsable && (
              <label className={styles.inlineSelect}>
                <User size={14} />
                <select
                  value={voiceDraft.responsableId}
                  onChange={(e) => setVoiceDraft((p) => ({ ...p, responsableId: e.target.value }))}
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

            <input
              ref={voiceFileInputRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={handleSelectVoiceImages}
            />

            {voiceDraft.images?.length > 0 && (
              <div className={styles.previewStrip}>
                {voiceDraft.images.map((img, idx) => (
                  <div key={img.previewUrl} className={styles.previewItem}>
                    <img src={img.previewUrl} alt="Vista previa" />
                    <button
                      type="button"
                      className={styles.previewRemove}
                      onClick={() => removeVoiceImage(idx)}
                      aria-label="Quitar imagen"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className={styles.draftFoot}>
              <div className={styles.draftMediaBtns}>
                <button
                  type="button"
                  className={styles.editPhotoBtn}
                  onClick={() => setCameraTarget({ mode: 'voice' })}
                >
                  <Camera size={14} />
                  <span>Foto</span>
                </button>
                <button
                  type="button"
                  className={styles.editPhotoBtn}
                  onClick={() => voiceFileInputRef.current?.click()}
                >
                  <ImagePlus size={14} />
                  <span>Galería</span>
                </button>
              </div>

              <div className={styles.editBtns}>
                <button type="button" className={styles.btnCancel} onClick={discardVoiceDraft}>
                  Descartar
                </button>
                <button
                  type="submit"
                  className={styles.btnSave}
                  disabled={savingVoiceDraft || !voiceDraft.titulo.trim()}
                >
                  {savingVoiceDraft ? 'Guardando...' : 'Guardar pendiente'}
                </button>
              </div>
            </div>
          </form>
        )}

        {error && <p className={styles.errorMsg}>{error}</p>}

        {/* Input oculto compartido para adjuntar fotos directo desde las tarjetas */}
        <input
          ref={cardFileInputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={handleCardFileChange}
        />

        {loading ? (
          <div className={styles.loadingState}>
            <div className={styles.spinner} />
          </div>
        ) : visibleTasks.length === 0 ? (
          <p className={styles.emptyState}>
            {filter === 'completadas'
              ? 'Sin pendientes completados.'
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
              const isUploadingHere = uploadingTaskPhotoId === task.id;

              if (isEditing) {
                const editPhotos = editImages.filter((m) => !isAudioAttachment(m));
                const editAudios = editImages.filter((m) => isAudioAttachment(m));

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
                      <textarea
                        rows={2}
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

                        {levantamientos.length > 0 && (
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
                        )}
                      </div>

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

                          <button
                            type="button"
                            className={styles.editPhotoBtn}
                            onClick={() => setCameraTarget({ mode: 'edit' })}
                          >
                            <Camera size={14} />
                            <span>Foto</span>
                          </button>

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
                            <span>Galería</span>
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
                  <div className={styles.cardTop}>
                    <span className={styles.title}>{task.titulo}</span>
                    {deadlineLabel && <span className={styles.deadline}>{deadlineLabel}</span>}
                  </div>

                  {task.descripcion && <p className={styles.desc}>{task.descripcion}</p>}

                  {hasMetaLine && (
                    <div className={styles.metaLine}>
                      {showAssignee && (
                        <span className={styles.metaText}>
                          <User size={12} />
                          {task.responsable_nombre}
                        </span>
                      )}
                      {showCreator && (
                        <span className={styles.metaText}>De {task.creado_por_nombre}</span>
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

                  {isConfirmingToggle ? (
                    <div className={styles.toggleConfirmBar}>
                      <span>{task.completado ? '¿Reabrir este pendiente?' : '¿Confirmar que está listo?'}</span>
                      <div className={styles.toggleConfirmBtns}>
                        <button
                          type="button"
                          className={styles.toggleConfirmYes}
                          onClick={() => handleToggle(task)}
                        >
                          {task.completado ? 'Sí, reabrir' : 'Sí, listo'}
                        </button>
                        <button
                          type="button"
                          className={styles.toggleConfirmNo}
                          onClick={() => setConfirmToggleId(null)}
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className={styles.cardFooter}>
                      <div className={styles.cardTools}>
                        {isCreator && !task.completado && (
                          <>
                            <button
                              type="button"
                              className={styles.toolTextBtn}
                              onClick={() => setCameraTarget({ mode: 'task', task })}
                              disabled={isUploadingHere}
                              title="Tomar foto para este pendiente"
                            >
                              {isUploadingHere ? (
                                <Loader2 size={14} className={styles.spin} />
                              ) : (
                                <Camera size={14} />
                              )}
                              <span>Foto</span>
                            </button>

                            <button
                              type="button"
                              className={styles.toolTextBtn}
                              onClick={() => {
                                cardPhotoTargetRef.current = task;
                                cardFileInputRef.current?.click();
                              }}
                              disabled={isUploadingHere}
                              title="Agregar imagen desde el teléfono"
                            >
                              <ImagePlus size={14} />
                              <span>Galería</span>
                            </button>

                            <button
                              type="button"
                              className={styles.iconBtn}
                              onClick={() => startEdit(task)}
                              aria-label="Editar"
                              title="Editar"
                            >
                              <Pencil size={15} />
                            </button>
                          </>
                        )}

                        {isCreator &&
                          (isConfirmingDel ? (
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
                            <button
                              type="button"
                              className={`${styles.iconBtn} ${styles.danger}`}
                              onClick={() => setConfirmDeleteId(task.id)}
                              aria-label="Eliminar"
                              title="Eliminar"
                            >
                              <Trash2 size={15} />
                            </button>
                          ))}
                      </div>

                      <div className={styles.cardPrimaryActions}>
                        {canCreateLev && isLevantamientoTask(task) && (
                          <button
                            type="button"
                            className={styles.btnDoLev}
                            onClick={() => setLevFromPendienteTask(task)}
                          >
                            <ClipboardList size={14} />
                            <span>Hacer levantamiento</span>
                          </button>
                        )}

                        <button
                          type="button"
                          className={task.completado ? styles.btnReopen : styles.btnMarkDone}
                          onClick={() => {
                            setConfirmDeleteId(null);
                            setConfirmToggleId(task.id);
                          }}
                        >
                          {task.completado ? (
                            <>
                              <RotateCcw size={13} />
                              <span>Reabrir</span>
                            </>
                          ) : (
                            <>
                              <Check size={15} strokeWidth={2.4} />
                              <span>Marcar listo</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </main>

      {/* Modal minimalista para crear pendiente manualmente */}
      {showCreateModal && (
        <div className={styles.modalOverlay} onClick={resetCreateModal}>
          <form
            className={styles.modalSheet}
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreate}
          >
            <div className={styles.modalHead}>
              <h2>Nuevo pendiente</h2>
              <button type="button" className={styles.iconBtn} onClick={resetCreateModal} aria-label="Cerrar">
                <X size={18} />
              </button>
            </div>

            <input
              type="text"
              className={styles.fieldInput}
              data-title-input="true"
              placeholder="¿Qué hay que recordar?"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              disabled={creating}
              autoFocus
              required
            />

            <textarea
              rows={2}
              className={styles.fieldTextarea}
              placeholder="Nota opcional..."
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              disabled={creating}
            />

            <div className={styles.quickDateRow}>
              <button
                type="button"
                className={`${styles.quickDateBtn} ${newDate === todayCaracas ? styles.quickActive : ''}`}
                onClick={() => setNewDate(todayCaracas)}
              >
                Hoy
              </button>
              <button
                type="button"
                className={`${styles.quickDateBtn} ${newDate === tomorrowCaracas ? styles.quickActive : ''}`}
                onClick={() => setNewDate(tomorrowCaracas)}
              >
                Mañana
              </button>
              <label className={styles.datePicker}>
                <Calendar size={14} />
                <input
                  type="date"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  disabled={creating}
                  aria-label="Fecha límite"
                />
              </label>
              {newDate && (
                <button
                  type="button"
                  className={styles.quickDateBtn}
                  onClick={() => setNewDate('')}
                >
                  Quitar fecha
                </button>
              )}
            </div>

            {(canAssignResponsable || levantamientos.length > 0) && (
              <div className={styles.extrasRow}>
                {canAssignResponsable && (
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

                {levantamientos.length > 0 && (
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

            <input
              ref={newFileInputRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={handleSelectNewImages}
            />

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

            <div className={styles.draftFoot}>
              <div className={styles.draftMediaBtns}>
                <button
                  type="button"
                  className={styles.editPhotoBtn}
                  onClick={() => setCameraTarget({ mode: 'create' })}
                  disabled={creating}
                >
                  <Camera size={14} />
                  <span>Tomar foto</span>
                </button>
                <button
                  type="button"
                  className={styles.editPhotoBtn}
                  onClick={() => newFileInputRef.current?.click()}
                  disabled={creating}
                >
                  <ImagePlus size={14} />
                  <span>Galería</span>
                </button>
              </div>

              <div className={styles.editBtns}>
                <button type="button" className={styles.btnCancel} onClick={resetCreateModal}>
                  Cancelar
                </button>
                <button
                  type="submit"
                  className={styles.btnSave}
                  disabled={creating || !newTitle.trim()}
                >
                  {creating ? 'Guardando...' : 'Guardar pendiente'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {cameraTarget && (
        <CameraCaptureModal
          title="Foto del pendiente"
          onCapture={(file) => {
            const target = cameraTarget;
            if (target.mode === 'create') addCreateCameraFile(file);
            else if (target.mode === 'voice') addVoiceCameraFile(file);
            else if (target.mode === 'edit') {
              setEditNewImages((prev) =>
                [...prev, { file, previewUrl: URL.createObjectURL(file) }].slice(0, 6)
              );
            } else if (target.mode === 'task' && target.task) {
              handleQuickAttachPhotos(target.task, [file]);
            }
          }}
          onClose={() => setCameraTarget(null)}
        />
      )}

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

      {levFromPendienteTask && (
        <LevantamientoEditorModal
          session={session}
          profile={profile}
          initialLev={null}
          prefillData={buildPrefillFromPendiente(
            levFromPendienteTask,
            userId,
            profile?.nombre || ''
          )}
          empleados={profiles}
          disenadores={disenadores}
          canConvert={canConvertLev}
          canDelete={false}
          isAdmin={canAssignResponsable}
          onClose={() => setLevFromPendienteTask(null)}
          onSaved={async (savedLev) => {
            const targetTask = levFromPendienteTask;
            setLevFromPendienteTask(null);
            if (savedLev?.id && targetTask?.id) {
              try {
                const updated = await updatePendiente(targetTask.id, {
                  levantamiento_id: String(savedLev.id),
                  levantamiento_label: formatLevantamientoLabel(savedLev)
                });
                setTasks((prev) =>
                  sortPendientes(prev.map((t) => (t.id === targetTask.id ? updated : t)))
                );
                window.dispatchEvent(new CustomEvent('globals:pendientes-changed'));
                showTimedToast('Levantamiento creado y vinculado al pendiente.');
              } catch (err) {
                setError(
                  err.message ||
                    'Se guardó el levantamiento, pero no se pudo vincular automáticamente al pendiente.'
                );
              }
            }
            loadContext();
          }}
        />
      )}
    </div>
  );
}
