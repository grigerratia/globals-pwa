import { supabase } from '../supabase';

export const UNASSIGNED_COLUMN = 'Sin Asignar';

let ensuredPromise = null;

/**
 * Garantiza que la fila fija "Sin Asignar" exista en la tabla `columnas`
 * para satisfacer la llave foránea `fk_estado_columna` de `proyectos.estado`.
 */
export async function ensureUnassignedColumn() {
  if (ensuredPromise) return ensuredPromise;

  ensuredPromise = (async () => {
    try {
      const { data, error } = await supabase
        .from('columnas')
        .select('nombre')
        .eq('nombre', UNASSIGNED_COLUMN)
        .maybeSingle();

      if (!error && data?.nombre) return true;

      const { error: insErr } = await supabase
        .from('columnas')
        .insert([{ nombre: UNASSIGNED_COLUMN, orden: 0, dias_defecto: 7 }]);

      // 23505 = unique_violation (ya existe por carrera concurrente)
      if (!insErr || insErr.code === '23505') return true;
      ensuredPromise = null;
      return false;
    } catch {
      ensuredPromise = null;
      return false;
    }
  })();

  return ensuredPromise;
}
