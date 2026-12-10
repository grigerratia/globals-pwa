import { supabase } from '../supabase';

const BACKEND_URL = (
  import.meta.env.VITE_BACKEND_URL ||
  import.meta.env.VITE_API_URL ||
  'https://globals-backend-no9i.onrender.com'
).replace(/\/$/, '');

async function getAccessToken() {
  const { data } = await supabase.auth.getSession();
  return data?.session?.access_token || null;
}

async function performAuthenticatedFetch(url, options = {}) {
  const { timeoutMs = 45000, ...fetchOptions } = options;
  const token = await getAccessToken();
  const isFormData = fetchOptions.body instanceof FormData;

  const headers = {
    ...(fetchOptions.headers || {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  };

  if (!isFormData && fetchOptions.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, {
      ...fetchOptions,
      headers,
      signal: fetchOptions.signal || controller.signal
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error('El servidor tardó demasiado en responder. Intenta de nuevo.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function apiFetch(path, options = {}) {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const response = await performAuthenticatedFetch(`${BACKEND_URL}${cleanPath}`, options);

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json().catch(() => ({}))
    : await response.text().catch(() => '');

  if (!response.ok) {
    let errMsg = typeof data === 'object' ? data.error || data.message : String(data || '');
    if (errMsg.trim().startsWith('<')) {
      const preMatch = errMsg.match(/<pre>([\s\S]*?)<\/pre>/i);
      errMsg = preMatch
        ? `Servicio no disponible en el servidor (${preMatch[1].trim()}). Verifica que el backend esté actualizado.`
        : `Error del servidor (HTTP ${response.status}).`;
    }
    throw new Error(errMsg || `Error HTTP ${response.status}`);
  }

  return data;
}

export async function apiFetchRaw(path, options = {}) {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return performAuthenticatedFetch(`${BACKEND_URL}${cleanPath}`, options);
}

export async function edgeFetch(path, options = {}) {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return performAuthenticatedFetch(cleanPath, options);
}

export { BACKEND_URL };
