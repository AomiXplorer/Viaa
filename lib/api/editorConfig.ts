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

/**
 * Builds `slotFiles` Map in the exact structure consumed by TemplateViral's `openAmSession` and `exportAmMp4`.
 * Maps both `slot.key` and `slot.am_key` to `{ file, origFile, name, crop }`.
 */
export function buildAmSlotMap(
  job: TemplateJobPayload,
  files: Map<string, SlotMediaState>,
): Map<string, { file: Blob; origFile: Blob; name: string; crop: null }> {
  const out = new Map<string, { file: Blob; origFile: Blob; name: string; crop: null }>();
  for (const s of job.slots || []) {
    const f = files.get(s.key);
    if (!f) continue;
    // Because `f.blob` is already cropped to slot aspect ratio when cropped/zoomed,
    // pass `crop: null` so AM WebGL texture sampler uses full cropped image cleanly.
    const entry = {
      file: f.blob,
      origFile: f.origBlob,
      name: f.fileName,
      crop: null,
    };
    out.set(s.key, entry);
    if (s.am_key) out.set(s.am_key, entry);
  }
  return out;
}

/**
 * Applies `fitSlot` center-crop or custom UV crop + text overrides onto a cloned CapCut `draft` JSON,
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
    for (const matId of s.materials || []) {
      const m = mats.get(matId);
      if (!m) continue;

      if (f) {
        // Since f.blob is pre-rendered with the user's crop/zoom/pan to target slot ratio,
        // full [0, 0, 1, 1] fits cleanly; also include normalized crop structure expected by CapCut LV SDK.
        m.crop = {
          upper_left_x: 0,
          upper_left_y: 0,
          upper_right_x: 1,
          upper_right_y: 0,
          lower_left_x: 0,
          lower_left_y: 1,
          lower_right_x: 1,
          lower_right_y: 1,
        };
        m.width = f.width;
        m.height = f.height;
        blobs.set(matId, f.blob);
      } else if (!s.own && placeholders.has(s.key)) {
        const ph = placeholders.get(s.key)!;
        blobs.set(matId, ph);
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
