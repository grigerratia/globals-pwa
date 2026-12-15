import { useState, useEffect, useRef } from 'react';
import { formatDateVE, formatDateTimeVE } from '../../utils/kanbanRules';
import { useAuth } from '../../context/AuthContext';
import { isSuperAdmin } from '../../config/roles';
import {
  isUserAssignedToProject,
  isUserRelatedToLevantamiento
} from '../../utils/visibility';
import { supabase } from '../../supabase';
import {
  X,
  XCircle,
  Edit2,
  Check,
  AlignLeft,
  CheckSquare,
  MessageSquare,
  Trash2,
  MessageCircle,
  AlertTriangle,
  Archive,
  Paperclip,
  Upload,
  FileText,
  DownloadCloud,
  MoreVertical,
  Camera,
  CheckCircle2,
  ClipboardList,
  Link2,
  Plus
} from 'lucide-react';
import styles from './ProjectDetailModal.module.scss';
import AssignEmployeeSelect from './AssignEmployeeSelect';
import CustomSelect from '../CustomSelect/CustomSelect';
import { isImageFile, prepareImageFile } from '../../utils/safeImageUpload';
import { uploadMediaFile, deleteMediaItems, getCloudinaryThumbUrl } from '../../services/mediaService';
import {
  fetchLevantamientoForProject,
  fetchUnlinkedLevantamientos,
  linkLevantamientoToProject
} from '../../services/levantamientosService';
import LevantamientoEditorModal from '../Levantamientos/LevantamientoEditorModal';
import CameraCaptureModal from '../Common/CameraCaptureModal';
import ImageLightbox from '../Common/ImageLightbox';
import { logAudit } from '../../utils/audit';

const SYSTEM_TAG_REGEX = /\[(WJID:[^\]]+|D[ÍI]AS ESTIMADOS FASE ACTUAL:\s*\d+)\]/gi;

const stripSystemTags = (text) =>
  String(text || '')
    .replace(SYSTEM_TAG_REGEX, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const mergeSystemTags = (cleanText, originalText) => {
  const tags = String(originalText || '').match(SYSTEM_TAG_REGEX) || [];
  const trimmed = String(cleanText || '').trim();
  if (tags.length === 0) return trimmed;
  return trimmed ? `${trimmed}\n\n${tags.join('\n')}` : tags.join('\n');
};

function buildWaLink(phone, titulo) {
  let digits = String(phone || '').replace(/[^0-9]/g, '');
  if (!digits) return null;
  if (digits.startsWith('0') && digits.length === 11) {
    digits = `58${digits.slice(1)}`;
  } else if (digits.length === 10 && digits.startsWith('4')) {
    digits = `58${digits}`;
  }
  const text = `Hola, te escribo de Global's respecto a tu trabajo "${titulo || ''}".`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

function getInitials(name) {
  const parts = String(name || 'U').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function formatRole(r) {
  if (!r) return '';
  if (r.toLowerCase().includes('master')) return 'Masterusuario';
  if (r === 'Líder Comercial') return 'Director Comercial';
  if (r === 'Líder de Operaciones') return 'Gerente de Operaciones';
  if (r === 'Líder de Producción') return 'Asistente de Operaciones';
  if (['Administración', 'Administracion', 'Líder de Administración'].includes(r)) {
    return 'Administración y RRHH';
  }
  return r;
}

function parseComment(rawText) {
  let isDeleted = false;
  let isEdited = false;
  let currentText = rawText || '';
  let originalText = '';
  let replyToId = null;

  const replyMatch = currentText.match(/\[REPLY_TO:(.*?)\] /);
  if (replyMatch) {
    replyToId = replyMatch[1];
    currentText = currentText.replace(/\[REPLY_TO:.*?\] /, '');
  }

  if (currentText.includes('[DELETED] ')) {
    isDeleted = true;
    currentText = currentText.replace('[DELETED] ', '').trim();
  }

  const originalMatch = currentText.match(/\[ORIGINAL:([\s\S]*?)\]/);
  if (originalMatch) {
    isEdited = true;
    originalText = originalMatch[1].trim();
    currentText = currentText.replace(/\[ORIGINAL:[\s\S]*?\]/g, '').trim();
  }
  return { currentText, originalText, isEdited, isDeleted, replyToId };
}

export default function ProjectDetailModal({
  proyectoId,
  estados,
  showBoardColumn = true,
  onClose,
  onProjectUpdated,
  onProjectDeleted,
  session
}) {
  const { profile: authProfile } = useAuth();
  const [proyecto, setProyecto] = useState(null);
  const proyectoRef = useRef(null);
  const [comentarios, setComentarios] = useState([]);
  const [nuevoComentario, setNuevoComentario] = useState('');
  const textareaRef = useRef(null);
  const [editingCommentId, setEditingCommentId] = useState(null);
  const [editingCommentText, setEditingCommentText] = useState('');
  const [replyingTo, setReplyingTo] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [showFileCamera, setShowFileCamera] = useState(false);
  const [previewImage, setPreviewImage] = useState(null);

  const [isEditingClient, setIsEditingClient] = useState(false);
  const [activeTab, setActiveTab] = useState('resumen');
  const [showActionsMenu, setShowActionsMenu] = useState(false);
  const [notasDraft, setNotasDraft] = useState('');
  const notasFocusedRef = useRef(false);
  const [newMaterialName, setNewMaterialName] = useState('');

  const [msg, setMsg] = useState({ text: '', type: '' });
  const [nowMs] = useState(() => Date.now());
  const [confirmComplete, setConfirmComplete] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [confirmCommentDeleteId, setConfirmCommentDeleteId] = useState(null);
  const [archiveMotive, setArchiveMotive] = useState('');
  const [cancelMotive, setCancelMotive] = useState('');

  const [linkedLev, setLinkedLev] = useState(null);
  const [levEditorOpen, setLevEditorOpen] = useState(false);
  const [showLinkPicker, setShowLinkPicker] = useState(false);
  const [availableLevs, setAvailableLevs] = useState([]);
  const [selectedLinkLevId, setSelectedLinkLevId] = useState('');
  const [linkingLev, setLinkingLev] = useState(false);
  const [empleadosForLev, setEmpleadosForLev] = useState([]);

  const autorEmail = session?.user?.email || 'Usuario';

  const flashMsg = (text, type = 'info', duration = 3200) => {
    setMsg({ text, type });
    setTimeout(() => setMsg({ text: '', type: '' }), duration);
  };

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = 'auto';
    };
  }, []);

  useEffect(() => {
    let mounted = true;

    const fetchDatos = async () => {
      const [proyRes, comRes, levRes] = await Promise.all([
        supabase.from('proyectos').select('*').eq('id', proyectoId).single(),
        supabase.from('comentarios').select('*').eq('proyecto_id', proyectoId).order('fecha_creacion', { ascending: false }),
        fetchLevantamientoForProject(proyectoId).catch(() => null)
      ]);

      if (!mounted) return;
      if (!proyRes.error && proyRes.data) {
        setProyecto(proyRes.data);
        proyectoRef.current = proyRes.data;
        if (!notasFocusedRef.current) {
          setNotasDraft(stripSystemTags(proyRes.data.notas));
        }
      }
      if (!comRes.error && comRes.data) {
        setComentarios(comRes.data);
      }
      setLinkedLev(levRes || null);
      setCargando(false);
    };

    fetchDatos();

    const handleLocalProjectChange = (e) => {
      const changedId = e.detail?.id || e.detail?.payload?.id;
      if (changedId === proyectoId || !changedId) fetchDatos();
    };
    window.addEventListener('globals:proyectos-changed', handleLocalProjectChange);

    const channel = supabase
      .channel(`proyecto_detail_${proyectoId}_${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'proyectos', filter: `id=eq.${proyectoId}` }, () => {
        fetchDatos();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'comentarios', filter: `proyecto_id=eq.${proyectoId}` }, (payload) => {
        if (payload.eventType === 'INSERT') {
          setComentarios((prev) => (prev.some((c) => c.id === payload.new.id) ? prev : [payload.new, ...prev]));
        } else if (payload.eventType === 'UPDATE') {
          setComentarios((prev) => prev.map((c) => (c.id === payload.new.id ? payload.new : c)));
        } else if (payload.eventType === 'DELETE') {
          setComentarios((prev) => prev.filter((c) => c.id !== payload.old.id));
        }
      })
      .subscribe();

    return () => {
      mounted = false;
      window.removeEventListener('globals:proyectos-changed', handleLocalProjectChange);
      supabase.removeChannel(channel);
    };
  }, [proyectoId]);

  const handleChange = async (field, value) => {
    const currentProy = proyectoRef.current || proyecto;
    if (!currentProy) return;

    const updates = {
      [field]: value,
      fecha_ultima_actualizacion: new Date().toISOString()
    };

    if (field === 'estado') {
      updates.dias_estancado = 0;
      const isFinal = ['entregado', 'pagado', 'cerrado', 'archivado', 'cancelado'].some((s) =>
        String(value || '').toLowerCase().includes(s)
      );
      if (isFinal && currentProy.notas) {
        const clean = currentProy.notas.replace(/\[DÍAS ESTIMADOS FASE ACTUAL: \d+\]\n?/g, '').trim();
        if (clean !== currentProy.notas) updates.notas = clean;
      }
    }

    const updatedFull = { ...currentProy, ...updates };
    proyectoRef.current = updatedFull;
    setProyecto(updatedFull);

    const { error } = await supabase.from('proyectos').update(updates).eq('id', proyectoId);
    if (!error) {
      onProjectUpdated?.(updatedFull);
      const fname = {
        titulo: 'título',
        estado: 'etapa',
        cliente_nombre: 'contacto',
        cliente_empresa: 'empresa',
        cliente_telefono: 'teléfono',
        fecha_entrega: 'fecha de entrega',
        fecha_instalacion: 'fecha de instalación',
        pagado_completo: 'estado de pago',
        notas: 'notas',
        encargados: 'equipo'
      }[field] || field;

      await logAudit(session, `Actualizó ${fname} de trabajo`, {
        proyecto_id: proyectoId,
        titulo: updatedFull.titulo,
        ...(field === 'estado' ? { nuevo_estado: value } : {})
      });
      if (field === 'estado') flashMsg('Etapa actualizada', 'success', 2500);
    } else {
      flashMsg(`Error al guardar: ${error.message}`, 'error', 4500);
    }
  };

  const handleMultipleChange = async (updates) => {
    const currentProy = proyectoRef.current || proyecto;
    if (!currentProy) return;
    const payload = { ...updates, fecha_ultima_actualizacion: new Date().toISOString() };
    const updatedFull = { ...currentProy, ...payload };
    proyectoRef.current = updatedFull;
    setProyecto(updatedFull);

    const { error } = await supabase.from('proyectos').update(payload).eq('id', proyectoId);
    if (!error) {
      onProjectUpdated?.(updatedFull);
      await logAudit(session, 'Actualizó materiales de trabajo', {
        proyecto_id: proyectoId,
        titulo: updatedFull.titulo
      });
    } else {
      flashMsg(`Error al actualizar: ${error.message}`, 'error', 4500);
    }
  };

  const handleCompleteProject = async () => {
    const destEstado =
      (estados || []).find((e) => {
        const l = String(e || '').toLowerCase();
        return l.includes('entregado') || l.includes('cerrado');
      }) || 'Entregado y Cerrado';

    const nowIso = new Date().toISOString();
    const updates = {
      estado: destEstado,
      instalado: true,
      fecha_ultima_actualizacion: nowIso
    };

    const { error } = await supabase.from('proyectos').update(updates).eq('id', proyectoId);
    if (!error) {
      await logAudit(session, 'Marcó trabajo como entregado', {
        proyecto_id: proyectoId,
        titulo: proyecto.titulo,
        nuevo_estado: destEstado
      });
      onProjectUpdated?.({ ...proyecto, ...updates });
      setConfirmComplete(false);
      onClose();
    } else {
      setConfirmComplete(false);
      flashMsg(`Error al culminar: ${error.message}`, 'error', 4500);
    }
  };

  const handleArchiveProject = async () => {
    const motivoFinal = archiveMotive.trim();
    const { data: colData } = await supabase.from('columnas').select('nombre').eq('nombre', 'Archivado').maybeSingle();
    if (!colData) {
      await supabase.from('columnas').insert([{ nombre: 'Archivado', orden: 998 }]);
    }

    const currentNotas = proyecto.notas || '';
    const dateStr = formatDateVE(new Date());
    const notasActualizadas = motivoFinal
      ? currentNotas
        ? `${currentNotas}\n\n[ARCHIVADO el ${dateStr}]: ${motivoFinal}`
        : `[ARCHIVADO el ${dateStr}]: ${motivoFinal}`
      : currentNotas;

    const nowIso = new Date().toISOString();
    const { error } = await supabase
      .from('proyectos')
      .update({
        estado: 'Archivado',
        notas: notasActualizadas,
        motivo_cancelacion: motivoFinal || null,
        fecha_ultima_actualizacion: nowIso
      })
      .eq('id', proyectoId);

    if (!error) {
      await logAudit(session, 'Archivó trabajo', {
        proyecto_id: proyectoId,
        titulo: proyecto.titulo,
        motivo: motivoFinal || null
      });
      onProjectUpdated?.({
        ...proyecto,
        estado: 'Archivado',
        notas: notasActualizadas,
        motivo_cancelacion: motivoFinal || null,
        fecha_ultima_actualizacion: nowIso
      });
      setConfirmArchive(false);
      onClose();
    } else {
      setConfirmArchive(false);
      flashMsg(`Error al archivar: ${error.message}`, 'error', 4500);
    }
  };

  const handleCancelProject = async () => {
    const motivoFinal = cancelMotive.trim();
    const { data: colData } = await supabase.from('columnas').select('nombre').eq('nombre', 'Cancelado').maybeSingle();
    if (!colData) {
      await supabase.from('columnas').insert([{ nombre: 'Cancelado', orden: 999 }]);
    }

    const { error } = await supabase
      .from('proyectos')
      .update({
        estado: 'Cancelado',
        motivo_cancelacion: motivoFinal || null,
        fecha_ultima_actualizacion: new Date().toISOString()
      })
      .eq('id', proyectoId);

    if (!error) {
      await logAudit(session, 'Canceló trabajo', {
        proyecto_id: proyectoId,
        titulo: proyecto.titulo,
        motivo: motivoFinal || null
      });
      onProjectDeleted?.(proyectoId);
      onClose();
    } else {
      setConfirmDelete(false);
      flashMsg(`Error al cancelar: ${error.message}`, 'error', 4500);
    }
  };

  const handleOpenLevEditor = async () => {
    if (empleadosForLev.length === 0) {
      const { data } = await supabase.rpc('get_empleados');
      if (data) setEmpleadosForLev(data.filter((e) => !e.rol?.toLowerCase().includes('master')));
    }
    setLevEditorOpen(true);
  };

  const handleToggleLinkPicker = async () => {
    if (showLinkPicker) {
      setShowLinkPicker(false);
      return;
    }
    setShowLinkPicker(true);
    try {
      const list = await fetchUnlinkedLevantamientos();
      setAvailableLevs(
        list.filter((l) =>
          isUserRelatedToLevantamiento(l, { userId: session?.user?.id, rol: authProfile?.rol })
        )
      );
    } catch {
      setAvailableLevs([]);
    }
  };

  const handleLinkExistingLev = async () => {
    const target = availableLevs.find((l) => String(l.id) === String(selectedLinkLevId));
    if (!target || linkingLev) return;
    setLinkingLev(true);
    try {
      const { levantamiento: updatedLev, proyecto: updatedProj } = await linkLevantamientoToProject({
        session,
        lev: target,
        proyecto
      });
      setLinkedLev(updatedLev);
      if (updatedProj) {
        setProyecto(updatedProj);
        proyectoRef.current = updatedProj;
        onProjectUpdated?.(updatedProj);
      }
      setShowLinkPicker(false);
      setSelectedLinkLevId('');
      flashMsg('Levantamiento vinculado al trabajo', 'success', 2800);
    } catch (err) {
      flashMsg(err?.message || 'No se pudo vincular el levantamiento', 'error', 4000);
    } finally {
      setLinkingLev(false);
    }
  };

  const handleAddMaterial = async () => {
    const clean = newMaterialName.trim();
    if (!clean) return;
    const nextMats = [...(proyecto.materiales || []), { nombre: clean, comprado: false }];
    setNewMaterialName('');
    await handleMultipleChange({ materiales: nextMats, materiales_comprados: false });
  };

  const handleFileUpload = async (e) => {
    let file = e.target?.files?.[0];
    if (e.target && 'value' in e.target) e.target.value = '';
    if (!file) return;

    setUploadingFile(true);
    setMsg({ text: 'Optimizando archivo...', type: 'info' });

    const isImg = isImageFile(file);
    if (isImg) {
      file = await prepareImageFile(file, {
        maxSizeMB: 0.25,
        maxWidthOrHeight: 1280,
        quality: 0.72
      });
    }

    setMsg({ text: 'Subiendo...', type: 'info' });

    try {
      const uploaded = await uploadMediaFile(file, {
        folder: `proyectos/${proyectoId}`,
        resourceType: isImg ? 'image' : 'auto',
        fileName: file.name
      });

      const nuevoArchivo = {
        name: file.name,
        nombre: file.name,
        url: uploaded.url,
        path: uploaded.url,
        public_id: uploaded.public_id,
        resource_type: uploaded.resource_type,
        provider: 'cloudinary',
        type: file.type,
        size: uploaded.bytes || file.size,
        uploaded_at: new Date().toISOString()
      };

      const archivosActualizados = [...(proyecto.archivos || []), nuevoArchivo];
      setProyecto((prev) => ({ ...prev, archivos: archivosActualizados }));
      await handleChange('archivos', archivosActualizados);
      flashMsg('Archivo subido', 'success', 2600);
    } catch (err) {
      flashMsg(err?.message || 'Error al subir archivo', 'error', 4000);
    } finally {
      setUploadingFile(false);
    }
  };

  const handleFileDelete = async (fileObj) => {
    try {
      if (!fileObj.shared) {
        await deleteMediaItems([fileObj], 'archivos_proyectos');
      }
      const targetKey = fileObj.url || fileObj.path;
      const archivosActualizados = (proyecto.archivos || []).filter(
        (a) => (a.url || a.path) !== targetKey
      );
      setProyecto((prev) => ({ ...prev, archivos: archivosActualizados }));
      await handleChange('archivos', archivosActualizados);
      flashMsg('Archivo eliminado', 'success', 2500);
    } catch {
      flashMsg('Error al eliminar archivo', 'error', 3500);
    }
  };

  const handleAddComentario = async (e) => {
    e.preventDefault();
    if (!nuevoComentario.trim()) return;

    const finalString = replyingTo ? `[REPLY_TO:${replyingTo.id}] ${nuevoComentario}` : nuevoComentario;
    const autorNombre =
      authProfile?.nombre ||
      session?.user?.user_metadata?.nombre ||
      session?.user?.user_metadata?.full_name ||
      session?.user?.email ||
      'Usuario';
    const autorRol = authProfile?.cargo || session?.user?.user_metadata?.rol || '';

    const insertPayload = {
      proyecto_id: proyectoId,
      texto: finalString,
      autor_email: autorEmail,
      autor_nombre: autorNombre,
      autor_rol: autorRol
    };

    let { data, error } = await supabase.from('comentarios').insert([insertPayload]).select();
    if (error && (error.code === 'PGRST204' || error.message?.includes('autor_'))) {
      delete insertPayload.autor_rol;
      let retry = await supabase.from('comentarios').insert([insertPayload]).select();
      if (retry.error && (retry.error.code === 'PGRST204' || retry.error.message?.includes('autor_'))) {
        delete insertPayload.autor_nombre;
        retry = await supabase.from('comentarios').insert([insertPayload]).select();
      }
      data = retry.data;
      error = retry.error;
    }

    if (!error && data) {
      setComentarios((prev) => (prev.some((c) => c.id === data[0].id) ? prev : [data[0], ...prev]));
      setNuevoComentario('');
      setReplyingTo(null);
      await logAudit(session, 'Añadió comentario a trabajo', {
        proyecto_id: proyectoId,
        titulo: proyecto.titulo
      });
    } else {
      flashMsg(`Error al guardar comentario: ${error?.message || 'error'}`, 'error', 4000);
    }
  };

  const handleEditCommentSubmit = async (cId, oldRawText) => {
    if (!editingCommentText.trim()) return;
    let finalTexto = editingCommentText;
    const origMatch = oldRawText.match(/(\[ORIGINAL:[\s\S]*?\])/);
    finalTexto = origMatch ? `${editingCommentText}\n${origMatch[1]}` : `${editingCommentText}\n[ORIGINAL: ${oldRawText}]`;

    const { error } = await supabase.from('comentarios').update({ texto: finalTexto }).eq('id', cId);
    if (!error) {
      setComentarios((prev) => prev.map((c) => (c.id === cId ? { ...c, texto: finalTexto } : c)));
      setEditingCommentId(null);
    }
  };

  const handleDeleteComment = async (cId, oldRawText) => {
    const finalTexto = `[DELETED] ${oldRawText}`;
    const { error } = await supabase.from('comentarios').update({ texto: finalTexto }).eq('id', cId);
    if (!error) {
      setComentarios((prev) => prev.map((c) => (c.id === cId ? { ...c, texto: finalTexto } : c)));
    }
    setConfirmCommentDeleteId(null);
  };

  if (cargando || !proyecto) {
    return (
      <div className={styles.overlay} onClick={onClose}>
        <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
          <div className={styles.loadingWrap}>Cargando trabajo...</div>
        </div>
      </div>
    );
  }

  const canViewProject = isUserAssignedToProject(proyecto, {
    userId: session?.user?.id,
    email: session?.user?.email || authProfile?.email || '',
    rol: authProfile?.rol
  });

  if (!canViewProject) {
    return (
      <div className={styles.overlay} onClick={onClose}>
        <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
          <div className={styles.loadingWrap}>
            No tienes acceso a este trabajo porque no estás asignado como encargado.
          </div>
        </div>
      </div>
    );
  }

  const mats = Array.isArray(proyecto.materiales) ? proyecto.materiales : [];
  const totalMateriales = mats.length;
  const boughtMateriales = mats.filter((m) => m.comprado).length;
  const progressPercent = totalMateriales === 0 ? 0 : Math.round((boughtMateriales / totalMateriales) * 100);

  const diasEstancado = Math.max(
    0,
    Math.floor((nowMs - new Date(proyecto.fecha_ultima_actualizacion || proyecto.fecha_creacion).getTime()) / 86400000)
  );
  const isClosed = ['entregado', 'pagado y cerrado', 'cerrado', 'archivado', 'cancelado'].some((s) =>
    String(proyecto.estado || '').toLowerCase().includes(s)
  );
  const esEstancado = !isClosed && diasEstancado >= 4;

  const userRole = String(authProfile?.rol || session?.user?.user_metadata?.rol || '').toLowerCase();
  const isAdmin = isSuperAdmin(authProfile?.rol);
  const isAdminBuyer = isAdmin || userRole.includes('logist');
  const isManager = isAdmin;
  const canCheckMateriales = isAdminBuyer;

  const totalArchivos = (proyecto.archivos || []).length;
  const totalComentarios = comentarios.length;
  const waUrl = buildWaLink(proyecto.cliente_telefono, proyecto.titulo);
  const hasMotiveBanner =
    (proyecto.estado === 'Archivado' || proyecto.estado === 'Cancelado' || String(proyecto.estado || '').toLowerCase().includes('pausa')) &&
    Boolean(proyecto.motivo_cancelacion);

  const renderEncargadosBlock = () => (
    <>
      <div className={styles.encargadosList}>
        {(proyecto.encargados || []).map((enc, idx) => (
          <div key={enc.id || enc.user_id || idx} className={styles.encargadoTag}>
            <span className={styles.encAvatar}>{getInitials(enc.nombre)}</span>
            <div className={styles.encTextCol}>
              <span className={styles.encName} title={enc.nombre}>{enc.nombre}</span>
              {enc.rol && <span className={styles.encRole}>{formatRole(enc.rol)}</span>}
            </div>
            {isManager && (
              <button
                type="button"
                className={styles.encRemoveBtn}
                title="Quitar del equipo"
                onClick={async () => {
                  const encs = (proyecto.encargados || []).filter((_, i) => i !== idx);
                  setProyecto((prev) => ({ ...prev, encargados: encs }));
                  await handleChange('encargados', encs);
                }}
              >
                <X size={14} />
              </button>
            )}
          </div>
        ))}
        {(proyecto.encargados || []).length === 0 && (
          <span className={styles.emptyInline}>Nadie asignado aún.</span>
        )}
      </div>

      {isManager && (
        <AssignEmployeeSelect
          onSelect={async (newEnc) => {
            const exists = (proyecto.encargados || []).some((e) => (e.user_id || e.id) === (newEnc.user_id || newEnc.id));
            if (exists) return;
            const encs = [...(proyecto.encargados || []), newEnc];
            setProyecto((prev) => ({ ...prev, encargados: encs }));
            await handleChange('encargados', encs);
          }}
        />
      )}
    </>
  );

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <header className={styles.header}>
          <div className={styles.headerTopRow}>
            <div className={styles.titleWrapper}>
              <textarea
                className={styles.titleInput}
                data-title-input="true"
                value={proyecto.titulo}
                rows={1}
                ref={(el) => {
                  if (el) {
                    el.style.height = 'auto';
                    el.style.height = `${el.scrollHeight}px`;
                  }
                }}
                onChange={(e) => {
                  e.target.style.height = 'auto';
                  e.target.style.height = `${e.target.scrollHeight}px`;
                  setProyecto((prev) => ({ ...prev, titulo: e.target.value }));
                }}
                onBlur={(e) => handleChange('titulo', e.target.value)}
              />
            </div>

            <button type="button" className={styles.btnClose} onClick={onClose} aria-label="Cerrar">
              <X size={20} />
            </button>
          </div>

          <div className={styles.headerMetaBar}>
            <div className={styles.phaseWrap}>
              {showBoardColumn && (estados || []).length > 0 && (
                <CustomSelect
                  value={proyecto.estado}
                  options={(estados || []).filter((e) => !/ocult/i.test(String(e || '')))}
                  onChange={(val) => handleChange('estado', val)}
                />
              )}

              {isManager && !isClosed && (
                !confirmComplete ? (
                  <button
                    type="button"
                    className={styles.completeBtn}
                    onClick={() => setConfirmComplete(true)}
                  >
                    <CheckCircle2 size={15} />
                    <span>Marcar entregado</span>
                  </button>
                ) : (
                  <div className={styles.inlineConfirm}>
                    <span>¿Entregado?</span>
                    <button type="button" className={styles.inlineConfirmYes} onClick={handleCompleteProject}>
                      Sí
                    </button>
                    <button type="button" className={styles.inlineConfirmNo} onClick={() => setConfirmComplete(false)}>
                      No
                    </button>
                  </div>
                )
              )}

              {esEstancado && (
                <span className={styles.stalledText}>
                  <AlertTriangle size={13} /> Sin movimiento {diasEstancado}d
                </span>
              )}
            </div>

            {isManager && (
              <div className={styles.mobileQuickBar}>
                <div className={styles.menuWrap}>
                  <button
                    type="button"
                    className={styles.quickBtn}
                    onClick={() => setShowActionsMenu((v) => !v)}
                    aria-label="Más acciones"
                  >
                    <MoreVertical size={17} />
                  </button>
                  {showActionsMenu && (
                    <>
                      <div className={styles.menuBackdrop} onClick={() => setShowActionsMenu(false)} />
                      <div className={styles.menuDropdown}>
                        {proyecto.estado !== 'Archivado' && (
                          <button
                            type="button"
                            className={styles.warnItem}
                            onClick={() => {
                              setShowActionsMenu(false);
                              setConfirmArchive(true);
                            }}
                          >
                            <Archive size={15} /> Archivar trabajo
                          </button>
                        )}
                        <button
                          type="button"
                          className={styles.dangerItem}
                          onClick={() => {
                            setShowActionsMenu(false);
                            setConfirmDelete(true);
                          }}
                        >
                          <Trash2 size={15} /> Cancelar trabajo
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </header>

        {(hasMotiveBanner || msg.text) && (
          <div className={styles.alertsWrap}>
            {msg.text && (
              <div className={`${styles.alertStrip} ${styles[msg.type] || styles.info}`}>
                <span>{msg.text}</span>
              </div>
            )}
            {hasMotiveBanner && (
              <div className={`${styles.alertStrip} ${styles.warn}`}>
                <span><strong>Motivo ({proyecto.estado}):</strong> {proyecto.motivo_cancelacion}</span>
              </div>
            )}
          </div>
        )}

        <nav className={styles.tabBar} aria-label="Secciones del trabajo">
          <button
            type="button"
            className={`${styles.tabBtn} ${activeTab === 'resumen' ? styles.activeTab : ''}`}
            onClick={() => setActiveTab('resumen')}
          >
            <AlignLeft size={15} />
            <span>Resumen</span>
          </button>

          <button
            type="button"
            className={`${styles.tabBtn} ${activeTab === 'materiales' ? styles.activeTab : ''}`}
            onClick={() => setActiveTab('materiales')}
          >
            <CheckSquare size={15} />
            <span>Materiales</span>
            {totalMateriales > 0 && (
              <span className={styles.tabCount}>{boughtMateriales}/{totalMateriales}</span>
            )}
          </button>

          <button
            type="button"
            className={`${styles.tabBtn} ${activeTab === 'archivos' ? styles.activeTab : ''}`}
            onClick={() => setActiveTab('archivos')}
          >
            <Paperclip size={15} />
            <span>Archivos</span>
            <span className={styles.tabCount}>{totalArchivos}</span>
          </button>

          <button
            type="button"
            className={`${styles.tabBtn} ${activeTab === 'comentarios' ? styles.activeTab : ''}`}
            onClick={() => setActiveTab('comentarios')}
          >
            <MessageSquare size={15} />
            <span>Comentarios</span>
            <span className={styles.tabCount}>{totalComentarios}</span>
          </button>
        </nav>

        <div className={styles.bodyShell}>
          <div className={styles.mainPane}>
            {activeTab === 'resumen' && (
              <>
                <section className={styles.block}>
                  <div className={styles.blockHeader}>
                    <h3>Cliente y fechas</h3>
                    <button
                      type="button"
                      className={`${styles.editToggleBtn} ${isEditingClient ? styles.saving : ''}`}
                      onClick={() => setIsEditingClient((v) => !v)}
                    >
                      {isEditingClient ? <><Check size={14} /> Listo</> : <><Edit2 size={14} /> Editar</>}
                    </button>
                  </div>

                  {isEditingClient ? (
                    <div className={styles.clientInfoBox}>
                      <div className={styles.clientField}>
                        <label>Empresa</label>
                        <input
                          type="text"
                          data-title-input="true"
                          value={proyecto.cliente_empresa || ''}
                          placeholder="Ej. Hato Grill"
                          onChange={(e) => setProyecto((prev) => ({ ...prev, cliente_empresa: e.target.value }))}
                          onBlur={(e) => handleChange('cliente_empresa', e.target.value)}
                        />
                      </div>
                      <div className={styles.clientField}>
                        <label>Contacto</label>
                        <input
                          type="text"
                          value={proyecto.cliente_nombre || ''}
                          placeholder="Nombre del contacto"
                          onChange={(e) => setProyecto((prev) => ({ ...prev, cliente_nombre: e.target.value }))}
                          onBlur={(e) => handleChange('cliente_nombre', e.target.value)}
                        />
                      </div>
                      <div className={styles.clientField}>
                        <label>Teléfono</label>
                        <input
                          type="tel"
                          value={proyecto.cliente_telefono || ''}
                          placeholder="0414..."
                          onChange={(e) => setProyecto((prev) => ({ ...prev, cliente_telefono: e.target.value }))}
                          onBlur={(e) => handleChange('cliente_telefono', e.target.value)}
                        />
                      </div>
                      <div className={styles.clientField}>
                        <label>Fecha de entrega</label>
                        <input
                          type="date"
                          value={proyecto.fecha_entrega || ''}
                          onChange={(e) => handleChange('fecha_entrega', e.target.value || null)}
                        />
                      </div>
                      <div className={styles.clientField}>
                        <label>Fecha de instalación</label>
                        <input
                          type="date"
                          value={proyecto.fecha_instalacion || ''}
                          onChange={(e) => handleChange('fecha_instalacion', e.target.value || null)}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className={styles.clientSummaryGrid}>
                      <div className={styles.clientSummaryItem}>
                        <span className={styles.clientSummaryLabel}>Empresa</span>
                        <span className={styles.clientSummaryValue}>{proyecto.cliente_empresa || '—'}</span>
                      </div>
                      <div className={styles.clientSummaryItem}>
                        <span className={styles.clientSummaryLabel}>Contacto</span>
                        <span className={styles.clientSummaryValue}>{proyecto.cliente_nombre || '—'}</span>
                      </div>
                      <div className={styles.clientSummaryItem}>
                        <span className={styles.clientSummaryLabel}>Teléfono</span>
                        {waUrl ? (
                          <a href={waUrl} target="_blank" rel="noreferrer" className={styles.waPhoneLink}>
                            <MessageCircle size={13} />
                            <span>{proyecto.cliente_telefono}</span>
                          </a>
                        ) : (
                          <span className={styles.clientSummaryValue}>—</span>
                        )}
                      </div>
                      <div className={styles.clientSummaryItem}>
                        <span className={styles.clientSummaryLabel}>Entrega</span>
                        <span className={styles.clientSummaryValue}>
                          {proyecto.fecha_entrega ? formatDateVE(proyecto.fecha_entrega) : 'Sin definir'}
                        </span>
                      </div>
                      {proyecto.fecha_instalacion && (
                        <div className={styles.clientSummaryItem}>
                          <span className={styles.clientSummaryLabel}>Instalación</span>
                          <span className={styles.clientSummaryValue}>{formatDateVE(proyecto.fecha_instalacion)}</span>
                        </div>
                      )}
                    </div>
                  )}

                  <label className={styles.paymentCheck}>
                    <input
                      type="checkbox"
                      checked={Boolean(proyecto.pagado_completo)}
                      onChange={(e) => handleChange('pagado_completo', e.target.checked)}
                    />
                    <span>Pago cancelado por completo</span>
                  </label>
                </section>

                <section className={styles.block}>
                  <div className={styles.blockHeader}>
                    <h3>Descripción y notas</h3>
                  </div>
                  <textarea
                    className={styles.textareaBox}
                    placeholder="Detalles técnicos, medidas o instrucciones..."
                    value={notasDraft}
                    onFocus={() => { notasFocusedRef.current = true; }}
                    onChange={(e) => setNotasDraft(e.target.value)}
                    onBlur={() => {
                      notasFocusedRef.current = false;
                      const merged = mergeSystemTags(notasDraft, proyecto.notas);
                      setProyecto((prev) => ({ ...prev, notas: merged }));
                      handleChange('notas', merged);
                    }}
                  />
                </section>

                <section className={styles.block}>
                  <div className={styles.blockHeader}>
                    <h3>Levantamiento técnico</h3>
                    {linkedLev && (
                      <button
                        type="button"
                        className={styles.editToggleBtn}
                        onClick={handleOpenLevEditor}
                      >
                        <ClipboardList size={14} /> Abrir hoja
                      </button>
                    )}
                  </div>

                  {linkedLev ? (
                    <div className={styles.levCard} onClick={handleOpenLevEditor}>
                      <div className={styles.levMetaLine}>
                        {linkedLev.medidas && <span><strong>Medidas:</strong> {linkedLev.medidas}</span>}
                        {linkedLev.ubicacion && <span><strong>Ubicación:</strong> {linkedLev.ubicacion}</span>}
                        {linkedLev.responsable_nombre && <span><strong>Por:</strong> {linkedLev.responsable_nombre}</span>}
                        {Array.isArray(linkedLev.fotos) && linkedLev.fotos.length > 0 && (
                          <span>{linkedLev.fotos.length} foto{linkedLev.fotos.length === 1 ? '' : 's'}</span>
                        )}
                      </div>
                      {linkedLev.notas && <p className={styles.levNote}>{linkedLev.notas}</p>}
                    </div>
                  ) : isAdmin ? (
                    <div className={styles.levEmptyBox}>
                      <div className={styles.levActionsRow}>
                        <button
                          type="button"
                          className={styles.levPrimaryAction}
                          onClick={handleOpenLevEditor}
                        >
                          <Plus size={14} /> Crear levantamiento
                        </button>
                        <button
                          type="button"
                          className={styles.levSecondaryAction}
                          onClick={handleToggleLinkPicker}
                        >
                          <Link2 size={14} /> {showLinkPicker ? 'Cerrar' : 'Vincular existente'}
                        </button>
                      </div>

                      {showLinkPicker && (
                        <div className={styles.levLinkRow}>
                          <select
                            value={selectedLinkLevId}
                            onChange={(e) => setSelectedLinkLevId(e.target.value)}
                          >
                            <option value="">
                              {availableLevs.length === 0
                                ? 'No hay levantamientos disponibles sin trabajo'
                                : 'Selecciona un levantamiento...'}
                            </option>
                            {availableLevs.map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.cliente_empresa}{l.tipo_trabajo ? ` · ${l.tipo_trabajo}` : ''}{l.medidas ? ` (${l.medidas})` : ''}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={handleLinkExistingLev}
                            disabled={!selectedLinkLevId || linkingLev}
                          >
                            {linkingLev ? '...' : 'Vincular'}
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className={styles.levNote}>Sin levantamiento técnico asignado.</p>
                  )}
                </section>

                <section className={`${styles.block} ${styles.mobileOnlySection}`}>
                  <div className={styles.blockHeader}>
                    <h3>Equipo encargado</h3>
                  </div>
                  {renderEncargadosBlock()}
                </section>
              </>
            )}

            {activeTab === 'materiales' && (
              <section className={styles.block}>
                <div className={styles.blockHeader}>
                  <h3>Lista de materiales</h3>
                  <span className={canCheckMateriales ? styles.permOk : styles.permMuted}>
                    {canCheckMateriales ? 'Compras habilitadas' : 'Solo lectura para marcar'}
                  </span>
                </div>

                {totalMateriales > 0 && (
                  <div className={styles.progressWrap}>
                    <div className={styles.progressBar}>
                      <div
                        className={`${styles.progressFill} ${progressPercent === 100 ? styles.progressComplete : ''}`}
                        style={{ width: `${progressPercent}%` }}
                      />
                    </div>
                    <span className={styles.progressPct}>{boughtMateriales}/{totalMateriales}</span>
                  </div>
                )}

                <div className={styles.checklist}>
                  {mats.map((mat, index) => (
                    <label
                      key={index}
                      className={`${styles.checkItem} ${!canCheckMateriales ? styles.disabledCheckItem : ''}`}
                      onClick={(e) => {
                        if (!canCheckMateriales) {
                          e.preventDefault();
                          flashMsg('Solo Administración, Operaciones o Logística pueden marcar compras.', 'error', 3500);
                        }
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(mat.comprado)}
                        disabled={!canCheckMateriales}
                        onChange={async (e) => {
                          if (!canCheckMateriales) return;
                          const nextMats = mats.map((m, i) => (i === index ? { ...m, comprado: e.target.checked } : m));
                          const isAllBought = nextMats.length > 0 && nextMats.every((m) => m.comprado);
                          await handleMultipleChange({ materiales: nextMats, materiales_comprados: isAllBought });
                        }}
                      />
                      <span className={mat.comprado ? styles.checkedText : ''}>{mat.nombre}</span>
                      {canCheckMateriales && (
                        <button
                          type="button"
                          className={styles.btnDeleteMat}
                          onClick={async (e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            const nextMats = mats.filter((_, i) => i !== index);
                            const isAllBought = nextMats.length > 0 && nextMats.every((m) => m.comprado);
                            await handleMultipleChange({ materiales: nextMats, materiales_comprados: isAllBought });
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </label>
                  ))}
                  {mats.length === 0 && (
                    <p className={styles.emptyBlock}>Sin materiales agregados. Agrega lo que se necesite comprar para notificar a Administración.</p>
                  )}
                </div>

                <div className={styles.addMaterialBox}>
                  <input
                    type="text"
                    placeholder="Añadir material (ej. Acrílico 3mm, LED 12V...)"
                    value={newMaterialName}
                    onChange={(e) => setNewMaterialName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddMaterial();
                      }
                    }}
                  />
                  <button type="button" onClick={handleAddMaterial} disabled={!newMaterialName.trim()}>
                    Agregar
                  </button>
                </div>
              </section>
            )}

            {activeTab === 'archivos' && (
              <section className={styles.block}>
                <div className={styles.blockHeader}>
                  <h3>Archivos y fotos ({totalArchivos})</h3>
                  <div className={styles.fileBtnRow}>
                    <button
                      type="button"
                      className={styles.uploadTextBtn}
                      onClick={() => setShowFileCamera(true)}
                      disabled={uploadingFile}
                    >
                      <Camera size={15} /> Tomar foto
                    </button>
                    <input
                      type="file"
                      id="fileUpload"
                      onChange={handleFileUpload}
                      style={{ display: 'none' }}
                      disabled={uploadingFile}
                    />
                    <label htmlFor="fileUpload" className={styles.uploadBtn}>
                      <Upload size={15} /> {uploadingFile ? 'Subiendo...' : 'Subir archivo'}
                    </label>
                  </div>
                </div>

                {totalArchivos === 0 ? (
                  <p className={styles.emptyBlock}>Sin archivos adjuntos todavía.</p>
                ) : (
                  <div className={styles.filesGrid}>
                    {(proyecto.archivos || []).map((file, idx) => {
                      const displayName = file.name || file.nombre || 'Archivo';
                      const isImg =
                        (file.type && file.type.startsWith('image/')) ||
                        /\.(webp|jpe?g|png|gif|bmp)$/i.test(displayName || file.url || '');
                      const thumbUrl = isImg ? getCloudinaryThumbUrl(file.url, 420) : file.url;
                      return (
                        <div key={file.url || file.path || idx} className={styles.fileCard}>
                          {isImg ? (
                            <div
                              className={styles.filePreview}
                              style={{ backgroundImage: `url(${thumbUrl})` }}
                              onClick={() => setPreviewImage({ url: file.url, name: displayName })}
                              title="Ver imagen"
                            />
                          ) : (
                            <div className={styles.filePreviewIcon}><FileText size={24} /></div>
                          )}
                          <div className={styles.fileInfo}>
                            {isImg ? (
                              <button
                                type="button"
                                onClick={() => setPreviewImage({ url: file.url, name: displayName })}
                                className={styles.fileNameBtn}
                              >
                                {displayName}
                              </button>
                            ) : (
                              <a href={file.url} target="_blank" rel="noopener noreferrer" className={styles.fileName}>
                                {displayName}
                              </a>
                            )}
                            <span className={styles.fileSize}>{((file.size || 0) / 1024).toFixed(1)} KB</span>
                          </div>
                          <div className={styles.fileActions}>
                            <a href={file.url} target="_blank" rel="noopener noreferrer" title="Descargar">
                              <DownloadCloud size={15} />
                            </a>
                            <button type="button" onClick={() => handleFileDelete(file)} title="Eliminar">
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {activeTab === 'comentarios' && (
              <section className={styles.block}>
                <form onSubmit={handleAddComentario} className={styles.commentForm}>
                  {replyingTo && (
                    <div className={styles.replyBanner}>
                      <span>Respondiendo a <strong>{replyingTo.email}</strong></span>
                      <button type="button" onClick={() => setReplyingTo(null)}>Cancelar</button>
                    </div>
                  )}
                  <textarea
                    ref={textareaRef}
                    className={styles.textareaBox}
                    placeholder={replyingTo ? 'Escribe tu respuesta...' : 'Escribe un comentario o actualización...'}
                    rows={2}
                    value={nuevoComentario}
                    onChange={(e) => setNuevoComentario(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleAddComentario(e);
                      }
                    }}
                  />
                  <div className={styles.commentFormFoot}>
                    <button type="submit" className={styles.btnSubmitComment} disabled={!nuevoComentario.trim()}>
                      {replyingTo ? 'Enviar respuesta' : 'Publicar'}
                    </button>
                  </div>
                </form>

                <div className={styles.commentsList}>
                  {(() => {
                    const parsedMap = new Map();
                    comentarios.forEach((c) => parsedMap.set(c.id, { ...c, parsed: parseComment(c.texto) }));

                    const roots = [];
                    const childrenMap = new Map();
                    comentarios.forEach((c) => {
                      const parsed = parsedMap.get(c.id).parsed;
                      if (parsed.replyToId && parsedMap.has(parsed.replyToId)) {
                        if (!childrenMap.has(parsed.replyToId)) childrenMap.set(parsed.replyToId, []);
                        childrenMap.get(parsed.replyToId).push(c);
                      } else {
                        roots.push(c);
                      }
                    });
                    roots.sort((a, b) => new Date(b.fecha_creacion) - new Date(a.fecha_creacion));

                    const renderNode = (c, depth = 0) => {
                      const parsed = parsedMap.get(c.id).parsed;
                      const canEdit = c.autor_email === autorEmail;
                      const canDelete = isManager || c.autor_email === autorEmail;
                      const marginLeft = depth > 0 ? `${Math.min(depth * 18, 36)}px` : '0';
                      const replies = (childrenMap.get(c.id) || []).sort(
                        (a, b) => new Date(a.fecha_creacion) - new Date(b.fecha_creacion)
                      );

                      const enc = (proyecto.encargados || []).find(
                        (e) => (e.email && e.email === c.autor_email) || (e.nombre && e.nombre === c.autor_nombre)
                      );
                      const authorName =
                        c.autor_nombre ||
                        enc?.nombre ||
                        (c.autor_email?.includes('@') ? c.autor_email.split('@')[0] : c.autor_email) ||
                        'Usuario';

                      if (parsed.isDeleted && !isManager) {
                        return (
                          <div key={c.id}>
                            <div className={styles.commentItem} style={{ opacity: 0.55, marginLeft }}>
                              <div className={styles.commentHeader}>
                                <strong>{authorName}</strong>
                                <span className={styles.commentMetaRight}>{formatDateTimeVE(c.fecha_creacion)}</span>
                              </div>
                              <p className={styles.commentText}>(Mensaje eliminado)</p>
                            </div>
                            {replies.map((r) => renderNode(r, depth + 1))}
                          </div>
                        );
                      }

                      return (
                        <div key={c.id}>
                          <div className={styles.commentItem} style={{ marginLeft, opacity: parsed.isDeleted ? 0.65 : 1 }}>
                            <div className={styles.commentHeader}>
                              <strong>{authorName}</strong>
                              <div className={styles.commentMetaRight}>
                                <span>{formatDateTimeVE(c.fecha_creacion)}</span>
                                {!parsed.isDeleted && (
                                  <span className={styles.commentInlineActions}>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setReplyingTo({ id: c.id, email: authorName });
                                        setTimeout(() => textareaRef.current?.focus(), 80);
                                      }}
                                    >
                                      Responder
                                    </button>
                                    {canEdit && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingCommentId(c.id);
                                          setEditingCommentText(parsed.currentText);
                                        }}
                                      >
                                        Editar
                                      </button>
                                    )}
                                    {canDelete && (
                                      confirmCommentDeleteId === c.id ? (
                                        <>
                                          <button
                                            type="button"
                                            className={styles.dangerAction}
                                            onClick={() => handleDeleteComment(c.id, c.texto)}
                                          >
                                            Confirmar
                                          </button>
                                          <button type="button" onClick={() => setConfirmCommentDeleteId(null)}>
                                            No
                                          </button>
                                        </>
                                      ) : (
                                        <button
                                          type="button"
                                          className={styles.dangerAction}
                                          onClick={() => setConfirmCommentDeleteId(c.id)}
                                        >
                                          Eliminar
                                        </button>
                                      )
                                    )}
                                  </span>
                                )}
                              </div>
                            </div>

                            {editingCommentId === c.id ? (
                              <div className={styles.commentEditBox}>
                                <textarea
                                  value={editingCommentText}
                                  onChange={(e) => setEditingCommentText(e.target.value)}
                                />
                                <div className={styles.commentEditActions}>
                                  <button type="button" className={styles.btnSubmitComment} onClick={() => handleEditCommentSubmit(c.id, c.texto)}>
                                    Guardar
                                  </button>
                                  <button type="button" className={styles.btnCancelPlain} onClick={() => setEditingCommentId(null)}>
                                    Cancelar
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <>
                                <p className={styles.commentText}>
                                  {parsed.isDeleted && <strong className={styles.dangerAction}>(ELIMINADO) </strong>}
                                  {parsed.currentText}
                                  {parsed.isEdited && !parsed.isDeleted && (
                                    <span className={styles.editedMark}> (editado)</span>
                                  )}
                                </p>
                                {isManager && (parsed.isEdited || parsed.isDeleted) && parsed.originalText && (
                                  <div className={styles.originalBox}>
                                    <strong>Original:</strong> {parsed.originalText}
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                          {replies.map((r) => renderNode(r, depth + 1))}
                        </div>
                      );
                    };

                    return roots.map((r) => renderNode(r, 0));
                  })()}

                  {comentarios.length === 0 && (
                    <p className={styles.emptyBlock}>No hay comentarios todavía.</p>
                  )}
                </div>
              </section>
            )}
          </div>

          <aside className={styles.desktopRail}>
            <div className={styles.railGroup}>
              <h4>Equipo encargado</h4>
              {renderEncargadosBlock()}
            </div>

            {isManager && (
              <div className={styles.railGroup}>
                <h4>Gestión</h4>
                {proyecto.estado !== 'Archivado' && (
                  <button
                    type="button"
                    className={`${styles.railAction} ${styles.warning}`}
                    onClick={() => setConfirmArchive(true)}
                  >
                    <Archive size={15} />
                    <span>Archivar trabajo</span>
                  </button>
                )}
                <button
                  type="button"
                  className={`${styles.railAction} ${styles.danger}`}
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 size={15} />
                  <span>Cancelar trabajo</span>
                </button>
              </div>
            )}
          </aside>
        </div>
      </div>

      {confirmArchive && (
        <div className={styles.subOverlay} onClick={(e) => { e.stopPropagation(); setConfirmArchive(false); }}>
          <div className={styles.subModal} onClick={(e) => e.stopPropagation()}>
            <h3><Archive size={17} /> Archivar trabajo</h3>
            <p>Indica el motivo:</p>
            <textarea
              autoFocus
              value={archiveMotive}
              onChange={(e) => setArchiveMotive(e.target.value)}
              placeholder="Ej: Cliente pospuso para el próximo mes..."
            />
            <div className={styles.subActions}>
              <button type="button" className={styles.subBtnCancel} onClick={() => setConfirmArchive(false)}>
                Volver
              </button>
              <button
                type="button"
                className={`${styles.subBtnConfirm} ${styles.warn}`}
                onClick={handleArchiveProject}
                disabled={!archiveMotive.trim()}
              >
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDelete && (
        <div className={styles.subOverlay} onClick={(e) => { e.stopPropagation(); setConfirmDelete(false); }}>
          <div className={styles.subModal} onClick={(e) => e.stopPropagation()}>
            <h3><XCircle size={17} /> Cancelar trabajo</h3>
            <p>Indica el motivo de cancelación:</p>
            <textarea
              autoFocus
              value={cancelMotive}
              onChange={(e) => setCancelMotive(e.target.value)}
              placeholder="Ej: El cliente decidió no continuar..."
            />
            <div className={styles.subActions}>
              <button type="button" className={styles.subBtnCancel} onClick={() => setConfirmDelete(false)}>
                Volver
              </button>
              <button
                type="button"
                className={`${styles.subBtnConfirm} ${styles.danger}`}
                onClick={handleCancelProject}
                disabled={!cancelMotive.trim()}
              >
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}

      {previewImage && (
        <ImageLightbox
          src={previewImage.url}
          alt={previewImage.name}
          downloadName={previewImage.name}
          onClose={() => setPreviewImage(null)}
        />
      )}

      {showFileCamera && (
        <CameraCaptureModal
          title="Tomar foto para el trabajo"
          onCapture={(capturedFile) => handleFileUpload({ target: { files: [capturedFile] } })}
          onClose={() => setShowFileCamera(false)}
        />
      )}

      {levEditorOpen && (
        <LevantamientoEditorModal
          session={session}
          profile={authProfile}
          initialLev={linkedLev}
          linkedProyecto={proyecto}
          empleados={empleadosForLev}
          isAdmin={isAdmin}
          canConvert={false}
          canDelete={isManager}
          onClose={() => setLevEditorOpen(false)}
          onSaved={(savedLev, updatedProj) => {
            if (savedLev) setLinkedLev(savedLev);
            else setLinkedLev(null);
            if (updatedProj) {
              setProyecto(updatedProj);
              proyectoRef.current = updatedProj;
              onProjectUpdated?.(updatedProj);
            }
            flashMsg('Levantamiento actualizado', 'success', 2600);
          }}
        />
      )}
    </div>
  );
}
