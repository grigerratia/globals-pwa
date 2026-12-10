import { useState, useEffect } from 'react';
import { Save, Play, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { apiFetch } from '../../services/api';
import styles from './MasterSystemConfig.module.scss';

const VOICE_OPTIONS = ['Puck', 'Kore', 'Aoede', 'Charon', 'Fenrir', 'Zephyr'];

function listToLines(list) {
  return Array.isArray(list) ? list.join('\n') : '';
}

function linesToList(text) {
  return String(text || '')
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export default function MasterSystemConfig() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });
  const [testResults, setTestResults] = useState([]);

  const [geminiText, setGeminiText] = useState('');
  const [cohereText, setCohereText] = useState('');
  const [groqText, setGroqText] = useState('');
  const [ttsModel, setTtsModel] = useState('gemini-3.8-flash-lite-tts');
  const [ttsVoice, setTtsVoice] = useState('Puck');
  const [transcribeModel, setTranscribeModel] = useState('gemini-3.5-transcribe');
  const [groqWhisperModel, setGroqWhisperModel] = useState('whisper-large-v3-turbo');
  const [timeoutSec, setTimeoutSec] = useState(10);
  const [waBotActivo, setWaBotActivo] = useState(true);
  const [notifsWaActivas, setNotifsWaActivas] = useState(true);
  const [notifsPushActivas, setNotifsPushActivas] = useState(true);

  const hydrate = (cfg) => {
    if (!cfg) return;
    setGeminiText(listToLines(cfg.gemini_models));
    setCohereText(listToLines(cfg.cohere_models));
    setGroqText(listToLines(cfg.groq_models));
    setTtsModel(cfg.gemini_tts_model || 'gemini-3.8-flash-lite-tts');
    setTtsVoice(cfg.gemini_tts_voice || 'Puck');
    setTranscribeModel(cfg.gemini_transcribe_model || 'gemini-3.5-transcribe');
    setGroqWhisperModel(cfg.groq_whisper_model || 'whisper-large-v3-turbo');
    setTimeoutSec(cfg.ai_timeout_seconds || 10);
    setWaBotActivo(cfg.whatsapp_bot_activo !== false);
    setNotifsWaActivas(cfg.notificaciones_wa_activas !== false);
    setNotifsPushActivas(cfg.notificaciones_push_activas !== false);
  };

  useEffect(() => {
    let mounted = true;
    apiFetch('/api/admin/system-config')
      .then((res) => {
        if (mounted && res?.config) hydrate(res.config);
      })
      .catch((err) => {
        if (mounted) setMessage({ type: 'error', text: err.message });
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => { mounted = false; };
  }, []);

  const buildPayload = () => ({
    gemini_models: linesToList(geminiText),
    cohere_models: linesToList(cohereText),
    groq_models: linesToList(groqText),
    gemini_tts_model: ttsModel.trim(),
    gemini_tts_voice: ttsVoice.trim(),
    gemini_transcribe_model: transcribeModel.trim(),
    groq_whisper_model: groqWhisperModel.trim(),
    ai_timeout_seconds: Number(timeoutSec) || 10,
    whatsapp_bot_activo: waBotActivo,
    notificaciones_wa_activas: notifsWaActivas,
    notificaciones_push_activas: notifsPushActivas
  });

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMessage({ type: '', text: '' });
    try {
      const res = await apiFetch('/api/admin/system-config', {
        method: 'PUT',
        body: JSON.stringify(buildPayload())
      });
      if (res?.config) hydrate(res.config);
      setMessage({ type: 'ok', text: 'Configuración guardada y activa en el servidor.' });
    } catch (err) {
      setMessage({ type: 'error', text: err.message || 'No se pudo guardar.' });
    } finally {
      setSaving(false);
    }
  };

  const handleTestModels = async () => {
    setTesting(true);
    setMessage({ type: '', text: '' });
    setTestResults([]);
    try {
      const res = await apiFetch('/api/admin/system-config/test-ai', {
        method: 'POST',
        body: JSON.stringify(buildPayload())
      });
      setTestResults(res?.results || []);
    } catch (err) {
      setMessage({ type: 'error', text: err.message || 'No se pudo probar los modelos.' });
    } finally {
      setTesting(false);
    }
  };

  if (loading) {
    return (
      <div className={styles.loading}>
        <Loader2 size={20} className={styles.spin} />
        <span>Cargando configuración...</span>
      </div>
    );
  }

  return (
    <form className={styles.wrapper} onSubmit={handleSave}>
      <section className={styles.section}>
        <div className={styles.sectionHead}>
          <div>
            <h2>Modelos de IA</h2>
            <p>Un modelo por línea en orden de prioridad (coloca primero los de menor demanda).</p>
          </div>
          <button
            type="button"
            className={styles.testBtn}
            onClick={handleTestModels}
            disabled={testing}
          >
            {testing ? <Loader2 size={15} className={styles.spin} /> : <Play size={15} />}
            <span>{testing ? 'Probando...' : 'Probar modelos'}</span>
          </button>
        </div>

        <div className={styles.gridThree}>
          <label className={styles.field}>
            <span>Gemini (Google AI Studio)</span>
            <textarea
              rows={5}
              value={geminiText}
              onChange={(e) => setGeminiText(e.target.value)}
              placeholder="gemini-3.5-flash-lite"
            />
          </label>

          <label className={styles.field}>
            <span>Cohere (respaldo automático)</span>
            <textarea
              rows={5}
              value={cohereText}
              onChange={(e) => setCohereText(e.target.value)}
              placeholder="command-a-03-2025"
            />
          </label>

          <label className={styles.field}>
            <span>Groq (respaldo adicional)</span>
            <textarea
              rows={5}
              value={groqText}
              onChange={(e) => setGroqText(e.target.value)}
              placeholder="llama-3.3-70b-versatile"
            />
          </label>
        </div>

        {testResults.length > 0 && (
          <div className={styles.resultsList}>
            {testResults.map((r) => (
              <div key={`${r.provider}:${r.id}`} className={styles.resultRow}>
                {r.ok ? (
                  <CheckCircle2 size={15} className={styles.okIcon} />
                ) : (
                  <AlertCircle size={15} className={styles.errIcon} />
                )}
                <span className={styles.modelId}>{r.id}</span>
                <span className={styles.provider}>{r.provider}</span>
                <span className={styles.latency}>{r.latencyMs} ms</span>
                <span className={r.ok ? styles.okText : styles.errText}>{r.detail}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className={styles.section}>
        <div className={styles.sectionHead}>
          <div>
            <h2>Voz, transcripción y tiempos</h2>
            <p>Modelos usados para leer respuestas de Dinamo y transcribir notas de voz.</p>
          </div>
        </div>

        <div className={styles.gridTwo}>
          <label className={styles.field}>
            <span>Modelo TTS (Voz de Dinamo)</span>
            <input
              type="text"
              value={ttsModel}
              onChange={(e) => setTtsModel(e.target.value)}
            />
          </label>

          <label className={styles.field}>
            <span>Voz fija de Dinamo</span>
            <select value={ttsVoice} onChange={(e) => setTtsVoice(e.target.value)}>
              {VOICE_OPTIONS.map((v) => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          </label>

          <label className={styles.field}>
            <span>Modelo Transcripción Gemini</span>
            <input
              type="text"
              value={transcribeModel}
              onChange={(e) => setTranscribeModel(e.target.value)}
            />
          </label>

          <label className={styles.field}>
            <span>Timeout por modelo (segundos)</span>
            <input
              type="number"
              min={4}
              max={25}
              value={timeoutSec}
              onChange={(e) => setTimeoutSec(e.target.value)}
            />
          </label>
        </div>
      </section>

      <section className={styles.section}>
        <div className={styles.sectionHead}>
          <div>
            <h2>Interruptores de emergencia</h2>
            <p>Pausa o reactiva automatizaciones sin desplegar ni reiniciar el servidor.</p>
          </div>
        </div>

        <div className={styles.toggles}>
          <label className={styles.toggleRow}>
            <input
              type="checkbox"
              checked={waBotActivo}
              onChange={(e) => setWaBotActivo(e.target.checked)}
            />
            <div>
              <strong>Bot de atención al cliente en WhatsApp</strong>
              <span>Responde mensajes entrantes de clientes y registra solicitudes nuevas.</span>
            </div>
          </label>

          <label className={styles.toggleRow}>
            <input
              type="checkbox"
              checked={notifsWaActivas}
              onChange={(e) => setNotifsWaActivas(e.target.checked)}
            />
            <div>
              <strong>Notificaciones automáticas por WhatsApp</strong>
              <span>Avisos de tareas, pendientes, proyectos y resumen diario de las 8:15 AM.</span>
            </div>
          </label>

          <label className={styles.toggleRow}>
            <input
              type="checkbox"
              checked={notifsPushActivas}
              onChange={(e) => setNotifsPushActivas(e.target.checked)}
            />
            <div>
              <strong>Notificaciones Push (PWA)</strong>
              <span>Alertas en escritorio y móvil para todo el equipo.</span>
            </div>
          </label>
        </div>
      </section>

      <footer className={styles.footer}>
        {message.text ? (
          <span className={message.type === 'error' ? styles.errText : styles.okText}>
            {message.text}
          </span>
        ) : (
          <span />
        )}

        <button type="submit" className={styles.saveBtn} disabled={saving}>
          {saving ? <Loader2 size={16} className={styles.spin} /> : <Save size={16} />}
          <span>{saving ? 'Guardando...' : 'Guardar configuración'}</span>
        </button>
      </footer>
    </form>
  );
}
