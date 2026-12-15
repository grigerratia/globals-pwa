import { isImageFile, prepareImageFile } from '../utils/safeImageUpload';
import { supabase } from '../supabase';
import { apiFetch } from './api';
import { uploadMediaFile, deleteMediaItems, isExternalUrl } from './mediaService';
import { logAudit } from '../utils/audit';
import { ensureUnassignedColumn } from '../utils/boardColumns';

export const PROPUESTA_BUCKET = 'archivos_propuestas';

export const PROPUESTA_ESTADOS = {
  por_asignar: { label: 'Por asignar', color: '#64748b', bg: '#f1f5f9' },
  en_diseno: { label: 'En diseño', color: '#2563eb', bg: '#dbeafe' },
  en_revision: { label: 'En revisión', color: '#d97706', bg: '#fef3c7' },
  cambios_solicitados: { label: 'Cambios solicitados', color: '#dc2626', bg: '#fee2e2' },
  aprobado_interno: { label: 'Aprobado (Listo)', color: '#059669', bg: '#d1fae5' },
  presentado_cliente: { label: 'Presentado al cliente', color: '#7c3aed', bg: '#ede9fe' },
  convertido_proyecto: { label: 'En producción', color: '#0f766e', bg: '#ccfbf1' },
  rechazado_cliente: { label: 'No aprobado', color: '#475569', bg: '#e2e8f0' }
};

export const PROPUESTA_PRIORIDADES = {
  baja: { label: 'Baja', color: '#64748b', bg: '#f1f5f9' },
  normal: { label: 'Normal', color: '#2563eb', bg: '#eff6ff' },
  alta: { label: 'Alta', color: '#d97706', bg: '#fffbeb' },
  urgente: { label: 'Urgente', color: '#dc2626', bg: '#fef2f2' }
};

const signedUrlCache = new Map();

export async function getSignedFileUrl(path, expiresIn = 3600) {
  if (!path) return null;
  if (path.startsWith('http://') || path.startsWith('https://')) return path;

  const cached = signedUrlCache.get(path);
  if (cached && cached.expiresAt > Date.now() + 60_000) {
    return cached.url;
  }

  const { data, error } = await supabase.storage
    .from(PROPUESTA_BUCKET)
    .createSignedUrl(path, expiresIn);

  if (error || !data?.signedUrl) {
    console.warn('[Storage] No se pudo firmar URL:', path, error?.message);
    return null;
  }

  signedUrlCache.set(path, {
    url: data.signedUrl,
    expiresAt: Date.now() + expiresIn * 1000
  });
  return data.signedUrl;
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result ? reader.result.split(',')[1] : '');
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export async function transcribeAudioBlob(audioBlob) {
  try {
    const audioBase64 = await blobToBase64(audioBlob);
    if (!audioBase64) return null;
    const data = await apiFetch('/api/ai/transcribe', {
      method: 'POST',
      body: JSON.stringify({
        audioBase64,
        mimeType: audioBlob.type || 'audio/webm'
      })
    });
    return data?.text?.trim() || null;
  } catch (err) {
    console.warn('[Propuestas] Transcripción omitida:', err.message);
    return null;
  }
}

export async function uploadPropuestaFile(propuestaId, file, folder = 'refs') {
  let fileToUpload = file;
  const isImg = isImageFile(file);

  if (isImg) {
    fileToUpload = await prepareImageFile(file, {
      maxSizeMB: 0.35,
      maxWidthOrHeight: 1600,
      quality: 0.78
    });
  }

  const ext = (fileToUpload.name?.split('.').pop() || 'bin').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  const uploaded = await uploadMediaFile(fileToUpload, {
    folder: `propuestas/${propuestaId}/${folder}`,
    resourceType: isImg ? 'image' : 'auto',
    fileName: fileToUpload.name || `archivo.${ext}`
  });

  return {
    nombre: file.name || `archivo.${ext}`,
    url: uploaded.url,
    path: uploaded.url,
    public_id: uploaded.public_id,
    resource_type: uploaded.resource_type,
    provider: 'cloudinary',
    mime: fileToUpload.type || 'application/octet-stream',
    size: uploaded.bytes || fileToUpload.size || 0,
    uploaded_at: new Date().toISOString()
  };
}

export async function uploadPropuestaAudio(propuestaId, audioBlob) {
  const mime = audioBlob.type || 'audio/webm';
  const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm';
  const uploaded = await uploadMediaFile(audioBlob, {
    folder: `propuestas/${propuestaId}/audio`,
    resourceType: 'video',
    fileName: `nota-voz-${Date.now()}.${ext}`
  });

  return {
    path: uploaded.url,
    url: uploaded.url,
    public_id: uploaded.public_id,
    resource_type: uploaded.resource_type,
    provider: 'cloudinary',
    mime
  };
}

export async function fetchPropuestasData() {
  const [propRes, profRes, proyRes] = await Promise.all([
    supabase
      .from('propuestas_diseno')
      .select('*')
      .order('created_at', { ascending: false }),
    supabase
      .from('profiles')
      .select('id, nombre, email, rol, cargo, activo, telefono')
      .eq('activo', true)
      .order('nombre', { ascending: true }),
    supabase
      .from('proyectos')
      .select('id, estado, encargados')
  ]);

  if (propRes.error) throw propRes.error;
  if (profRes.error) throw profRes.error;

  const profiles = profRes.data || [];
  const profileMap = new Map(profiles.map((p) => [p.id, p]));
  const emailToId = new Map(
    profiles.filter((p) => p.email).map((p) => [p.email.toLowerCase(), p.id])
  );

  const propuestas = (propRes.data || []).map((prop) => ({
    ...prop,
    disenador: prop.disenador_id ? profileMap.get(prop.disenador_id) || null : null,
    creador: prop.creado_por ? profileMap.get(prop.creado_por) || null : null,
    aprobador: prop.aprobado_por ? profileMap.get(prop.aprobado_por) || null : null
  }));

  const propCarga = {};
  for (const p of propuestas) {
    if (p.disenador_id && ['por_asignar', 'en_diseno', 'cambios_solicitados', 'en_revision'].includes(p.estado)) {
      propCarga[p.disenador_id] = (propCarga[p.disenador_id] || 0) + 1;
    }
  }

  const closedStates = new Set([
    'archivado',
    'cancelado',
    'cancelado_oculto',
    'entregado y cerrado',
    'pagado y cerrado'
  ]);
  const proyCarga = {};

  for (const pry of proyRes.data || []) {
    const est = String(pry.estado || '').trim().toLowerCase();
    if (closedStates.has(est) || est.includes('cancelado') || est.includes('archivado')) continue;

    const disList = (Array.isArray(pry.encargados) ? pry.encargados : []).filter(
      (e) => e?.es_diseno || /diseñ|disen/i.test(e?.rol || '')
    );

    const countedInProject = new Set();
    for (const d of disList) {
      const uid = d?.user_id || d?.id || (d?.email ? emailToId.get(d.email.toLowerCase()) : null);
      if (uid && !countedInProject.has(uid)) {
        countedInProject.add(uid);
        proyCarga[uid] = (proyCarga[uid] || 0) + 1;
      }
    }
  }

  const disenadores = profiles
    .filter((p) => {
      const cargo = (p.cargo || '').toLowerCase();
      return (
        p.rol === 'disenador' ||
        p.rol === 'lider_creativo' ||
        cargo.includes('diseñ') ||
        cargo.includes('disen') ||
        cargo.includes('creativo')
      );
    })
    .map((d) => {
      const propuestasActivas = propCarga[d.id] || 0;
      const proyectosActivos = proyCarga[d.id] || 0;
      const total = propuestasActivas + proyectosActivos;
      return {
        ...d,
        propuestasActivas,
        proyectosActivos,
        activas: total,
        cargaActiva: total
      };
    })
    .sort((a, b) => a.activas - b.activas || (a.nombre || '').localeCompare(b.nombre || ''));

  return { propuestas, disenadores, profiles, profileMap };
}

export async function createPropuesta({
  session,
  titulo,
  cliente_empresa,
  cliente_contacto = '',
  cliente_telefono = '',
  ubicacion = '',
  origen = 'proactiva',
  descripcion = '',
  prioridad = 'normal',
  disenador_id = null,
  fecha_limite = null,
  hoja_levantamiento = {},
  files = [],
  voiceNote = null
}) {
  const userId = session?.user?.id;
  if (!userId) throw new Error('Sesión no válida.');

  const estadoInicial = disenador_id ? 'en_diseno' : 'por_asignar';

  const { data: created, error: insertErr } = await supabase
    .from('propuestas_diseno')
    .insert([
      {
        titulo: titulo.trim(),
        cliente_empresa: cliente_empresa.trim(),
        cliente_contacto: cliente_contacto.trim() || null,
        cliente_telefono: cliente_telefono.trim() || null,
        ubicacion: ubicacion.trim() || null,
        origen,
        descripcion: descripcion.trim(),
        prioridad,
        disenador_id: disenador_id || null,
        creado_por: userId,
        estado: estadoInicial,
        fecha_limite: fecha_limite ? new Date(fecha_limite).toISOString() : null,
        hoja_levantamiento: hoja_levantamiento || {},
        archivos_referencia: []
      }
    ])
    .select()
    .single();

  if (insertErr) throw insertErr;

  const uploadedFiles = [];
  for (const file of files) {
    const meta = await uploadPropuestaFile(created.id, file, 'refs');
    uploadedFiles.push(meta);
  }

  if (uploadedFiles.length > 0) {
    await supabase
      .from('propuestas_diseno')
      .update({ archivos_referencia: uploadedFiles })
      .eq('id', created.id);
    created.archivos_referencia = uploadedFiles;
  }

  if (voiceNote?.blob) {
    const [{ path, mime }, transcripcion] = await Promise.all([
      uploadPropuestaAudio(created.id, voiceNote.blob),
      transcribeAudioBlob(voiceNote.blob)
    ]);

    await supabase.from('propuesta_mensajes').insert([
      {
        propuesta_id: created.id,
        autor_id: userId,
        tipo: 'audio',
        contenido: 'Indicaciones iniciales por nota de voz',
        media_path: path,
        media_mime: mime,
        duracion_seg: voiceNote.duration || 0,
        transcripcion: transcripcion || null
      }
    ]);

    if (!descripcion.trim() && transcripcion) {
      await supabase
        .from('propuestas_diseno')
        .update({ descripcion: transcripcion })
        .eq('id', created.id);
      created.descripcion = transcripcion;
    }
  }

  await logAudit(session, 'Creó encargo de propuesta de diseño', {
    propuesta_id: created.id,
    titulo: created.titulo,
    empresa: created.cliente_empresa
  });

  return created;
}

export async function fetchPropuestaDetail(propuestaId) {
  const [propRes, msgRes, verRes, profRes] = await Promise.all([
    supabase.from('propuestas_diseno').select('*').eq('id', propuestaId).single(),
    supabase
      .from('propuesta_mensajes')
      .select('*')
      .eq('propuesta_id', propuestaId)
      .order('created_at', { ascending: true }),
    supabase
      .from('propuesta_versiones')
      .select('*')
      .eq('propuesta_id', propuestaId)
      .order('version_num', { ascending: false }),
    supabase.from('profiles').select('id, nombre, email, rol, cargo, telefono')
  ]);

  if (propRes.error) throw propRes.error;

  const profileMap = new Map((profRes.data || []).map((p) => [p.id, p]));
  const rawProp = propRes.data;

  const propuesta = {
    ...rawProp,
    disenador: rawProp.disenador_id ? profileMap.get(rawProp.disenador_id) || null : null,
    creador: rawProp.creado_por ? profileMap.get(rawProp.creado_por) || null : null,
    aprobador: rawProp.aprobado_por ? profileMap.get(rawProp.aprobado_por) || null : null
  };

  const mensajes = (msgRes.data || []).map((m) => ({
    ...m,
    autor: m.autor_id ? profileMap.get(m.autor_id) || null : null
  }));

  const versiones = (verRes.data || []).map((v) => ({
    ...v,
    autor: v.subido_por ? profileMap.get(v.subido_por) || null : null,
    revisor: v.revisado_por ? profileMap.get(v.revisado_por) || null : null
  }));

  return { propuesta, mensajes, versiones };
}

export async function sendPropuestaMessage({
  session,
  propuestaId,
  text = '',
  voiceNote = null,
  files = []
}) {
  const userId = session?.user?.id;
  if (!userId) throw new Error('Sesión no válida.');

  const rowsToInsert = [];

  if (voiceNote?.blob) {
    const [{ path, mime }, transcripcion] = await Promise.all([
      uploadPropuestaAudio(propuestaId, voiceNote.blob),
      transcribeAudioBlob(voiceNote.blob)
    ]);

    rowsToInsert.push({
      propuesta_id: propuestaId,
      autor_id: userId,
      tipo: 'audio',
      contenido: text.trim() || null,
      media_path: path,
      media_mime: mime,
      duracion_seg: voiceNote.duration || 0,
      transcripcion: transcripcion || null
    });
  } else if (text.trim()) {
    rowsToInsert.push({
      propuesta_id: propuestaId,
      autor_id: userId,
      tipo: 'texto',
      contenido: text.trim()
    });
  }

  for (const file of files) {
    const meta = await uploadPropuestaFile(propuestaId, file, 'chat');
    rowsToInsert.push({
      propuesta_id: propuestaId,
      autor_id: userId,
      tipo: file.type?.startsWith('image/') ? 'imagen' : 'archivo',
      contenido: meta.nombre,
      media_path: meta.path,
      media_mime: meta.mime
    });
  }

  if (rowsToInsert.length === 0) return [];

  const { data, error } = await supabase
    .from('propuesta_mensajes')
    .insert(rowsToInsert)
    .select();

  if (error) throw error;
  return data || [];
}

export async function submitPropuestaVersion({
  session,
  propuestaId,
  files = [],
  notas = ''
}) {
  const userId = session?.user?.id;
  if (!userId) throw new Error('Sesión no válida.');
  if (!files || files.length === 0) throw new Error('Adjunta al menos una imagen o PDF de tu propuesta.');

  const { data: existing } = await supabase
    .from('propuesta_versiones')
    .select('version_num')
    .eq('propuesta_id', propuestaId)
    .order('version_num', { ascending: false })
    .limit(1);

  const nextVersion = existing && existing.length > 0 ? existing[0].version_num + 1 : 1;

  const uploaded = [];
  for (const file of files) {
    const meta = await uploadPropuestaFile(propuestaId, file, `v${nextVersion}`);
    uploaded.push(meta);
  }

  const { data: versionRow, error: verErr } = await supabase
    .from('propuesta_versiones')
    .insert([
      {
        propuesta_id: propuestaId,
        version_num: nextVersion,
        subido_por: userId,
        archivos: uploaded,
        notas_disenador: notas.trim() || null,
        estado_revision: 'pendiente'
      }
    ])
    .select()
    .single();

  if (verErr) throw verErr;

  const { error: propErr } = await supabase
    .from('propuestas_diseno')
    .update({ estado: 'en_revision' })
    .eq('id', propuestaId);

  if (propErr) throw propErr;

  await supabase.from('propuesta_mensajes').insert([
    {
      propuesta_id: propuestaId,
      autor_id: userId,
      tipo: 'sistema',
      contenido: `Subió la Propuesta v${nextVersion} para revisión.${notas.trim() ? ` Nota: ${notas.trim()}` : ''}`
    }
  ]);

  await logAudit(session, `Subió propuesta de diseño v${nextVersion}`, {
    propuesta_id: propuestaId,
    version: nextVersion
  });

  return versionRow;
}

export async function reviewPropuestaVersion({
  session,
  propuesta,
  versionId,
  versionNum,
  decision, // 'aprobado' | 'cambios_solicitados'
  comentario = '',
  voiceNote = null
}) {
  const userId = session?.user?.id;
  if (!userId) throw new Error('Sesión no válida.');

  let audioPath = null;
  let audioMime = null;
  let transcripcion = null;

  if (voiceNote?.blob) {
    const [uploaded, trans] = await Promise.all([
      uploadPropuestaAudio(propuesta.id, voiceNote.blob),
      transcribeAudioBlob(voiceNote.blob)
    ]);
    audioPath = uploaded.path;
    audioMime = uploaded.mime;
    transcripcion = trans;
  }

  const { error: verErr } = await supabase
    .from('propuesta_versiones')
    .update({
      estado_revision: decision,
      revisado_por: userId,
      comentario_revision: comentario.trim() || transcripcion || null,
      audio_revision_path: audioPath,
      revisado_at: new Date().toISOString()
    })
    .eq('id', versionId);

  if (verErr) throw verErr;

  const nextEstado = decision === 'aprobado' ? 'aprobado_interno' : 'cambios_solicitados';
  const propUpdates = {
    estado: nextEstado,
    ...(decision === 'aprobado'
      ? { aprobado_por: userId, fecha_aprobacion_interna: new Date().toISOString() }
      : {})
  };

  const { error: propErr } = await supabase
    .from('propuestas_diseno')
    .update(propUpdates)
    .eq('id', propuesta.id);

  if (propErr) throw propErr;

  // Registrar el feedback en el hilo para mantener toda la conversación en un solo lugar
  if (audioPath) {
    await supabase.from('propuesta_mensajes').insert([
      {
        propuesta_id: propuesta.id,
        autor_id: userId,
        tipo: 'audio',
        contenido:
          decision === 'aprobado'
            ? `Aprobó v${versionNum}${comentario.trim() ? `: ${comentario.trim()}` : ''}`
            : `Pidió cambios en v${versionNum}${comentario.trim() ? `: ${comentario.trim()}` : ''}`,
        media_path: audioPath,
        media_mime: audioMime,
        duracion_seg: voiceNote?.duration || 0,
        transcripcion
      }
    ]);
  } else {
    await supabase.from('propuesta_mensajes').insert([
      {
        propuesta_id: propuesta.id,
        autor_id: userId,
        tipo: 'sistema',
        contenido:
          decision === 'aprobado'
            ? `Aprobó internamente la Propuesta v${versionNum}.${comentario.trim() ? ` Comentario: ${comentario.trim()}` : ''}`
            : `Solicitó cambios en la Propuesta v${versionNum}: ${comentario.trim() || 'Revisar detalles.'}`
      }
    ]);
  }

  await logAudit(
    session,
    decision === 'aprobado' ? 'Aprobó propuesta de diseño' : 'Solicitó cambios en propuesta de diseño',
    { propuesta_id: propuesta.id, titulo: propuesta.titulo, version: versionNum }
  );
}

export async function updatePropuestaFields({ session, propuestaId, updates, auditLabel = 'Actualizó propuesta de diseño' }) {
  const { data, error } = await supabase
    .from('propuestas_diseno')
    .update(updates)
    .eq('id', propuestaId)
    .select()
    .single();

  if (error) throw error;

  await logAudit(session, auditLabel, { propuesta_id: propuestaId, ...updates });
  return data;
}

export async function convertPropuestaToProject({
  session,
  propuesta,
  approvedVersion = null,
  columnaDestino = 'Sin Asignar',
  extraData = null
}) {
  const userId = session?.user?.id;
  if (!userId) throw new Error('Sesión no válida.');

  // Combinar datos faltantes capturados al convertir (y persistirlos también en la propuesta)
  const mergedContacto =
    extraData?.cliente_contacto !== undefined
      ? String(extraData.cliente_contacto || '').trim()
      : String(propuesta.cliente_contacto || '').trim();
  const mergedTelefono =
    extraData?.cliente_telefono !== undefined
      ? String(extraData.cliente_telefono || '').trim()
      : String(propuesta.cliente_telefono || '').trim();
  const mergedUbicacion =
    extraData?.ubicacion !== undefined
      ? String(extraData.ubicacion || '').trim()
      : String(propuesta.ubicacion || '').trim();
  const mergedHoja = { ...(propuesta.hoja_levantamiento || {}) };
  if (extraData?.medidas !== undefined) {
    if (String(extraData.medidas || '').trim()) mergedHoja.medidas = String(extraData.medidas).trim();
    else delete mergedHoja.medidas;
  }
  if (extraData?.materiales_sugeridos !== undefined) {
    if (String(extraData.materiales_sugeridos || '').trim()) {
      mergedHoja.materiales_sugeridos = String(extraData.materiales_sugeridos).trim();
    } else {
      delete mergedHoja.materiales_sugeridos;
    }
  }
  const fechaEntrega = extraData?.fecha_entrega ? String(extraData.fecha_entrega).trim() : null;

  const enrichedPropuesta = {
    ...propuesta,
    cliente_contacto: mergedContacto || null,
    cliente_telefono: mergedTelefono || null,
    ubicacion: mergedUbicacion || null,
    hoja_levantamiento: mergedHoja
  };

  // 1. Obtener líderes por defecto + diseñador autor
  const { data: profiles } = await supabase
    .from('profiles')
    .select('id, nombre, email, rol, cargo, telefono')
    .eq('activo', true);

  const encargados = [];
  const addedIds = new Set();

  for (const p of profiles || []) {
    if (['director_comercial', 'gerente_operaciones', 'asistente_operaciones'].includes(p.rol)) {
      encargados.push({ id: p.id, user_id: p.id, nombre: p.nombre, rol: p.cargo, email: p.email, telefono: p.telefono });
      addedIds.add(p.id);
    }
  }
  if (propuesta.disenador_id && !addedIds.has(propuesta.disenador_id)) {
    const dis = (profiles || []).find((p) => p.id === propuesta.disenador_id);
    if (dis) {
      encargados.push({ id: dis.id, user_id: dis.id, nombre: dis.nombre, rol: dis.cargo, email: dis.email, telefono: dis.telefono });
    }
  }

  // 2. Vincular diseños aprobados + referencias sin duplicar archivos en Storage
  const filesToLink = [
    ...(approvedVersion?.archivos || []),
    ...(propuesta.archivos_referencia || [])
  ];
  const projectArchivos = [];
  const seenFileKeys = new Set();

  for (const f of filesToLink) {
    const rawTarget = f?.url || f?.path;
    if (!rawTarget || seenFileKeys.has(rawTarget)) continue;
    seenFileKeys.add(rawTarget);

    const displayName = f.nombre || f.name || 'archivo';

    // Si ya es una URL externa (Cloudinary), reutilizarla directamente sin duplicar
    if (isExternalUrl(rawTarget)) {
      projectArchivos.push({
        name: displayName,
        nombre: displayName,
        url: rawTarget,
        path: rawTarget,
        public_id: f.public_id || null,
        resource_type: f.resource_type || null,
        provider: f.provider || 'cloudinary',
        shared: true,
        size: f.size || 0,
        type: f.mime || f.type || ''
      });
      continue;
    }

    // Compatibilidad retroactiva: si era un archivo antiguo privado en Supabase, migrarlo a Cloudinary
    try {
      const { data: blob, error: dlErr } = await supabase.storage
        .from(PROPUESTA_BUCKET)
        .download(rawTarget);
      if (dlErr || !blob) continue;

      const uploaded = await uploadMediaFile(blob, {
        folder: `proyectos/propuesta-${propuesta.id}`,
        resourceType: (f.mime || blob.type || '').startsWith('image/') ? 'image' : 'auto',
        fileName: displayName
      });

      projectArchivos.push({
        name: displayName,
        nombre: displayName,
        url: uploaded.url,
        path: uploaded.url,
        public_id: uploaded.public_id,
        resource_type: uploaded.resource_type,
        provider: 'cloudinary',
        size: uploaded.bytes || f.size || blob.size || 0,
        type: f.mime || blob.type || ''
      });
    } catch (err) {
      console.warn('[Convert] No se pudo migrar archivo antiguo:', displayName, err.message);
    }
  }

  // 3. Armar título y notas completas desde la propuesta y su levantamiento
  const hasEmpresaInTitle = enrichedPropuesta.titulo
    .toLowerCase()
    .includes(enrichedPropuesta.cliente_empresa.toLowerCase());
  const projectTitle = hasEmpresaInTitle
    ? enrichedPropuesta.titulo
    : `${enrichedPropuesta.titulo} - ${enrichedPropuesta.cliente_empresa}`;

  const lev = enrichedPropuesta.hoja_levantamiento || {};
  const notasParts = [];
  if (enrichedPropuesta.descripcion) notasParts.push(enrichedPropuesta.descripcion);
  if (enrichedPropuesta.ubicacion) notasParts.push(`Ubicación: ${enrichedPropuesta.ubicacion}`);
  if (lev.medidas) notasParts.push(`Medidas: ${lev.medidas}`);
  if (lev.materiales_sugeridos) notasParts.push(`Materiales sugeridos: ${lev.materiales_sugeridos}`);
  if (lev.observaciones) notasParts.push(`Observaciones técnicas: ${lev.observaciones}`);
  notasParts.push('[DÍAS ESTIMADOS FASE ACTUAL: 3]');

  const parsedMats = (lev.materiales_sugeridos || '')
    .split(/[,;\n]+/)
    .map((m) => m.trim())
    .filter(Boolean)
    .map((nombre, idx) => ({
      id: `prop-${Date.now()}-${idx}`,
      nombre,
      comprado: false
    }));

  if (columnaDestino === 'Sin Asignar') {
    await ensureUnassignedColumn();
  }

  const nowIso = new Date().toISOString();
  const { data: newProject, error: projErr } = await supabase
    .from('proyectos')
    .insert([
      {
        titulo: projectTitle,
        cliente_empresa: enrichedPropuesta.cliente_empresa,
        cliente_nombre: enrichedPropuesta.cliente_contacto || 'No especificado',
        cliente_telefono: enrichedPropuesta.cliente_telefono || '',
        estado: columnaDestino,
        notas: notasParts.join('\n\n'),
        encargados,
        materiales: parsedMats,
        archivos: projectArchivos,
        fecha_entrega: fechaEntrega,
        presupuesto_aprobado: true,
        diseno_terminado: true,
        diseno_aprobado_cliente: true,
        levantamiento_fecha: Object.keys(lev).length > 0 ? nowIso : null,
        omitir_levantamiento: Object.keys(lev).length === 0,
        propuesta_origen_id: enrichedPropuesta.id,
        orden: 999,
        fecha_creacion: nowIso,
        fecha_ultima_actualizacion: nowIso
      }
    ])
    .select()
    .single();

  if (projErr) throw projErr;

  await supabase
    .from('propuestas_diseno')
    .update({
      estado: 'convertido_proyecto',
      proyecto_convertido_id: newProject.id,
      cliente_contacto: enrichedPropuesta.cliente_contacto,
      cliente_telefono: enrichedPropuesta.cliente_telefono,
      ubicacion: enrichedPropuesta.ubicacion,
      hoja_levantamiento: mergedHoja
    })
    .eq('id', enrichedPropuesta.id);

  // Si esta propuesta nació de un Levantamiento, mantener la cadena conectada hasta el Trabajo
  const originLevId = lev?.levantamiento_id || null;
  try {
    if (originLevId) {
      await supabase
        .from('levantamientos')
        .update({
          proyecto_id: String(newProject.id),
          estado: 'en_proyecto',
          updated_at: nowIso
        })
        .eq('id', originLevId);
    } else {
      await supabase
        .from('levantamientos')
        .update({
          proyecto_id: String(newProject.id),
          estado: 'en_proyecto',
          updated_at: nowIso
        })
        .eq('propuesta_id', String(propuesta.id));
    }
  } catch {
    // sincronización secundaria opcional
  }

  await supabase.from('propuesta_mensajes').insert([
    {
      propuesta_id: propuesta.id,
      autor_id: userId,
      tipo: 'sistema',
      contenido: `Cliente aprobó la propuesta. Convertida en proyecto de producción en "${columnaDestino}".`
    }
  ]);

  await logAudit(session, 'Convirtió propuesta en proyecto de producción', {
    propuesta_id: propuesta.id,
    proyecto_id: newProject.id,
    titulo: newProject.titulo
  });

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('globals:proyectos-changed', { detail: { id: newProject.id } }));
  }

  return newProject;
}

export async function deletePropuesta({ session, propuesta }) {
  // Recolectar archivos para limpieza (Cloudinary + legado Supabase)
  // Si ya fue convertida a proyecto, no borrar referencias ni versiones compartidas
  const isConverted = Boolean(propuesta.proyecto_convertido_id);
  const itemsToDelete = [];

  if (!isConverted) {
    for (const f of propuesta.archivos_referencia || []) {
      if (f?.url || f?.path) itemsToDelete.push(f);
    }
  }

  const [msgsRes, versRes] = await Promise.all([
    supabase.from('propuesta_mensajes').select('media_path').eq('propuesta_id', propuesta.id),
    supabase.from('propuesta_versiones').select('archivos, audio_revision_path').eq('propuesta_id', propuesta.id)
  ]);

  for (const m of msgsRes.data || []) {
    if (m.media_path) itemsToDelete.push(m.media_path);
  }
  for (const v of versRes.data || []) {
    if (v.audio_revision_path) itemsToDelete.push(v.audio_revision_path);
    if (!isConverted) {
      for (const f of v.archivos || []) {
        if (f?.url || f?.path) itemsToDelete.push(f);
      }
    }
  }

  if (itemsToDelete.length > 0) {
    await deleteMediaItems(itemsToDelete, PROPUESTA_BUCKET);
  }

  const { error } = await supabase.from('propuestas_diseno').delete().eq('id', propuesta.id);
  if (error) throw error;

  await logAudit(session, 'Eliminó propuesta de diseño', {
    propuesta_id: propuesta.id,
    titulo: propuesta.titulo,
    empresa: propuesta.cliente_empresa
  });
}
