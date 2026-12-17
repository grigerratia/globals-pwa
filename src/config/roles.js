export const ROLES = {
  MASTER: 'master',
  DIRECCION_GENERAL: 'direccion_general', // Legacy compatible
  DIRECTOR_COMERCIAL: 'director_comercial',
  GERENTE_OPERACIONES: 'gerente_operaciones',
  ASISTENTE_OPERACIONES: 'asistente_operaciones',
  ADMIN_RRHH: 'admin_rrhh',
  ASISTENTE_ADMINISTRATIVO: 'asistente_administrativo',
  LIDER_CREATIVO: 'lider_creativo',
  DISENADOR: 'disenador',
  LOGISTICA: 'logistica',
  ESPECIALISTA_PRODUCCION: 'especialista_produccion',
  ESPECIALISTA_IMPRESION: 'especialista_impresion',
  SISTEMA: 'sistema',
  EVENTUAL: 'eventual',
  // Legacy compatibles para usuarios ya existentes (no se ofrecen al crear nuevos)
  VENTAS: 'ventas',
  FABRICACION: 'fabricacion',
  INSTALACION: 'instalacion',
  PENDIENTE: 'pendiente'
};

export const ROLE_LABELS = {
  master: 'Masterusuario 👑',
  direccion_general: 'Dirección General',
  director_comercial: 'Director Comercial',
  gerente_operaciones: 'Gerente de Operaciones',
  asistente_operaciones: 'Asistente del Gerente de Operaciones',
  admin_rrhh: 'Líder Administrativo y RRHH',
  asistente_administrativo: 'Asistente Administrativo',
  lider_creativo: 'Líder Creativo',
  disenador: 'Diseñador',
  logistica: 'Coordinador Logístico',
  especialista_produccion: 'Especialista de Producción',
  especialista_impresion: 'Especialista de Impresión',
  sistema: 'Sistema',
  eventual: 'Eventual',
  // Legacy
  ventas: 'Ventas y Atención',
  fabricacion: 'Fabricación / Taller',
  instalacion: 'Instalación y Montaje',
  pendiente: 'Pendiente de Aprobación'
};

export const ASSIGNABLE_ROLES = [
  { value: ROLES.DIRECTOR_COMERCIAL, label: 'Director Comercial' },
  { value: ROLES.GERENTE_OPERACIONES, label: 'Gerente de Operaciones' },
  { value: ROLES.ASISTENTE_OPERACIONES, label: 'Asistente del Gerente de Operaciones' },
  { value: ROLES.ADMIN_RRHH, label: 'Líder Administrativo y RRHH' },
  { value: ROLES.ASISTENTE_ADMINISTRATIVO, label: 'Asistente Administrativo' },
  { value: ROLES.LIDER_CREATIVO, label: 'Líder Creativo' },
  { value: ROLES.DISENADOR, label: 'Diseñador' },
  { value: ROLES.LOGISTICA, label: 'Coordinador Logístico' },
  { value: ROLES.ESPECIALISTA_PRODUCCION, label: 'Especialista de Producción' },
  { value: ROLES.ESPECIALISTA_IMPRESION, label: 'Especialista de Impresión' },
  { value: ROLES.SISTEMA, label: 'Sistema' },
  { value: ROLES.EVENTUAL, label: 'Eventual' }
];

export const getRoleLabel = (rol, cargoFallback = '') => {
  return ROLE_LABELS[rol] || cargoFallback || 'Usuario';
};

export const isMaster = (rol) => rol === ROLES.MASTER;

// Módulo de Trabajos y Tablero reservado únicamente para Masterusuario (reversible desde aquí)
export const canAccessTrabajos = (rol) => rol === ROLES.MASTER;

// Levantamientos: todos los usuarios activos EXCEPTO RRHH/Admin.
// Diseñadores pueden VERLOS (solo lectura) para diseñar con esa información; Líder Creativo SÍ puede crearlos.
export const canAccessLevantamientos = (rol) =>
  Boolean(rol) &&
  ![
    ROLES.PENDIENTE,
    ROLES.ADMIN_RRHH,
    ROLES.ASISTENTE_ADMINISTRATIVO
  ].includes(rol);

export const canCreateLevantamientos = (rol) =>
  canAccessLevantamientos(rol) && rol !== ROLES.DISENADOR;

export const isDesignerRole = (rol) =>
  [ROLES.DISENADOR, ROLES.LIDER_CREATIVO].includes(rol);

export const isSuperAdmin = (rol) =>
  [
    ROLES.MASTER,
    ROLES.DIRECCION_GENERAL,
    ROLES.DIRECTOR_COMERCIAL,
    ROLES.GERENTE_OPERACIONES,
    ROLES.ADMIN_RRHH
  ].includes(rol);

export const isBoardManager = (rol) =>
  [
    ROLES.MASTER,
    ROLES.DIRECCION_GENERAL,
    ROLES.DIRECTOR_COMERCIAL,
    ROLES.GERENTE_OPERACIONES,
    ROLES.ASISTENTE_OPERACIONES
  ].includes(rol);

export const isPropuestaApprover = (rol) =>
  [
    ROLES.MASTER,
    ROLES.DIRECCION_GENERAL,
    ROLES.DIRECTOR_COMERCIAL,
    ROLES.GERENTE_OPERACIONES
  ].includes(rol);

export const canCreatePropuestas = (rol) =>
  isPropuestaApprover(rol) || rol === ROLES.LIDER_CREATIVO || rol === ROLES.VENTAS;

export const canAccessPropuestas = (rol) =>
  [
    ROLES.MASTER,
    ROLES.DIRECCION_GENERAL,
    ROLES.DIRECTOR_COMERCIAL,
    ROLES.GERENTE_OPERACIONES,
    ROLES.ASISTENTE_OPERACIONES,
    ROLES.LIDER_CREATIVO,
    ROLES.DISENADOR,
    ROLES.VENTAS
  ].includes(rol);

export const canAccessAdminRRHH = (rol) =>
  [ROLES.MASTER, ROLES.DIRECCION_GENERAL, ROLES.ADMIN_RRHH].includes(rol);

export const canAccessDashboard = (rol) => isSuperAdmin(rol);

export const canAccessCotizador = (rol) =>
  isBoardManager(rol) || rol === ROLES.VENTAS;

export const canAccessLeads = (rol) =>
  [
    ROLES.MASTER,
    ROLES.DIRECCION_GENERAL,
    ROLES.DIRECTOR_COMERCIAL,
    ROLES.GERENTE_OPERACIONES
  ].includes(rol);

export const canAccessWhatsAppAdmin = (rol) =>
  [ROLES.MASTER, ROLES.DIRECCION_GENERAL, ROLES.DIRECTOR_COMERCIAL, ROLES.GERENTE_OPERACIONES].includes(rol);

export const canManageWhatsAppConnection = (rol) =>
  [ROLES.MASTER, ROLES.DIRECCION_GENERAL, ROLES.DIRECTOR_COMERCIAL, ROLES.GERENTE_OPERACIONES].includes(rol);

export const canUseDinamo = (rol) => isSuperAdmin(rol);

export const getDefaultRoute = (rol) => {
  if (rol === ROLES.ADMIN_RRHH) return '/admin';
  if (isDesignerRole(rol)) return '/propuestas';
  return '/';
};
