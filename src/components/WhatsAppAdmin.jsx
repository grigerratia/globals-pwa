import { useState, useEffect, useCallback } from 'react';
import { Power, RefreshCw, Send, Smartphone } from 'lucide-react';
import TopHeader from './TopHeader/TopHeader';
import { useAuth } from '../context/AuthContext';
import { canManageWhatsAppConnection } from '../config/roles';
import { apiFetch } from '../services/api';
import styles from './WhatsAppAdmin.module.scss';

export default function WhatsAppAdmin() {
  const { session, profile } = useAuth();
  const canDisconnect = canManageWhatsAppConnection(profile?.rol);

  const [status, setStatus] = useState('LOADING');
  const [qr, setQr] = useState(null);
  const [connectedPhone, setConnectedPhone] = useState(null);
  const [manualDisconnected, setManualDisconnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null); // { type: 'ok'|'err', text }

  const fetchStatus = useCallback(async () => {
    try {
      const data = await apiFetch('/api/whatsapp/status');
      setStatus(data.status || 'DISCONNECTED');
      setQr(data.qr || null);
      setConnectedPhone(data.connectedPhone || null);
      setManualDisconnected(Boolean(data.manualDisconnected));
    } catch (err) {
      setStatus('ERROR');
      setFeedback({ type: 'err', text: err.message || 'No se pudo consultar el estado.' });
    }
  }, []);

  useEffect(() => {
    fetchStatus();
    const interval = setInterval(fetchStatus, 5000);
    return () => clearInterval(interval);
  }, [fetchStatus]);

  const handleDisconnect = async () => {
    if (
      !window.confirm(
        '¿Desconectar el WhatsApp de Global\'s? El bot y los avisos por WhatsApp dejarán de funcionar hasta que vuelvas a escanear el QR.'
      )
    ) {
      return;
    }

    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch('/api/whatsapp/disconnect', { method: 'POST' });
      setFeedback({ type: 'ok', text: 'WhatsApp desconectado y desvinculado correctamente.' });
      await fetchStatus();
    } catch (err) {
      setFeedback({ type: 'err', text: err.message || 'No se pudo desconectar.' });
    } finally {
      setBusy(false);
    }
  };

  const handleReconnect = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch('/api/whatsapp/connect', { method: 'POST' });
      setFeedback({ type: 'ok', text: 'Generando código QR... espera unos segundos.' });
      setTimeout(fetchStatus, 2500);
    } catch (err) {
      setFeedback({ type: 'err', text: err.message || 'No se pudo iniciar la conexión.' });
    } finally {
      setBusy(false);
    }
  };

  const handleTestMessage = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/whatsapp/test', { method: 'POST', body: JSON.stringify({}) });
      setFeedback({ type: 'ok', text: `Mensaje de prueba enviado a ${res.jid.split('@')[0]}.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err.message || 'Falló el envío de prueba.' });
    } finally {
      setBusy(false);
    }
  };

  const pillMap = {
    CONNECTED: { label: 'Conectado', cls: styles.connected },
    QR_READY: { label: 'Esperando QR', cls: styles.qr },
    CONNECTING: { label: 'Conectando...', cls: styles.connecting },
    DISCONNECTED: { label: 'Desconectado', cls: styles.disconnected },
    LOADING: { label: 'Cargando...', cls: styles.connecting },
    ERROR: { label: 'Sin conexión', cls: styles.disconnected }
  };
  const pill = pillMap[status] || pillMap.DISCONNECTED;

  return (
    <div className={styles.page}>
      <TopHeader session={session} currentView="whatsapp" />

      <main className={styles.container}>
        <div className={styles.card}>
          <div className={styles.headerRow}>
            <h1>Conexión WhatsApp</h1>
            <span className={`${styles.statusPill} ${pill.cls}`}>{pill.label}</span>
          </div>

          {feedback && (
            <div className={`${styles.feedback} ${feedback.type === 'ok' ? styles.ok : styles.err}`}>
              {feedback.text}
            </div>
          )}

          {status === 'QR_READY' && qr && (
            <div className={styles.qrContainer}>
              <p>Escanea este código QR desde el WhatsApp de la empresa</p>
              <img src={qr} alt="Código QR WhatsApp" className={styles.qrImage} />
            </div>
          )}

          {status === 'CONNECTED' && (
            <div className={styles.infoBox}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, color: '#0f172a', marginBottom: '0.25rem' }}>
                <Smartphone size={17} color="#16a34a" />
                <span>Bot y notificaciones activos</span>
              </div>
              {connectedPhone && <div>Línea vinculada: <strong>+{connectedPhone}</strong></div>}
            </div>
          )}

          {(status === 'DISCONNECTED' || status === 'ERROR') && (
            <div className={styles.infoBox}>
              {manualDisconnected
                ? 'WhatsApp fue desconectado manualmente. Pulsa "Conectar WhatsApp" para generar un nuevo código QR.'
                : 'WhatsApp está desconectado o desactivado en este entorno.'}
            </div>
          )}

          <div className={styles.actionsRow}>
            {status === 'CONNECTED' && (
              <button
                type="button"
                className={styles.btnTest}
                onClick={handleTestMessage}
                disabled={busy}
              >
                <Send size={15} />
                <span>Enviar WhatsApp de prueba a mi número</span>
              </button>
            )}

            {canDisconnect && (status === 'DISCONNECTED' || status === 'ERROR') && (
              <button
                type="button"
                className={styles.btnConnect}
                onClick={handleReconnect}
                disabled={busy}
              >
                <RefreshCw size={16} />
                <span>{busy ? 'Iniciando...' : 'Conectar WhatsApp / Generar QR'}</span>
              </button>
            )}

            {canDisconnect && (status === 'CONNECTED' || status === 'QR_READY' || status === 'CONNECTING') && (
              <button
                type="button"
                className={styles.btnDisconnect}
                onClick={handleDisconnect}
                disabled={busy}
              >
                <Power size={16} />
                <span>{busy ? 'Desconectando...' : 'Desconectar WhatsApp'}</span>
              </button>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
