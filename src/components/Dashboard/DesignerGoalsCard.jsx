import { useState, useEffect } from 'react';
import { Trophy, Settings, Send, CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { ROLES } from '../../config/roles';
import { formatDateVE } from '../../utils/kanbanRules';
import styles from './DesignerGoalsCard.module.scss';

export default function DesignerGoalsCard() {
  const { profile } = useAuth();
  const canEdit = [ROLES.MASTER, ROLES.DIRECCION_GENERAL, ROLES.DIRECTOR_COMERCIAL].includes(profile?.rol);

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [metaInput, setMetaInput] = useState('10');
  const [diasInput, setDiasInput] = useState('7');
  const [activoInput, setActivoInput] = useState(true);
  const [resetPeriod, setResetPeriod] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sendingReport, setSendingReport] = useState(false);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    let mounted = true;

    async function loadGoals() {
      try {
        const res = await apiFetch('/api/goals/designers');
        if (!mounted) return;
        setData(res);
        if (res?.config) {
          setMetaInput(String(res.config.meta_cantidad || 10));
          setDiasInput(String(res.config.periodo_dias || 7));
          setActivoInput(Boolean(res.config.activo));
        }
      } catch (err) {
        if (!mounted) return;
        setFeedback({ type: 'err', text: err.message || 'No se pudieron cargar las metas.' });
      } finally {
        if (mounted) setLoading(false);
      }
    }

    loadGoals();
    return () => { mounted = false; };
  }, []);

  const showFeedback = (type, text) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 4500);
  };

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch('/api/goals/designers/config', {
        method: 'PUT',
        body: JSON.stringify({
          meta_cantidad: Number(metaInput),
          periodo_dias: Number(diasInput),
          activo: activoInput,
          reiniciar_periodo: resetPeriod
        })
      });
      setData((prev) => ({ ...(prev || {}), ...res }));
      setEditing(false);
      setResetPeriod(false);
      showFeedback('ok', 'Meta de diseñadores actualizada correctamente.');
    } catch (err) {
      showFeedback('err', err.message || 'No se pudo guardar la configuración.');
    } finally {
      setSaving(false);
    }
  };

  const handleSendReportNow = async () => {
    setSendingReport(true);
    try {
      await apiFetch('/api/goals/designers/send-report', { method: 'POST' });
      showFeedback('ok', 'Reporte enviado por Push y WhatsApp al Director Comercial.');
    } catch (err) {
      showFeedback('err', err.message || 'No se pudo enviar el reporte.');
    } finally {
      setSendingReport(false);
    }
  };

  if (loading && !data) {
    return (
      <section className={styles.card}>
        <div className={styles.empty}>Cargando meta de diseñadores...</div>
      </section>
    );
  }

  const cfg = data?.config || { meta_cantidad: 10, periodo_dias: 7, activo: true };
  const resumen = data?.resumen || [];
  const historial = data?.historial || [];

  return (
    <section className={styles.card}>
      <div className={styles.header}>
        <div className={styles.titleBlock}>
          <h3>
            <Trophy size={16} />
            <span>META DE DISEÑADORES</span>
          </h3>
          <span className={styles.subtitle}>
            Meta: <strong>{cfg.meta_cantidad} aprobadas</strong> cada <strong>{cfg.periodo_dias} días</strong>
            {data?.periodo_inicio && data?.periodo_fin
              ? ` · Del ${formatDateVE(data.periodo_inicio)} al ${formatDateVE(data.periodo_fin)}`
              : ''}
            {typeof data?.dias_restantes === 'number'
              ? ` · ${data.dias_restantes === 0 ? 'Cierra hoy' : `Faltan ${data.dias_restantes}d`}`
              : ''}
            {!cfg.activo ? ' · (Reporte automático pausado)' : ''}
          </span>
        </div>

        {canEdit && (
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.btnGhost}
              onClick={handleSendReportNow}
              disabled={sendingReport}
              title="Enviar corte actual por Push y WhatsApp"
            >
              <Send size={14} />
              <span>{sendingReport ? 'Enviando...' : 'Enviar reporte ahora'}</span>
            </button>

            <button
              type="button"
              className={styles.btnGhost}
              onClick={() => setEditing((v) => !v)}
            >
              <Settings size={14} />
              <span>{editing ? 'Cerrar' : 'Configurar meta'}</span>
            </button>
          </div>
        )}
      </div>

      {feedback && (
        <div className={`${styles.feedback} ${styles[feedback.type]}`}>
          {feedback.text}
        </div>
      )}

      {editing && canEdit && (
        <form className={styles.configForm} onSubmit={handleSaveConfig}>
          <div className={styles.configGrid}>
            <div className={styles.field}>
              <label>Cantidad de propuestas aprobadas</label>
              <input
                type="number"
                min="1"
                max="500"
                value={metaInput}
                onChange={(e) => setMetaInput(e.target.value)}
                required
              />
            </div>

            <div className={styles.field}>
              <label>Duración del periodo (días)</label>
              <input
                type="number"
                min="1"
                max="365"
                value={diasInput}
                onChange={(e) => setDiasInput(e.target.value)}
                required
              />
            </div>
          </div>

          <div className={styles.togglesRow}>
            <label>
              <input
                type="checkbox"
                checked={activoInput}
                onChange={(e) => setActivoInput(e.target.checked)}
              />
              <span>Enviar reporte automático (Push + WhatsApp) al finalizar cada periodo</span>
            </label>

            <label>
              <input
                type="checkbox"
                checked={resetPeriod}
                onChange={(e) => setResetPeriod(e.target.checked)}
              />
              <span>Reiniciar contador del periodo desde hoy</span>
            </label>
          </div>

          <div className={styles.formFoot}>
            <button type="button" className={styles.btnGhost} onClick={() => setEditing(false)}>
              Cancelar
            </button>
            <button type="submit" className={styles.btnPrimary} disabled={saving}>
              {saving ? 'Guardando...' : 'Guardar meta'}
            </button>
          </div>
        </form>
      )}

      {resumen.length === 0 ? (
        <p className={styles.empty}>
          Aún no hay diseñadores activos registrados en Equipo. Cuando registres uno, verás aquí su avance hacia la meta.
        </p>
      ) : (
        <div className={styles.list}>
          {resumen.map((d) => (
            <div key={d.id} className={styles.row}>
              <div className={styles.rowTop}>
                <strong>{d.nombre}</strong>
                <span className={styles.rowRight}>
                  {d.cumplio && (
                    <span className={styles.badgeOk}>
                      <CheckCircle2 size={13} /> Cumplió
                    </span>
                  )}
                  <span>
                    {d.aprobadas} / {d.meta}
                  </span>
                </span>
              </div>
              <div className={styles.track}>
                <div
                  className={`${styles.fill} ${d.cumplio ? styles.done : ''}`}
                  style={{ width: `${Math.max(d.aprobadas > 0 ? 6 : 0, d.porcentaje)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {historial.length > 0 && (
        <div className={styles.historyBox}>
          <h4>Últimos cierres enviados</h4>
          {historial.slice(0, 3).map((rep) => {
            const list = Array.isArray(rep.resultados) ? rep.resultados : [];
            const okCount = list.filter((r) => r.cumplio).length;
            return (
              <div key={rep.id} className={styles.historyRow}>
                <span>
                  {formatDateVE(rep.periodo_inicio)} – {formatDateVE(rep.periodo_fin)} (Meta: {rep.meta_cantidad})
                </span>
                <span>
                  {okCount} de {list.length} cumplieron
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
