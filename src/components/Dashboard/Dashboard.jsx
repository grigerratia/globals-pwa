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
import { isMaster as isMasterRole } from '../../config/roles';
import TopHeader from '../TopHeader/TopHeader';
import DesignerGoalsCard from './DesignerGoalsCard';
import styles from './Dashboard.module.scss';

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

function isLevantamientoCompleto(lv) {
  if (!lv) return false;
  return Boolean(
    String(lv.medidas || '').trim() ||
    (Array.isArray(lv.fotos) && lv.fotos.length > 0) ||
    String(lv.notas || '').trim()
  );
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
  const [propuestas, setPropuestas] = useState([]);
  const [leads, setLeads] = useState([]);
  const [levantamientos, setLevantamientos] = useState([]);
  const [pendientes, setPendientes] = useState([]);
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

  useEffect(() => {
    let mounted = true;

    async function fetchAll() {
      try {
        const [propRes, leadsRes, levRes, pendRes, comprasRes, profRes, cooCacheRes] = await Promise.all([
          supabase.from('propuestas_diseno').select('*'),
          supabase.from('leads').select('*').order('created_at', { ascending: false }),
          supabase.from('levantamientos').select('*').order('created_at', { ascending: false }),
          supabase
            .from('pendientes')
            .select('id, completado, fecha_limite, created_at, completado_at, user_id, responsable_id'),
          supabase.from('compras_generales').select('id, nombre, comprado, created_at'),
          supabase.from('profiles').select('id, nombre, rol, cargo, activo').eq('activo', true),
          apiFetch('/api/ai/coo-report').catch(() => null)
        ]);

        if (!mounted) return;
        if (!propRes.error && propRes.data) setPropuestas(propRes.data);
        if (!leadsRes.error && leadsRes.data) setLeads(leadsRes.data);
        if (!levRes.error && levRes.data) setLevantamientos(levRes.data);
        if (!pendRes.error && pendRes.data) setPendientes(pendRes.data);
        if (!comprasRes.error && comprasRes.data) setComprasGenerales(comprasRes.data);
        if (!profRes.error && profRes.data) setProfiles(profRes.data);
        if (cooCacheRes?.periods) setReportsByPeriod(cooCacheRes.periods);
      } finally {
        if (mounted) setLoading(false);
      }
    }

    fetchAll();
    return () => {
      mounted = false;
    };
  }, []);

  const stats = useMemo(() => {
    const startMs = getPeriodStartMs(period, nowMs);
    const nowDate = new Date(nowMs);
    const currentMonth = nowDate.getMonth();
    const currentYear = nowDate.getFullYear();

    // --- 1. LEADS (PERÍODO + EN VIVO) ---
    const leadsP = leads.filter((l) => inPeriod(l.created_at, startMs));
    const leadsWhatsappP = leadsP.filter((l) => (l.fuente || 'whatsapp') === 'whatsapp');
    const leadsManualesP = leadsP.filter((l) => l.fuente === 'manual');
    const leadsContactadosP = leadsP.filter((l) => l.estado === 'contactado');
    const tasaAtencionLeads = pct(leadsContactadosP.length, leadsP.length);

    const leadsSinContactar24h = leads.filter((l) => {
      if (l.estado === 'contactado') return false;
      const ms = parseMs(l.created_at);
      return ms !== null && nowMs - ms >= DAY_MS;
    });
    const leadsSinContactarTotal = leads.filter((l) => l.estado !== 'contactado').length;

    // --- 2. LEVANTAMIENTOS (PERÍODO + EN VIVO) ---
    const validLevAll = levantamientos.filter((l) => l.estado !== 'archivado');
    const levP = validLevAll.filter((l) => inPeriod(l.created_at, startMs));
    const levCompletosP = levP.filter(isLevantamientoCompleto);
    const levEnviadosDisenoP = levP.filter((l) => Boolean(l.propuesta_id));
    const tasaCompletadoLev = pct(levCompletosP.length, levP.length);

    const levPorLlenarHoy = validLevAll.filter((l) => !isLevantamientoCompleto(l));
    const levVencidosHoy = levPorLlenarHoy.filter((l) => {
      const ms = parseMs(l.fecha_limite);
      return ms !== null && ms < nowMs;
    });

    // --- 3. DISEÑOS / PROPUESTAS (PERÍODO + EN VIVO) ---
    const propP = propuestas.filter((p) => inPeriod(p.created_at, startMs));
    const propAprobadasP = propP.filter((p) =>
      ['aprobado_interno', 'presentado_cliente', 'convertido_proyecto'].includes(p.estado)
    );
    const propRechazadasP = propP.filter((p) => p.estado === 'rechazado_cliente');
    const propDecididasP = propAprobadasP.length + propRechazadasP.length;
    const tasaAprobacionDiseno = pct(propAprobadasP.length, propDecididasP);

    const designCycleDays = propAprobadasP
      .map((p) => daysBetween(p.created_at, p.updated_at))
      .filter((d) => d !== null);
    const avgDesignDays =
      designCycleDays.length > 0
        ? designCycleDays.reduce((a, b) => a + b, 0) / designCycleDays.length
        : null;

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

    // --- 4. PENDIENTES Y COMPRAS (PERÍODO + EN VIVO) ---
    const pendP = pendientes.filter((t) => inPeriod(t.created_at, startMs));
    const pendCompletadosP = pendP.filter((t) => Boolean(t.completado));
    const tasaCumplimientoPend = pct(pendCompletadosP.length, pendP.length);

    const pendActivosHoy = pendientes.filter((t) => !t.completado);
    const pendVencidosHoy = pendActivosHoy.filter((t) => {
      const ms = parseMs(t.fecha_limite);
      return ms !== null && ms < nowMs;
    });

    const comprasGlobalsPend = comprasGenerales.filter((c) => !c.comprado).length;

    // --- 5. FLUJO DEL PERÍODO ---
    const embudo = [
      { label: 'Leads recibidos', count: leadsP.length, color: '#0EA5E9' },
      { label: 'Leads contactados', count: leadsContactadosP.length, color: '#38BDF8' },
      { label: 'Levantamientos registrados', count: levP.length, color: '#6366F1' },
      { label: 'Diseños solicitados', count: propP.length, color: '#F29718' },
      { label: 'Diseños aprobados', count: propAprobadasP.length, color: '#1E874B' }
    ];
    const maxEmbudo = Math.max(1, ...embudo.map((e) => e.count));

    // --- 6. CUELLOS DE BOTELLA HOY (EN VIVO) ---
    const friccion = [
      {
        label: 'Leads sin contactar (+24h)',
        count: leadsSinContactar24h.length,
        detail: `${leadsSinContactarTotal} sin contactar en total`,
        tone: 'danger'
      },
      {
        label: 'Diseños vencidos o en cambios',
        count: propVencidasHoy.length + propCambiosHoy.length,
        detail: `${propVencidasHoy.length} vencidos · ${propCambiosHoy.length} cambios · ${propEnRevisionHoy.length} por revisar`,
        tone: propVencidasHoy.length > 0 ? 'danger' : 'warn'
      },
      {
        label: 'Levantamientos por llenar',
        count: levPorLlenarHoy.length,
        detail:
          levVencidosHoy.length > 0
            ? `${levVencidosHoy.length} vencidos · pendientes en campo`
            : 'pendientes por llenar en sitio',
        tone: levVencidosHoy.length > 0 ? 'danger' : 'warn'
      },
      {
        label: 'Pendientes vencidos',
        count: pendVencidosHoy.length,
        detail: `de ${pendActivosHoy.length} activos hoy`,
        tone: 'danger'
      },
      {
        label: "Compras pendientes Global's",
        count: comprasGlobalsPend,
        detail: 'en lista de compras',
        tone: 'warn'
      }
    ].filter((item) => item.count > 0);

    // --- 7. RENDIMIENTO POR DISEÑADOR (PERÍODO + CARGA ACTUAL) ---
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

    // --- 8. EVOLUCIÓN MENSUAL (6 MESES) ---
    const trendData = [];
    let sumLev6m = 0;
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

      const levMes = validLevAll.filter((lv) => {
        const ms = parseMs(lv.created_at);
        if (ms === null) return false;
        const dt = new Date(ms);
        return dt.getMonth() === m && dt.getFullYear() === y;
      }).length;
      sumLev6m += levMes;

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
        Diseños: disenosMes,
        Aprobados: disenosAprobMes
      });
    }

    const avgMensualLeads = Math.round(trendData.reduce((s, r) => s + r.Leads, 0) / trendData.length);
    const avgMensualLev = Math.round(sumLev6m / trendData.length);
    const avgMensualDisenos = Math.round(trendData.reduce((s, r) => s + r.Diseños, 0) / trendData.length);
    const avgMensualAprobados = Math.round(trendData.reduce((s, r) => s + r.Aprobados, 0) / trendData.length);

    return {
      leadsCount: leadsP.length,
      leadsWhatsappCount: leadsWhatsappP.length,
      leadsManualesCount: leadsManualesP.length,
      leadsContactadosCount: leadsContactadosP.length,
      tasaAtencionLeads,
      leadsSinContactar24hCount: leadsSinContactar24h.length,
      leadsSinContactarTotal,
      levCount: levP.length,
      levCompletosCount: levCompletosP.length,
      levEnviadosDisenoCount: levEnviadosDisenoP.length,
      tasaCompletadoLev,
      levPorLlenarHoyCount: levPorLlenarHoy.length,
      levVencidosHoyCount: levVencidosHoy.length,
      propCount: propP.length,
      propAprobadasCount: propAprobadasP.length,
      propRechazadasCount: propRechazadasP.length,
      tasaAprobacionDiseno,
      avgDesignDays,
      propActivasHoyCount: propActivasHoy.length,
      propEnRevisionHoyCount: propEnRevisionHoy.length,
      propVencidasHoyCount: propVencidasHoy.length,
      propCambiosHoyCount: propCambiosHoy.length,
      pendCount: pendP.length,
      pendCompletadosCount: pendCompletadosP.length,
      tasaCumplimientoPend,
      pendActivosHoyCount: pendActivosHoy.length,
      pendVencidosHoyCount: pendVencidosHoy.length,
      comprasGlobalsPend,
      embudo,
      maxEmbudo,
      friccion,
      disenadores,
      trendData,
      avgMensualLeads,
      avgMensualLev,
      avgMensualDisenos,
      avgMensualAprobados
    };
  }, [propuestas, leads, levantamientos, pendientes, comprasGenerales, profiles, period, nowMs]);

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

    const summaryPrompt = `Diagnóstico ejecutivo de Global's (Período analizado: ${periodLabel}):

LEADS Y ATENCIÓN COMERCIAL (${periodLabel}):
- Leads recibidos: ${stats.leadsCount} (${stats.leadsWhatsappCount} WhatsApp, ${stats.leadsManualesCount} manuales)
- Tasa de atención: ${stats.tasaAtencionLeads}% (${stats.leadsContactadosCount} de ${stats.leadsCount} contactados)
- Sin contactar en vivo: ${stats.leadsSinContactarTotal} (${stats.leadsSinContactar24hCount} con más de 24h)

LEVANTAMIENTOS EN SITIO (${periodLabel}):
- Levantamientos creados: ${stats.levCount} | Completados en campo: ${stats.levCompletosCount} (${stats.tasaCompletadoLev}%) | Enviados a diseño: ${stats.levEnviadosDisenoCount}
- Pendientes por llenar hoy: ${stats.levPorLlenarHoyCount} (${stats.levVencidosHoyCount} vencidos)

DISEÑO Y EQUIPO CREATIVO (${periodLabel}):
- Propuestas creadas: ${stats.propCount} | Aprobadas: ${stats.propAprobadasCount} | No aprobadas: ${stats.propRechazadasCount}
- Tasa de aprobación de diseño: ${stats.tasaAprobacionDiseno}% | Tiempo promedio de aprobación: ${formatDays(stats.avgDesignDays)}
- En curso hoy: ${stats.propActivasHoyCount} (${stats.propEnRevisionHoyCount} por revisar, ${stats.propCambiosHoyCount} en cambios, ${stats.propVencidasHoyCount} vencidos)
- Rendimiento por diseñador: ${designersStr || 'Sin diseñadores activos'}

PENDIENTES Y CUMPLIMIENTO (${periodLabel}):
- Pendientes creados: ${stats.pendCount} | Completados: ${stats.pendCompletadosCount} (${stats.tasaCumplimientoPend}%)
- Activos hoy: ${stats.pendActivosHoyCount} | Vencidos hoy: ${stats.pendVencidosHoyCount}

CUELLOS DE BOTELLA HOY (EN VIVO):
${friccionStr || '- Sin bloqueos activos hoy.'}
- Compras internas Global's pendientes: ${stats.comprasGlobalsPend}

PROMEDIO MENSUAL (ÚLTIMOS 6 MESES):
- Leads/mes: ${stats.avgMensualLeads} | Levantamientos/mes: ${stats.avgMensualLev} | Diseños/mes: ${stats.avgMensualDisenos} | Aprobados/mes: ${stats.avgMensualAprobados}`;

    try {
      const res = await apiFetch('/api/ai/coo-report', {
        method: 'POST',
        body: JSON.stringify({ summaryPrompt, period })
      });
      setReportsByPeriod((prev) => ({ ...prev, [period]: res }));
      setOpenAiPanel(true);
    } catch (error) {
      setAiError(error.message || 'No se pudo generar el diagnóstico.');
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

        {/* 4 INDICADORES CLAVE DE LOS MÓDULOS ACTIVOS */}
        <section className={styles.kpiGrid}>
          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>ATENCIÓN DE LEADS</span>
            <strong className={`${styles.kpiValue} ${stats.tasaAtencionLeads >= 70 ? styles.accentSuccess : ''}`}>
              {stats.tasaAtencionLeads}%
            </strong>
            <span className={styles.kpiSub}>
              {stats.leadsContactadosCount} de {stats.leadsCount} contactados · {stats.leadsWhatsappCount} WA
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

          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>LEVANTAMIENTOS</span>
            <strong className={styles.kpiValue}>{stats.levCount}</strong>
            <span className={styles.kpiSub}>
              {stats.levCompletosCount} listos · {stats.levEnviadosDisenoCount} a diseño
            </span>
          </div>

          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>CUMPLIMIENTO PENDIENTES</span>
            <strong
              className={`${styles.kpiValue} ${
                stats.pendVencidosHoyCount > 0
                  ? styles.accentDanger
                  : stats.tasaCumplimientoPend >= 70
                    ? styles.accentSuccess
                    : ''
              }`}
            >
              {stats.tasaCumplimientoPend}%
            </strong>
            <span className={styles.kpiSub}>
              {stats.pendCompletadosCount} de {stats.pendCount} listos · {stats.pendVencidosHoyCount} vencidos
            </span>
          </div>
        </section>

        {/* FLUJO DEL PERÍODO + ATENCIÓN HOY */}
        <div className={styles.twoCol}>
          <section className={styles.surface}>
            <div className={styles.surfaceHead}>
              <h2>FLUJO DEL PERÍODO</h2>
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
              <h2>ATENCIÓN HOY</h2>
              <span>
                {stats.propActivasHoyCount} diseños · {stats.pendActivosHoyCount} pendientes activos
              </span>
            </div>

            {stats.friccion.length === 0 ? (
              <p className={styles.emptyOk}>Operación al día, sin bloqueos pendientes.</p>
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
              Prom. 6m: {stats.avgMensualLeads} leads · {stats.avgMensualLev} levantamientos · {stats.avgMensualDisenos} diseños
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
                  border: '1px solid #E5E7EB',
                  borderRadius: '10px',
                  boxShadow: '0 8px 24px rgba(15, 23, 42, 0.08)',
                  fontSize: '0.82rem'
                }}
              />
              <Legend wrapperStyle={{ fontSize: '0.82rem', paddingTop: '6px' }} />
              <Line type="monotone" dataKey="Leads" stroke="#0EA5E9" strokeWidth={2.2} dot={{ r: 3 }} />
              <Line type="monotone" dataKey="Diseños" stroke="#F29718" strokeWidth={2.2} dot={{ r: 3 }} />
              <Line type="monotone" dataKey="Aprobados" stroke="#1E874B" strokeWidth={2.2} dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
        </section>

        {/* METAS Y RENDIMIENTO DE DISEÑO */}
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
          <span>Leads: <strong>{stats.leadsCount}</strong></span>
          <span>Levantamientos: <strong>{stats.levCount}</strong></span>
          <span>Diseños aprobados: <strong>{stats.propAprobadasCount}</strong> ({stats.tasaAprobacionDiseno}%)</span>
          <span>Pendientes activos: <strong>{stats.pendActivosHoyCount}</strong></span>
          <span>Compras pendientes: <strong>{stats.comprasGlobalsPend}</strong></span>
        </footer>
      </main>
    </div>
  );
}
