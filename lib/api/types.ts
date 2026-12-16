export type TemplateApp = 'alight-motion' | 'capcut';

export interface TemplateSummary {
  id: string;
  title: string;
  ai: boolean;
  tier: 'free' | 'pro' | string;
  app: TemplateApp;
  ratio: string;
  width: number;
  height: number;
  duration_s: number;
  slots: number;
  preview: boolean;
  preview_av1?: boolean;
  preview_v?: string;
  package_id?: string;
  projects?: Array<{ id: string; title: string; ratio: string }>;
}

export interface TemplatesCatalogResponse {
  items: TemplateSummary[];
  next: string | null;
  counts: {
    all: number;
    ai: number;
    mine: number;
  };
}

export type SourcePlatform = 'tiktok' | 'youtube' | 'capcut' | 'alight-motion' | 'unknown';

export interface ResolvedPost {
  platform: SourcePlatform | string;
  id: string;
  url: string;
  author: string;
  title: string;
  cover?: string;
  duration_s?: number;
}

export interface ResolvedPreset {
  app: TemplateApp | string;
  id: string;
  link: string;
  raw_url: string;
  title: string;
  found_in?: string;
  label?: string;
  snippet?: string;
  obfuscated?: boolean;
  community_source?: boolean;
  existing_template?: {
    id: string;
    title: string;
    ratio: string;
    status: string;
    projects?: Array<{ id: string; title: string; ratio: string }>;
  };
  awaiting_review?: boolean;
}

export interface ResolveLinkResponse {
  post?: ResolvedPost;
  presets: ResolvedPreset[];
  external_links?: Array<{
    url: string;
    host_label?: string;
    found_in?: string;
    label?: string;
    snippet?: string;
  }>;
  scanned?: {
    caption?: boolean;
    comments?: number;
    replies?: number;
    bio?: boolean;
    chained_youtube?: number;
  };
  error?: string;
}

export interface ResolveQueueStatus {
  position: number;
  state: 'queued' | 'running' | 'done' | string;
}

export interface ImportPresetResponse {
  status: 'exists' | 'queued' | 'building' | 'processing' | 'done' | 'ready' | 'failed' | 'error' | string;
  id?: string;
  template?: string;
  title?: string;
  step?: string;
  position?: number;
  templates?: Array<{ id: string; title: string; ratio: string }>;
  missing_fonts?: string[];
  error?: string;
}

export interface TemplateMetadata extends TemplateSummary {
  custom_cover?: boolean;
  author?: string | null;
  songs?: string[];
  related?: TemplateSummary[];
}

export interface TemplateSlot {
  key: string;
  am_key?: string;
  file?: string;
  materials: string[];
  width: number;
  height: number;
  type: 'photo' | 'video' | string;
  start_us: number;
  duration_us?: number;
  missing?: boolean;
  own?: boolean;
  default?: boolean;
  preview_id?: string;
  images?: string[];
}

export interface TemplateTextItem {
  id: string;
  text: string;
  default?: string;
  label?: string;
  start_us?: number;
}

export interface TemplateJobPayload {
  engine?: 'am' | string;
  scene?: Record<string, unknown>;
  draft?: Record<string, unknown>;
  slots: TemplateSlot[];
  texts?: TemplateTextItem[];
  meta: {
    title: string;
    width: number;
    height: number;
    fps: number;
    duration_s: number;
    renderPlan?: unknown;
  };
  tier: string;
  status: string;
  assetVersion?: string;
  previewVersion?: string;
  amPack?: {
    version: string;
    wire: number;
    size: number;
    count: number;
  };
  mediaIds?: string[];
  proxyMedia?: string[];
  effects?: unknown[];
  mediaBytes?: number;
  effectsVersion?: string;
  effectsBytes?: number;
  expectVisibleExport?: boolean;
}

export interface CropBox {
  /** Normalized pan offset X (-1..1 relative to available slack) */
  panX: number;
  /** Normalized pan offset Y (-1..1 relative to available slack) */
  panY: number;
  /** Zoom multiplier >= 1.0 */
  zoom: number;
  /** Normalized [u0, v0, u1, v1] coordinates sent to reference engine fitSlot / canvas crop */
  uv: [number, number, number, number];
}

export interface SlotMediaState {
  slotKey: string;
  kind?: 'photo' | 'video';
  fileName: string;
  mimeType: string;
  width: number;
  height: number;
  durationUs?: number;
  trimStartSec?: number;
  volume?: number;
  objectUrl: string;
  blob: Blob;
  origBlob: Blob;
  crop: CropBox;
  isCustom: boolean;
}

export interface ExportResolutionOption {
  label: string;
  shortEdge: number;
  width: number;
  height: number;
}

export type RenderPhase =
  | 'idle'
  | 'registering'
  | 'preparing'
  | 'rendering'
  | 'encoding'
  | 'completed'
  | 'failed'
  | 'timeout'
  | 'offline';

export interface RenderJobState {
  jobId: string | null;
  templateId: string;
  templateTitle: string;
  engine: 'am' | 'capcut';
  phase: RenderPhase;
  progress: number | null;
  stageLabel: string;
  width: number;
  height: number;
  fps: number;
  vBitrate: number;
  aBitrate: number;
  estLabel: string;
  startedAt: number;
  completedAt?: number;
  error?: string;
  videoUrl?: string;
  fileSizeBytes?: number;
}
