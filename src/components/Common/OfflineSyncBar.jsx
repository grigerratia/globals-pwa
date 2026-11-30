import { useState, useEffect, useCallback } from 'react';
import { WifiOff, CloudUpload, RefreshCw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { saveLevantamiento } from '../../services/levantamientosService';
import {
  listOfflineLevantamientos,
  syncPendingLevantamientos
} from '../../utils/offlineLevantamientos';

export default function OfflineSyncBar() {
  const { session, isOnline, showToast } = useAuth();
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);

  const refreshCount = useCallback(async () => {
    const rows = await listOfflineLevantamientos();
    setPendingCount(rows.length);
  }, []);

  const runSync = useCallback(async () => {
    if (!session?.user?.id || !navigator.onLine) return;
    const rows = await listOfflineLevantamientos();
    if (rows.length === 0) {
      setPendingCount(0);
      return;
    }

    setSyncing(true);
    try {
      const { synced } = await syncPendingLevantamientos(session, saveLevantamiento);
      await refreshCount();
      if (synced > 0) {
        showToast(
          'Levantamientos sincronizados',
          `Se subi${synced === 1 ? 'ó 1 hoja pendiente' : `eron ${synced} hojas pendientes`} automáticamente.`
        );
      }
    } finally {
      setSyncing(false);
    }
  }, [session, refreshCount, showToast]);

  useEffect(() => {
    refreshCount();
    const onQueueChange = () => refreshCount();
    window.addEventListener('globals:offline-queue-changed', onQueueChange);
    return () => window.removeEventListener('globals:offline-queue-changed', onQueueChange);
  }, [refreshCount]);

  useEffect(() => {
    if (isOnline && session?.user?.id) {
      runSync();
    }
  }, [isOnline, session?.user?.id, runSync]);

  if (isOnline && pendingCount === 0 && !syncing) return null;

  return (
    <div
      style={{
        position: 'fixed',
        top: '62px',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 1400,
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.55rem',
        padding: '0.42rem 0.85rem',
        borderRadius: '6px',
        background: !isOnline ? '#4C5664' : '#FFF7EB',
        color: !isOnline ? '#FFFFFF' : '#C46F00',
        border: !isOnline ? '1px solid #39424E' : '1px solid #FAD59B',
        boxShadow: '0 6px 18px rgba(76, 86, 100, 0.16)',
        fontSize: '0.8rem',
        fontWeight: 500,
        maxWidth: '92vw'
      }}
    >
      {!isOnline ? (
        <>
          <WifiOff size={14} style={{ flexShrink: 0 }} />
          <span>
            Sin internet · Puedes crear levantamientos
            {pendingCount > 0 ? ` (${pendingCount} pendiente${pendingCount > 1 ? 's' : ''})` : ''}
          </span>
        </>
      ) : syncing ? (
        <>
          <RefreshCw size={14} style={{ flexShrink: 0 }} />
          <span>Subiendo {pendingCount} levantamiento(s) guardados sin conexión...</span>
        </>
      ) : (
        <>
          <CloudUpload size={14} style={{ flexShrink: 0 }} />
          <span>{pendingCount} levantamiento(s) pendiente(s) de subir</span>
          <button
            type="button"
            onClick={runSync}
            style={{
              border: 'none',
              background: '#F29718',
              color: '#FFFFFF',
              borderRadius: '4px',
              padding: '0.2rem 0.55rem',
              fontSize: '0.76rem',
              fontWeight: 600,
              cursor: 'pointer'
            }}
          >
            Subir ahora
          </button>
        </>
      )}
    </div>
  );
}
