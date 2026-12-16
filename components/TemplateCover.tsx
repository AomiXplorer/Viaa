'use client';

import { useEffect, useRef, useState } from 'react';

interface TemplateCoverProps {
  src: string;
  alt: string;
  /** Extra classes for the <img> itself (hover transforms live here). */
  className?: string;
}

/**
 * Cover art that fades in from a blurred state instead of popping in.
 * A cached image is detected on mount so returning to the page does not
 * animate something that is already there.
 */
export function TemplateCover({ src, alt, className = '' }: TemplateCoverProps) {
  const imgRef = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const img = imgRef.current;
    if (img?.complete && img.naturalWidth > 0) setLoaded(true);
  }, [src]);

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
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => setLoaded(true)}
        className={`viaa-cover absolute inset-0 h-full w-full object-cover ${
          loaded ? 'opacity-100 blur-0' : 'scale-[1.03] opacity-70 blur-lg'
        } ${className}`}
      />
    </>
  );
}
