import { useState, useEffect, useRef, useCallback } from 'react';
import { Mic, X, Loader2, Sparkles, Volume2, VolumeX, Square, RotateCcw } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import styles from './DinamoAgent.module.scss';
import { useVoiceRecognition } from '../../hooks/useVoiceRecognition';
import { sendDinamoMessage, resetDinamoSession } from '../../services/ai/dinamoService';
import { apiFetchRaw } from '../../services/api';

function pcmToWavBlob(pcmBytes, sampleRate = 24000) {
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const dataLen = pcmBytes.length;
  view.setUint32(0, 0x52494646, false);
  view.setUint32(4, 36 + dataLen, true);
  view.setUint32(8, 0x57415645, false);
  view.setUint32(12, 0x666d7420, false);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  view.setUint32(36, 0x64617461, false);
  view.setUint32(40, dataLen, true);

  const combined = new Uint8Array(44 + dataLen);
  combined.set(new Uint8Array(header), 0);
  combined.set(pcmBytes, 44);
  return new Blob([combined], { type: 'audio/wav' });
}

function cleanTextForSpeech(text) {
  if (!text) return '';
  return text
    .replace(/\[WIDGET:[^\]]+\]/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`{1,3}[^`]*`{1,3}/g, '')
    .replace(/^[\s*•-]+\s*/gm, '')
    .replace(/[*_#~>]/g, '')
    .replace(/([\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF])/g, '')
    .replace(/\s*[·|—–]\s*/g, ', ')
    .replace(/\n+/g, '. ')
    .replace(/\.\s*,/g, ',')
    .replace(/\.{2,}/g, '.')
    .replace(/\s+/g, ' ')
    .trim();
}

function chunkText(text, maxChars = 350) {
  const sentences = text.match(/[^.!?\n]+[.!?\n]*/g) || [text];
  const chunks = [];
  let currentChunk = '';
  for (const s of sentences) {
    const trimmed = s.trim();
    if (!trimmed) continue;
    if (!currentChunk) currentChunk = trimmed;
    else if ((currentChunk + ' ' + trimmed).length <= maxChars) currentChunk += ' ' + trimmed;
    else {
      chunks.push(currentChunk);
      currentChunk = trimmed;
    }
  }
  if (currentChunk) chunks.push(currentChunk);
  return chunks.length > 0 ? chunks : [text];
}

export default function DinamoAgent({ onClose }) {
  const [processing, setProcessing] = useState(false);
  const [aiResponse, setAiResponse] = useState('');
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [widgetDias, setWidgetDias] = useState('');
  const [widgetMotivo, setWidgetMotivo] = useState('');

  const audioRef = useRef(null);
  const audioQueueRef = useRef([]);
  const isPlayingRef = useRef(false);
  const currentFetchIdRef = useRef(0);
  const lastVoiceMetaRef = useRef(null);

  const stopSpeaking = useCallback(() => {
    window.speechSynthesis.cancel();
    currentFetchIdRef.current += 1;
    audioQueueRef.current = [];
    isPlayingRef.current = false;
    if (audioRef.current) {
      audioRef.current.pause();
      if (audioRef.current._blobUrl) URL.revokeObjectURL(audioRef.current._blobUrl);
      audioRef.current = null;
    }
    setIsSpeaking(false);
  }, []);

  const fallbackBrowserSpeak = (textToSpeak, fetchId) => {
    if (fetchId !== currentFetchIdRef.current || isMuted || !textToSpeak.trim()) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(textToSpeak);
    const voices = window.speechSynthesis.getVoices();
    const latamPriority = ['es-ve', 'es-co', 'es-mx', 'es-419', 'es-us'];
    const selectedVoice =
      latamPriority
        .map((pref) => voices.find((v) => String(v.lang || '').toLowerCase().startsWith(pref)))
        .find(Boolean) ||
      voices.find((v) => String(v.lang || '').toLowerCase().startsWith('es'));
    if (selectedVoice) {
      utterance.voice = selectedVoice;
      utterance.lang = selectedVoice.lang;
    } else {
      utterance.lang = 'es-419';
    }
    utterance.rate = 1.05;
    utterance.onstart = () => setIsSpeaking(true);
    utterance.onend = () => { if (fetchId === currentFetchIdRef.current) setIsSpeaking(false); };
    utterance.onerror = () => { if (fetchId === currentFetchIdRef.current) setIsSpeaking(false); };
    window.speechSynthesis.speak(utterance);
  };

  const playNext = (fetchId) => {
    if (fetchId !== currentFetchIdRef.current) return;
    if (audioQueueRef.current.length > 0) {
      const audio = audioQueueRef.current.shift();
      audioRef.current = audio;
      isPlayingRef.current = true;
      setIsSpeaking(true);

      const cleanup = () => {
        if (audio._blobUrl) URL.revokeObjectURL(audio._blobUrl);
        isPlayingRef.current = false;
        playNext(fetchId);
      };
      audio.onended = cleanup;
      audio.onerror = cleanup;
      audio.play().catch(cleanup);
    } else {
      isPlayingRef.current = false;
      setIsSpeaking(false);
    }
  };

  const fetchServerAudio = async (textChunk, fetchId) => {
    if (fetchId !== currentFetchIdRef.current) return null;
    try {
      const response = await apiFetchRaw('/api/ai/tts', {
        method: 'POST',
        body: JSON.stringify({ input: textChunk })
      });
      if (!response.ok) return null;

      const mimeType = response.headers.get('content-type') || 'audio/wav';
      const buf = await response.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const audioBlob =
        mimeType.includes('pcm') || mimeType.includes('L16')
          ? pcmToWavBlob(bytes, 24000)
          : new Blob([bytes], { type: mimeType });

      const audioUrl = URL.createObjectURL(audioBlob);
      const audio = new Audio(audioUrl);
      audio._blobUrl = audioUrl;
      return audio;
    } catch {
      return null;
    }
  };

  async function speak(text) {
    stopSpeaking();
    const fetchId = currentFetchIdRef.current;

    if (isMuted) return;
    const cleanText = cleanTextForSpeech(text);
    if (!cleanText) return;

    setIsSpeaking(true);
    const chunks = chunkText(cleanText, 650);
    let fallbackText = '';

    for (let i = 0; i < chunks.length; i++) {
      if (fetchId !== currentFetchIdRef.current) break;
      const audio = await fetchServerAudio(chunks[i], fetchId);
      if (fetchId !== currentFetchIdRef.current) {
        if (audio?._blobUrl) URL.revokeObjectURL(audio._blobUrl);
        break;
      }
      if (audio) {
        audioQueueRef.current.push(audio);
        if (!isPlayingRef.current) playNext(fetchId);
      } else {
        fallbackText = chunks.slice(i).join(' ');
        break;
      }
    }

    if (fallbackText && fetchId === currentFetchIdRef.current) {
      const scheduleFallback = () => {
        if (fetchId !== currentFetchIdRef.current) return;
        if (isPlayingRef.current || audioQueueRef.current.length > 0) {
          setTimeout(scheduleFallback, 250);
        } else {
          fallbackBrowserSpeak(fallbackText, fetchId);
        }
      };
      scheduleFallback();
    }
  }

  const handleProcessCommand = async (text, audioMeta = null) => {
    setProcessing(true);
    setAiResponse('');
    setWidgetDias('');
    setWidgetMotivo('');

    if (audioMeta?.audioBlob) {
      lastVoiceMetaRef.current = {
        audioMeta,
        transcript: text,
        at: Date.now()
      };
    }

    const recentVoice =
      !audioMeta &&
      lastVoiceMetaRef.current &&
      Date.now() - lastVoiceMetaRef.current.at < 180_000
        ? lastVoiceMetaRef.current
        : null;

    const effectiveAudioMeta = audioMeta || recentVoice?.audioMeta || null;
    const effectiveTranscript = audioMeta
      ? text
      : recentVoice
      ? `${recentVoice.transcript}\n${text}`
      : null;

    try {
      const responseText = await sendDinamoMessage(text, {
        voiceTranscript: effectiveTranscript,
        audioMeta: effectiveAudioMeta
      });
      setAiResponse(responseText);
      speak(responseText);
    } catch (err) {
      console.error(err);
      const errMsg = 'Error de conexión con Dinamo.';
      setAiResponse(errMsg);
      speak(errMsg);
    }
    setProcessing(false);
  };

  const {
    isListening,
    transcript,
    error,
    elapsedSeconds,
    startListening,
    stopListening,
    setTranscript
  } = useVoiceRecognition((finalText, audioMeta) => {
    handleProcessCommand(finalText, audioMeta);
  });

  const formattedElapsed = `${String(Math.floor(elapsedSeconds / 60)).padStart(2, '0')}:${String(elapsedSeconds % 60).padStart(2, '0')}`;

  useEffect(() => {
    startListening();
    const clearSavedVoice = () => {
      lastVoiceMetaRef.current = null;
    };
    window.addEventListener('globals:pendientes-changed', clearSavedVoice);

    return () => {
      window.removeEventListener('globals:pendientes-changed', clearSavedVoice);
      stopListening(true);
      stopSpeaking();
    };
  }, [startListening, stopListening, stopSpeaking]);

  useEffect(() => {
    window.speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices();
  }, []);

  const handleManualSubmit = (e) => {
    if (e.key === 'Enter' && transcript.trim()) {
      stopListening(true);
      const textToSend = transcript;
      setTranscript('');
      handleProcessCommand(textToSend);
    }
  };

  const toggleMute = () => {
    if (!isMuted) {
      stopSpeaking();
    }
    setIsMuted(!isMuted);
  };

  const resetAndListenAgain = () => {
    stopSpeaking();
    setAiResponse('');
    setTranscript('');
    startListening();
  };

  const handleResetConversation = () => {
    stopListening(true);
    stopSpeaking();
    lastVoiceMetaRef.current = null;
    setAiResponse('');
    setTranscript('');
    setWidgetDias('');
    setWidgetMotivo('');
    resetDinamoSession();
  };

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className={styles.btnReset}
          onClick={handleResetConversation}
          title="Nueva conversación"
          aria-label="Nueva conversación"
        >
          <RotateCcw size={17} />
        </button>
        <button type="button" className={styles.btnClose} onClick={onClose} aria-label="Cerrar">
          <X size={24} />
        </button>

        <div className={styles.header}>
          <div className={styles.avatar}>
            <Sparkles size={28} color="#fff" />
          </div>
          <h3>Dinamo IA</h3>
          <p>{isListening ? `Escuchando... ${formattedElapsed}` : processing ? 'Procesando comando...' : 'Asistente en espera'}</p>
        </div>

        <div className={styles.chatArea}>
          {error && <div className={styles.error}>{error}</div>}

          <div className={styles.inputBox}>
            <input
              type="text"
              value={transcript}
              onChange={(e) => {
                if (isListening) stopListening(true);
                setTranscript(e.target.value);
              }}
              onKeyDown={handleManualSubmit}
              placeholder="Habla o escribe tu orden..."
              disabled={processing}
            />
            <button
              className={`${styles.btnSendText} ${isListening ? styles.btnSendListening : ''}`}
              disabled={processing || (!isListening && !transcript.trim())}
              onClick={() => {
                if (isListening) {
                  stopListening();
                } else {
                  const textToSend = transcript;
                  setTranscript('');
                  handleProcessCommand(textToSend);
                }
              }}
            >
              {isListening ? <Loader2 size={18} className={styles.spin} /> : <Sparkles size={18} />}
            </button>
          </div>

          {processing && (
            <div className={styles.processing}>
              <Loader2 className={styles.spin} size={24} /> Consultando base de datos...
            </div>
          )}

          {aiResponse && (() => {
            const hasConfirm = aiResponse.includes('[WIDGET:CONFIRM_CHECKBOXES]');
            const hasDias = aiResponse.includes('[WIDGET:INPUT_DIAS]');
            const hasMotivo = aiResponse.includes('[WIDGET:INPUT_MOTIVO]');
            const cleanResponse = aiResponse.replace(/\[WIDGET:[^\]]+\]/g, '').trim();

            return (
              <div className={styles.response}>
                <div className={styles.avatarIndicatorGroup}>
                  <button onClick={toggleMute} className={styles.muteButton} title={isMuted ? 'Activar voz' : 'Silenciar voz'}>
                    {isMuted ? <VolumeX size={24} /> : <Volume2 size={24} />}
                  </button>
                  {!isMuted && isSpeaking && (
                    <div className={styles.soundWaves}>
                      <span></span><span></span><span></span>
                    </div>
                  )}
                </div>

                <div style={{ flex: 1 }}>
                  <div className={styles.markdownResponse}>
                    <ReactMarkdown>{cleanResponse}</ReactMarkdown>
                  </div>

                  {(hasConfirm || hasDias || hasMotivo) && (
                    <div className={styles.widgetContainer}>
                      {hasConfirm && (
                        <div className={styles.widgetButtons}>
                          <button onClick={() => handleProcessCommand('Sí, confirmo y apruebo las casillas/hoja. Procede con el movimiento.')} className={styles.btnWidgetConfirm}>
                            Sí, confirmar
                          </button>
                          <button onClick={() => handleProcessCommand('No, cancela la acción.')} className={styles.btnWidgetCancel}>
                            No, cancelar
                          </button>
                        </div>
                      )}
                      {hasDias && (
                        <div className={styles.widgetInputForm}>
                          <input
                            type="number"
                            value={widgetDias}
                            onChange={(e) => setWidgetDias(e.target.value)}
                            placeholder="Ingresa los días..."
                            min="1"
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && widgetDias) handleProcessCommand(`Tomará aproximadamente ${widgetDias} días.`);
                            }}
                          />
                          <button onClick={() => widgetDias && handleProcessCommand(`Tomará aproximadamente ${widgetDias} días.`)}>
                            Enviar Días
                          </button>
                        </div>
                      )}
                      {hasMotivo && (
                        <div className={styles.widgetInputForm}>
                          <input
                            type="text"
                            value={widgetMotivo}
                            onChange={(e) => setWidgetMotivo(e.target.value)}
                            placeholder="Escribe el motivo..."
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && widgetMotivo.trim()) handleProcessCommand(`El motivo es: ${widgetMotivo.trim()}`);
                            }}
                          />
                          <button onClick={() => widgetMotivo.trim() && handleProcessCommand(`El motivo es: ${widgetMotivo.trim()}`)}>
                            Enviar Motivo
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}
        </div>

        <div className={styles.controls}>
          {!isListening && !processing && (
            <button type="button" className={styles.btnListen} onClick={resetAndListenAgain}>
              <Mic size={22} /> Hablar
            </button>
          )}
          {isListening && (
            <div className={styles.recordingControls}>
              <button
                type="button"
                className={`${styles.btnListen} ${styles.btnStop}`}
                onClick={() => stopListening(false)}
              >
                <Square size={16} fill="currentColor" /> Detener y enviar ({formattedElapsed})
              </button>
              <button
                type="button"
                className={styles.btnCancelRec}
                onClick={() => stopListening(true)}
              >
                Cancelar
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
