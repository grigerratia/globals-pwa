import { useState, useEffect, useRef } from 'react';
import { validateProjectMove, formatDateVE, formatDateTimeVE } from '../../utils/kanbanRules';
import { useAuth } from '../../context/AuthContext';
import { isBoardManager, isMaster as isMasterRol } from '../../config/roles';
import { supabase } from '../../supabase';
import { X, XCircle, Layout, Edit2, Check, AlignLeft, CheckSquare, MessageSquare, Trash2, MessageCircle, Users, AlertTriangle, Archive, Paperclip, Upload, FileText, DownloadCloud, Palette, CheckCircle, MoreVertical, Clock, Camera } from "lucide-react";
import styles from './ProjectDetailModal.module.scss';
import AssignEmployeeSelect from './AssignEmployeeSelect';
import CustomSelect from '../CustomSelect/CustomSelect';
import { isImageFile, prepareImageFile } from '../../utils/safeImageUpload';
import { uploadMediaFile, deleteMediaItems, getCloudinaryThumbUrl } from '../../services/mediaService';
import CameraCaptureModal from '../Common/CameraCaptureModal';
import ImageLightbox from '../Common/ImageLightbox';
import { logAudit } from '../../utils/audit';
import LevantamientoFormModal from './LevantamientoFormModal';


const SYSTEM_TAG_REGEX = /\[(WJID:[^\]]+|D[ÍI]AS ESTIMADOS FASE ACTUAL:\s*\d+)\]/gi;
const stripSystemTags = (text) =>
  String(text || "")
    .replace(SYSTEM_TAG_REGEX, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
const mergeSystemTags = (cleanText, originalText) => {
  const tags = String(originalText || "").match(SYSTEM_TAG_REGEX) || [];
  const trimmed = String(cleanText || "").trim();
  if (tags.length === 0) return trimmed;
  return trimmed ? `${trimmed}\n\n${tags.join("\n")}` : tags.join("\n");
};

export default function ProjectDetailModal({ proyectoId, estados, onClose, onProjectUpdated, onProjectDeleted, session }) {
  const { profile: authProfile } = useAuth();
  const [proyecto, setProyecto] = useState(null);
  const proyectoRef = useRef(null);
  useEffect(() => {
    proyectoRef.current = proyecto;
  }, [proyecto]);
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

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = 'auto';
    };
  }, []);
  const [showLevantamiento, setShowLevantamiento] = useState(false);
  const [isEditingClient, setIsEditingClient] = useState(false);
  const [activeTab, setActiveTab] = useState("resumen");
  const [showActionsMenu, setShowActionsMenu] = useState(false);
  const [notasDraft, setNotasDraft] = useState("");
  const notasFocusedRef = useRef(false);
  useEffect(() => {
    if (!notasFocusedRef.current && proyecto) {
      setNotasDraft(stripSystemTags(proyecto.notas));
    }
  }, [proyecto?.id, proyecto?.notas]);

  const autorEmail = session?.user?.email || 'Usuario';

  const [msg, setMsg] = useState({ text: '', type: '' });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [motivePrompt, setMotivePrompt] = useState(null);
  const [diasEstimadosPrompt, setDiasEstimadosPrompt] = useState(null);
  const [confirmPrompt, setConfirmPrompt] = useState(null);
  const [archiveMotive, setArchiveMotive] = useState('');
  const [cancelMotive, setCancelMotive] = useState('');

  const [empleadosList, setEmpleadosList] = useState([]);
  const [selectedMaterialEmpId, setSelectedMaterialEmpId] = useState('');
  const [manualMaterialEmpName, setManualMaterialEmpName] = useState('');
  const [selectedDisenoEmpId, setSelectedDisenoEmpId] = useState('');
  const [manualDisenoEmpName, setManualDisenoEmpName] = useState('');

  const promptAutoAdvance = (nextColName, milestoneName, extraProjectData = {}) => {
    const matchedCol = estados?.find(e => e.toLowerCase() === nextColName.toLowerCase()) || nextColName;
    setConfirmPrompt({
      title: 'Hito Completado',
      message: `Has completado "${milestoneName}". ¿Deseas avanzar automáticamente este proyecto a la etapa "${matchedCol}"?`,
      confirmText: `Avanzar a ${matchedCol}`,
      cancelText: 'Mantener en fase actual',
      variant: 'primary',
      onConfirm: () => handleChange('estado', matchedCol, extraProjectData)
    });
  };

  useEffect(() => {
    const fetchDatos = async () => {
      const { data: proyData, error: proyError } = await supabase.from('proyectos').select('*').eq('id', proyectoId).single();
      if (!proyError && proyData) {
        setProyecto(proyData);
        proyectoRef.current = proyData;
      }
      
      const { data: comData, error: comError } = await supabase.from('comentarios').select('*').eq('proyecto_id', proyectoId).order('fecha_creacion', { ascending: false });
      if (!comError && comData) {
        setComentarios(comData);
      }

      const { data: empData } = await supabase.rpc('get_empleados');
      if (empData) {
        setEmpleadosList(empData.filter(e => !e.rol?.toLowerCase().includes('master')));
      }

      setCargando(false);
    };
    fetchDatos();

    const handleLocalProjectChange = (e) => {
      const changedId = e.detail?.id || e.detail?.payload?.id;
      if (changedId === proyectoId || !changedId) {
        fetchDatos();
      }
    };
    window.addEventListener('globals:proyectos-changed', handleLocalProjectChange);

    const channel = supabase.channel(`proyecto_detail_${proyectoId}_${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'proyectos', filter: `id=eq.${proyectoId}` }, () => {
         fetchDatos();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'comentarios', filter: `proyecto_id=eq.${proyectoId}` }, (payload) => {
         if (payload.eventType === 'INSERT') {
           setComentarios(prev => prev.some(c => c.id === payload.new.id) ? prev : [payload.new, ...prev]);
         } else if (payload.eventType === 'UPDATE') {
           setComentarios(prev => prev.map(c => c.id === payload.new.id ? payload.new : c));
         } else if (payload.eventType === 'DELETE') {
           setComentarios(prev => prev.filter(c => c.id !== payload.old.id));
         }
      })
      .subscribe();

    return () => {
      window.removeEventListener('globals:proyectos-changed', handleLocalProjectChange);
      supabase.removeChannel(channel);
    };
  }, [proyectoId]);

  
  const handleEditCommentSubmit = async (cId, oldRawText) => {
    if (!editingCommentText.trim()) return;
    let finalTexto = editingCommentText;
    const hasOriginal = oldRawText.match(/\[ORIGINAL:[\s\S]*?\]/);
    if (!hasOriginal) {
      finalTexto = `${editingCommentText}\n[ORIGINAL: ${oldRawText}]`;
    } else {
      const orig = oldRawText.match(/(\[ORIGINAL:[\s\S]*?\])/)[1];
      finalTexto = `${editingCommentText}\n${orig}`;
    }
    const { error } = await supabase.from('comentarios').update({ texto: finalTexto }).eq('id', cId);
    if (!error) {
      setComentarios(prev => prev.map(c => c.id === cId ? { ...c, texto: finalTexto } : c));
      setEditingCommentId(null);
    }
  };

  const handleDeleteComment = async (cId, oldRawText) => {
    setConfirmPrompt({
      title: 'Eliminar Comentario',
      message: '¿Estás seguro de que deseas eliminar este comentario?',
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
      variant: 'danger',
      onConfirm: async () => {
        const finalTexto = `[DELETED] ${oldRawText}`;
        const { error } = await supabase.from('comentarios').update({ texto: finalTexto }).eq('id', cId);
        if (!error) setComentarios(prev => prev.map(c => c.id === cId ? { ...c, texto: finalTexto } : c));
      }
    });
  };

  const parseComment = (rawText) => {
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
  };

  const handleAddComentario = async (e) => {
    e.preventDefault();
    if (!nuevoComentario.trim()) return;

    const finalString = replyingTo ? `[REPLY_TO:${replyingTo.id}] ${nuevoComentario}` : nuevoComentario;
    const autorNombre = session?.user?.user_metadata?.nombre || session?.user?.user_metadata?.full_name || session?.user?.email || 'Usuario';
    const autorRol = session?.user?.user_metadata?.rol || '';
    
    let insertPayload = {
      proyecto_id: proyectoId,
      texto: finalString,
      autor_email: autorEmail,
      autor_nombre: autorNombre,
      autor_rol: autorRol
    };

    let { data, error } = await supabase.from('comentarios').insert([insertPayload]).select();

    // Fallback escalonado si autor_rol o autor_nombre no existen aún en Supabase
    if (error && (error.code === 'PGRST204' || error.message?.includes('column') || error.message?.includes('autor_'))) {
      delete insertPayload.autor_rol;
      let retry = await supabase.from('comentarios').insert([insertPayload]).select();
      if (retry.error && (retry.error.code === 'PGRST204' || retry.error.message?.includes('column') || retry.error.message?.includes('autor_'))) {
        delete insertPayload.autor_nombre;
        retry = await supabase.from('comentarios').insert([insertPayload]).select();
      }
      data = retry.data;
      error = retry.error;
    }

    if (!error && data) {
      setComentarios(prev => prev.some(c => c.id === data[0].id) ? prev : [data[0], ...prev]);
      setNuevoComentario('');
      setReplyingTo(null);
      await logAudit(session, "Añadió comentario a proyecto", { proyecto_id: proyectoId, titulo: proyecto.titulo });
    } else {
      console.error(error);
      setMsg({ text: 'Error al guardar comentario: ' + (error?.message || 'Error desconocido'), type: 'error' });
      setTimeout(() => setMsg({ text: '', type: '' }), 4000);
    }
  };

  const handleChange = async (field, value, extraCurrentProject = {}) => {
    const currentProy = { ...(proyectoRef.current || proyecto), ...extraCurrentProject };
    if (field === 'estado') {
       const validation = validateProjectMove(currentProy, value, estados, session, authProfile?.rol);
       
       if (!validation.isValid) {
         setMsg({ text: validation.error, type: 'error' });
         setTimeout(() => setMsg({ text: '', type: '' }), 5000);
         return; // Revert select visual state (React state wasn't updated so it snaps back)
       }

       const executeStateChange = async (motive = null, notasExtras = null, overrideNotas = null) => {
         const updates = { estado: value };
         if (motive) updates.motivo_cancelacion = motive;
         else if (validation.requiresMotive === null) updates.motivo_cancelacion = null;
         
         if (overrideNotas !== null) {
           updates.notas = overrideNotas;
         } else if (notasExtras) {
           updates.notas = currentProy.notas ? currentProy.notas + '\n\n' + notasExtras : notasExtras;
         } else {
           const isEntregadoOAdelante = value.toLowerCase() === 'entregado' ||
             value.toLowerCase().includes('pagado') ||
             value.toLowerCase().includes('cerrado') ||
             value === 'Archivado' ||
             value === 'Cancelado';
           if (isEntregadoOAdelante && currentProy.notas) {
             const clean = currentProy.notas.replace(/\[DÍAS ESTIMADOS FASE ACTUAL: \d+\]\n?/g, '').trim();
             if (clean !== currentProy.notas) {
               updates.notas = clean;
             }
           }
         }

         const findIdx = (str) => estados.findIndex(e => e.toLowerCase().includes(str.toLowerCase()));
         const disenoIdx = findIdx('diseño');
         const destIdx = estados.indexOf(value);
         const origenIdx = estados.indexOf(currentProy.estado);
         if (disenoIdx !== -1 && destIdx > disenoIdx && origenIdx < disenoIdx && !currentProy.diseno_terminado) {
           updates.diseno_terminado = true;
           updates.diseno_aprobado_cliente = true;
         }

         updates.fecha_ultima_actualizacion = new Date().toISOString();
         updates.dias_estancado = 0;

         const updatedFull = { ...currentProy, ...updates };
         proyectoRef.current = updatedFull;
         setProyecto(updatedFull);
         const { error } = await supabase.from('proyectos').update(updates).eq('id', proyectoId);
         if (!error) {
           onProjectUpdated(updatedFull);
           await logAudit(session, 'Cambió estado de proyecto', { proyecto_id: proyectoId, titulo: currentProy.titulo, nuevo_estado: value });
           setMsg({ text: 'Estado actualizado', type: 'success' });
           setTimeout(() => setMsg({ text: '', type: '' }), 3000);
         }
       };

       if (validation.requiresMotive) {
         setMotivePrompt({
           title: `Motivo de ${validation.requiresMotive}`,
           onConfirm: (motive) => {
             executeStateChange(motive);
             setMotivePrompt(null);
           },
           onCancel: () => setMotivePrompt(null)
         });
       } else if (validation.isRetroceso) {
         setMotivePrompt({
           title: 'Motivo de Retroceso',
           onConfirm: (motive) => {
             const notaAnadida = `[RETROCESO] De "${currentProy.estado}" a "${value}": ${motive}`;
             executeStateChange(null, notaAnadida);
             setMotivePrompt(null);
           },
           onCancel: () => setMotivePrompt(null)
         });
       } else if (validation.requiresDias) {
         const isInstalacion = value.toLowerCase().includes('instalación') || value.toLowerCase().includes('instalacion');
         const fechaInstalacionStr = currentProy.fecha_instalacion;

         let diasEsperaInstalacion = 0;
         if (isInstalacion && fechaInstalacionStr) {
           const hoy = new Date();
           hoy.setHours(0, 0, 0, 0);
           const parts = fechaInstalacionStr.split('-');
           if (parts.length === 3) {
             const fInst = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
             fInst.setHours(0, 0, 0, 0);
             const diffTime = fInst.getTime() - hoy.getTime();
             const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
             diasEsperaInstalacion = diffDays > 0 ? diffDays : 0;
           }
         }

         setDiasEstimadosPrompt({
           columna: value,
           isInstalacion,
           fechaInstalacion: fechaInstalacionStr,
           diasEspera: diasEsperaInstalacion,
           error: null,
           onConfirm: (diasIngresados) => {
             const totalDias = isInstalacion ? (diasEsperaInstalacion + diasIngresados) : diasIngresados;
             if (currentProy.fecha_entrega) {
               const entrega = new Date(currentProy.fecha_entrega + 'T00:00:00');
               const estimadoDate = new Date();
               estimadoDate.setDate(estimadoDate.getDate() + totalDias);
               if (estimadoDate > entrega) {
                 setDiasEstimadosPrompt(prev => ({ 
                   ...prev, 
                   error: `Los días totales (${totalDias} días) superan la fecha de entrega final (${formatDateVE(currentProy.fecha_entrega)}). Introduce un número menor.` 
                 }));
                 return;
               }
             }
             const notaAnadida = `[DÍAS ESTIMADOS FASE ACTUAL: ${totalDias}]`;
             let cleanNotas = currentProy.notas ? currentProy.notas.replace(/\[DÍAS ESTIMADOS FASE ACTUAL: \d+\]\n?/g, '').trim() : '';
             const nuevasNotas = cleanNotas ? cleanNotas + '\n\n' + notaAnadida : notaAnadida;
             executeStateChange(null, null, nuevasNotas);
             setDiasEstimadosPrompt(null);
           },
           onCancel: () => setDiasEstimadosPrompt(null)
         });
       } else {
         executeStateChange();
       }
    } else {
      const updates = { [field]: value, fecha_ultima_actualizacion: new Date().toISOString() };
      const updatedFull = { ...currentProy, ...updates };
      proyectoRef.current = updatedFull;
      setProyecto(updatedFull);
      const { error } = await supabase.from('proyectos').update(updates).eq('id', proyectoId);
      if (!error) {
        onProjectUpdated(updatedFull);
        const fname = {
          titulo: 'título', cliente_nombre: 'persona de contacto', cliente_empresa: 'empresa/cliente',
          cliente_telefono: 'teléfono', notas: 'notas/descripción', presupuesto_aprobado: 'estado de presupuesto',
          materiales_comprados: 'estado de materiales', presupuesto_vendido: 'presupuesto vendido',
          costo_materiales: 'costo de materiales', costo_operativo: 'costo operativo', encargados: 'encargados'
        }[field] || field;
        if (field !== 'presupuesto_aprobado' && field !== 'materiales_comprados') {
          await logAudit(session, `Actualizó ${fname} de proyecto`, { proyecto_id: proyectoId, titulo: currentProy.titulo });
        }
      } else {
        setMsg({ text: `Error al actualizar ${field}: ` + error.message, type: 'error' });
        setTimeout(() => setMsg({ text: '', type: '' }), 5000);
      }
    }
  };

  const handleMultipleChange = async (updates) => {
    updates.fecha_ultima_actualizacion = new Date().toISOString();
    const updatedFull = { ...(proyectoRef.current || proyecto), ...updates };
    proyectoRef.current = updatedFull;
    setProyecto(updatedFull);
    const { error } = await supabase.from('proyectos').update(updates).eq('id', proyectoId);
    if (!error) {
      onProjectUpdated(updatedFull);
      await logAudit(session, `Actualizó detalles de materiales`, { proyecto_id: proyectoId, titulo: updatedFull.titulo });
    } else {
      setMsg({ text: `Error al actualizar: ` + error.message, type: 'error' });
      setTimeout(() => setMsg({ text: '', type: '' }), 5000);
    }
  };

  const handleSaveMaterialEncargados = async (updatedList) => {
    const currentProy = proyectoRef.current || proyecto;
    const updatedFull = {
      ...currentProy,
      encargados_materiales: updatedList,
      fecha_ultima_actualizacion: new Date().toISOString()
    };
    proyectoRef.current = updatedFull;
    setProyecto(updatedFull);

    // Intentamos actualizar directamente la columna encargados_materiales
    let { error } = await supabase.from('proyectos').update({
      encargados_materiales: updatedList,
      fecha_ultima_actualizacion: new Date().toISOString()
    }).eq('id', proyectoId);

    // Fallback si la columna no existe en Supabase (PGRST204)
    if (error && (error.code === 'PGRST204' || error.message?.includes('encargados_materiales'))) {
      console.warn("Columna encargados_materiales no encontrada, usando fallback en columna encargados:", error);
      const otherEncs = (currentProy.encargados || []).filter(e => !e.es_materiales && e.rol !== 'Materiales');
      const mergedEncs = [
        ...otherEncs,
        ...updatedList.map(e => ({ ...e, es_materiales: true }))
      ];
      const fbRes = await supabase.from('proyectos').update({
        encargados: mergedEncs,
        fecha_ultima_actualizacion: new Date().toISOString()
      }).eq('id', proyectoId);
      error = fbRes.error;
      if (!error) {
        const withMergedEncs = { ...updatedFull, encargados: mergedEncs };
        proyectoRef.current = withMergedEncs;
        setProyecto(withMergedEncs);
        onProjectUpdated(withMergedEncs);
        await logAudit(session, 'Actualizó encargados de materiales', { proyecto_id: proyectoId, titulo: currentProy.titulo });
        setMsg({ text: 'Encargados de materiales guardados', type: 'success' });
        setTimeout(() => setMsg({ text: '', type: '' }), 3500);
        return;
      }
    }

    if (!error) {
      onProjectUpdated(updatedFull);
      await logAudit(session, 'Actualizó encargados de materiales', { proyecto_id: proyectoId, titulo: currentProy.titulo });
      setMsg({ text: 'Encargados de materiales guardados', type: 'success' });
    } else {
      setMsg({ text: 'Error al guardar encargados: ' + error.message, type: 'error' });
    }
    setTimeout(() => setMsg({ text: '', type: '' }), 3500);
  };

  const handleAddMaterialEncargado = async () => {
    if (!selectedMaterialEmpId) return;

    let newEnc;
    if (selectedMaterialEmpId === 'externo') {
      if (!manualMaterialEmpName.trim()) {
        setMsg({ text: 'Ingresa el nombre del encargado', type: 'error' });
        setTimeout(() => setMsg({ text: '', type: '' }), 3000);
        return;
      }
      newEnc = { nombre: manualMaterialEmpName.trim(), rol: 'Externo' };
      setManualMaterialEmpName('');
    } else {
      const emp = empleadosList.find(e => e.id === selectedMaterialEmpId);
      if (!emp) return;
      newEnc = {
        id: emp.id,
        user_id: emp.id,
        nombre: emp.nombre || emp.email,
        email: emp.email,
        rol: emp.rol || 'Materiales',
        telefono: emp.telefono
      };
    }

    const currentList = (proyectoRef.current || proyecto)?.encargados_materiales || 
      ((proyectoRef.current || proyecto)?.encargados || []).filter(e => e.es_materiales || e.rol === 'Materiales');
    
    if (newEnc.user_id && currentList.some(e => (e.user_id || e.id) === newEnc.user_id)) {
      setMsg({ text: 'Esta persona ya está asignada como encargado de materiales', type: 'error' });
      setTimeout(() => setMsg({ text: '', type: '' }), 3000);
      return;
    }

    const updated = [...currentList, newEnc];
    setSelectedMaterialEmpId('');
    await handleSaveMaterialEncargados(updated);
  };

  const handleRemoveMaterialEncargado = async (indexToRemove) => {
    const currentList = (proyectoRef.current || proyecto)?.encargados_materiales || 
      ((proyectoRef.current || proyecto)?.encargados || []).filter(e => e.es_materiales || e.rol === 'Materiales');
    const updated = currentList.filter((_, idx) => idx !== indexToRemove);
    await handleSaveMaterialEncargados(updated);
  };

  const handleSaveDisenoEncargados = async (updatedList) => {
    const currentProy = proyectoRef.current || proyecto;
    const updatedFull = {
      ...currentProy,
      encargados_diseno: updatedList,
      fecha_ultima_actualizacion: new Date().toISOString()
    };
    proyectoRef.current = updatedFull;
    setProyecto(updatedFull);

    let { error } = await supabase.from('proyectos').update({
      encargados_diseno: updatedList,
      fecha_ultima_actualizacion: new Date().toISOString()
    }).eq('id', proyectoId);

    if (error && (error.code === 'PGRST204' || error.message?.includes('encargados_diseno'))) {
      console.warn("Columna encargados_diseno no encontrada, usando fallback en columna encargados:", error);
      const otherEncs = (currentProy.encargados || []).filter(e => !e.es_diseno && (!e.rol || !e.rol.toLowerCase().includes('diseñ')));
      const mergedEncs = [
        ...otherEncs,
        ...updatedList.map(e => ({ ...e, es_diseno: true, rol: e.rol || 'Diseño' }))
      ];
      const fbRes = await supabase.from('proyectos').update({
        encargados: mergedEncs,
        fecha_ultima_actualizacion: new Date().toISOString()
      }).eq('id', proyectoId);
      error = fbRes.error;
      if (!error) {
        const withMergedEncs = { ...updatedFull, encargados: mergedEncs };
        proyectoRef.current = withMergedEncs;
        setProyecto(withMergedEncs);
        onProjectUpdated(withMergedEncs);
        await logAudit(session, 'Actualizó diseñador de proyecto', { proyecto_id: proyectoId, titulo: currentProy.titulo });
        setMsg({ text: 'Diseñador guardado', type: 'success' });
        setTimeout(() => setMsg({ text: '', type: '' }), 3500);
        return;
      }
    }

    if (!error) {
      onProjectUpdated(updatedFull);
      await logAudit(session, 'Actualizó diseñador de proyecto', { proyecto_id: proyectoId, titulo: currentProy.titulo });
      setMsg({ text: 'Diseñador guardado', type: 'success' });
    } else {
      setMsg({ text: 'Error al guardar diseñador: ' + error.message, type: 'error' });
    }
    setTimeout(() => setMsg({ text: '', type: '' }), 3500);
  };

  const handleAddDisenoEncargado = async () => {
    if (!selectedDisenoEmpId) return;

    let newEnc;
    if (selectedDisenoEmpId === 'externo') {
      if (!manualDisenoEmpName.trim()) {
        setMsg({ text: 'Ingresa el nombre del diseñador', type: 'error' });
        setTimeout(() => setMsg({ text: '', type: '' }), 3000);
        return;
      }
      newEnc = { nombre: manualDisenoEmpName.trim(), rol: 'Diseñador Externo', es_diseno: true };
      setManualDisenoEmpName('');
    } else {
      const emp = empleadosList.find(e => e.id === selectedDisenoEmpId);
      if (!emp) return;
      newEnc = {
        id: emp.id,
        user_id: emp.id,
        nombre: emp.nombre || emp.email,
        email: emp.email,
        rol: emp.rol || 'Diseño',
        telefono: emp.telefono,
        es_diseno: true
      };
    }

    const currentList = (proyectoRef.current || proyecto)?.encargados_diseno || 
      ((proyectoRef.current || proyecto)?.encargados || []).filter(e => e.es_diseno || (e.rol && e.rol.toLowerCase().includes('diseñ')));
    
    if (newEnc.user_id && currentList.some(e => (e.user_id || e.id) === newEnc.user_id)) {
      setMsg({ text: 'Esta persona ya está asignada como diseñador', type: 'error' });
      setTimeout(() => setMsg({ text: '', type: '' }), 3000);
      return;
    }

    const updated = [...currentList, newEnc];
    setSelectedDisenoEmpId('');
    await handleSaveDisenoEncargados(updated);
  };

  const handleRemoveDisenoEncargado = async (indexToRemove) => {
    const currentList = (proyectoRef.current || proyecto)?.encargados_diseno || 
      ((proyectoRef.current || proyecto)?.encargados || []).filter(e => e.es_diseno || (e.rol && e.rol.toLowerCase().includes('diseñ')));
    const updated = currentList.filter((_, idx) => idx !== indexToRemove);
    await handleSaveDisenoEncargados(updated);
  };

  const handleCompleteProject = async () => {
    const destEstado =
      (estados || []).find((e) => {
        const l = e.toLowerCase();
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
      await logAudit(session, 'Culminó proyecto', { proyecto_id: proyectoId, titulo: proyecto.titulo, nuevo_estado: destEstado });
      onProjectUpdated?.({ ...proyecto, ...updates });
      onClose();
    } else {
      setMsg({ text: 'Error al culminar: ' + error.message, type: 'error' });
      setTimeout(() => setMsg({ text: '', type: '' }), 4000);
    }
  };

  const handleArchiveProject = async () => {
    const motivoFinal = archiveMotive.trim();

    const { data: colData } = await supabase.from('columnas').select('nombre').eq('nombre', 'Archivado').single();
    if (!colData) {
      const { error: insErr } = await supabase.from('columnas').insert([{ nombre: 'Archivado', orden: 998 }]);
      if (insErr) {
        setMsg({ text: 'Error creando estado: ' + insErr.message, type: 'error' });
        setConfirmArchive(false);
        return;
      }
    }

    const currentNotas = proyecto.notas || '';
    const dateStr = formatDateVE(new Date());
    const notasActualizadas = motivoFinal
      ? (currentNotas ? currentNotas + `\n\n[ARCHIVADO el ${dateStr}]: ${motivoFinal}` : `[ARCHIVADO el ${dateStr}]: ${motivoFinal}`)
      : currentNotas;

    const nowIso = new Date().toISOString();
    const { error } = await supabase
      .from('proyectos')
      .update({ estado: 'Archivado', notas: notasActualizadas, motivo_cancelacion: motivoFinal || null, fecha_ultima_actualizacion: nowIso })
      .eq('id', proyectoId);

    if (!error) {
      await logAudit(session, 'Archivó proyecto', { proyecto_id: proyectoId, titulo: proyecto.titulo, motivo: motivoFinal || null });
      onProjectUpdated({ ...proyecto, estado: 'Archivado', notas: notasActualizadas, motivo_cancelacion: motivoFinal || null, fecha_ultima_actualizacion: nowIso });
      setConfirmArchive(false);
      onClose();
    } else {
      setConfirmArchive(false);
      setMsg({ text: 'Error al archivar: ' + error.message, type: 'error' });
      setTimeout(() => setMsg({ text: '', type: '' }), 5000);
    }
  };

  const handleCancelProject = async () => {
    const motivoFinal = cancelMotive.trim();

    const { data: colData } = await supabase.from('columnas').select('nombre').eq('nombre', 'Cancelado').single();
    if (!colData) {
      const { error: insErr } = await supabase.from('columnas').insert([{ nombre: 'Cancelado', orden: 999 }]);
      if (insErr) {
        setMsg({ text: 'Error creando estado: ' + insErr.message, type: 'error' });
        setConfirmDelete(false);
        return;
      }
    }

    const { error } = await supabase
      .from('proyectos')
      .update({ estado: 'Cancelado', motivo_cancelacion: motivoFinal || null, fecha_ultima_actualizacion: new Date().toISOString() })
      .eq('id', proyectoId);

    if (!error) {
      await logAudit(session, 'Canceló proyecto', { proyecto_id: proyectoId, titulo: proyecto.titulo, motivo: motivoFinal || null });
      onProjectDeleted?.(proyectoId);
      onClose();
    } else {
      setConfirmDelete(false);
      setMsg({ text: 'Error al cancelar: ' + error.message, type: 'error' });
      setTimeout(() => setMsg({ text: '', type: '' }), 5000);
    }
  };

  const handleWhatsAppCliente = () => {
    if (!proyecto.cliente_telefono || proyecto.cliente_telefono.trim() === '') {
      setMsg({ text: 'No hay un teléfono registrado para este cliente.', type: 'error' });
      setTimeout(() => setMsg({ text: '', type: '' }), 3000);
      return;
    }
    const tel = proyecto.cliente_telefono.replace(/[^0-9]/g, '');
    const mensaje = `Hola, te escribo de Globals respecto a tu proyecto "${proyecto.titulo}".`;
    window.open(`https://wa.me/${tel}?text=${encodeURIComponent(mensaje)}`, '_blank');
  };

  const handleWhatsAppEquipo = () => {
    const mensaje = `🚨 *Aviso de Proyecto*\nEl proyecto "${proyecto.titulo}" está en la etapa "${proyecto.estado}". Por favor revisemos los siguientes pasos.`;
    window.open(`https://wa.me/?text=${encodeURIComponent(mensaje)}`, '_blank');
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
      
      setProyecto(prev => ({ ...prev, archivos: archivosActualizados }));
      await handleChange('archivos', archivosActualizados);
      
      setMsg({ text: 'Archivo subido con éxito', type: 'success' });
    } catch (error) {
      console.error(error);
      setMsg({ text: error?.message || 'Error al subir archivo', type: 'error' });
    } finally {
      setUploadingFile(false);
      setTimeout(() => setMsg({ text: '', type: '' }), 3000);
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
      
      setProyecto(prev => ({ ...prev, archivos: archivosActualizados }));
      await handleChange('archivos', archivosActualizados);

      setMsg({ text: 'Archivo eliminado', type: 'success' });
    } catch (error) {
      console.error(error);
      setMsg({ text: 'Error al eliminar archivo', type: 'error' });
    } finally {
      setTimeout(() => setMsg({ text: '', type: '' }), 3000);
    }
  };

  if (cargando || !proyecto) {
    return (
      <div className={styles.overlay} onClick={onClose}>
        <div className={styles.modal} onClick={e => e.stopPropagation()}>
          <p>Cargando detalles...</p>
        </div>
      </div>
    );
  }

  // Calculamos progreso del checklist
  const mats = proyecto.materiales || [];
  const totalChecks = mats.length;
  const checkedCount = mats.filter(m => m.comprado).length;
  const progressPercent = totalChecks === 0 ? 0 : (checkedCount / totalChecks) * 100;

  // Calculamos días estancado
  const hoy = new Date();
  const fechaUltima = new Date(proyecto.fecha_ultima_actualizacion);
  const diasEstancado = Math.floor((hoy - fechaUltima) / (1000 * 60 * 60 * 24));
  const esEstancado = diasEstancado >= 3;
  
  const currentUserId = session?.user?.id;
  const currentUserEmail = session?.user?.email?.toLowerCase();
  const userRole = session?.user?.user_metadata?.rol;

  const roleNormalized = (userRole || '').trim().toLowerCase();
  const isMaster = roleNormalized === 'masterusuario' || roleNormalized.includes('master');
  const isLiderAdmin = isMaster || 
                       roleNormalized.includes('admin') || 
                       roleNormalized.includes('rrhh') || 
                       roleNormalized.includes('administrativ');

  const isDirectorComercial = isMaster || roleNormalized.includes('comercial');
  const isGerenteOperaciones = isMaster || roleNormalized.includes('gerente de operaciones') || roleNormalized.includes('líder de operaciones') || roleNormalized.includes('lider de operaciones') || roleNormalized.includes('líder operativo') || roleNormalized.includes('lider operativo');
  const isAsistenteOperaciones = isMaster || roleNormalized.includes('asistente de operaciones') || roleNormalized.includes('producci');

  // El Asistente de operaciones y Masterusuario tienen los máximos privilegios
  const isLiderTriada = isMaster || isMasterRol(authProfile?.rol) || isBoardManager(authProfile?.rol) || isDirectorComercial || isGerenteOperaciones || isAsistenteOperaciones || roleNormalized.includes('operaciones');
  const canAssignEncargados = isMaster || isLiderTriada || isLiderAdmin;

  const formatRole = (r) => {
    if (r?.toLowerCase().includes('master')) return 'Masterusuario';
    if (r === 'Líder Comercial') return 'Director Comercial';
    if (r === 'Líder de Operaciones') return 'Gerente de Operaciones';
    if (r === 'Líder de Producción') return 'Asistente de Operaciones';
    if (r === 'Administración' || r === 'Administracion' || r === 'Líder de Administración') return 'Líder Administrativo y RRHH';
    return r;
  };

  const encargadosMateriales = (proyecto.encargados_materiales && Array.isArray(proyecto.encargados_materiales))
    ? proyecto.encargados_materiales
    : (proyecto.encargados || []).filter(e => e.es_materiales || e.rol === 'Materiales');

  const isEncargadoMat = encargadosMateriales.some(enc => 
    (enc.user_id && enc.user_id === currentUserId) ||
    (enc.id && enc.id === currentUserId) ||
    (enc.email && currentUserEmail && enc.email.toLowerCase() === currentUserEmail)
  );

  const canCheckMateriales = isMaster || isLiderAdmin || isEncargadoMat;

  const encargadosDiseno = (proyecto.encargados_diseno && Array.isArray(proyecto.encargados_diseno))
    ? proyecto.encargados_diseno
    : (proyecto.encargados || []).filter(e => e.es_diseno || (e.rol && e.rol.toLowerCase().includes('diseñ')));

  const isDisenadorAsignado = encargadosDiseno.some(enc => 
    (enc.user_id && enc.user_id === currentUserId) ||
    (enc.id && enc.id === currentUserId) ||
    (enc.email && currentUserEmail && enc.email.toLowerCase() === currentUserEmail)
  );

  const canCheckDiseno = isMaster || isLiderTriada || isDisenadorAsignado;
  const canViewFinances = isMaster || isLiderAdmin || isDirectorComercial;
  if (showLevantamiento) {
    return (
      <LevantamientoFormModal 
        proyecto={proyecto} 
        session={session}
        onProjectUpdated={(updatedProject) => {
          const wasInLevantamiento = (proyectoRef.current || proyecto)?.estado?.toLowerCase().includes('levantamiento');
          const hadNoLevantamiento = !(proyectoRef.current || proyecto)?.levantamiento_fecha;
          proyectoRef.current = updatedProject;
          setProyecto(updatedProject);
          onProjectUpdated(updatedProject);
          if (wasInLevantamiento && hadNoLevantamiento && updatedProject.levantamiento_fecha) {
            promptAutoAdvance('Diseño y Aprobación', 'Hoja de Levantamiento guardada', { levantamiento_fecha: updatedProject.levantamiento_fecha });
          }
        }}
        onClose={() => setShowLevantamiento(false)} 
      />
    );
  }

  let diasEstimadosNota = null;
  const isPostEntregado = ['entregado', 'pagado y cerrado', 'entregado y cerrado', 'archivado', 'cancelado'].some(s => (proyecto?.estado || '').toLowerCase().includes(s));
  if (proyecto && proyecto.notas && !isPostEntregado) {
    const match = proyecto.notas.match(/\[DÍAS ESTIMADOS FASE ACTUAL: (\d+)\]/);
    if (match) {
      const diasTotales = parseInt(match[1], 10);
      const hoy = new Date();
      const ultima = new Date(proyecto.fecha_ultima_actualizacion || proyecto.fecha_creacion);
      const diff = Math.floor((hoy - ultima) / 86400000);
      let restantes = diasTotales - diff;
      diasEstimadosNota = restantes >= 0 ? restantes : 0;
    }
  }

  const getInitials = (name) => {
    const parts = String(name || 'U').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[1][0]).toUpperCase();
  };

  const totalMateriales = (proyecto.materiales || []).length;
  const boughtMateriales = (proyecto.materiales || []).filter((m) => m.comprado).length;
  const totalArchivos = (proyecto.archivos || []).length;
  const totalComentarios = comentarios.length;
  const hasMotiveBanner =
    (proyecto.estado?.toLowerCase().includes('espera') ||
      proyecto.estado?.toLowerCase().includes('pausa') ||
      proyecto.estado === 'Archivado' ||
      proyecto.estado === 'Cancelado') &&
    Boolean(proyecto.motivo_cancelacion);
  const hasTopBanner = Boolean(hasMotiveBanner || msg.text);

  const renderEncargadosBlock = () => (
    <>
      <div className={styles.encargadosList}>
        {(proyecto.encargados || []).map((enc, idx) => (
          <div key={idx} className={styles.encargadoTag}>
            <span className={styles.encAvatar}>{getInitials(enc.nombre)}</span>
            <div className={styles.encTextCol}>
              <span className={styles.encName} title={enc.nombre}>{enc.nombre}</span>
              <span className={styles.encRole}>{formatRole(enc.rol)}</span>
            </div>
            {isLiderTriada && (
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

      {(isLiderTriada || (proyecto.encargados || []).some((e) => e.id === session?.user?.id)) && (
        <AssignEmployeeSelect
          onSelect={async (newEnc) => {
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
        {/* HEADER */}
        <header className={styles.header}>
          <div className={styles.headerTopRow}>
            <div className={styles.titleWrapper}>
              <textarea
                className={styles.titleInput}
                value={proyecto.titulo}
                rows={1}
                ref={(el) => {
                  if (el) {
                    el.style.height = 'auto';
                    el.style.height = el.scrollHeight + 'px';
                  }
                }}
                onChange={(e) => {
                  e.target.style.height = 'auto';
                  e.target.style.height = e.target.scrollHeight + 'px';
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
              <CustomSelect
                value={proyecto.estado}
                options={(estados || []).filter((e) => !/ocult/i.test(String(e || '')))}
                onChange={(val) => handleChange('estado', val)}
              />

              {diasEstimadosNota !== null && (
                <span className={`${styles.metaTag} ${styles.info}`}>
                  <Clock size={13} /> {diasEstimadosNota}d estimados
                </span>
              )}

              {esEstancado && (
                <span className={`${styles.metaTag} ${styles.warn}`}>
                  <AlertTriangle size={13} /> Sin movimiento {diasEstancado}d
                </span>
              )}
            </div>

            <div className={styles.mobileQuickBar}>
              {proyecto.estado !== 'Cancelado' && (
                <button
                  type="button"
                  className={`${styles.quickBtn} ${styles.quickNavy}`}
                  onClick={() => setShowLevantamiento(true)}
                >
                  <FileText size={15} />
                  <span>Levantamiento</span>
                </button>
              )}
              <button type="button" className={styles.quickBtn} onClick={handleWhatsAppCliente} title="WhatsApp Cliente">
                <MessageCircle size={15} color="#28A76E" />
                <span>Cliente</span>
              </button>

              {isLiderTriada && (
                <div className={styles.menuWrap}>
                  <button
                    type="button"
                    className={styles.quickBtn}
                    onClick={() => setShowActionsMenu((v) => !v)}
                    aria-label="Más acciones"
                  >
                    <MoreVertical size={16} />
                  </button>
                  {showActionsMenu && (
                    <>
                      <div className={styles.menuBackdrop} onClick={() => setShowActionsMenu(false)} />
                      <div className={styles.menuDropdown}>
                        {proyecto.estado !== 'Archivado' && (
                          <button
                            type="button"
                            className={styles.warnItem}
                            onClick={() => { setShowActionsMenu(false); setConfirmArchive(true); }}
                          >
                            <Archive size={15} /> Archivar proyecto
                          </button>
                        )}
                        <button
                          type="button"
                          className={styles.dangerItem}
                          onClick={() => { setShowActionsMenu(false); setConfirmDelete(true); }}
                        >
                          <Trash2 size={15} /> Cancelar proyecto
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {hasTopBanner && (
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

        <nav className={styles.tabBar} aria-label="Secciones del proyecto">
          <button
            type="button"
            className={`${styles.tabBtn} ${activeTab === 'resumen' ? styles.activeTab : ''}`}
            onClick={() => setActiveTab('resumen')}
          >
            <AlignLeft size={16} />
            <span>Resumen</span>
          </button>

          <button
            type="button"
            className={`${styles.tabBtn} ${activeTab === 'avance' ? styles.activeTab : ''}`}
            onClick={() => setActiveTab('avance')}
          >
            <CheckSquare size={16} />
            <span>Avance y Materiales</span>
            {totalMateriales > 0 && (
              <span className={styles.tabCount}>{boughtMateriales}/{totalMateriales}</span>
            )}
          </button>

          <button
            type="button"
            className={`${styles.tabBtn} ${activeTab === 'archivos' ? styles.activeTab : ''}`}
            onClick={() => setActiveTab('archivos')}
          >
            <Paperclip size={16} />
            <span>Archivos</span>
            <span className={styles.tabCount}>{totalArchivos}</span>
          </button>

          <button
            type="button"
            className={`${styles.tabBtn} ${activeTab === 'comentarios' ? styles.activeTab : ''}`}
            onClick={() => setActiveTab('comentarios')}
          >
            <MessageSquare size={16} />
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
                    <h3>Datos del cliente</h3>
                    <button
                      type="button"
                      className={`${styles.editToggleBtn} ${isEditingClient ? styles.saving : ''}`}
                      onClick={() => setIsEditingClient(!isEditingClient)}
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
                          value={proyecto.cliente_empresa || ''}
                          placeholder="Ej. Hato Grill"
                          onChange={(e) => setProyecto((prev) => ({ ...prev, cliente_empresa: e.target.value }))}
                          onBlur={(e) => handleChange('cliente_empresa', e.target.value)}
                        />
                      </div>
                      <div className={styles.clientField}>
                        <label>Persona de contacto</label>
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
                          type="text"
                          value={proyecto.cliente_telefono || ''}
                          placeholder="+58414..."
                          onChange={(e) => setProyecto((prev) => ({ ...prev, cliente_telefono: e.target.value }))}
                          onBlur={(e) => handleChange('cliente_telefono', e.target.value)}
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
                        <span className={styles.clientSummaryValue}>{proyecto.cliente_telefono || '—'}</span>
                      </div>
                      {proyecto.fecha_entrega && (
                        <div className={styles.clientSummaryItem}>
                          <span className={styles.clientSummaryLabel}>Fecha de entrega</span>
                          <span className={styles.clientSummaryValue}>{formatDateVE(proyecto.fecha_entrega)}</span>
                        </div>
                      )}
                    </div>
                  )}
                </section>

                <section className={styles.block}>
                  <div className={styles.blockHeader}>
                    <h3>Descripción y notas</h3>
                  </div>
                  <textarea
                    className={styles.textareaBox}
                    placeholder="Añadir detalles técnicos, medidas o instrucciones..."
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

                <section className={`${styles.block} ${styles.mobileOnlySection}`}>
                  <div className={styles.blockHeader}>
                    <h3>Equipo encargado</h3>
                  </div>
                  {renderEncargadosBlock()}
                </section>
              </>
            )}

            {activeTab === 'avance' && (
              <>
                <section className={styles.block}>
                  <div className={styles.blockHeader}>
                    <h3>Lista de materiales</h3>
                    {canCheckMateriales ? (
                      <span className={`${styles.permTag} ${styles.allowed}`}>
                        <Check size={12} /> Compras habilitadas
                      </span>
                    ) : (
                      <span className={`${styles.permTag} ${styles.readonly}`}>
                        Solo lectura
                      </span>
                    )}
                  </div>

                  {canAssignEncargados ? (
                    <div className={styles.inlineAssignBox}>
                      <span className={styles.inlineAssignLabel}>
                        <Users size={14} /> Encargado de compras
                      </span>
                      <div className={styles.chipsList}>
                        {encargadosMateriales.map((enc, idx) => (
                          <div key={idx} className={styles.personChip}>
                            <span className={styles.chipName}>{enc.nombre}</span>
                            {enc.rol && <span className={styles.chipRole}>{formatRole(enc.rol)}</span>}
                            <button
                              type="button"
                              title="Quitar encargado"
                              onClick={() => handleRemoveMaterialEncargado(idx)}
                            >
                              <X size={12} />
                            </button>
                          </div>
                        ))}
                        {encargadosMateriales.length === 0 && (
                          <span className={styles.emptyInline}>Sin comprador asignado.</span>
                        )}
                      </div>
                      <div className={styles.assignRow}>
                        <select
                          value={selectedMaterialEmpId}
                          onChange={(e) => setSelectedMaterialEmpId(e.target.value)}
                        >
                          <option value="">Asignar comprador...</option>
                          {empleadosList
                            .filter((emp) => !encargadosMateriales.some((enc) => (enc.user_id || enc.id) === emp.id))
                            .map((emp) => (
                              <option key={emp.id} value={emp.id}>
                                {emp.nombre || emp.email} ({emp.rol || 'General'})
                              </option>
                            ))}
                          <option value="externo">Persona externa...</option>
                        </select>
                        {selectedMaterialEmpId === 'externo' && (
                          <input
                            type="text"
                            placeholder="Nombre del comprador..."
                            value={manualMaterialEmpName}
                            onChange={(e) => setManualMaterialEmpName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddMaterialEncargado();
                              }
                            }}
                          />
                        )}
                        {selectedMaterialEmpId && (
                          <button type="button" onClick={handleAddMaterialEncargado}>
                            Asignar
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    encargadosMateriales.length > 0 && (
                      <div className={styles.readonlyAssignLine}>
                        <Users size={15} color="var(--gold-luxury)" />
                        <span>Compras: <strong>{encargadosMateriales.map((e) => e.nombre).join(', ')}</strong></span>
                      </div>
                    )
                  )}

                  {totalMateriales > 0 && (
                    <div className={styles.progressWrap}>
                      <div className={styles.progressBar}>
                        <div
                          className={`${styles.progressFill} ${progressPercent === 100 ? styles.progressComplete : ''}`}
                          style={{ width: `${progressPercent}%` }}
                        />
                      </div>
                      <span className={styles.progressPct}>{progressPercent}%</span>
                    </div>
                  )}

                  <div className={styles.checklist}>
                    {(proyecto.materiales || []).map((mat, index) => (
                      <label
                        key={index}
                        className={`${styles.checkItem} ${!canCheckMateriales ? styles.disabledCheckItem : ''}`}
                        onClick={(e) => {
                          if (!canCheckMateriales) {
                            e.preventDefault();
                            setMsg({
                              text: 'Solo el encargado de materiales asignado o Administración pueden marcar compras.',
                              type: 'error'
                            });
                            setTimeout(() => setMsg({ text: '', type: '' }), 4000);
                          }
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={mat.comprado || false}
                          disabled={!canCheckMateriales}
                          onChange={async (e) => {
                            if (!canCheckMateriales) return;
                            const mats = (proyecto.materiales || []).map((m) => ({ ...m }));
                            mats[index].comprado = e.target.checked;
                            const isAllBought = mats.length > 0 && mats.every((m) => m.comprado);
                            await handleMultipleChange({ materiales: mats, materiales_comprados: isAllBought });
                            const current = proyectoRef.current || proyecto;
                            if (isAllBought && (current?.estado?.toLowerCase().includes('logística') || current?.estado?.toLowerCase().includes('material'))) {
                              promptAutoAdvance('En Fabricación', 'Materiales en almacén / comprados', { materiales: mats, materiales_comprados: true });
                            }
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
                              const mats = (proyecto.materiales || []).filter((_, i) => i !== index);
                              const isAllBought = mats.length > 0 && mats.every((m) => m.comprado);
                              await handleMultipleChange({ materiales: mats, materiales_comprados: isAllBought });
                              const current = proyectoRef.current || proyecto;
                              if (isAllBought && (current?.estado?.toLowerCase().includes('logística') || current?.estado?.toLowerCase().includes('material'))) {
                                promptAutoAdvance('En Fabricación', 'Materiales en almacén / comprados', { materiales: mats, materiales_comprados: true });
                              }
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </label>
                    ))}
                  </div>

                  <div className={styles.addMaterialBox}>
                    <input
                      type="text"
                      placeholder="Añadir material (Ej. Acrílico 3mm...)"
                      id="new-material-input"
                      onKeyDown={async (e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (e.target.value.trim()) {
                            const mats = [...(proyecto.materiales || []), { nombre: e.target.value.trim(), comprado: false }];
                            await handleMultipleChange({ materiales: mats, materiales_comprados: false });
                            e.target.value = '';
                          }
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const input = document.getElementById('new-material-input');
                        if (input && input.value.trim()) {
                          const mats = [...(proyecto.materiales || []), { nombre: input.value.trim(), comprado: false }];
                          await handleMultipleChange({ materiales: mats, materiales_comprados: false });
                          input.value = '';
                        }
                      }}
                    >
                      Agregar
                    </button>
                  </div>
                </section>

                <section className={styles.block}>
                  <div className={styles.blockHeader}>
                    <h3>Diseño, instalación y pago</h3>
                  </div>

                  <div className={styles.inlineAssignBox}>
                    <span className={styles.inlineAssignLabel}>
                      <Palette size={14} /> Encargado de diseño
                    </span>
                    <div className={styles.chipsList}>
                      {encargadosDiseno.map((enc, idx) => (
                        <div key={idx} className={styles.personChip}>
                          <span className={styles.chipName}>{enc.nombre}</span>
                          {enc.rol && <span className={styles.chipRole}>{formatRole(enc.rol)}</span>}
                          {canAssignEncargados && (
                            <button type="button" title="Quitar diseñador" onClick={() => handleRemoveDisenoEncargado(idx)}>
                              <X size={12} />
                            </button>
                          )}
                        </div>
                      ))}
                      {encargadosDiseno.length === 0 && (
                        <span className={styles.emptyInline}>Sin diseñador asignado.</span>
                      )}
                    </div>

                    {canAssignEncargados && (
                      <div className={styles.assignRow}>
                        <select
                          value={selectedDisenoEmpId}
                          onChange={(e) => setSelectedDisenoEmpId(e.target.value)}
                        >
                          <option value="">Asignar diseñador...</option>
                          {empleadosList
                            .filter((emp) => !encargadosDiseno.some((enc) => (enc.user_id || enc.id) === emp.id))
                            .map((emp) => (
                              <option key={emp.id} value={emp.id}>
                                {emp.nombre || emp.email} ({emp.rol || 'General'})
                              </option>
                            ))}
                          <option value="externo">Diseñador externo...</option>
                        </select>
                        {selectedDisenoEmpId === 'externo' && (
                          <input
                            type="text"
                            placeholder="Nombre del diseñador..."
                            value={manualDisenoEmpName}
                            onChange={(e) => setManualDisenoEmpName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddDisenoEncargado();
                              }
                            }}
                          />
                        )}
                        {selectedDisenoEmpId && (
                          <button type="button" onClick={handleAddDisenoEncargado}>
                            Asignar
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className={styles.checklist}>
                    <label
                      className={`${styles.checkItem} ${!canCheckDiseno ? styles.disabledCheckItem : ''}`}
                      onClick={(e) => {
                        if (!canCheckDiseno) {
                          e.preventDefault();
                          setMsg({ text: 'Solo el Diseñador asignado o Dirección/Operaciones pueden marcar la aprobación del diseño.', type: 'error' });
                          setTimeout(() => setMsg({ text: '', type: '' }), 4000);
                        }
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={!!proyecto.diseno_aprobado_cliente}
                        disabled={!canCheckDiseno}
                        onChange={async (e) => {
                          if (!canCheckDiseno) return;
                          await handleChange('diseno_aprobado_cliente', e.target.checked);
                        }}
                      />
                      <span>Diseño aprobado por el cliente</span>
                    </label>

                    <div className={styles.dateRow}>
                      <span>Fecha de instalación</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <input
                          type="date"
                          value={proyecto.fecha_instalacion || ''}
                          onChange={async (e) => handleChange('fecha_instalacion', e.target.value)}
                        />
                        {proyecto.fecha_instalacion && (
                          <span style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)', fontWeight: 500 }}>
                            {formatDateVE(proyecto.fecha_instalacion)}
                          </span>
                        )}
                      </div>
                    </div>

                    <label className={styles.checkItem}>
                      <input
                        type="checkbox"
                        checked={!!proyecto.pagado_completo}
                        onChange={async (e) => {
                          await handleChange('pagado_completo', e.target.checked);
                        }}
                      />
                      <span>Pago cancelado por completo</span>
                    </label>
                  </div>
                </section>
              </>
            )}

            {activeTab === 'archivos' && (
              <section className={styles.block}>
                <div className={styles.blockHeader}>
                  <h3>Archivos y bocetos ({totalArchivos})</h3>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className={styles.uploadBtn}
                      style={{ background: 'var(--brand-green)' }}
                      onClick={() => setShowFileCamera(true)}
                      disabled={uploadingFile}
                    >
                      <Camera size={16} /> Tomar foto
                    </button>
                    <input
                      type="file"
                      id="fileUpload"
                      onChange={handleFileUpload}
                      style={{ display: 'none' }}
                      disabled={uploadingFile}
                    />
                    <label htmlFor="fileUpload" className={styles.uploadBtn}>
                      {uploadingFile ? <span className={styles.spinner} /> : <><Upload size={16} /> Subir archivo</>}
                    </label>
                  </div>
                </div>

                {totalArchivos === 0 ? (
                  <div className={styles.emptyBlock}>No hay archivos adjuntos todavía.</div>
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
                              style={{ backgroundImage: `url(${thumbUrl})`, cursor: 'zoom-in' }}
                              onClick={() => setPreviewImage({ url: file.url, name: displayName })}
                              title="Ver imagen con zoom"
                            />
                          ) : (
                            <div className={styles.filePreviewIcon}><FileText size={26} /></div>
                          )}
                          <div className={styles.fileInfo}>
                            {isImg ? (
                              <button
                                type="button"
                                onClick={() => setPreviewImage({ url: file.url, name: displayName })}
                                className={styles.fileName}
                                style={{ background: 'none', border: 'none', padding: 0, textAlign: 'left', cursor: 'pointer' }}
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
                              <DownloadCloud size={16} />
                            </a>
                            <button type="button" onClick={() => handleFileDelete(file)} title="Eliminar">
                              <Trash2 size={16} />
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
                  <div className={styles.commentBox}>
                    <textarea
                      ref={textareaRef}
                      placeholder={replyingTo ? 'Escribe tu respuesta...' : 'Escribe un comentario o actualización...'}
                      rows="2"
                      value={nuevoComentario}
                      onChange={(e) => setNuevoComentario(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          handleAddComentario(e);
                        }
                      }}
                    />
                  </div>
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

                    const isSuperUser = isLiderTriada;

                    const renderNode = (c, depth = 0) => {
                      const parsed = parsedMap.get(c.id).parsed;
                      const canEdit = c.autor_email === autorEmail;
                      const canDelete = isSuperUser || c.autor_email === autorEmail;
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
                      const authorRole =
                        c.autor_rol ||
                        enc?.rol ||
                        (c.autor_email === session?.user?.email ? session?.user?.user_metadata?.rol : '') ||
                        (c.autor_email === 'Dinamo AI ✨' ? 'Asistente IA' : '');

                      if (parsed.isDeleted && !isSuperUser) {
                        return (
                          <div key={c.id}>
                            <div className={styles.commentItem} style={{ opacity: 0.6, marginLeft }}>
                              <div className={styles.commentHeader}>
                                <div className={styles.commentAuthorWrap}>
                                  <strong>{authorName}</strong>
                                  {authorRole && <span className={styles.commentRoleTag}>{authorRole}</span>}
                                </div>
                                <span className={styles.commentMetaRight}>{formatDateTimeVE(c.fecha_creacion)}</span>
                              </div>
                              <p className={styles.commentText} style={{ color: 'var(--ink-muted)' }}>
                                (Mensaje eliminado)
                              </p>
                            </div>
                            {replies.map((r) => renderNode(r, depth + 1))}
                          </div>
                        );
                      }

                      return (
                        <div key={c.id}>
                          <div className={styles.commentItem} style={{ marginLeft, opacity: parsed.isDeleted ? 0.65 : 1 }}>
                            <div className={styles.commentHeader}>
                              <div className={styles.commentAuthorWrap}>
                                <strong>{authorName}</strong>
                                {authorRole && <span className={styles.commentRoleTag}>{authorRole}</span>}
                              </div>
                              <div className={styles.commentMetaRight}>
                                <span>{formatDateTimeVE(c.fecha_creacion)}</span>
                                {!parsed.isDeleted && (
                                  <span className={styles.commentInlineActions}>
                                    <button
                                      type="button"
                                      style={{ color: 'var(--brand-green)' }}
                                      onClick={() => {
                                        setReplyingTo({ id: c.id, email: authorName });
                                        setTimeout(() => textareaRef.current?.focus(), 100);
                                      }}
                                    >
                                      Responder
                                    </button>
                                    {canEdit && (
                                      <button
                                        type="button"
                                        style={{ color: 'var(--gold-luxury)' }}
                                        onClick={() => {
                                          setEditingCommentId(c.id);
                                          setEditingCommentText(parsed.currentText);
                                        }}
                                      >
                                        Editar
                                      </button>
                                    )}
                                    {canDelete && (
                                      <button
                                        type="button"
                                        style={{ color: 'var(--danger)' }}
                                        onClick={() => handleDeleteComment(c.id, c.texto)}
                                      >
                                        Eliminar
                                      </button>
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
                                  <button
                                    type="button"
                                    style={{ background: 'var(--gold-luxury)', color: '#FFFFFF', border: 'none' }}
                                    onClick={() => handleEditCommentSubmit(c.id, c.texto)}
                                  >
                                    Guardar
                                  </button>
                                  <button
                                    type="button"
                                    style={{ background: 'transparent', color: 'var(--ink-secondary)', border: '1px solid var(--border-subtle)' }}
                                    onClick={() => setEditingCommentId(null)}
                                  >
                                    Cancelar
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <>
                                <p className={styles.commentText}>
                                  {parsed.isDeleted ? <strong style={{ color: 'var(--danger)' }}>(ELIMINADO) </strong> : null}
                                  {parsed.currentText}
                                  {parsed.isEdited && !parsed.isDeleted && (
                                    <span style={{ fontSize: '0.78rem', color: 'var(--ink-muted)', marginLeft: '6px' }}>
                                      (editado)
                                    </span>
                                  )}
                                </p>
                                {isSuperUser && (parsed.isEdited || parsed.isDeleted) && parsed.originalText && (
                                  <div className={styles.originalBox}>
                                    <strong>Texto original:</strong> {parsed.originalText}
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
                    <div className={styles.emptyBlock}>No hay comentarios todavía.</div>
                  )}
                </div>
              </section>
            )}
          </div>

          <aside className={styles.desktopRail}>
            {proyecto.estado !== 'Cancelado' && (
              <div className={styles.railGroup}>
                <h4>Documento técnico</h4>
                <button
                  type="button"
                  className={`${styles.actionButton} ${styles.navyAction}`}
                  onClick={() => setShowLevantamiento(true)}
                >
                  <FileText size={16} />
                  <span>Hoja de Levantamiento</span>
                </button>
              </div>
            )}

            <div className={styles.railGroup}>
              <h4>Equipo encargado</h4>
              {renderEncargadosBlock()}
            </div>

            <div className={styles.railGroup}>
              <h4>Contacto y avisos</h4>
              <button type="button" className={`${styles.actionButton} ${styles.greenTint}`} onClick={handleWhatsAppCliente}>
                <MessageCircle size={16} />
                <span>Mensaje al cliente</span>
              </button>
            </div>

            {isLiderTriada && (
              <div className={styles.railGroup}>
                <h4>Gestión</h4>
                {proyecto.estado !== 'Archivado' && (
                  <button
                    type="button"
                    className={`${styles.actionButton} ${styles.warning}`}
                    onClick={() => setConfirmArchive(true)}
                  >
                    <Archive size={16} />
                    <span>Archivar proyecto</span>
                  </button>
                )}
                <button
                  type="button"
                  className={`${styles.actionButton} ${styles.danger}`}
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 size={16} />
                  <span>Cancelar proyecto</span>
                </button>
              </div>
            )}
          </aside>
        </div>
      </div>

      {diasEstimadosPrompt && (
        <div className={styles.subOverlay} onClick={(e) => { e.stopPropagation(); diasEstimadosPrompt.onCancel(); }}>
          <div className={styles.subModal} onClick={(e) => e.stopPropagation()}>
            <h3>{diasEstimadosPrompt.isInstalacion ? 'Duración de la instalación' : 'Días estimados en fase'}</h3>
            <p>
              {diasEstimadosPrompt.isInstalacion
                ? '¿Cuántos días aproximados durará la instalación?'
                : `Para avanzar a "${diasEstimadosPrompt.columna}", indica los días estimados en esta fase.`}
            </p>
            {diasEstimadosPrompt.isInstalacion && (
              <div className={`${styles.alertStrip} ${styles.info}`}>
                <span>
                  Fecha: <strong>{formatDateVE(diasEstimadosPrompt.fechaInstalacion) || 'Hoy'}</strong> ({diasEstimadosPrompt.diasEspera}d de espera + duración).
                </span>
              </div>
            )}
            {diasEstimadosPrompt.error && (
              <div className={`${styles.alertStrip} ${styles.error}`}>{diasEstimadosPrompt.error}</div>
            )}
            <input type="number" id="dropdownDiasInput" autoFocus min="1" defaultValue="1" placeholder="Ej. 2" />
            <div className={styles.subActions}>
              <button type="button" className={styles.subBtnCancel} onClick={diasEstimadosPrompt.onCancel}>
                Cancelar
              </button>
              <button
                type="button"
                className={styles.subBtnConfirm}
                onClick={() => {
                  const val = document.getElementById('dropdownDiasInput').value;
                  if (!val || Number(val) < 1) {
                    setDiasEstimadosPrompt((prev) => ({ ...prev, error: 'Ingresa un número válido mayor a 0' }));
                    return;
                  }
                  diasEstimadosPrompt.onConfirm(Number(val));
                }}
              >
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}

      {motivePrompt && (
        <div className={styles.subOverlay} onClick={(e) => { e.stopPropagation(); setMotivePrompt(null); }}>
          <div className={styles.subModal} onClick={(e) => e.stopPropagation()}>
            <h3>{motivePrompt.title}</h3>
            <p>Indica el motivo de esta acción.</p>
            <textarea id="dropdownMotiveInput" autoFocus placeholder="Ej. Falta de material..." />
            <div className={styles.subActions}>
              <button type="button" className={styles.subBtnCancel} onClick={motivePrompt.onCancel}>
                Cancelar
              </button>
              <button
                type="button"
                className={styles.subBtnConfirm}
                onClick={() => {
                  const val = document.getElementById('dropdownMotiveInput').value;
                  if (!val.trim()) return;
                  motivePrompt.onConfirm(val);
                }}
              >
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmArchive && (
        <div className={styles.subOverlay} onClick={(e) => { e.stopPropagation(); setConfirmArchive(false); }}>
          <div className={styles.subModal} onClick={(e) => e.stopPropagation()}>
            <h3><Archive size={18} color="var(--warn)" /> Archivar proyecto</h3>
            <p>Indica el motivo de archivo:</p>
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
            <h3><XCircle size={18} color="var(--danger)" /> Cancelar proyecto</h3>
            <p>Indica el motivo de cancelación:</p>
            <textarea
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

      {confirmPrompt && (
        <div
          className={styles.subOverlay}
          onClick={(e) => {
            e.stopPropagation();
            if (confirmPrompt.onCancel) confirmPrompt.onCancel();
            setConfirmPrompt(null);
          }}
        >
          <div className={styles.subModal} onClick={(e) => e.stopPropagation()}>
            <h3>
              {confirmPrompt.variant === 'danger' ? (
                <AlertTriangle size={18} color="var(--danger)" />
              ) : (
                <CheckSquare size={18} color="var(--gold-luxury)" />
              )}
              <span>{confirmPrompt.title}</span>
            </h3>
            <p>{confirmPrompt.message}</p>
            <div className={styles.subActions}>
              <button
                type="button"
                className={styles.subBtnCancel}
                onClick={() => {
                  if (confirmPrompt.onCancel) confirmPrompt.onCancel();
                  setConfirmPrompt(null);
                }}
              >
                {confirmPrompt.cancelText || 'Cancelar'}
              </button>
              <button
                type="button"
                className={`${styles.subBtnConfirm} ${confirmPrompt.variant === 'danger' ? styles.danger : ''}`}
                onClick={() => {
                  confirmPrompt.onConfirm();
                  setConfirmPrompt(null);
                }}
              >
                {confirmPrompt.confirmText || 'Aceptar'}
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
          title="Tomar foto para el proyecto"
          onCapture={(capturedFile) => handleFileUpload({ target: { files: [capturedFile] } })}
          onClose={() => setShowFileCamera(false)}
        />
      )}
    </div>
  );
}
