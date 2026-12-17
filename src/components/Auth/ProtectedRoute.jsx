import { Navigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { ROLES, getDefaultRoute } from '../../config/roles';
import styles from './ProtectedRoute.module.scss';

export default function ProtectedRoute({ allowedRoles, deniedRoles, children }) {
  const { session, profile, loading, isActive, refreshProfile, signOut } = useAuth();

  if (loading) {
    return (
      <div className={styles.centered}>
        <p style={{ color: '#64748b' }}>Verificando sesión...</p>
      </div>
    );
  }

  if (!session) {
    return <Navigate to="/login" replace />;
  }

  if (!isActive) {
    return (
      <div className={styles.centered}>
        <div className={styles.pendingCard}>
          <span className={styles.badge}>Acceso Pendiente</span>
          <h2>Tu cuenta espera aprobación</h2>
          <p>
            Tu registro fue recibido correctamente. Un administrador de Global&apos;s debe
            aprobar tu cuenta y asignarte tu departamento antes de ingresar al sistema.
          </p>
          <div className={styles.actions}>
            <button type="button" className={styles.btnRefresh} onClick={refreshProfile}>
              Verificar de nuevo
            </button>
            <button type="button" className={styles.btnLogout} onClick={signOut}>
              Cerrar sesión
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (
    allowedRoles &&
    allowedRoles.length > 0 &&
    profile.rol !== ROLES.MASTER &&
    !allowedRoles.includes(profile.rol)
  ) {
    return <Navigate to={getDefaultRoute(profile.rol)} replace />;
  }

  if (
    deniedRoles &&
    deniedRoles.length > 0 &&
    profile.rol !== ROLES.MASTER &&
    deniedRoles.includes(profile.rol)
  ) {
    return <Navigate to={getDefaultRoute(profile.rol)} replace />;
  }

  return children;
}
