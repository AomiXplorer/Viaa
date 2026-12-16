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

export const MAX_VIDEO_BYTES = 250 * 1024 * 1024; // 250 MB

export function isImageFile(file: { type?: string; name?: string } | null | undefined): boolean {
  if (!file) return false;
  const t = (file.type || '').toLowerCase();
  if (t.startsWith('image/')) return true;
  return /\.(jpe?g|png|webp|heic|heif|avif|bmp|gif)$/i.test(file.name || '');
}

export function isVideoFile(file: { type?: string; name?: string } | null | undefined): boolean {
  if (!file) return false;
  const t = (file.type || '').toLowerCase();
  if (t.startsWith('video/')) return true;
  return /\.(mp4|mov|webm|m4v|3gp|mkv|avi|ts)$/i.test(file.name || '');
}

export function validateMediaFile(file: File): {
  valid: boolean;
  kind?: 'photo' | 'video';
  error?: string;
} {
  if (!file) return { valid: false, error: 'Pilih file foto atau video.' };
  if (file.size === 0) return { valid: false, error: 'File yang dipilih kosong.' };
  if (isVideoFile(file)) {
    if (file.size > MAX_VIDEO_BYTES) {
      return { valid: false, error: 'Ukuran video melebihi batas 250 MB.' };
    }
    return { valid: true, kind: 'video' };
  }
  if (isImageFile(file)) {
    if (file.size > MAX_PHOTO_BYTES) {
      return { valid: false, error: 'Ukuran foto melebihi batas 25 MB.' };
    }
    return { valid: true, kind: 'photo' };
  }
  return {
    valid: false,
    error: 'Format tidak didukung. Pilih foto (JPG, PNG, WebP, HEIC) atau video (MP4, MOV, WebM).',
  };
}

export interface DecodedVideoInfo {
  width: number;
  height: number;
  durationUs: number;
  blob: Blob;
  fileName: string;
  mimeType: string;
}

async function readBrowserVideoMeta(blob: Blob): Promise<{
  width: number;
  height: number;
  durationUs: number;
}> {
  const url = URL.createObjectURL(blob);
  const v = document.createElement('video');
  v.muted = true;
  v.defaultMuted = true;
  v.playsInline = true;
  v.preload = 'metadata';
  v.src = url;
  try {
    await new Promise<void>((resolve, reject) => {
      let done = false;
      const fin = (fn: () => void) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        v.onloadedmetadata = null;
        v.onerror = null;
        fn();
      };
      const timer = setTimeout(() => fin(() => reject(new Error('Timeout membaca metadata video.'))), 6000);
      v.onloadedmetadata = () => fin(() => resolve());
      v.onerror = () => fin(() => reject(new Error('Format video ini tidak didukung browser ini.')));
    });
    if (!v.videoWidth || !v.videoHeight) {
      throw new Error('Dimensi video tidak valid.');
    }
    const durS = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    return {
      width: v.videoWidth,
      height: v.videoHeight,
      durationUs: Math.round(durS * 1e6),
    };
  } finally {
    try {
      v.pause();
      v.removeAttribute('src');
      v.load();
    } catch {
      // ignore cleanup errors
    }
    setTimeout(() => URL.revokeObjectURL(url), 500);
  }
}

export async function probeOrConvertVideo(file: File): Promise<DecodedVideoInfo> {
  const check = validateMediaFile(file);
  if (!check.valid || check.kind !== 'video') {
    throw new Error(check.error || 'Pilih file video yang valid.');
  }

  try {
    const meta = await readBrowserVideoMeta(file);
    return {
      ...meta,
      blob: file,
      fileName: file.name || 'video.mp4',
      mimeType: file.type || 'video/mp4',
    };
  } catch {
    // Fallback to server-side MP4 transcoding via /api/convert-media?kind=video
  }

  const form = new FormData();
  form.append('file', file);
  const res = await fetch('/api/convert-media?kind=video', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(
      err.error || 'Format video ini tidak didukung browser ini. Coba pilih video MP4 lain.',
    );
  }
  const convertedBlob = await res.blob();
  const baseName = (file.name || 'video').replace(/\.[^.]+$/, '');
  const convertedFile = new File([convertedBlob], `${baseName}.mp4`, { type: 'video/mp4' });
  const meta = await readBrowserVideoMeta(convertedFile);
  return {
    ...meta,
    blob: convertedFile,
    fileName: convertedFile.name,
    mimeType: 'video/mp4',
  };
}

export interface TrimWindowMetrics {
  slotDurSec: number;
  videoDurSec: number;
  maxStartSec: number;
  canSlide: boolean;
  isShort: boolean;
  missingSec: number;
  clampedStartSec: number;
  shownEndSec: number;
  winPct: number;
  leftPct: number;
  rightPct: number;
}

export function computeTrimWindowMetrics(params: {
  videoDurSec: number;
  slotDurSec: number;
  trimStartSec: number;
}): TrimWindowMetrics {
  const videoDurSec =
    Number.isFinite(params.videoDurSec) && params.videoDurSec > 0 ? params.videoDurSec : 0;
  const slotDurSec = Math.max(0.1, Number(params.slotDurSec) || videoDurSec || 3);
  const isShort = videoDurSec > 0 && videoDurSec < slotDurSec - 0.05;
  const missingSec = isShort ? Math.max(0.1, slotDurSec - videoDurSec) : 0;
  const maxStartSec = Math.max(0, videoDurSec - slotDurSec);
  const canSlide = maxStartSec > 0.02;
  const clampedStartSec = Math.max(0, Math.min(maxStartSec, Number(params.trimStartSec) || 0));
  const shownEndSec =
    videoDurSec > 0 ? Math.min(videoDurSec, clampedStartSec + slotDurSec) : slotDurSec;
  const winPct = videoDurSec > 0 ? Math.min(100, (slotDurSec / videoDurSec) * 100) : 100;
  const leftPct =
    videoDurSec > 0
      ? Math.max(0, Math.min(100 - winPct, (clampedStartSec / videoDurSec) * 100))
      : 0;
  const rightPct = Math.max(0, 100 - leftPct - winPct);

  return {
    slotDurSec,
    videoDurSec,
    maxStartSec,
    canSlide,
    isShort,
    missingSec,
    clampedStartSec,
    shownEndSec,
    winPct,
    leftPct,
    rightPct,
  };
}

function gcd(a: number, b: number): number {
  let x = Math.round(Math.abs(a));
  let y = Math.round(Math.abs(b));
  while (y) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

export function formatAspectRatioLabel(w: number, h: number): string {
  if (!w || !h) return '1:1';
  const g = gcd(w, h);
  const rw = Math.round(w / g);
  const rh = Math.round(h / g);
  if (rw <= 20 && rh <= 20) return `${rw}:${rh}`;
  return `${(w / h).toFixed(2)}:1`;
}

export function cropBoxFromUv(
  uv: [number, number, number, number],
  srcWidth: number,
  srcHeight: number,
  slotWidth: number,
  slotHeight: number,
): CropBox {
  const base = computeCenterCrop(srcWidth, srcHeight, slotWidth, slotHeight);
  const baseW = Math.max(1e-4, base.uv[2] - base.uv[0]);
  const baseH = Math.max(1e-4, base.uv[3] - base.uv[1]);
  const u0 = Math.max(0, Math.min(1, uv[0]));
  const v0 = Math.max(0, Math.min(1, uv[1]));
  const u1 = Math.max(u0 + 1e-4, Math.min(1, uv[2]));
  const v1 = Math.max(v0 + 1e-4, Math.min(1, uv[3]));
  const zoom = Math.max(1, Math.min(5, baseW / Math.max(1e-4, u1 - u0)));
  const cw = baseW / zoom;
  const ch = baseH / zoom;
  const slackX = 1 - cw;
  const slackY = 1 - ch;
  const panX = slackX > 1e-4 ? Math.max(-1, Math.min(1, (u0 / slackX) * 2 - 1)) : 0;
  const panY = slackY > 1e-4 ? Math.max(-1, Math.min(1, (v0 / slackY) * 2 - 1)) : 0;
  return { panX, panY, zoom, uv: [u0, v0, u1, v1] };
}
