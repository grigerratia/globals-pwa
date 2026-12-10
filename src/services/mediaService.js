import { apiFetch } from './api';
import { supabase } from '../supabase';

export function isExternalUrl(value) {
  return typeof value === 'string' && /^https?:\/\//i.test(value);
}

export function isCloudinaryUrl(value) {
  return typeof value === 'string' && value.includes('res.cloudinary.com/');
}

/**
 * Devuelve una versión optimizada de entrega (f_auto, q_auto, ancho limitado)
 * para miniaturas de imágenes alojadas en Cloudinary.
 * Para archivos que no sean imágenes de Cloudinary devuelve la URL sin cambios.
 */
export function getCloudinaryThumbUrl(url, width = 480) {
  if (!isCloudinaryUrl(url) || !url.includes('/image/upload/')) return url;
  // Evitar duplicar transformaciones si ya existen
  if (/\/image\/upload\/[^/]*f_auto/.test(url)) return url;
  return url.replace('/image/upload/', `/image/upload/f_auto,q_auto:eco,w_${width},c_limit/`);
}

export function extractCloudinaryMeta(item) {
  if (!item) return null;

  if (typeof item === 'string') {
    if (!isCloudinaryUrl(item)) return null;
    return { url: item };
  }

  const publicId = item.public_id || item.publicId || '';
  const resourceType = item.resource_type || item.resourceType || '';
  const url = item.url || (isCloudinaryUrl(item.path) ? item.path : '');

  if (publicId) {
    return {
      publicId,
      resourceType: resourceType || (item.mime?.startsWith('audio/') || item.type?.startsWith('audio/') ? 'video' : 'image'),
      url
    };
  }
  if (url && isCloudinaryUrl(url)) {
    return { url };
  }
  return null;
}

/**
 * Sube cualquier archivo o blob directamente a Cloudinary usando una firma segura
 * emitida por globals-backend.
 */
export async function uploadMediaFile(
  fileOrBlob,
  { folder = 'general', resourceType = 'auto', fileName = null } = {}
) {
  const sig = await apiFetch('/api/media/sign-upload', {
    method: 'POST',
    body: JSON.stringify({ folder, resourceType })
  });

  const uploadUrl = `https://api.cloudinary.com/v1_1/${sig.cloudName}/${sig.resourceType}/upload`;
  const formData = new FormData();

  if (fileName) {
    formData.append('file', fileOrBlob, fileName);
  } else {
    formData.append('file', fileOrBlob);
  }
  formData.append('api_key', String(sig.apiKey));
  formData.append('timestamp', String(sig.timestamp));
  formData.append('signature', String(sig.signature));
  formData.append('folder', String(sig.folder));

  const response = await fetch(uploadUrl, {
    method: 'POST',
    body: formData
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.secure_url) {
    throw new Error(data?.error?.message || `Error subiendo archivo a Cloudinary (HTTP ${response.status})`);
  }

  return {
    url: data.secure_url,
    path: data.secure_url,
    public_id: data.public_id,
    resource_type: data.resource_type,
    bytes: data.bytes || fileOrBlob?.size || 0,
    format: data.format || '',
    provider: 'cloudinary'
  };
}

/**
 * Elimina archivos tanto en Cloudinary como en buckets antiguos de Supabase Storage
 * (compatibilidad retroactiva con archivos previos a la migración).
 */
export async function deleteMediaItems(items = [], legacySupabaseBucket = null) {
  const cloudItems = [];
  const legacyPaths = [];

  for (const item of items) {
    if (!item) continue;
    const cloudMeta = extractCloudinaryMeta(item);
    if (cloudMeta) {
      cloudItems.push(cloudMeta);
      continue;
    }

    const rawPath = typeof item === 'string' ? item : item.path;
    if (rawPath && !isExternalUrl(rawPath)) {
      legacyPaths.push(rawPath);
    }
  }

  const tasks = [];

  if (cloudItems.length > 0) {
    tasks.push(
      apiFetch('/api/media/delete', {
        method: 'POST',
        body: JSON.stringify({ items: cloudItems })
      }).catch((err) => {
        console.warn('[Media] No se pudo limpiar en Cloudinary:', err.message);
      })
    );
  }

  if (legacyPaths.length > 0 && legacySupabaseBucket) {
    tasks.push(
      supabase.storage
        .from(legacySupabaseBucket)
        .remove([...new Set(legacyPaths)])
        .catch(() => {})
    );
  }

  if (tasks.length > 0) {
    await Promise.all(tasks);
  }
}
