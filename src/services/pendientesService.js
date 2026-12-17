import { supabase } from '../supabase';
import { isImageFile, prepareImageFile } from '../utils/safeImageUpload';
import { uploadMediaFile, deleteMediaItems } from './mediaService';

const CARACAS_OFFSET = '-04:00';
const SOON_HOURS = 48;

export function dateInputToIso(dateStr) {
  if (!dateStr || !String(dateStr).trim()) return null;
  const clean = String(dateStr).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    return new Date(`${clean}T18:00:00${CARACAS_OFFSET}`).toISOString();
  }
  const d = new Date(clean);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

export function isoToDateInput(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Caracas',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(d);
  } catch {
    return '';
  }
}

export function getTaskVisualState(task, nowMs = Date.now()) {
  if (task?.completado) return 'completed';
  if (!task?.fecha_limite) return 'normal';
  const limitMs = new Date(task.fecha_limite).getTime();
  if (isNaN(limitMs)) return 'normal';
  const diffHours = (limitMs - nowMs) / (1000 * 60 * 60);
  if (diffHours < 0) return 'overdue';
  if (diffHours <= SOON_HOURS) return 'soon';
  return 'normal';
}

export function formatTaskDeadline(iso, completado = false, nowMs = Date.now()) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';

  const fmtDay = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  const nowDate = new Date(nowMs);
  const tomorrowDate = new Date(nowMs + 86400000);
  const targetDay = fmtDay.format(d);
  const todayDay = fmtDay.format(nowDate);
  const tomorrowDay = fmtDay.format(tomorrowDate);

  const shortDate = d.toLocaleDateString('es-VE', {
    day: 'numeric',
    month: 'short',
    timeZone: 'America/Caracas'
  });

  if (!completado && d.getTime() < nowMs) {
    return targetDay === todayDay ? 'Vencida · Hoy' : `Vencida · ${shortDate}`;
  }
  if (targetDay === todayDay) return 'Hoy';
  if (targetDay === tomorrowDay) return 'Mañana';
  return shortDate;
}

export function sortPendientes(list = []) {
  const nowMs = Date.now();
  const weight = { overdue: 0, soon: 1, normal: 2, completed: 3 };

  return [...list].sort((a, b) => {
    const wa = weight[getTaskVisualState(a, nowMs)];
    const wb = weight[getTaskVisualState(b, nowMs)];
    if (wa !== wb) return wa - wb;

    if (a.completado && b.completado) {
      return new Date(b.completado_at || b.updated_at || 0) - new Date(a.completado_at || a.updated_at || 0);
    }

    if (a.fecha_limite && b.fecha_limite) {
      return new Date(a.fecha_limite) - new Date(b.fecha_limite);
    }
    if (a.fecha_limite) return -1;
    if (b.fecha_limite) return 1;
    return new Date(b.created_at || 0) - new Date(a.created_at || 0);
  });
}

export function formatLevantamientoLabel(lev) {
  if (!lev) return '';
  return [lev.cliente_empresa, lev.tipo_trabajo].filter(Boolean).join(' · ') || 'Levantamiento';
}

export async function fetchPendientes(userId) {
  if (!userId) return [];

  const { data, error } = await supabase
    .from('pendientes')
    .select('*')
    .or(`user_id.eq.${userId},responsable_id.eq.${userId}`)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return sortPendientes(data || []);
}

export async function fetchPendientesContext({ includeProfiles = false, userId = null, canSeeAll = false } = {}) {
  let levQuery = supabase
    .from('levantamientos')
    .select('*')
    .neq('estado', 'archivado')
    .order('created_at', { ascending: false })
    .limit(80);

  if (!canSeeAll && userId) {
    levQuery = levQuery.or(`responsable_id.eq.${userId},creado_por.eq.${userId}`);
  }

  const tasks = [levQuery];

  if (includeProfiles) {
    tasks.push(
      supabase
        .from('profiles')
        .select('id, nombre, email, rol, cargo')
        .eq('activo', true)
        .neq('rol', 'pendiente')
        .order('nombre', { ascending: true })
    );
  }

  const [levRes, profRes] = await Promise.all(tasks);
  return {
    levantamientos: levRes?.error ? [] : levRes?.data || [],
    profiles: profRes?.error ? [] : profRes?.data || []
  };
}

export async function uploadPendienteImage(taskId, file) {
  let fileToUpload = file;
  if (isImageFile(file)) {
    fileToUpload = await prepareImageFile(file, {
      maxSizeMB: 0.25,
      maxWidthOrHeight: 1280,
      quality: 0.72
    });
  }

  const uploaded = await uploadMediaFile(fileToUpload, {
    folder: `pendientes/${taskId || 'general'}`,
    resourceType: 'image',
    fileName: fileToUpload.name || `pendiente-${Date.now()}.webp`
  });

  return {
    nombre: file.name || fileToUpload.name || 'imagen.webp',
    url: uploaded.url,
    path: uploaded.url,
    public_id: uploaded.public_id,
    resource_type: uploaded.resource_type,
    provider: 'cloudinary',
    size: uploaded.bytes || fileToUpload.size || 0,
    uploaded_at: new Date().toISOString()
  };
}

export async function uploadPendienteAudio(taskId, audioMeta) {
  if (!audioMeta?.audioBlob || audioMeta.audioBlob.size === 0) return null;

  const cleanMime = String(audioMeta.mimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm';
  const ext = cleanMime.includes('mp4') || cleanMime.includes('m4a')
    ? 'm4a'
    : cleanMime.includes('ogg')
    ? 'ogg'
    : 'webm';
  const fileName = `audio-pendiente-${Date.now()}.${ext}`;
  const audioFile = new File([audioMeta.audioBlob], fileName, { type: cleanMime });

  const uploaded = await uploadMediaFile(audioFile, {
    folder: `pendientes/${taskId || 'audio'}`,
    resourceType: 'video',
    fileName
  });

  return {
    kind: 'audio',
    nombre: 'Nota de voz',
    url: uploaded.url,
    path: uploaded.url,
    public_id: uploaded.public_id,
    resource_type: uploaded.resource_type || 'video',
    provider: 'cloudinary',
    mime: cleanMime,
    duration: audioMeta.durationSec || null,
    size: uploaded.bytes || audioMeta.audioBlob.size || 0,
    uploaded_at: new Date().toISOString()
  };
}

export async function createPendiente({
  userId,
  creadoPorNombre = '',
  responsableId = null,
  responsableNombre = '',
  titulo,
  descripcion = '',
  fechaLimite = null,
  levantamientoId = null,
  levantamientoLabel = '',
  imageFiles = [],
  audioMeta = null
}) {
  const { data: created, error } = await supabase
    .from('pendientes')
    .insert([
      {
        user_id: userId,
        responsable_id: responsableId || userId,
        responsable_nombre: responsableNombre || creadoPorNombre || '',
        creado_por_nombre: creadoPorNombre || '',
        titulo: titulo.trim(),
        descripcion: descripcion.trim(),
        fecha_limite: fechaLimite,
        levantamiento_id: levantamientoId || null,
        levantamiento_label: levantamientoLabel || '',
        imagenes: [],
        completado: false
      }
    ])
    .select('*')
    .single();

  if (error) throw error;

  const hasImages = Array.isArray(imageFiles) && imageFiles.length > 0;
  const hasAudio = Boolean(audioMeta?.audioBlob && audioMeta.audioBlob.size > 0);

  if (hasImages || hasAudio) {
    const uploadedMedia = [];
    if (hasImages) {
      for (const file of imageFiles) {
        const meta = await uploadPendienteImage(created.id, file);
        uploadedMedia.push(meta);
      }
    }
    if (hasAudio) {
      try {
        const audioItem = await uploadPendienteAudio(created.id, audioMeta);
        if (audioItem) uploadedMedia.push(audioItem);
      } catch (audioErr) {
        console.warn('[Pendientes] No se pudo adjuntar la nota de voz:', audioErr?.message);
      }
    }

    if (uploadedMedia.length > 0) {
      const { data: updated, error: upErr } = await supabase
        .from('pendientes')
        .update({
          imagenes: uploadedMedia,
          updated_at: new Date().toISOString()
        })
        .eq('id', created.id)
        .select('*')
        .single();

      if (upErr) throw upErr;
      return updated;
    }
  }

  return created;
}

export async function updatePendiente(id, updates, { newFiles = [], removedImages = [] } = {}) {
  const finalUpdates = { ...updates };

  if (newFiles.length > 0) {
    const uploaded = [];
    for (const file of newFiles) {
      const meta = await uploadPendienteImage(id, file);
      uploaded.push(meta);
    }
    const existing = Array.isArray(finalUpdates.imagenes) ? finalUpdates.imagenes : [];
    finalUpdates.imagenes = [...existing, ...uploaded];
  }

  const { data, error } = await supabase
    .from('pendientes')
    .update({
      ...finalUpdates,
      updated_at: new Date().toISOString()
    })
    .eq('id', id)
    .select('*')
    .single();

  if (error) throw error;

  if (removedImages.length > 0) {
    await deleteMediaItems(removedImages);
  }

  return data;
}

export async function deletePendiente(taskOrId) {
  const id = typeof taskOrId === 'object' ? taskOrId.id : taskOrId;
  const images = typeof taskOrId === 'object' && Array.isArray(taskOrId.imagenes)
    ? taskOrId.imagenes
    : [];

  if (images.length > 0) {
    await deleteMediaItems(images);
  }

  const { error } = await supabase.from('pendientes').delete().eq('id', id);
  if (error) throw error;

  try {
    await supabase.from('leads').update({ pendiente_id: null }).eq('pendiente_id', String(id));
  } catch {
    // no bloquear si falla limpiar el vínculo en leads
  }
}
