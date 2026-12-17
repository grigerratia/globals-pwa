import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ClipboardList,
  Plus,
  Search,
  Ruler,
  MapPin,
  Camera,
  User,
  Calendar,
  CloudUpload,
  WifiOff
} from 'lucide-react';
import { supabase } from '../../supabase';
import { useAuth } from '../../context/AuthContext';
import { ROLES, isSuperAdmin, canAccessTrabajos, canCreateLevantamientos } from '../../config/roles';
import { formatTaskDeadline } from '../../services/pendientesService';
import { isUserRelatedToLevantamiento } from '../../utils/visibility';
import TopHeader from '../TopHeader/TopHeader';
import LevantamientoEditorModal from './LevantamientoEditorModal';
import {
  LEVANTAMIENTO_ESTADOS,
  fetchLevantamientos,
  saveLevantamiento
} from '../../services/levantamientosService';
import { fetchPropuestasData } from '../../services/propuestasService';
import {
  listOfflineLevantamientos,
  mapOfflineToCardItem,
  syncPendingLevantamientos,
  cacheOnlineLevantamientos,
  getCachedOnlineLevantamientos,
  cacheEmpleados,
  getCachedEmpleados
} from '../../utils/offlineLevantamientos';
import styles from './LevantamientosHub.module.scss';

function formatStackedDate(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  return {
    day: d.toLocaleDateString('es-VE', {
      day: 'numeric',
      month: 'short',
      timeZone: 'America/Caracas'
    }),
    time: d.toLocaleTimeString('es-VE', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'America/Caracas'
    })
  };
}

export default function LevantamientosHub() {
  const { session, profile, isOnline } = useAuth();
  const rol = profile?.rol;
  const userId = session?.user?.id;
  const isAdmin = isSuperAdmin(rol);
  const showTrabajos = canAccessTrabajos(rol);
  const canCreate = canCreateLevantamientos(rol);
  const canConvert = isAdmin || rol === ROLES.LIDER_CREATIVO;
  const canDeleteAdmin = isAdmin;

  const [onlineItems, setOnlineItems] = useState(() =>
    getCachedOnlineLevantamientos().filter((item) => isUserRelatedToLevantamiento(item, { userId, rol }))
  );
  const [offlineItems, setOfflineItems] = useState([]);
  const [empleados, setEmpleados] = useState(() => getCachedEmpleados());
  const [disenadores, setDisenadores] = useState([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('todos');
  const [selectedLev, setSelectedLev] = useState(null);
  const [creatingNew, setCreatingNew] = useState(false);

  const loadOffline = useCallback(async () => {
    const pending = await listOfflineLevantamientos();
    setOfflineItems(pending.map(mapOfflineToCardItem));
  }, []);

  const refreshData = useCallback(async () => {
    try {
      await loadOffline();
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;

      const [levData, propBundle] = await Promise.all([
        fetchLevantamientos(),
        fetchPropuestasData().catch(() => ({ profiles: [], disenadores: [] }))
      ]);

      const visibleLevs = (levData || []).filter((item) =>
        isUserRelatedToLevantamiento(item, { userId, rol })
      );
      setOnlineItems(visibleLevs);
      cacheOnlineLevantamientos(visibleLevs);

      if (propBundle?.profiles?.length) {
        const activeEmps = propBundle.profiles.filter((p) => p.rol !== 'pendiente');
        setEmpleados(activeEmps);
        cacheEmpleados(activeEmps);
      }
      if (propBundle?.disenadores) {
        setDisenadores(propBundle.disenadores);
      }
    } catch (err) {
      console.warn('[Levantamientos] Usando caché local:', err.message);
    }
  }, [loadOffline, userId, rol]);

  useEffect(() => {
    let active = true;

    (async () => {
      await refreshData();
      if (active) setLoading(false);
    })();

    const onSynced = () => refreshData();
    const onQueue = () => loadOffline();
    window.addEventListener('globals:levantamientos-synced', onSynced);
    window.addEventListener('globals:offline-queue-changed', onQueue);

    let channel = null;
    if (isOnline) {
      channel = supabase
        .channel(`levantamientos_hub_${Date.now()}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'levantamientos' }, () => refreshData())
        .subscribe();
    }

    return () => {
      active = false;
      window.removeEventListener('globals:levantamientos-synced', onSynced);
      window.removeEventListener('globals:offline-queue-changed', onQueue);
      if (channel) supabase.removeChannel(channel);
    };
  }, [refreshData, loadOffline, isOnline]);

  const handleManualSync = async () => {
    if (!isOnline || syncing) return;
    setSyncing(true);
    try {
      await syncPendingLevantamientos(session, saveLevantamiento);
      await refreshData();
    } finally {
      setSyncing(false);
    }
  };

  // Deduplicar: si una hoja online se editó sin internet, mostrar solo la versión pendiente offline
  const items = useMemo(() => {
    const overriddenIds = new Set(
      offlineItems.map((o) => o.existingId).filter(Boolean).map(String)
    );
    const dedupedOnline = onlineItems.filter(
      (item) =>
        !overriddenIds.has(String(item.id)) &&
        isUserRelatedToLevantamiento(item, { userId, rol })
    );
    return [...offlineItems, ...dedupedOnline];
  }, [offlineItems, onlineItems, userId, rol]);

  const counts = useMemo(() => {
    let pendiente = 0;
    let en_propuesta = 0;
    let en_proyecto = 0;
    for (const item of items) {
      if (item.isOfflinePending) continue;
      if (item.estado === 'en_propuesta') en_propuesta++;
      else if (item.estado === 'en_proyecto') en_proyecto++;
      else if (item.estado !== 'archivado') pendiente++;
    }
    return {
      todos: items.length,
      offline: offlineItems.length,
      pendiente,
      en_propuesta,
      en_proyecto
    };
  }, [items, offlineItems.length]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter === 'offline' && !item.isOfflinePending) return false;
      if (statusFilter !== 'todos' && statusFilter !== 'offline' && item.estado !== statusFilter) return false;
      if (!q) return true;
      const haystack = [
        item.cliente_empresa,
        item.cliente_nombre,
        item.tipo_trabajo,
        item.ubicacion,
        item.medidas,
        item.responsable_nombre,
        item.materiales_sugeridos,
        item.notas
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [items, search, statusFilter]);

  return (
    <div className={styles.page}>
      <TopHeader session={session} currentView="levantamientos" />

      <main className={styles.main}>
        <header className={styles.header}>
          <div className={styles.topBar}>
            <h1>Levantamientos</h1>

            <div className={styles.topActions}>
              {offlineItems.length > 0 && isOnline && (
                <button type="button" className={styles.syncBtn} onClick={handleManualSync} disabled={syncing}>
                  <CloudUpload size={15} />
                  <span>{syncing ? 'Subiendo...' : `Subir pendientes (${offlineItems.length})`}</span>
                </button>
              )}

              {canCreate && (
                <button type="button" className={styles.newBtn} onClick={() => setCreatingNew(true)}>
                  <Plus size={16} />
                  <span>Nuevo levantamiento</span>
                </button>
              )}
            </div>
          </div>

          <div className={styles.toolbar}>
            <nav className={styles.filterRow} aria-label="Filtrar levantamientos">
              {[
                { key: 'todos', label: 'Todos', count: counts.todos },
                ...(counts.offline > 0 ? [{ key: 'offline', label: 'Por subir', count: counts.offline }] : []),
                { key: 'pendiente', label: 'Disponibles', count: counts.pendiente },
                { key: 'en_propuesta', label: 'En diseño', count: counts.en_propuesta },
                ...(showTrabajos ? [{ key: 'en_proyecto', label: 'En trabajo', count: counts.en_proyecto }] : [])
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  className={`${styles.filterBtn} ${statusFilter === tab.key ? styles.active : ''}`}
                  onClick={() => setStatusFilter(tab.key)}
                >
                  <span>{tab.label}</span>
                  <span className={styles.tabCount}>{tab.count}</span>
                </button>
              ))}
            </nav>

            <label className={styles.searchWrap}>
              <Search size={15} />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar cliente, medidas, ubicación..."
              />
            </label>
          </div>
        </header>

        {loading && items.length === 0 ? (
          <div className={styles.emptyState}>
            <p>Cargando levantamientos...</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className={styles.emptyState}>
            <ClipboardList size={30} />
            <p>
              {search
                ? 'Sin resultados para esta búsqueda.'
                : 'Sin levantamientos en esta vista. Funciona incluso sin internet.'}
            </p>
          </div>
        ) : (
          <div className={styles.grid}>
            {filtered.map((lev) => {
              const fotosCount =
                (Array.isArray(lev.fotos) ? lev.fotos.length : 0) +
                (Array.isArray(lev.pendingFiles) ? lev.pendingFiles.length : 0);
              const needsFieldData =
                !lev.isOfflinePending &&
                (lev.estado === 'pendiente' || !lev.estado) &&
                !String(lev.medidas || '').trim() &&
                fotosCount === 0;
              const rawEst = LEVANTAMIENTO_ESTADOS[lev.estado] || LEVANTAMIENTO_ESTADOS.pendiente;
              const est = lev.isOfflinePending
                ? { label: 'Por subir', color: '#C46F00' }
                : needsFieldData
                  ? { label: 'Por llenar', color: '#C46F00' }
                  : !showTrabajos && lev.estado === 'en_proyecto'
                    ? LEVANTAMIENTO_ESTADOS.pendiente
                    : rawEst;
              const dateInfo = formatStackedDate(lev.created_at);

              return (
                <article
                  key={lev.id}
                  className={`${styles.card} ${lev.isOfflinePending ? styles.offlineCard : ''}`}
                  onClick={() => setSelectedLev(lev)}
                >
                  <div className={styles.cardHead}>
                    <div className={styles.cardTitleBlock}>
                      <h3>{lev.cliente_empresa}</h3>
                      {lev.tipo_trabajo && <p className={styles.workTitle}>{lev.tipo_trabajo}</p>}
                    </div>

                    {dateInfo && (
                      <div className={styles.dateBlock}>
                        <span className={styles.dateTop}>{dateInfo.day}</span>
                        <span className={styles.dateBottom}>{dateInfo.time}</span>
                      </div>
                    )}
                  </div>

                  <div className={styles.chips}>
                    {lev.medidas && (
                      <span className={`${styles.chip} ${styles.highlight}`}>
                        <Ruler size={12} /> {lev.medidas}
                      </span>
                    )}
                    {lev.ubicacion && (
                      <span className={styles.chip}>
                        <MapPin size={12} /> {lev.ubicacion}
                      </span>
                    )}
                    {fotosCount > 0 && (
                      <span className={styles.chip}>
                        <Camera size={12} /> {fotosCount} foto{fotosCount > 1 ? 's' : ''}
                      </span>
                    )}
                    {lev.fecha_limite && (() => {
                      const isDone = !needsFieldData && lev.estado !== 'pendiente';
                      const limMs = new Date(lev.fecha_limite).getTime();
                      const isOverdue = !isDone && !isNaN(limMs) && limMs < Date.now();
                      const limLabel = formatTaskDeadline(lev.fecha_limite, isDone);
                      return limLabel ? (
                        <span
                          className={styles.chip}
                          style={isOverdue ? { color: '#D64545', fontWeight: 600 } : undefined}
                        >
                          <Calendar size={12} /> Límite: {limLabel}
                        </span>
                      ) : null;
                    })()}
                  </div>

                  <div className={styles.cardFoot}>
                    <span className={styles.respText}>
                      <User size={12} />
                      {lev.responsable_nombre || 'Sin responsable'}
                    </span>
                    <span className={styles.statusText} style={{ color: est.color }}>
                      {lev.isOfflinePending && <WifiOff size={11} />}
                      {est.label}
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {canCreate && (
        <button type="button" className={styles.mobileFab} onClick={() => setCreatingNew(true)}>
          <Plus size={19} />
          <span>Levantamiento</span>
        </button>
      )}

      {((creatingNew && canCreate) || selectedLev) && (
        <LevantamientoEditorModal
          session={session}
          profile={profile}
          initialLev={selectedLev}
          empleados={empleados}
          disenadores={disenadores}
          isOnline={isOnline}
          isAdmin={isAdmin}
          canConvert={canConvert}
          canDelete={canDeleteAdmin}
          onClose={() => {
            setCreatingNew(false);
            setSelectedLev(null);
          }}
          onSaved={() => refreshData()}
        />
      )}
    </div>
  );
}
