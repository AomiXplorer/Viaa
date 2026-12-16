import type {
  CropBox,
  SlotMediaState,
  TemplateJobPayload,
  TemplateSlot,
} from './types';

export interface EditorTextOverride {
  id: string;
  text: string;
}

export interface PersistedEditorSnapshot {
  templateId: string;
  slotOrder: string[];
  crops: Record<string, CropBox>;
  texts: Record<string, string>;
  updatedAt: number;
}

const EDITOR_STORAGE_PREFIX = 'viaa:editor:';

export function isAlightMotionJob(job: TemplateJobPayload | null | undefined): boolean {
  return job?.engine === 'am';
}

export function reorderSlotOrder(order: string[], fromIdx: number, toIdx: number): string[] {
  if (
    fromIdx < 0 ||
    toIdx < 0 ||
    fromIdx >= order.length ||
    toIdx >= order.length ||
    fromIdx === toIdx
  ) {
    return order;
  }
  const next = [...order];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

export function swapSlotMediaMap(
  slots: TemplateSlot[],
  files: Map<string, SlotMediaState>,
  keyA: string,
  keyB: string,
): Map<string, SlotMediaState> {
  if (keyA === keyB) return files;
  const next = new Map(files);
  const entryA = next.get(keyA);
  const entryB = next.get(keyB);

  if (entryB) {
    next.set(keyA, { ...entryB, slotKey: keyA });
  } else {
    next.delete(keyA);
  }

  if (entryA) {
    next.set(keyB, { ...entryA, slotKey: keyB });
  } else {
    next.delete(keyB);
  }

  // Ensure no stale references outside valid slot keys
  const validKeys = new Set(slots.map((s) => s.key));
  for (const k of next.keys()) {
    if (!validKeys.has(k)) next.delete(k);
  }
  return next;
}

export interface AmSlotEntry {
  file: Blob;
  origFile: Blob;
  name: string;
  info: {
    width: number;
    height: number;
    kind: 'photo' | 'video';
    durationUs?: number;
  };
  crop: [number, number, number, number] | null;
  trimStartSec: number;
  volume: number;
}

interface AmSceneNode {
  frames?: number;
  fps?: number;
  root?: AmSceneNode;
  layers?: Array<{
    start?: number;
    stop?: number;
    kind?: string;
    content?: {
      scene?: AmSceneNode;
      media?: { file?: string };
    };
    clips?: Array<Record<string, unknown>>;
  }>;
}

/**
 * Fixed duration (seconds) a template slot requires on the timeline (works for both AM & CapCut),
 * matching TemplateViral's `slotDurationSec()`.
 */
export function computeSlotDurationSec(
  job: TemplateJobPayload | null | undefined,
  slot: TemplateSlot | null | undefined,
): number {
  if (!slot) return 3;

  if (isAlightMotionJob(job) && (job?.scene as AmSceneNode | undefined)?.root) {
    const scene = job!.scene as AmSceneNode;
    const fps = scene.fps || 30;
    const mergeGap = Math.max(2, Math.round(fps * 0.1));
    const targetKeys = new Set([slot.am_key, slot.key].filter((x): x is string => Boolean(x)));
    const ivs: Array<[number, number]> = [];

    const walk = (node: AmSceneNode | undefined, parentOff: number, parentSpan: number) => {
      for (const layer of node?.layers || []) {
        const vs = Math.max(0, Number(layer.start) || 0);
        const ve = Math.min(parentSpan, Number(layer.stop) || 0);
        if (ve <= vs) continue;
        const gs = parentOff + vs;
        const ge = parentOff + ve;
        const c = layer.content || {};
        if (layer.kind === 'embed' && c.scene) {
          walk(c.scene, gs, ve - vs);
        } else if (layer.kind === 'shape' && c.media?.file && targetKeys.has(c.media.file)) {
          ivs.push([gs, ge]);
        }
        for (const clip of layer.clips || []) {
          walk({ layers: [clip as NonNullable<AmSceneNode['layers']>[number]] }, gs, ve - vs);
        }
      }
    };

    walk(scene.root, 0, scene.frames || 0);
    if (ivs.length > 0) {
      ivs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      let totalFrames = 0;
      let curS = ivs[0][0];
      let curE = ivs[0][1];
      for (let i = 1; i < ivs.length; i++) {
        if (ivs[i][0] <= curE + mergeGap) {
          curE = Math.max(curE, ivs[i][1]);
        } else {
          totalFrames += curE - curS;
          curS = ivs[i][0];
          curE = ivs[i][1];
        }
      }
      totalFrames += curE - curS;
      if (totalFrames > 0) return totalFrames / fps;
    }
  } else if (
    (job?.draft as { tracks?: Array<{ segments?: Array<Record<string, unknown>> }> } | undefined)
      ?.tracks &&
    slot.materials?.length
  ) {
    const ids = new Set(slot.materials);
    let maxUs = 0;
    const tracks = (
      job!.draft as {
        tracks?: Array<{
          segments?: Array<{
            material_id?: string;
            source_timerange?: { duration?: number };
            target_timerange?: { duration?: number };
          }>;
        }>;
      }
    ).tracks;
    for (const tr of tracks || []) {
      for (const seg of tr.segments || []) {
        if (!seg.material_id || !ids.has(seg.material_id)) continue;
        const d = seg.source_timerange?.duration || seg.target_timerange?.duration || 0;
        if (d > maxUs) maxUs = d;
      }
    }
    if (maxUs > 0) return maxUs / 1e6;
  }

  return slot.duration_us && slot.duration_us > 0 ? slot.duration_us / 1e6 : 3;
}

/**
 * Builds `slotFiles` Map in the exact structure consumed by TemplateViral's `openAmSession` and `exportAmMp4`.
 * Supports both pre-cropped photo slots and cropped/trimmed/volume-adjusted video slots.
 */
export function buildAmSlotMap(
  job: TemplateJobPayload,
  files: Map<string, SlotMediaState>,
): Map<string, AmSlotEntry> {
  const out = new Map<string, AmSlotEntry>();
  for (const s of job.slots || []) {
    const f = files.get(s.key);
    if (!f) continue;
    const isVideo = f.kind === 'video' || f.mimeType.startsWith('video/');
    const entry: AmSlotEntry = {
      file: f.blob,
      origFile: f.origBlob,
      name: f.fileName,
      info: {
        width: f.width,
        height: f.height,
        kind: isVideo ? 'video' : 'photo',
        ...(isVideo && f.durationUs ? { durationUs: f.durationUs } : {}),
      },
      crop: isVideo ? f.crop.uv : null,
      trimStartSec: isVideo ? Math.max(0, Number(f.trimStartSec) || 0) : 0,
      volume: isVideo ? Math.max(0, Math.min(1, Number(f.volume) || 0)) : 0,
    };
    out.set(s.key, entry);
    if (s.am_key) out.set(s.am_key, entry);
  }
  return out;
}

/**
 * Applies `fitSlot` center-crop or custom UV crop, video trim/volume, and text overrides onto a cloned CapCut `draft` JSON,
 * matching TemplateViral's `draftWithSlots()` protocol.
 */
export function buildCapCutDraftWithSlots(
  job: TemplateJobPayload,
  files: Map<string, SlotMediaState>,
  placeholders: Map<string, Blob>,
  textOverrides: Map<string, string>,
): { draft: Record<string, unknown>; blobs: Map<string, Blob> } {
  const draft = structuredClone(job.draft || {}) as {
    materials?: {
      videos?: Array<Record<string, unknown>>;
      texts?: Array<{ id: string; content: string }>;
    };
    tracks?: Array<{
      segments?: Array<{
        material_id?: string;
        volume?: number;
        source_timerange?: { start: number; duration: number };
        target_timerange?: { start: number; duration: number };
      }>;
    }>;
  };

  if (textOverrides.size && draft.materials?.texts) {
    for (const t of draft.materials.texts) {
      const ov = textOverrides.get(t.id);
      if (ov !== undefined) {
        try {
          const parsed = JSON.parse(t.content);
          parsed.text = ov;
          t.content = JSON.stringify(parsed);
        } catch {
          // Leave untouched if non-JSON
        }
      }
    }
  }

  const mats = new Map<string, Record<string, unknown>>(
    (draft.materials?.videos || []).map((m) => [String(m.id), m]),
  );
  const blobs = new Map<string, Blob>();

  for (const s of job.slots || []) {
    const f = files.get(s.key);
    const isVideo = Boolean(f && (f.kind === 'video' || f.mimeType.startsWith('video/')));

    for (const matId of s.materials || []) {
      const m = mats.get(matId);
      if (!m) continue;

      if (f) {
        const [u0, v0, u1, v1] = isVideo ? f.crop.uv : [0, 0, 1, 1];
        m.crop = {
          upper_left_x: u0,
          upper_left_y: v0,
          upper_right_x: u1,
          upper_right_y: v0,
          lower_left_x: u0,
          lower_left_y: v1,
          lower_right_x: u1,
          lower_right_y: v1,
        };
        m.width = f.width;
        m.height = f.height;
        m.type = isVideo ? 'video' : 'photo';
        if (isVideo && f.durationUs) {
          m.duration = f.durationUs;
        }
        blobs.set(matId, f.blob);
      } else if (!s.own && placeholders.has(s.key)) {
        const ph = placeholders.get(s.key)!;
        blobs.set(matId, ph);
      }
    }

    if (f && isVideo && s.materials?.length) {
      const ids = new Set(s.materials);
      const trimStartUs = Math.max(0, Math.round((f.trimStartSec || 0) * 1e6));
      const vidDurUs = f.durationUs || 0;
      const vidVol = Math.max(0, Math.min(1, Number(f.volume) || 0));

      for (const tr of draft.tracks || []) {
        for (const seg of tr.segments || []) {
          if (!seg.material_id || !ids.has(seg.material_id)) continue;
          seg.volume = vidVol;
          const srcDur = seg.source_timerange?.duration || seg.target_timerange?.duration || 0;
          if (!srcDur) continue;
          if (vidDurUs > 0) {
            const availUs = Math.max(0, vidDurUs - trimStartUs);
            if (availUs < srcDur) {
              const keptSrc = Math.max(33_333, availUs);
              seg.source_timerange = { start: trimStartUs, duration: keptSrc };
              if (seg.target_timerange && seg.target_timerange.duration > 0) {
                seg.target_timerange.duration = Math.max(
                  33_333,
                  Math.round(seg.target_timerange.duration * (keptSrc / srcDur)),
                );
              }
            } else {
              seg.source_timerange = { start: trimStartUs, duration: srcDur };
            }
          } else if (trimStartUs > 0) {
            seg.source_timerange = { start: trimStartUs, duration: srcDur };
          }
        }
      }
    }
  }

  return { draft: draft as Record<string, unknown>, blobs };
}

const MAX_STORED_SNAPSHOTS = 3;
const SNAPSHOT_TTL_MS = 6 * 60 * 60 * 1000;

export function pruneStaleEditorSnapshots(): void {
  if (typeof window === 'undefined') return;
  try {
    const now = Date.now();
    const entries: Array<{ key: string; updatedAt: number }> = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(EDITOR_STORAGE_PREFIX)) continue;
      try {
        const parsed = JSON.parse(localStorage.getItem(k) || '{}') as { updatedAt?: number };
        const updatedAt = typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0;
        if (now - updatedAt > SNAPSHOT_TTL_MS) {
          localStorage.removeItem(k);
        } else {
          entries.push({ key: k, updatedAt });
        }
      } catch {
        localStorage.removeItem(k);
      }
    }
    if (entries.length > MAX_STORED_SNAPSHOTS) {
      entries.sort((a, b) => b.updatedAt - a.updatedAt);
      for (const stale of entries.slice(MAX_STORED_SNAPSHOTS)) {
        localStorage.removeItem(stale.key);
      }
    }
  } catch {
    // Ignore storage issues
  }
}

export function saveEditorSnapshot(snapshot: PersistedEditorSnapshot): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(`${EDITOR_STORAGE_PREFIX}${snapshot.templateId}`, JSON.stringify(snapshot));
    pruneStaleEditorSnapshots();
  } catch {
    // Ignore storage quota issues
  }
}

export function loadEditorSnapshot(templateId: string): PersistedEditorSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${EDITOR_STORAGE_PREFIX}${templateId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedEditorSnapshot;
    if (parsed.updatedAt && Date.now() - parsed.updatedAt > SNAPSHOT_TTL_MS) {
      localStorage.removeItem(`${EDITOR_STORAGE_PREFIX}${templateId}`);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
