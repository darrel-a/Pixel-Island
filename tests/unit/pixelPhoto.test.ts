import { describe, expect, it } from 'vitest';
import {
  MAX_PHOTO_BYTES,
  photoFileToPixelDataUrl,
  validatePhotoFile,
} from '../../src/core/pixelPhoto.ts';

describe('pixelPhoto client-side validation', () => {
  it('rejects missing, non-image, SVG, empty, and oversized files gracefully', async () => {
    expect(validatePhotoFile(null)).toMatch(/No image/i);
    expect(validatePhotoFile({ type: 'image/svg+xml', size: 120 })).toMatch(/PNG, JPG, or WebP/i);
    expect(validatePhotoFile({ type: 'text/plain', size: 100 })).toMatch(/PNG, JPG, or WebP/i);
    expect(validatePhotoFile({ type: 'image/png', size: 0 })).toMatch(/under 5 MB/i);
    expect(validatePhotoFile({ type: 'image/jpeg', size: MAX_PHOTO_BYTES + 1 })).toMatch(
      /under 5 MB/i
    );
    expect(validatePhotoFile({ type: 'image/png', size: 1024 })).toBeNull();

    const badRes = await photoFileToPixelDataUrl(null);
    expect(badRes.ok).toBe(false);
  });
});
