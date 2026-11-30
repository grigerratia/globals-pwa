import imageCompression from 'browser-image-compression';

const IMAGE_EXT_REGEX = /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i;

export function isImageFile(file) {
  if (!file) return false;
  if (file.type && file.type.startsWith('image/')) return true;
  return IMAGE_EXT_REGEX.test(file.name || '');
}

function toJpegFileName(name) {
  const base = String(name || `foto-${Date.now()}`).replace(/\.[^.]+$/, '');
  return `${base}.jpg`;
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

async function resizeViaCanvas(file, maxDim, quality) {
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

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Sin contexto 2D');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(source, 0, 0, targetW, targetH);

    const blob = await new Promise((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
    );

    canvas.width = 0;
    canvas.height = 0;

    if (!blob || blob.size === 0) throw new Error('Blob vacío');
    return new File([blob], toJpegFileName(file.name), {
      type: 'image/jpeg',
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
  { maxSizeMB = 0.7, maxWidthOrHeight = 1600, quality = 0.84 } = {}
) {
  if (!file || !isImageFile(file)) return file;

  // 1. Redimensionado directo en canvas (rápido, sin WebWorker, respeta EXIF)
  try {
    let result = await resizeViaCanvas(file, maxWidthOrHeight, quality);
    if (result.size > maxSizeMB * 1024 * 1024) {
      result = await resizeViaCanvas(result, Math.min(maxWidthOrHeight, 1280), 0.74);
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
      fileType: 'image/jpeg'
    });
    if (compressed && compressed.size > 0) {
      return new File([compressed], toJpegFileName(file.name), {
        type: compressed.type || 'image/jpeg',
        lastModified: Date.now()
      });
    }
  } catch (err) {
    console.warn('[safeImageUpload] Compresión omitida, usando original:', err.message);
  }

  // 3. Garantizar MIME válido aunque el teléfono envíe tipo vacío
  if (!file.type) {
    return new File([file], toJpegFileName(file.name), {
      type: 'image/jpeg',
      lastModified: Date.now()
    });
  }
  return file;
}
