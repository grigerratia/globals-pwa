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
  if (e.includes('entregado') || e.includes('cerrado')) return 'Entregado';
  return estado;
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

  const [scope, setScope] = useState('activos');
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

  const scopeCounts = useMemo(() => {
    let activos = 0;
    let finalizados = 0;
    let archivados = 0;
    for (const p of nonCanceled) {
      if (p.estado === 'Archivado') archivados++;
      else if (isClosedState(p.estado)) finalizados++;
      else activos++;
    }
    return { activos, finalizados, archivados };
  }, [nonCanceled]);

  const sortItems = useCallback(
    (list) =>
      [...list].sort((a, b) => {
        if (sortBy === 'entrega') {
          if (a.fecha_entrega && b.fecha_entrega) {
            return new Date(a.fecha_entrega) - new Date(b.fecha_entrega);
          }
          if (a.fecha_entrega) return -1;
          if (b.fecha_entrega) return 1;
        }
        if (sortBy === 'empresa') {
          return String(a.cliente_empresa || a.titulo || '').localeCompare(
            String(b.cliente_empresa || b.titulo || ''),
            'es'
          );
        }
        if (sortBy === 'az') {
          return String(a.titulo || '').localeCompare(String(b.titulo || ''), 'es');
        }
        if (sortBy === 'antiguos') {
          return (b.dias || 0) - (a.dias || 0);
        }
        return (
          new Date(b.fecha_ultima_actualizacion || b.fecha_creacion || 0) -
          new Date(a.fecha_ultima_actualizacion || a.fecha_creacion || 0)
        );
      }),
    [sortBy]
  );

  const filtered = useMemo(() => {
    const q = search.trim();
    const list = nonCanceled.filter((p) => {
      if (scope === 'activos' && (p.estado === 'Archivado' || isClosedState(p.estado))) return false;
      if (scope === 'finalizados' && !isClosedState(p.estado)) return false;
      if (scope === 'archivados' && p.estado !== 'Archivado') return false;
      if (!q) return true;
      return matchesFuzzy(extractSearchableText(p), q);
    });
    return sortItems(list);
  }, [nonCanceled, scope, search, sortItems]);

  const sections = useMemo(() => {
    if (scope !== 'activos' || search.trim() || sortBy === 'az' || sortBy === 'empresa') {
      return [{ key: 'all', title: null, items: filtered }];
    }

    const withDate = filtered
      .filter((p) => Boolean(p.fecha_entrega))
      .sort((a, b) => new Date(a.fecha_entrega) - new Date(b.fecha_entrega));
    const withoutDate = filtered.filter((p) => !p.fecha_entrega);

    if (withDate.length === 0 || withoutDate.length === 0) {
      return [{ key: 'all', title: null, items: filtered }];
    }

    return [
      { key: 'dated', title: 'Con fecha de entrega', items: withDate },
      { key: 'ongoing', title: 'En progreso', items: withoutDate }
    ];
  }, [filtered, scope, search, sortBy]);

  const renderRow = (p) => {
    const delivery = getDeliveryStatus(p.fecha_entrega, p.estado);
    const client = [p.cliente_empresa, p.cliente_nombre].filter(Boolean).join(' · ');
    const encargados = Array.isArray(p.encargados)
      ? p.encargados.map((e) => e?.nombre).filter(Boolean).slice(0, 2).join(', ')
      : '';

    return (
      <li key={p.id} className={styles.row} onClick={() => setSelectedId(p.id)}>
        <div className={styles.rowMain}>
          <h3 className={styles.rowTitle}>{p.titulo}</h3>
          <div className={styles.rowMeta}>
            {client && <span>{client}</span>}
            {p.estado && scope === 'activos' && (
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
          <span className={styles.days}>
            {p.dias === 0 ? 'Hoy' : `${p.dias}d`}
          </span>
          <ChevronRight size={16} className={styles.chevron} />
        </div>
      </li>
    );
  };

  return (
    <div className={styles.page}>
      <TopHeader session={session} currentView="trabajos" />

      <main className={styles.main}>
        <header className={styles.header}>
          <div className={styles.titleBlock}>
            <h1>Trabajos</h1>
            <nav className={styles.scopeTabs} aria-label="Vista de trabajos">
              <button
                type="button"
                className={`${styles.scopeTab} ${scope === 'activos' ? styles.activeTab : ''}`}
                onClick={() => setScope('activos')}
              >
                En curso <span>{scopeCounts.activos}</span>
              </button>
              <button
                type="button"
                className={`${styles.scopeTab} ${scope === 'finalizados' ? styles.activeTab : ''}`}
                onClick={() => setScope('finalizados')}
              >
                Finalizados <span>{scopeCounts.finalizados}</span>
              </button>
              {(scopeCounts.archivados > 0 || canManage) && (
                <button
                  type="button"
                  className={`${styles.scopeTab} ${scope === 'archivados' ? styles.activeTab : ''}`}
                  onClick={() => setScope('archivados')}
                >
                  Archivados <span>{scopeCounts.archivados}</span>
                </button>
              )}
            </nav>
          </div>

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
              placeholder="Buscar trabajo, empresa o contacto..."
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
              <option value="empresa">Por empresa</option>
              <option value="az">Nombre A–Z</option>
              <option value="antiguos">Más antiguos</option>
            </select>
          </label>
        </div>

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
          <div className={styles.sections}>
            {sections.map((sec) => (
              <section key={sec.key} className={styles.group}>
                {sec.title && (
                  <h2 className={styles.groupTitle}>
                    {sec.title} <span>{sec.items.length}</span>
                  </h2>
                )}
                <ul className={styles.list}>
                  {sec.items.map(renderRow)}
                </ul>
              </section>
            ))}
          </div>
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
          columnaEstado={estados[0] || 'Levantamiento Técnico'}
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
