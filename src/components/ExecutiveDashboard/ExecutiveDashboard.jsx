import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  CheckCircle,
  Wrench,
  X,
  Archive,
  Trash2,
  MoreVertical,
  ClipboardList,
  Palette,
  Package,
  Truck,
  ChevronRight
} from 'lucide-react';
import { supabase } from '../../supabase';
import { useAuth } from '../../context/AuthContext';
import { isBoardManager, canAccessPropuestas } from '../../config/roles';
import styles from './ExecutiveDashboard.module.scss';
import GlobalSearch from '../GlobalSearch/GlobalSearch';
import CanceladosModal from '../Modals/CanceladosModal';
import TopHeader from '../TopHeader/TopHeader';
import PropuestasHeroCard from '../Propuestas/PropuestasHeroCard';
import ProjectDetailModal from '../Modals/ProjectDetailModal';
import { formatDateTimeVE } from '../../utils/kanbanRules';

function calcDays(p) {
  const ref = p?.fecha_ultima_actualizacion || p?.fecha_creacion;
  if (!ref) return 0;
  const diff = Math.floor((Date.now() - new Date(ref).getTime()) / 86400000);
  return diff >= 0 ? diff : 0;
}

const isValidActivityLog = (log) => {
  if (!log || !log.accion) return false;
  const acc = String(log.accion).trim().toUpperCase();
  if (acc === 'INICIÓ SESIÓN') return false;
  if (acc.startsWith('ERROR') || acc.startsWith('WARN') || acc.includes('BUG')) return false;
  return true;
};

export default function ExecutiveDashboard({ session: sessionProp }) {
  const { session: ctxSession, profile } = useAuth();
  const session = sessionProp || ctxSession;
  const navigate = useNavigate();

  const [proyectos, setProyectos] = useState([]);
  const [estados, setEstados] = useState([]);
  const [propuestasStats, setPropuestasStats] = useState({ activas: 0, enRevision: 0 });
  const [cargando, setCargando] = useState(true);
  const [showArchived, setShowArchived] = useState(false);
  const [showCancelados, setShowCancelados] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [proyectoDetalleId, setProyectoDetalleId] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [showAllLogs, setShowAllLogs] = useState(false);
  const [modalKpi, setModalKpi] = useState(null);

  const rol = profile?.rol;
  const hasExecutiveActions = isBoardManager(rol);
  const showPropuestasHero = canAccessPropuestas(rol);

  const fetchLogs = useCallback(async () => {
    try {
      const { data: logs, error } = await supabase
        .from('audit_logs')
        .select('*')
        .neq('accion', 'Inició sesión')
        .not('accion', 'ilike', 'ERROR%')
        .not('accion', 'ilike', 'WARN%')
        .order('created_at', { ascending: false })
        .limit(25);
      if (!error && logs) setAuditLogs(logs.filter(isValidActivityLog));
    } catch (err) {
      console.warn('Error en fetchLogs:', err);
    }
  }, []);

  const refreshProyectos = useCallback(async () => {
    try {
      const { data: proys } = await supabase.from('proyectos').select('*');
      if (proys) setProyectos(proys.map((p) => ({ ...p, dias: calcDays(p) })));
    } catch (err) {
      console.warn('Error refrescando proyectos:', err);
    }
  }, []);

  const refreshPropuestasStats = useCallback(async () => {
    if (!showPropuestasHero) return;
    try {
      const { data, error } = await supabase
        .from('propuestas_diseno')
        .select('id, estado')
        .not('estado', 'in', '("convertido_proyecto","rechazado_cliente")');

      if (!error && data) {
        setPropuestasStats({
          activas: data.length,
          enRevision: data.filter((p) => p.estado === 'en_revision').length
        });
      }
    } catch (err) {
      console.warn('Error cargando resumen de propuestas:', err);
    }
  }, [showPropuestasHero]);

  useEffect(() => {
    let isMounted = true;
    async function fetchData() {
      try {
        const { data: colsData } = await supabase
          .from('columnas')
          .select('nombre')
          .order('orden', { ascending: true });
        if (colsData && isMounted) setEstados(colsData.map((c) => c.nombre));
        await Promise.all([refreshProyectos(), fetchLogs(), refreshPropuestasStats()]);
      } finally {
        if (isMounted) setCargando(false);
      }
    }
    fetchData();

    const handleLocalChange = () => {
      if (isMounted) {
        refreshProyectos();
        fetchLogs();
        refreshPropuestasStats();
      }
    };
    window.addEventListener('globals:proyectos-changed', handleLocalChange);

    const channel = supabase
      .channel(`exec_dashboard_${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'proyectos' }, () => {
        if (isMounted) refreshProyectos();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'propuestas_diseno' }, () => {
        if (isMounted) refreshPropuestasStats();
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'audit_logs' }, (payload) => {
        if (isValidActivityLog(payload.new) && isMounted) {
          setAuditLogs((prev) => [payload.new, ...prev.filter((l) => l.id !== payload.new?.id)].slice(0, 25));
        }
      })
      .subscribe();

    return () => {
      isMounted = false;
      window.removeEventListener('globals:proyectos-changed', handleLocalChange);
      supabase.removeChannel(channel);
    };
  }, [fetchLogs, refreshProyectos, refreshPropuestasStats]);

  if (cargando) {
    return (
      <div className={styles.loadingContainer}>
        <div className={styles.spinner} />
      </div>
    );
  }

  const archivedProyectos = proyectos
    .filter((p) => p.estado === 'Archivado')
    .sort((a, b) => (b.dias || 0) - (a.dias || 0));

  const baseProyectos = proyectos.filter((p) => {
    if (p.estado?.includes('Cancelado')) return false;
    if (p.estado === 'Archivado') return false;
    return true;
  });

  const byState = (fn) =>
    baseProyectos
      .filter((p) => fn((p.estado || '').toLowerCase().trim()))
      .sort((a, b) => (b.dias || 0) - (a.dias || 0));

  const cards = [
    {
      key: 'levantamiento',
      title: 'Levantamiento',
      fullTitle: 'Levantamiento Técnico',
      cls: styles.cardLevantamiento,
      icon: ClipboardList,
      data: byState((e) => e.includes('levantamiento') || e.includes('conversaci') || e.includes('presupuesto'))
    },
    {
      key: 'diseno',
      title: 'Diseño',
      fullTitle: 'Diseño y Aprobación',
      cls: styles.cardDiseno,
      icon: Palette,
      data: byState((e) => e.includes('diseño') || e.includes('diseno'))
    },
    {
      key: 'logistica',
      title: 'Logística',
      fullTitle: 'Logística y Materiales',
      cls: styles.cardLogistica,
      icon: Package,
      data: byState((e) => e.includes('logística') || e.includes('logistica') || e.includes('compras'))
    },
    {
      key: 'fabricacion',
      title: 'Fabricación',
      fullTitle: 'En Fabricación',
      cls: styles.cardFabricacion,
      icon: Wrench,
      data: byState((e) => e.includes('fabricaci') || e.includes('fabricacion') || e.includes('taller'))
    },
    {
      key: 'instalacion',
      title: 'Instalación',
      fullTitle: 'Instalación y Montaje',
      cls: styles.cardInstalacion,
      icon: Truck,
      data: byState((e) => e.includes('instalaci') || e.includes('instalacion') || e.includes('montaje'))
    },
    {
      key: 'entregado',
      title: 'Entregados',
      fullTitle: 'Entregado y Cerrado',
      cls: styles.cardEntregado,
      icon: CheckCircle,
      data: byState((e) => e.includes('entregado') || e.includes('pagado y cerrado') || e === 'cerrado')
    }
  ];

  const visibleLogs = showAllLogs ? auditLogs : auditLogs.slice(0, 6);

  return (
    <div className={styles.executiveContainer}>
      <TopHeader session={session} currentView="operaciones" />

      <main className={styles.mainContent}>
        <div className={styles.toolbar}>
          <div className={styles.searchWrap}>
            <GlobalSearch onResultClick={(id) => setProyectoDetalleId(id)} />
          </div>

          {hasExecutiveActions && (
            <>
              <div className={styles.desktopToolbarActions}>
                <button
                  type="button"
                  className={styles.btnTool}
                  onClick={() => setModalKpi({ title: 'Proyectos Archivados', data: archivedProyectos })}
                >
                  <Archive size={15} />
                  <span>Archivados{archivedProyectos.length > 0 ? ` (${archivedProyectos.length})` : ''}</span>
                </button>
                <button
                  type="button"
                  className={`${styles.btnTool} ${styles.danger}`}
                  onClick={() => setShowCancelados(true)}
                >
                  <Trash2 size={15} />
                  <span>Cancelados</span>
                </button>
              </div>

              <div className={styles.mobileToolbarActions}>
                <button
                  type="button"
                  className={styles.btnMobileMenu}
                  onClick={() => setIsMobileMenuOpen((v) => !v)}
                  aria-label="Opciones"
                >
                  <MoreVertical size={18} />
                </button>

                {isMobileMenuOpen && (
                  <div className={styles.mobileToolbarDropdown}>
                    <button type="button" onClick={() => { setModalKpi({ title: 'Proyectos Archivados', data: archivedProyectos }); setIsMobileMenuOpen(false); }}>
                      <Archive size={15} />
                      <span>Ver archivados{archivedProyectos.length > 0 ? ` (${archivedProyectos.length})` : ''}</span>
                    </button>
                    <button
                      type="button"
                      style={{ color: 'var(--danger)' }}
                      onClick={() => { setShowCancelados(true); setIsMobileMenuOpen(false); }}
                    >
                      <Trash2 size={15} />
                      <span>Ver cancelados</span>
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {showPropuestasHero && (
          <PropuestasHeroCard
            activas={propuestasStats.activas}
            enRevision={propuestasStats.enRevision}
            onClick={() => navigate('/propuestas')}
          />
        )}

        <section className={styles.kpiGrid}>
          {cards.map((c) => {
            const Icon = c.icon;
            return (
              <button
                type="button"
                key={c.key}
                className={`${styles.kpiCard} ${c.cls}`}
                onClick={() => setModalKpi({ title: c.fullTitle, data: c.data })}
              >
                <div className={styles.kpiHeader}>
                  <h3>{c.title}</h3>
                </div>
                <div className={styles.kpiBottom}>
                  <span className={styles.kpiValue}>{c.data.length}</span>
                  <Icon size={24} strokeWidth={1.75} className={styles.kpiIcon} />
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
                const projectId = log.detalles?.proyecto_id || log.detalles?.id;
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

      {modalKpi && (
        <div className={styles.modalOverlay} onClick={() => setModalKpi(null)}>
          <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <h3>{modalKpi.title} ({modalKpi.data.length})</h3>
              <button type="button" onClick={() => setModalKpi(null)} aria-label="Cerrar">
                <X size={20} />
              </button>
            </div>
            <div className={styles.modalBody}>
              {modalKpi.data.length === 0 ? (
                <p className={styles.emptyText}>No hay proyectos en esta vista.</p>
              ) : (
                modalKpi.data.map((p) => (
                  <div
                    key={p.id}
                    className={styles.modalRow}
                    onClick={() => {
                      setModalKpi(null);
                      setProyectoDetalleId(p.id);
                    }}
                  >
                    <div className={styles.modalRowMain}>
                      <strong>{p.titulo}</strong>
                      <span>{p.cliente_empresa || p.cliente_nombre || 'Sin cliente'}</span>
                    </div>
                    <span className={`${styles.daysTag} ${(p.dias || 0) > 3 ? styles.late : ''}`}>
                      {p.dias === 0 ? 'Hoy' : `${p.dias}d`}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {showCancelados && <CanceladosModal onClose={() => setShowCancelados(false)} session={session} />}

      {proyectoDetalleId && (
        <ProjectDetailModal
          proyectoId={proyectoDetalleId}
          estados={estados}
          session={session}
          onClose={() => setProyectoDetalleId(null)}
          onProjectUpdated={(updatedProject) => {
            setProyectos((prev) =>
              prev.map((p) =>
                p.id === updatedProject.id
                  ? { ...p, ...updatedProject, dias: calcDays({ ...p, ...updatedProject }) }
                  : p
              )
            );
          }}
          onProjectDeleted={(id) => {
            setProyectos((prev) => prev.filter((p) => p.id !== id));
          }}
        />
      )}
    </div>
  );
}
