import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAndDetectUrl } from './videoResolver';
import { computeCenterCrop, computeCropFromPanZoom } from './photoUpload';
import { reorderSlotOrder } from './editorConfig';
import { computeExportConfig, getAvailableResolutions } from './renderClient';
import { sanitizeDownloadFilename, formatBytes } from './downloadClient';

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
