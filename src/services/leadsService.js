import { supabase } from '../supabase';
import { logAudit } from '../utils/audit';
import { createPendiente, dateInputToIso } from './pendientesService';

export async function fetchLeads() {
  const { data, error } = await supabase
    .from('leads')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data || [];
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

  const updatedLead = await updateLead(lead.id, {
    estado: 'convertido',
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

  const nextEstado = lead.estado === 'nuevo' ? 'contactado' : lead.estado;
  const updatedLead = await updateLead(lead.id, {
    estado: nextEstado,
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
  columnaDestino = 'Levantamiento Técnico'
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

  const nowIso = new Date().toISOString();
  const empresa = (lead.cliente_empresa || 'Particular').trim();
  const rawTitle = (lead.titulo || 'Nuevo Trabajo').trim();
  const titulo = rawTitle.toLowerCase().includes(empresa.toLowerCase())
    ? rawTitle
    : `${rawTitle} - ${empresa}`;

  const { data: created, error } = await supabase
    .from('proyectos')
    .insert([
      {
        titulo,
        cliente_empresa: empresa,
        cliente_nombre: lead.cliente_nombre || 'No especificado',
        cliente_telefono: lead.cliente_telefono || '',
        notas: lead.notas || '',
        estado: columnaDestino,
        orden: 0,
        materiales: [],
        archivos: [],
        encargados,
        fecha_entrega: null,
        fecha_creacion: nowIso,
        fecha_ultima_actualizacion: nowIso
      }
    ])
    .select('*')
    .single();

  if (error) throw error;

  const updatedLead = await updateLead(lead.id, {
    estado: 'convertido',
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
