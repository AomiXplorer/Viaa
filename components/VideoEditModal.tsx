'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  computeTrimWindowMetrics,
  cropBoxFromUv,
  formatAspectRatioLabel,
} from '@/lib/api/photoUpload';
import type { CropBox } from '@/lib/api/types';

interface VideoEditModalProps {
  open: boolean;
  slotIndex: number;
  slotWidth: number;
  slotHeight: number;
  slotDurationSec: number;
  sourceBlob: Blob;
  sourceWidth: number;
  sourceHeight: number;
  sourceDurationUs: number;
  initialCrop: CropBox;
  initialTrimStartSec: number;
  initialVolume: number;
  onCancel: () => void;
  onApply: (result: {
    crop: CropBox;
    trimStartSec: number;
    volume: number;
  }) => void;
}

function fmtSec(sec: number): string {
  const s = Math.max(0, Number(sec) || 0);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${String(m).padStart(2, '0')}:${r < 10 ? '0' : ''}${r.toFixed(1)}`;
}

const CW = 640;
const CH = 640;

function computeStageGeometry(aspect: number) {
  const pad = 20;
  const maxW = CW - pad * 2;
  const maxH = CH - pad * 2;
  let boxW: number;
  let boxH: number;
  if (aspect >= 1) {
    boxW = maxW;
    boxH = maxW / aspect;
    if (boxH > maxH) {
      boxH = maxH;
      boxW = maxH * aspect;
    }
  } else {
    boxH = maxH;
    boxW = maxH * aspect;
    if (boxW > maxW) {
      boxW = maxW;
      boxH = maxW / aspect;
    }
  }
  return {
    CW,
    CH,
    boxW,
    boxH,
    boxX: (CW - boxW) / 2,
    boxY: (CH - boxH) / 2,
  };
}

export function VideoEditModal({
  open,
  slotIndex,
  slotWidth,
  slotHeight,
  slotDurationSec,
  sourceBlob,
  sourceWidth,
  sourceHeight,
  sourceDurationUs,
  initialCrop,
  initialTrimStartSec,
  initialVolume,
  onCancel,
  onApply,
}: VideoEditModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const thumbsCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const aspect = slotWidth > 0 && slotHeight > 0 ? slotWidth / slotHeight : 9 / 16;
  const geom = useMemo(() => computeStageGeometry(aspect), [aspect]);
  const iw = Math.max(1, sourceWidth || 1080);
  const ih = Math.max(1, sourceHeight || 1920);
  const baseScale = Math.max(geom.boxW / iw, geom.boxH / ih);

  const [videoDurSec, setVideoDurSec] = useState<number>(() =>
    sourceDurationUs > 0 ? sourceDurationUs / 1e6 : 0,
  );
  const [zoom, setZoom] = useState<number>(() => {
    const uv = initialCrop?.uv;
    if (Array.isArray(uv) && uv.length === 4) {
      const cw = Math.max(1e-4, uv[2] - uv[0]);
      const sc = geom.boxW / (cw * iw);
      return Math.max(1, Math.min(4, sc / baseScale));
    }
    return 1;
  });
  const panRef = useRef<{ panX: number; panY: number }>((() => {
    const uv = initialCrop?.uv;
    if (Array.isArray(uv) && uv.length === 4) {
      const cw = Math.max(1e-4, uv[2] - uv[0]);
      const z = Math.max(1, Math.min(4, geom.boxW / (cw * iw) / baseScale));
      const drawW = iw * baseScale * z;
      const drawH = ih * baseScale * z;
      return {
        panX: geom.boxX - uv[0] * drawW - (CW / 2 - drawW / 2),
        panY: geom.boxY - uv[1] * drawH - (CH / 2 - drawH / 2),
      };
    }
    return { panX: 0, panY: 0 };
  })());
  const zoomRef = useRef(zoom);

  const [trimStartSec, setTrimStartSec] = useState<number>(() =>
    Math.max(0, Number(initialTrimStartSec) || 0),
  );
  const trimStartRef = useRef(trimStartSec);

  const [volume, setVolume] = useState<number>(() =>
    Math.max(0, Math.min(1, Number(initialVolume) || 0)),
  );
  const lastNonZeroVolRef = useRef(initialVolume > 0 ? initialVolume : 1);
  const [playing, setPlaying] = useState(false);
  const playingRef = useRef(false);
  const [playFrac, setPlayFrac] = useState(-1);
  const blankRef = useRef(false);

  const metrics = useMemo(
    () =>
      computeTrimWindowMetrics({
        videoDurSec,
        slotDurSec: slotDurationSec,
        trimStartSec,
      }),
    [videoDurSec, slotDurationSec, trimStartSec],
  );
  const metricsRef = useRef(metrics);
  useEffect(() => {
    metricsRef.current = metrics;
    trimStartRef.current = metrics.clampedStartSec;
  }, [metrics]);

  const clampPan = useCallback(
    (z: number, px: number, py: number) => {
      const drawW = iw * baseScale * z;
      const drawH = ih * baseScale * z;
      const maxPanX = Math.max(0, (drawW - geom.boxW) / 2);
      const maxPanY = Math.max(0, (drawH - geom.boxH) / 2);
      return {
        panX: Math.max(-maxPanX, Math.min(maxPanX, px)),
        panY: Math.max(-maxPanY, Math.min(maxPanY, py)),
      };
    },
    [iw, ih, baseScale, geom.boxW, geom.boxH],
  );

  const renderFrame = useCallback(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;

    const z = zoomRef.current;
    const clamped = clampPan(z, panRef.current.panX, panRef.current.panY);
    panRef.current = clamped;

    ctx.clearRect(0, 0, CW, CH);
    ctx.fillStyle = '#0c0909';
    ctx.fillRect(0, 0, CW, CH);

    const drawW = iw * baseScale * z;
    const drawH = ih * baseScale * z;
    const dx = CW / 2 - drawW / 2 + clamped.panX;
    const dy = CH / 2 - drawH / 2 + clamped.panY;

    const v = videoRef.current;
    if (!blankRef.current && v && v.readyState >= 2) {
      try {
        ctx.drawImage(v, dx, dy, drawW, drawH);
      } catch {
        // Ignore transient decode state
      }
    }

    // Darken outside the locked crop box
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.62)';
    ctx.beginPath();
    ctx.rect(0, 0, CW, CH);
    ctx.rect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
    ctx.fill('evenodd');
    ctx.restore();

    if (blankRef.current) {
      ctx.save();
      ctx.fillStyle = 'rgba(12, 9, 9, 0.86)';
      ctx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
      ctx.fillStyle = '#fda4af';
      ctx.font = '600 18px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Bagian kosong (video berakhir)', geom.boxX + geom.boxW / 2, geom.boxY + geom.boxH / 2);
      ctx.restore();
    }

    // Subtle rule-of-thirds gridlines
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1;
    for (let k = 1; k <= 2; k++) {
      const gx = geom.boxX + (geom.boxW * k) / 3;
      const gy = geom.boxY + (geom.boxH * k) / 3;
      ctx.beginPath();
      ctx.moveTo(gx, geom.boxY);
      ctx.lineTo(gx, geom.boxY + geom.boxH);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(geom.boxX, gy);
      ctx.lineTo(geom.boxX + geom.boxW, gy);
      ctx.stroke();
    }
    ctx.strokeStyle = '#f43f5e';
    ctx.lineWidth = 2;
    ctx.strokeRect(geom.boxX + 1, geom.boxY + 1, geom.boxW - 2, geom.boxH - 2);
    ctx.restore();
  }, [clampPan, geom.boxH, geom.boxW, geom.boxX, geom.boxY, iw, ih, baseScale]);

  // Serialized seek helper so scrubbing doesn't backlog decoder queues
  const seekingRef = useRef(false);
  const wantSeekRef = useRef<number | null>(null);
  const closedRef = useRef(false);

  const seekPreview = useCallback((tSec: number, initial = false) => {
    const v = videoRef.current;
    if (!v || closedRef.current) return;
    const dur = metricsRef.current.videoDurSec;
    let clamped = Math.max(0, dur > 0 ? Math.min(dur - 0.004, tSec) : tSec);
    if (initial && clamped === 0 && dur > 0.05) clamped = 0.001;
    wantSeekRef.current = clamped;
    if (seekingRef.current) return;
    seekingRef.current = true;

    void (async () => {
      while (!closedRef.current && wantSeekRef.current !== null && videoRef.current) {
        const target = wantSeekRef.current;
        wantSeekRef.current = null;
        await new Promise<void>((resolve) => {
          const vid = videoRef.current;
          if (!vid || closedRef.current) {
            resolve();
            return;
          }
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            clearTimeout(tm);
            vid.removeEventListener('seeked', finish);
            vid.removeEventListener('loadeddata', finish);
            resolve();
          };
          const tm = setTimeout(finish, 450);
          vid.addEventListener('seeked', finish, { once: true });
          if (vid.readyState < 2) vid.addEventListener('loadeddata', finish, { once: true });
          try {
            vid.currentTime = target;
          } catch {
            finish();
          }
        });
      }
      seekingRef.current = false;
    })();
  }, []);

  // Hidden <video> + async 12-frame filmstrip extraction
  useEffect(() => {
    if (!open) return;
    closedRef.current = false;
    renderFrame();
    const initPaintTimer = setTimeout(() => {
      if (!closedRef.current && !playingRef.current) renderFrame();
    }, 250);
    const url = URL.createObjectURL(sourceBlob);
    const v = document.createElement('video');
    v.defaultMuted = true;
    v.muted = true;
    v.setAttribute('muted', '');
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.preload = 'auto';
    v.style.cssText =
      'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0.001;pointer-events:none;z-index:-1;';
    v.src = url;
    document.body.appendChild(v);
    videoRef.current = v;

    let firstFrameResolve: (() => void) | null = null;
    const firstFramePromise = new Promise<void>((r) => {
      firstFrameResolve = r;
    });

    const onFrameReady = () => {
      if (closedRef.current) return;
      if (v.readyState >= 2) firstFrameResolve?.();
      if (!playingRef.current) renderFrame();
    };
    const onMeta = () => {
      if (closedRef.current) return;
      if (Number.isFinite(v.duration) && v.duration > 0) {
        setVideoDurSec(v.duration);
      }
      seekPreview(trimStartRef.current, true);
    };

    v.addEventListener('loadedmetadata', onMeta);
    v.addEventListener('loadeddata', onFrameReady);
    v.addEventListener('canplay', onFrameReady);
    v.addEventListener('seeked', onFrameReady);
    try {
      v.load();
    } catch {
      // ignore
    }
    if (v.readyState >= 1) onMeta();
    if (v.readyState >= 2) onFrameReady();

    // Extract filmstrip thumbnails after first preview frame decodes
    let thumbVid: HTMLVideoElement | null = null;
    void (async () => {
      await Promise.race([firstFramePromise, new Promise((r) => setTimeout(r, 800))]);
      if (closedRef.current) return;
      const tcv = thumbsCanvasRef.current;
      const tctx = tcv?.getContext('2d');
      const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : sourceDurationUs / 1e6;
      if (!tcv || !tctx || dur <= 0) return;

      const TW = tcv.width;
      const TH = tcv.height;
      tctx.fillStyle = '#1b1515';
      tctx.fillRect(0, 0, TW, TH);

      thumbVid = document.createElement('video');
      thumbVid.defaultMuted = true;
      thumbVid.muted = true;
      thumbVid.setAttribute('muted', '');
      thumbVid.playsInline = true;
      thumbVid.setAttribute('playsinline', '');
      thumbVid.preload = 'auto';
      thumbVid.style.cssText =
        'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0.001;pointer-events:none;z-index:-1;';
      thumbVid.src = url;
      document.body.appendChild(thumbVid);
      try {
        thumbVid.load();
      } catch {
        // ignore
      }

      await new Promise<void>((resolve) => {
        let done = false;
        const fin = () => {
          if (done) return;
          done = true;
          clearTimeout(tm);
          resolve();
        };
        const tm = setTimeout(fin, 3000);
        if (thumbVid) {
          thumbVid.onloadedmetadata = fin;
          thumbVid.onerror = fin;
          if (thumbVid.readyState >= 1) fin();
        } else {
          fin();
        }
      });

      const count = 12;
      const sliceW = TW / count;
      for (let i = 0; i < count; i++) {
        if (closedRef.current || !thumbVid) break;
        const t = Math.min(Math.max(0.001, dur - 0.02), ((i + 0.5) / count) * dur);
        await new Promise<void>((resolve) => {
          let done = false;
          const fin = () => {
            if (done) return;
            done = true;
            clearTimeout(tm);
            thumbVid?.removeEventListener('seeked', fin);
            thumbVid?.removeEventListener('loadeddata', fin);
            resolve();
          };
          const tm = setTimeout(fin, 900);
          thumbVid?.addEventListener('seeked', fin, { once: true });
          if (thumbVid && thumbVid.readyState < 2) {
            thumbVid.addEventListener('loadeddata', fin, { once: true });
          }
          try {
            if (thumbVid) thumbVid.currentTime = t;
          } catch {
            fin();
          }
        });
        if (closedRef.current || !thumbVid) break;
        await new Promise((r) => requestAnimationFrame(r));
        if (closedRef.current || !thumbVid) break;
        if (thumbVid.readyState >= 2) {
          const vw = thumbVid.videoWidth || iw;
          const vh = thumbVid.videoHeight || ih;
          const sc = Math.max(sliceW / vw, TH / vh);
          const sw = sliceW / sc;
          const sh = TH / sc;
          const sx = (vw - sw) / 2;
          const sy = (vh - sh) / 2;
          try {
            tctx.drawImage(thumbVid, sx, sy, sw, sh, i * sliceW, 0, sliceW + 0.5, TH);
          } catch {
            // ignore
          }
        }
      }

      if (thumbVid) {
        try {
          thumbVid.pause();
          thumbVid.removeAttribute('src');
          thumbVid.remove();
        } catch {
          // ignore
        }
        thumbVid = null;
      }
    })();

    return () => {
      closedRef.current = true;
      playingRef.current = false;
      clearTimeout(initPaintTimer);
      v.removeEventListener('loadedmetadata', onMeta);
      v.removeEventListener('loadeddata', onFrameReady);
      v.removeEventListener('canplay', onFrameReady);
      v.removeEventListener('seeked', onFrameReady);
      try {
        v.pause();
        v.removeAttribute('src');
        v.remove();
      } catch {
        // ignore
      }
      if (thumbVid) {
        try {
          thumbVid.pause();
          thumbVid.removeAttribute('src');
          thumbVid.remove();
        } catch {
          // ignore
        }
      }
      videoRef.current = null;
      setTimeout(() => URL.revokeObjectURL(url), 250);
    };
  }, [open, sourceBlob, sourceDurationUs, iw, ih, renderFrame, seekPreview]);

  // Keep <video> mute/volume synced
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !playing || volume <= 0;
    v.volume = volume;
  }, [playing, volume]);

  // Playback loop bounded to [trimStartSec .. trimStartSec + slotDurSec]
  const playRafRef = useRef<number>(0);
  const stopPlay = useCallback(() => {
    playingRef.current = false;
    setPlaying(false);
    setPlayFrac(-1);
    blankRef.current = false;
    if (playRafRef.current) {
      cancelAnimationFrame(playRafRef.current);
      playRafRef.current = 0;
    }
    const v = videoRef.current;
    if (v) {
      try {
        v.pause();
      } catch {
        // ignore
      }
      v.muted = true;
    }
    seekPreview(trimStartRef.current);
    renderFrame();
  }, [renderFrame, seekPreview]);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (playingRef.current) {
      stopPlay();
      return;
    }

    playingRef.current = true;
    setPlaying(true);
    blankRef.current = false;
    v.muted = volume <= 0;
    v.volume = volume;
    try {
      v.currentTime = trimStartRef.current;
    } catch {
      // ignore
    }
    void v.play().catch(() => {});

    let startWall = performance.now();
    const tick = () => {
      if (closedRef.current || !playingRef.current || !videoRef.current) return;
      const m = metricsRef.current;
      const elapsed = (performance.now() - startWall) / 1000;
      if (elapsed >= m.slotDurSec) {
        startWall = performance.now();
        blankRef.current = false;
        try {
          videoRef.current.currentTime = m.clampedStartSec;
        } catch {
          // ignore
        }
        void videoRef.current.play().catch(() => {});
        setPlayFrac(0);
        renderFrame();
        playRafRef.current = requestAnimationFrame(tick);
        return;
      }

      const vidT = m.clampedStartSec + elapsed;
      if (m.videoDurSec > 0 && vidT > m.videoDurSec + 0.01) {
        if (!blankRef.current) {
          blankRef.current = true;
          try {
            videoRef.current.pause();
          } catch {
            // ignore
          }
        }
      } else {
        blankRef.current = false;
        if (videoRef.current.paused) {
          void videoRef.current.play().catch(() => {});
        }
      }

      setPlayFrac(elapsed / m.slotDurSec);
      renderFrame();
      playRafRef.current = requestAnimationFrame(tick);
    };

    playRafRef.current = requestAnimationFrame(tick);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopPlay();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel, stopPlay]);

  // Multi-touch + mouse pan/pinch/wheel gestures on stage canvas
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ dist: number; mx: number; my: number } | null>(null);

  const toCanvasCenter = (clientX: number, clientY: number) => {
    const cv = canvasRef.current;
    if (!cv) return { sc: 1, cx: 0, cy: 0 };
    const r = cv.getBoundingClientRect();
    const sc = r.width > 0 ? CW / r.width : 1;
    return {
      sc,
      cx: (clientX - r.left) * sc - CW / 2,
      cy: (clientY - r.top) * sc - CH / 2,
    };
  };

  const getPinchInfo = () => {
    const it = pointersRef.current.values();
    const a = it.next().value;
    const b = it.next().value;
    if (!a || !b) return null;
    return {
      dist: Math.hypot(b.x - a.x, b.y - a.y) || 1,
      mx: (a.x + b.x) / 2,
      my: (a.y + b.y) / 2,
    };
  };

  const handleStageDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    pinchRef.current = pointersRef.current.size >= 2 ? getPinchInfo() : null;
  };

  const handleStageMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const prev = pointersRef.current.get(e.pointerId);
    if (!prev) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size >= 2) {
      const cur = getPinchInfo();
      const prevPinch = pinchRef.current;
      if (cur && prevPinch && prevPinch.dist > 4) {
        const prevZ = zoomRef.current;
        const nextZ = Math.max(1, Math.min(4, prevZ * (cur.dist / prevPinch.dist)));
        const k = nextZ / prevZ;
        const c0 = toCanvasCenter(prevPinch.mx, prevPinch.my);
        const c1 = toCanvasCenter(cur.mx, cur.my);
        panRef.current = clampPan(
          nextZ,
          c1.cx - (c0.cx - panRef.current.panX) * k,
          c1.cy - (c0.cy - panRef.current.panY) * k,
        );
        zoomRef.current = nextZ;
        setZoom(Number(nextZ.toFixed(2)));
        renderFrame();
      }
      pinchRef.current = cur;
      return;
    }

    const { sc } = toCanvasCenter(e.clientX, e.clientY);
    panRef.current = clampPan(
      zoomRef.current,
      panRef.current.panX + (e.clientX - prev.x) * sc,
      panRef.current.panY + (e.clientY - prev.y) * sc,
    );
    renderFrame();
  };

  const handleStageUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.delete(e.pointerId);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    pinchRef.current = pointersRef.current.size >= 2 ? getPinchInfo() : null;
  };

  const handleStageWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const prevZ = zoomRef.current;
    const nextZ = Math.max(1, Math.min(4, prevZ * (e.deltaY < 0 ? 1.08 : 0.92)));
    const k = nextZ / prevZ;
    const c = toCanvasCenter(e.clientX, e.clientY);
    panRef.current = clampPan(
      nextZ,
      c.cx - (c.cx - panRef.current.panX) * k,
      c.cy - (c.cy - panRef.current.panY) * k,
    );
    zoomRef.current = nextZ;
    setZoom(Number(nextZ.toFixed(2)));
    renderFrame();
  };

  // Filmstrip slip-window pointer dragging
  const trackDragRef = useRef<{ active: boolean; pointerId: number | null; grabOffsetPx: number }>({
    active: false,
    pointerId: null,
    grabOffsetPx: 0,
  });

  const applyTrackClientX = (clientX: number) => {
    const track = trackRef.current;
    const m = metricsRef.current;
    if (!track || !m.canSlide || m.videoDurSec <= 0) return;
    const r = track.getBoundingClientRect();
    if (r.width <= 0) return;
    const winPx = (m.slotDurSec / m.videoDurSec) * r.width;
    const maxLeftPx = Math.max(1, r.width - winPx);
    const leftPx = Math.max(
      0,
      Math.min(maxLeftPx, clientX - r.left - trackDragRef.current.grabOffsetPx),
    );
    const nextStart = (leftPx / maxLeftPx) * m.maxStartSec;
    trimStartRef.current = nextStart;
    setTrimStartSec(nextStart);
    seekPreview(nextStart);
  };

  const handleTrackDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const m = metricsRef.current;
    if (!m.canSlide || !trackRef.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    if (playingRef.current) stopPlay();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const r = trackRef.current.getBoundingClientRect();
    const winLeft = r.left + (m.leftPct / 100) * r.width;
    const winWidth = (m.winPct / 100) * r.width;
    const inside = e.clientX >= winLeft && e.clientX <= winLeft + winWidth;
    trackDragRef.current = {
      active: true,
      pointerId: e.pointerId,
      grabOffsetPx: inside ? e.clientX - winLeft : winWidth / 2,
    };
    if (!inside) {
      applyTrackClientX(e.clientX);
    }
  };

  const handleTrackMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!trackDragRef.current.active || trackDragRef.current.pointerId !== e.pointerId) return;
    e.preventDefault();
    applyTrackClientX(e.clientX);
  };

  const handleTrackUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (trackDragRef.current.pointerId !== e.pointerId) return;
    trackDragRef.current.active = false;
    trackDragRef.current.pointerId = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  };

  const handleReset = () => {
    stopPlay();
    zoomRef.current = 1;
    setZoom(1);
    panRef.current = { panX: 0, panY: 0 };
    trimStartRef.current = 0;
    setTrimStartSec(0);
    setVolume(0);
    seekPreview(0, true);
    renderFrame();
  };

  const handleConfirm = () => {
    stopPlay();
    const z = zoomRef.current;
    const clamped = clampPan(z, panRef.current.panX, panRef.current.panY);
    const scale = baseScale * z;
    const drawW = iw * scale;
    const drawH = ih * scale;
    const dx = CW / 2 - drawW / 2 + clamped.panX;
    const dy = CH / 2 - drawH / 2 + clamped.panY;

    const u0 = Math.max(0, Math.min(1, (geom.boxX - dx) / drawW));
    const v0 = Math.max(0, Math.min(1, (geom.boxY - dy) / drawH));
    const u1 = Math.max(u0 + 1e-4, Math.min(1, (geom.boxX + geom.boxW - dx) / drawW));
    const v1 = Math.max(v0 + 1e-4, Math.min(1, (geom.boxY + geom.boxH - dy) / drawH));

    const roundedUv: [number, number, number, number] = [
      Number(u0.toFixed(6)),
      Number(v0.toFixed(6)),
      Number(u1.toFixed(6)),
      Number(v1.toFixed(6)),
    ];

    const crop = cropBoxFromUv(roundedUv, iw, ih, slotWidth || iw, slotHeight || ih);

    onApply({
      crop,
      trimStartSec: Number(metricsRef.current.clampedStartSec.toFixed(3)),
      volume: Number(Math.max(0, Math.min(1, volume)).toFixed(2)),
    });
  };

  if (!open) return null;

  const ratioLabel = formatAspectRatioLabel(slotWidth || iw, slotHeight || ih);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Edit video slot ${slotIndex + 1}`}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-lg max-h-[94dvh] overflow-y-auto rounded-t-2xl sm:rounded-xl border border-[var(--anime-rule)] bg-[var(--anime-night)] p-5 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--anime-rule)]">
          <div className="flex flex-wrap items-baseline gap-2.5 min-w-0">
            <h2 className="text-base font-semibold text-[var(--anime-ink)]">Edit video</h2>
            <span className="font-mono text-xs text-[var(--anime-accent-ink)] tabular-nums">
              {ratioLabel} · {metrics.slotDurSec.toFixed(1)}s
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              stopPlay();
              onCancel();
            }}
            aria-label="Tutup dialog"
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--anime-rule)] text-[var(--anime-muted)] hover:text-[var(--anime-ink)] hover:bg-[var(--anime-paper)] shrink-0 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Short-video warning */}
        {metrics.isShort && (
          <div
            role="status"
            className="mt-3 flex items-start gap-2 rounded-lg border border-[var(--anime-error)]/40 bg-[var(--anime-error-wash)] px-3 py-2 text-xs text-[var(--anime-error)]"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Video ({metrics.videoDurSec.toFixed(1)} dtk) lebih pendek dari durasi slot (
              {metrics.slotDurSec.toFixed(1)} dtk) — sisa {metrics.missingSec.toFixed(1)} dtk akan
              tampil kosong.
            </span>
          </div>
        )}

        {/* Crop Canvas */}
        <div className="mt-3 flex justify-center rounded-lg border border-[var(--anime-rule)] bg-[var(--anime-paper)] p-3">
          <canvas
            ref={canvasRef}
            data-testid="video-edit-canvas"
            width={CW}
            height={CH}
            onPointerDown={handleStageDown}
            onPointerMove={handleStageMove}
            onPointerUp={handleStageUp}
            onPointerCancel={handleStageUp}
            onWheel={handleStageWheel}
            className="aspect-square w-full max-w-[300px] sm:max-w-[330px] rounded-md cursor-grab active:cursor-grabbing touch-none select-none"
          />
        </div>

        {/* Play / Pause & Volume */}
        <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <div aria-hidden="true" />
          <button
            type="button"
            onClick={togglePlay}
            aria-label={playing ? 'Jeda video' : 'Putar video'}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[var(--anime-paper)] border border-[var(--anime-edge)] text-[var(--anime-ink)] hover:border-[var(--anime-accent-ink)] cursor-pointer justify-self-center"
          >
            {playing ? (
              <Pause className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Play className="h-4 w-4 ml-0.5" aria-hidden="true" />
            )}
          </button>

          <div className="flex items-center gap-1.5 justify-self-end">
            <button
              type="button"
              onClick={() => {
                if (volume > 0) {
                  lastNonZeroVolRef.current = volume;
                  setVolume(0);
                } else {
                  setVolume(lastNonZeroVolRef.current || 1);
                }
              }}
              aria-label={volume > 0 ? 'Bisukan audio video' : 'Aktifkan audio video'}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[var(--anime-muted)] hover:text-[var(--anime-ink)] cursor-pointer"
            >
              {volume > 0 ? (
                <Volume2 className="h-4 w-4" aria-hidden="true" />
              ) : (
                <VolumeX className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            <input
              type="range"
              aria-label="Volume audio video"
              min={0}
              max={100}
              step={1}
              value={Math.round(volume * 100)}
              onChange={(e) => {
                const v = Math.max(0, Math.min(1, Number(e.target.value) / 100));
                if (v > 0) lastNonZeroVolRef.current = v;
                setVolume(v);
              }}
              className="w-20 accent-[var(--anime-accent-ink)] cursor-pointer"
            />
          </div>
        </div>

        {/* Fixed-Duration Slip-Trim Filmstrip */}
        <div className="mt-3 space-y-1.5">
          <div
            ref={trackRef}
            data-testid="video-trim-track"
            onPointerDown={handleTrackDown}
            onPointerMove={handleTrackMove}
            onPointerUp={handleTrackUp}
            onPointerCancel={handleTrackUp}
            className={`relative h-14 w-full overflow-hidden rounded-lg border border-[var(--anime-rule)] bg-[var(--anime-raised)] select-none touch-none ${
              metrics.canSlide ? 'cursor-ew-resize' : 'cursor-default'
            }`}
          >
            <canvas
              ref={thumbsCanvasRef}
              width={600}
              height={56}
              className="h-full w-full block object-cover"
            />

            {/* Dimmed outside window */}
            <div
              aria-hidden="true"
              style={{ width: `${metrics.leftPct.toFixed(3)}%` }}
              className="pointer-events-none absolute inset-y-0 left-0 bg-black/65"
            />
            <div
              aria-hidden="true"
              style={{ width: `${metrics.rightPct.toFixed(3)}%` }}
              className="pointer-events-none absolute inset-y-0 right-0 bg-black/65"
            />

            {/* Active slip window */}
            <div
              data-testid="video-trim-window"
              style={{
                left: `${metrics.leftPct.toFixed(3)}%`,
                width: `${metrics.winPct.toFixed(3)}%`,
              }}
              className="pointer-events-none absolute inset-y-0 rounded-md border-2 border-[var(--anime-ink)] shadow-[0_0_0_1px_rgba(0,0,0,0.6)]"
            >
              <span className="absolute left-1.5 top-1 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white tabular-nums">
                {metrics.isShort
                  ? `${metrics.videoDurSec.toFixed(1)}s / ${metrics.slotDurSec.toFixed(1)}s`
                  : `${metrics.slotDurSec.toFixed(1)}s`}
              </span>
              {playFrac >= 0 && (
                <div
                  aria-hidden="true"
                  style={{ left: `${(Math.max(0, Math.min(1, playFrac)) * 100).toFixed(2)}%` }}
                  className="absolute inset-y-0 w-0.5 bg-[var(--anime-accent-ink)]"
                />
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--anime-muted)]">
            <span className="truncate">
              {metrics.isShort
                ? 'Lebih pendek dari slot'
                : metrics.canSlide
                  ? 'Geser untuk memilih'
                  : 'Durasi pas dengan slot'}
            </span>
            <span className="font-mono tabular-nums text-[var(--anime-secondary)] whitespace-nowrap shrink-0">
              {fmtSec(metrics.clampedStartSec)} – {fmtSec(metrics.shownEndSec)} /{' '}
              {fmtSec(metrics.videoDurSec)}
            </span>
          </div>
        </div>

        {/* Zoom + Reset */}
        <div className="mt-4 flex items-center gap-3">
          <label
            htmlFor="video-zoom-slider"
            className="text-xs font-medium text-[var(--anime-secondary)] shrink-0"
          >
            Zoom
          </label>
          <input
            id="video-zoom-slider"
            type="range"
            min={1}
            max={4}
            step={0.05}
            value={zoom}
            onChange={(e) => {
              const nextZ = Number(e.target.value);
              zoomRef.current = nextZ;
              setZoom(nextZ);
              renderFrame();
            }}
            className="flex-1 accent-[var(--anime-accent-ink)] cursor-pointer"
          />
          <button
            type="button"
            onClick={handleReset}
            aria-label="Reset posisi dan potong video"
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--anime-rule)] text-[var(--anime-muted)] hover:text-[var(--anime-ink)] hover:bg-[var(--anime-paper)] shrink-0 cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Actions */}
        <div className="mt-4 flex items-center justify-end gap-3 pt-4 border-t border-[var(--anime-rule)]">
          <button
            type="button"
            onClick={() => {
              stopPlay();
              onCancel();
            }}
            className="min-h-[44px] rounded-lg border border-[var(--anime-edge)] px-5 py-2 text-xs font-semibold text-[var(--anime-ink)] hover:bg-[var(--anime-paper)] cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className="min-h-[44px] rounded-lg bg-[var(--anime-mint)] px-5 py-2 text-xs font-semibold text-[var(--anime-mint-dark)] hover:bg-[var(--anime-mint-hover)] cursor-pointer"
          >
            Terapkan
          </button>
        </div>
      </div>
    </div>
  );
}
