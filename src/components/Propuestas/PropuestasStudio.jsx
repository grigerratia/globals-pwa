import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Palette,
  Plus,
  Search,
  User,
  Paperclip,
  AlertCircle,
  Flame
} from 'lucide-react';
import TopHeader from '../TopHeader/TopHeader';
import CreatePropuestaModal from './CreatePropuestaModal';
import PropuestaDetailModal from './PropuestaDetailModal';
import { supabase } from '../../supabase';
import { useAuth } from '../../context/AuthContext';
import { ROLES, isPropuestaApprover } from '../../config/roles';
import { canSeeAllData, isUserRelatedToPropuesta } from '../../utils/visibility';
import { fetchPropuestasData, PROPUESTA_ESTADOS } from '../../services/propuestasService';
import { matchesFuzzy } from '../../utils/fuzzySearch';
import styles from './PropuestasStudio.module.scss';

function formatStackedDate(fechaLimite, createdAt, estado, prioridad) {
  const closed = ['aprobado_interno', 'presentado_cliente', 'convertido_proyecto', 'rechazado_cliente'].includes(estado);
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
  const canCreate = isPropuestaApprover(rol) || rol === ROLES.VENTAS;
  const canFilterDesigner = canSeeAllData(rol);

  const [propuestas, setPropuestas] = useState([]);
  const [disenadores, setDisenadores] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [activeTab, setActiveTab] = useState('activas');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDesigner, setSelectedDesigner] = useState('todos');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [selectedPropuesta, setSelectedPropuesta] = useState(null);

  const loadData = useCallback(async () => {
    try {
      const { propuestas: propsList, disenadores: disList } = await fetchPropuestasData();
      setPropuestas(propsList.filter((p) => isUserRelatedToPropuesta(p, { userId, rol })));
      setDisenadores(disList);
      setError('');
    } catch (err) {
      setError(err.message || 'No se pudieron cargar las propuestas.');
    } finally {
      setLoading(false);
    }
  }, [userId, rol]);

  useEffect(() => {
    let active = true;
    fetchPropuestasData()
      .then(({ propuestas: propsList, disenadores: disList }) => {
        if (!active) return;
        setPropuestas(propsList.filter((p) => isUserRelatedToPropuesta(p, { userId, rol })));
        setDisenadores(disList);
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
      .subscribe();
    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [loadData, userId, rol]);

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

  return (
    <div className={styles.page}>
      <TopHeader session={session} currentView="propuestas" />

      <main className={styles.main}>
        <header className={styles.header}>
          <div className={styles.topBar}>
            <h1>Diseños</h1>
            {canCreate && (
              <button type="button" className={styles.desktopNewBtn} onClick={() => setIsCreateOpen(true)}>
                <Plus size={16} /> Nuevo encargo
              </button>
            )}
          </div>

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
          </div>
        </header>

        {error && (
          <div className={styles.errorLine}>
            <AlertCircle size={15} /> {error}
          </div>
        )}

        {loading ? (
          <div className={styles.emptyState}><p>Cargando...</p></div>
        ) : filteredPropuestas.length === 0 ? (
          <div className={styles.emptyState}>
            <Palette size={28} />
            <p>
              {activeTab === 'revision'
                ? 'No hay diseños por aprobar.'
                : 'Sin propuestas en esta vista.'}
            </p>
          </div>
        ) : (
          <div className={styles.grid}>
            {filteredPropuestas.map((prop) => {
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

                    <span className={styles.statusText} style={{ color: est.color }}>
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
        <button type="button" className={styles.mobileFab} onClick={() => setIsCreateOpen(true)}>
          <Plus size={19} />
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
