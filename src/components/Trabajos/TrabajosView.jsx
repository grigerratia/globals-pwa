import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Plus,
  Search,
  X,
  ChevronRight,
  Trash2,
  Kanban,
  ArrowUpDown
} from 'lucide-react';
import { supabase } from '../../supabase';
import { apiFetch } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { ROLES, isBoardManager } from '../../config/roles';
import { extractSearchableText, matchesFuzzy } from '../../utils/fuzzySearch';
import { formatDateVE } from '../../utils/kanbanRules';
import { logAudit } from '../../utils/audit';
import TopHeader from '../TopHeader/TopHeader';
import AddProjectModal from '../Modals/AddProjectModal';
import ProjectDetailModal from '../Modals/ProjectDetailModal';
import CanceladosModal from '../Modals/CanceladosModal';
import styles from './TrabajosView.module.scss';

const DEFAULT_ESTADOS = [
  'Levantamiento Técnico',
  'Diseño y Aprobación',
  'Logística y Materiales',
  'En Fabricación',
  'Instalación y Montaje',
  'Entregado y Cerrado'
];

const SLA_LIMITS = {
  'levantamiento técnico': 2,
  'diseño y aprobación': 2,
  'logística y materiales': 2,
  'en fabricación': 4,
  'instalación y montaje': 2
};

function calcDays(p) {
  const ref = p?.fecha_ultima_actualizacion || p?.fecha_creacion;
  if (!ref) return 0;
  const diff = Math.floor((Date.now() - new Date(ref).getTime()) / 86400000);
  return diff >= 0 ? diff : 0;
}

function isClosedState(estado) {
  const e = String(estado || '').toLowerCase().trim();
  return e.includes('entregado') || e.includes('pagado y cerrado') || e === 'cerrado';
}

function isCanceledState(estado) {
  return String(estado || '').toLowerCase().includes('cancelado');
}

function getShortPhaseLabel(estado) {
  const e = String(estado || '').toLowerCase();
  if (e.includes('levantamiento')) return 'Levantamiento';
  if (e.includes('diseñ') || e.includes('disen')) return 'Diseño';
  if (e.includes('logíst') || e.includes('logist') || e.includes('material') || e.includes('compra')) return 'Logística';
  if (e.includes('fabricac') || e.includes('taller')) return 'Fabricación';
  if (e.includes('instalac') || e.includes('montaje')) return 'Instalación';
  if (e.includes('entregado') || e.includes('cerrado')) return 'Entregados';
  return estado;
}

function getPhaseAccentClass(estado) {
  const e = String(estado || '').toLowerCase();
  if (e === 'archivado') return styles.phaseArchived;
  if (e.includes('levantamiento') || e.includes('conversaci') || e.includes('presupuesto')) return styles.phaseLev;
  if (e.includes('diseñ') || e.includes('disen')) return styles.phaseDis;
  if (e.includes('logíst') || e.includes('logist') || e.includes('material') || e.includes('compra')) return styles.phaseLog;
  if (e.includes('fabricac') || e.includes('taller')) return styles.phaseFab;
  if (e.includes('instalac') || e.includes('montaje')) return styles.phaseInst;
  if (e.includes('entregado') || e.includes('cerrado')) return styles.phaseDone;
  return styles.phaseDefault;
}

function getDeliveryStatus(fechaEntrega, estado) {
  if (!fechaEntrega || isClosedState(estado) || estado === 'Archivado' || isCanceledState(estado)) {
    return null;
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const entrega = new Date(`${fechaEntrega}T00:00:00`);
  if (isNaN(entrega.getTime())) return null;
  const diffDays = Math.round((entrega.getTime() - today.getTime()) / 86400000);
  if (diffDays < 0) return { label: `Vencido · ${formatDateVE(fechaEntrega)}`, tone: 'overdue' };
  if (diffDays === 0) return { label: 'Entrega hoy', tone: 'soon' };
  if (diffDays === 1) return { label: 'Entrega mañana', tone: 'soon' };
  return { label: formatDateVE(fechaEntrega), tone: 'normal' };
}

function isStalledProject(p) {
  if (!p?.estado || isClosedState(p.estado) || p.estado === 'Archivado' || isCanceledState(p.estado)) return false;
  const e = p.estado.toLowerCase().trim();
  if (e.includes('pausa') || e.includes('espera')) return false;
  const limit = SLA_LIMITS[e] ?? 3;
  return (p.dias || 0) > limit;
}

export default function TrabajosView() {
  const { session, profile } = useAuth();
  const navigate = useNavigate();
  const rol = profile?.rol;
  const canCreate = isBoardManager(rol) || rol === ROLES.VENTAS;
  const canManage = isBoardManager(rol);

  const [proyectos, setProyectos] = useState([]);
  const [estados, setEstados] = useState(DEFAULT_ESTADOS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [activePhase, setActivePhase] = useState('activos');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('recientes');

  const [selectedId, setSelectedId] = useState(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showCancelados, setShowCancelados] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      const [colsRes, proysRes] = await Promise.all([
        supabase.from('columnas').select('nombre').order('orden', { ascending: true }),
        supabase.from('proyectos').select('*').order('fecha_ultima_actualizacion', { ascending: false })
      ]);

      if (colsRes.data?.length) {
        setEstados(colsRes.data.map((c) => c.nombre));
      }
      if (proysRes.error) throw proysRes.error;
      setProyectos((proysRes.data || []).map((p) => ({ ...p, dias: calcDays(p) })));
      setError('');
    } catch (err) {
      setError(err.message || 'No se pudieron cargar los trabajos.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    Promise.all([
      supabase.from('columnas').select('nombre').order('orden', { ascending: true }),
      supabase.from('proyectos').select('*').order('fecha_ultima_actualizacion', { ascending: false })
    ])
      .then(([colsRes, proysRes]) => {
        if (!mounted) return;
        if (colsRes.data?.length) {
          setEstados(colsRes.data.map((c) => c.nombre));
        }
        if (proysRes.error) throw proysRes.error;
        setProyectos((proysRes.data || []).map((p) => ({ ...p, dias: calcDays(p) })));
        setError('');
      })
      .catch((err) => {
        if (mounted) setError(err.message || 'No se pudieron cargar los trabajos.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    const onLocalChange = () => fetchData();
    window.addEventListener('globals:proyectos-changed', onLocalChange);

    const channel = supabase
      .channel(`trabajos_view_${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'proyectos' }, () => fetchData())
      .subscribe();

    return () => {
      mounted = false;
      window.removeEventListener('globals:proyectos-changed', onLocalChange);
      supabase.removeChannel(channel);
    };
  }, [fetchData]);

  const handleAddProject = async (nuevoProyectoData) => {
    let encargados = nuevoProyectoData.encargados || [];
    const { data: allEmps } = await supabase.rpc('get_empleados');
    const superusers = (allEmps || []).filter((e) => {
      const r = (e.rol || '').toLowerCase();
      if (r.includes('master')) return false;
      return r.includes('comercial') || r.includes('operaciones') || r.includes('operativo') || r.includes('producci');
    });

    const merged = [...encargados];
    superusers.forEach((su) => {
      if (!merged.some((e) => e.id === su.id)) {
        merged.push({ id: su.id, user_id: su.id, nombre: su.nombre, rol: su.rol });
      }
    });
    encargados = merged;

    const cleanData = { ...nuevoProyectoData };
    delete cleanData.diasEstimados;

    const nowIso = new Date().toISOString();
    const record = {
      ...cleanData,
      estado: cleanData.estado || estados[0] || 'Levantamiento Técnico',
      encargados,
      orden: 999,
      fecha_creacion: nowIso,
      fecha_ultima_actualizacion: nowIso
    };

    const { data, error: insErr } = await supabase.from('proyectos').insert([record]).select('*');
    if (insErr || !data?.[0]) {
      setError('No se pudo crear el trabajo: ' + (insErr?.message || 'error desconocido'));
      return;
    }

    const created = { ...data[0], dias: 0 };
    setShowAddModal(false);
    setProyectos((prev) => [created, ...prev]);

    await logAudit(session, 'Creó un proyecto nuevo', {
      proyecto_id: created.id,
      titulo: created.titulo,
      estado: created.estado
    });

    if (cleanData.titulo === 'Generando título con IA...') {
      try {
        const res = await apiFetch('/api/ai/generate-title', {
          method: 'POST',
          body: JSON.stringify({
            cliente_empresa: cleanData.cliente_empresa,
            cliente_nombre: cleanData.cliente_nombre,
            notas: cleanData.notas
          })
        });
        const aiTitle = res?.title || `Trabajo - ${cleanData.cliente_empresa || 'Nuevo'}`;
        await supabase.from('proyectos').update({ titulo: aiTitle }).eq('id', created.id);
        setProyectos((prev) => prev.map((p) => (p.id === created.id ? { ...p, titulo: aiTitle } : p)));
      } catch {
        const fallbackTitle = cleanData.cliente_empresa ? `Trabajo - ${cleanData.cliente_empresa}` : 'Nuevo trabajo';
        await supabase.from('proyectos').update({ titulo: fallbackTitle }).eq('id', created.id);
        setProyectos((prev) => prev.map((p) => (p.id === created.id ? { ...p, titulo: fallbackTitle } : p)));
      }
    }
  };

  const nonCanceled = useMemo(
    () => proyectos.filter((p) => !isCanceledState(p.estado)),
    [proyectos]
  );

  const phaseTabs = useMemo(() => {
    const activeCount = nonCanceled.filter((p) => p.estado !== 'Archivado' && !isClosedState(p.estado)).length;
    const archivedCount = nonCanceled.filter((p) => p.estado === 'Archivado').length;

    const tabs = [{ key: 'activos', label: 'Activos', count: activeCount }];

    for (const est of estados) {
      if (isCanceledState(est) || est === 'Archivado') continue;
      const count = nonCanceled.filter((p) => p.estado === est).length;
      tabs.push({ key: est, label: getShortPhaseLabel(est), count });
    }

    if (archivedCount > 0 || canManage) {
      tabs.push({ key: 'Archivado', label: 'Archivados', count: archivedCount });
    }
    return tabs;
  }, [nonCanceled, estados, canManage]);

  const filtered = useMemo(() => {
    const q = search.trim();
    const list = nonCanceled.filter((p) => {
      if (activePhase === 'activos') {
        if (p.estado === 'Archivado' || isClosedState(p.estado)) return false;
      } else if (p.estado !== activePhase) {
        return false;
      }
      if (!q) return true;
      return matchesFuzzy(extractSearchableText(p), q);
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'entrega') {
        if (a.fecha_entrega && b.fecha_entrega) {
          return new Date(a.fecha_entrega) - new Date(b.fecha_entrega);
        }
        if (a.fecha_entrega) return -1;
        if (b.fecha_entrega) return 1;
        return (b.dias || 0) - (a.dias || 0);
      }
      if (sortBy === 'dias') {
        return (b.dias || 0) - (a.dias || 0);
      }
      return (
        new Date(b.fecha_ultima_actualizacion || b.fecha_creacion || 0) -
        new Date(a.fecha_ultima_actualizacion || a.fecha_creacion || 0)
      );
    });
  }, [nonCanceled, activePhase, search, sortBy]);

  return (
    <div className={styles.page}>
      <TopHeader session={session} currentView="trabajos" />

      <main className={styles.main}>
        <header className={styles.header}>
          <h1>Trabajos</h1>

          <div className={styles.headerActions}>
            <button
              type="button"
              className={styles.subtleBtn}
              onClick={() => navigate('/tablero')}
              title="Abrir vista clásica en tablero"
            >
              <Kanban size={15} />
              <span>Tablero</span>
            </button>

            {canManage && (
              <button
                type="button"
                className={`${styles.subtleBtn} ${styles.danger}`}
                onClick={() => setShowCancelados(true)}
              >
                <Trash2 size={15} />
                <span>Cancelados</span>
              </button>
            )}

            {canCreate && (
              <button
                type="button"
                className={styles.newBtn}
                onClick={() => setShowAddModal(true)}
              >
                <Plus size={16} />
                <span>Nuevo trabajo</span>
              </button>
            )}
          </div>
        </header>

        <div className={styles.controls}>
          <div className={styles.searchWrap}>
            <Search size={16} className={styles.searchIcon} />
            <input
              type="text"
              placeholder="Buscar trabajo, cliente o fase..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button
                type="button"
                className={styles.clearBtn}
                onClick={() => setSearch('')}
                aria-label="Limpiar búsqueda"
              >
                <X size={15} />
              </button>
            )}
          </div>

          <label className={styles.sortWrap} title="Ordenar trabajos">
            <ArrowUpDown size={14} />
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} aria-label="Ordenar">
              <option value="recientes">Recientes</option>
              <option value="entrega">Fecha de entrega</option>
              <option value="dias">Más días en fase</option>
            </select>
          </label>
        </div>

        <nav className={styles.phaseTabs} aria-label="Filtrar por fase">
          {phaseTabs.map((t) => (
            <button
              key={t.key}
              type="button"
              className={`${styles.phaseTab} ${activePhase === t.key ? styles.activeTab : ''}`}
              onClick={() => setActivePhase(t.key)}
            >
              {t.label} <span>{t.count}</span>
            </button>
          ))}
        </nav>

        {error && <p className={styles.errorMsg}>{error}</p>}

        {loading ? (
          <div className={styles.loadingState}>
            <div className={styles.spinner} />
          </div>
        ) : filtered.length === 0 ? (
          <p className={styles.emptyState}>
            {search.trim() ? 'Sin resultados para esta búsqueda.' : 'No hay trabajos en esta vista.'}
          </p>
        ) : (
          <ul className={styles.list}>
            {filtered.map((p) => {
              const delivery = getDeliveryStatus(p.fecha_entrega, p.estado);
              const stalled = isStalledProject(p);
              const client = [p.cliente_empresa, p.cliente_nombre].filter(Boolean).join(' · ');
              const encargados = Array.isArray(p.encargados)
                ? p.encargados.map((e) => e?.nombre).filter(Boolean).slice(0, 2).join(', ')
                : '';

              return (
                <li
                  key={p.id}
                  className={`${styles.row} ${getPhaseAccentClass(p.estado)}`}
                  onClick={() => setSelectedId(p.id)}
                >
                  <div className={styles.rowMain}>
                    <h3 className={styles.rowTitle}>{p.titulo}</h3>
                    <div className={styles.rowMeta}>
                      {client && <span>{client}</span>}
                      {activePhase === 'activos' && p.estado && (
                        <span className={styles.phaseText}>{getShortPhaseLabel(p.estado)}</span>
                      )}
                      {encargados && <span className={styles.ownerText}>{encargados}</span>}
                    </div>
                  </div>

                  <div className={styles.rowRight}>
                    {delivery && (
                      <span className={`${styles.delivery} ${styles[delivery.tone]}`}>
                        {delivery.label}
                      </span>
                    )}
                    <span className={`${styles.days} ${stalled ? styles.stalled : ''}`}>
                      {p.dias === 0 ? 'Hoy' : `${p.dias}d`}
                    </span>
                    <ChevronRight size={16} className={styles.chevron} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </main>

      {canCreate && (
        <button
          type="button"
          className={styles.mobileFab}
          onClick={() => setShowAddModal(true)}
        >
          <Plus size={18} />
          <span>Nuevo</span>
        </button>
      )}

      {showAddModal && (
        <AddProjectModal
          columnaEstado={
            activePhase !== 'activos' && activePhase !== 'Archivado'
              ? activePhase
              : estados[0] || 'Levantamiento Técnico'
          }
          onClose={() => setShowAddModal(false)}
          onAdd={handleAddProject}
        />
      )}

      {showCancelados && (
        <CanceladosModal onClose={() => setShowCancelados(false)} session={session} />
      )}

      {selectedId && (
        <ProjectDetailModal
          proyectoId={selectedId}
          estados={estados}
          session={session}
          onClose={() => setSelectedId(null)}
          onProjectUpdated={(updated) => {
            setProyectos((prev) =>
              prev.map((p) =>
                p.id === updated.id
                  ? { ...p, ...updated, dias: calcDays({ ...p, ...updated }) }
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
