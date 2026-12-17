import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Palette,
  Plus,
  Search,
  User,
  Paperclip,
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Flame
} from 'lucide-react';
import TopHeader from '../TopHeader/TopHeader';
import CreatePropuestaModal from './CreatePropuestaModal';
import PropuestaDetailModal from './PropuestaDetailModal';
import { supabase } from '../../supabase';
import { useAuth } from '../../context/AuthContext';
import {
  ROLES,
  canCreatePropuestas,
  isSuperAdmin,
  isBoardManager
} from '../../config/roles';
import { canSeeAllData, isUserRelatedToPropuesta } from '../../utils/visibility';
import { fetchPropuestasData, PROPUESTA_ESTADOS } from '../../services/propuestasService';
import { apiFetch } from '../../services/api';
import { matchesFuzzy } from '../../utils/fuzzySearch';
import styles from './PropuestasStudio.module.scss';

const ACTIVE_STATES = new Set(['por_asignar', 'en_diseno', 'cambios_solicitados', 'en_revision']);
const DONE_STATES = new Set(['aprobado_interno', 'presentado_cliente', 'convertido_proyecto']);
const CLOSED_STATES = new Set(['aprobado_interno', 'presentado_cliente', 'convertido_proyecto', 'rechazado_cliente']);

function formatStackedDate(fechaLimite, createdAt, estado, prioridad) {
  const closed = CLOSED_STATES.has(estado);
  if (prioridad === 'urgente' && !fechaLimite && !closed) {
    return { top: 'URGENTE', bottom: 'Prioritario', variant: 'overdue' };
  }

  const targetIso = fechaLimite || createdAt;
  if (!targetIso) return null;

  const d = new Date(targetIso);
  if (isNaN(d.getTime())) return null;

  const isDeadline = Boolean(fechaLimite);
  const now = new Date();
  const diffHours = (d.getTime() - now.getTime()) / (1000 * 60 * 60);

  const isSameDay = d.toDateString() === now.toDateString();
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const isTomorrow = d.toDateString() === tomorrow.toDateString();

  const dateStr = d.toLocaleDateString('es-VE', {
    day: 'numeric',
    month: 'short',
    timeZone: 'America/Caracas'
  });
  const timeStr = d.toLocaleTimeString('es-VE', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'America/Caracas'
  });

  if (isDeadline && !closed && diffHours < 0) {
    return { top: 'Vencida', bottom: dateStr, variant: 'overdue' };
  }
  if (isDeadline && isSameDay) {
    return { top: 'Hoy', bottom: timeStr, variant: closed ? 'normal' : 'soon' };
  }
  if (isDeadline && isTomorrow) {
    return { top: 'Mañana', bottom: timeStr, variant: closed ? 'normal' : 'soon' };
  }
  return { top: dateStr, bottom: timeStr, variant: 'normal' };
}

export default function PropuestasStudio() {
  const { session, profile } = useAuth();
  const rol = profile?.rol;
  const userId = session?.user?.id;
  const canCreate = canCreatePropuestas(rol);
  const canFilterDesigner = canSeeAllData(rol) || isBoardManager(rol) || rol === ROLES.LIDER_CREATIVO;
  const useDesignerCardsView = Boolean(
    isSuperAdmin(rol) || isBoardManager(rol) || rol === ROLES.LIDER_CREATIVO
  );

  const [propuestas, setPropuestas] = useState([]);
  const [disenadores, setDisenadores] = useState([]);
  const [goalsData, setGoalsData] = useState(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [topMode, setTopMode] = useState('designers'); // 'designers' | 'revision' | 'all'
  const [activeDesignerId, setActiveDesignerId] = useState(null); // null | 'sin_asignar' | uuid
  const [activeTab, setActiveTab] = useState('activas');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDesigner, setSelectedDesigner] = useState('todos');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [selectedPropuesta, setSelectedPropuesta] = useState(null);

  const loadData = useCallback(async () => {
    try {
      const [{ propuestas: propsList, disenadores: disList }, goalsRes] = await Promise.all([
        fetchPropuestasData(),
        useDesignerCardsView
          ? apiFetch('/api/goals/designers', { timeoutMs: 8000 }).catch(() => null)
          : Promise.resolve(null)
      ]);
      setPropuestas(propsList.filter((p) => isUserRelatedToPropuesta(p, { userId, rol })));
      setDisenadores(disList);
      setNowMs(Date.now());
      if (goalsRes) setGoalsData(goalsRes);
      setError('');
    } catch (err) {
      setError(err.message || 'No se pudieron cargar las propuestas.');
    } finally {
      setLoading(false);
    }
  }, [userId, rol, useDesignerCardsView]);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchPropuestasData(),
      useDesignerCardsView
        ? apiFetch('/api/goals/designers', { timeoutMs: 8000 }).catch(() => null)
        : Promise.resolve(null)
    ])
      .then(([{ propuestas: propsList, disenadores: disList }, goalsRes]) => {
        if (!active) return;
        setPropuestas(propsList.filter((p) => isUserRelatedToPropuesta(p, { userId, rol })));
        setDisenadores(disList);
        if (goalsRes) setGoalsData(goalsRes);
        setError('');
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || 'No se pudieron cargar las propuestas.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const channel = supabase
      .channel(`propuestas_studio_${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'propuestas_diseno' }, loadData)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'propuesta_versiones' }, loadData)
      .subscribe();
    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [loadData, userId, rol, useDesignerCardsView]);

  const designerDirectory = useMemo(() => {
    if (!useDesignerCardsView) return [];

    const ordered = [...disenadores].sort((a, b) => {
      const aLeader = a.rol === ROLES.LIDER_CREATIVO ? 0 : 1;
      const bLeader = b.rol === ROLES.LIDER_CREATIVO ? 0 : 1;
      if (aLeader !== bLeader) return aLeader - bLeader;
      return (a.nombre || a.email || '').localeCompare(b.nombre || b.email || '', 'es');
    });

    const goalMap = new Map((goalsData?.resumen || []).map((g) => [String(g.id), g]));
    let seq = 0;

    return ordered.map((d) => {
      const isLeader = d.rol === ROLES.LIDER_CREATIVO;
      const roleLabel = isLeader ? 'Líder Creativo' : `Diseñador ${++seq}`;

      const owned = propuestas.filter((p) => String(p.disenador_id || '') === String(d.id));
      const activasList = owned.filter((p) => ACTIVE_STATES.has(p.estado));
      const atrasadas = activasList.filter((p) => {
        if (!p.fecha_limite) return false;
        const t = new Date(p.fecha_limite).getTime();
        return !isNaN(t) && t < nowMs;
      }).length;
      const porAprobar = activasList.filter((p) => p.estado === 'en_revision').length;
      const realizadas = owned.filter((p) => DONE_STATES.has(p.estado)).length;
      const goal = goalMap.get(String(d.id)) || null;

      return {
        ...d,
        roleLabel,
        activasCount: activasList.length,
        realizadas,
        porAprobar,
        atrasadas,
        goal
      };
    });
  }, [disenadores, propuestas, goalsData, useDesignerCardsView, nowMs]);

  const unassignedStats = useMemo(() => {
    const list = propuestas.filter((p) => !p.disenador_id && ACTIVE_STATES.has(p.estado));
    const atrasadas = list.filter((p) => {
      if (!p.fecha_limite) return false;
      const t = new Date(p.fecha_limite).getTime();
      return !isNaN(t) && t < nowMs;
    }).length;
    return { count: list.length, atrasadas };
  }, [propuestas, nowMs]);

  const activeDesignerInfo = useMemo(() => {
    if (!activeDesignerId || activeDesignerId === 'sin_asignar') return null;
    return designerDirectory.find((d) => String(d.id) === String(activeDesignerId)) || null;
  }, [activeDesignerId, designerDirectory]);

  const globalRevisionCount = useMemo(
    () => propuestas.filter((p) => p.estado === 'en_revision').length,
    [propuestas]
  );

  const scopedPropuestas = useMemo(() => {
    if (!useDesignerCardsView || activeDesignerId === null) return propuestas;
    if (activeDesignerId === 'sin_asignar') {
      return propuestas.filter((p) => !p.disenador_id);
    }
    return propuestas.filter((p) => String(p.disenador_id || '') === String(activeDesignerId));
  }, [propuestas, useDesignerCardsView, activeDesignerId]);

  const counts = useMemo(() => {
    const activas = scopedPropuestas.filter((p) => ACTIVE_STATES.has(p.estado)).length;
    const revision = scopedPropuestas.filter((p) => p.estado === 'en_revision').length;
    const listas = scopedPropuestas.filter((p) => CLOSED_STATES.has(p.estado)).length;
    return { activas, revision, listas };
  }, [scopedPropuestas]);

  const filteredPropuestas = useMemo(() => {
    const effectiveTab =
      useDesignerCardsView && activeDesignerId === null && topMode === 'revision'
        ? 'revision'
        : activeTab;
    const q = searchTerm.trim().toLowerCase();

    return scopedPropuestas.filter((p) => {
      if (effectiveTab === 'activas' && !ACTIVE_STATES.has(p.estado)) return false;
      if (effectiveTab === 'revision' && p.estado !== 'en_revision') return false;
      if (effectiveTab === 'listas' && !CLOSED_STATES.has(p.estado)) return false;

      if (!useDesignerCardsView || (activeDesignerId === null && topMode === 'all')) {
        if (selectedDesigner === 'sin_asignar' && p.disenador_id) return false;
        if (selectedDesigner !== 'todos' && selectedDesigner !== 'sin_asignar' && p.disenador_id !== selectedDesigner) {
          return false;
        }
      }

      if (q) {
        const hay = [p.titulo, p.cliente_empresa, p.cliente_nombre, p.disenador?.nombre].filter(Boolean).join(' ');
        if (!matchesFuzzy(hay, searchTerm)) return false;
      }
      return true;
    });
  }, [scopedPropuestas, activeTab, topMode, activeDesignerId, selectedDesigner, searchTerm, useDesignerCardsView]);

  const showDesignerGrid = useDesignerCardsView && activeDesignerId === null && topMode === 'designers';
  const showDesignerDetail = useDesignerCardsView && activeDesignerId !== null;
  const periodDays = goalsData?.config?.periodo_dias || 7;
  const goalPeriodLabel = periodDays === 7 ? 'Meta semanal' : `Meta (${periodDays}d)`;
  const showGoalBars = goalsData?.config?.activo !== false;

  const renderPropuestaCard = (prop) => {
    const est = PROPUESTA_ESTADOS[prop.estado] || PROPUESTA_ESTADOS.en_diseno;
    const dateInfo = formatStackedDate(prop.fecha_limite, prop.created_at, prop.estado, prop.prioridad);
    const filesCount = Array.isArray(prop.archivos_referencia) ? prop.archivos_referencia.length : 0;

    return (
      <article
        key={prop.id}
        className={styles.card}
        onClick={() => setSelectedPropuesta({ id: prop.id, openAssign: false })}
      >
        <div className={styles.cardHeader}>
          <div className={styles.cardTitleBlock}>
            <h2 className={styles.empresa}>
              {prop.prioridad === 'urgente' && <Flame size={15} color="#dc2626" />}
              {prop.cliente_empresa}
            </h2>
            <p className={styles.titulo}>{prop.titulo}</p>
          </div>

          {dateInfo && (
            <div
              className={`${styles.dateBlock} ${
                dateInfo.variant === 'overdue'
                  ? styles.overdue
                  : dateInfo.variant === 'soon'
                  ? styles.soon
                  : ''
              }`}
            >
              <span className={styles.dateTop}>{dateInfo.top}</span>
              <span className={styles.dateBottom}>{dateInfo.bottom}</span>
            </div>
          )}
        </div>

        <div className={styles.cardFooter}>
          <div className={styles.footerLeft}>
            {!prop.disenador && canFilterDesigner ? (
              <button
                type="button"
                className={styles.assignChipBtn}
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedPropuesta({ id: prop.id, openAssign: true });
                }}
              >
                <User size={13} /> Asignar
              </button>
            ) : (
              !(showDesignerDetail && activeDesignerId !== 'sin_asignar') && (
                <span>
                  <User size={13} />
                  {prop.disenador?.nombre || 'Sin asignar'}
                </span>
              )
            )}
            {filesCount > 0 && (
              <span>
                <Paperclip size={13} />
                {filesCount}
              </span>
            )}
          </div>

          <span className={styles.statusText} style={{ color: est.color }}>
            {est.label}
          </span>
        </div>
      </article>
    );
  };

  return (
    <div className={styles.page}>
      <TopHeader session={session} currentView="propuestas" />

      <main className={styles.main}>
        <header className={styles.header}>
          {showDesignerDetail ? (
            <>
              <button
                type="button"
                className={styles.backBtn}
                onClick={() => {
                  setActiveDesignerId(null);
                  setSearchTerm('');
                }}
              >
                <ArrowLeft size={16} />
                <span>Diseñadores</span>
              </button>

              <div className={styles.topBar}>
                <div className={styles.designerTitleWrap}>
                  <h1>{activeDesignerInfo ? activeDesignerInfo.nombre : 'Sin asignar'}</h1>
                  {activeDesignerInfo && (
                    <div className={styles.designerBannerMeta}>
                      <span>{activeDesignerInfo.roleLabel}</span>
                      {showGoalBars && activeDesignerInfo.goal && (
                        <>
                          <span className={styles.metaSep}>·</span>
                          <span className={activeDesignerInfo.goal.cumplio ? styles.goalMetText : ''}>
                            {goalPeriodLabel}: {activeDesignerInfo.goal.aprobadas}/{activeDesignerInfo.goal.meta}
                          </span>
                        </>
                      )}
                      {activeDesignerInfo.atrasadas > 0 && (
                        <>
                          <span className={styles.metaSep}>·</span>
                          <span className={styles.overdueInline}>
                            <AlertTriangle size={13} /> {activeDesignerInfo.atrasadas} atrasado{activeDesignerInfo.atrasadas > 1 ? 's' : ''}
                          </span>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {canCreate && (
                  <button type="button" className={styles.desktopNewBtn} onClick={() => setIsCreateOpen(true)}>
                    <Plus size={16} /> Nuevo encargo
                  </button>
                )}
              </div>
            </>
          ) : (
            <div className={styles.topBar}>
              <h1>Diseños</h1>
              {canCreate && (
                <button type="button" className={styles.desktopNewBtn} onClick={() => setIsCreateOpen(true)}>
                  <Plus size={16} /> Nuevo encargo
                </button>
              )}
            </div>
          )}

          {useDesignerCardsView && !showDesignerDetail && (
            <div className={styles.toolbar}>
              <nav className={styles.segmentedTabs} aria-label="Vista de diseño">
                <button
                  type="button"
                  className={`${styles.segTab} ${topMode === 'designers' ? styles.active : ''}`}
                  onClick={() => {
                    setTopMode('designers');
                    setSearchTerm('');
                  }}
                >
                  <span>Diseñadores</span>
                  <span className={styles.badgeNeutral}>{designerDirectory.length}</span>
                </button>

                <button
                  type="button"
                  className={`${styles.segTab} ${topMode === 'revision' ? styles.active : ''}`}
                  onClick={() => {
                    setTopMode('revision');
                    setActiveTab('revision');
                  }}
                >
                  <span>Por aprobar</span>
                  {globalRevisionCount > 0 && <span className={styles.badgeAlert}>{globalRevisionCount}</span>}
                </button>

                <button
                  type="button"
                  className={`${styles.segTab} ${topMode === 'all' ? styles.active : ''}`}
                  onClick={() => {
                    setTopMode('all');
                    setActiveTab('activas');
                  }}
                >
                  <span>Todas</span>
                </button>
              </nav>

              {topMode === 'revision' && (
                <div className={styles.filterControls}>
                  <label className={styles.searchBox}>
                    <Search size={15} />
                    <input
                      type="text"
                      placeholder="Buscar..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                    />
                  </label>
                </div>
              )}
            </div>
          )}

          {(!useDesignerCardsView || showDesignerDetail || topMode === 'all') && (
            <div className={styles.toolbar}>
              <nav className={styles.segmentedTabs} aria-label="Filtrar diseños">
                <button
                  type="button"
                  className={`${styles.segTab} ${activeTab === 'activas' ? styles.active : ''}`}
                  onClick={() => setActiveTab('activas')}
                >
                  <span>Activas</span>
                  <span className={styles.badgeNeutral}>{counts.activas}</span>
                </button>

                <button
                  type="button"
                  className={`${styles.segTab} ${activeTab === 'revision' ? styles.active : ''}`}
                  onClick={() => setActiveTab('revision')}
                >
                  <span>Por aprobar</span>
                  {counts.revision > 0 && <span className={styles.badgeAlert}>{counts.revision}</span>}
                </button>

                <button
                  type="button"
                  className={`${styles.segTab} ${activeTab === 'listas' ? styles.active : ''}`}
                  onClick={() => setActiveTab('listas')}
                >
                  <span>Listas</span>
                  <span className={styles.badgeNeutral}>{counts.listas}</span>
                </button>
              </nav>

              {!showDesignerDetail && (
                <div className={styles.filterControls}>
                  <label className={styles.searchBox}>
                    <Search size={15} />
                    <input
                      type="text"
                      placeholder="Buscar..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                    />
                  </label>

                  {canFilterDesigner && (!useDesignerCardsView || topMode === 'all') && (
                    <select
                      className={styles.designerSelect}
                      value={selectedDesigner}
                      onChange={(e) => setSelectedDesigner(e.target.value)}
                    >
                      <option value="todos">Todos</option>
                      <option value="sin_asignar">Sin asignar</option>
                      {disenadores.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.nombre} ({d.activas})
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}
            </div>
          )}
        </header>

        {error && (
          <div className={styles.errorLine}>
            <AlertCircle size={15} /> {error}
          </div>
        )}

        {loading ? (
          <div className={styles.emptyState}><p>Cargando...</p></div>
        ) : showDesignerGrid ? (
          designerDirectory.length === 0 && unassignedStats.count === 0 ? (
            <div className={styles.emptyState}>
              <Palette size={28} />
              <p>No hay diseñadores activos registrados en Equipo.</p>
            </div>
          ) : (
            <div className={styles.designerGrid}>
              {designerDirectory.map((d) => {
                const hasOverdue = d.atrasadas > 0;
                const fillColor = d.goal?.cumplio ? '#BBF7D0' : '#FFFFFF';

                return (
                  <article
                    key={d.id}
                    className={`${styles.designerCard} ${hasOverdue ? styles.designerCardOverdue : ''}`}
                    onClick={() => {
                      setActiveDesignerId(d.id);
                      setActiveTab('activas');
                      setSearchTerm('');
                    }}
                  >
                    <div className={styles.designerHead}>
                      <div className={styles.designerIdentity}>
                        <h2 className={styles.designerName}>{d.nombre || d.email}</h2>
                        <span className={styles.designerRole}>{d.roleLabel}</span>
                      </div>

                      {hasOverdue ? (
                        <span className={styles.overdueAlert}>
                          <AlertTriangle size={14} />
                          {d.atrasadas} atrasado{d.atrasadas > 1 ? 's' : ''}
                        </span>
                      ) : (
                        <ChevronRight size={18} className={styles.cardArrow} />
                      )}
                    </div>

                    <div className={styles.designerStats}>
                      <div className={styles.statItem}>
                        <span className={`${styles.statValue} ${d.activasCount === 0 ? styles.statFree : ''}`}>
                          {d.activasCount}
                        </span>
                        <span className={styles.statLabel}>
                          {d.activasCount === 0 ? 'Libre' : d.activasCount === 1 ? 'Activa' : 'Activas'}
                        </span>
                      </div>

                      <div className={styles.statItem}>
                        <span className={styles.statValue}>{d.realizadas}</span>
                        <span className={styles.statLabel}>
                          {d.realizadas === 1 ? 'Realizada' : 'Realizadas'}
                        </span>
                      </div>

                      {d.porAprobar > 0 && (
                        <div className={styles.statItem}>
                          <span className={`${styles.statValue} ${styles.statWarn}`}>{d.porAprobar}</span>
                          <span className={styles.statLabel}>Por aprobar</span>
                        </div>
                      )}
                    </div>

                    {showGoalBars && d.goal && (
                      <div className={styles.goalBlock}>
                        <div className={styles.goalHeader}>
                          <span className={styles.goalTitle}>{goalPeriodLabel}</span>
                          <span className={`${styles.goalCount} ${d.goal.cumplio ? styles.goalMet : ''}`}>
                            {d.goal.cumplio && <CheckCircle2 size={13} />}
                            {d.goal.aprobadas} / {d.goal.meta}
                          </span>
                        </div>
                        <div className={styles.goalTrack}>
                          <div
                            className={styles.goalFill}
                            style={{ width: `${d.goal.porcentaje}%`, background: fillColor }}
                          />
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}

              {unassignedStats.count > 0 && (
                <article
                  className={`${styles.designerCard} ${styles.unassignedCard} ${unassignedStats.atrasadas > 0 ? styles.designerCardOverdue : ''}`}
                  onClick={() => {
                    setActiveDesignerId('sin_asignar');
                    setActiveTab('activas');
                    setSearchTerm('');
                  }}
                >
                  <div className={styles.designerHead}>
                    <div className={styles.designerIdentity}>
                      <h2 className={styles.designerName}>SIN ASIGNAR</h2>
                      <span className={styles.designerRole}>Encargos pendientes por asignar</span>
                    </div>
                    {unassignedStats.atrasadas > 0 ? (
                      <span className={styles.overdueAlert}>
                        <AlertTriangle size={14} />
                        {unassignedStats.atrasadas} atrasado{unassignedStats.atrasadas > 1 ? 's' : ''}
                      </span>
                    ) : (
                      <ChevronRight size={18} className={styles.cardArrow} />
                    )}
                  </div>

                  <div className={styles.designerStats}>
                    <div className={styles.statItem}>
                      <span className={`${styles.statValue} ${styles.statWarn}`}>{unassignedStats.count}</span>
                      <span className={styles.statLabel}>
                        {unassignedStats.count === 1 ? 'Propuesta sin diseñador' : 'Propuestas sin diseñador'}
                      </span>
                    </div>
                  </div>
                </article>
              )}
            </div>
          )
        ) : filteredPropuestas.length === 0 ? (
          <div className={styles.emptyState}>
            <Palette size={28} />
            <p>
              {(topMode === 'revision' || activeTab === 'revision')
                ? 'No hay diseños por aprobar.'
                : 'Sin propuestas en esta vista.'}
            </p>
          </div>
        ) : (
          <div className={styles.grid}>
            {filteredPropuestas.map(renderPropuestaCard)}
          </div>
        )}
      </main>

      {canCreate && (
        <button type="button" className={styles.mobileFab} onClick={() => setIsCreateOpen(true)}>
          <Plus size={19} />
          <span>Nuevo</span>
        </button>
      )}

      {isCreateOpen && (
        <CreatePropuestaModal
          session={session}
          disenadores={disenadores}
          defaultDesignerId={activeDesignerId && activeDesignerId !== 'sin_asignar' ? activeDesignerId : ''}
          onClose={() => setIsCreateOpen(false)}
          onCreated={() => loadData()}
        />
      )}

      {selectedPropuesta && (
        <PropuestaDetailModal
          propuestaId={selectedPropuesta.id}
          initialOpenAssign={selectedPropuesta.openAssign}
          disenadores={disenadores}
          onClose={() => setSelectedPropuesta(null)}
          onChanged={() => loadData()}
        />
      )}
    </div>
  );
}
