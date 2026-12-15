'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw, ZoomIn, ZoomOut, X, Check } from 'lucide-react';
import {
  computeCropFromPanZoom,
  renderCroppedPhotoBlob,
} from '@/lib/api/photoUpload';
import type { CropBox } from '@/lib/api/types';

interface PhotoCropModalProps {
  open: boolean;
  slotIndex: number;
  slotWidth: number;
  slotHeight: number;
  sourceBlob: Blob;
  sourceWidth: number;
  sourceHeight: number;
  initialCrop: CropBox;
  onCancel: () => void;
  onApply: (result: {
    croppedBlob: Blob;
    width: number;
    height: number;
    crop: CropBox;
  }) => void;
}

export function PhotoCropModal({
  open,
  slotIndex,
  slotWidth,
  slotHeight,
  sourceBlob,
  sourceWidth,
  sourceHeight,
  initialCrop,
  onCancel,
  onApply,
}: PhotoCropModalProps) {
  const [panX, setPanX] = useState(initialCrop.panX);
  const [panY, setPanY] = useState(initialCrop.panY);
  const [zoom, setZoom] = useState(initialCrop.zoom);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
  }>({ active: false, startX: 0, startY: 0, origPanX: 0, origPanY: 0 });
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const url = URL.createObjectURL(sourceBlob);
    queueMicrotask(() => {
      if (active) setPreviewUrl(url);
    });
    return () => {
      active = false;
      URL.revokeObjectURL(url);
    };
  }, [open, sourceBlob]);

  const cropBox = useMemo(
    () =>
      computeCropFromPanZoom(
        sourceWidth,
        sourceHeight,
        slotWidth,
        slotHeight,
        panX,
        panY,
        zoom,
      ),
    [sourceWidth, sourceHeight, slotWidth, slotHeight, panX, panY, zoom],
  );

  if (!open) return null;

  const [u0, v0, u1, v1] = cropBox.uv;
  const cropWFrac = Math.max(0.01, u1 - u0);
  const cropHFrac = Math.max(0.01, v1 - v0);

  // Position image inside fixed slot viewport so [u0..u1, v0..v1] fills 100% of frame
  const imgWidthPct = (1 / cropWFrac) * 100;
  const imgHeightPct = (1 / cropHFrac) * 100;
  const imgLeftPct = -(u0 / cropWFrac) * 100;
  const imgTopPct = -(v0 / cropHFrac) * 100;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origPanX: panX,
      origPanY: panY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const dx = (e.clientX - dragRef.current.startX) / Math.max(80, rect.width * 0.5);
    const dy = (e.clientY - dragRef.current.startY) / Math.max(80, rect.height * 0.5);
    // Dragging image right moves crop window left (decreasing panX)
    setPanX(Math.max(-1, Math.min(1, dragRef.current.origPanX - dx)));
    setPanY(Math.max(-1, Math.min(1, dragRef.current.origPanY - dy)));
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const delta = -Math.sign(e.deltaY) * 0.12;
    setZoom((z) => Math.max(1, Math.min(4, Number((z + delta).toFixed(2)))));
  };

  const handleConfirm = async () => {
    setApplying(true);
    setError(null);
    try {
      const rendered = await renderCroppedPhotoBlob(
        sourceBlob,
        cropBox,
        slotWidth,
        slotHeight,
      );
      onApply({
        croppedBlob: rendered.blob,
        width: rendered.width,
        height: rendered.height,
        crop: cropBox,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to crop image.');
    } finally {
      setApplying(false);
    }
  };

  const aspectRatio = slotWidth / Math.max(1, slotHeight);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Crop and position photo ${slotIndex + 1}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-lg rounded-2xl border border-white/12 bg-[#121215] p-5 shadow-2xl">
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-white/10">
          <div>
            <h2 className="text-base font-semibold text-white">
              Adjust Photo Slot {slotIndex + 1}
            </h2>
            <p className="text-xs text-zinc-400 tabular-nums">
              Target frame: {slotWidth}×{slotHeight} · Drag to reposition, scroll or slide to zoom
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close crop dialog"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-zinc-400 hover:text-white hover:bg-white/5 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Interactive crop stage */}
        <div className="my-5 flex justify-center bg-[#09090a] rounded-xl p-4 border border-white/8">
          <div
            ref={stageRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={handleWheel}
            style={{
              aspectRatio: `${slotWidth} / ${slotHeight}`,
              width: aspectRatio >= 1 ? 'min(340px, 100%)' : 'auto',
              height: aspectRatio < 1 ? 'min(340px, 50vh)' : 'auto',
            }}
            className="relative overflow-hidden rounded-lg border-2 border-[#d4ff2b] bg-zinc-950 cursor-grab active:cursor-grabbing select-none touch-none"
          >
            {previewUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={previewUrl}
                alt={`Crop preview for slot ${slotIndex + 1}`}
                draggable={false}
                style={{
                  position: 'absolute',
                  width: `${imgWidthPct}%`,
                  height: `${imgHeightPct}%`,
                  left: `${imgLeftPct}%`,
                  top: `${imgTopPct}%`,
                  maxWidth: 'none',
                  maxHeight: 'none',
                  pointerEvents: 'none',
                }}
              />
            )}
            {/* Composition rule-of-thirds overlay */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3"
            >
              {Array.from({ length: 9 }).map((_, idx) => (
                <div key={idx} className="border border-white/15" />
              ))}
            </div>
          </div>
        </div>

        {/* Zoom & position controls */}
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(1, Number((z - 0.2).toFixed(2))))}
              aria-label="Zoom out"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-zinc-300 hover:bg-white/5 cursor-pointer"
            >
              <ZoomOut className="h-4 w-4" aria-hidden="true" />
            </button>
            <label htmlFor="crop-zoom-slider" className="sr-only">
              Zoom level
            </label>
            <input
              id="crop-zoom-slider"
              type="range"
              min={1}
              max={4}
              step={0.05}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="flex-1 accent-[#d4ff2b] cursor-pointer"
            />
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(4, Number((z + 0.2).toFixed(2))))}
              aria-label="Zoom in"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-zinc-300 hover:bg-white/5 cursor-pointer"
            >
              <ZoomIn className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="w-12 text-right font-mono text-xs text-zinc-300 tabular-nums">
              {zoom.toFixed(2)}×
            </span>
          </div>

          <div className="flex items-center justify-between text-xs text-zinc-400 font-mono tabular-nums">
            <span>
              UV [{u0.toFixed(2)}, {v0.toFixed(2)}, {u1.toFixed(2)}, {v1.toFixed(2)}]
            </span>
            <button
              type="button"
              onClick={() => {
                setPanX(0);
                setPanY(0);
                setZoom(1);
              }}
              className="inline-flex items-center gap-1.5 text-zinc-300 hover:text-white cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset center</span>
            </button>
          </div>
        </div>

        {error && (
          <p role="alert" className="mt-3 text-xs text-red-400">
            {error}
          </p>
        )}

        <div className="mt-5 flex items-center justify-end gap-3 pt-4 border-t border-white/10">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-white/12 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-white/5 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={applying}
            onClick={handleConfirm}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#d4ff2b] px-4 py-2 text-xs font-semibold text-[#09090a] hover:bg-[#e1ff66] disabled:opacity-60 cursor-pointer"
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{applying ? 'Applying crop…' : 'Apply crop'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
