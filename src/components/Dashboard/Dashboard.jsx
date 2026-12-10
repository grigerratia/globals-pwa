import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Wrench,
  CheckCircle,
  AlertCircle,
  ShoppingCart,
  Sparkles,
  Palette,
  Clock,
  Rocket,
  UserX,
  X,
  ChevronRight
} from 'lucide-react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  Legend,
  ResponsiveContainer
} from 'recharts';
import ReactMarkdown from 'react-markdown';
import { supabase } from '../../supabase';
import { apiFetch } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import TopHeader from '../TopHeader/TopHeader';
import { PROPUESTA_ESTADOS } from '../../services/propuestasService';
import DesignerGoalsCard from './DesignerGoalsCard';
import styles from './Dashboard.module.scss';

const CLOSED_STATES = new Set([
  'entregado y cerrado',
  'pagado y cerrado',
  'entregado',
  'cerrado'
]);

const INACTIVE_STATES = new Set([
  ...CLOSED_STATES,
  'cancelado',
  'cancelado_oculto',
  'archivado'
]);

function norm(str) {
  return String(str || '').toLowerCase().trim();
}

function calcDaysSince(dateStr) {
  if (!dateStr) return 0;
  const diff = Math.floor((Date.now() - new Date(dateStr).getTime()) / (1000 * 60 * 60 * 24));
  return diff >= 0 ? diff : 0;
}

export default function Dashboard() {
  const { session } = useAuth();
  const navigate = useNavigate();

  const [proyectos, setProyectos] = useState([]);
  const [columnas, setColumnas] = useState([]);
  const [propuestas, setPropuestas] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState('produccion');
  const [aiResponse, setAiResponse] = useState(null);
  const [isLoadingAi, setIsLoadingAi] = useState(false);

  useEffect(() => {
    let mounted = true;
    async function fetchAll() {
      try {
        const [proyRes, colRes, propRes, profRes] = await Promise.all([
          supabase.from('proyectos').select('*'),
          supabase.from('columnas').select('nombre, orden').order('orden', { ascending: true }),
          supabase.from('propuestas_diseno').select('*'),
          supabase.from('profiles').select('id, nombre, rol, cargo, activo').eq('activo', true)
        ]);

        if (!mounted) return;
        if (!proyRes.error && proyRes.data) setProyectos(proyRes.data);
        if (!colRes.error && colRes.data) setColumnas(colRes.data);
        if (!propRes.error && propRes.data) setPropuestas(propRes.data);
        if (!profRes.error && profRes.data) setProfiles(profRes.data);
      } finally {
        if (mounted) setLoading(false);
      }
    }
    fetchAll();
    return () => { mounted = false; };
  }, []);

  const stats = useMemo(() => {
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();

    // --- PRODUCCIÓN ---
    const validos = proyectos.filter((p) => norm(p.estado) !== 'cancelado_oculto');
    const completados = validos.filter((p) => CLOSED_STATES.has(norm(p.estado)));
    const cancelados = validos.filter((p) => norm(p.estado).includes('cancelado'));
    const archivados = validos.filter((p) => norm(p.estado) === 'archivado');
    const activos = validos
      .filter((p) => !INACTIVE_STATES.has(norm(p.estado)))
      .map((p) => ({
        ...p,
        dias: calcDaysSince(p.fecha_ultima_actualizacion || p.fecha_creacion)
      }));

    const atrasados = activos
      .filter((p) => norm(p.estado).includes('pausa') || p.dias > 3)
      .sort((a, b) => b.dias - a.dias);

    const comprasPendientes = activos.filter(
      (p) => Array.isArray(p.materiales) && p.materiales.some((m) => !m.comprado)
    );

    const tasaCierre = validos.length > 0 ? (completados.length / validos.length) * 100 : 0;
    const tasaCancelacion = validos.length > 0 ? (cancelados.length / validos.length) * 100 : 0;

    // Barras por fase activa respetando el orden del tablero
    const orderedActiveCols = columnas
      .map((c) => c.nombre)
      .filter((n) => !INACTIVE_STATES.has(norm(n)));

    const activePhaseCounts = new Map();
    for (const name of orderedActiveCols) activePhaseCounts.set(name, 0);
    for (const p of activos) {
      const est = p.estado || 'Sin fase';
      activePhaseCounts.set(est, (activePhaseCounts.get(est) || 0) + 1);
    }
    const pipelineActivo = [...activePhaseCounts.entries()].map(([estado, count]) => ({
      estado,
      count,
      pct: activos.length > 0 ? Math.round((count / activos.length) * 100) : 0
    }));

    // Tendencia 6 meses
    const lineData = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(currentYear, currentMonth - i, 1);
      const m = d.getMonth();
      const y = d.getFullYear();

      const creados = validos.filter((p) => {
        const pd = new Date(p.fecha_creacion || p.created_at);
        return pd.getMonth() === m && pd.getFullYear() === y;
      }).length;

      const cerrados = completados.filter((p) => {
        const pd = new Date(p.fecha_ultima_actualizacion || p.fecha_creacion);
        return pd.getMonth() === m && pd.getFullYear() === y;
      }).length;

      lineData.push({
        mes: d.toLocaleString('es-ES', { month: 'short' }),
        Creados: creados,
        Culminados: cerrados
      });
    }

    // --- PROPUESTAS Y DISEÑADORES ---
    const propActivas = propuestas.filter(
      (p) => !['convertido_proyecto', 'rechazado_cliente'].includes(p.estado)
    );
    const propEnRevision = propActivas.filter((p) => p.estado === 'en_revision');
    const propSinAsignar = propActivas.filter((p) => !p.disenador_id);
    const propConvertidas = propuestas.filter((p) => p.estado === 'convertido_proyecto');
    const propRechazadas = propuestas.filter((p) => p.estado === 'rechazado_cliente');
    const propCerradasTotal = propConvertidas.length + propRechazadas.length;
    const tasaConversion =
      propCerradasTotal > 0 ? (propConvertidas.length / propCerradasTotal) * 100 : 0;

    const disenadores = profiles
      .filter((u) => u.rol === 'disenador' || norm(u.cargo).includes('diseñ') || norm(u.cargo).includes('disen'))
      .map((d) => {
        const asignadas = propActivas.filter((p) => p.disenador_id === d.id);
        const vencidas = asignadas.filter(
          (p) =>
            p.fecha_limite &&
            !['aprobado_interno', 'presentado_cliente'].includes(p.estado) &&
            new Date(p.fecha_limite).getTime() < Date.now()
        ).length;
        const cerradasOk = propConvertidas.filter((p) => p.disenador_id === d.id).length;
        return {
          id: d.id,
          nombre: d.nombre,
          activas: asignadas.length,
          vencidas,
          convertidas: cerradasOk
        };
      })
      .sort((a, b) => b.activas - a.activas || a.nombre.localeCompare(b.nombre));

    const maxDesignerLoad = Math.max(1, ...disenadores.map((d) => d.activas));

    const propPorEstado = Object.entries(PROPUESTA_ESTADOS)
      .map(([key, cfg]) => ({
        key,
        label: cfg.label,
        color: cfg.color,
        count: propuestas.filter((p) => p.estado === key).length
      }))
      .filter((item) => item.count > 0);

    return {
      totalProyectos: validos.length,
      activos,
      completados,
      cancelados,
      archivados,
      atrasados,
      comprasPendientes,
      tasaCierre,
      tasaCancelacion,
      pipelineActivo,
      lineData,
      propActivas,
      propEnRevision,
      propSinAsignar,
      propConvertidas,
      propRechazadas,
      tasaConversion,
      disenadores,
      maxDesignerLoad,
      propPorEstado
    };
  }, [proyectos, columnas, propuestas, profiles]);

  const handleGenerateAiReport = async () => {
    setIsLoadingAi(true);
    const pipelineStr = stats.pipelineActivo.map((p) => `${p.estado}: ${p.count}`).join(', ');
    const stuckStr = stats.atrasados
      .slice(0, 8)
      .map((p) => `- ${p.titulo} (${p.estado}, ${p.dias}d)`)
      .join('\n');
    const designersStr = stats.disenadores
      .map((d) => `${d.nombre}: ${d.activas} activas${d.vencidas ? ` (${d.vencidas} vencidas)` : ''}`)
      .join(', ');

    const summaryPrompt = `Resumen actual de Global's:
PRODUCCIÓN:
- Activos: ${stats.activos.length} | Culminados: ${stats.completados.length} (${stats.tasaCierre.toFixed(1)}%) | Cancelados: ${stats.cancelados.length} (${stats.tasaCancelacion.toFixed(1)}%)
- Atrasados (+3 días o en pausa): ${stats.atrasados.length}
- Con materiales pendientes de compra: ${stats.comprasPendientes.length}
- Fases activas: ${pipelineStr || 'Sin activos'}
${stuckStr ? `Proyectos más atrasados:\n${stuckStr}` : ''}

PROPUESTAS Y DISEÑO:
- Propuestas activas: ${stats.propActivas.length} | Por aprobar: ${stats.propEnRevision.length} | Sin asignar: ${stats.propSinAsignar.length}
- Convertidas a producción: ${stats.propConvertidas.length} | No aprobadas por cliente: ${stats.propRechazadas.length}
- Carga por diseñador: ${designersStr || 'Sin diseñadores asignados'}

Dame un reporte ejecutivo MUY conciso (máximo 150 palabras en viñetas) con:
1. Principal cuello de botella actual (en taller o en diseño).
2. Qué proyectos o propuestas requieren atención hoy.
3. 3 acciones concretas para destrabar esta semana.`;

    try {
      const { report } = await apiFetch('/api/ai/coo-report', {
        method: 'POST',
        body: JSON.stringify({ summaryPrompt })
      });
      setAiResponse(report);
    } catch (error) {
      setAiResponse(`No se pudo generar el análisis: ${error.message}`);
    } finally {
      setIsLoadingAi(false);
    }
  };

  if (loading) {
    return (
      <div className={styles.page}>
        <TopHeader session={session} currentView="dashboard" />
        <div className={styles.loading}>
          <div className={styles.spinner} />
          <span>Cargando métricas...</span>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <TopHeader session={session} currentView="dashboard" />

      <main className={styles.main}>
        {/* Cabecera limpia con botón de análisis IA */}
        <div className={styles.topRow}>
          <h1>Métricas</h1>
          <button
            type="button"
            className={styles.aiBtn}
            onClick={handleGenerateAiReport}
            disabled={isLoadingAi}
          >
            <Sparkles size={16} className={isLoadingAi ? styles.pulse : ''} />
            <span>{isLoadingAi ? 'Analizando...' : 'Análisis IA'}</span>
          </button>
        </div>

        {/* Reporte IA desplegable */}
        {aiResponse && (
          <section className={styles.aiPanel}>
            <div className={styles.aiPanelHead}>
              <h2>
                <Sparkles size={16} /> Diagnóstico Operativo IA
              </h2>
              <button type="button" onClick={() => setAiResponse(null)} title="Cerrar">
                <X size={16} />
              </button>
            </div>
            <div className={styles.aiMarkdown}>
              <ReactMarkdown>{aiResponse}</ReactMarkdown>
            </div>
          </section>
        )}

        {/* 2 pestañas limpias */}
        <div className={styles.segmentedTabs}>
          <button
            type="button"
            className={`${styles.segTab} ${activeTab === 'produccion' ? styles.active : ''}`}
            onClick={() => setActiveTab('produccion')}
          >
            <Wrench size={15} />
            <span>Producción</span>
          </button>
          <button
            type="button"
            className={`${styles.segTab} ${activeTab === 'propuestas' ? styles.active : ''}`}
            onClick={() => setActiveTab('propuestas')}
          >
            <Palette size={15} />
            <span>Propuestas</span>
            {stats.propEnRevision.length > 0 && (
              <span className={styles.alertDot}>{stats.propEnRevision.length}</span>
            )}
          </button>
        </div>

        {/* PESTAÑA 1: PRODUCCIÓN */}
        {activeTab === 'produccion' && (
          <>
            <section className={styles.kpiGrid}>
              <div className={styles.kpiCard}>
                <div className={styles.kpiTop}>
                  <span className={styles.kpiIcon} style={{ background: '#dbeafe', color: '#2563eb' }}>
                    <Wrench size={17} />
                  </span>
                </div>
                <div className={styles.kpiValue}>{stats.activos.length}</div>
                <div className={styles.kpiLabel}>En curso</div>
              </div>

              <div className={styles.kpiCard}>
                <div className={styles.kpiTop}>
                  <span className={styles.kpiIcon} style={{ background: '#dcfce7', color: '#16a34a' }}>
                    <CheckCircle size={17} />
                  </span>
                  <span className={styles.kpiSubBadge}>{stats.tasaCierre.toFixed(0)}% cierre</span>
                </div>
                <div className={styles.kpiValue}>{stats.completados.length}</div>
                <div className={styles.kpiLabel}>Culminados</div>
              </div>

              <div className={styles.kpiCard}>
                <div className={styles.kpiTop}>
                  <span className={styles.kpiIcon} style={{ background: '#fee2e2', color: '#dc2626' }}>
                    <AlertCircle size={17} />
                  </span>
                  <span className={styles.kpiSubBadge}>+3 días</span>
                </div>
                <div className={styles.kpiValue}>{stats.atrasados.length}</div>
                <div className={styles.kpiLabel}>Atrasados</div>
              </div>

              <div className={styles.kpiCard}>
                <div className={styles.kpiTop}>
                  <span className={styles.kpiIcon} style={{ background: '#fef3c7', color: '#d97706' }}>
                    <ShoppingCart size={17} />
                  </span>
                </div>
                <div className={styles.kpiValue}>{stats.comprasPendientes.length}</div>
                <div className={styles.kpiLabel}>Compras pendientes</div>
              </div>
            </section>

            <div className={styles.panelsGrid}>
              <section className={styles.card}>
                <div className={styles.cardHead}>
                  <h3>Creados vs. Culminados</h3>
                  <span>Últimos 6 meses</span>
                </div>
                <ResponsiveContainer width="100%" height={240}>
                  <LineChart data={stats.lineData} margin={{ top: 5, right: 12, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="mes" axisLine={false} tickLine={false} fontSize={12} />
                    <YAxis axisLine={false} tickLine={false} allowDecimals={false} fontSize={12} />
                    <RechartsTooltip />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Line type="monotone" dataKey="Creados" stroke="#F29718" strokeWidth={2.5} dot={{ r: 3 }} />
                    <Line type="monotone" dataKey="Culminados" stroke="#1E9453" strokeWidth={2.5} dot={{ r: 3 }} />
                  </LineChart>
                </ResponsiveContainer>
              </section>

              <section className={styles.card}>
                <div className={styles.cardHead}>
                  <h3>Carga por fase activa</h3>
                  <span>{stats.activos.length} activos</span>
                </div>

                {stats.pipelineActivo.length === 0 ? (
                  <p className={styles.emptyHint}>No hay proyectos activos.</p>
                ) : (
                  <div className={styles.barList}>
                    {stats.pipelineActivo.map((item) => (
                      <div key={item.estado} className={styles.barItem}>
                        <div className={styles.barLabelRow}>
                          <span>{item.estado}</span>
                          <span className={styles.barMeta}>{item.count}</span>
                        </div>
                        <div className={styles.barTrack}>
                          <div
                            className={styles.barFill}
                            style={{ width: `${item.pct}%`, background: '#F29718' }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {stats.atrasados.length > 0 && (
              <section className={styles.card}>
                <div className={styles.cardHead}>
                  <h3>Proyectos que requieren atención (+3 días)</h3>
                  <button type="button" className={styles.linkBtn} onClick={() => navigate('/trabajos')}>
                    Ver trabajos <ChevronRight size={14} />
                  </button>
                </div>

                <div className={styles.stuckList}>
                  {stats.atrasados.slice(0, 6).map((p) => (
                    <div key={p.id} className={styles.stuckRow}>
                      <div className={styles.stuckInfo}>
                        <strong>{p.titulo}</strong>
                        <span>
                          {p.estado}
                          {p.cliente_empresa ? ` · ${p.cliente_empresa}` : ''}
                        </span>
                      </div>
                      <span className={styles.daysPill}>{p.dias}d</span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <div className={styles.footerNote}>
              <span>Histórico total: <strong>{stats.totalProyectos}</strong></span>
              <span>Archivados: <strong>{stats.archivados.length}</strong></span>
              <span>Cancelados: <strong>{stats.cancelados.length}</strong> ({stats.tasaCancelacion.toFixed(1)}%)</span>
            </div>
          </>
        )}

        {/* PESTAÑA 2: PROPUESTAS Y DISEÑO */}
        {activeTab === 'propuestas' && (
          <>
            <section className={styles.kpiGrid}>
              <div className={styles.kpiCard}>
                <div className={styles.kpiTop}>
                  <span className={styles.kpiIcon} style={{ background: '#EBF3FF', color: '#F29718' }}>
                    <Palette size={17} />
                  </span>
                </div>
                <div className={styles.kpiValue}>{stats.propActivas.length}</div>
                <div className={styles.kpiLabel}>Propuestas activas</div>
              </div>

              <div className={styles.kpiCard}>
                <div className={styles.kpiTop}>
                  <span className={styles.kpiIcon} style={{ background: '#fef3c7', color: '#d97706' }}>
                    <Clock size={17} />
                  </span>
                </div>
                <div className={styles.kpiValue}>{stats.propEnRevision.length}</div>
                <div className={styles.kpiLabel}>Por aprobar</div>
              </div>

              <div className={styles.kpiCard}>
                <div className={styles.kpiTop}>
                  <span className={styles.kpiIcon} style={{ background: '#d1fae5', color: '#059669' }}>
                    <Rocket size={17} />
                  </span>
                  <span className={styles.kpiSubBadge}>{stats.tasaConversion.toFixed(0)}% cierre</span>
                </div>
                <div className={styles.kpiValue}>{stats.propConvertidas.length}</div>
                <div className={styles.kpiLabel}>A producción</div>
              </div>

              <div className={styles.kpiCard}>
                <div className={styles.kpiTop}>
                  <span className={styles.kpiIcon} style={{ background: '#f1f5f9', color: '#475569' }}>
                    <UserX size={17} />
                  </span>
                </div>
                <div className={styles.kpiValue}>{stats.propSinAsignar.length}</div>
                <div className={styles.kpiLabel}>Sin asignar</div>
              </div>
            </section>

            <DesignerGoalsCard />

            <div className={styles.panelsGrid}>
              <section className={styles.card}>
                <div className={styles.cardHead}>
                  <h3>Carga por diseñador</h3>
                  <button type="button" className={styles.linkBtn} onClick={() => navigate('/propuestas')}>
                    Ir a propuestas <ChevronRight size={14} />
                  </button>
                </div>

                {stats.disenadores.length === 0 ? (
                  <p className={styles.emptyHint}>No hay diseñadores activos registrados en Admin/RRHH.</p>
                ) : (
                  <div className={styles.barList}>
                    {stats.disenadores.map((d) => {
                      const pct = Math.round((d.activas / stats.maxDesignerLoad) * 100);
                      return (
                        <div key={d.id} className={styles.barItem}>
                          <div className={styles.barLabelRow}>
                            <span>{d.nombre}</span>
                            <span className={styles.barMeta}>
                              {d.vencidas > 0 && (
                                <span className={styles.overduePill}>{d.vencidas} venc.</span>
                              )}
                              <span>{d.activas === 0 ? 'Libre' : `${d.activas} act.`}</span>
                            </span>
                          </div>
                          <div className={styles.barTrack}>
                            <div
                              className={styles.barFill}
                              style={{
                                width: `${d.activas === 0 ? 4 : pct}%`,
                                background: d.vencidas > 0 ? '#dc2626' : d.activas === 0 ? '#1E9453' : '#F29718'
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className={styles.card}>
                <div className={styles.cardHead}>
                  <h3>Distribución de propuestas</h3>
                  <span>{propuestas.length} total</span>
                </div>

                {stats.propPorEstado.length === 0 ? (
                  <p className={styles.emptyHint}>Aún no hay propuestas registradas.</p>
                ) : (
                  <div className={styles.barList}>
                    {stats.propPorEstado.map((item) => {
                      const pct = propuestas.length > 0 ? Math.round((item.count / propuestas.length) * 100) : 0;
                      return (
                        <div key={item.key} className={styles.barItem}>
                          <div className={styles.barLabelRow}>
                            <span>{item.label}</span>
                            <span className={styles.barMeta}>{item.count}</span>
                          </div>
                          <div className={styles.barTrack}>
                            <div
                              className={styles.barFill}
                              style={{ width: `${pct}%`, background: item.color }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
