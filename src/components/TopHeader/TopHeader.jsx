import { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  BarChart2,
  LayoutGrid,
  Calculator,
  QrCode,
  LogOut,
  Menu,
  X,
  Kanban,
  Shield,
  ClipboardList,
  ListChecks,
  Briefcase,
  Inbox
} from 'lucide-react';
import BellNotifications from '../KanbanBoard/BellNotifications';
import { useAuth } from '../../context/AuthContext';
import { apiFetch } from '../../services/api';
import {
  ROLES,
  getRoleLabel,
  canAccessDashboard,
  canAccessAdminRRHH,
  canAccessCotizador,
  canAccessLeads,
  canAccessWhatsAppAdmin,
  canAccessTrabajos,
  canAccessLevantamientos
} from '../../config/roles';
import logo from '../../assets/logo.png';
import styles from './TopHeader.module.scss';

const stripEmojis = (str) =>
  String(str || '').replace(/\p{Extended_Pictographic}/gu, '').replace(/\s+/g, ' ').trim();

export default function TopHeader({ session: sessionProp, currentView }) {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [waDisconnected, setWaDisconnected] = useState(false);
  const { session: ctxSession, profile, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const session = sessionProp || ctxSession;
  const rol = profile?.rol || ROLES.PENDIENTE;
  const userName = profile?.nombre || session?.user?.email || 'Usuario';
  const displayRole = stripEmojis(getRoleLabel(rol, profile?.cargo));

  const activeView =
    currentView ||
    (location.pathname.startsWith('/trabajos')
      ? 'trabajos'
      : location.pathname.startsWith('/leads')
      ? 'leads'
      : location.pathname.startsWith('/pendientes')
      ? 'pendientes'
      : location.pathname.startsWith('/propuestas')
      ? 'propuestas'
      : location.pathname.startsWith('/levantamientos')
      ? 'levantamientos'
      : location.pathname.startsWith('/tablero') || location.pathname.startsWith('/kanban')
      ? 'tablero'
      : location.pathname.startsWith('/admin/whatsapp')
      ? 'whatsapp'
      : location.pathname.startsWith('/admin') || location.pathname.startsWith('/rrhh')
      ? 'admin'
      : location.pathname.startsWith('/cotizador')
      ? 'cotizador'
      : location.pathname.startsWith('/dashboard')
      ? 'dashboard'
      : 'operaciones');

  const showDashboard = canAccessDashboard(rol);
  const showAdmin = canAccessAdminRRHH(rol);
  const showCotizador = canAccessCotizador(rol);
  const showLeads = canAccessLeads(rol);
  const showWhatsApp = canAccessWhatsAppAdmin(rol);
  const showTrabajos = canAccessTrabajos(rol);
  const showLevantamientos = canAccessLevantamientos(rol);
  const isActiveUser = rol !== ROLES.PENDIENTE;

  useEffect(() => {
    if (!showWhatsApp || !session?.user?.id) return;
    let active = true;

    const checkWa = async () => {
      try {
        const res = await apiFetch('/api/whatsapp/status', { timeoutMs: 8000 });
        if (active) setWaDisconnected(res?.status !== 'CONNECTED');
      } catch {
        // Silencioso si el servidor está reiniciando
      }
    };

    checkWa();
    const timer = setInterval(checkWa, 60000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [showWhatsApp, session?.user?.id]);

  const goTo = (path) => {
    setIsMobileMenuOpen(false);
    navigate(path);
  };

  const navItems = [
    isActiveUser && { key: 'operaciones', path: '/operaciones', label: 'Inicio', icon: LayoutGrid },
    showTrabajos && { key: 'trabajos', path: '/trabajos', label: 'Trabajos', icon: Briefcase },
    showLeads && { key: 'leads', path: '/leads', label: 'Leads', icon: Inbox },
    isActiveUser && { key: 'pendientes', path: '/pendientes', label: 'Pendientes', icon: ListChecks },
    showLevantamientos && { key: 'levantamientos', path: '/levantamientos', label: 'Levantamientos', icon: ClipboardList },
    showDashboard && { key: 'dashboard', path: '/dashboard', label: 'Métricas', icon: BarChart2 },
    showCotizador && { key: 'cotizador', path: '/cotizador', label: 'Cotizador', icon: Calculator },
    showAdmin && { key: 'admin', path: '/admin', label: 'Equipo', icon: Shield }
  ].filter(Boolean);

  return (
    <>
      <header className={styles.topHeader}>
        <div className={styles.leftGroup}>
          <button type="button" className={styles.logoBtn} onClick={() => goTo('/operaciones')} title="Inicio">
            <img src={logo} alt="Global's" />
          </button>
          <span className={styles.dividerVert} />
          <div className={styles.profileInfo}>
            <span className={styles.userName} title={userName}>{userName}</span>
            <span className={styles.userRole}>{displayRole}</span>
          </div>
        </div>

        <nav className={styles.navDesktop} aria-label="Navegación principal">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.key;
            return (
              <button
                key={item.key}
                type="button"
                className={`${styles.navItem} ${isActive ? styles.active : ''}`}
                onClick={() => goTo(item.path)}
              >
                <Icon size={16} strokeWidth={isActive ? 1.85 : 1.45} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className={styles.rightGroup}>
          <BellNotifications session={session} />

          {showWhatsApp && (
            <button
              type="button"
              className={`${styles.iconAction} ${styles.desktopIconOnly} ${activeView === 'whatsapp' ? styles.activeIcon : ''}`}
              title={waDisconnected ? 'WhatsApp desconectado — clic para reconectar' : 'Conexión WhatsApp activa'}
              onClick={() => goTo('/admin/whatsapp')}
            >
              <QrCode size={18} strokeWidth={1.55} />
              {waDisconnected && <span className={styles.waAlertDot} aria-label="WhatsApp desconectado" />}
            </button>
          )}

          <button type="button" className={styles.logoutBtn} onClick={signOut} title="Cerrar sesión">
            <LogOut size={15} strokeWidth={1.55} />
            <span>Salir</span>
          </button>

          <button
            type="button"
            className={styles.mobileMenuBtn}
            onClick={() => setIsMobileMenuOpen((v) => !v)}
            aria-label="Menú"
          >
            {isMobileMenuOpen ? <X size={21} /> : <Menu size={21} />}
            {waDisconnected && !isMobileMenuOpen && <span className={styles.waAlertDot} />}
          </button>
        </div>
      </header>

      {isMobileMenuOpen && (
        <>
          <div className={styles.mobileBackdrop} onClick={() => setIsMobileMenuOpen(false)} />
          <div className={styles.mobileDropdown}>
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  className={`${styles.mobileMenuItem} ${activeView === item.key ? styles.activeMobile : ''}`}
                  onClick={() => goTo(item.path)}
                >
                  <Icon size={19} strokeWidth={1.6} />
                  <span>{item.label}</span>
                </button>
              );
            })}

            {showTrabajos && (
              <button
                type="button"
                className={`${styles.mobileMenuItem} ${activeView === 'tablero' ? styles.activeMobile : ''}`}
                style={{ opacity: 0.72 }}
                onClick={() => goTo('/tablero')}
              >
                <Kanban size={18} strokeWidth={1.5} />
                <span>Tablero clásico</span>
              </button>
            )}

            {showWhatsApp && (
              <button
                type="button"
                className={`${styles.mobileMenuItem} ${activeView === 'whatsapp' ? styles.activeMobile : ''}`}
                onClick={() => goTo('/admin/whatsapp')}
              >
                <QrCode size={19} strokeWidth={1.6} />
                <span>WhatsApp</span>
                {waDisconnected && <span className={styles.waMobileTag}>Desconectado</span>}
              </button>
            )}

            <div className={styles.mobileDivider} />

            <button
              type="button"
              className={`${styles.mobileMenuItem} ${styles.danger}`}
              onClick={signOut}
            >
              <LogOut size={19} strokeWidth={1.6} />
              <span>Cerrar sesión</span>
            </button>
          </div>
        </>
      )}
    </>
  );
}
