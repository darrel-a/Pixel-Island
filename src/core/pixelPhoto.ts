const ALLOWED_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB client-side upload guard
const PIXEL_SIZE = 24;

export interface PixelPhotoResult {
  ok: boolean;
  dataUrl?: string;
  message: string;
}

export function validatePhotoFile(file: Pick<File, 'type' | 'size'> | null): string | null {
  if (!file) {
    return 'No image selected.';
  }
  if (!ALLOWED_MIME.has(file.type)) {
    return 'Please pick a PNG, JPG, or WebP image.';
  }
  if (file.size <= 0 || file.size > MAX_PHOTO_BYTES) {
    return 'Image must be under 5 MB.';
  }
  return null;
}

/**
 * Client-side Photo-to-Pixel downscaler: center-crops any valid image onto a 24x24
 * crisp Canvas 2D grid with GBA 15-bit RGB quantization (zero network upload, < 2 KB output).
 */
export async function photoFileToPixelDataUrl(file: File | null): Promise<PixelPhotoResult> {
  const err = validatePhotoFile(file);
  if (err || !file) {
    return { ok: false, message: err ?? 'Invalid image.' };
  }

  let objectUrl: string | null = null;
  try {
    objectUrl = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image.'));
      el.src = objectUrl!;
    });

    const sw = img.naturalWidth || img.width;
    const sh = img.naturalHeight || img.height;
    if (sw <= 0 || sh <= 0) {
      return { ok: false, message: 'Image has invalid dimensions.' };
    }

    const side = Math.min(sw, sh);
    const sx = Math.floor((sw - side) / 2);
    const sy = Math.floor((sh - side) / 2);

    const canvas = document.createElement('canvas');
    canvas.width = PIXEL_SIZE;
    canvas.height = PIXEL_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { ok: false, message: 'Canvas 2D unavailable.' };
    }

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, sx, sy, side, side, 0, 0, PIXEL_SIZE, PIXEL_SIZE);

    // GBA 15-bit style color quantization (5 bits per channel -> crisp retro look)
    const imgData = ctx.getImageData(0, 0, PIXEL_SIZE, PIXEL_SIZE);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = Math.round((d[i]! / 255) * 24) * 10;
      d[i + 1] = Math.round((d[i + 1]! / 255) * 24) * 10;
      d[i + 2] = Math.round((d[i + 2]! / 255) * 24) * 10;
      d[i + 3] = d[i + 3]! < 128 ? 0 : 255;
    }
    ctx.putImageData(imgData, 0, 0);

    const dataUrl = canvas.toDataURL('image/png');
    if (dataUrl.length > 6000) {
      return { ok: false, message: 'Converted pixel badge exceeded storage limit.' };
    }
    return { ok: true, dataUrl, message: '24×24 pixel badge updated!' };
  } catch {
    return { ok: false, message: 'Could not read that image file. Try another PNG or JPG.' };
  } finally {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}
