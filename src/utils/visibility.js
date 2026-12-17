import { ROLES, isSuperAdmin, isDesignerRole, isBoardManager } from '../config/roles';

function norm(value) {
  return String(value || '').trim().toLowerCase();
}

/**
 * Solo Master y roles administrativos/directivos ven información global de toda la empresa.
 * Todos los demás usuarios ven únicamente los registros donde son responsables, encargados o creadores.
 */
export function canSeeAllData(rol) {
  return isSuperAdmin(rol);
}

export function isUserAssignedToProject(project, { userId, email, rol } = {}) {
  if (canSeeAllData(rol)) return true;
  if (!project) return false;

  const uid = userId ? String(userId) : '';
  const mail = norm(email);
  const encargados = Array.isArray(project.encargados) ? project.encargados : [];

  return encargados.some((e) => {
    if (!e || typeof e !== 'object') return false;
    if (uid && (String(e.user_id || '') === uid || String(e.id || '') === uid)) return true;
    if (mail && norm(e.email) === mail) return true;
    return false;
  });
}

export function isUserRelatedToPropuesta(propuesta, { userId, rol } = {}) {
  if (canSeeAllData(rol) || isBoardManager(rol) || rol === ROLES.LIDER_CREATIVO) return true;
  if (!propuesta || !userId) return false;
  const uid = String(userId);
  return String(propuesta.disenador_id || '') === uid || String(propuesta.creado_por || '') === uid;
}

export function isUserRelatedToLevantamiento(lev, { userId, rol } = {}) {
  if (canSeeAllData(rol)) return true;
  // Diseñadores y Líder Creativo ven todas las hojas para poder diseñar con esa información
  if (isDesignerRole(rol)) return Boolean(lev);
  if (!lev) return false;
  if (lev.isOfflinePending) return true;
  if (!userId) return false;
  const uid = String(userId);
  return String(lev.responsable_id || '') === uid || String(lev.creado_por || '') === uid;
}

/** Puede editar la hoja: admins/master, o quien la creó o es responsable (nunca el Diseñador). */
export function canEditLevantamiento(lev, { userId, rol } = {}) {
  if (rol === 'disenador') return false;
  if (canSeeAllData(rol)) return true;
  if (!lev) return true;
  if (lev.isOfflinePending) return true;
  if (!userId) return false;
  const uid = String(userId);
  return String(lev.responsable_id || '') === uid || String(lev.creado_por || '') === uid;
}

export function isUserRelatedToPendiente(task, { userId } = {}) {
  if (!task || !userId) return false;
  const uid = String(userId);
  return String(task.user_id || '') === uid || String(task.responsable_id || '') === uid;
}
