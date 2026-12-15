import { supabase } from '../supabase';
import { logAudit } from '../utils/audit';
import { createPendiente, dateInputToIso } from './pendientesService';
import { isExternalUrl } from './mediaService';
import { ensureUnassignedColumn } from '../utils/boardColumns';

export async function fetchLeads() {
  const { data, error } = await supabase
    .from('leads')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) throw error;
  const rows = data || [];
  if (rows.length === 0) return [];

  // Reconciliar vínculos con levantamientos, pendientes y proyectos existentes
  const levIds = [...new Set(rows.map((r) => r.levantamiento_id).filter(Boolean))];
  const pendIds = [...new Set(rows.map((r) => r.pendiente_id).filter(Boolean))];
  const proyIds = [...new Set(rows.map((r) => r.proyecto_id).filter(Boolean))];

  const [levRes, pendRes, proyRes] = await Promise.all([
    levIds.length
      ? supabase.from('levantamientos').select('id').in('id', levIds)
      : Promise.resolve({ data: [], error: null }),
    pendIds.length
      ? supabase.from('pendientes').select('id').in('id', pendIds)
      : Promise.resolve({ data: [], error: null }),
    proyIds.length
      ? supabase
          .from('proyectos')
          .select('id, estado')
          .in('id', proyIds)
      : Promise.resolve({ data: [], error: null })
  ]);

  const existingLevs = levRes.error ? null : new Set((levRes.data || []).map((x) => String(x.id)));
  const existingPends = pendRes.error ? null : new Set((pendRes.data || []).map((x) => String(x.id)));
  const existingProys = proyRes.error
    ? null
    : new Set(
        (proyRes.data || [])
          .filter((x) => !/ocult/i.test(String(x.estado || '')))
          .map((x) => String(x.id))
      );

  const staleUpdates = [];
  const cleaned = rows.map((row) => {
    const patch = {};
    if (row.levantamiento_id && existingLevs && !existingLevs.has(String(row.levantamiento_id))) {
      patch.levantamiento_id = null;
    }
    if (row.pendiente_id && existingPends && !existingPends.has(String(row.pendiente_id))) {
      patch.pendiente_id = null;
    }
    if (row.proyecto_id && existingProys && !existingProys.has(String(row.proyecto_id))) {
      patch.proyecto_id = null;
    }

    if (Object.keys(patch).length > 0) {
      staleUpdates.push({ id: row.id, patch });
      return { ...row, ...patch };
    }
    return row;
  });

  if (staleUpdates.length > 0) {
    Promise.all(
      staleUpdates.map(({ id, patch }) =>
        supabase.from('leads').update(patch).eq('id', id)
      )
    ).catch(() => {});
  }

  return cleaned;
}

export async function createManualLead({
  session,
  titulo,
  cliente_nombre = '',
  cliente_empresa = '',
  cliente_telefono = '',
  notas = ''
}) {
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from('leads')
    .insert([
      {
        titulo: titulo.trim(),
        cliente_nombre: cliente_nombre.trim(),
        cliente_empresa: cliente_empresa.trim() || 'Particular',
        cliente_telefono: cliente_telefono.trim(),
        notas: notas.trim(),
        fuente: 'manual',
        estado: 'nuevo',
        created_at: nowIso,
        updated_at: nowIso
      }
    ])
    .select('*')
    .single();

  if (error) throw error;
  logAudit(session, 'Registró Lead manual', { lead_id: data.id, empresa: data.cliente_empresa });
  return data;
}

export async function updateLead(id, updates) {
  const { data, error } = await supabase
    .from('leads')
    .update({
      ...updates,
      updated_at: new Date().toISOString()
    })
    .eq('id', id)
    .select('*')
    .single();

  if (error) throw error;
  return data;
}

export async function deleteLead({ session, lead }) {
  const { error } = await supabase.from('leads').delete().eq('id', lead.id);
  if (error) throw error;
  logAudit(session, 'Eliminó Lead', { lead_id: lead.id, empresa: lead.cliente_empresa });
}

export async function convertLeadToLevantamiento({ session, profile, lead }) {
  const userId = session?.user?.id || null;
  const { data: created, error } = await supabase
    .from('levantamientos')
    .insert([
      {
        cliente_empresa: lead.cliente_empresa || 'Particular',
        cliente_nombre: lead.cliente_nombre || '',
        cliente_telefono: lead.cliente_telefono || '',
        tipo_trabajo: lead.titulo || '',
        notas: lead.notas || '',
        estado: 'pendiente',
        creado_por: userId,
        responsable_id: userId,
        responsable_nombre: profile?.nombre || '',
        fotos: []
      }
    ])
    .select('*')
    .single();

  if (error) throw error;

  // No cambiar estado del lead automáticamente: el check de contactado solo se marca por clic manual
  const updatedLead = await updateLead(lead.id, {
    levantamiento_id: String(created.id)
  });

  logAudit(session, 'Convirtió Lead en Levantamiento', {
    lead_id: lead.id,
    levantamiento_id: created.id,
    empresa: lead.cliente_empresa
  });

  return { levantamiento: created, lead: updatedLead };
}

export async function convertLeadToPendiente({ session, profile, lead }) {
  const userId = session?.user?.id;
  if (!userId) throw new Error('Sesión no válida.');

  const tomorrow = new Date(Date.now() + 86400000);
  const tomorrowStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(tomorrow);

  const titleParts = [
    `Contactar lead: ${lead.cliente_empresa || lead.titulo}`,
    lead.cliente_nombre ? `(${lead.cliente_nombre})` : ''
  ].filter(Boolean);

  const descParts = [
    lead.titulo ? `Solicitud: ${lead.titulo}` : '',
    lead.cliente_telefono ? `Tel: ${lead.cliente_telefono}` : '',
    lead.notas || ''
  ].filter(Boolean);

  const created = await createPendiente({
    userId,
    creadoPorNombre: profile?.nombre || '',
    responsableId: userId,
    responsableNombre: profile?.nombre || '',
    titulo: titleParts.join(' '),
    descripcion: descParts.join(' · '),
    fechaLimite: dateInputToIso(tomorrowStr)
  });

  // Mantener estado actual hasta que el usuario haga clic en Contactado
  const updatedLead = await updateLead(lead.id, {
    pendiente_id: String(created.id)
  });

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('globals:pendientes-changed'));
  }

  return { pendiente: created, lead: updatedLead };
}

export async function convertLeadToProject({
  session,
  lead,
  columnaDestino = 'Sin Asignar'
}) {
  const { data: profiles } = await supabase
    .from('profiles')
    .select('id, nombre, email, rol, cargo, telefono')
    .eq('activo', true)
    .in('rol', ['director_comercial', 'gerente_operaciones', 'asistente_operaciones']);

  const encargados = (profiles || []).map((p) => ({
    id: p.id,
    user_id: p.id,
    nombre: p.nombre,
    rol: p.cargo,
    email: p.email,
    telefono: p.telefono
  }));

  // Si el lead ya tenía un levantamiento creado, traer sus medidas, fotos y vincularlo al nuevo trabajo
  let linkedLev = null;
  if (lead.levantamiento_id) {
    const { data: levRow } = await supabase
      .from('levantamientos')
      .select('*')
      .eq('id', lead.levantamiento_id)
      .maybeSingle();
    if (levRow) linkedLev = levRow;
  }

  const nowIso = new Date().toISOString();
  const empresa = (lead.cliente_empresa || 'Particular').trim();
  const rawTitle = (lead.titulo || 'Nuevo Trabajo').trim();
  const titulo = rawTitle.toLowerCase().includes(empresa.toLowerCase())
    ? rawTitle
    : `${rawTitle} - ${empresa}`;

  const notesParts = [];
  if (lead.notas) notesParts.push(lead.notas.trim());
  if (linkedLev?.ubicacion) notesParts.push(`Ubicación: ${linkedLev.ubicacion}`);
  if (linkedLev?.medidas) notesParts.push(`Medidas: ${linkedLev.medidas}`);
  if (linkedLev?.notas && linkedLev.notas.trim() !== (lead.notas || '').trim()) {
    notesParts.push(linkedLev.notas.trim());
  }

  const parsedMats = (linkedLev?.materiales_sugeridos || '')
    .split(/[,;\n]+/)
    .map((m) => m.trim())
    .filter(Boolean)
    .map((nombre, idx) => ({
      id: `lev-${Date.now()}-${idx}`,
      nombre,
      comprado: false
    }));

  const sharedArchivos = (Array.isArray(linkedLev?.fotos) ? linkedLev.fotos : [])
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

  // Si el levantamiento ya estaba vinculado a un trabajo existente, enlazarlo al lead sin duplicar
  if (linkedLev?.proyecto_id) {
    const { data: existingProj } = await supabase
      .from('proyectos')
      .select('*')
      .eq('id', linkedLev.proyecto_id)
      .maybeSingle();
    if (existingProj) {
      const updatedLead = await updateLead(lead.id, {
        proyecto_id: String(existingProj.id)
      });
      return { proyecto: existingProj, lead: updatedLead };
    }
  }

  if (columnaDestino === 'Sin Asignar') {
    await ensureUnassignedColumn();
  }

  const { data: created, error } = await supabase
    .from('proyectos')
    .insert([
      {
        titulo,
        cliente_empresa: empresa,
        cliente_nombre: lead.cliente_nombre || 'No especificado',
        cliente_telefono: lead.cliente_telefono || '',
        notas: notesParts.join('\n').trim(),
        estado: columnaDestino,
        orden: 0,
        materiales: parsedMats,
        archivos: sharedArchivos,
        encargados,
        levantamiento_fecha: linkedLev ? linkedLev.created_at || nowIso : null,
        fecha_entrega: null,
        fecha_creacion: nowIso,
        fecha_ultima_actualizacion: nowIso
      }
    ])
    .select('*')
    .single();

  if (error) throw error;

  if (linkedLev) {
    try {
      await supabase
        .from('levantamientos')
        .update({
          proyecto_id: String(created.id),
          estado: 'en_proyecto',
          updated_at: nowIso
        })
        .eq('id', linkedLev.id);
    } catch {
      // no bloquear la conversión si falla la sincronización secundaria
    }
  }

  const updatedLead = await updateLead(lead.id, {
    proyecto_id: String(created.id)
  });

  logAudit(session, 'Convirtió Lead en Proyecto', {
    lead_id: lead.id,
    proyecto_id: created.id,
    titulo: created.titulo
  });

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('globals:proyectos-changed', { detail: { id: created.id } }));
  }

  return { proyecto: created, lead: updatedLead };
}
