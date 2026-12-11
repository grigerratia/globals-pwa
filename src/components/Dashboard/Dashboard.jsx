import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Sparkles,
  X,
  ArrowUpRight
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
import { getTaskVisualState } from '../../services/pendientesService';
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
  const ms = new Date(dateStr).getTime();
  if (isNaN(ms)) return 0;
  const diff = Math.floor((Date.now() - ms) / (1000 * 60 * 60 * 24));
  return diff >= 0 ? diff : 0;
}

function calcHoursSince(dateStr) {
  if (!dateStr) return 0;
  const ms = new Date(dateStr).getTime();
  if (isNaN(ms)) return 0;
  return Math.max(0, Math.floor((Date.now() - ms) / (1000 * 60 * 60)));
}

function formatAgeShort(dateStr) {
  const h = calcHoursSince(dateStr);
  if (h < 1) return 'Ahora';
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

export default function Dashboard() {
  const { session } = useAuth();
  const userId = session?.user?.id;
  const navigate = useNavigate();

  const [proyectos, setProyectos] = useState([]);
  const [propuestas, setPropuestas] = useState([]);
  const [leads, setLeads] = useState([]);
  const [levantamientos, setLevantamientos] = useState([]);
  const [pendientes, setPendientes] = useState([]);
  const [comprasGenerales, setComprasGenerales] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState('resumen');
  const [aiResponse, setAiResponse] = useState(null);
  const [isLoadingAi, setIsLoadingAi] = useState(false);

  useEffect(() => {
    let mounted = true;

    async function fetchAll() {
      try {
        const [proyRes, propRes, leadsRes, levRes, pendRes, comprasRes, profRes] = await Promise.all([
          supabase.from('proyectos').select('*'),
          supabase.from('propuestas_diseno').select('*'),
          supabase.from('leads').select('*').order('created_at', { ascending: false }),
          supabase.from('levantamientos').select('*').order('created_at', { ascending: false }),
          userId
            ? supabase
                .from('pendientes')
                .select('id, user_id, responsable_id, titulo, fecha_limite, completado, completado_at')
                .or(`user_id.eq.${userId},responsable_id.eq.${userId}`)
            : Promise.resolve({ data: [], error: null }),
          supabase.from('compras_generales').select('id, nombre, comprado, created_at'),
          supabase.from('profiles').select('id, nombre, rol, cargo, activo').eq('activo', true)
        ]);

        if (!mounted) return;
        if (!proyRes.error && proyRes.data) setProyectos(proyRes.data);
        if (!propRes.error && propRes.data) setPropuestas(propRes.data);
        if (!leadsRes.error && leadsRes.data) setLeads(leadsRes.data);
        if (!levRes.error && levRes.data) setLevantamientos(levRes.data);
        if (!pendRes.error && pendRes.data) setPendientes(pendRes.data);
        if (!comprasRes.error && comprasRes.data) setComprasGenerales(comprasRes.data);
        if (!profRes.error && profRes.data) setProfiles(profRes.data);
      } finally {
        if (mounted) setLoading(false);
      }
    }

    fetchAll();
    return () => { mounted = false; };
  }, [userId]);

  const stats = useMemo(() => {
    const now = new Date();
    const nowMs = now.getTime();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();

    // --- 1. TRABAJOS (PROYECTOS) ---
    const validos = proyectos.filter((p) => !/ocult/i.test(String(p.estado || '')));
    const completados = validos.filter((p) => CLOSED_STATES.has(norm(p.estado)));
    const cancelados = validos.filter((p) => norm(p.estado).includes('cancelado'));
    const archivados = validos.filter((p) => norm(p.estado) === 'archivado');

    const activos = validos
      .filter((p) => !INACTIVE_STATES.has(norm(p.estado)))
      .map((p) => {
        const diasSinMov = calcDaysSince(p.fecha_ultima_actualizacion || p.fecha_creacion);
        const entregaMs = p.fecha_entrega ? new Date(p.fecha_entrega).getTime() : null;
        const vencidoFecha = Boolean(entregaMs && !isNaN(entregaMs) && entregaMs < nowMs);
        const prontoFecha = Boolean(
          entregaMs && !isNaN(entregaMs) && !vencidoFecha && entregaMs - nowMs <= 3 * 86400000
        );
        const enPausa = norm(p.estado).includes('pausa') || norm(p.estado).includes('espera');
        return {
          ...p,
          diasSinMov,
          vencidoFecha,
          prontoFecha,
          enPausa
        };
      });

    const entregasVencidas = activos.filter((p) => p.vencidoFecha);
    const entregasProximas = activos.filter((p) => p.prontoFecha);
    const sinMovimiento = activos.filter((p) => !p.vencidoFecha && (p.enPausa || p.diasSinMov > 3));
    const atrasados = [...entregasVencidas, ...sinMovimiento].sort((a, b) => {
      if (a.vencidoFecha !== b.vencidoFecha) return a.vencidoFecha ? -1 : 1;
      return b.diasSinMov - a.diasSinMov;
    });

    const trabajosConCompras = activos.filter(
      (p) => Array.isArray(p.materiales) && p.materiales.some((m) => !m.comprado)
    );
    const totalMaterialesPorComprar = trabajosConCompras.reduce(
      (acc, p) => acc + (p.materiales?.filter((m) => !m.comprado).length || 0),
      0
    );
    const comprasGeneralesPend = comprasGenerales.filter((c) => !c.comprado);
    const presupuestosPorAprobar = activos.filter((p) => !p.presupuesto_aprobado);
    const sinPagoCompleto = activos.filter((p) => p.instalado && !p.pagado_completo);

    const tasaCierre = validos.length > 0 ? Math.round((completados.length / validos.length) * 100) : 0;
    const tasaCancelacion = validos.length > 0 ? Math.round((cancelados.length / validos.length) * 100) : 0;

    // Salud operativa de trabajos (sin centrarse en columnas Kanban)
    const saludOperativa = [
      { label: 'Entregas vencidas', count: entregasVencidas.length, color: '#D64545' },
      { label: 'Entregas próximas (≤3d)', count: entregasProximas.length, color: '#D97706' },
      { label: 'Sin movimiento (+3d) o en pausa', count: sinMovimiento.length, color: '#EA580C' },
      { label: 'Esperando compra de materiales', count: trabajosConCompras.length, color: '#F29718' },
      { label: 'Presupuesto por aprobar', count: presupuestosPorAprobar.length, color: '#64748B' },
      { label: 'Instalados sin pago completo', count: sinPagoCompleto.length, color: '#5856D6' }
    ].filter((x) => x.count > 0);
    const maxSaludCount = Math.max(1, ...saludOperativa.map((x) => x.count));

    // --- 2. LEADS ---
    const leadsNuevos = leads.filter((l) => l.estado !== 'contactado');
    const leadsContactados = leads.filter((l) => l.estado === 'contactado');
    const leadsWhatsapp = leads.filter((l) => (l.fuente || 'whatsapp') === 'whatsapp');
    const leadsManuales = leads.filter((l) => l.fuente === 'manual');
    const leadsALev = leads.filter((l) => Boolean(l.levantamiento_id));
    const leadsAPend = leads.filter((l) => Boolean(l.pendiente_id));
    const leadsATrabajo = leads.filter((l) => Boolean(l.proyecto_id));
    const leadsConvertidosAny = leads.filter(
      (l) => Boolean(l.levantamiento_id || l.pendiente_id || l.proyecto_id)
    );
    const tasaConversionLeads =
      leads.length > 0 ? Math.round((leadsConvertidosAny.length / leads.length) * 100) : 0;

    // --- 3. LEVANTAMIENTOS ---
    const levActivos = levantamientos.filter((l) => l.estado !== 'archivado');
    const levDisponibles = levActivos.filter((l) => l.estado === 'pendiente' || !l.estado);
    const levEnPropuesta = levActivos.filter((l) => l.estado === 'en_propuesta');
    const levEnProyecto = levActivos.filter((l) => l.estado === 'en_proyecto');

    // --- 4. DISEÑOS (PROPUESTAS) ---
    const propActivas = propuestas.filter(
      (p) => !['convertido_proyecto', 'rechazado_cliente'].includes(p.estado)
    );
    const propEnRevision = propActivas.filter((p) => p.estado === 'en_revision');
    const propSinAsignar = propActivas.filter((p) => !p.disenador_id);
    const propVencidas = propActivas.filter(
      (p) =>
        p.fecha_limite &&
        !['aprobado_interno', 'presentado_cliente'].includes(p.estado) &&
        new Date(p.fecha_limite).getTime() < nowMs
    );
    const propConvertidas = propuestas.filter((p) => p.estado === 'convertido_proyecto');
    const propRechazadas = propuestas.filter((p) => p.estado === 'rechazado_cliente');
    const propCerradasTotal = propConvertidas.length + propRechazadas.length;
    const tasaConversionDiseno =
      propCerradasTotal > 0 ? Math.round((propConvertidas.length / propCerradasTotal) * 100) : 0;

    const disenadores = profiles
      .filter((u) => u.rol === 'disenador' || norm(u.cargo).includes('diseñ') || norm(u.cargo).includes('disen'))
      .map((d) => {
        const asignadas = propActivas.filter((p) => p.disenador_id === d.id);
        const vencidas = asignadas.filter(
          (p) =>
            p.fecha_limite &&
            !['aprobado_interno', 'presentado_cliente'].includes(p.estado) &&
            new Date(p.fecha_limite).getTime() < nowMs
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

    // --- 5. PENDIENTES ---
    const pendActivos = pendientes.filter((t) => !t.completado);
    const pendCompletados = pendientes.filter((t) => t.completado);
    const pendVencidos = pendActivos.filter((t) => getTaskVisualState(t, nowMs) === 'overdue');
    const pendPorVencer = pendActivos.filter((t) => getTaskVisualState(t, nowMs) === 'soon');

    // --- 6. EMBUDO DEL NEGOCIO (RESUMEN) ---
    const embudo = [
      { label: 'Leads recibidos', count: leads.length, color: '#0EA5E9', path: '/leads' },
      { label: 'Levantamientos', count: levActivos.length, color: '#6366F1', path: '/levantamientos' },
      { label: 'Propuestas de diseño', count: propuestas.length, color: '#F29718', path: '/propuestas' },
      { label: 'Trabajos en curso', count: activos.length, color: '#D97706', path: '/trabajos' },
      { label: 'Trabajos culminados', count: completados.length, color: '#1E874B', path: '/trabajos' }
    ];
    const maxEmbudo = Math.max(1, ...embudo.map((e) => e.count));

    // --- 7. TENDENCIA 6 MESES ---
    const trendData = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(currentYear, currentMonth - i, 1);
      const m = d.getMonth();
      const y = d.getFullYear();

      const leadsMes = leads.filter((l) => {
        const dt = new Date(l.created_at);
        return dt.getMonth() === m && dt.getFullYear() === y;
      }).length;

      const creadosMes = validos.filter((p) => {
        const dt = new Date(p.fecha_creacion || p.created_at);
        return dt.getMonth() === m && dt.getFullYear() === y;
      }).length;

      const cerradosMes = completados.filter((p) => {
        const dt = new Date(p.fecha_ultima_actualizacion || p.fecha_creacion);
        return dt.getMonth() === m && dt.getFullYear() === y;
      }).length;

      trendData.push({
        mes: d.toLocaleString('es-ES', { month: 'short' }),
        Leads: leadsMes,
        Trabajos: creadosMes,
        Culminados: cerradosMes
      });
    }

    // --- 8. ALERTAS PRIORITARIAS HOY ---
    const alertasHoy = [];
    if (leadsNuevos.length > 0) {
      alertasHoy.push({
        key: 'leads',
        title: `${leadsNuevos.length} lead${leadsNuevos.length === 1 ? '' : 's'} sin contactar`,
        detail: leadsNuevos.slice(0, 2).map((l) => l.cliente_empresa || l.titulo).join(' · '),
        severity: 'warn',
        path: '/leads'
      });
    }
    if (propEnRevision.length > 0) {
      alertasHoy.push({
        key: 'prop_rev',
        title: `${propEnRevision.length} diseño${propEnRevision.length === 1 ? '' : 's'} esperando aprobación`,
        detail: propEnRevision.slice(0, 2).map((p) => p.cliente_empresa || p.titulo).join(' · '),
        severity: 'warn',
        path: '/propuestas'
      });
    }
    if (propVencidas.length > 0) {
      alertasHoy.push({
        key: 'prop_venc',
        title: `${propVencidas.length} diseño${propVencidas.length === 1 ? '' : 's'} vencido${propVencidas.length === 1 ? '' : 's'}`,
        detail: propVencidas.slice(0, 2).map((p) => p.titulo).join(' · '),
        severity: 'danger',
        path: '/propuestas'
      });
    }
    if (entregasVencidas.length > 0) {
      alertasHoy.push({
        key: 'entregas',
        title: `${entregasVencidas.length} trabajo${entregasVencidas.length === 1 ? '' : 's'} con fecha vencida`,
        detail: entregasVencidas.slice(0, 2).map((p) => p.titulo).join(' · '),
        severity: 'danger',
        path: '/trabajos'
      });
    }
    if (totalMaterialesPorComprar + comprasGeneralesPend.length > 0) {
      alertasHoy.push({
        key: 'compras',
        title: `${totalMaterialesPorComprar + comprasGeneralesPend.length} compra${totalMaterialesPorComprar + comprasGeneralesPend.length === 1 ? '' : 's'} pendiente${totalMaterialesPorComprar + comprasGeneralesPend.length === 1 ? '' : 's'}`,
        detail: `${trabajosConCompras.length} trabajos · ${comprasGeneralesPend.length} Global's`,
        severity: 'neutral',
        path: '/admin'
      });
    }
    if (pendVencidos.length > 0) {
      alertasHoy.push({
        key: 'pend_venc',
        title: `${pendVencidos.length} pendiente${pendVencidos.length === 1 ? '' : 's'} vencido${pendVencidos.length === 1 ? '' : 's'}`,
        detail: pendVencidos.slice(0, 2).map((t) => t.titulo).join(' · '),
        severity: 'danger',
        path: '/pendientes'
      });
    }

    return {
      totalProyectos: validos.length,
      activos,
      completados,
      cancelados,
      archivados,
      entregasVencidas,
      entregasProximas,
      sinMovimiento,
      atrasados,
      trabajosConCompras,
      totalMaterialesPorComprar,
      comprasGeneralesPend,
      presupuestosPorAprobar,
      sinPagoCompleto,
      tasaCierre,
      tasaCancelacion,
      saludOperativa,
      maxSaludCount,
      leads,
      leadsNuevos,
      leadsContactados,
      leadsWhatsapp,
      leadsManuales,
      leadsALev,
      leadsAPend,
      leadsATrabajo,
      leadsConvertidosAny,
      tasaConversionLeads,
      levActivos,
      levDisponibles,
      levEnPropuesta,
      levEnProyecto,
      propActivas,
      propEnRevision,
      propSinAsignar,
      propVencidas,
      propConvertidas,
      propRechazadas,
      tasaConversionDiseno,
      disenadores,
      maxDesignerLoad,
      propPorEstado,
      pendActivos,
      pendCompletados,
      pendVencidos,
      pendPorVencer,
      embudo,
      maxEmbudo,
      trendData,
      alertasHoy
    };
  }, [proyectos, propuestas, leads, levantamientos, pendientes, comprasGenerales, profiles]);

  const handleGenerateAiReport = async () => {
    setIsLoadingAi(true);
    const stuckStr = stats.atrasados
      .slice(0, 6)
      .map((p) => `- ${p.titulo} (${p.vencidoFecha ? 'entrega vencida' : `${p.diasSinMov}d sin movimiento`})`)
      .join('\n');
    const designersStr = stats.disenadores
      .map((d) => `${d.nombre}: ${d.activas} activas${d.vencidas ? ` (${d.vencidas} vencidas)` : ''}`)
      .join(', ');
    const leadsPendingStr = stats.leadsNuevos
      .slice(0, 5)
      .map((l) => `- ${l.cliente_empresa || 'Particular'}: ${l.titulo} (${formatAgeShort(l.created_at)})`)
      .join('\n');

    const summaryPrompt = `Estado actual de Global's:

CAPTACIÓN Y LEADS:
- Total leads: ${stats.leads.length} (${stats.leadsWhatsapp.length} WhatsApp, ${stats.leadsManuales.length} manuales)
- Sin contactar: ${stats.leadsNuevos.length} | Contactados: ${stats.leadsContactados.length}
- Conversión de leads: ${stats.tasaConversionLeads}% (${stats.leadsALev.length} a levantamiento, ${stats.leadsAPend.length} a pendiente, ${stats.leadsATrabajo.length} a trabajo)
- Levantamientos disponibles sin convertir: ${stats.levDisponibles.length} (en diseño: ${stats.levEnPropuesta.length}, en trabajo: ${stats.levEnProyecto.length})
${leadsPendingStr ? `Leads esperando contacto:\n${leadsPendingStr}` : ''}

DISEÑOS Y PROPUESTAS:
- Activas: ${stats.propActivas.length} | Por aprobar: ${stats.propEnRevision.length} | Vencidas: ${stats.propVencidas.length} | Sin asignar: ${stats.propSinAsignar.length}
- Tasa de conversión a trabajo: ${stats.tasaConversionDiseno}% (${stats.propConvertidas.length} aprobadas, ${stats.propRechazadas.length} no aprobadas)
- Carga diseñadores: ${designersStr || 'Sin diseñadores activos'}

TRABAJOS, COMPRAS Y PRESUPUESTOS:
- Trabajos en curso: ${stats.activos.length} | Culminados: ${stats.completados.length} (${stats.tasaCierre}% cierre) | Cancelados: ${stats.cancelados.length}
- Entregas vencidas: ${stats.entregasVencidas.length} | Próximas (<=3d): ${stats.entregasProximas.length} | Sin movimiento (>3d/pausa): ${stats.sinMovimiento.length}
- Compras pendientes: ${stats.totalMaterialesPorComprar} materiales en ${stats.trabajosConCompras.length} trabajos + ${stats.comprasGeneralesPend.length} compras generales de Global's
- Presupuestos por aprobar: ${stats.presupuestosPorAprobar.length} | Instalados sin pago completo: ${stats.sinPagoCompleto.length}
${stuckStr ? `Trabajos críticos:\n${stuckStr}` : ''}

PENDIENTES DEL USUARIO:
- Activos: ${stats.pendActivos.length} | Vencidos: ${stats.pendVencidos.length} | Por vencer (48h): ${stats.pendPorVencer.length} | Completados: ${stats.pendCompletados.length}`;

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
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <TopHeader session={session} currentView="dashboard" />

      <main className={styles.main}>
        <header className={styles.header}>
          <div className={styles.topRow}>
            <h1>Métricas</h1>
            <button
              type="button"
              className={styles.aiBtn}
              onClick={handleGenerateAiReport}
              disabled={isLoadingAi}
            >
              <Sparkles size={15} className={isLoadingAi ? styles.pulse : ''} />
              <span>{isLoadingAi ? 'Analizando...' : 'Análisis IA'}</span>
            </button>
          </div>

          <nav className={styles.tabs} aria-label="Secciones de métricas">
            {[
              { key: 'resumen', label: 'Resumen' },
              { key: 'comercial', label: 'Comercial y Leads', count: stats.leadsNuevos.length },
              { key: 'disenos', label: 'Diseños', count: stats.propEnRevision.length },
              { key: 'trabajos', label: 'Trabajos', count: stats.atrasados.length }
            ].map((t) => (
              <button
                key={t.key}
                type="button"
                className={`${styles.tab} ${activeTab === t.key ? styles.activeTab : ''}`}
                onClick={() => setActiveTab(t.key)}
              >
                {t.label}
                {t.count > 0 && <span className={styles.tabCount}>{t.count}</span>}
              </button>
            ))}
          </nav>
        </header>

        {aiResponse && (
          <section className={styles.aiPanel}>
            <div className={styles.aiPanelHead}>
              <h2>
                <Sparkles size={15} />
                <span>Diagnóstico Ejecutivo IA</span>
              </h2>
              <button type="button" onClick={() => setAiResponse(null)} aria-label="Cerrar">
                <X size={16} />
              </button>
            </div>
            <div className={styles.aiMarkdown}>
              <ReactMarkdown>{aiResponse}</ReactMarkdown>
            </div>
          </section>
        )}

        {/* TAB 1: RESUMEN EJECUTIVO */}
        {activeTab === 'resumen' && (
          <>
            <section className={styles.kpiGrid}>
              <button type="button" className={styles.kpiItem} onClick={() => navigate('/leads')}>
                <span className={styles.kpiLabel}>Leads sin contactar</span>
                <strong className={`${styles.kpiValue} ${stats.leadsNuevos.length > 0 ? styles.accentWarn : ''}`}>
                  {stats.leadsNuevos.length}
                </strong>
                <span className={styles.kpiSub}>
                  {stats.tasaConversionLeads}% convertidos · {stats.leads.length} total
                </span>
              </button>

              <button type="button" className={styles.kpiItem} onClick={() => navigate('/propuestas')}>
                <span className={styles.kpiLabel}>Diseños activos</span>
                <strong className={styles.kpiValue}>{stats.propActivas.length}</strong>
                <span className={styles.kpiSub}>
                  {stats.propEnRevision.length} por aprobar · {stats.tasaConversionDiseno}% cierre
                </span>
              </button>

              <button type="button" className={styles.kpiItem} onClick={() => navigate('/trabajos')}>
                <span className={styles.kpiLabel}>Trabajos en curso</span>
                <strong className={styles.kpiValue}>{stats.activos.length}</strong>
                <span className={styles.kpiSub}>
                  {stats.atrasados.length} atrasados · {stats.completados.length} culminados
                </span>
              </button>

              <button type="button" className={styles.kpiItem} onClick={() => navigate('/pendientes')}>
                <span className={styles.kpiLabel}>Pendientes activos</span>
                <strong className={`${styles.kpiValue} ${stats.pendVencidos.length > 0 ? styles.accentDanger : ''}`}>
                  {stats.pendActivos.length}
                </strong>
                <span className={styles.kpiSub}>
                  {stats.pendVencidos.length} vencidos · {stats.pendPorVencer.length} por vencer
                </span>
              </button>
            </section>

            <section className={styles.surface}>
              <div className={styles.surfaceHead}>
                <h2>Embudo del negocio</h2>
                <span>Flujo comercial y operativo</span>
              </div>
              <div className={styles.barList}>
                {stats.embudo.map((step) => {
                  const pct = Math.max(step.count > 0 ? 6 : 0, Math.round((step.count / stats.maxEmbudo) * 100));
                  return (
                    <button
                      type="button"
                      key={step.label}
                      className={styles.barRowBtn}
                      onClick={() => navigate(step.path)}
                    >
                      <div className={styles.barLabelRow}>
                        <span>{step.label}</span>
                        <strong>{step.count}</strong>
                      </div>
                      <div className={styles.barTrack}>
                        <div className={styles.barFill} style={{ width: `${pct}%`, background: step.color }} />
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            <div className={styles.twoCol}>
              <section className={styles.surface}>
                <div className={styles.surfaceHead}>
                  <h2>Ritmo mensual</h2>
                  <span>Últimos 6 meses</span>
                </div>
                <ResponsiveContainer width="100%" height={230}>
                  <LineChart data={stats.trendData} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eceff3" />
                    <XAxis dataKey="mes" axisLine={false} tickLine={false} fontSize={12} />
                    <YAxis axisLine={false} tickLine={false} allowDecimals={false} fontSize={12} />
                    <RechartsTooltip />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Line type="monotone" dataKey="Leads" stroke="#0EA5E9" strokeWidth={2.2} dot={{ r: 3 }} />
                    <Line type="monotone" dataKey="Trabajos" stroke="#F29718" strokeWidth={2.2} dot={{ r: 3 }} />
                    <Line type="monotone" dataKey="Culminados" stroke="#1E874B" strokeWidth={2.2} dot={{ r: 3 }} />
                  </LineChart>
                </ResponsiveContainer>
              </section>

              <section className={styles.surface}>
                <div className={styles.surfaceHead}>
                  <h2>Requiere atención hoy</h2>
                  <span>{stats.alertasHoy.length} focos</span>
                </div>
                {stats.alertasHoy.length === 0 ? (
                  <p className={styles.emptyHint}>Todo al día. Sin bloqueos urgentes.</p>
                ) : (
                  <div className={styles.listRows}>
                    {stats.alertasHoy.map((a) => (
                      <button
                        type="button"
                        key={a.key}
                        className={styles.actionRow}
                        onClick={() => navigate(a.path)}
                      >
                        <div className={styles.rowText}>
                          <strong className={a.severity === 'danger' ? styles.accentDanger : a.severity === 'warn' ? styles.accentWarn : ''}>
                            {a.title}
                          </strong>
                          {a.detail && <span>{a.detail}</span>}
                        </div>
                        <ArrowUpRight size={15} className={styles.rowArrow} />
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </>
        )}

        {/* TAB 2: COMERCIAL Y LEADS */}
        {activeTab === 'comercial' && (
          <>
            <section className={styles.kpiGrid}>
              <div className={styles.kpiItemStatic}>
                <span className={styles.kpiLabel}>Leads totales</span>
                <strong className={styles.kpiValue}>{stats.leads.length}</strong>
                <span className={styles.kpiSub}>
                  {stats.leadsWhatsapp.length} WhatsApp · {stats.leadsManuales.length} manuales
                </span>
              </div>

              <div className={styles.kpiItemStatic}>
                <span className={styles.kpiLabel}>Sin contactar</span>
                <strong className={`${styles.kpiValue} ${stats.leadsNuevos.length > 0 ? styles.accentWarn : ''}`}>
                  {stats.leadsNuevos.length}
                </strong>
                <span className={styles.kpiSub}>{stats.leadsContactados.length} contactados</span>
              </div>

              <div className={styles.kpiItemStatic}>
                <span className={styles.kpiLabel}>Tasa de conversión</span>
                <strong className={`${styles.kpiValue} ${styles.accentSuccess}`}>
                  {stats.tasaConversionLeads}%
                </strong>
                <span className={styles.kpiSub}>{stats.leadsConvertidosAny.length} gestionados</span>
              </div>

              <div className={styles.kpiItemStatic}>
                <span className={styles.kpiLabel}>Levantamientos</span>
                <strong className={styles.kpiValue}>{stats.levDisponibles.length}</strong>
                <span className={styles.kpiSub}>
                  {stats.levEnPropuesta.length} en diseño · {stats.levEnProyecto.length} en trabajo
                </span>
              </div>
            </section>

            <div className={styles.twoCol}>
              <section className={styles.surface}>
                <div className={styles.surfaceHead}>
                  <h2>Destino de Leads</h2>
                  <button type="button" className={styles.textLink} onClick={() => navigate('/leads')}>
                    Abrir Leads <ArrowUpRight size={14} />
                  </button>
                </div>

                {stats.leads.length === 0 ? (
                  <p className={styles.emptyHint}>Aún no hay leads registrados.</p>
                ) : (
                  <div className={styles.barList}>
                    {[
                      { label: 'Contactados', count: stats.leadsContactados.length, color: '#1E874B' },
                      { label: 'Enviados a Levantamiento', count: stats.leadsALev.length, color: '#6366F1' },
                      { label: 'Convertidos en Pendiente', count: stats.leadsAPend.length, color: '#0EA5E9' },
                      { label: 'Convertidos en Trabajo', count: stats.leadsATrabajo.length, color: '#F29718' }
                    ].map((row) => {
                      const pct = Math.round((row.count / Math.max(1, stats.leads.length)) * 100);
                      return (
                        <div key={row.label} className={styles.barRow}>
                          <div className={styles.barLabelRow}>
                            <span>{row.label}</span>
                            <strong>{row.count} · {pct}%</strong>
                          </div>
                          <div className={styles.barTrack}>
                            <div className={styles.barFill} style={{ width: `${pct}%`, background: row.color }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className={styles.surface}>
                <div className={styles.surfaceHead}>
                  <h2>Leads esperando contacto</h2>
                  <span>{stats.leadsNuevos.length}</span>
                </div>

                {stats.leadsNuevos.length === 0 ? (
                  <p className={styles.emptyHint}>Todos los leads están contactados.</p>
                ) : (
                  <div className={styles.listRows}>
                    {stats.leadsNuevos.slice(0, 6).map((lead) => (
                      <button
                        type="button"
                        key={lead.id}
                        className={styles.actionRow}
                        onClick={() => navigate('/leads')}
                      >
                        <div className={styles.rowText}>
                          <strong>{lead.titulo}</strong>
                          <span>
                            {[lead.cliente_empresa, lead.cliente_nombre, lead.cliente_telefono]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </div>
                        <span className={styles.rowMetric}>{formatAgeShort(lead.created_at)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </>
        )}

        {/* TAB 3: DISEÑOS */}
        {activeTab === 'disenos' && (
          <>
            <section className={styles.kpiGrid}>
              <div className={styles.kpiItemStatic}>
                <span className={styles.kpiLabel}>En curso</span>
                <strong className={styles.kpiValue}>{stats.propActivas.length}</strong>
                <span className={styles.kpiSub}>{propuestas.length} histórico</span>
              </div>

              <div className={styles.kpiItemStatic}>
                <span className={styles.kpiLabel}>Por aprobar</span>
                <strong className={`${styles.kpiValue} ${stats.propEnRevision.length > 0 ? styles.accentWarn : ''}`}>
                  {stats.propEnRevision.length}
                </strong>
                <span className={styles.kpiSub}>{stats.propVencidas.length} vencidas</span>
              </div>

              <div className={styles.kpiItemStatic}>
                <span className={styles.kpiLabel}>Conversión a trabajo</span>
                <strong className={`${styles.kpiValue} ${styles.accentSuccess}`}>
                  {stats.tasaConversionDiseno}%
                </strong>
                <span className={styles.kpiSub}>
                  {stats.propConvertidas.length} aprobados · {stats.propRechazadas.length} no aprobados
                </span>
              </div>

              <div className={styles.kpiItemStatic}>
                <span className={styles.kpiLabel}>Sin asignar</span>
                <strong className={styles.kpiValue}>{stats.propSinAsignar.length}</strong>
                <span className={styles.kpiSub}>{stats.disenadores.length} diseñadores activos</span>
              </div>
            </section>

            <DesignerGoalsCard />

            <div className={styles.twoCol}>
              <section className={styles.surface}>
                <div className={styles.surfaceHead}>
                  <h2>Carga por diseñador</h2>
                  <button type="button" className={styles.textLink} onClick={() => navigate('/propuestas')}>
                    Ir a diseños <ArrowUpRight size={14} />
                  </button>
                </div>

                {stats.disenadores.length === 0 ? (
                  <p className={styles.emptyHint}>Sin diseñadores activos registrados.</p>
                ) : (
                  <div className={styles.barList}>
                    {stats.disenadores.map((d) => {
                      const pct = Math.round((d.activas / stats.maxDesignerLoad) * 100);
                      return (
                        <div key={d.id} className={styles.barRow}>
                          <div className={styles.barLabelRow}>
                            <span>{d.nombre}</span>
                            <span className={styles.barMetaInline}>
                              {d.vencidas > 0 && (
                                <strong className={styles.accentDanger}>{d.vencidas} venc.</strong>
                              )}
                              <strong>{d.activas === 0 ? 'Libre' : `${d.activas} act.`}</strong>
                            </span>
                          </div>
                          <div className={styles.barTrack}>
                            <div
                              className={styles.barFill}
                              style={{
                                width: `${d.activas === 0 ? 4 : pct}%`,
                                background: d.vencidas > 0 ? '#D64545' : d.activas === 0 ? '#1E874B' : '#F29718'
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className={styles.surface}>
                <div className={styles.surfaceHead}>
                  <h2>Distribución de diseños</h2>
                  <span>{propuestas.length} total</span>
                </div>

                {stats.propPorEstado.length === 0 ? (
                  <p className={styles.emptyHint}>Sin propuestas registradas.</p>
                ) : (
                  <div className={styles.barList}>
                    {stats.propPorEstado.map((item) => {
                      const pct = propuestas.length > 0 ? Math.round((item.count / propuestas.length) * 100) : 0;
                      return (
                        <div key={item.key} className={styles.barRow}>
                          <div className={styles.barLabelRow}>
                            <span>{item.label}</span>
                            <strong>{item.count}</strong>
                          </div>
                          <div className={styles.barTrack}>
                            <div className={styles.barFill} style={{ width: `${pct}%`, background: item.color }} />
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

        {/* TAB 4: TRABAJOS Y COMPRAS */}
        {activeTab === 'trabajos' && (
          <>
            <section className={styles.kpiGrid}>
              <div className={styles.kpiItemStatic}>
                <span className={styles.kpiLabel}>Trabajos en curso</span>
                <strong className={styles.kpiValue}>{stats.activos.length}</strong>
                <span className={styles.kpiSub}>{stats.entregasProximas.length} vencen en ≤3d</span>
              </div>

              <div className={styles.kpiItemStatic}>
                <span className={styles.kpiLabel}>Atrasados / Vencidos</span>
                <strong className={`${styles.kpiValue} ${stats.atrasados.length > 0 ? styles.accentDanger : ''}`}>
                  {stats.atrasados.length}
                </strong>
                <span className={styles.kpiSub}>
                  {stats.entregasVencidas.length} vencidos · {stats.sinMovimiento.length} +3d sin mov.
                </span>
              </div>

              <div className={styles.kpiItemStatic}>
                <span className={styles.kpiLabel}>Culminados</span>
                <strong className={`${styles.kpiValue} ${styles.accentSuccess}`}>
                  {stats.completados.length}
                </strong>
                <span className={styles.kpiSub}>{stats.tasaCierre}% tasa de cierre</span>
              </div>

              <div className={styles.kpiItemStatic}>
                <span className={styles.kpiLabel}>Compras pendientes</span>
                <strong className={styles.kpiValue}>
                  {stats.totalMaterialesPorComprar + stats.comprasGeneralesPend.length}
                </strong>
                <span className={styles.kpiSub}>
                  {stats.totalMaterialesPorComprar} trabajos · {stats.comprasGeneralesPend.length} Global&apos;s
                </span>
              </div>
            </section>

            <div className={styles.twoCol}>
              <section className={styles.surface}>
                <div className={styles.surfaceHead}>
                  <h2>Salud operativa</h2>
                  <span>{stats.activos.length} activos</span>
                </div>

                {stats.saludOperativa.length === 0 ? (
                  <p className={styles.emptyHint}>Sin bloqueos operativos en trabajos activos.</p>
                ) : (
                  <div className={styles.barList}>
                    {stats.saludOperativa.map((item) => {
                      const pct = Math.round((item.count / stats.maxSaludCount) * 100);
                      return (
                        <div key={item.label} className={styles.barRow}>
                          <div className={styles.barLabelRow}>
                            <span>{item.label}</span>
                            <strong>{item.count}</strong>
                          </div>
                          <div className={styles.barTrack}>
                            <div className={styles.barFill} style={{ width: `${pct}%`, background: item.color }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className={styles.surface}>
                <div className={styles.surfaceHead}>
                  <h2>Trabajos que requieren atención</h2>
                  <button type="button" className={styles.textLink} onClick={() => navigate('/trabajos')}>
                    Ver trabajos <ArrowUpRight size={14} />
                  </button>
                </div>

                {stats.atrasados.length === 0 ? (
                  <p className={styles.emptyHint}>Sin trabajos atrasados.</p>
                ) : (
                  <div className={styles.listRows}>
                    {stats.atrasados.slice(0, 6).map((p) => (
                      <button
                        type="button"
                        key={p.id}
                        className={styles.actionRow}
                        onClick={() => navigate('/trabajos')}
                      >
                        <div className={styles.rowText}>
                          <strong>{p.titulo}</strong>
                          <span>
                            {p.estado}
                            {p.cliente_empresa ? ` · ${p.cliente_empresa}` : ''}
                          </span>
                        </div>
                        <span className={`${styles.rowMetric} ${p.vencidoFecha ? styles.accentDanger : styles.accentWarn}`}>
                          {p.vencidoFecha ? 'Vencido' : `${p.diasSinMov}d`}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </div>

            <footer className={styles.footerSummary}>
              <span>Histórico total: <strong>{stats.totalProyectos}</strong></span>
              <span>Archivados: <strong>{stats.archivados.length}</strong></span>
              <span>Cancelados: <strong>{stats.cancelados.length}</strong> ({stats.tasaCancelacion}%)</span>
              <span>Presupuestos por aprobar: <strong>{stats.presupuestosPorAprobar.length}</strong></span>
            </footer>
          </>
        )}
      </main>
    </div>
  );
}
