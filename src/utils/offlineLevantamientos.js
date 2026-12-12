import { isImageFile, prepareImageFile } from './safeImageUpload';

const DB_NAME = 'globals_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'pending_levantamientos';
const CACHE_LEVS_KEY = 'globals_cache_levantamientos_v1';
const CACHE_EMPS_KEY = 'globals_cache_empleados_v1';

let activeSyncPromise = null;

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB no disponible en este navegador.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'localId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Error abriendo IndexedDB'));
  });
}

export function isLikelyNetworkError(err) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    (msg.includes('fetch') && msg.includes('abort'))
  );
}

export async function saveOfflineLevantamiento({
  localId = null,
  existingId = null,
  payload,
  newFiles = []
}) {
  const preparedFiles = [];
  for (const rawFile of newFiles) {
    let f = rawFile;
    if (isImageFile(rawFile)) {
      try {
        f = await prepareImageFile(rawFile, { maxSizeMB: 0.25, maxWidthOrHeight: 1280, quality: 0.72 });
      } catch {
        f = rawFile;
      }
    }
    preparedFiles.push({
      name: f.name || rawFile.name || `foto-${Date.now()}.webp`,
      type: f.type || rawFile.type || 'image/webp',
      blob: f
    });
  }

  const id = localId || `offline-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const db = await openDb();

  let existingPendingFiles = [];
  if (localId) {
    const prev = await getOfflineLevantamiento(localId);
    if (prev?.pendingFiles?.length) existingPendingFiles = prev.pendingFiles;
  }

  const record = {
    localId: id,
    existingId: existingId || null,
    payload: {
      ...payload,
      estado: payload.estado || 'pendiente'
    },
    pendingFiles: [...existingPendingFiles, ...preparedFiles],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    syncError: null
  };

  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  window.dispatchEvent(new CustomEvent('globals:offline-queue-changed'));
  return record;
}

export async function getOfflineLevantamiento(localId) {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(localId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function listOfflineLevantamientos() {
  try {
    const db = await openDb();
    const rows = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    return rows.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  } catch {
    return [];
  }
}

export async function deleteOfflineLevantamiento(localId) {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(localId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  window.dispatchEvent(new CustomEvent('globals:offline-queue-changed'));
}

export function mapOfflineToCardItem(row) {
  return {
    id: row.localId,
    localId: row.localId,
    existingId: row.existingId || null,
    isOfflinePending: true,
    syncError: row.syncError || null,
    pendingFiles: row.pendingFiles || [],
    ...row.payload,
    fotos: Array.isArray(row.payload?.fotos) ? row.payload.fotos : [],
    created_at: row.created_at
  };
}

export async function syncPendingLevantamientos(session, saveOnlineFn) {
  if (!session?.user?.id) return { synced: 0, failed: 0 };
  if (typeof navigator !== 'undefined' && !navigator.onLine) return { synced: 0, failed: 0 };
  if (activeSyncPromise) return activeSyncPromise;

  activeSyncPromise = (async () => {
    const pending = await listOfflineLevantamientos();
    if (pending.length === 0) return { synced: 0, failed: 0 };

    let synced = 0;
    let failed = 0;

    for (const item of pending) {
      try {
        const files = (item.pendingFiles || []).map(
          (pf) => new File([pf.blob], pf.name, { type: pf.type || 'image/jpeg' })
        );

        await saveOnlineFn({
          session,
          existingId: item.existingId || null,
          payload: item.payload,
          newFiles: files
        });

        await deleteOfflineLevantamiento(item.localId);
        synced++;
      } catch (err) {
        failed++;
        try {
          const db = await openDb();
          await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            tx.objectStore(STORE_NAME).put({
              ...item,
              syncError: err?.message || 'Error al sincronizar'
            });
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
          });
        } catch {
          // Ignorar fallo secundario en IndexedDB
        }
      }
    }

    window.dispatchEvent(
      new CustomEvent('globals:levantamientos-synced', { detail: { synced, failed } })
    );
    window.dispatchEvent(new CustomEvent('globals:offline-queue-changed'));
    return { synced, failed };
  })().finally(() => {
    activeSyncPromise = null;
  });

  return activeSyncPromise;
}

export function cacheOnlineLevantamientos(items) {
  try {
    localStorage.setItem(CACHE_LEVS_KEY, JSON.stringify((items || []).slice(0, 80)));
  } catch {
    // Cuota de localStorage llena o bloqueada
  }
}

export function getCachedOnlineLevantamientos() {
  try {
    const raw = localStorage.getItem(CACHE_LEVS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function cacheEmpleados(list) {
  try {
    localStorage.setItem(CACHE_EMPS_KEY, JSON.stringify(list || []));
  } catch {
    // Cuota de localStorage llena o bloqueada
  }
}

export function getCachedEmpleados() {
  try {
    const raw = localStorage.getItem(CACHE_EMPS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}
