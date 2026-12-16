import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isImportConflictError,
  isImportTerminalFailure,
  isImportTerminalSuccess,
  translateImportStep,
  validateAndDetectUrl,
} from './videoResolver';
import { localizeUpstreamError, parseTemplateLink } from './linkParser';
import {
  computeCenterCrop,
  computeCropFromPanZoom,
  computeTrimWindowMetrics,
  formatAspectRatioLabel,
  isVideoFile,
  validateMediaFile,
} from './photoUpload';
import {
  buildAmSlotMap,
  buildCapCutDraftWithSlots,
  computeSlotDurationSec,
  reorderSlotOrder,
} from './editorConfig';
import { computeExportConfig, getAvailableResolutions } from './renderClient';
import { sanitizeDownloadFilename, formatBytes } from './downloadClient';
import type { SlotMediaState, TemplateJobPayload, TemplateSlot } from './types';

test('validateAndDetectUrl accepts TikTok, CapCut, Alight Motion, and YouTube links', () => {
  const tt = validateAndDetectUrl('https://vt.tiktok.com/ZSGPR3TK9/');
  assert.equal(tt.valid, true);
  assert.equal(tt.platform, 'tiktok');
  assert.equal(tt.normalizedUrl, 'https://vt.tiktok.com/ZSGPR3TK9/');

  const am = validateAndDetectUrl('alightcreative.com/am/share/u/abc/p/123');
  assert.equal(am.valid, true);
  assert.equal(am.platform, 'alight-motion');
  assert.ok(am.normalizedUrl.startsWith('https://'));

  const cc = validateAndDetectUrl('https://www.capcut.com/t/Zs812345/');
  assert.equal(cc.valid, true);
  assert.equal(cc.platform, 'capcut');

  const bad = validateAndDetectUrl('ftp://example.com/video.mp4');
  assert.equal(bad.valid, false);

  const unsupported = validateAndDetectUrl('https://example.com/not-a-video');
  assert.equal(unsupported.valid, false);
});

test('computeCenterCrop produces centered aspect-fill UV bounds', () => {
  // 16:9 landscape photo into 9:16 portrait slot -> crops horizontally
  const crop = computeCenterCrop(1920, 1080, 1080, 1920);
  const [u0, v0, u1, v1] = crop.uv;
  assert.equal(v0, 0);
  assert.equal(v1, 1);
  assert.ok(u0 > 0.3 && u0 < 0.4);
  assert.ok(u1 > 0.6 && u1 < 0.7);
  assert.ok(Math.abs(u0 + u1 - 1) < 1e-6);
});

test('computeCropFromPanZoom clamps zoom and pan within [0, 1] UV space', () => {
  const zoomed = computeCropFromPanZoom(1080, 1920, 1080, 1920, 1, -1, 2);
  const [u0, v0, u1, v1] = zoomed.uv;
  assert.ok(Math.abs(u1 - u0 - 0.5) < 1e-6);
  assert.ok(Math.abs(v1 - v0 - 0.5) < 1e-6);
  assert.ok(Math.abs(u1 - 1) < 1e-6); // panned fully right
  assert.ok(Math.abs(v0 - 0) < 1e-6); // panned fully top
});

test('reorderSlotOrder moves slot keys accurately without mutating source array', () => {
  const original = ['slot-1', 'slot-2', 'slot-3'];
  const moved = reorderSlotOrder(original, 0, 2);
  assert.deepEqual(original, ['slot-1', 'slot-2', 'slot-3']);
  assert.deepEqual(moved, ['slot-2', 'slot-3', 'slot-1']);
});

test('computeExportConfig and getAvailableResolutions compute even dimensions and realistic bitrates', () => {
  const res = getAvailableResolutions(1080, 1920, true);
  assert.equal(res.length, 2);
  assert.equal(res[0].width, 720);
  assert.equal(res[0].height, 1280);
  assert.equal(res[1].width, 1080);
  assert.equal(res[1].height, 1920);

  const cfg = computeExportConfig({
    width: 1080,
    height: 1920,
    sourceFps: 60,
    durationS: 22.5,
    isAm: true,
    targetShortEdge: 720,
    targetFps: 30,
  });
  assert.equal(cfg.outW, 720);
  assert.equal(cfg.outH, 1280);
  assert.equal(cfg.outFps, 30);
  assert.ok(cfg.vBitrate >= 2_000_000 && cfg.vBitrate <= 18_000_000);
  assert.ok(cfg.estLabel.includes('MB'));
});

test('sanitizeDownloadFilename and formatBytes format output cleanly', () => {
  assert.equal(sanitizeDownloadFilename('cr sup guanteng🗿👍'), 'cr-sup-guanteng.mp4');
  assert.equal(sanitizeDownloadFilename('   '), 'viaa-export.mp4');
  assert.equal(formatBytes(1_572_864), '1.50 MB');
});

test('parseTemplateLink routes CapCut/Alight Motion links to the importer', () => {
  const am = parseTemplateLink('https://alightcreative.com/am/share/u/abc/p/123');
  assert.equal(am?.kind, 'template');
  assert.equal(am?.app, 'alight-motion');
  assert.equal(am?.url, 'https://alightcreative.com/am/share/u/abc/p/123');
  assert.equal(am?.incomplete, undefined);

  const capcut = parseTemplateLink(
    'https://www.capcut.com/template-detail/7279388914389978375?region=ID',
  );
  assert.equal(capcut?.kind, 'template');
  assert.equal(capcut?.app, 'capcut');
  assert.equal(capcut?.url, 'https://www.capcut.com/template-detail/7279388914389978375');

  const bareCapcutId = parseTemplateLink('7279388914389978375');
  assert.equal(bareCapcutId, null);
});

test('parseTemplateLink flags Alight Motion share links without a /p/ segment', () => {
  const short = parseTemplateLink('https://alightcreative.com/am/share/u/eDBt');
  assert.equal(short?.kind, 'template');
  assert.equal(short?.app, 'alight-motion');
  assert.equal(short?.incomplete, 'alight-motion');
});

test('parseTemplateLink routes TikTok and YouTube posts to the resolver', () => {
  const tiktok = parseTemplateLink('https://vt.tiktok.com/ZSGPR3TK9/');
  assert.equal(tiktok?.kind, 'social');
  assert.equal(tiktok?.platform, 'tiktok');

  const fromText = parseTemplateLink('cek preset di sini https://www.tiktok.com/@aomi/video/7279388914389978375 👍');
  assert.equal(fromText?.kind, 'social');
  assert.equal(fromText?.platform, 'tiktok');
  assert.equal(fromText?.url, 'https://www.tiktok.com/@aomi/video/7279388914389978375');

  const youtube = parseTemplateLink('https://youtu.be/dQw4w9WgXcQ');
  assert.equal(youtube?.kind, 'social');
  assert.equal(youtube?.platform, 'youtube');
  assert.equal(youtube?.url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');

  const shortMobileTt = parseTemplateLink('https://m.tiktok.com/t/ZSGPR3TK9/');
  assert.equal(shortMobileTt?.kind, 'social');
  assert.equal(shortMobileTt?.platform, 'tiktok');

  const unknown = parseTemplateLink('https://example.com/bukan-template');
  assert.equal(unknown, null);
});

test('localizeUpstreamError translates resolver, network, and queue conflict errors', () => {
  assert.match(
    localizeUpstreamError('Paste a valid TikTok or YouTube video link.', 'fallback'),
    /bukan video TikTok\/YouTube/i,
  );
  assert.match(
    localizeUpstreamError('Failed to fetch', 'fallback'),
    /Koneksi ke server sedang lambat/i,
  );
  assert.match(
    localizeUpstreamError('You already submitted this video', 'fallback'),
    /masih diproses di antrean server/i,
  );
  assert.match(
    localizeUpstreamError('This template is already being submitted.', 'fallback'),
    /masih diproses di antrean server/i,
  );
  assert.match(
    localizeUpstreamError('no such import', 'fallback'),
    /Antrean impor sudah kedaluwarsa/i,
  );
  assert.equal(localizeUpstreamError(undefined, 'fallback'), 'fallback');
});

test('import conflict detection and step translation handle upstream queue states', () => {
  assert.equal(isImportConflictError(409, 'Something else'), true);
  assert.equal(isImportConflictError(400, 'This template is already being submitted.'), true);
  assert.equal(isImportConflictError(400, 'Invalid link'), false);
  assert.match(translateImportStep('Building template'), /Menyiapkan proyek/i);
  assert.match(translateImportStep(undefined, 2), /#2/);
});

test('validateAndDetectUrl accepts tt.site, capcut.net, and alight.page.link hosts', () => {
  assert.equal(validateAndDetectUrl('https://vt.tt.site/ZSGako2ju/').platform, 'tiktok');
  assert.equal(validateAndDetectUrl('https://www.capcut.net/template-detail/7279388914389978375').platform, 'capcut');
  assert.equal(validateAndDetectUrl('https://alight.page.link/abc123').platform, 'alight-motion');
});

test('import terminal status helpers only complete on terminal statuses', () => {
  assert.equal(isImportTerminalSuccess({ status: 'queued' }), false);
  assert.equal(isImportTerminalSuccess({ status: 'processing' }), false);
  assert.equal(isImportTerminalSuccess({ status: 'building' }), false);
  assert.equal(isImportTerminalSuccess({ status: 'running' }), false);
  assert.equal(isImportTerminalSuccess({ status: 'exists' }), true);
  assert.equal(isImportTerminalSuccess({ status: 'done' }), true);
  assert.equal(isImportTerminalSuccess({ status: 'ready' }), true);
  assert.equal(isImportTerminalFailure({ status: 'failed' }), true);
  assert.equal(isImportTerminalFailure({ status: 'error' }), true);
  assert.equal(isImportTerminalFailure({ status: 'queued' }), false);
});

test('validateMediaFile and isVideoFile distinguish photo and video uploads', () => {
  assert.equal(isVideoFile({ type: 'video/mp4', name: 'clip.mp4' }), true);
  assert.equal(isVideoFile({ type: '', name: 'clip.MOV' }), true);
  assert.equal(isVideoFile({ type: 'image/jpeg', name: 'photo.jpg' }), false);

  const mp4 = new File([new Uint8Array(64)], 'demo.mp4', { type: 'video/mp4' });
  const jpg = new File([new Uint8Array(64)], 'photo.jpg', { type: 'image/jpeg' });
  const txt = new File([new Uint8Array(12)], 'notes.txt', { type: 'text/plain' });

  assert.deepEqual(validateMediaFile(mp4), { valid: true, kind: 'video' });
  assert.deepEqual(validateMediaFile(jpg), { valid: true, kind: 'photo' });
  assert.equal(validateMediaFile(txt).valid, false);
});

test('computeTrimWindowMetrics and formatAspectRatioLabel calculate exact slip-trim bounds', () => {
  const slide = computeTrimWindowMetrics({
    videoDurSec: 12,
    slotDurSec: 6,
    trimStartSec: 4,
  });
  assert.equal(slide.canSlide, true);
  assert.equal(slide.isShort, false);
  assert.equal(slide.maxStartSec, 6);
  assert.equal(slide.winPct, 50);
  assert.equal(Math.round(slide.leftPct), 33);
  assert.equal(slide.shownEndSec, 10);

  const short = computeTrimWindowMetrics({
    videoDurSec: 2.5,
    slotDurSec: 6,
    trimStartSec: 1.5,
  });
  assert.equal(short.isShort, true);
  assert.equal(short.canSlide, false);
  assert.equal(short.clampedStartSec, 0);
  assert.equal(short.missingSec, 3.5);
  assert.equal(formatAspectRatioLabel(720, 1280), '9:16');
});

test('computeSlotDurationSec computes fixed duration from AM scenes and CapCut drafts', () => {
  const amSlot: TemplateSlot = {
    key: 'slot-1',
    am_key: 'am-1',
    materials: [],
    width: 720,
    height: 1280,
    type: 'photo',
    start_us: 0,
  };
  const amJob: TemplateJobPayload = {
    engine: 'am',
    slots: [amSlot],
    meta: { title: 'AM', width: 720, height: 1280, fps: 30, duration_s: 10 },
    tier: 'free',
    status: 'ready',
    scene: {
      fps: 30,
      frames: 300,
      root: {
        layers: [
          { start: 0, stop: 90, kind: 'shape', content: { media: { file: 'am-1' } } },
          { start: 91, stop: 180, kind: 'shape', content: { media: { file: 'am-1' } } },
        ],
      },
    },
  };
  assert.equal(computeSlotDurationSec(amJob, amSlot), 6);

  const ccSlot: TemplateSlot = {
    key: 'cc-1',
    materials: ['mat-1'],
    width: 1080,
    height: 1920,
    type: 'video',
    start_us: 0,
  };
  const ccJob: TemplateJobPayload = {
    engine: 'capcut',
    slots: [ccSlot],
    meta: { title: 'CC', width: 1080, height: 1920, fps: 30, duration_s: 12 },
    tier: 'free',
    status: 'ready',
    draft: {
      tracks: [
        {
          segments: [
            { material_id: 'mat-1', source_timerange: { start: 0, duration: 4_500_000 } },
          ],
        },
      ],
    },
  };
  assert.equal(computeSlotDurationSec(ccJob, ccSlot), 4.5);
});

test('buildAmSlotMap and buildCapCutDraftWithSlots forward video crop, trimStartSec, and volume', () => {
  const blob = new Blob([new Uint8Array(32)], { type: 'video/mp4' });
  const slot: TemplateSlot = {
    key: 'slot-1',
    am_key: 'am-1',
    materials: ['mat-1'],
    width: 720,
    height: 1280,
    type: 'photo',
    start_us: 0,
  };
  const state: SlotMediaState = {
    slotKey: 'slot-1',
    kind: 'video',
    fileName: 'clip.mp4',
    mimeType: 'video/mp4',
    width: 1080,
    height: 1920,
    durationUs: 10_000_000,
    trimStartSec: 2.5,
    volume: 0.75,
    objectUrl: 'blob:test',
    blob,
    origBlob: blob,
    crop: { panX: 0, panY: 0, zoom: 1, uv: [0.1, 0.2, 0.9, 0.8] },
    isCustom: true,
  };
  const files = new Map([[slot.key, state]]);

  const amJob: TemplateJobPayload = {
    engine: 'am',
    slots: [slot],
    meta: { title: 'AM', width: 720, height: 1280, fps: 30, duration_s: 10 },
    tier: 'free',
    status: 'ready',
  };
  const amMap = buildAmSlotMap(amJob, files);
  const amEntry = amMap.get('am-1');
  assert.ok(amEntry);
  assert.equal(amEntry.info.kind, 'video');
  assert.equal(amEntry.trimStartSec, 2.5);
  assert.equal(amEntry.volume, 0.75);
  assert.deepEqual(amEntry.crop, [0.1, 0.2, 0.9, 0.8]);

  const ccJob: TemplateJobPayload = {
    engine: 'capcut',
    slots: [slot],
    meta: { title: 'CC', width: 720, height: 1280, fps: 30, duration_s: 10 },
    tier: 'free',
    status: 'ready',
    draft: {
      materials: { videos: [{ id: 'mat-1', type: 'photo', width: 720, height: 1280 }] },
      tracks: [
        {
          segments: [
            {
              material_id: 'mat-1',
              source_timerange: { start: 0, duration: 5_000_000 },
              target_timerange: { start: 0, duration: 5_000_000 },
            },
          ],
        },
      ],
    },
  };
  const { draft } = buildCapCutDraftWithSlots(ccJob, files, new Map(), new Map());
  const d = draft as {
    materials: { videos: Array<Record<string, unknown>> };
    tracks: Array<{
      segments: Array<{ volume: number; source_timerange: { start: number; duration: number } }>;
    }>;
  };
  assert.equal(d.materials.videos[0].type, 'video');
  assert.equal(d.tracks[0].segments[0].volume, 0.75);
  assert.deepEqual(d.tracks[0].segments[0].source_timerange, {
    start: 2_500_000,
    duration: 5_000_000,
  });
});
