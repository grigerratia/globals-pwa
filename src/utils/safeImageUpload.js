import imageCompression from 'browser-image-compression';

const IMAGE_EXT_REGEX = /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i;

let cachedWebpSupport = null;

function supportsWebpEncoding() {
  if (cachedWebpSupport !== null) return cachedWebpSupport;
  if (typeof document === 'undefined') {
    cachedWebpSupport = false;
    return false;
  }
  try {
    const testCanvas = document.createElement('canvas');
    testCanvas.width = 2;
    testCanvas.height = 2;
    cachedWebpSupport = testCanvas.toDataURL('image/webp').startsWith('data:image/webp');
  } catch {
    cachedWebpSupport = false;
  }
  return cachedWebpSupport;
}

export function isImageFile(file) {
  if (!file) return false;
  if (file.type && file.type.startsWith('image/')) return true;
  return IMAGE_EXT_REGEX.test(file.name || '');
}

function replaceExtension(name, mimeType) {
  const ext = mimeType === 'image/webp' ? 'webp' : 'jpg';
  const base = String(name || `foto-${Date.now()}`).replace(/\.[^.]+$/, '');
  return `${base}.${ext}`;
}

function loadHtmlImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve(img);
      } else {
        reject(new Error('Imagen con dimensiones vacías'));
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No se pudo decodificar la imagen'));
    };
    img.src = url;
  });
}

async function resizeViaCanvas(file, maxDim, quality, preferredMime) {
  let source = null;
  let width = 0;
  let height = 0;
  let isBitmap = false;

  if (typeof createImageBitmap === 'function') {
    try {
      source = await createImageBitmap(file);
      width = source.width;
      height = source.height;
      isBitmap = true;
    } catch {
      source = null;
    }
  }

  if (!source) {
    source = await loadHtmlImage(file);
    width = source.naturalWidth || source.width;
    height = source.naturalHeight || source.height;
  }

  try {
    if (!width || !height) throw new Error('Dimensiones inválidas');

    const scale = Math.min(1, maxDim / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;

    const wantWebp = preferredMime === 'image/webp';
    const ctx = canvas.getContext('2d', { alpha: wantWebp });
    if (!ctx) throw new Error('Sin contexto 2D');

    if (!wantWebp) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetW, targetH);
    }
    ctx.drawImage(source, 0, 0, targetW, targetH);

    let outMime = wantWebp ? 'image/webp' : 'image/jpeg';
    let blob = await new Promise((resolve) =>
      canvas.toBlob((b) => resolve(b), outMime, quality)
    );

    // Safari antiguos devuelven PNG silenciosamente cuando no soportan WebP; caer a JPEG
    if (wantWebp && (!blob || blob.type !== 'image/webp')) {
      outMime = 'image/jpeg';
      const jpgCanvas = document.createElement('canvas');
      jpgCanvas.width = targetW;
      jpgCanvas.height = targetH;
      const jpgCtx = jpgCanvas.getContext('2d', { alpha: false });
      if (jpgCtx) {
        jpgCtx.fillStyle = '#FFFFFF';
        jpgCtx.fillRect(0, 0, targetW, targetH);
        jpgCtx.drawImage(source, 0, 0, targetW, targetH);
        blob = await new Promise((resolve) =>
          jpgCanvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
        );
      }
      jpgCanvas.width = 0;
      jpgCanvas.height = 0;
    }

    canvas.width = 0;
    canvas.height = 0;

    if (!blob || blob.size === 0) throw new Error('Blob vacío');
    const finalMime = blob.type || outMime;
    return new File([blob], replaceExtension(file.name, finalMime), {
      type: finalMime,
      lastModified: Date.now()
    });
  } finally {
    if (isBitmap && source && typeof source.close === 'function') {
      source.close();
    }
  }
}

export async function prepareImageFile(
  file,
  { maxSizeMB = 0.25, maxWidthOrHeight = 1280, quality = 0.72 } = {}
) {
  if (!file || !isImageFile(file)) return file;

  const preferredMime = supportsWebpEncoding() ? 'image/webp' : 'image/jpeg';
  const maxBytes = maxSizeMB * 1024 * 1024;

  // 1. Redimensionado directo en canvas a WebP (rápido, sin WebWorker, respeta EXIF)
  try {
    let result = await resizeViaCanvas(file, maxWidthOrHeight, quality, preferredMime);
    if (result.size > maxBytes) {
      result = await resizeViaCanvas(
        result,
        Math.min(maxWidthOrHeight, 1080),
        Math.max(0.55, quality - 0.12),
        result.type
      );
    }
    if (result.size > maxBytes) {
      result = await resizeViaCanvas(
        result,
        Math.min(maxWidthOrHeight, 900),
        0.52,
        result.type
      );
    }
    if (result && result.size > 0) return result;
  } catch (err) {
    console.warn('[safeImageUpload] Canvas fallback:', err.message);
  }

  // 2. Respaldo con browser-image-compression SIN WebWorker
  try {
    const compressed = await imageCompression(file, {
      maxSizeMB,
      maxWidthOrHeight,
      useWebWorker: false,
      fileType: preferredMime
    });
    if (compressed && compressed.size > 0) {
      const finalMime = compressed.type || preferredMime;
      return new File([compressed], replaceExtension(file.name, finalMime), {
        type: finalMime,
        lastModified: Date.now()
      });
    }
  } catch (err) {
    console.warn('[safeImageUpload] Compresión omitida, usando original:', err.message);
  }

  // 3. Garantizar MIME válido aunque el teléfono envíe tipo vacío
  if (!file.type) {
    return new File([file], replaceExtension(file.name, 'image/jpeg'), {
      type: 'image/jpeg',
      lastModified: Date.now()
    });
  }
  return file;
}
