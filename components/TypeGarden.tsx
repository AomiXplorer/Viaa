'use client';

import { useEffect, useRef, useState } from 'react';
import { GardenEngine, type GardenPalette } from '@/lib/gardenEngine';

const LINES = ['Tempel link.', 'Jadi video.'];

export function TypeGarden() {
  const host = useRef<HTMLHeadingElement>(null);
  const canvases = useRef<Array<HTMLCanvasElement | null>>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const element = host.current;
    if (
      !element ||
      canvases.current.length !== LINES.length ||
      canvases.current.some((canvas) => !canvas?.getContext('2d'))
    ) {
      return;
    }

    const readPalette = (): GardenPalette => {
      const css = getComputedStyle(document.documentElement);
      const read = (key: string, fb: string) => css.getPropertyValue(key).trim() || fb;
      return {
        red: read('--garden-flower', '#f43f5e'),
        blue: read('--garden-stem', '#b06a70'),
        line: read('--garden-detail', '#e9cdc7'),
        text: read('--garden-text', '#f4eeed'),
        vein: read('--garden-vein', '#be123c'),
      };
    };

    const readFont = () => {
      const css = getComputedStyle(document.documentElement);
      const face = css.getPropertyValue('--font-title').trim();
      return face ? `${face}, system-ui, sans-serif` : 'system-ui, sans-serif';
    };

    const getAlign = (): 'left' | 'center' => (window.innerWidth < 1024 ? 'center' : 'left');

    const palette = readPalette();
    const fontFamily = readFont();
    const gardens = canvases.current.map((canvas, index) => {
      const g = new GardenEngine(canvas!, palette, fontFamily, {
        layoutText: LINES[index],
        maxDpr: window.innerWidth < 700 ? 1.5 : 2,
        align: getAlign(),
      });
      g.props.density = 0.48;
      return g;
    });

    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    let disposed = false;
    let visible = true;
    let reduced = media.matches;
    let raf = 0;
    let last = 0;
    let paint = 0;
    let elapsed = 0;
    let letters = [-1, -1];

    const secondStart = LINES[0].length * 65 + 220;
    const typeEnd = secondStart + LINES[1].length * 65;
    const eraseStart = typeEnd + 2400;
    const eraseSecondEnd = eraseStart + LINES[1].length * 42;
    const eraseEnd = eraseSecondEnd + LINES[0].length * 42;
    const duration = eraseEnd + 320;
    const frameGap = window.innerWidth < 700 ? 1000 / 24 : 1000 / 30;

    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      last = 0;
    };

    const drawStatic = () => {
      gardens.forEach((garden, i) => {
        garden.setText(LINES[i], true);
        garden.tick(33, true);
      });
    };

    const wake = () => {
      if (!raf && visible && !disposed && !reduced && !document.hidden) {
        raf = requestAnimationFrame(frame);
      }
    };

    const frame = (now: number) => {
      raf = 0;
      if (disposed || !visible || reduced || document.hidden) {
        last = 0;
        return;
      }
      elapsed += last ? now - last : 0;
      last = now;
      const t = elapsed % duration;
      let next: number[];
      if (t < secondStart) {
        next = [Math.min(LINES[0].length, Math.floor(t / 65) + 1), 0];
      } else if (t < typeEnd) {
        next = [LINES[0].length, Math.min(LINES[1].length, Math.floor((t - secondStart) / 65) + 1)];
      } else if (t < eraseStart) {
        next = LINES.map((line) => line.length);
      } else if (t < eraseSecondEnd) {
        next = [
          LINES[0].length,
          Math.max(0, LINES[1].length - Math.floor((t - eraseStart) / 42) - 1),
        ];
      } else if (t < eraseEnd) {
        next = [Math.max(0, LINES[0].length - Math.floor((t - eraseSecondEnd) / 42) - 1), 0];
      } else {
        next = [0, 0];
      }

      if (next.some((n, i) => n !== letters[i])) {
        letters = next;
        gardens.forEach((garden, i) => garden.setText(LINES[i].slice(0, next[i])));
      }

      if (!paint || now - paint >= frameGap) {
        gardens.forEach((garden) => garden.tick(paint ? now - paint : 33));
        paint = now;
      }
      raf = requestAnimationFrame(frame);
    };

    const resize = new ResizeObserver(() => {
      const nextAlign = getAlign();
      gardens.forEach((garden) => {
        garden.align = nextAlign;
        garden.resize();
        garden.tick(33, reduced);
      });
      wake();
    });
    resize.observe(element);

    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) wake();
      else stop();
    });
    io.observe(element);

    const onPrefChange = () => {
      reduced = media.matches;
      stop();
      if (reduced) {
        drawStatic();
      } else {
        elapsed = 0;
        letters = [-1, -1];
        gardens.forEach((garden) => garden.setText('', true));
        wake();
      }
    };

    const onVisChange = () => {
      if (document.hidden) stop();
      else wake();
    };

    media.addEventListener('change', onPrefChange);
    document.addEventListener('visibilitychange', onVisChange);

    const refreshFontLayout = () => {
      if (disposed) return;
      const refreshedFont = readFont();
      gardens.forEach((garden) => {
        garden.F = refreshedFont;
        garden.cache = {};
        garden.layout(true);
        garden.tick(33, reduced);
      });
    };

    const fontSet = document.fonts;
    fontSet?.load(`700 48px ${fontFamily}`).then(refreshFontLayout).catch(() => {});
    fontSet?.ready.then(refreshFontLayout);
    fontSet?.addEventListener('loadingdone', refreshFontLayout);

    if (reduced) {
      drawStatic();
    } else {
      gardens.forEach((garden) => garden.setText(''));
    }

    queueMicrotask(() => {
      if (!disposed) setReady(true);
    });
    wake();

    return () => {
      disposed = true;
      stop();
      resize.disconnect();
      io.disconnect();
      media.removeEventListener('change', onPrefChange);
      document.removeEventListener('visibilitychange', onVisChange);
      fontSet?.removeEventListener('loadingdone', refreshFontLayout);
    };
  }, []);

  return (
    <h1 id="hero-heading" ref={host} className="garden-headline">
      <span className="sr-only">Tempel link. Jadi video.</span>
      {LINES.map((line, index) => (
        <span className="garden-headline__line" key={line} aria-hidden="true">
          <canvas
            ref={(el) => {
              canvases.current[index] = el;
            }}
            className={ready ? 'is-ready' : ''}
            aria-hidden="true"
          />
          <span className="garden-headline__fallback" data-ready={ready}>
            {line}
          </span>
        </span>
      ))}
    </h1>
  );
}
