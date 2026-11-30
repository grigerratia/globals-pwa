import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ClipboardList,
  Plus,
  Search,
  Ruler,
  MapPin,
  Camera,
  User
} from 'lucide-react';
import { supabase } from '../../supabase';
import { useAuth } from '../../context/AuthContext';
import { ROLES, isBoardManager } from '../../config/roles';
import TopHeader from '../TopHeader/TopHeader';
import LevantamientoEditorModal from './LevantamientoEditorModal';
import {
  LEVANTAMIENTO_ESTADOS,
  fetchLevantamientos
} from '../../services/levantamientosService';
import { fetchPropuestasData } from '../../services/propuestasService';
import { formatDateVE } from '../../utils/kanbanRules';
import styles from './LevantamientosHub.module.scss';

export default function LevantamientosHub() {
  const { session, profile } = useAuth();
  const rol = profile?.rol;
  const canConvert = isBoardManager(rol) || rol === ROLES.VENTAS;
  const canDeleteAdmin = [ROLES.MASTER, ROLES.DIRECCION_GENERAL, ROLES.DIRECTOR_COMERCIAL, ROLES.GERENTE_OPERACIONES].includes(rol);

  const [items, setItems] = useState([]);
  const [empleados, setEmpleados] = useState([]);
  const [disenadoresCarga, setDisenadoresCarga] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('todos');
  const [selectedLev, setSelectedLev] = useState(null);
  const [creatingNew, setCreatingNew] = useState(false);

  const loadData = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const [levData, propBundle] = await Promise.all([
        fetchLevantamientos(),
        fetchPropuestasData().catch(() => ({ profiles: [], disenadores: [] }))
      ]);
      setItems(levData);
      if (propBundle?.profiles) {
        setEmpleados(propBundle.profiles.filter((p) => p.rol !== 'pendiente'));
      }
      if (propBundle?.disenadores) {
        setDisenadoresCarga(propBundle.disenadores);
      }
    } catch (err) {
      console.error('[Levantamientos] Error cargando:', err.message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData(false);
    const channel = supabase
      .channel('levantamientos_hub_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'levantamientos' }, () => loadData(true))
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadData]);

  const disenadores = disenadoresCarga;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== 'todos' && item.estado !== statusFilter) return false;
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

          <button type="button" className={styles.newBtn} onClick={() => setCreatingNew(true)}>
            <Plus size={17} />
            <span>Nuevo levantamiento</span>
          </button>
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

        {loading ? (
          <div className={styles.emptyState}>
            <p>Cargando hojas de levantamiento...</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className={styles.emptyState}>
            <ClipboardList size={34} />
            <p>
              {search
                ? 'No hay hojas que coincidan con tu búsqueda.'
                : 'Aún no hay hojas de levantamiento. Crea la primera para usarla en Propuestas o Proyectos.'}
            </p>
          </div>
        ) : (
          <div className={styles.grid}>
            {filtered.map((lev) => {
              const est = LEVANTAMIENTO_ESTADOS[lev.estado] || LEVANTAMIENTO_ESTADOS.pendiente;
              const fotosCount = Array.isArray(lev.fotos) ? lev.fotos.length : 0;

              return (
                <article key={lev.id} className={styles.card} onClick={() => setSelectedLev(lev)}>
                  <div className={styles.cardHead}>
                    <h3>{lev.cliente_empresa}</h3>
                    <span className={styles.statusPill} style={{ color: est.color, backgroundColor: est.bg }}>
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
