import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ClipboardList,
  Plus,
  Search,
  Ruler,
  MapPin,
  Camera,
  User,
  CloudUpload,
  WifiOff
} from 'lucide-react';
import { supabase } from '../../supabase';
import { useAuth } from '../../context/AuthContext';
import { ROLES, isBoardManager } from '../../config/roles';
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
import { formatDateVE } from '../../utils/kanbanRules';
import styles from './LevantamientosHub.module.scss';

export default function LevantamientosHub() {
  const { session, profile, isOnline } = useAuth();
  const rol = profile?.rol;
  const canConvert = isBoardManager(rol) || rol === ROLES.VENTAS;
  const canDeleteAdmin = [ROLES.MASTER, ROLES.DIRECCION_GENERAL, ROLES.DIRECTOR_COMERCIAL, ROLES.GERENTE_OPERACIONES].includes(rol);

  const [onlineItems, setOnlineItems] = useState(() => getCachedOnlineLevantamientos());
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

  const loadData = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      await loadOffline();

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return;
      }

      const [levData, propBundle] = await Promise.all([
        fetchLevantamientos(),
        fetchPropuestasData().catch(() => ({ profiles: [], disenadores: [] }))
      ]);

      setOnlineItems(levData);
      cacheOnlineLevantamientos(levData);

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
    } finally {
      if (!silent) setLoading(false);
    }
  }, [loadOffline]);

  useEffect(() => {
    loadData(false);

    const onSynced = () => loadData(true);
    const onQueue = () => loadOffline();
    window.addEventListener('globals:levantamientos-synced', onSynced);
    window.addEventListener('globals:offline-queue-changed', onQueue);

    let channel = null;
    if (isOnline) {
      channel = supabase
        .channel('levantamientos_hub_realtime')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'levantamientos' }, () => loadData(true))
        .subscribe();
    }

    return () => {
      window.removeEventListener('globals:levantamientos-synced', onSynced);
      window.removeEventListener('globals:offline-queue-changed', onQueue);
      if (channel) supabase.removeChannel(channel);
    };
  }, [loadData, loadOffline, isOnline]);

  const handleManualSync = async () => {
    if (!isOnline || syncing) return;
    setSyncing(true);
    try {
      await syncPendingLevantamientos(session, saveLevantamiento);
      await loadData(true);
    } finally {
      setSyncing(false);
    }
  };

  const items = useMemo(() => [...offlineItems, ...onlineItems], [offlineItems, onlineItems]);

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
        <div className={styles.topBar}>
          <h1>
            <ClipboardList size={22} />
            <span>Hojas de Levantamiento</span>
          </h1>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            {offlineItems.length > 0 && isOnline && (
              <button type="button" className={styles.btnGhost} onClick={handleManualSync} disabled={syncing}>
                <CloudUpload size={15} />
                <span>{syncing ? 'Subiendo...' : `Subir pendientes (${offlineItems.length})`}</span>
              </button>
            )}

            <button type="button" className={styles.newBtn} onClick={() => setCreatingNew(true)}>
              <Plus size={17} />
              <span>Nuevo levantamiento</span>
            </button>
          </div>
        </div>

        <div className={styles.toolbar}>
          <div className={styles.searchWrap}>
            <Search size={16} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por cliente, medidas, ubicación o responsable..."
            />
          </div>

          <div className={styles.filterRow}>
            {[
              { key: 'todos', label: `Todos (${items.length})` },
              ...(offlineItems.length > 0 ? [{ key: 'offline', label: `Por subir (${offlineItems.length})` }] : []),
              { key: 'pendiente', label: 'Disponibles' },
              { key: 'en_propuesta', label: 'En propuesta' },
              { key: 'en_proyecto', label: 'En proyecto' }
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                className={`${styles.filterBtn} ${statusFilter === tab.key ? styles.active : ''}`}
                onClick={() => setStatusFilter(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {loading && items.length === 0 ? (
          <div className={styles.emptyState}>
            <p>Cargando hojas de levantamiento...</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className={styles.emptyState}>
            <ClipboardList size={34} />
            <p>
              {search
                ? 'No hay hojas que coincidan con tu búsqueda.'
                : 'Aún no hay hojas de levantamiento. Crea la primera (funciona incluso sin internet).'}
            </p>
          </div>
        ) : (
          <div className={styles.grid}>
            {filtered.map((lev) => {
              const est = lev.isOfflinePending
                ? { label: 'Por subir (Offline)', color: '#C46F00', bg: '#FFF7EB' }
                : LEVANTAMIENTO_ESTADOS[lev.estado] || LEVANTAMIENTO_ESTADOS.pendiente;
              const fotosCount =
                (Array.isArray(lev.fotos) ? lev.fotos.length : 0) +
                (Array.isArray(lev.pendingFiles) ? lev.pendingFiles.length : 0);

              return (
                <article
                  key={lev.id}
                  className={styles.card}
                  style={lev.isOfflinePending ? { borderStyle: 'dashed', borderColor: 'var(--gold-luxury)' } : undefined}
                  onClick={() => setSelectedLev(lev)}
                >
                  <div className={styles.cardHead}>
                    <h3>{lev.cliente_empresa}</h3>
                    <span className={styles.statusPill} style={{ color: est.color, backgroundColor: est.bg }}>
                      {lev.isOfflinePending && <WifiOff size={11} style={{ marginRight: 4, verticalAlign: '-1px' }} />}
                      {est.label}
                    </span>
                  </div>

                  {lev.tipo_trabajo && <p className={styles.workTitle}>{lev.tipo_trabajo}</p>}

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
                  </div>

                  <div className={styles.cardFoot}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                      <User size={12} color="var(--gold-luxury)" />
                      {lev.responsable_nombre || 'Sin responsable'}
                    </span>
                    <span>{lev.created_at ? formatDateVE(lev.created_at) : ''}</span>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      <button type="button" className={styles.mobileFab} onClick={() => setCreatingNew(true)}>
        <Plus size={19} />
        <span>Levantamiento</span>
      </button>

      {(creatingNew || selectedLev) && (
        <LevantamientoEditorModal
          session={session}
          profile={profile}
          initialLev={selectedLev}
          empleados={empleados}
          disenadores={disenadores}
          isOnline={isOnline}
          canConvert={canConvert}
          canDelete={canDeleteAdmin || (selectedLev && selectedLev.creado_por === session?.user?.id)}
          onClose={() => {
            setCreatingNew(false);
            setSelectedLev(null);
          }}
          onSaved={() => loadData(true)}
        />
      )}
    </div>
  );
}
