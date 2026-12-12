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

export function useVoiceRecognition(onVoiceEnd) {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState(null);

  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const onVoiceEndRef = useRef(onVoiceEnd);
  const abortRef = useRef(false);

  useEffect(() => {
    onVoiceEndRef.current = onVoiceEnd;
  }, [onVoiceEnd]);

  const startListening = useCallback(async () => {
    setError(null);
    setTranscript('');
    audioChunksRef.current = [];
    abortRef.current = false;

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
      const mediaRecorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) audioChunksRef.current.push(event.data);
      };

      mediaRecorder.onstop = async () => {
        setIsListening(false);
        const audioBlob = new Blob(audioChunksRef.current, { type: mimeType });
        stream.getTracks().forEach((track) => track.stop());

        if (audioChunksRef.current.length === 0 || abortRef.current) return;

        setTranscript('Transcribiendo audio...');

        try {
          const audioBase64 = await blobToBase64(audioBlob);
          const data = await apiFetch('/api/ai/transcribe', {
            method: 'POST',
            body: JSON.stringify({ audioBase64, mimeType })
          });

          if (data?.text) {
            setTranscript(data.text);
            if (onVoiceEndRef.current) onVoiceEndRef.current(data.text);
          } else {
            setError('No se pudo transcribir el audio.');
          }
        } catch (err) {
          console.warn('[Transcribe API] Error:', err.message);
          setError('No se pudo transcribir el audio.');
        }
      };

      mediaRecorder.start();
      setIsListening(true);
    } catch (err) {
      setError(`No se pudo acceder al micrófono: ${err.message}`);
    }
  }, []);

  const stopListening = useCallback((abort = false) => {
    abortRef.current = abort;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
  }, []);

  return { isListening, transcript, error, startListening, stopListening, setTranscript };
}
