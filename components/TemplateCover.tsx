'use client';

import { useEffect, useRef, useState } from 'react';
import { Film } from 'lucide-react';

interface TemplateCoverProps {
  src: string;
  fallbackSrc?: string;
  alt: string;
  /** Extra classes for the <img> itself (hover transforms live here). */
  className?: string;
}

/**
 * Cover art that fades in from a blurred state instead of popping in.
 * Falls back cleanly to `fallbackSrc` or an icon placeholder instead of
 * showing a broken image icon when an upstream cover is unavailable.
 */
export function TemplateCover({ src, fallbackSrc, alt, className = '' }: TemplateCoverProps) {
  return (
    <TemplateCoverInner
      key={`${src}|${fallbackSrc ?? ''}`}
      src={src}
      fallbackSrc={fallbackSrc}
      alt={alt}
      className={className}
    />
  );
}

function TemplateCoverInner({ src, fallbackSrc, alt, className = '' }: TemplateCoverProps) {
  const imgRef = useRef<HTMLImageElement>(null);
  const [activeSrc, setActiveSrc] = useState(src);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const img = imgRef.current;
    if (img?.complete && img.naturalWidth > 0) {
      queueMicrotask(() => setLoaded(true));
    }
  }, [activeSrc]);

  const handleError = () => {
    if (fallbackSrc && activeSrc !== fallbackSrc) {
      setLoaded(false);
      setActiveSrc(fallbackSrc);
      return;
    }
    setFailed(true);
  };

  if (failed) {
    return (
      <span
        role="img"
        aria-label={alt}
        className="absolute inset-0 flex items-center justify-center bg-[var(--anime-raised)] text-[var(--anime-muted)]"
      >
        <Film className="h-4 w-4 opacity-70" aria-hidden="true" />
      </span>
    );
  }

  return (
    <>
      <span
        aria-hidden="true"
        className={`absolute inset-0 bg-[var(--anime-raised)] transition-opacity duration-500 ${
          loaded ? 'opacity-0' : 'opacity-100'
        }`}
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={imgRef}
        src={activeSrc}
        alt={alt}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)}
        onError={handleError}
        className={`viaa-cover absolute inset-0 h-full w-full object-cover ${
          loaded ? 'opacity-100 blur-0' : 'scale-[1.03] opacity-70 blur-lg'
        } ${className}`}
      />
    </>
  );
}
