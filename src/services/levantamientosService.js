import { supabase } from '../supabase';
import { isImageFile, prepareImageFile } from '../utils/safeImageUpload';
import { PROPUESTA_BUCKET } from './propuestasService';
import { uploadMediaFile, deleteMediaItems, isExternalUrl } from './mediaService';
import { logAudit } from '../utils/audit';
import { ensureUnassignedColumn } from '../utils/boardColumns';

export const LEVANTAMIENTO_ESTADOS = {
  pendiente: { label: 'Disponible', color: '#C46F00', bg: '#FFF7EB' },
  en_propuesta: { label: 'En diseño', color: '#5856D6', bg: '#EEF0FF' },
  en_proyecto: { label: 'En trabajo', color: '#1E874B', bg: '#EDF9F2' },
  archivado: { label: 'Archivado', color: '#6E7885', bg: '#F4F5F7' }
};

export async function fetchLevantamientos() {
  const { data, error } = await supabase
    .from('levantamientos')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data || [];
}

export async function fetchLevantamientoForProject(proyectoId) {
  if (!proyectoId) return null;
  const { data, error } = await supabase
    .from('levantamientos')
    .select('*')
    .eq('proyecto_id', String(proyectoId))
    .order('created_at', { ascending: false })
    .limit(1);

  if (error) throw error;
  return data?.[0] || null;
}

export async function fetchUnlinkedLevantamientos() {
  const { data, error } = await supabase
    .from('levantamientos')
    .select('id, cliente_empresa, tipo_trabajo, medidas, ubicacion, fotos, materiales_sugeridos, notas, responsable_id, responsable_nombre, created_at, estado, proyecto_id')
    .is('proyecto_id', null)
    .neq('estado', 'archivado')
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data || [];
}

export async function syncLevantamientoPhotosToProject({ lev, proyecto }) {
  if (!lev || !proyecto?.id) return null;
  const existingArchivos = Array.isArray(proyecto.archivos) ? proyecto.archivos : [];
  const seen = new Set(existingArchivos.map((a) => a?.url || a?.path).filter(Boolean));
  const levFotos = Array.isArray(lev.fotos) ? lev.fotos : [];
  const nowIso = new Date().toISOString();

  const added = [];
  for (const f of levFotos) {
    const fileUrl = f?.url || f?.path;
    if (!fileUrl || !isExternalUrl(fileUrl) || seen.has(fileUrl)) continue;
    seen.add(fileUrl);
    const fileName = f.nombre || f.name || 'foto-levantamiento.webp';
    added.push({
      name: fileName,
      nombre: fileName,
      url: fileUrl,
      path: fileUrl,
      public_id: f.public_id || null,
      resource_type: f.resource_type || 'image',
      provider: f.provider || 'cloudinary',
      shared: true,
      type: f.mime || f.type || 'image/webp',
      size: f.size || 0,
      uploaded_at: f.uploaded_at || nowIso
    });
  }

  const updates = {
    levantamiento_fecha: proyecto.levantamiento_fecha || lev.created_at || nowIso,
    fecha_ultima_actualizacion: nowIso
  };
  if (added.length > 0) {
    updates.archivos = [...existingArchivos, ...added];
  }

  const { data: updatedProject } = await supabase
    .from('proyectos')
    .update(updates)
    .eq('id', proyecto.id)
    .select('*')
    .single();

  return updatedProject || { ...proyecto, ...updates };
}

export async function linkLevantamientoToProject({ session, lev, proyecto }) {
  if (!lev?.id || !proyecto?.id) throw new Error('Faltan datos para vincular el levantamiento.');
  const nowIso = new Date().toISOString();

  const { data: updatedLev, error } = await supabase
    .from('levantamientos')
    .update({
      proyecto_id: String(proyecto.id),
      estado: 'en_proyecto',
      updated_at: nowIso
    })
    .eq('id', lev.id)
    .select('*')
    .single();

  if (error) throw error;

  const updatedProject = await syncLevantamientoPhotosToProject({ lev: updatedLev, proyecto });

  // Si existía un lead apuntando a este levantamiento sin proyecto aún, sincronizarlo también
  try {
    await supabase
      .from('leads')
      .update({ proyecto_id: String(proyecto.id), updated_at: nowIso })
      .eq('levantamiento_id', String(lev.id))
      .is('proyecto_id', null);
  } catch {
    // sincronización secundaria opcional
  }

  logAudit(session, 'Vinculó Levantamiento a Trabajo', {
    levantamiento_id: lev.id,
    proyecto_id: proyecto.id,
    titulo: proyecto.titulo
  });

  return { levantamiento: updatedLev, proyecto: updatedProject };
}

export async function uploadLevantamientoPhoto(levId, file) {
  let fileToUpload = file;
  const isImg = isImageFile(file);
  if (isImg) {
    fileToUpload = await prepareImageFile(file, {
      maxSizeMB: 0.25,
      maxWidthOrHeight: 1280,
      quality: 0.72
    });
  }

  const ext = (fileToUpload.name?.split('.').pop() || 'webp')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toLowerCase();

  const uploaded = await uploadMediaFile(fileToUpload, {
    folder: `levantamientos/${levId}`,
    resourceType: isImg ? 'image' : 'auto',
    fileName: fileToUpload.name || `foto-levantamiento.${ext}`
  });

  return {
    nombre: file.name || `foto-levantamiento.${ext}`,
    url: uploaded.url,
    path: uploaded.url,
    public_id: uploaded.public_id,
    resource_type: uploaded.resource_type,
    provider: 'cloudinary',
    mime: fileToUpload.type || 'image/webp',
    size: uploaded.bytes || fileToUpload.size || 0,
    uploaded_at: new Date().toISOString()
  };
}

export async function saveLevantamiento({ session, existingId = null, payload, newFiles = [] }) {
  const userId = session?.user?.id || null;
  let record;

  const isMissingFechaLimiteCol = (err) =>
    Boolean(err) &&
    (err.code === '42703' || err.code === 'PGRST204' || /fecha_limite/i.test(err.message || ''));

  const stripFechaLimiteFallback = (obj) => {
    const copy = { ...obj };
    const fl = copy.fecha_limite;
    delete copy.fecha_limite;
    if (fl) {
      const label = new Date(fl).toLocaleDateString('es-VE', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'America/Caracas'
      });
      const existingNotas = String(copy.notas || '').trim();
      if (!existingNotas.includes(label)) {
        copy.notas = [existingNotas, `Fecha límite: ${label}`].filter(Boolean).join('\n');
      }
    }
    return copy;
  };

  if (existingId) {
    // Registrar auditoría antes del update para que listeners.js identifique al actor sin condición de carrera
    await logAudit(session, 'Actualizó Hoja de Levantamiento', {
      levantamiento_id: existingId,
      cliente: payload.cliente_empresa
    });
    let { data, error } = await supabase
      .from('levantamientos')
      .update({
        ...payload,
        updated_at: new Date().toISOString()
      })
      .eq('id', existingId)
      .select('*')
      .single();

    if (isMissingFechaLimiteCol(error)) {
      const fallback = stripFechaLimiteFallback(payload);
      const retry = await supabase
        .from('levantamientos')
        .update({ ...fallback, updated_at: new Date().toISOString() })
        .eq('id', existingId)
        .select('*')
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) throw error;
    record = data;
  } else {
    const insertBody = {
      ...payload,
      creado_por: userId,
      fotos: Array.isArray(payload.fotos) ? payload.fotos : []
    };
    let { data, error } = await supabase
      .from('levantamientos')
      .insert([insertBody])
      .select('*')
      .single();

    if (isMissingFechaLimiteCol(error)) {
      const fallback = stripFechaLimiteFallback(insertBody);
      const retry = await supabase
        .from('levantamientos')
        .insert([fallback])
        .select('*')
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) throw error;
    record = data;
  }

  if (newFiles.length > 0) {
    const uploaded = [];
    for (const f of newFiles) {
      const meta = await uploadLevantamientoPhoto(record.id, f);
      uploaded.push(meta);
    }
    const mergedFotos = [...(Array.isArray(record.fotos) ? record.fotos : []), ...uploaded];
    const { data: updated, error: upErr } = await supabase
      .from('levantamientos')
      .update({ fotos: mergedFotos, updated_at: new Date().toISOString() })
      .eq('id', record.id)
      .select('*')
      .single();

    if (upErr) throw upErr;
    record = updated;
  }

  if (!existingId) {
    logAudit(session, 'Creó Hoja de Levantamiento', {
      levantamiento_id: record.id,
      cliente: record.cliente_empresa
    });
  }

  return record;
}

export async function deleteLevantamiento({ session, lev }) {
  // Registrar auditoría antes del delete para evitar auto-notificación
  await logAudit(session, 'Eliminó Hoja de Levantamiento', {
    levantamiento_id: lev.id,
    cliente: lev.cliente_empresa
  });

  // Si el levantamiento ya fue convertido a propuesta o proyecto, conservar fotos compartidas
  if (!lev.propuesta_id && !lev.proyecto_id) {
    const fotos = Array.isArray(lev.fotos) ? lev.fotos : [];
    if (fotos.length > 0) {
      await deleteMediaItems(fotos, PROPUESTA_BUCKET);
    }
  }
  const { error } = await supabase.from('levantamientos').delete().eq('id', lev.id);
  if (error) throw error;

  try {
    await supabase.from('leads').update({ levantamiento_id: null }).eq('levantamiento_id', String(lev.id));
  } catch {
    // sincronización secundaria opcional
  }
}

export async function convertLevantamientoToPropuesta({ session, lev, disenadorId = null }) {
  const userId = session?.user?.id || null;
  const titulo = (lev.tipo_trabajo || '').trim() || `Diseño - ${lev.cliente_empresa}`;
  const notasParts = [];
  if (lev.notas) notasParts.push(lev.notas.trim());
  if (lev.responsable_nombre) notasParts.push(`Levantamiento realizado por: ${lev.responsable_nombre}`);

  const { data: created, error } = await supabase
    .from('propuestas_diseno')
    .insert([
      {
        cliente_empresa: lev.cliente_empresa,
        cliente_contacto: lev.cliente_nombre || null,
        cliente_telefono: lev.cliente_telefono || null,
        ubicacion: lev.ubicacion || null,
        titulo,
        descripcion: notasParts.join('\n\n') || null,
        prioridad: 'normal',
        estado: disenadorId ? 'en_diseno' : 'por_asignar',
        disenador_id: disenadorId || null,
        creado_por: userId,
        archivos_referencia: Array.isArray(lev.fotos) ? lev.fotos : [],
        hoja_levantamiento: {
          levantamiento_id: lev.id,
          medidas: lev.medidas || '',
          materiales_sugeridos: lev.materiales_sugeridos || '',
          responsable: lev.responsable_nombre || ''
        }
      }
    ])
    .select('*')
    .single();

  if (error) throw error;

  await supabase
    .from('levantamientos')
    .update({
      propuesta_id: String(created.id),
      estado: 'en_propuesta',
      updated_at: new Date().toISOString()
    })
    .eq('id', lev.id);

  logAudit(session, 'Envió Levantamiento a Propuesta de Diseño', {
    levantamiento_id: lev.id,
    propuesta_id: created.id,
    cliente: lev.cliente_empresa
  });

  return created;
}

export async function deleteRemovedLevantamientoPhotos(removedPhotos = [], lev = null) {
  if (!Array.isArray(removedPhotos) || removedPhotos.length === 0) return;
  // Si el levantamiento está vinculado a una propuesta o trabajo, conservar el archivo en Cloudinary por seguridad
  if (lev?.propuesta_id || lev?.proyecto_id) return;
  try {
    await deleteMediaItems(removedPhotos, PROPUESTA_BUCKET);
  } catch (err) {
    console.warn('[Levantamientos] No se pudieron limpiar fotos eliminadas:', err?.message);
  }
}

export async function convertLevantamientoToProject({
  session,
  lev,
  columnaDestino = 'Sin Asignar'
}) {
  const { data: opsProfiles } = await supabase
    .from('profiles')
    .select('id, nombre, email, rol, cargo, telefono')
    .eq('activo', true)
    .in('rol', ['director_comercial', 'gerente_operaciones', 'asistente_operaciones']);

  const encargados = (opsProfiles || []).map((p) => ({
    id: p.id,
    user_id: p.id,
    nombre: p.nombre,
    rol: p.cargo,
    email: p.email,
    telefono: p.telefono
  }));

  if (lev.responsable_id && !encargados.some((e) => (e.user_id || e.id) === lev.responsable_id)) {
    encargados.push({
      user_id: lev.responsable_id,
      id: lev.responsable_id,
      nombre: lev.responsable_nombre || 'Responsable',
      rol: 'Levantamiento'
    });
  }

  const nowIso = new Date().toISOString();
  const titulo = lev.tipo_trabajo
    ? `${lev.tipo_trabajo} - ${lev.cliente_empresa}`
    : `Trabajo - ${lev.cliente_empresa}`;

  const notesLines = [];
  if (lev.ubicacion) notesLines.push(`Ubicación: ${lev.ubicacion}`);
  if (lev.medidas) notesLines.push(`Medidas: ${lev.medidas}`);
  if (lev.materiales_sugeridos) notesLines.push(`Materiales sugeridos: ${lev.materiales_sugeridos}`);
  if (lev.responsable_nombre) notesLines.push(`Levantamiento por: ${lev.responsable_nombre}`);
  if (lev.notas) notesLines.push(`\n${lev.notas}`);

  const parsedMats = (lev.materiales_sugeridos || '')
    .split(/[,;\n]+/)
    .map((m) => m.trim())
    .filter(Boolean)
    .map((nombre, idx) => ({
      id: `lev-${Date.now()}-${idx}`,
      nombre,
      comprado: false
    }));

  const projectArchivos = (Array.isArray(lev.fotos) ? lev.fotos : [])
    .filter((f) => isExternalUrl(f?.url || f?.path))
    .map((f) => {
      const fileUrl = f.url || f.path;
      const fileName = f.nombre || f.name || 'foto-levantamiento.webp';
      return {
        name: fileName,
        nombre: fileName,
        url: fileUrl,
        path: fileUrl,
        public_id: f.public_id || null,
        resource_type: f.resource_type || 'image',
        provider: f.provider || 'cloudinary',
        shared: true,
        type: f.mime || f.type || 'image/webp',
        size: f.size || 0,
        uploaded_at: f.uploaded_at || nowIso
      };
    });

  if (columnaDestino === 'Sin Asignar') {
    await ensureUnassignedColumn();
  }

  const { data: created, error } = await supabase
    .from('proyectos')
    .insert([
      {
        titulo,
        cliente_empresa: lev.cliente_empresa,
        cliente_nombre: lev.cliente_nombre || '',
        cliente_telefono: lev.cliente_telefono || '',
        notas: notesLines.join('\n').trim(),
        estado: columnaDestino,
        orden: 0,
        levantamiento_fecha: lev.created_at || nowIso,
        fecha_creacion: nowIso,
        fecha_ultima_actualizacion: nowIso,
        archivos: projectArchivos,
        materiales: parsedMats,
        encargados
      }
    ])
    .select('*')
    .single();

  if (error) throw error;

  await supabase
    .from('levantamientos')
    .update({
      proyecto_id: String(created.id),
      estado: 'en_proyecto',
      updated_at: new Date().toISOString()
    })
    .eq('id', lev.id);

  // Si un Lead había creado este levantamiento, vincular también el proyecto al Lead
  try {
    await supabase
      .from('leads')
      .update({ proyecto_id: String(created.id), updated_at: new Date().toISOString() })
      .eq('levantamiento_id', String(lev.id))
      .is('proyecto_id', null);
  } catch {
    // sincronización secundaria opcional
  }

  logAudit(session, 'Convirtió Levantamiento en Trabajo', {
    levantamiento_id: lev.id,
    proyecto_id: created.id,
    titulo: created.titulo
  });

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('globals:proyectos-changed', { detail: { id: created.id } }));
  }

  return created;
}
