import { supabase } from '../supabase';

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
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Caracas',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(d);
    return parts;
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

export async function fetchPendientes(userId) {
  if (!userId) return [];
  const { data, error } = await supabase
    .from('pendientes')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return sortPendientes(data || []);
}

export async function createPendiente({ userId, titulo, descripcion = '', fechaLimite = null }) {
  const { data, error } = await supabase
    .from('pendientes')
    .insert([
      {
        user_id: userId,
        titulo: titulo.trim(),
        descripcion: descripcion.trim(),
        fecha_limite: fechaLimite,
        completado: false
      }
    ])
    .select('*')
    .single();

  if (error) throw error;
  return data;
}

export async function updatePendiente(id, updates) {
  const { data, error } = await supabase
    .from('pendientes')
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

export async function deletePendiente(id) {
  const { error } = await supabase.from('pendientes').delete().eq('id', id);
  if (error) throw error;
}
