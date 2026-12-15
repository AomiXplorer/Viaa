import type { CropBox } from './types';

export const MAX_PHOTO_BYTES = 25 * 1024 * 1024; // 25 MB

export interface DecodedPhotoInfo {
  width: number;
  height: number;
  blob: Blob;
}

/**
 * Computes centered aspect-fill normalized crop [u0, v0, u1, v1] matching TemplateViral's `fitSlot`.
 */
export function computeCenterCrop(
  srcWidth: number,
  srcHeight: number,
  slotWidth: number,
  slotHeight: number,
): CropBox {
  const sw = Math.max(1, srcWidth);
  const sh = Math.max(1, srcHeight);
  const tw = Math.max(1, slotWidth);
  const th = Math.max(1, slotHeight);

  const srcAspect = sw / sh;
  const targetAspect = tw / th;

  let cw = 1;
  let ch = 1;
  if (srcAspect > targetAspect) {
    cw = targetAspect / srcAspect;
  } else {
    ch = srcAspect / targetAspect;
  }

  const x0 = (1 - cw) / 2;
  const y0 = (1 - ch) / 2;
  return {
    panX: 0,
    panY: 0,
    zoom: 1,
    uv: [x0, y0, x0 + cw, y0 + ch],
  };
}

/**
 * Computes normalized UV crop box [u0, v0, u1, v1] from user pan (-1..1) and zoom (>= 1).
 */
export function computeCropFromPanZoom(
  srcWidth: number,
  srcHeight: number,
  slotWidth: number,
  slotHeight: number,
  panX: number,
  panY: number,
  zoom: number,
): CropBox {
  const clampedZoom = Math.max(1, Math.min(5, zoom));
  const clampedPanX = Math.max(-1, Math.min(1, panX));
  const clampedPanY = Math.max(-1, Math.min(1, panY));

  const base = computeCenterCrop(srcWidth, srcHeight, slotWidth, slotHeight);
  const baseW = base.uv[2] - base.uv[0];
  const baseH = base.uv[3] - base.uv[1];

  const cw = baseW / clampedZoom;
  const ch = baseH / clampedZoom;

  const slackX = 1 - cw;
  const slackY = 1 - ch;

  // panX = -1 shifts window to left edge (0), +1 shifts to right edge (slackX)
  const u0 = Math.max(0, Math.min(slackX, ((clampedPanX + 1) / 2) * slackX));
  const v0 = Math.max(0, Math.min(slackY, ((clampedPanY + 1) / 2) * slackY));

  return {
    panX: clampedPanX,
    panY: clampedPanY,
    zoom: clampedZoom,
    uv: [u0, v0, u0 + cw, v0 + ch],
  };
}

export function validatePhotoFile(file: File): string | null {
  if (!file) return 'No file selected.';
  if (file.size === 0) return 'Selected file is empty.';
  if (file.size > MAX_PHOTO_BYTES) {
    return 'Photo exceeds 25 MB limit. Please choose a smaller image.';
  }
  const isImage =
    file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|avif|bmp)$/i.test(file.name);
  if (!isImage) {
    return 'Unsupported file type. Please upload JPG, PNG, WebP, or HEIC photos.';
  }
  return null;
}

export async function decodeOrConvertPhoto(file: File): Promise<DecodedPhotoInfo> {
  const validationError = validatePhotoFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  // Try native browser decode first
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const width = bmp.width;
    const height = bmp.height;
    bmp.close();
    if (width > 0 && height > 0) {
      return { width, height, blob: file };
    }
  } catch {
    // Fallback to server-side conversion (e.g. HEIC -> JPEG/PNG via reference /api/convert-media)
  }

  const form = new FormData();
  form.append('file', file);
  const res = await fetch('/api/convert-media?kind=image', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Could not decode or convert this photo.');
  }

  const convertedBlob = await res.blob();
  const bmp = await createImageBitmap(convertedBlob);
  const width = bmp.width;
  const height = bmp.height;
  bmp.close();
  return { width, height, blob: convertedBlob };
}

/**
 * Renders the cropped/zoomed region of an image into an output Blob sized to the target slot.
 * This ensures Alight Motion & CapCut slots receive exact aspect-matched pixels, while also
 * providing [u0, v0, u1, v1] crop metadata for CapCut's fitSlot() draft mutation.
 */
export async function renderCroppedPhotoBlob(
  sourceBlob: Blob,
  crop: CropBox,
  targetWidth: number,
  targetHeight: number,
): Promise<{ blob: Blob; width: number; height: number }> {
  const bmp = await createImageBitmap(sourceBlob, { imageOrientation: 'from-image' });
  try {
    const [u0, v0, u1, v1] = crop.uv;
    const sx = Math.max(0, Math.round(u0 * bmp.width));
    const sy = Math.max(0, Math.round(v0 * bmp.height));
    const sw = Math.max(1, Math.round((u1 - u0) * bmp.width));
    const sh = Math.max(1, Math.round((v1 - v0) * bmp.height));

    // Preserve sharp resolution without exceeding 2160px on long edge
    const scale = Math.min(1, 2160 / Math.max(targetWidth, targetHeight));
    const outW = Math.max(2, Math.round(targetWidth * scale) & ~1);
    const outH = Math.max(2, Math.round(targetHeight * scale) & ~1);

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, outW, outH);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode cropped photo.'))),
        'image/jpeg',
        0.94,
      );
    });

    return { blob, width: outW, height: outH };
  } finally {
    bmp.close();
  }
}
