import { useState, useEffect, useMemo } from 'react';
import { Save, Play, CheckCircle2, AlertCircle, Loader2, Sparkles, Plus, Check, X } from 'lucide-react';
import { apiFetch } from '../../services/api';
import { getRoleLabel } from '../../config/roles';
import { SEASON_PRESETS, buildSeasonBackground, getSeasonTextColor } from '../../utils/seasonalColors';
import styles from './MasterSystemConfig.module.scss';

const VOICE_OPTIONS = ['Puck', 'Kore', 'Aoede', 'Charon', 'Fenrir', 'Zephyr'];

const FONT_SIZE_OPTIONS = [
  { value: 13, label: '13 px · Muy pequeña' },
  { value: 14, label: '14 px · Compacta' },
  { value: 15, label: '15 px · Media' },
  { value: 16, label: '16 px · Estándar' },
  { value: 17, label: '17 px · Grande' },
  { value: 18, label: '18 px · Muy grande' },
  { value: 20, label: '20 px · Extra grande' }
];

const SEASON_DEFAULT_MESSAGES = {
  navidad: "¡Feliz Navidad, equipo Global's!",
  ano_nuevo: "¡Feliz Año Nuevo, equipo Global's!",
  personalizado: ''
};

function listToLines(list) {
  return Array.isArray(list) ? list.join('\n') : '';
}

function linesToList(text) {
  return [
    ...new Set(
      String(text || '')
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  ];
}

export default function MasterSystemConfig() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingAll, setTestingAll] = useState(false);
  const [testingKey, setTestingKey] = useState('');
  const [discovering, setDiscovering] = useState(false);
  const [discovered, setDiscovered] = useState(null);
  const [message, setMessage] = useState({ type: '', text: '' });
  const [resultsByKey, setResultsByKey] = useState({});
  const [services, setServices] = useState(null);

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
  const [fontSizeDefault, setFontSizeDefault] = useState(16);
  const [fontSizesByUser, setFontSizesByUser] = useState({});
  const [usersList, setUsersList] = useState([]);
  const [seasonMode, setSeasonMode] = useState('navidad');
  const [seasonMessage, setSeasonMessage] = useState("¡Feliz Navidad, equipo Global's!");
  const [seasonEffect, setSeasonEffect] = useState(true);
  const [seasonBgStyle, setSeasonBgStyle] = useState('gradient');
  const [seasonColor1, setSeasonColor1] = useState('#B91C1C');
  const [seasonColor2, setSeasonColor2] = useState('#15803D');
  const [seasonCustomEmoji, setSeasonCustomEmoji] = useState('✨');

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
    setFontSizeDefault(cfg.ui_font_size_default || 16);
    setFontSizesByUser(cfg.ui_font_sizes_by_user || {});
    if (cfg.seasonal_theme) {
      const st = cfg.seasonal_theme;
      const preset = SEASON_PRESETS[st.mode] || SEASON_PRESETS.navidad;
      setSeasonMode(st.mode || 'none');
      setSeasonMessage(st.message || '');
      setSeasonEffect(st.effect !== false);
      setSeasonBgStyle(st.bg_style === 'solid' ? 'solid' : 'gradient');
      setSeasonColor1(st.color_1 || st.custom_color || preset.color_1);
      setSeasonColor2(st.color_2 || preset.color_2);
      setSeasonCustomEmoji(st.custom_emoji || '');
    }
  };

  useEffect(() => {
    let mounted = true;
    Promise.all([
      apiFetch('/api/admin/system-config'),
      apiFetch('/api/admin/users').catch(() => ({ users: [] }))
    ])
      .then(([cfgRes, usersRes]) => {
        if (!mounted) return;
        if (cfgRes?.config) hydrate(cfgRes.config);
        if (cfgRes?.services) setServices(cfgRes.services);
        setUsersList((usersRes?.users || []).filter((u) => u.activo && u.rol !== 'pendiente'));
      })
      .catch((err) => {
        if (mounted) setMessage({ type: 'error', text: err.message });
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => { mounted = false; };
  }, []);

  const handleUserFontChange = (uid, rawVal) => {
    setFontSizesByUser((prev) => {
      const next = { ...prev };
      if (!rawVal) {
        delete next[uid];
      } else {
        next[uid] = Number(rawVal);
      }
      return next;
    });
  };

  const handleSeasonModeChange = (nextMode) => {
    setSeasonMode(nextMode);
    const preset = SEASON_PRESETS[nextMode];
    if (preset) {
      setSeasonBgStyle(preset.bg_style);
      setSeasonColor1(preset.color_1);
      setSeasonColor2(preset.color_2);
      const trimmed = seasonMessage.trim();
      const isDefaultOther = Object.values(SEASON_DEFAULT_MESSAGES).includes(trimmed);
      if (!trimmed || isDefaultOther) {
        setSeasonMessage(preset.message);
      }
    }
  };

  const previewTheme = {
    mode: seasonMode,
    bg_style: seasonBgStyle,
    color_1: seasonColor1,
    color_2: seasonColor2,
    custom_color: seasonColor1,
    custom_emoji: seasonCustomEmoji
  };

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
    notificaciones_push_activas: notifsPushActivas,
    ui_font_size_default: Number(fontSizeDefault) || 16,
    ui_font_sizes_by_user: fontSizesByUser,
    seasonal_theme: {
      mode: seasonMode,
      message: seasonMessage.trim(),
      effect: seasonEffect,
      bg_style: seasonBgStyle,
      color_1: seasonColor1 || '#B91C1C',
      color_2: seasonColor2 || '#15803D',
      custom_color: seasonColor1 || '#B91C1C',
      custom_emoji: seasonCustomEmoji.trim()
    }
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
      window.dispatchEvent(new CustomEvent('globals:ui-prefs-changed'));
      setMessage({ type: 'ok', text: 'Configuración guardada y activa en el servidor.' });
    } catch (err) {
      setMessage({ type: 'error', text: err.message || 'No se pudo guardar.' });
    } finally {
      setSaving(false);
    }
  };

  const configuredModels = useMemo(() => {
    const g = linesToList(geminiText).map((id) => ({ provider: 'google', id }));
    const c = linesToList(cohereText).map((id) => ({ provider: 'cohere', id }));
    const q = linesToList(groqText).map((id) => ({ provider: 'groq', id }));
    return [...g, ...c, ...q];
  }, [geminiText, cohereText, groqText]);

  const handleTestAllModels = async () => {
    setTestingAll(true);
    setMessage({ type: '', text: '' });
    try {
      const res = await apiFetch('/api/admin/system-config/test-ai', {
        method: 'POST',
        body: JSON.stringify(buildPayload())
      });
      const next = {};
      for (const r of res?.results || []) {
        next[`${r.provider}:${r.id}`] = r;
      }
      setResultsByKey(next);
    } catch (err) {
      setMessage({ type: 'error', text: err.message || 'No se pudo probar los modelos.' });
    } finally {
      setTestingAll(false);
    }
  };

  const handleTestSingleModel = async (provider, id) => {
    const key = `${provider}:${id}`;
    setTestingKey(key);
    setMessage({ type: '', text: '' });
    try {
      const res = await apiFetch('/api/admin/system-config/test-ai', {
        method: 'POST',
        body: JSON.stringify({
          ...buildPayload(),
          single: { provider, id }
        })
      });
      const one = res?.results?.[0];
      if (one) {
        setResultsByKey((prev) => ({ ...prev, [key]: one }));
      }
    } catch (err) {
      setResultsByKey((prev) => ({
        ...prev,
        [key]: {
          id,
          provider,
          ok: false,
          latencyMs: 0,
          detail: err.message || 'Error probando modelo'
        }
      }));
    } finally {
      setTestingKey('');
    }
  };

  const handleDiscoverModels = async () => {
    setDiscovering(true);
    setMessage({ type: '', text: '' });
    try {
      const res = await apiFetch('/api/admin/system-config/discover-ai');
      setDiscovered(res?.providers || null);
    } catch (err) {
      setMessage({ type: 'error', text: err.message || 'No se pudieron consultar los modelos activos.' });
    } finally {
      setDiscovering(false);
    }
  };

  const handleAddDiscoveredModel = (provider, id) => {
    const appendIfMissing = (currentText, setter) => {
      const existing = linesToList(currentText);
      if (existing.includes(id)) return;
      setter([...existing, id].join('\n'));
    };
    if (provider === 'google') appendIfMissing(geminiText, setGeminiText);
    if (provider === 'cohere') appendIfMissing(cohereText, setCohereText);
    if (provider === 'groq') appendIfMissing(groqText, setGroqText);
  };

  if (loading) {
    return (
      <div className={styles.loading}>
        <Loader2 size={20} className={styles.spin} />
        <span>Cargando configuración...</span>
      </div>
    );
  }

  const serviceItems = services
    ? [
        {
          label: 'Gemini API',
          state: services.geminiKeys > 0 ? 'ok' : 'off',
          detail: services.geminiKeys > 0 ? `${services.geminiKeys} clave(s)` : 'Sin clave'
        },
        {
          label: 'Cohere',
          state: services.cohere ? 'ok' : 'optional',
          detail: services.cohere ? 'Respaldo activo' : 'Opcional (sin clave)'
        },
        {
          label: 'Groq',
          state: services.groq ? 'ok' : 'optional',
          detail: services.groq ? 'Respaldo activo' : 'Opcional (sin clave)'
        },
        {
          label: 'Cloudinary',
          state: services.cloudinary ? 'ok' : 'off',
          detail: services.cloudinary ? 'Configurado' : 'Pendiente'
        },
        {
          label: 'Firebase Push',
          state: services.firebasePush ? 'ok' : 'off',
          detail: services.firebasePush ? 'Activo' : 'Sin credenciales'
        },
        {
          label: 'WhatsApp',
          state: services.whatsapp ? 'ok' : 'off',
          detail: services.whatsapp ? 'Conectado' : 'Desconectado'
        }
      ]
    : [];

  return (
    <form className={styles.wrapper} onSubmit={handleSave}>
      {serviceItems.length > 0 && (
        <section className={styles.section}>
          <div className={styles.sectionHead}>
            <h2>ESTADO DE SERVICIOS</h2>
          </div>
          <div className={styles.servicesGrid}>
            {serviceItems.map((svc) => (
              <div key={svc.label} className={styles.serviceItem}>
                <span
                  className={`${styles.dot} ${
                    svc.state === 'ok'
                      ? styles.dotOk
                      : svc.state === 'optional'
                        ? styles.dotOptional
                        : styles.dotOff
                  }`}
                />
                <div className={styles.serviceText}>
                  <strong>{svc.label}</strong>
                  <span>{svc.detail}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className={styles.section}>
        <div className={styles.sectionHead}>
          <div>
            <h2>MODELOS DE IA</h2>
            <p>Un modelo por línea en orden de prioridad. Admite nombres con prefijo (ej. openai/gpt-oss-20b).</p>
          </div>
          <div className={styles.headActions}>
            <button
              type="button"
              className={styles.testBtn}
              onClick={handleDiscoverModels}
              disabled={discovering}
            >
              {discovering ? <Loader2 size={15} className={styles.spin} /> : <Sparkles size={15} />}
              <span>{discovering ? 'Consultando...' : 'Detectar activos'}</span>
            </button>
            <button
              type="button"
              className={styles.testBtn}
              onClick={handleTestAllModels}
              disabled={testingAll || Boolean(testingKey)}
            >
              {testingAll ? <Loader2 size={15} className={styles.spin} /> : <Play size={15} />}
              <span>{testingAll ? 'Probando todos...' : 'Probar todos'}</span>
            </button>
          </div>
        </div>

        <div className={styles.gridThree}>
          <label className={styles.field}>
            <span>Gemini (Google AI Studio)</span>
            <textarea
              rows={5}
              value={geminiText}
              onChange={(e) => setGeminiText(e.target.value)}
              placeholder="gemini-3.1-flash-lite"
            />
          </label>

          <label className={styles.field}>
            <span>Cohere (respaldo)</span>
            <textarea
              rows={5}
              value={cohereText}
              onChange={(e) => setCohereText(e.target.value)}
              placeholder="command-a-03-2025"
            />
          </label>

          <label className={styles.field}>
            <span>Groq (respaldo)</span>
            <textarea
              rows={5}
              value={groqText}
              onChange={(e) => setGroqText(e.target.value)}
              placeholder="openai/gpt-oss-20b"
            />
          </label>
        </div>

        {discovered && (
          <div className={styles.discoverBox}>
            <div className={styles.discoverHead}>
              <strong>MODELOS DETECTADOS EN TUS CUENTAS</strong>
              <button
                type="button"
                className={styles.closeDiscoverBtn}
                onClick={() => setDiscovered(null)}
                aria-label="Cerrar modelos detectados"
              >
                <X size={15} />
              </button>
            </div>
            <div className={styles.gridThree}>
              {[
                { key: 'google', title: 'Google Gemini', list: linesToList(geminiText) },
                { key: 'cohere', title: 'Cohere', list: linesToList(cohereText) },
                { key: 'groq', title: 'Groq', list: linesToList(groqText) }
              ].map((prov) => {
                const info = discovered[prov.key];
                return (
                  <div key={prov.key} className={styles.discoverCol}>
                    <span className={styles.discoverColTitle}>{prov.title}</span>
                    {!info?.ok ? (
                      <span className={styles.errText}>{info?.error || 'Sin respuesta'}</span>
                    ) : info.models.length === 0 ? (
                      <span className={styles.mutedText}>Sin modelos disponibles</span>
                    ) : (
                      <div className={styles.discoverList}>
                        {info.models.slice(0, 18).map((m) => {
                          const alreadyAdded = prov.list.includes(m.id);
                          return (
                            <div key={m.id} className={styles.discoverRow}>
                              <span className={styles.discoverId} title={m.label || m.id}>
                                {m.id}
                              </span>
                              <button
                                type="button"
                                className={alreadyAdded ? styles.addedBtn : styles.addModelBtn}
                                onClick={() => handleAddDiscoveredModel(prov.key, m.id)}
                                disabled={alreadyAdded}
                              >
                                {alreadyAdded ? <Check size={13} /> : <Plus size={13} />}
                                <span>{alreadyAdded ? 'Listo' : 'Agregar'}</span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {configuredModels.length > 0 && (
          <div className={styles.resultsList}>
            {configuredModels.map((item) => {
              const key = `${item.provider}:${item.id}`;
              const r = resultsByKey[key];
              const isTestingThis = testingKey === key;
              return (
                <div key={key} className={styles.resultRow}>
                  {isTestingThis ? (
                    <Loader2 size={15} className={styles.spin} />
                  ) : r ? (
                    r.ok ? (
                      <CheckCircle2 size={15} className={styles.okIcon} />
                    ) : (
                      <AlertCircle size={15} className={styles.errIcon} />
                    )
                  ) : (
                    <span className={styles.idleDot} />
                  )}
                  <span className={styles.modelId}>{item.id}</span>
                  <span className={styles.provider}>{item.provider}</span>
                  <span className={styles.latency}>{r ? `${r.latencyMs} ms` : '—'}</span>
                  <span className={r ? (r.ok ? styles.okText : styles.errText) : styles.mutedText}>
                    {isTestingThis ? 'Probando...' : r ? r.detail : 'Sin probar'}
                  </span>
                  <button
                    type="button"
                    className={styles.rowTestBtn}
                    onClick={() => handleTestSingleModel(item.provider, item.id)}
                    disabled={testingAll || Boolean(testingKey)}
                    title={`Probar ${item.id}`}
                  >
                    <Play size={12} />
                    <span>Probar</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className={styles.section}>
        <div className={styles.sectionHead}>
          <h2>VOZ, TRANSCRIPCIÓN Y TIEMPOS</h2>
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
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>

          <label className={styles.field}>
            <span>Transcripción Gemini (principal)</span>
            <input
              type="text"
              value={transcribeModel}
              onChange={(e) => setTranscribeModel(e.target.value)}
            />
          </label>

          <label className={styles.field}>
            <span>Groq Whisper (respaldo audio)</span>
            <input
              type="text"
              value={groqWhisperModel}
              onChange={(e) => setGroqWhisperModel(e.target.value)}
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
            <h2>TAMAÑO DE FUENTE</h2>
            <p>Tamaño base para toda la app y ajustes individuales por usuario.</p>
          </div>
        </div>

        <div className={styles.gridTwo}>
          <label className={styles.field}>
            <span>Tamaño global por defecto</span>
            <select
              value={fontSizeDefault}
              onChange={(e) => setFontSizeDefault(Number(e.target.value))}
            >
              {FONT_SIZE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {usersList.length > 0 && (
          <div className={styles.userFontList}>
            {usersList.map((u) => (
              <div key={u.id} className={styles.userFontRow}>
                <div className={styles.userFontInfo}>
                  <strong>{u.nombre || u.email}</strong>
                  <span>{getRoleLabel(u.rol, u.cargo)}</span>
                </div>
                <select
                  value={fontSizesByUser[u.id] || ''}
                  onChange={(e) => handleUserFontChange(u.id, e.target.value)}
                  aria-label={`Tamaño de fuente para ${u.nombre || u.email}`}
                >
                  <option value="">Usar global ({fontSizeDefault} px)</option>
                  {FONT_SIZE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className={styles.section}>
        <div className={styles.sectionHead}>
          <div>
            <h2>MOTIVO DE TEMPORADA</h2>
            <p>Ambientación temporal visible en toda la app y al iniciar sesión.</p>
          </div>
        </div>

        <div className={styles.gridTwo}>
          <label className={styles.field}>
            <span>Temporada activa</span>
            <select value={seasonMode} onChange={(e) => handleSeasonModeChange(e.target.value)}>
              <option value="none">Desactivado (Normal)</option>
              <option value="navidad">Navidad</option>
              <option value="ano_nuevo">Año Nuevo</option>
              <option value="personalizado">Personalizado</option>
            </select>
          </label>

          {seasonMode !== 'none' && (
            <>
              <label className={styles.field}>
                <span>Mensaje para el equipo (opcional)</span>
                <input
                  type="text"
                  maxLength={120}
                  value={seasonMessage}
                  onChange={(e) => setSeasonMessage(e.target.value)}
                  placeholder="Dejar vacío para ocultar la franja de texto"
                />
              </label>

              <label className={styles.field}>
                <span>Estilo de fondo</span>
                <select value={seasonBgStyle} onChange={(e) => setSeasonBgStyle(e.target.value)}>
                  <option value="gradient">Degradado (2 colores)</option>
                  <option value="solid">Color sólido</option>
                </select>
              </label>

              <label className={styles.field}>
                <span>{seasonBgStyle === 'solid' ? 'Color de fondo' : 'Color 1 (inicio)'}</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                  <input
                    type="color"
                    value={seasonColor1}
                    onChange={(e) => setSeasonColor1(e.target.value)}
                    style={{ width: '54px', height: '38px', padding: '0.2rem', cursor: 'pointer', flexShrink: 0 }}
                  />
                  <input
                    type="text"
                    value={seasonColor1}
                    maxLength={7}
                    onChange={(e) => setSeasonColor1(e.target.value)}
                    aria-label="Código hexadecimal color 1"
                  />
                </div>
              </label>

              {seasonBgStyle === 'gradient' && (
                <label className={styles.field}>
                  <span>Color 2 (fin)</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                    <input
                      type="color"
                      value={seasonColor2}
                      onChange={(e) => setSeasonColor2(e.target.value)}
                      style={{ width: '54px', height: '38px', padding: '0.2rem', cursor: 'pointer', flexShrink: 0 }}
                    />
                    <input
                      type="text"
                      value={seasonColor2}
                      maxLength={7}
                      onChange={(e) => setSeasonColor2(e.target.value)}
                      aria-label="Código hexadecimal color 2"
                    />
                  </div>
                </label>
              )}
            </>
          )}

          {seasonMode === 'personalizado' && (
            <label className={styles.field}>
              <span>Ícono o emoji (opcional)</span>
              <input
                type="text"
                maxLength={8}
                value={seasonCustomEmoji}
                onChange={(e) => setSeasonCustomEmoji(e.target.value)}
                placeholder="Ej. 🎉"
              />
            </label>
          )}
        </div>

        {seasonMode !== 'none' && (
          <>
            <div
              style={{
                borderRadius: '8px',
                padding: '0.48rem 0.9rem',
                background: buildSeasonBackground(previewTheme),
                color: getSeasonTextColor(previewTheme),
                fontSize: '0.82rem',
                fontWeight: 600,
                textAlign: 'center'
              }}
            >
              {seasonMode === 'navidad' && '🎄 '}
              {seasonMode === 'ano_nuevo' && '🥂 '}
              {seasonMode === 'personalizado' && seasonCustomEmoji ? `${seasonCustomEmoji} ` : ''}
              {seasonMessage.trim() || 'Vista previa del color en la franja'}
            </div>

            <div className={styles.toggles}>
            <label className={styles.toggleRow}>
              <input
                type="checkbox"
                checked={seasonEffect}
                onChange={(e) => setSeasonEffect(e.target.checked)}
              />
              <div>
                <strong>Efecto ambiental suave</strong>
                <span>
                  {seasonMode === 'navidad'
                    ? 'Copos de nieve sutiles en pantalla sin bloquear toques.'
                    : seasonMode === 'ano_nuevo'
                      ? 'Destellos dorados flotando suavemente.'
                      : 'Partículas suaves con el color de temporada.'}
                </span>
              </div>
            </label>
          </div>
          </>
        )}
      </section>

      <section className={styles.section}>
        <div className={styles.sectionHead}>
          <h2>INTERRUPTORES DE EMERGENCIA</h2>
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
              <span>Responde mensajes entrantes de clientes y registra leads nuevos.</span>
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
              <span>Avisos de tareas, diseños, trabajos y resumen diario de las 8:15 AM.</span>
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
