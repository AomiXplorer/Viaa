export interface DownloadableVideoInfo {
  objectUrl: string;
  fileName: string;
  sizeBytes: number;
  sizeLabel: string;
  mimeType: string;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function sanitizeDownloadFilename(title: string): string {
  const cleaned = title
    .replace(/[^\p{L}\p{N}\s_-]+/gu, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 48);
  return `${cleaned || 'viaa-export'}.mp4`;
}

export function createDownloadableVideo(blob: Blob, title: string): DownloadableVideoInfo {
  const objectUrl = URL.createObjectURL(blob);
  return {
    objectUrl,
    fileName: sanitizeDownloadFilename(title),
    sizeBytes: blob.size,
    sizeLabel: formatBytes(blob.size),
    mimeType: blob.type || 'video/mp4',
  };
}

export function triggerVideoDownload(info: DownloadableVideoInfo): void {
  const a = document.createElement('a');
  a.href = info.objectUrl;
  a.download = info.fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function revokeDownloadableVideo(info: DownloadableVideoInfo | null): void {
  if (info?.objectUrl?.startsWith('blob:')) {
    URL.revokeObjectURL(info.objectUrl);
  }
}
