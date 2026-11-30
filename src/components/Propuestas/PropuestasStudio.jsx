import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Palette,
  Plus,
  Search,
  User,
  Clock,
  Paperclip,
  AlertCircle,
  Flame,
  X
} from 'lucide-react';
import TopHeader from '../TopHeader/TopHeader';
import CreatePropuestaModal from './CreatePropuestaModal';
import PropuestaDetailModal from './PropuestaDetailModal';
import { supabase } from '../../supabase';
import { useAuth } from '../../context/AuthContext';
import { ROLES, isPropuestaApprover } from '../../config/roles';
import { fetchPropuestasData, PROPUESTA_ESTADOS } from '../../services/propuestasService';
import { matchesFuzzy } from '../../utils/fuzzySearch';
import styles from './PropuestasStudio.module.scss';

function formatShortDeadline(fechaLimite, estado) {
  if (!fechaLimite) return null;
  const closed = ['aprobado_interno', 'presentado_cliente', 'convertido_proyecto', 'rechazado_cliente'].includes(estado);
  const d = new Date(fechaLimite);
  const now = new Date();
  const diffHours = (d.getTime() - now.getTime()) / (1000 * 60 * 60);

  const isSameDay = d.toDateString() === now.toDateString();
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const isTomorrow = d.toDateString() === tomorrow.toDateString();

  const timeStr = d
    .toLocaleTimeString('es-VE', { hour: 'numeric', minute: '2-digit', hour12: true })
    .replace(/\s+/g, '');
  const dateStr = d.toLocaleDateString('es-VE', { day: 'numeric', month: 'short' });

  if (!closed && diffHours < 0) return { text: `Vencida · ${dateStr}`, variant: 'overdue' };
  if (isSameDay) return { text: `Hoy ${timeStr}`, variant: closed ? 'normal' : 'soon' };
  if (isTomorrow) return { text: `Mañana ${timeStr}`, variant: closed ? 'normal' : 'soon' };
  return { text: dateStr, variant: 'normal' };
}

export default function PropuestasStudio() {
  const { session, profile } = useAuth();
  const rol = profile?.rol;
  const canCreate = isPropuestaApprover(rol) || rol === ROLES.VENTAS;
  const canFilterDesigner = isPropuestaApprover(rol) || rol === ROLES.ASISTENTE_OPERACIONES;

  const [propuestas, setPropuestas] = useState([]);
  const [disenadores, setDisenadores] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [activeTab, setActiveTab] = useState('activas');
  const [showFilters, setShowFilters] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDesigner, setSelectedDesigner] = useState('todos');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [selectedPropuesta, setSelectedPropuesta] = useState(null); // { id, openAssign }

  const loadData = useCallback(async () => {
    try {
      const { propuestas: propsList, disenadores: disList } = await fetchPropuestasData();
      setPropuestas(propsList);
      setDisenadores(disList);
      setError('');
    } catch (err) {
      setError(err.message || 'No se pudieron cargar las propuestas.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    const channel = supabase
      .channel(`propuestas_studio_${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'propuestas_diseno' }, loadData)
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [loadData]);

  const counts = useMemo(() => {
    const activas = propuestas.filter((p) =>
      ['por_asignar', 'en_diseno', 'cambios_solicitados', 'en_revision'].includes(p.estado)
    ).length;
    const revision = propuestas.filter((p) => p.estado === 'en_revision').length;
    const listas = propuestas.filter((p) =>
      ['aprobado_interno', 'presentado_cliente', 'convertido_proyecto', 'rechazado_cliente'].includes(p.estado)
    ).length;
    return { activas, revision, listas };
  }, [propuestas]);

  const filteredPropuestas = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return propuestas.filter((p) => {
      if (activeTab === 'activas' && !['por_asignar', 'en_diseno', 'cambios_solicitados', 'en_revision'].includes(p.estado)) {
        return false;
      }
      if (activeTab === 'revision' && p.estado !== 'en_revision') return false;
      if (activeTab === 'listas' && !['aprobado_interno', 'presentado_cliente', 'convertido_proyecto', 'rechazado_cliente'].includes(p.estado)) {
        return false;
      }

      if (selectedDesigner === 'sin_asignar' && p.disenador_id) return false;
      if (selectedDesigner !== 'todos' && selectedDesigner !== 'sin_asignar' && p.disenador_id !== selectedDesigner) {
        return false;
      }

      if (q) {
        const hay = [p.titulo, p.cliente_empresa, p.cliente_nombre, p.disenador?.nombre].filter(Boolean).join(' ');
        if (!matchesFuzzy(hay, searchTerm)) return false;
      }
      return true;
    });
  }, [propuestas, activeTab, selectedDesigner, searchTerm]);

  const hasActiveFilter = Boolean(searchTerm.trim() || selectedDesigner !== 'todos');

  return (
    <div className={styles.page}>
      <TopHeader session={session} currentView="propuestas" />

      <main className={styles.main}>
        <div className={styles.topBar}>
          <h1>Propuestas</h1>
          <div className={styles.topActions}>
            <button
              type="button"
              className={`${styles.iconBtn} ${showFilters || hasActiveFilter ? styles.activeIcon : ''}`}
              onClick={() => setShowFilters((v) => !v)}
              title="Buscar o filtrar"
            >
              {showFilters ? <X size={18} /> : <Search size={18} />}
            </button>

            {canCreate && (
              <button type="button" className={styles.desktopNewBtn} onClick={() => setIsCreateOpen(true)}>
                <Plus size={17} /> Nuevo encargo
              </button>
            )}
          </div>
        </div>

        {(showFilters || hasActiveFilter) && (
          <div className={styles.filterPanel}>
            <input
              type="text"
              className={styles.searchInput}
              placeholder="Buscar cliente, diseño o diseñador..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              autoFocus={showFilters}
            />
            {canFilterDesigner && (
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

        <div className={styles.segmentedTabs}>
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
        </div>

        {error && (
          <div style={{ background: '#fef2f2', color: '#b91c1c', padding: '0.75rem 0.9rem', borderRadius: '10px', marginBottom: '0.85rem', fontSize: '0.86rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <AlertCircle size={16} /> {error}
          </div>
        )}

        {loading ? (
          <div className={styles.emptyState}><p>Cargando...</p></div>
        ) : filteredPropuestas.length === 0 ? (
          <div className={styles.emptyState}>
            <Palette size={32} color="#94a3b8" />
            <p>
              {activeTab === 'revision'
                ? 'No hay diseños pendientes por aprobar.'
                : 'No hay propuestas en esta lista.'}
            </p>
          </div>
        ) : (
          <div className={styles.grid}>
            {filteredPropuestas.map((prop) => {
              const est = PROPUESTA_ESTADOS[prop.estado] || PROPUESTA_ESTADOS.en_diseno;
              const deadline = formatShortDeadline(prop.fecha_limite, prop.estado);
              const filesCount = Array.isArray(prop.archivos_referencia) ? prop.archivos_referencia.length : 0;

              return (
                <article
                  key={prop.id}
                  className={styles.card}
                  onClick={() => setSelectedPropuesta({ id: prop.id, openAssign: false })}
                >
                  <div className={styles.cardHeader}>
                    <span className={styles.empresa}>
                      {prop.prioridad === 'urgente' && <Flame size={15} color="#dc2626" />}
                      {prop.cliente_empresa}
                    </span>
                    <span
                      className={styles.statusPill}
                      style={{ color: est.color, backgroundColor: est.bg }}
                    >
                      {est.label}
                    </span>
                  </div>

                  <p className={styles.titulo}>{prop.titulo}</p>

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
                          <User size={12} /> Sin asignar · Asignar
                        </button>
                      ) : (
                        <span>
                          <User size={13} />
                          {prop.disenador?.nombre || 'Sin asignar'}
                        </span>
                      )}
                      {filesCount > 0 && (
                        <span>
                          <Paperclip size={13} />
                          {filesCount}
                        </span>
                      )}
                    </div>

                    {deadline && (
                      <span
                        className={`${styles.deadline} ${
                          deadline.variant === 'overdue'
                            ? styles.overdue
                            : deadline.variant === 'soon'
                            ? styles.soon
                            : ''
                        }`}
                      >
                        <Clock size={12} />
                        {deadline.text}
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {canCreate && (
        <button type="button" className={styles.mobileFab} onClick={() => setIsCreateOpen(true)}>
          <Plus size={20} />
          <span>Nuevo</span>
        </button>
      )}

      {isCreateOpen && (
        <CreatePropuestaModal
          session={session}
          disenadores={disenadores}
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
