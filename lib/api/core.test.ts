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
