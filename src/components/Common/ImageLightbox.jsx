import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { X, Download } from 'lucide-react';
import styles from './ImageLightbox.module.scss';

const MIN_SCALE = 1;
const MAX_SCALE = 5;

function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

function getTouchDistance(t1, t2) {
  const dx = t1.clientX - t2.clientX;
  const dy = t1.clientY - t2.clientY;
  return Math.hypot(dx, dy);
}

export default function ImageLightbox({ src, alt = 'Imagen', downloadName, onClose }) {
  const stageRef = useRef(null);
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const scaleRef = useRef(1);
  const offsetRef = useRef({ x: 0, y: 0 });
  const panRef = useRef({ active: false, startX: 0, startY: 0, originX: 0, originY: 0 });
  const pinchRef = useRef({ active: false, startDist: 0, startScale: 1 });
  const lastTapRef = useRef(0);

  useEffect(() => {
    scaleRef.current = scale;
  }, [scale]);

  useEffect(() => {
    offsetRef.current = offset;
  }, [offset]);

  const applyScale = useCallback((nextScale) => {
    const clamped = clamp(Number(nextScale.toFixed(3)), MIN_SCALE, MAX_SCALE);
    setScale(clamped);
    if (clamped <= 1.02) {
      setScale(1);
      setOffset({ x: 0, y: 0 });
    }
  }, []);

  const toggleZoom = useCallback(() => {
    if (scaleRef.current > 1.05) {
      setScale(1);
      setOffset({ x: 0, y: 0 });
    } else {
      setScale(2.3);
      setOffset({ x: 0, y: 0 });
    }
  }, []);

  // Bloquear scroll del documento y cerrar con Escape
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  // Rueda del ratón y gestos táctiles con passive: false para zoom nativo fluido
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const handleWheel = (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.16 : 0.86;
      applyScale(scaleRef.current * factor);
    };

    const handleTouchStart = (e) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        panRef.current.active = false;
        pinchRef.current = {
          active: true,
          startDist: getTouchDistance(e.touches[0], e.touches[1]),
          startScale: scaleRef.current
        };
      } else if (e.touches.length === 1) {
        const now = Date.now();
        if (now - lastTapRef.current < 280) {
          e.preventDefault();
          toggleZoom();
          lastTapRef.current = 0;
          return;
        }
        lastTapRef.current = now;

        if (scaleRef.current > 1) {
          panRef.current = {
            active: true,
            startX: e.touches[0].clientX,
            startY: e.touches[0].clientY,
            originX: offsetRef.current.x,
            originY: offsetRef.current.y
          };
          setIsDragging(true);
        }
      }
    };

    const handleTouchMove = (e) => {
      if (e.touches.length === 2 && pinchRef.current.active) {
        e.preventDefault();
        const dist = getTouchDistance(e.touches[0], e.touches[1]);
        if (pinchRef.current.startDist > 0) {
          const ratio = dist / pinchRef.current.startDist;
          applyScale(pinchRef.current.startScale * ratio);
        }
      } else if (e.touches.length === 1 && panRef.current.active && scaleRef.current > 1) {
        e.preventDefault();
        const dx = e.touches[0].clientX - panRef.current.startX;
        const dy = e.touches[0].clientY - panRef.current.startY;
        setOffset({ x: panRef.current.originX + dx, y: panRef.current.originY + dy });
      }
    };

    const handleTouchEnd = (e) => {
      if (e.touches.length < 2) {
        pinchRef.current.active = false;
      }
      if (e.touches.length === 0) {
        panRef.current.active = false;
        setIsDragging(false);
      }
    };

    stage.addEventListener('wheel', handleWheel, { passive: false });
    stage.addEventListener('touchstart', handleTouchStart, { passive: false });
    stage.addEventListener('touchmove', handleTouchMove, { passive: false });
    stage.addEventListener('touchend', handleTouchEnd);

    return () => {
      stage.removeEventListener('wheel', handleWheel);
      stage.removeEventListener('touchstart', handleTouchStart);
      stage.removeEventListener('touchmove', handleTouchMove);
      stage.removeEventListener('touchend', handleTouchEnd);
    };
  }, [applyScale, toggleZoom]);

  const handleMouseDown = (e) => {
    if (scaleRef.current <= 1) return;
    e.preventDefault();
    panRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      originX: offsetRef.current.x,
      originY: offsetRef.current.y
    };
    setIsDragging(true);
  };

  const handleMouseMove = (e) => {
    if (!panRef.current.active || scaleRef.current <= 1) return;
    const dx = e.clientX - panRef.current.startX;
    const dy = e.clientY - panRef.current.startY;
    setOffset({ x: panRef.current.originX + dx, y: panRef.current.originY + dy });
  };

  const handleMouseUp = () => {
    if (panRef.current.active) {
      panRef.current.active = false;
      setIsDragging(false);
    }
  };

  if (!src) return null;

  return createPortal(
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.topBar} onClick={(e) => e.stopPropagation()}>
        <div className={styles.titleGroup}>
          <strong>{alt || 'Vista previa'}</strong>
          <span>Rueda del ratón o pellizca con dos dedos para zoom · Doble toque para ajustar</span>
        </div>
        <div className={styles.topActions}>
          <a
            href={src}
            download={downloadName || alt || 'imagen.jpg'}
            target="_blank"
            rel="noreferrer"
            className={styles.iconBtn}
            title="Descargar imagen"
          >
            <Download size={18} />
          </a>
          <button type="button" className={styles.iconBtn} onClick={onClose} aria-label="Cerrar visor">
            <X size={20} />
          </button>
        </div>
      </div>

      <div
        ref={stageRef}
        className={`${styles.stage} ${scale > 1 ? styles.zoomed : ''} ${isDragging ? styles.dragging : ''}`}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={toggleZoom}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
      >
        <img
          src={src}
          alt={alt}
          draggable={false}
          className={styles.image}
          style={{
            transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
            transition: isDragging ? 'none' : 'transform 0.12s ease-out'
          }}
        />
      </div>
    </div>,
    document.body
  );
}
