import { isBoardManager } from '../config/roles';

export const validateProjectMove = (proyecto, _nuevoEstado, _estados, session, userRol = null) => {
  const rol = userRol || session?.user?.user_metadata?.rol;
  const userId = session?.user?.id;
  const isManager = isBoardManager(rol);
  const isEncargado =
    Boolean(userId) &&
    Array.isArray(proyecto?.encargados) &&
    proyecto.encargados.some((e) => e.user_id === userId || e.id === userId);

  if (session && !isManager && !isEncargado) {
    return {
      isValid: false,
      error: 'Solo los encargados de este proyecto o el equipo de Operaciones pueden moverlo.',
      requiresMotive: null,
      isRetroceso: false,
      requiresDias: false
    };
  }

  return {
    isValid: true,
    requiresMotive: null,
    isRetroceso: false,
    requiresDias: false
  };
};

export const formatDateVE = (dateStrOrObj) => {
  if (!dateStrOrObj) return '';
  if (typeof dateStrOrObj === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateStrOrObj)) {
    const [y, m, d] = dateStrOrObj.split('T')[0].split('-');
    return `${d}/${m}/${y}`; } const d = dateStrOrObj instanceof Date ? dateStrOrObj : new Date(dateStrOrObj); if (isNaN(d.getTime())) return String(dateStrOrObj); const day = String(d.getDate()).padStart(2, '0'); const month = String(d.getMonth() + 1).padStart(2, '0'); const year = d.getFullYear(); return `${day}/${month}/${year}`;
};

export const formatDateTimeVE = (dateStrOrObj) => {
  if (!dateStrOrObj) return '';
  const d = dateStrOrObj instanceof Date ? dateStrOrObj : new Date(dateStrOrObj);
  if (isNaN(d.getTime())) return String(dateStrOrObj);
  return d.toLocaleString('es-VE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
};
