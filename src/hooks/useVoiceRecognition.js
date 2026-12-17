import { useState, useEffect, useRef, useCallback } from 'react';
import { apiFetch } from '../services/api';

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result ? reader.result.split(',')[1] : '');
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// 16 kbps Opus: voz clara para dictados largos (~120 KB/min; 5 min ≈ 600 KB)
const VOICE_BITRATE_BPS = 16000;

export function useVoiceRecognition(onVoiceEnd) {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const onVoiceEndRef = useRef(onVoiceEnd);
  const abortRef = useRef(false);
  const timerRef = useRef(null);
  const elapsedRef = useRef(0);

  useEffect(() => {
    onVoiceEndRef.current = onVoiceEnd;
  }, [onVoiceEnd]);

  useEffect(() => {
    return () => {
      clearInterval(timerRef.current);
    };
  }, []);

  const startListening = useCallback(async () => {
    setError(null);
    setTranscript('');
    audioChunksRef.current = [];
    abortRef.current = false;
    elapsedRef.current = 0;
    setElapsedSeconds(0);
    clearInterval(timerRef.current);

    try {
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          }
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      const mimeType =
        (MediaRecorder.isTypeSupported('audio/webm;codecs=opus') && 'audio/webm;codecs=opus') ||
        (MediaRecorder.isTypeSupported('audio/webm') && 'audio/webm') ||
        (MediaRecorder.isTypeSupported('audio/mp4') && 'audio/mp4') ||
        '';

      let mediaRecorder;
      try {
        const recOpts = mimeType
          ? { mimeType, audioBitsPerSecond: VOICE_BITRATE_BPS }
          : { audioBitsPerSecond: VOICE_BITRATE_BPS };
        mediaRecorder = new MediaRecorder(stream, recOpts);
      } catch {
        mediaRecorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      }
      mediaRecorderRef.current = mediaRecorder;

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) audioChunksRef.current.push(event.data);
      };

      mediaRecorder.onstop = async () => {
        clearInterval(timerRef.current);
        setIsListening(false);
        const finalMime = mediaRecorder.mimeType || mimeType || 'audio/webm';
        const audioBlob = new Blob(audioChunksRef.current, { type: finalMime });
        const durationSec = Math.max(1, elapsedRef.current);
        stream.getTracks().forEach((track) => track.stop());

        if (audioChunksRef.current.length === 0 || abortRef.current) return;

        setTranscript('Transcribiendo audio...');

        try {
          const audioBase64 = await blobToBase64(audioBlob);
          const data = await apiFetch('/api/ai/transcribe', {
            method: 'POST',
            timeoutMs: 60000,
            body: JSON.stringify({ audioBase64, mimeType: finalMime })
          });

          if (data?.text) {
            setTranscript(data.text);
            if (onVoiceEndRef.current) {
              onVoiceEndRef.current(data.text, {
                audioBlob,
                mimeType: finalMime,
                durationSec
              });
            }
          } else {
            setError('No se pudo transcribir el audio.');
          }
        } catch (err) {
          console.warn('[Transcribe API] Error:', err.message);
          setError('No se pudo transcribir el audio.');
        }
      };

      mediaRecorder.start(1000);
      setIsListening(true);
      timerRef.current = setInterval(() => {
        elapsedRef.current += 1;
        setElapsedSeconds(elapsedRef.current);
      }, 1000);
    } catch (err) {
      setError(`No se pudo acceder al micrófono: ${err.message}`);
    }
  }, []);

  const stopListening = useCallback((abort = false) => {
    abortRef.current = abort;
    clearInterval(timerRef.current);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
  }, []);

  return {
    isListening,
    transcript,
    error,
    elapsedSeconds,
    startListening,
    stopListening,
    setTranscript
  };
}
