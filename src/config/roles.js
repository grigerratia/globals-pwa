export const ROLES = {
  MASTER: 'master',
  DIRECCION_GENERAL: 'direccion_general',
  DIRECTOR_COMERCIAL: 'director_comercial',
  GERENTE_OPERACIONES: 'gerente_operaciones',
  ASISTENTE_OPERACIONES: 'asistente_operaciones',
  ADMIN_RRHH: 'admin_rrhh',
  DISENADOR: 'disenador',
  VENTAS: 'ventas',
  LOGISTICA: 'logistica',
  FABRICACION: 'fabricacion',
  INSTALACION: 'instalacion',
  PENDIENTE: 'pendiente'
};

export const ROLE_LABELS = {
  master: 'Masterusuario 👑',
  direccion_general: 'Dirección General',
  director_comercial: 'Director Comercial',
  gerente_operaciones: 'Gerente de Operaciones',
  asistente_operaciones: 'Asistente de Operaciones',
  admin_rrhh: 'Líder Administrativo y RRHH',
  disenador: 'Diseño Gráfico',
  ventas: 'Ventas y Atención',
  logistica: 'Logística y Compras',
  fabricacion: 'Fabricación / Taller',
  instalacion: 'Instalación y Montaje',
  pendiente: 'Pendiente de Aprobación'
};

export const ASSIGNABLE_ROLES = [
  { value: ROLES.DIRECCION_GENERAL, label: 'Dirección General (Dueño)' },
  { value: ROLES.DIRECTOR_COMERCIAL, label: 'Director Comercial' },
  { value: ROLES.GERENTE_OPERACIONES, label: 'Gerente de Operaciones' },
  { value: ROLES.ASISTENTE_OPERACIONES, label: 'Asistente de Operaciones' },
  { value: ROLES.ADMIN_RRHH, label: 'Líder Administrativo y RRHH' },
  { value: ROLES.DISENADOR, label: 'Diseñador Gráfico' },
  { value: ROLES.VENTAS, label: 'Ventas y Atención' },
  { value: ROLES.LOGISTICA, label: 'Logística y Compras' },
  { value: ROLES.FABRICACION, label: 'Fabricación / Taller' },
  { value: ROLES.INSTALACION, label: 'Instalación y Montaje' }
];

export const getRoleLabel = (rol, cargoFallback = '') => {
  return ROLE_LABELS[rol] || cargoFallback || 'Usuario';
};

export const isMaster = (rol) => rol === ROLES.MASTER;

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

export const canAccessPropuestas = (rol) =>
  [
    ROLES.MASTER,
    ROLES.DIRECCION_GENERAL,
    ROLES.DIRECTOR_COMERCIAL,
    ROLES.GERENTE_OPERACIONES,
    ROLES.ASISTENTE_OPERACIONES,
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
  if (rol === ROLES.DISENADOR) return '/propuestas';
  return '/';
};
