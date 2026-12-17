import './utils/logger';
import { useState, useEffect } from 'react';
import { Routes, Route, Navigate, Link, useParams } from 'react-router-dom';
import { Bug } from 'lucide-react';
import { useAuth } from './context/AuthContext';
import { BACKEND_URL, apiFetch } from './services/api';
import { ROLES, canUseDinamo, isMaster, isDesignerRole, getDefaultRoute } from './config/roles';
import ProtectedRoute from './components/Auth/ProtectedRoute';
import Login from './components/Auth/Login';
import KanbanBoard from './components/KanbanBoard/KanbanBoard';
import ExecutiveDashboard from './components/ExecutiveDashboard/ExecutiveDashboard';
import AdminRRHHDashboard from './components/AdminRRHHDashboard/AdminRRHHDashboard';
import PropuestasStudio from './components/Propuestas/PropuestasStudio';
import LevantamientosHub from './components/Levantamientos/LevantamientosHub';
import PendientesView from './components/Pendientes/PendientesView';
import TrabajosView from './components/Trabajos/TrabajosView';
import LeadsView from './components/Leads/LeadsView';
import WhatsAppAdmin from './components/WhatsAppAdmin';
import Cotizador from './components/Cotizador/Cotizador';
import Dashboard from './components/Dashboard/Dashboard';
import Legales from './components/Legales/Legales';
import DinamoAgent from './components/Dinamo/DinamoAgent';
import OfflineSyncBar from './components/Common/OfflineSyncBar';
import SeasonalOverlay from './components/Common/SeasonalOverlay';
import { SeasonalThemeProvider } from './context/SeasonalThemeContext';
import DebugConsole from './components/DebugConsole';

function LegalesRoute() {
  const { pagina } = useParams();
  return <Legales pagina={pagina} />;
}

function HomeRedirect() {
  const { session, profile } = useAuth();
  if (profile?.rol === ROLES.ADMIN_RRHH) {
    return <Navigate to="/admin" replace />;
  }
  if (isDesignerRole(profile?.rol)) {
    return <Navigate to="/propuestas" replace />;
  }
  return <ExecutiveDashboard session={session} />;
}

export default function App() {
  const { session, profile, loading, isActive, toastMessage } = useAuth();
  const [dinamoOpen, setDinamoOpen] = useState(false);
  const [debugOpen, setDebugOpen] = useState(false);

  useEffect(() => {
    const applyFontSize = (px) => {
      const n = Number(px);
      if (Number.isFinite(n) && n >= 12 && n <= 22) {
        document.documentElement.style.fontSize = `${Math.round(n)}px`;
        try {
          localStorage.setItem('globals_ui_font_px', String(Math.round(n)));
        } catch {
          // Ignorar si storage no está disponible
        }
      }
    };

    try {
      const cached = localStorage.getItem('globals_ui_font_px');
      if (cached) applyFontSize(cached);
    } catch {
      // Ignorar
    }

    if (!session?.user?.id || !isActive) return undefined;

    const loadUiPrefs = async () => {
      try {
        const res = await apiFetch('/api/ui-preferences', { timeoutMs: 8000 });
        if (res?.fontSizePx) applyFontSize(res.fontSizePx);
      } catch {
        // Silencioso si el servidor está arrancando
      }
    };

    loadUiPrefs();
    window.addEventListener('globals:ui-prefs-changed', loadUiPrefs);
    return () => {
      window.removeEventListener('globals:ui-prefs-changed', loadUiPrefs);
    };
  }, [session?.user?.id, isActive]);

  useEffect(() => {
    const pingBackend = async () => {
      try {
        await fetch(`${BACKEND_URL}/api/ping`);
      } catch {
        // Silencioso en caso de cold start
      }
    };
    pingBackend();
    const pingInterval = setInterval(pingBackend, 10 * 60 * 1000);
    return () => clearInterval(pingInterval);
  }, []);

  if (loading) {
    return (
      <div
        style={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          height: '100vh',
          fontFamily: 'sans-serif',
          color: '#64748b'
        }}
      >
        Cargando aplicación...
      </div>
    );
  }

  const rol = profile?.rol;

  return (
    <SeasonalThemeProvider>
      <SeasonalOverlay />
      <OfflineSyncBar />
      <Routes>
        <Route
          path="/login"
          element={
            session && isActive ? <Navigate to={getDefaultRoute(rol)} replace /> : <Login />
          }
        />

        <Route path="/legales/:pagina" element={<LegalesRoute />} />

        <Route
          path="/"
          element={
            <ProtectedRoute>
              <HomeRedirect />
            </ProtectedRoute>
          }
        />

        <Route
          path="/operaciones"
          element={
            <ProtectedRoute>
              <ExecutiveDashboard session={session} />
            </ProtectedRoute>
          }
        />

        <Route
          path="/tablero"
          element={
            <ProtectedRoute allowedRoles={[ROLES.MASTER]}>
              <KanbanBoard session={session} />
            </ProtectedRoute>
          }
        />

        <Route path="/kanban" element={<Navigate to="/tablero" replace />} />

        <Route
          path="/levantamientos"
          element={
            <ProtectedRoute
              deniedRoles={[ROLES.ADMIN_RRHH, ROLES.ASISTENTE_ADMINISTRATIVO]}
            >
              <LevantamientosHub />
            </ProtectedRoute>
          }
        />

        <Route
          path="/pendientes"
          element={
            <ProtectedRoute>
              <PendientesView />
            </ProtectedRoute>
          }
        />

        <Route
          path="/trabajos"
          element={
            <ProtectedRoute allowedRoles={[ROLES.MASTER]}>
              <TrabajosView />
            </ProtectedRoute>
          }
        />

        <Route
          path="/leads"
          element={
            <ProtectedRoute
              allowedRoles={[
                ROLES.DIRECCION_GENERAL,
                ROLES.DIRECTOR_COMERCIAL,
                ROLES.GERENTE_OPERACIONES
              ]}
            >
              <LeadsView />
            </ProtectedRoute>
          }
        />

        <Route
          path="/propuestas"
          element={
            <ProtectedRoute
              allowedRoles={[
                ROLES.DIRECCION_GENERAL,
                ROLES.DIRECTOR_COMERCIAL,
                ROLES.GERENTE_OPERACIONES,
                ROLES.ASISTENTE_OPERACIONES,
                ROLES.LIDER_CREATIVO,
                ROLES.DISENADOR,
                ROLES.VENTAS
              ]}
            >
              <PropuestasStudio />
            </ProtectedRoute>
          }
        />

        <Route
          path="/admin"
          element={
            <ProtectedRoute allowedRoles={[ROLES.DIRECCION_GENERAL, ROLES.ADMIN_RRHH]}>
              <AdminRRHHDashboard session={session} />
            </ProtectedRoute>
          }
        />

        <Route path="/rrhh" element={<Navigate to="/admin" replace />} />

        <Route
          path="/dashboard"
          element={
            <ProtectedRoute
              allowedRoles={[
                ROLES.DIRECCION_GENERAL,
                ROLES.DIRECTOR_COMERCIAL,
                ROLES.GERENTE_OPERACIONES,
                ROLES.ADMIN_RRHH
              ]}
            >
              <Dashboard session={session} />
            </ProtectedRoute>
          }
        />

        <Route
          path="/cotizador"
          element={
            <ProtectedRoute
              allowedRoles={[
                ROLES.DIRECCION_GENERAL,
                ROLES.DIRECTOR_COMERCIAL,
                ROLES.GERENTE_OPERACIONES,
                ROLES.ASISTENTE_OPERACIONES,
                ROLES.VENTAS
              ]}
            >
              <Cotizador />
            </ProtectedRoute>
          }
        />

        <Route
          path="/admin/whatsapp"
          element={
            <ProtectedRoute allowedRoles={[ROLES.DIRECCION_GENERAL, ROLES.DIRECTOR_COMERCIAL, ROLES.GERENTE_OPERACIONES]}>
              <WhatsAppAdmin />
            </ProtectedRoute>
          }
        />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>

      {session && isActive && canUseDinamo(rol) && (
        <>
          <button
            type="button"
            onClick={() => setDinamoOpen(true)}
            title="Hablar con Dinamo IA"
            aria-label="Hablar con Dinamo IA"
            style={{
              position: 'fixed',
              bottom: '1.15rem',
              right: '1rem',
              width: '52px',
              height: '52px',
              borderRadius: '50%',
              background: '#F29718',
              color: '#FFFFFF',
              border: '1px solid #DC830A',
              boxShadow: '0 6px 18px rgba(242, 151, 24, 0.36)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              zIndex: 1500,
              transition: 'transform 0.16s ease, background 0.16s ease'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'scale(1.06)';
              e.currentTarget.style.background = '#DC830A';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'scale(1)';
              e.currentTarget.style.background = '#F29718';
            }}
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" x2="12" y1="19" y2="22" />
            </svg>
          </button>
          {dinamoOpen && <DinamoAgent onClose={() => setDinamoOpen(false)} />}
        </>
      )}

      {debugOpen && isMaster(rol) && <DebugConsole onClose={() => setDebugOpen(false)} />}

      {toastMessage && (
        <div
          style={{
            position: 'fixed',
            bottom: '20px',
            right: '20px',
            background: '#3b82f6',
            color: 'white',
            padding: '12px 24px',
            borderRadius: '8px',
            boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
            zIndex: 9999,
            display: 'flex',
            flexDirection: 'column',
            gap: '4px'
          }}
        >
          <strong style={{ fontSize: '14px' }}>{toastMessage.title}</strong>
          <span style={{ fontSize: '12px' }}>{toastMessage.body}</span>
        </div>
      )}

      <div
        style={{
          position: 'fixed',
          bottom: '4px',
          right: '12px',
          fontSize: '0.65rem',
          color: '#94a3b8',
          display: 'flex',
          gap: '8px',
          zIndex: 100,
          opacity: 0.7
        }}
      >
        <Link to="/legales/terminos-y-condiciones" style={{ color: 'inherit', textDecoration: 'none' }}>Términos</Link>
        <span>|</span>
        <Link to="/legales/aviso-legal" style={{ color: 'inherit', textDecoration: 'none' }}>Legal</Link>
        <span>|</span>
        <Link to="/legales/politica-de-cookies" style={{ color: 'inherit', textDecoration: 'none' }}>Cookies</Link>
        <span>|</span>
        <Link to="/legales/politica-de-privacidad" style={{ color: 'inherit', textDecoration: 'none' }}>Privacidad</Link>
        {isMaster(rol) && (
          <>
            <span>|</span>
            <button
              onClick={() => setDebugOpen(true)}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'inherit',
                cursor: 'pointer',
                padding: 0,
                display: 'flex',
                alignItems: 'center',
                opacity: 0.7
              }}
              title="Ver registro de errores"
            >
              <Bug size={12} />
            </button>
          </>
        )}
      </div>
    </SeasonalThemeProvider>
  );
}
