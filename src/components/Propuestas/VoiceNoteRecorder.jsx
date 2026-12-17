import { useState, useRef, useEffect, useMemo } from 'react';
import { Mic, Square, Trash2 } from 'lucide-react';
import styles from './VoiceNoteRecorder.module.scss';

function formatSeconds(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function getBestAudioMimeType() {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus'
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || '';
}

export default function VoiceNoteRecorder({
  value,
  onChange,
  onRecorded,
  onClear,
  disabled = false,
  label = 'Grabar nota de voz'
}) {
  const [isRecording, setIsRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState('');
  const [internalValue, setInternalValue] = useState(null);

  const effectiveValue = value !== undefined ? value : internalValue;

  const emitChange = (nextVal) => {
    if (value === undefined) setInternalValue(nextVal);
    onChange?.(nextVal);
    if (nextVal) onRecorded?.(nextVal);
    else onClear?.();
  };

  const mediaRecorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const elapsedRef = useRef(0);
  const canceledRef = useRef(false);

  const previewUrl = useMemo(
    () => (effectiveValue?.blob ? URL.createObjectURL(effectiveValue.blob) : null),
    [effectiveValue]
  );

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      clearInterval(timerRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const startRecording = async () => {
    setError('');
    chunksRef.current = [];
    canceledRef.current = false;
    elapsedRef.current = 0;
    setElapsed(0);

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
      streamRef.current = stream;

      const mimeType = getBestAudioMimeType();
      let recorder;
      try {
        const recOptions = mimeType
          ? { mimeType, audioBitsPerSecond: 16000 }
          : { audioBitsPerSecond: 16000 };
        recorder = new MediaRecorder(stream, recOptions);
      } catch {
        recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      }
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        clearInterval(timerRef.current);
        setIsRecording(false);
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;

        if (canceledRef.current || chunksRef.current.length === 0) return;

        const finalMime = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: finalMime });
        emitChange({ blob, duration: Math.max(1, elapsedRef.current) });
      };

      recorder.start();
      setIsRecording(true);
      timerRef.current = setInterval(() => {
        elapsedRef.current += 1;
        setElapsed(elapsedRef.current);
      }, 1000);
    } catch (err) {
      setError(`No se pudo abrir el micrófono: ${err.message}`);
    }
  };

  const stopRecording = (cancel = false) => {
    canceledRef.current = cancel;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
  };

  return (
    <div className={styles.recorderBox}>
      {!isRecording && !previewUrl && (
        <button
          type="button"
          className={styles.idleBtn}
          onClick={startRecording}
          disabled={disabled}
        >
          <Mic size={19} />
          <span>{label}</span>
        </button>
      )}

      {isRecording && (
        <div className={styles.recordingBar}>
          <div className={styles.recIndicator}>
            <span className={styles.redDot} />
            <span>Grabando... {formatSeconds(elapsed)}</span>
          </div>
          <div className={styles.recActions}>
            <button
              type="button"
              className={styles.btnCancelRec}
              onClick={() => stopRecording(true)}
              title="Descartar grabación"
            >
              <Trash2 size={16} />
            </button>
            <button
              type="button"
              className={styles.btnStopRec}
              onClick={() => stopRecording(false)}
            >
              <Square size={14} fill="currentColor" />
              <span>Listo</span>
            </button>
          </div>
        </div>
      )}

      {!isRecording && previewUrl && (
        <div className={styles.previewBar}>
          <audio controls src={previewUrl} preload="metadata" />
          <span className={styles.durationTag}>{formatSeconds(effectiveValue?.duration || 0)}</span>
          <button
            type="button"
            className={styles.btnRemovePreview}
            onClick={() => emitChange(null)}
            disabled={disabled}
            title="Eliminar nota de voz"
          >
            <Trash2 size={17} />
          </button>
        </div>
      )}

      {error && <p className={styles.errorMsg}>{error}</p>}
    </div>
  );
}
