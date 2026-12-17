import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../../supabase';
import { useAuth } from '../../context/AuthContext';
import { ROLES, isPropuestaApprover, canAccessTrabajos, isBoardManager } from '../../config/roles';
import {
  PROPUESTA_ESTADOS,
  fetchPropuestaDetail,
  sendPropuestaMessage,
  submitPropuestaVersion,
  reviewPropuestaVersion,
  updatePropuestaFields,
  convertPropuestaToProject,
  deletePropuesta
} from '../../services/propuestasService';

export function toLocalDatetimeInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function getPresetDatetime(daysAhead) {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  d.setHours(17, 0, 0, 0);
  return toLocalDatetimeInput(d.toISOString());
}

export function formatDatePartsVE(iso) {
  if (!iso) return { date: '', time: '' };
  const d = new Date(iso);
  if (isNaN(d.getTime())) return { date: '', time: '' };
  const date = d.toLocaleDateString('es-VE', {
    day: 'numeric',
    month: 'short',
    timeZone: 'America/Caracas'
  });
  const time = d.toLocaleTimeString('es-VE', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'America/Caracas'
  });
  return { date, time };
}

export function usePropuestaRoom({ propuestaId, disenadores = [], onClose, onChanged }) {
  const { session, profile } = useAuth();

  const rol = profile?.rol;
  const userId = session?.user?.id;
  const baseApprover = isPropuestaApprover(rol);
  const canConvertToJob = canAccessTrabajos(rol);
  const canDelete = [ROLES.MASTER, ROLES.DIRECCION_GENERAL, ROLES.DIRECTOR_COMERCIAL].includes(rol);

  const [propuesta, setPropuesta] = useState(null);
  const isApprover =
    baseApprover ||
    Boolean(
      rol === ROLES.LIDER_CREATIVO &&
        propuesta &&
        propuesta.creado_por === userId &&
        propuesta.disenador_id !== userId
    );
  const canReassign = Boolean(
    isApprover || isBoardManager(rol) || rol === ROLES.LIDER_CREATIVO
  );
  const [mensajes, setMensajes] = useState([]);
  const [versiones, setVersiones] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Chat
  const [chatText, setChatText] = useState('');
  const [chatFiles, setChatFiles] = useState([]);
  const [showRecorder, setShowRecorder] = useState(false);
  const [chatVoice, setChatVoice] = useState(null);
  const [sendingMsg, setSendingMsg] = useState(false);

  // Entrega de diseño
  const [versionFiles, setVersionFiles] = useState([]);
  const [versionNotes, setVersionNotes] = useState('');
  const [uploadingVersion, setUploadingVersion] = useState(false);

  // Revisión
  const [changesVersionId, setChangesVersionId] = useState(null);
  const [changesComment, setChangesComment] = useState('');
  const [changesVoice, setChangesVoice] = useState(null);
  const [reviewingId, setReviewingId] = useState(null);

  // Edición de brief
  const [isEditing, setIsEditing] = useState(false);
  const [editEmpresa, setEditEmpresa] = useState('');
  const [editTitulo, setEditTitulo] = useState('');
  const [editFecha, setEditFecha] = useState('');
  const [editUrgente, setEditUrgente] = useState(false);
  const [editDesc, setEditDesc] = useState('');
  const [editMedidas, setEditMedidas] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Producción / acciones
  const [columnaDestino, setColumnaDestino] = useState('Sin Asignar');
  const [actionLoading, setActionLoading] = useState(false);

  const messagesEndRef = useRef(null);

  const loadDetail = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const data = await fetchPropuestaDetail(propuestaId);
      setPropuesta(data.propuesta);
      setMensajes(data.mensajes);
      setVersiones(data.versiones);
      setError('');
    } catch (err) {
      setError(err.message || 'No se pudo cargar la propuesta.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [propuestaId]);

  useEffect(() => {
    let active = true;
    fetchPropuestaDetail(propuestaId)
      .then((data) => {
        if (!active) return;
        setPropuesta(data.propuesta);
        setMensajes(data.mensajes);
        setVersiones(data.versiones);
        setError('');
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || 'No se pudo cargar la propuesta.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const channel = supabase
      .channel(`propuesta_room_${propuestaId}_${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'propuestas_diseno', filter: `id=eq.${propuestaId}` }, () => loadDetail(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'propuesta_mensajes', filter: `propuesta_id=eq.${propuestaId}` }, () => loadDetail(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'propuesta_versiones', filter: `propuesta_id=eq.${propuestaId}` }, () => loadDetail(true))
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [propuestaId, loadDetail]);

  const startEditing = () => {
    if (!propuesta) return;
    setEditEmpresa(propuesta.cliente_empresa || '');
    setEditTitulo(propuesta.titulo || '');
    setEditFecha(toLocalDatetimeInput(propuesta.fecha_limite));
    setEditUrgente(propuesta.prioridad === 'urgente');
    setEditDesc(propuesta.descripcion || '');
    setEditMedidas(propuesta.hoja_levantamiento?.medidas || '');
    setIsEditing(true);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editEmpresa.trim() || !editTitulo.trim()) {
      setError('Cliente y trabajo son obligatorios.');
      return;
    }
    setSavingEdit(true);
    setError('');
    try {
      const nextPrioridad = editUrgente ? 'urgente' : 'normal';
      const nextFechaLimite = editUrgente
        ? null
        : editFecha
        ? new Date(editFecha).toISOString()
        : null;

      const nextHoja = { ...(propuesta.hoja_levantamiento || {}) };
      if (editMedidas.trim()) nextHoja.medidas = editMedidas.trim();
      else delete nextHoja.medidas;

      await updatePropuestaFields({
        session,
        propuestaId,
        updates: {
          cliente_empresa: editEmpresa.trim(),
          titulo: editTitulo.trim(),
          descripcion: editDesc.trim(),
          prioridad: nextPrioridad,
          fecha_limite: nextFechaLimite,
          hoja_levantamiento: nextHoja
        },
        auditLabel: 'Editó datos/medidas de propuesta'
      });

      setIsEditing(false);
      await loadDetail(true);
      onChanged?.();
    } catch (err) {
      setError(err.message || 'No se pudieron guardar los cambios.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleSendChat = async (e) => {
    e.preventDefault();
    if (!chatText.trim() && !chatVoice && chatFiles.length === 0) return;

    setSendingMsg(true);
    setError('');
    try {
      await sendPropuestaMessage({
        session,
        propuestaId,
        text: chatText,
        voiceNote: chatVoice,
        files: chatFiles
      });
      setChatText('');
      setChatFiles([]);
      setChatVoice(null);
      setShowRecorder(false);
      await loadDetail(true);
    } catch (err) {
      setError(err.message || 'No se pudo enviar el mensaje.');
    } finally {
      setSendingMsg(false);
    }
  };

  const handleUploadVersion = async (e) => {
    e.preventDefault();
    if (versionFiles.length === 0) return;

    setUploadingVersion(true);
    setError('');
    try {
      await submitPropuestaVersion({
        session,
        propuestaId,
        files: versionFiles,
        notas: versionNotes
      });
      setVersionFiles([]);
      setVersionNotes('');
      await loadDetail(true);
      onChanged?.();
      return true;
    } catch (err) {
      setError(err.message || 'No se pudo subir la entrega.');
      return false;
    } finally {
      setUploadingVersion(false);
    }
  };

  const handleQuickApprove = async (version) => {
    setReviewingId(version.id);
    setError('');
    try {
      await reviewPropuestaVersion({
        session,
        propuesta,
        versionId: version.id,
        versionNum: version.version_num,
        decision: 'aprobado'
      });
      setChangesVersionId(null);
      await loadDetail(true);
      onChanged?.();
    } catch (err) {
      setError(err.message || 'No se pudo aprobar.');
    } finally {
      setReviewingId(null);
    }
  };

  const handleSubmitChanges = async (version) => {
    if (!changesComment.trim() && !changesVoice) {
      setError('Escribe o graba un audio indicando qué cambiar.');
      return;
    }
    setReviewingId(version.id);
    setError('');
    try {
      await reviewPropuestaVersion({
        session,
        propuesta,
        versionId: version.id,
        versionNum: version.version_num,
        decision: 'cambios_solicitados',
        comentario: changesComment,
        voiceNote: changesVoice
      });
      setChangesVersionId(null);
      setChangesComment('');
      setChangesVoice(null);
      await loadDetail(true);
      onChanged?.();
    } catch (err) {
      setError(err.message || 'No se pudo solicitar cambios.');
    } finally {
      setReviewingId(null);
    }
  };

  const handleReassignDesigner = async (newDesignerId) => {
    setActionLoading(true);
    setError('');
    try {
      const updates = {
        disenador_id: newDesignerId || null,
        ...(propuesta.estado === 'por_asignar' && newDesignerId ? { estado: 'en_diseno' } : {})
      };
      await updatePropuestaFields({
        session,
        propuestaId,
        updates,
        auditLabel: 'Reasignó diseñador de propuesta'
      });
      const targetName = disenadores.find((d) => d.id === newDesignerId)?.nombre;
      await supabase.from('propuesta_mensajes').insert([
        {
          propuesta_id: propuestaId,
          autor_id: userId,
          tipo: 'sistema',
          contenido: targetName
            ? propuesta.disenador_id
              ? `Reasignó el diseño a ${targetName}.`
              : `Asignó el diseño a ${targetName}.`
            : 'Dejó el diseño sin asignar.'
        }
      ]);
      await loadDetail(true);
      onChanged?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setActionLoading(false);
    }
  };

  const handleMarkState = async (nuevoEstado, label) => {
    setActionLoading(true);
    setError('');
    try {
      await updatePropuestaFields({ session, propuestaId, updates: { estado: nuevoEstado }, auditLabel: label });
      await supabase.from('propuesta_mensajes').insert([
        {
          propuesta_id: propuestaId,
          autor_id: userId,
          tipo: 'sistema',
          contenido:
            nuevoEstado === 'presentado_cliente'
              ? 'Marcada como presentada al cliente.'
              : 'No aprobada por el cliente.'
        }
      ]);
      await loadDetail(true);
      onChanged?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setActionLoading(false);
    }
  };

  const handleConvertToProject = async (extraData = null) => {
    if (!canConvertToJob) return false;
    setActionLoading(true);
    setError('');
    try {
      const approvedVer = versiones.find((v) => v.estado_revision === 'aprobado') || versiones[0] || null;
      await convertPropuestaToProject({
        session,
        propuesta,
        approvedVersion: approvedVer,
        columnaDestino,
        extraData
      });
      await loadDetail(true);
      onChanged?.();
      return true;
    } catch (err) {
      setError(err.message || 'No se pudo crear el trabajo.');
      return false;
    } finally {
      setActionLoading(false);
    }
  };

  const handleDelete = async () => {
    setActionLoading(true);
    try {
      await deletePropuesta({ session, propuesta });
      onChanged?.();
      onClose();
    } catch (err) {
      setError(err.message || 'No se pudo eliminar.');
      setActionLoading(false);
    }
  };

  const est = propuesta ? (PROPUESTA_ESTADOS[propuesta.estado] || PROPUESTA_ESTADOS.en_diseno) : PROPUESTA_ESTADOS.en_diseno;
  const isClosed = Boolean(propuesta && ['convertido_proyecto', 'rechazado_cliente'].includes(propuesta.estado));
  const isDesignerRoleView = Boolean(
    rol === ROLES.DISENADOR ||
      (rol === ROLES.LIDER_CREATIVO && Boolean(propuesta && propuesta.disenador_id === userId)) ||
      (!isApprover && rol !== ROLES.LIDER_CREATIVO && propuesta && propuesta.disenador_id === userId && propuesta.creado_por !== userId)
  );

  return {
    session,
    profile,
    rol,
    userId,
    isApprover,
    canReassign,
    canConvertToJob,
    canDelete,
    isDesignerRoleView,
    propuesta,
    mensajes,
    versiones,
    loading,
    error,
    setError,
    est,
    isClosed,
    messagesEndRef,
    // Chat
    chatText,
    setChatText,
    chatFiles,
    setChatFiles,
    showRecorder,
    setShowRecorder,
    chatVoice,
    setChatVoice,
    sendingMsg,
    handleSendChat,
    // Entregas
    versionFiles,
    setVersionFiles,
    versionNotes,
    setVersionNotes,
    uploadingVersion,
    handleUploadVersion,
    // Revisiones
    changesVersionId,
    setChangesVersionId,
    changesComment,
    setChangesComment,
    changesVoice,
    setChangesVoice,
    reviewingId,
    handleQuickApprove,
    handleSubmitChanges,
    // Editor
    isEditing,
    setIsEditing,
    editEmpresa,
    setEditEmpresa,
    editTitulo,
    setEditTitulo,
    editFecha,
    setEditFecha,
    editUrgente,
    setEditUrgente,
    editDesc,
    setEditDesc,
    editMedidas,
    setEditMedidas,
    savingEdit,
    startEditing,
    handleSaveEdit,
    // Producción y gestión
    columnaDestino,
    setColumnaDestino,
    actionLoading,
    handleReassignDesigner,
    handleMarkState,
    handleConvertToProject,
    handleDelete
  };
}
