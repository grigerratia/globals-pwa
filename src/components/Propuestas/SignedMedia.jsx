import { useState, useEffect } from 'react';
import { FileText, Download, ExternalLink } from 'lucide-react';
import { getSignedFileUrl } from '../../services/propuestasService';
import { getCloudinaryThumbUrl, isExternalUrl } from '../../services/mediaService';
import ImageLightbox from '../Common/ImageLightbox';

function useResolvedMediaUrl(path, directUrl = null) {
  const immediate =
    (isExternalUrl(directUrl) && directUrl) ||
    (isExternalUrl(path) && path) ||
    null;

  const [resolved, setResolved] = useState(null);

  useEffect(() => {
    if (immediate || !path) return undefined;
    let active = true;
    getSignedFileUrl(path).then((u) => {
      if (active) setResolved(u);
    });
    return () => { active = false; };
  }, [path, immediate]);

  return immediate || resolved;
}

export function SignedAudio({ path, duracionSeg }) {
  const url = useResolvedMediaUrl(path);

  if (!url) {
    return <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>Cargando audio...</span>;
  }

  const mins = duracionSeg ? Math.floor(duracionSeg / 60) : 0;
  const secs = duracionSeg ? String(duracionSeg % 60).padStart(2, '0') : '';

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', width: '100%' }}>
      <audio controls src={url} preload="metadata" style={{ height: '36px', maxWidth: '100%', flex: 1 }} />
      {duracionSeg > 0 && (
        <span style={{ fontSize: '0.74rem', color: 'var(--ink-secondary)', fontWeight: 500, whiteSpace: 'nowrap' }}>
          {mins}:{secs}
        </span>
      )}
    </div>
  );
}

export function SignedAttachment({ file, compact = false, large = false }) {
  const url = useResolvedMediaUrl(file?.path, file?.url);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const isImage =
    file?.mime?.startsWith('image/') ||
    /\.(png|jpe?g|webp|gif|bmp)$/i.test(file?.nombre || file?.path || file?.url || '');

  if (isImage) {
    const width = large ? '100%' : compact ? '94px' : '155px';
    const height = large ? '220px' : compact ? '94px' : '125px';
    const thumbSrc = url ? getCloudinaryThumbUrl(url, large ? 960 : compact ? 240 : 420) : null;

    return (
      <>
        <button
          type="button"
          onClick={() => url && setLightboxOpen(true)}
          style={{
            display: 'block',
            padding: 0,
            width,
            height,
            borderRadius: '6px',
            overflow: 'hidden',
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-subtle)',
            position: 'relative',
            flexShrink: 0,
            cursor: url ? 'zoom-in' : 'wait'
          }}
          title={file?.nombre || 'Ver imagen'}
        >
          {thumbSrc ? (
            <img
              src={thumbSrc}
              alt={file?.nombre || 'Imagen'}
              loading="lazy"
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
          ) : (
            <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
              Cargando...
            </div>
          )}
        </button>

        {lightboxOpen && url && (
          <ImageLightbox
            src={url}
            alt={file?.nombre || 'Diseño'}
            downloadName={file?.nombre}
            onClose={() => setLightboxOpen(false)}
          />
        )}
      </>
    );
  }

  return (
    <a
      href={url || '#'}
      target="_blank"
      rel="noreferrer"
      download={file?.nombre}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.5rem',
        padding: '0.55rem 0.85rem',
        borderRadius: '6px',
        border: '1px solid var(--border-subtle)',
        background: 'var(--bg-surface)',
        color: 'var(--ink-primary)',
        textDecoration: 'none',
        fontSize: '0.84rem',
        fontWeight: 500,
        maxWidth: '260px'
      }}
    >
      <FileText size={16} color="#F29718" style={{ flexShrink: 0 }} />
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {file?.nombre || 'Archivo'}
      </span>
      {url ? <Download size={14} color="var(--ink-secondary)" /> : <ExternalLink size={14} color="var(--ink-muted)" />}
    </a>
  );
}
