import { apiFetch } from '../api';
import { supabase } from '../../supabase';
import { uploadMediaFile } from '../mediaService';

async function attachAudioToPendientes(pendienteIds = [], audioMeta = null) {
  if (!Array.isArray(pendienteIds) || pendienteIds.length === 0) return;
  if (!audioMeta?.audioBlob || audioMeta.audioBlob.size === 0) return;

  try {
    const cleanMime = String(audioMeta.mimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm';
    const ext = cleanMime.includes('mp4') || cleanMime.includes('m4a')
      ? 'm4a'
      : cleanMime.includes('ogg')
      ? 'ogg'
      : 'webm';
    const fileName = `audio-dinamo-${Date.now()}.${ext}`;
    const audioFile = new File([audioMeta.audioBlob], fileName, { type: cleanMime });

    const uploaded = await uploadMediaFile(audioFile, {
      folder: 'pendientes/audio',
      resourceType: 'video',
      fileName
    });

    const audioEntry = {
      kind: 'audio',
      nombre: 'Audio de Dinamo',
      url: uploaded.url,
      path: uploaded.url,
      public_id: uploaded.public_id,
      resource_type: uploaded.resource_type || 'video',
      provider: 'cloudinary',
      mime: cleanMime,
      duration: audioMeta.durationSec || null,
      size: uploaded.bytes || audioMeta.audioBlob.size || 0,
      uploaded_at: new Date().toISOString()
    };

    for (const pendId of pendienteIds) {
      const { data: existing } = await supabase
        .from('pendientes')
        .select('imagenes')
        .eq('id', pendId)
        .single();
      const prevMedia = Array.isArray(existing?.imagenes) ? existing.imagenes : [];
      await supabase
        .from('pendientes')
        .update({
          imagenes: [...prevMedia, audioEntry],
          updated_at: new Date().toISOString()
        })
        .eq('id', pendId);
    }
  } catch (err) {
    console.warn('[Dinamo Client] No se pudo adjuntar el audio al pendiente:', err?.message);
  }
}

export async function sendDinamoMessage(
  textMessage,
  { reset = false, voiceTranscript = null, audioMeta = null } = {}
) {
  try {
    const data = await apiFetch('/api/ai/dinamo', {
      method: 'POST',
      timeoutMs: 45000,
      body: JSON.stringify({
        message: textMessage,
        reset,
        ...(voiceTranscript ? { voiceTranscript } : {})
      })
    });

    if (data?.createdPendienteIds?.length > 0 && audioMeta?.audioBlob) {
      await attachAudioToPendientes(data.createdPendienteIds, audioMeta);
    }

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
