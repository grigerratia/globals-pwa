import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  ClipboardList,
  Palette,
  ListChecks,
  Briefcase,
  ChevronRight,
  Inbox,
  Shield
} from 'lucide-react';
import { supabase } from '../../supabase';
import { useAuth } from '../../context/AuthContext';
import {
  ROLES,
  canAccessPropuestas,
  canAccessLeads,
  canAccessTrabajos,
  canAccessLevantamientos
} from '../../config/roles';
import {
  canSeeAllData,
  isUserAssignedToProject
} from '../../utils/visibility';
import { listOfflineLevantamientos } from '../../utils/offlineLevantamientos';
import styles from './ExecutiveDashboard.module.scss';
import GlobalSearch from '../GlobalSearch/GlobalSearch';
import TopHeader from '../TopHeader/TopHeader';
import ProjectDetailModal from '../Modals/ProjectDetailModal';
import { formatDateTimeVE } from '../../utils/kanbanRules';

const isValidActivityLog = (log) => {
  if (!log || !log.accion) return false;
  const acc = String(log.accion).trim().toUpperCase();
  if (acc === 'INICIÓ SESIÓN') return false;
  if (acc.startsWith('ERROR') || acc.startsWith('WARN') || acc.includes('BUG')) return false;
  return true;
};

const isProjectActivityLog = (log) => {
  if (!log) return false;
  if (log.detalles?.proyecto_id) return true;
  const acc = String(log.accion || '').toLowerCase();
  return (
    acc.includes('proyecto') ||
    acc.includes('trabajo') ||
    acc.includes('columna del tablero') ||
    acc.includes('columnas del tablero') ||
    acc.includes('movió proyecto')
  );
};

const isClosedOrInactiveProject = (estado) => {
  const e = String(estado || '').toLowerCase().trim();
  return (
    e.includes('cancelado') ||
    e === 'archivado' ||
    e.includes('entregado') ||
    e.includes('pagado y cerrado') ||
    e === 'cerrado'
  );
};

export default function ExecutiveDashboard({ session: sessionProp }) {
  const { session: ctxSession, profile } = useAuth();
  const session = sessionProp || ctxSession;
  const userId = session?.user?.id;
  const navigate = useNavigate();

  const [counts, setCounts] = useState({
    levantamientos: 0,
    leads: 0,
    equipo: 0,
    diseno: 0,
    pendientes: 0,
    trabajos: 0
  });
  const [estados, setEstados] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [proyectoDetalleId, setProyectoDetalleId] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [showAllLogs, setShowAllLogs] = useState(false);

  const rol = profile?.rol;
  const userEmail = session?.user?.email || profile?.email || '';
  const seesAll = canSeeAllData(rol);
  const showTrabajosCard = canAccessTrabajos(rol);
  const showDisenoCard = canAccessPropuestas(rol);
  const showLeadsCard = canAccessLeads(rol);
  const showLevantamientoCard = canAccessLevantamientos(rol);
  const showEquipoCard = rol === ROLES.ADMIN_RRHH;

  const fetchLogs = useCallback(async () => {
    try {
      let query = supabase
        .from('audit_logs')
        .select('*')
        .neq('accion', 'Inició sesión')
        .not('accion', 'ilike', 'ERROR%')
        .not('accion', 'ilike', 'WARN%')
        .order('created_at', { ascending: false })
        .limit(25);
      if (!seesAll && userId) {
        query = query.eq('usuario_id', userId);
      }
      const { data: logs, error } = await query;
      if (!error && logs) {
        setAuditLogs(
          logs.filter((l) => isValidActivityLog(l) && (showTrabajosCard || !isProjectActivityLog(l)))
        );
      }
    } catch (err) {
      console.warn('Error en fetchLogs:', err);
    }
  }, [seesAll, userId, showTrabajosCard]);

  const refreshCounts = useCallback(async () => {
    try {
      const levQuery = () => {
        let q = supabase.from('levantamientos').select('id, estado, responsable_id, creado_por').neq('estado', 'archivado');
        if (!seesAll && userId) {
          q = q.or(`responsable_id.eq.${userId},creado_por.eq.${userId}`);
        }
        return q;
      };

      const propQuery = () => {
        let q = supabase
          .from('propuestas_diseno')
          .select('id, disenador_id, creado_por')
          .not('estado', 'in', '("convertido_proyecto","rechazado_cliente")');
        if (!seesAll && userId) {
          q = q.or(`disenador_id.eq.${userId},creado_por.eq.${userId}`);
        }
        return q;
      };

      const [levRes, offlineLevs, leadsRes, equipoRes, propRes, pendRes, proyRes] = await Promise.all([
        showLevantamientoCard ? levQuery() : Promise.resolve({ data: [], error: null }),
        showLevantamientoCard
          ? listOfflineLevantamientos().catch(() => [])
          : Promise.resolve([]),
        showLeadsCard
          ? supabase
              .from('leads')
              .select('id, estado')
              .neq('estado', 'contactado')
          : Promise.resolve({ data: [], error: null }),
        showEquipoCard
          ? supabase
              .from('profiles')
              .select('id')
              .eq('activo', true)
              .neq('rol', 'pendiente')
          : Promise.resolve({ data: [], error: null }),
        showDisenoCard ? propQuery() : Promise.resolve({ data: [], error: null }),
        userId
          ? supabase
              .from('pendientes')
              .select('id')
              .or(`user_id.eq.${userId},responsable_id.eq.${userId}`)
              .eq('completado', false)
          : Promise.resolve({ data: [], error: null }),
        showTrabajosCard
          ? supabase.from('proyectos').select('id, estado, encargados')
          : Promise.resolve({ data: [], error: null })
      ]);

      const activeJobs = (proyRes.data || []).filter(
        (p) =>
          !isClosedOrInactiveProject(p.estado) &&
          isUserAssignedToProject(p, { userId, email: userEmail, rol })
      ).length;
      const levCount = (levRes.error ? 0 : (levRes.data || []).length) + (offlineLevs?.length || 0);
      const leadsCount = leadsRes.error ? 0 : (leadsRes.data || []).length;
      const equipoCount = equipoRes.error ? 0 : (equipoRes.data || []).length;
      const disenoCount = propRes.error ? 0 : (propRes.data || []).length;
      const pendCount = pendRes.error ? 0 : (pendRes.data || []).length;

      setCounts({
        levantamientos: levCount,
        leads: leadsCount,
        equipo: equipoCount,
        diseno: disenoCount,
        pendientes: pendCount,
        trabajos: activeJobs
      });
    } catch (err) {
      console.warn('Error actualizando contadores:', err);
    }
  }, [showDisenoCard, showLeadsCard, showLevantamientoCard, showEquipoCard, showTrabajosCard, userId, userEmail, rol, seesAll]);

  useEffect(() => {
    let isMounted = true;

    async function fetchData() {
      try {
        const { data: colsData } = await supabase
          .from('columnas')
          .select('nombre')
          .order('orden', { ascending: true });
        if (colsData && isMounted) setEstados(colsData.map((c) => c.nombre));
        await Promise.all([refreshCounts(), fetchLogs()]);
      } finally {
        if (isMounted) setCargando(false);
      }
    }
    fetchData();

    const handleLocalChange = () => {
      if (isMounted) {
        refreshCounts();
        fetchLogs();
      }
    };
    window.addEventListener('globals:proyectos-changed', handleLocalChange);
    window.addEventListener('globals:pendientes-changed', handleLocalChange);
    window.addEventListener('globals:levantamientos-synced', handleLocalChange);

    const channel = supabase
      .channel(`home_dashboard_${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'proyectos' }, () => {
        if (isMounted) refreshCounts();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'propuestas_diseno' }, () => {
        if (isMounted) refreshCounts();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'levantamientos' }, () => {
        if (isMounted) refreshCounts();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leads' }, () => {
        if (isMounted) refreshCounts();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pendientes' }, () => {
        if (isMounted) refreshCounts();
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'audit_logs' }, (payload) => {
        if (!isValidActivityLog(payload.new) || !isMounted) return;
        if (!showTrabajosCard && isProjectActivityLog(payload.new)) return;
        if (!seesAll && userId && String(payload.new?.usuario_id || '') !== String(userId)) return;
        setAuditLogs((prev) => [payload.new, ...prev.filter((l) => l.id !== payload.new?.id)].slice(0, 25));
      })
      .subscribe();

    return () => {
      isMounted = false;
      window.removeEventListener('globals:proyectos-changed', handleLocalChange);
      window.removeEventListener('globals:pendientes-changed', handleLocalChange);
      window.removeEventListener('globals:levantamientos-synced', handleLocalChange);
      supabase.removeChannel(channel);
    };
  }, [fetchLogs, refreshCounts, seesAll, userId, showTrabajosCard]);

  if (cargando) {
    return (
      <div className={styles.loadingContainer}>
        <div className={styles.spinner} />
      </div>
    );
  }

  const cards = [
    showLeadsCard && {
      key: 'leads',
      title: 'Leads',
      count: counts.leads,
      cls: styles.cardLevantamiento,
      icon: Inbox,
      path: '/leads'
    },
    showEquipoCard && {
      key: 'equipo',
      title: 'Equipo',
      count: counts.equipo,
      cls: styles.cardDiseno,
      icon: Shield,
      path: '/admin'
    },
    showDisenoCard && {
      key: 'diseno',
      title: 'Diseño',
      count: counts.diseno,
      cls: styles.cardDiseno,
      icon: Palette,
      path: '/propuestas'
    },
    {
      key: 'pendientes',
      title: 'Pendientes',
      count: counts.pendientes,
      cls: styles.cardPendientes,
      icon: ListChecks,
      path: '/pendientes'
    },
    showLevantamientoCard && {
      key: 'levantamiento',
      title: 'Levantamiento',
      count: counts.levantamientos,
      cls: styles.cardTrabajos,
      icon: ClipboardList,
      path: '/levantamientos'
    },
    showTrabajosCard && {
      key: 'trabajos',
      title: 'Trabajos',
      count: counts.trabajos,
      cls: styles.cardTrabajos,
      icon: Briefcase,
      path: '/trabajos'
    }
  ].filter(Boolean);

  const visibleLogs = showAllLogs ? auditLogs : auditLogs.slice(0, 6);

  return (
    <div className={styles.executiveContainer}>
      <TopHeader session={session} currentView="operaciones" />

      <main className={styles.mainContent}>
        {showTrabajosCard && (
          <div className={styles.toolbar}>
            <div className={styles.searchWrap}>
              <GlobalSearch onResultClick={(id) => setProyectoDetalleId(id)} />
            </div>
          </div>
        )}

        <section className={styles.kpiGrid}>
          {cards.map((c) => {
            const Icon = c.icon;
            return (
              <button
                type="button"
                key={c.key}
                className={`${styles.kpiCard} ${c.cls}`}
                onClick={() => navigate(c.path)}
              >
                <div className={styles.kpiHeader}>
                  <h3>{c.title}</h3>
                </div>
                <div className={styles.kpiBottom}>
                  <span className={styles.kpiValue}>{c.count}</span>
                  <Icon size={26} strokeWidth={1.75} className={styles.kpiIcon} />
                </div>
              </button>
            );
          })}
        </section>

        <section className={styles.activitySection}>
          <div className={styles.sectionHeader}>
            <h2>
              <Activity size={15} color="var(--gold-luxury)" />
              <span>Actividad reciente</span>
            </h2>
            <button type="button" className={styles.btnRefresh} onClick={fetchLogs}>
              Actualizar
            </button>
          </div>

          <div className={styles.activityList}>
            {visibleLogs.length === 0 ? (
              <p className={styles.emptyText}>Sin actividad reciente.</p>
            ) : (
              visibleLogs.map((log) => {
                const projectId = showTrabajosCard ? (log.detalles?.proyecto_id || log.detalles?.id) : null;
                return (
                  <div
                    key={log.id}
                    className={`${styles.activityItem} ${projectId ? styles.clickable : ''}`}
                    onClick={() => projectId && setProyectoDetalleId(projectId)}
                  >
                    <div className={styles.activityContent}>
                      <div className={styles.activityMain}>
                        <h4>{log.accion}</h4>
                        {log.detalles?.titulo && (
                          <span className={styles.projectRef}>{log.detalles.titulo}</span>
                        )}
                      </div>
                      {log.accion === 'Movió proyecto de fase' && (
                        <div className={styles.activityDetails}>
                          {log.detalles?.origen || '...'} → <strong>{log.detalles?.nuevo_estado || '...'}</strong>
                        </div>
                      )}
                      <div className={styles.activityMeta}>
                        {log.usuario_nombre} · {formatDateTimeVE(log.created_at)}
                      </div>
                    </div>
                    {projectId && <ChevronRight size={16} color="var(--ink-muted)" />}
                  </div>
                );
              })
            )}

            {auditLogs.length > 6 && (
              <button
                type="button"
                className={styles.btnMoreLogs}
                onClick={() => setShowAllLogs((v) => !v)}
              >
                {showAllLogs ? 'Ver menos' : `Ver ${auditLogs.length - 6} más`}
              </button>
            )}
          </div>
        </section>
      </main>

      {showTrabajosCard && proyectoDetalleId && (
        <ProjectDetailModal
          proyectoId={proyectoDetalleId}
          estados={estados}
          session={session}
          onClose={() => setProyectoDetalleId(null)}
          onProjectUpdated={() => refreshCounts()}
          onProjectDeleted={() => refreshCounts()}
        />
      )}
    </div>
  );
}
