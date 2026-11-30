import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Camera, X, RefreshCw, Check, RotateCcw, Image as ImageIcon } from 'lucide-react';
import { prepareImageFile } from '../../utils/safeImageUpload';
import styles from './CameraCaptureModal.module.scss';

export default function CameraCaptureModal({
  onCapture,
  onClose,
  title = 'Tomar foto',
  maxWidthOrHeight = 1600
}) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const [facingMode, setFacingMode] = useState('environment');
  const [cameraReady, setCameraReady] = useState(false);
  const [starting, setStarting] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [captured, setCaptured] = useState(null); // { file, url }
  const [processing, setProcessing] = useState(false);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try { track.stop(); } catch {}
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(async (mode) => {
    stopStream();
    setStarting(true);
    setCameraReady(false);
    setErrorMsg('');

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStarting(false);
      setErrorMsg('Tu navegador no permite abrir la cámara en directo aquí. Usa el botón de abajo para abrir la cámara del teléfono.');
      return;
    }

    try {
      let stream = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1600 },
            height: { ideal: 1200 }
          },
          audio: false
        });
      } catch {
        // Respaldo si el dispositivo no soporta facingMode exacto (ej. webcam de PC)
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }

      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        stopStream();
        return;
      }

      video.srcObject = stream;
      video.setAttribute('playsinline', 'true');
      video.muted = true;

      await new Promise((resolve) => {
        const onReady = () => {
          video.removeEventListener('loadedmetadata', onReady);
          resolve();
        };
        if (video.readyState >= 1) resolve();
        else video.addEventListener('loadedmetadata', onReady);
      });

      await video.play();

      // Esperar a que exista un frame real (evita captura negra al iniciar)
      let tries = 0;
      while (tries < 20 && (!video.videoWidth || !video.videoHeight)) {
        await new Promise((r) => setTimeout(r, 80));
        tries++;
      }

      if (video.videoWidth > 0 && video.videoHeight > 0) {
        setCameraReady(true);
      } else {
        setErrorMsg('La cámara no entregó imagen. Usa la cámara nativa del teléfono abajo.');
      }
    } catch (err) {
      const denied = err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
      setErrorMsg(
        denied
          ? 'Permiso de cámara bloqueado. Habilítalo en el navegador o usa la cámara nativa abajo.'
          : 'No se pudo iniciar la cámara en directo. Usa la cámara nativa del teléfono abajo.'
      );
    } finally {
      setStarting(false);
    }
  }, [stopStream]);

  useEffect(() => {
    if (!captured) {
      startCamera(facingMode);
    }
    return () => {
      stopStream();
    };
  }, [facingMode, captured, startCamera, stopStream]);

  useEffect(() => {
    return () => {
      if (captured?.url) URL.revokeObjectURL(captured.url);
    };
  }, [captured]);

  const handleSnap = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    setProcessing(true);
    try {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const scale = Math.min(1, maxWidthOrHeight / Math.max(vw, vh));
      const w = Math.max(1, Math.round(vw * scale));
      const h = Math.max(1, Math.round(vh * scale));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(video, 0, 0, w, h);

      const blob = await new Promise((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.86)
      );
      canvas.width = 0;
      canvas.height = 0;

      if (!blob || blob.size === 0) {
        setErrorMsg('No se pudo capturar la foto. Intenta de nuevo.');
        return;
      }

      const file = new File([blob], `foto-${Date.now()}.jpg`, {
        type: 'image/jpeg',
        lastModified: Date.now()
      });
      const url = URL.createObjectURL(file);
      stopStream();
      setCaptured({ file, url });
    } catch {
      setErrorMsg('Error al tomar la foto. Intenta nuevamente.');
    } finally {
      setProcessing(false);
    }
  };

  const handleNativeFallback = async (e) => {
    const raw = e.target.files?.[0];
    e.target.value = '';
    if (!raw) return;

    setProcessing(true);
    try {
      const cleanFile = await prepareImageFile(raw, {
        maxSizeMB: 0.7,
        maxWidthOrHeight
      });
      stopStream();
      onCapture(cleanFile);
      onClose();
    } catch {
      setErrorMsg('No se pudo procesar la imagen seleccionada.');
    } finally {
      setProcessing(false);
    }
  };

  const handleConfirm = () => {
    if (!captured?.file) return;
    stopStream();
    onCapture(captured.file);
    onClose();
  };

  const handleRetake = () => {
    if (captured?.url) URL.revokeObjectURL(captured.url);
    setCaptured(null);
  };

  return createPortal(
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <h3>
            <Camera size={18} />
            <span>{title}</span>
          </h3>
          <button type="button" className={styles.closeBtn} onClick={onClose} aria-label="Cerrar cámara">
            <X size={20} />
          </button>
        </div>

        <div className={styles.viewport}>
          {captured ? (
            <img src={captured.url} alt="Vista previa" className={styles.previewImg} />
          ) : (
            <>
              <video ref={videoRef} autoPlay playsInline muted />
              {(starting || errorMsg) && (
                <div className={styles.statusOverlay}>
                  {starting ? (
                    <>
                      <div className={styles.spinner} />
                      <p>Iniciando cámara...</p>
                    </>
                  ) : (
                    <>
                      <p>{errorMsg}</p>
                      <label className={styles.fallbackLabel}>
                        <Camera size={17} />
                        <span>Abrir cámara del teléfono</span>
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          onChange={handleNativeFallback}
                          disabled={processing}
                        />
                      </label>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <div className={styles.controls}>
          {captured ? (
            <>
              <button type="button" className={styles.iconControlBtn} onClick={handleRetake}>
                <RotateCcw size={16} />
                <span>Repetir</span>
              </button>
              <button type="button" className={styles.confirmBtn} onClick={handleConfirm}>
                <Check size={18} />
                <span>Usar esta foto</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={styles.iconControlBtn}
                onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
                disabled={starting || Boolean(errorMsg)}
                title="Cambiar cámara"
              >
                <RefreshCw size={16} />
                <span>Voltear</span>
              </button>

              <button
                type="button"
                className={styles.captureBtn}
                onClick={handleSnap}
                disabled={!cameraReady || processing}
              >
                <Camera size={18} />
                <span>{processing ? 'Capturando...' : 'Capturar'}</span>
              </button>

              <label className={styles.nativeLinkBtn} title="Elegir de galería">
                <ImageIcon size={16} />
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleNativeFallback}
                  disabled={processing}
                />
              </label>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
