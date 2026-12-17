import { useState, useEffect, useMemo } from 'react';
import { Sparkles, X, Eye } from 'lucide-react';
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
import { isMaster as isMasterRole, canAccessTrabajos } from '../../config/roles';
import TopHeader from '../TopHeader/TopHeader';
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

const PERIOD_OPTIONS = [
  { id: '30d', label: 'Últimos 30 días' },
  { id: '90d', label: '90 días' },
  { id: 'all', label: 'Todo' }
];

const DAY_MS = 86400000;

function norm(str) {
  return String(str || '').toLowerCase().trim();
}

function parseMs(dateStr) {
  if (!dateStr) return null;
  const ms = new Date(dateStr).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function getPeriodStartMs(periodId, nowMs) {
  if (periodId === 'all') return null;
  if (periodId === '30d') return nowMs - 30 * DAY_MS;
  if (periodId === '90d') return nowMs - 90 * DAY_MS;
  const d = new Date(nowMs);
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}

function inPeriod(dateStr, startMs) {
  if (startMs === null) return true;
  const ms = parseMs(dateStr);
  return ms !== null && ms >= startMs;
}

function daysBetween(startStr, endStr) {
  const s = parseMs(startStr);
  const e = parseMs(endStr);
  if (s === null || e === null || e < s) return null;
  return (e - s) / DAY_MS;
}

function pct(part, total) {
  if (!total || total <= 0) return 0;
  return Math.round((part / total) * 100);
}

function formatDays(avg) {
  if (avg === null || Number.isNaN(avg)) return '—';
  if (avg < 1) return '<1d';
  return `${avg < 10 ? avg.toFixed(1) : Math.round(avg)}d`;
}

function formatShortDateVE(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString('es-VE', {
      day: 'numeric',
      month: 'short',
      timeZone: 'America/Caracas'
    });
  } catch {
    return '';
  }
}

function formatDateTimeVE(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('es-VE', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'America/Caracas'
    });
  } catch {
    return '';
  }
}

export default function Dashboard() {
  const { profile } = useAuth();
  const [proyectos, setProyectos] = useState([]);
  const [propuestas, setPropuestas] = useState([]);
  const [leads, setLeads] = useState([]);
  const [levantamientos, setLevantamientos] = useState([]);
  const [comprasGenerales, setComprasGenerales] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [loading, setLoading] = useState(true);

  const [period, setPeriod] = useState('30d');
  const [nowMs] = useState(() => Date.now());
  const [reportsByPeriod, setReportsByPeriod] = useState({});
  const [openAiPanel, setOpenAiPanel] = useState(false);
  const [aiError, setAiError] = useState('');
  const [isLoadingAi, setIsLoadingAi] = useState(false);

  const isMasterUser = isMasterRole(profile?.rol);
  const showTrabajos = canAccessTrabajos(profile?.rol);

  useEffect(() => {
    let mounted = true;

    async function fetchAll() {
      try {
        const [proyRes, propRes, leadsRes, levRes, comprasRes, profRes, cooCacheRes] = await Promise.all([
          supabase.from('proyectos').select('*'),
          supabase.from('propuestas_diseno').select('*'),
          supabase.from('leads').select('*').order('created_at', { ascending: false }),
          supabase.from('levantamientos').select('*').order('created_at', { ascending: false }),
          supabase.from('compras_generales').select('id, nombre, comprado, created_at'),
          supabase.from('profiles').select('id, nombre, rol, cargo, activo').eq('activo', true),
          apiFetch('/api/ai/coo-report').catch(() => null)
        ]);

        if (!mounted) return;
        if (!proyRes.error && proyRes.data) setProyectos(proyRes.data);
        if (!propRes.error && propRes.data) setPropuestas(propRes.data);
        if (!leadsRes.error && leadsRes.data) setLeads(leadsRes.data);
        if (!levRes.error && levRes.data) setLevantamientos(levRes.data);
        if (!comprasRes.error && comprasRes.data) setComprasGenerales(comprasRes.data);
        if (!profRes.error && profRes.data) setProfiles(profRes.data);
        if (cooCacheRes?.periods) setReportsByPeriod(cooCacheRes.periods);
      } finally {
        if (mounted) setLoading(false);
      }
    }

    fetchAll();
    return () => { mounted = false; };
  }, []);

  const stats = useMemo(() => {
    const startMs = getPeriodStartMs(period, nowMs);
    const nowDate = new Date(nowMs);
    const currentMonth = nowDate.getMonth();
    const currentYear = nowDate.getFullYear();

    // --- BASE DE DATOS FILTRADA POR PERÍODO (para métricas analíticas coherentes) ---
    const validProyectosAll = proyectos.filter((p) => !/ocult/i.test(String(p.estado || '')));
    const leadsP = leads.filter((l) => inPeriod(l.created_at, startMs));
    const levP = levantamientos.filter((l) => l.estado !== 'archivado' && inPeriod(l.created_at, startMs));
    const propP = propuestas.filter((p) => inPeriod(p.created_at, startMs));
    const proyP = validProyectosAll.filter((p) => inPeriod(p.fecha_creacion || p.created_at, startMs));

    // --- 1. CONVERSIÓN COMERCIAL (LEADS DEL PERÍODO) ---
    const leadsWhatsappP = leadsP.filter((l) => (l.fuente || 'whatsapp') === 'whatsapp');
    const leadsManualesP = leadsP.filter((l) => l.fuente === 'manual');
    const leadsAvanzadosP = leadsP.filter((l) => Boolean(l.levantamiento_id || l.proyecto_id));
    const leadsATrabajoP = leadsP.filter((l) => Boolean(l.proyecto_id));
    const tasaConversionLeads = pct(leadsAvanzadosP.length, leadsP.length);
    const tasaLeadsATrabajo = pct(leadsATrabajoP.length, leadsP.length);

    // --- 2. CONVERSIÓN Y RITMO DE DISEÑO (PERÍODO) ---
    const propAprobadasP = propP.filter((p) =>
      ['aprobado_interno', 'presentado_cliente', 'convertido_proyecto'].includes(p.estado)
    );
    const propEnProduccionP = propP.filter((p) => p.estado === 'convertido_proyecto');
    const propRechazadasP = propP.filter((p) => p.estado === 'rechazado_cliente');
    const propDecididasP = propAprobadasP.length + propRechazadasP.length;
    const tasaAprobacionDiseno = pct(propAprobadasP.length, propDecididasP);

    const designCycleDays = propP
      .filter((p) => ['aprobado_interno', 'presentado_cliente', 'convertido_proyecto'].includes(p.estado))
      .map((p) => daysBetween(p.created_at, p.updated_at))
      .filter((d) => d !== null);
    const avgDesignDays =
      designCycleDays.length > 0
        ? designCycleDays.reduce((a, b) => a + b, 0) / designCycleDays.length
        : null;

    // --- 3. TRABAJOS: EJECUCIÓN, PUNTUALIDAD Y COBRANZA (PERÍODO) ---
    const proyCulminadosP = validProyectosAll.filter(
      (p) => CLOSED_STATES.has(norm(p.estado)) && inPeriod(p.fecha_ultima_actualizacion || p.fecha_creacion, startMs)
    );
    const proyCanceladosP = proyP.filter((p) => norm(p.estado).includes('cancelado'));
    const tasaCierreP = pct(proyCulminadosP.length, proyP.length);
    const tasaCancelacionP = pct(proyCanceladosP.length, proyP.length);

    const cycleDaysList = proyCulminadosP
      .map((p) => daysBetween(p.fecha_creacion || p.created_at, p.fecha_ultima_actualizacion))
      .filter((d) => d !== null);
    const avgJobDays =
      cycleDaysList.length > 0
        ? cycleDaysList.reduce((a, b) => a + b, 0) / cycleDaysList.length
        : null;

    // Puntualidad: trabajos culminados del período con fecha_entrega definida
    const culminadosConFecha = proyCulminadosP.filter((p) => parseMs(p.fecha_entrega) !== null);
    const culminadosATiempo = culminadosConFecha.filter((p) => {
      const entrega = parseMs(p.fecha_entrega);
      const cierre = parseMs(p.fecha_ultima_actualizacion);
      return entrega !== null && cierre !== null && cierre <= entrega + DAY_MS;
    });
    const tasaPuntualidad =
      culminadosConFecha.length > 0 ? pct(culminadosATiempo.length, culminadosConFecha.length) : null;

    // Cobranza: trabajos culminados o marcados como instalados en el período
    const cobrablesP = validProyectosAll.filter((p) => {
      const esCerradoOInstalado = CLOSED_STATES.has(norm(p.estado)) || Boolean(p.instalado);
      if (!esCerradoOInstalado) return false;
      return inPeriod(p.fecha_ultima_actualizacion || p.fecha_creacion, startMs);
    });
    const pagadosP = cobrablesP.filter((p) => Boolean(p.pagado_completo));
    const porCobrarP = cobrablesP.filter((p) => !p.pagado_completo);
    const tasaCobranza = pct(pagadosP.length, cobrablesP.length);

    // --- 4. EMBUDO DEL PERÍODO (coherente en el mismo rango de tiempo) ---
    const embudo = showTrabajos
      ? [
          { label: 'Leads recibidos', count: leadsP.length, color: '#0EA5E9' },
          { label: 'Levantamientos', count: levP.length, color: '#6366F1' },
          { label: 'Diseños solicitados', count: propP.length, color: '#F29718' },
          { label: 'Trabajos creados', count: proyP.length, color: '#D97706' },
          { label: 'Culminados', count: proyCulminadosP.length, color: '#1E874B' },
          { label: 'Pagados completos', count: pagadosP.length, color: '#0F766E' }
        ]
      : [
          { label: 'Leads recibidos', count: leadsP.length, color: '#0EA5E9' },
          { label: 'Levantamientos', count: levP.length, color: '#6366F1' },
          { label: 'Diseños solicitados', count: propP.length, color: '#F29718' },
          { label: 'Diseños aprobados', count: propAprobadasP.length, color: '#1E874B' }
        ];
    const maxEmbudo = Math.max(1, ...embudo.map((e) => e.count));

    // --- 5. FRICCIÓN OPERATIVA ACTUAL (estado en vivo hoy, dónde se frena el negocio) ---
    const activosHoy = validProyectosAll.filter((p) => !INACTIVE_STATES.has(norm(p.estado)));
    const entregasVencidasHoy = activosHoy.filter((p) => {
      const ms = parseMs(p.fecha_entrega);
      return ms !== null && ms < nowMs;
    });
    const sinMovimientoHoy = activosHoy.filter((p) => {
      const entregaMs = parseMs(p.fecha_entrega);
      if (entregaMs !== null && entregaMs < nowMs) return false;
      const lastMs = parseMs(p.fecha_ultima_actualizacion || p.fecha_creacion);
      if (lastMs === null) return false;
      return (nowMs - lastMs) / DAY_MS >= 4;
    });
    const trabajosSinMaterialesHoy = activosHoy.filter(
      (p) => Array.isArray(p.materiales) && p.materiales.some((m) => !m.comprado)
    );
    const materialesPendCount = trabajosSinMaterialesHoy.reduce(
      (acc, p) => acc + (p.materiales?.filter((m) => !m.comprado).length || 0),
      0
    );
    const comprasGlobalsPend = comprasGenerales.filter((c) => !c.comprado).length;

    const terminadosSinCobroHoy = validProyectosAll.filter(
      (p) => (CLOSED_STATES.has(norm(p.estado)) || Boolean(p.instalado)) && !p.pagado_completo
    );

    const propActivasHoy = propuestas.filter(
      (p) => !['convertido_proyecto', 'rechazado_cliente'].includes(p.estado)
    );
    const propVencidasHoy = propActivasHoy.filter((p) => {
      if (['aprobado_interno', 'presentado_cliente'].includes(p.estado)) return false;
      const ms = parseMs(p.fecha_limite);
      return ms !== null && ms < nowMs;
    });
    const propCambiosHoy = propActivasHoy.filter((p) => p.estado === 'cambios_solicitados');
    const propEnRevisionHoy = propActivasHoy.filter((p) => p.estado === 'en_revision');

    const leadsSinContactar24h = leads.filter((l) => {
      if (l.estado === 'contactado') return false;
      const ms = parseMs(l.created_at);
      return ms !== null && nowMs - ms >= DAY_MS;
    });
    const leadsSinContactarTotal = leads.filter((l) => l.estado !== 'contactado').length;

    const levSinConvertir = levantamientos.filter(
      (l) => l.estado !== 'archivado' && !l.proyecto_id && (l.estado === 'pendiente' || !l.estado)
    ).length;

    const friccion = (showTrabajos
      ? [
          {
            label: 'Trabajos con entrega vencida',
            count: entregasVencidasHoy.length,
            detail: `de ${activosHoy.length} en curso`,
            tone: 'danger'
          },
          {
            label: 'Culminados o instalados por cobrar',
            count: terminadosSinCobroHoy.length,
            detail: 'sin pago completo',
            tone: 'warn'
          },
          {
            label: 'Trabajos frenados (+4 días sin avance)',
            count: sinMovimientoHoy.length,
            detail: 'revisar bloqueo',
            tone: 'warn'
          },
          {
            label: 'Trabajos esperando compra de materiales',
            count: trabajosSinMaterialesHoy.length,
            detail: `${materialesPendCount} ítems · ${comprasGlobalsPend} Global's`,
            tone: 'warn'
          },
          {
            label: 'Diseños vencidos o con cambios',
            count: propVencidasHoy.length + propCambiosHoy.length,
            detail: `${propVencidasHoy.length} vencidos · ${propCambiosHoy.length} en cambios`,
            tone: propVencidasHoy.length > 0 ? 'danger' : 'warn'
          },
          {
            label: 'Leads sin contactar (+24h)',
            count: leadsSinContactar24h.length,
            detail: `${leadsSinContactarTotal} sin contactar en total`,
            tone: 'danger'
          }
        ]
      : [
          {
            label: 'Diseños vencidos o con cambios',
            count: propVencidasHoy.length + propCambiosHoy.length,
            detail: `${propVencidasHoy.length} vencidos · ${propCambiosHoy.length} en cambios`,
            tone: propVencidasHoy.length > 0 ? 'danger' : 'warn'
          },
          {
            label: 'Leads sin contactar (+24h)',
            count: leadsSinContactar24h.length,
            detail: `${leadsSinContactarTotal} sin contactar en total`,
            tone: 'danger'
          },
          {
            label: "Compras pendientes Global's",
            count: comprasGlobalsPend,
            detail: 'en lista de compras',
            tone: 'warn'
          }
        ]
    ).filter((item) => item.count > 0);

    // --- 6. RENDIMIENTO POR DISEÑADOR (PERÍODO + CARGA ACTUAL) ---
    const disenadores = profiles
      .filter(
        (u) =>
          u.rol === 'disenador' ||
          u.rol === 'lider_creativo' ||
          norm(u.cargo).includes('diseñ') ||
          norm(u.cargo).includes('disen') ||
          norm(u.cargo).includes('creativo')
      )
      .map((d) => {
        const delPeriodo = propP.filter((p) => p.disenador_id === d.id);
        const aprobadas = delPeriodo.filter((p) =>
          ['aprobado_interno', 'presentado_cliente', 'convertido_proyecto'].includes(p.estado)
        ).length;
        const rechazadas = delPeriodo.filter((p) => p.estado === 'rechazado_cliente').length;
        const activas = propActivasHoy.filter((p) => p.disenador_id === d.id).length;
        const vencidas = propVencidasHoy.filter((p) => p.disenador_id === d.id).length;
        const cambios = propCambiosHoy.filter((p) => p.disenador_id === d.id).length;
        const decididas = aprobadas + rechazadas;
        return {
          id: d.id,
          nombre: d.nombre,
          aprobadas,
          totalPeriodo: delPeriodo.length,
          activas,
          vencidas,
          cambios,
          tasaAprobacion: decididas > 0 ? pct(aprobadas, decididas) : null
        };
      })
      .sort((a, b) => b.aprobadas - a.aprobadas || b.activas - a.activas || a.nombre.localeCompare(b.nombre));

    // --- 7. EVOLUCIÓN MENSUAL (6 MESES) ---
    const trendData = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(currentYear, currentMonth - i, 1);
      const m = d.getMonth();
      const y = d.getFullYear();

      const leadsMes = leads.filter((l) => {
        const ms = parseMs(l.created_at);
        if (ms === null) return false;
        const dt = new Date(ms);
        return dt.getMonth() === m && dt.getFullYear() === y;
      }).length;

      const creadosMes = validProyectosAll.filter((p) => {
        const ms = parseMs(p.fecha_creacion || p.created_at);
        if (ms === null) return false;
        const dt = new Date(ms);
        return dt.getMonth() === m && dt.getFullYear() === y;
      }).length;

      const cerradosMes = validProyectosAll.filter((p) => {
        if (!CLOSED_STATES.has(norm(p.estado))) return false;
        const ms = parseMs(p.fecha_ultima_actualizacion || p.fecha_creacion);
        if (ms === null) return false;
        const dt = new Date(ms);
        return dt.getMonth() === m && dt.getFullYear() === y;
      }).length;

      const disenosMes = propuestas.filter((p) => {
        const ms = parseMs(p.created_at);
        if (ms === null) return false;
        const dt = new Date(ms);
        return dt.getMonth() === m && dt.getFullYear() === y;
      }).length;

      const disenosAprobMes = propuestas.filter((p) => {
        if (!['aprobado_interno', 'presentado_cliente', 'convertido_proyecto'].includes(p.estado)) return false;
        const ms = parseMs(p.updated_at || p.created_at);
        if (ms === null) return false;
        const dt = new Date(ms);
        return dt.getMonth() === m && dt.getFullYear() === y;
      }).length;

      trendData.push({
        mes: d.toLocaleString('es-ES', { month: 'short' }),
        Leads: leadsMes,
        Trabajos: creadosMes,
        Culminados: cerradosMes,
        Diseños: disenosMes,
        Aprobados: disenosAprobMes
      });
    }

    const avgMensualLeads = Math.round(trendData.reduce((s, r) => s + r.Leads, 0) / trendData.length);
    const avgMensualTrabajos = Math.round(trendData.reduce((s, r) => s + r.Trabajos, 0) / trendData.length);
    const avgMensualCulminados = Math.round(trendData.reduce((s, r) => s + r.Culminados, 0) / trendData.length);
    const avgMensualDisenos = Math.round(trendData.reduce((s, r) => s + r.Diseños, 0) / trendData.length);

    return {
      levCount: levP.length,
      propActivasHoyCount: propActivasHoy.length,
      avgMensualDisenos,
      leadsCount: leadsP.length,
      leadsWhatsappCount: leadsWhatsappP.length,
      leadsManualesCount: leadsManualesP.length,
      leadsAvanzadosCount: leadsAvanzadosP.length,
      leadsATrabajoCount: leadsATrabajoP.length,
      tasaConversionLeads,
      tasaLeadsATrabajo,
      propCount: propP.length,
      propAprobadasCount: propAprobadasP.length,
      propEnProduccionCount: propEnProduccionP.length,
      propRechazadasCount: propRechazadasP.length,
      tasaAprobacionDiseno,
      avgDesignDays,
      proyCount: proyP.length,
      proyCulminadosCount: proyCulminadosP.length,
      proyCanceladosCount: proyCanceladosP.length,
      tasaCierreP,
      tasaCancelacionP,
      avgJobDays,
      tasaPuntualidad,
      culminadosConFechaCount: culminadosConFecha.length,
      cobrablesCount: cobrablesP.length,
      pagadosCount: pagadosP.length,
      porCobrarCount: porCobrarP.length,
      tasaCobranza,
      embudo,
      maxEmbudo,
      friccion,
      activosHoyCount: activosHoy.length,
      entregasVencidasHoyCount: entregasVencidasHoy.length,
      sinMovimientoHoyCount: sinMovimientoHoy.length,
      terminadosSinCobroHoyCount: terminadosSinCobroHoy.length,
      materialesPendCount,
      comprasGlobalsPend,
      propEnRevisionHoyCount: propEnRevisionHoy.length,
      propVencidasHoyCount: propVencidasHoy.length,
      leadsSinContactar24hCount: leadsSinContactar24h.length,
      levSinConvertir,
      disenadores,
      trendData,
      avgMensualLeads,
      avgMensualTrabajos,
      avgMensualCulminados
    };
  }, [proyectos, propuestas, leads, levantamientos, comprasGenerales, profiles, period, nowMs, showTrabajos]);

  const periodLabel = PERIOD_OPTIONS.find((p) => p.id === period)?.label || 'Últimos 30 días';
  const currentReport = reportsByPeriod[period] || null;
  const isCooldownLocked = Boolean(!isMasterUser && currentReport?.has_report && !currentReport?.can_generate);

  const handleGenerateAiReport = async () => {
    if (isCooldownLocked) {
      setOpenAiPanel((v) => !v);
      return;
    }

    setIsLoadingAi(true);
    setAiError('');
    const designersStr = stats.disenadores
      .map(
        (d) =>
          `${d.nombre}: ${d.aprobadas} aprobados (${d.tasaAprobacion !== null ? `${d.tasaAprobacion}%` : 's/d'}), ${d.activas} activos${d.vencidas ? `, ${d.vencidas} vencidos` : ''}`
      )
      .join(' | ');

    const friccionStr = stats.friccion
      .map((f) => `- ${f.label}: ${f.count} (${f.detail})`)
      .join('\n');

    const summaryPrompt = showTrabajos
      ? `Diagnóstico ejecutivo de Global's (Período analizado: ${periodLabel}):

CONVERSIÓN COMERCIAL (${periodLabel}):
- Leads recibidos: ${stats.leadsCount} (${stats.leadsWhatsappCount} WhatsApp, ${stats.leadsManualesCount} manuales)
- Avance a levantamiento o trabajo: ${stats.tasaConversionLeads}% (${stats.leadsAvanzadosCount} de ${stats.leadsCount})
- Conversión directa a trabajo: ${stats.tasaLeadsATrabajo}% (${stats.leadsATrabajoCount})
- Levantamientos técnicos aún sin convertir en trabajo: ${stats.levSinConvertir}

DISEÑO (${periodLabel}):
- Propuestas creadas: ${stats.propCount} | Aprobadas: ${stats.propAprobadasCount} | No aprobadas: ${stats.propRechazadasCount}
- Tasa de aprobación de diseño: ${stats.tasaAprobacionDiseno}% | Tiempo promedio de aprobación: ${formatDays(stats.avgDesignDays)}
- Diseños hoy esperando revisión/aprobación: ${stats.propEnRevisionHoyCount} | Vencidos hoy: ${stats.propVencidasHoyCount}
- Rendimiento por diseñador: ${designersStr || 'Sin diseñadores activos'}

EJECUCIÓN Y COBRANZA (${periodLabel}):
- Trabajos creados: ${stats.proyCount} | Culminados: ${stats.proyCulminadosCount} (${stats.tasaCierreP}% cierre) | Cancelados: ${stats.proyCanceladosCount} (${stats.tasaCancelacionP}%)
- Tiempo promedio de ejecución: ${formatDays(stats.avgJobDays)} | Puntualidad de entregas: ${stats.tasaPuntualidad !== null ? `${stats.tasaPuntualidad}%` : 'sin fechas registradas'}
- Cobranza del período: ${stats.tasaCobranza}% pagados completos (${stats.pagadosCount} de ${stats.cobrablesCount}; ${stats.porCobrarCount} por cobrar)

CUELLOS DE BOTELLA HOY (EN VIVO):
${friccionStr || '- Sin bloqueos activos hoy.'}
- Trabajos activos hoy: ${stats.activosHoyCount} | Terminados/instalados acumulados sin pago completo: ${stats.terminadosSinCobroHoyCount}
- Compras pendientes: ${stats.materialesPendCount} ítems de trabajos + ${stats.comprasGlobalsPend} compras internas Global's

PROMEDIO MENSUAL (ÚLTIMOS 6 MESES):
- Leads/mes: ${stats.avgMensualLeads} | Trabajos creados/mes: ${stats.avgMensualTrabajos} | Culminados/mes: ${stats.avgMensualCulminados}`
      : `Diagnóstico ejecutivo de Global's (Período analizado: ${periodLabel}):

CONVERSIÓN COMERCIAL (${periodLabel}):
- Leads recibidos: ${stats.leadsCount} (${stats.leadsWhatsappCount} WhatsApp, ${stats.leadsManualesCount} manuales)
- Levantamientos registrados: ${stats.levCount} (${stats.levSinConvertir} disponibles)

DISEÑO (${periodLabel}):
- Propuestas creadas: ${stats.propCount} | Aprobadas: ${stats.propAprobadasCount} | No aprobadas: ${stats.propRechazadasCount}
- Tasa de aprobación de diseño: ${stats.tasaAprobacionDiseno}% | Tiempo promedio de aprobación: ${formatDays(stats.avgDesignDays)}
- Diseños activos hoy: ${stats.propActivasHoyCount} | Esperando revisión: ${stats.propEnRevisionHoyCount} | Vencidos hoy: ${stats.propVencidasHoyCount}
- Rendimiento por diseñador: ${designersStr || 'Sin diseñadores activos'}

CUELLOS DE BOTELLA HOY (EN VIVO):
${friccionStr || '- Sin bloqueos activos hoy.'}
- Compras internas Global's pendientes: ${stats.comprasGlobalsPend}

PROMEDIO MENSUAL (ÚLTIMOS 6 MESES):
- Leads/mes: ${stats.avgMensualLeads} | Diseños/mes: ${stats.avgMensualDisenos}`;

    try {
      const res = await apiFetch('/api/ai/coo-report', {
        method: 'POST',
        body: JSON.stringify({ summaryPrompt, period })
      });
      setReportsByPeriod((prev) => ({ ...prev, [period]: res }));
      setOpenAiPanel(true);
    } catch (error) {
      setAiError(error.message || 'No se pudo generar el diagnóstico.');
      // Refrescar caché por si otro admin generó el análisis justo antes
      apiFetch('/api/ai/coo-report')
        .then((fresh) => {
          if (fresh?.periods) setReportsByPeriod(fresh.periods);
        })
        .catch(() => {});
    } finally {
      setIsLoadingAi(false);
    }
  };

  if (loading) {
    return (
      <div className={styles.page}>
        <TopHeader />
        <div className={styles.loading}>
          <div className={styles.spinner} />
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <TopHeader />

      <main className={styles.main}>
        <header className={styles.header}>
          <div className={styles.topRow}>
            <h1>MÉTRICAS</h1>
            <div className={styles.aiActionGroup}>
              {isCooldownLocked ? (
                <>
                  <button
                    type="button"
                    className={styles.aiSecondaryBtn}
                    onClick={() => setOpenAiPanel((v) => !v)}
                  >
                    <Eye size={15} />
                    <span>{openAiPanel ? 'Ocultar última respuesta' : 'Ver última respuesta'}</span>
                  </button>
                  <span className={styles.cooldownNote}>
                    Próximo análisis en {currentReport.days_remaining}{' '}
                    {currentReport.days_remaining === 1 ? 'día' : 'días'} ·{' '}
                    {formatShortDateVE(currentReport.next_available_at)}
                  </span>
                </>
              ) : (
                <>
                  {currentReport?.has_report && (
                    <button
                      type="button"
                      className={styles.aiSecondaryBtn}
                      onClick={() => setOpenAiPanel((v) => !v)}
                    >
                      <Eye size={15} />
                      <span>{openAiPanel ? 'Ocultar respuesta' : 'Ver última respuesta'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.aiBtn}
                    onClick={handleGenerateAiReport}
                    disabled={isLoadingAi}
                  >
                    <Sparkles size={15} className={isLoadingAi ? styles.pulse : ''} />
                    <span>
                      {isLoadingAi
                        ? 'Analizando...'
                        : currentReport?.has_report
                          ? 'Nuevo diagnóstico IA'
                          : 'Diagnóstico IA'}
                    </span>
                  </button>
                </>
              )}
            </div>
          </div>

          <nav className={styles.periodBar} aria-label="Período de análisis">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`${styles.periodBtn} ${period === opt.id ? styles.periodActive : ''}`}
                onClick={() => {
                  setPeriod(opt.id);
                  setAiError('');
                }}
              >
                {opt.label}
              </button>
            ))}
          </nav>
        </header>

        {aiError && <p className={styles.aiError}>{aiError}</p>}

        {openAiPanel && currentReport?.report && (
          <section className={styles.aiPanel}>
            <div className={styles.aiPanelHead}>
              <div className={styles.aiPanelTitleBlock}>
                <h2>
                  <Sparkles size={15} /> DIAGNÓSTICO EJECUTIVO · {periodLabel.toUpperCase()}
                </h2>
                <span className={styles.aiPanelMeta}>
                  Generado el {formatDateTimeVE(currentReport.generated_at)}
                  {!isMasterUser && !currentReport.can_generate && currentReport.next_available_at
                    ? ` · Próximo disponible el ${formatShortDateVE(currentReport.next_available_at)}`
                    : ''}
                </span>
              </div>
              <button type="button" onClick={() => setOpenAiPanel(false)} aria-label="Cerrar diagnóstico">
                <X size={16} />
              </button>
            </div>
            <div className={styles.aiMarkdown}>
              <ReactMarkdown>{currentReport.report}</ReactMarkdown>
            </div>
          </section>
        )}

        {/* 4 INDICADORES DE RENDIMIENTO REAL (NO SON LINKS) */}
        <section className={styles.kpiGrid}>
          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>CONVERSIÓN DE LEADS</span>
            <strong className={styles.kpiValue}>{stats.tasaConversionLeads}%</strong>
            <span className={styles.kpiSub}>
              {stats.leadsAvanzadosCount} de {stats.leadsCount} avanzaron · {stats.leadsWhatsappCount} WA
            </span>
          </div>

          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>APROBACIÓN DE DISEÑO</span>
            <strong className={`${styles.kpiValue} ${stats.tasaAprobacionDiseno >= 60 ? styles.accentSuccess : ''}`}>
              {stats.tasaAprobacionDiseno}%
            </strong>
            <span className={styles.kpiSub}>
              {stats.propAprobadasCount} aprob. · {stats.propRechazadasCount} rech. · prom. {formatDays(stats.avgDesignDays)}
            </span>
          </div>

          {showTrabajos ? (
            <>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>RITMO DE ENTREGA</span>
                <strong className={styles.kpiValue}>
                  {stats.tasaPuntualidad !== null ? `${stats.tasaPuntualidad}%` : formatDays(stats.avgJobDays)}
                </strong>
                <span className={styles.kpiSub}>
                  {stats.tasaPuntualidad !== null
                    ? `a tiempo · ciclo prom. ${formatDays(stats.avgJobDays)}`
                    : `${stats.proyCulminadosCount} culminados en el período`}
                </span>
              </div>

              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>COBRANZA</span>
                <strong
                  className={`${styles.kpiValue} ${
                    stats.porCobrarCount > 0 ? styles.accentWarn : stats.cobrablesCount > 0 ? styles.accentSuccess : ''
                  }`}
                >
                  {stats.tasaCobranza}%
                </strong>
                <span className={styles.kpiSub}>
                  {stats.pagadosCount} de {stats.cobrablesCount} pagados · {stats.porCobrarCount} por cobrar
                </span>
              </div>
            </>
          ) : (
            <>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>LEVANTAMIENTOS</span>
                <strong className={styles.kpiValue}>{stats.levCount}</strong>
                <span className={styles.kpiSub}>
                  {stats.levSinConvertir} disponibles para diseño
                </span>
              </div>

              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>DISEÑOS EN CURSO</span>
                <strong
                  className={`${styles.kpiValue} ${stats.propVencidasHoyCount > 0 ? styles.accentWarn : ''}`}
                >
                  {stats.propActivasHoyCount}
                </strong>
                <span className={styles.kpiSub}>
                  {stats.propEnRevisionHoyCount} por revisar · {stats.propVencidasHoyCount} vencidos
                </span>
              </div>
            </>
          )}
        </section>

        {/* EMBUDO DEL PERÍODO + CUELLOS DE BOTELLA EN VIVO */}
        <div className={styles.twoCol}>
          <section className={styles.surface}>
            <div className={styles.surfaceHead}>
              <h2>EMBUDO DEL PERÍODO</h2>
              <span>{periodLabel}</span>
            </div>

            <div className={styles.barList}>
              {stats.embudo.map((step, idx) => {
                const widthPct = Math.round((step.count / stats.maxEmbudo) * 100);
                const prev = idx > 0 ? stats.embudo[idx - 1].count : null;
                const stepRatio = prev && prev > 0 ? `${pct(step.count, prev)}%` : null;
                return (
                  <div key={step.label} className={styles.barRow}>
                    <div className={styles.barLabelRow}>
                      <span>{step.label}</span>
                      <span className={styles.barMetaInline}>
                        {stepRatio && <small className={styles.ratioMuted}>{stepRatio}</small>}
                        <strong>{step.count}</strong>
                      </span>
                    </div>
                    <div className={styles.barTrack}>
                      <div
                        className={styles.barFill}
                        style={{
                          width: `${step.count > 0 ? Math.max(4, widthPct) : 0}%`,
                          background: step.color
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className={styles.surface}>
            <div className={styles.surfaceHead}>
              <h2>CUELLOS DE BOTELLA HOY</h2>
              <span>
                {showTrabajos
                  ? `${stats.activosHoyCount} trabajos activos`
                  : `${stats.propActivasHoyCount} diseños activos`}
              </span>
            </div>

            {stats.friccion.length === 0 ? (
              <p className={styles.emptyOk}>Operación al día, sin bloqueos críticos.</p>
            ) : (
              <div className={styles.frictionList}>
                {stats.friccion.map((item) => (
                  <div key={item.label} className={styles.frictionRow}>
                    <div className={styles.frictionText}>
                      <strong>{item.label}</strong>
                      <span>{item.detail}</span>
                    </div>
                    <strong
                      className={`${styles.frictionCount} ${
                        item.tone === 'danger' ? styles.accentDanger : styles.accentWarn
                      }`}
                    >
                      {item.count}
                    </strong>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* EVOLUCIÓN 6 MESES */}
        <section className={styles.surface}>
          <div className={styles.surfaceHead}>
            <h2>EVOLUCIÓN MENSUAL</h2>
            <span>
              {showTrabajos
                ? `Prom. 6m: ${stats.avgMensualLeads} leads · ${stats.avgMensualTrabajos} trabajos · ${stats.avgMensualCulminados} culminados`
                : `Prom. 6m: ${stats.avgMensualLeads} leads · ${stats.avgMensualDisenos} diseños`}
            </span>
          </div>

          <ResponsiveContainer width="100%" height={240}>
            <LineChart data={stats.trendData} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#ECEFF3" />
              <XAxis dataKey="mes" tick={{ fill: '#64748B', fontSize: 12 }} axisLine={false} tickLine={false} />
              <YAxis allowDecimals={false} tick={{ fill: '#64748B', fontSize: 12 }} axisLine={false} tickLine={false} />
              <RechartsTooltip
                contentStyle={{
                  background: '#FFFFFF',
                  border: 'none',
                  borderRadius: '10px',
                  boxShadow: '0 8px 24px rgba(15, 23, 42, 0.08)',
                  fontSize: '0.82rem'
                }}
              />
              <Legend wrapperStyle={{ fontSize: '0.82rem', paddingTop: '6px' }} />
              <Line type="monotone" dataKey="Leads" stroke="#0EA5E9" strokeWidth={2.2} dot={{ r: 3 }} />
              {showTrabajos ? (
                <>
                  <Line type="monotone" dataKey="Trabajos" stroke="#F29718" strokeWidth={2.2} dot={{ r: 3 }} />
                  <Line type="monotone" dataKey="Culminados" stroke="#1E874B" strokeWidth={2.2} dot={{ r: 3 }} />
                </>
              ) : (
                <>
                  <Line type="monotone" dataKey="Diseños" stroke="#F29718" strokeWidth={2.2} dot={{ r: 3 }} />
                  <Line type="monotone" dataKey="Aprobados" stroke="#1E874B" strokeWidth={2.2} dot={{ r: 3 }} />
                </>
              )}
            </LineChart>
          </ResponsiveContainer>
        </section>

        {/* RENDIMIENTO DE DISEÑO + METAS */}
        <div className={stats.disenadores.length > 0 ? styles.twoCol : styles.singleCol}>
          <DesignerGoalsCard />

          {stats.disenadores.length > 0 && (
            <section className={styles.surface}>
              <div className={styles.surfaceHead}>
                <h2>RENDIMIENTO DE DISEÑO</h2>
                <span>{periodLabel}</span>
              </div>

              <div className={styles.designerTable}>
                <div className={styles.designerHead}>
                  <span>Diseñador</span>
                  <span>Aprob.</span>
                  <span>En curso</span>
                  <span>Eficiencia</span>
                </div>

                {stats.disenadores.map((d) => (
                  <div key={d.id} className={styles.designerRow}>
                    <div className={styles.designerName}>
                      <strong>{d.nombre}</strong>
                      {(d.vencidas > 0 || d.cambios > 0) && (
                        <span className={d.vencidas > 0 ? styles.accentDanger : styles.accentWarn}>
                          {d.vencidas > 0 ? `${d.vencidas} venc.` : ''}
                          {d.vencidas > 0 && d.cambios > 0 ? ' · ' : ''}
                          {d.cambios > 0 ? `${d.cambios} cambios` : ''}
                        </span>
                      )}
                    </div>
                    <strong className={styles.numCell}>{d.aprobadas}</strong>
                    <span className={styles.numCell}>{d.activas}</span>
                    <strong
                      className={`${styles.numCell} ${
                        d.tasaAprobacion !== null && d.tasaAprobacion >= 70 ? styles.accentSuccess : ''
                      }`}
                    >
                      {d.tasaAprobacion !== null ? `${d.tasaAprobacion}%` : '—'}
                    </strong>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        <footer className={styles.footerSummary}>
          {showTrabajos ? (
            <>
              <span>Trabajos del período: <strong>{stats.proyCount}</strong></span>
              <span>Cierre: <strong>{stats.tasaCierreP}%</strong></span>
              <span>Cancelados: <strong>{stats.proyCanceladosCount}</strong> ({stats.tasaCancelacionP}%)</span>
              <span>Levantamientos sin convertir: <strong>{stats.levSinConvertir}</strong></span>
              <span>Ciclo promedio: <strong>{formatDays(stats.avgJobDays)}</strong></span>
            </>
          ) : (
            <>
              <span>Leads del período: <strong>{stats.leadsCount}</strong></span>
              <span>Levantamientos: <strong>{stats.levCount}</strong></span>
              <span>Diseños creados: <strong>{stats.propCount}</strong></span>
              <span>Diseños aprobados: <strong>{stats.propAprobadasCount}</strong> ({stats.tasaAprobacionDiseno}%)</span>
              <span>Prom. aprobación: <strong>{formatDays(stats.avgDesignDays)}</strong></span>
            </>
          )}
        </footer>
      </main>
    </div>
  );
}
