import { supabase } from '../supabase';
import { isImageFile, prepareImageFile } from '../utils/safeImageUpload';
import { PROPUESTA_BUCKET } from './propuestasService';
import { uploadMediaFile, deleteMediaItems, isExternalUrl } from './mediaService';
import { logAudit } from '../utils/audit';

export const LEVANTAMIENTO_ESTADOS = {
  pendiente: { label: 'Disponible', color: '#C46F00', bg: '#FFF7EB' },
  en_propuesta: { label: 'En propuesta', color: '#5856D6', bg: '#EEF0FF' },
  en_proyecto: { label: 'En proyecto', color: '#1E874B', bg: '#EDF9F2' },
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

  if (existingId) {
    const { data, error } = await supabase
      .from('levantamientos')
      .update({
        ...payload,
        updated_at: new Date().toISOString()
      })
      .eq('id', existingId)
      .select('*')
      .single();

    if (error) throw error;
    record = data;
  } else {
    const { data, error } = await supabase
      .from('levantamientos')
      .insert([
        {
          ...payload,
          creado_por: userId,
          fotos: Array.isArray(payload.fotos) ? payload.fotos : []
        }
      ])
      .select('*')
      .single();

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

  logAudit(session, existingId ? 'Actualizó Hoja de Levantamiento' : 'Creó Hoja de Levantamiento', {
    levantamiento_id: record.id,
    cliente: record.cliente_empresa
  });

  return record;
}

export async function deleteLevantamiento({ session, lev }) {
  // Si el levantamiento ya fue convertido a propuesta o proyecto, conservar fotos compartidas
  if (!lev.propuesta_id && !lev.proyecto_id) {
    const fotos = Array.isArray(lev.fotos) ? lev.fotos : [];
    if (fotos.length > 0) {
      await deleteMediaItems(fotos, PROPUESTA_BUCKET);
    }
  }
  const { error } = await supabase.from('levantamientos').delete().eq('id', lev.id);
  if (error) throw error;

  await supabase.from('leads').update({ levantamiento_id: null }).eq('levantamiento_id', String(lev.id)).catch(() => {});

  logAudit(session, 'Eliminó Hoja de Levantamiento', {
    levantamiento_id: lev.id,
    cliente: lev.cliente_empresa
  });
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

export async function convertLevantamientoToProject({
  session,
  lev,
  columnaDestino = 'Levantamiento Técnico'
}) {
  const nowIso = new Date().toISOString();
  const titulo = lev.tipo_trabajo
    ? `${lev.tipo_trabajo} - ${lev.cliente_empresa}`
    : `Proyecto - ${lev.cliente_empresa}`;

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
        encargados: lev.responsable_id
          ? [
              {
                user_id: lev.responsable_id,
                id: lev.responsable_id,
                nombre: lev.responsable_nombre || 'Responsable',
                rol: 'Levantamiento',
                es_levantamiento: true
              }
            ]
          : []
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

  logAudit(session, 'Convirtió Levantamiento en Proyecto', {
    levantamiento_id: lev.id,
    proyecto_id: created.id,
    titulo: created.titulo
  });

  return created;
}
