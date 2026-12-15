import { apiFetch } from '../api';

export async function sendDinamoMessage(textMessage, { reset = false } = {}) {
  try {
    const data = await apiFetch('/api/ai/dinamo', {
      method: 'POST',
      body: JSON.stringify({ message: textMessage, reset })
    });

    if (data?.mutated && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('globals:proyectos-changed'));
      window.dispatchEvent(new CustomEvent('globals:pendientes-changed'));
      window.dispatchEvent(new CustomEvent('globals:leads-changed'));
      window.dispatchEvent(new CustomEvent('globals:levantamientos-changed'));
      window.dispatchEvent(new CustomEvent('globals:propuestas-changed'));
    }

    return data?.reply || 'No recibí respuesta del servidor.';
  } catch (err) {
    console.error('[Dinamo Client] Error:', err.message);
    return err.message || 'Ocurrió un error al conectar con Dinamo.';
  }
}

export async function resetDinamoSession() {
  try {
    await apiFetch('/api/ai/dinamo/reset', { method: 'POST' });
  } catch {
    // Silencioso
  }
}
