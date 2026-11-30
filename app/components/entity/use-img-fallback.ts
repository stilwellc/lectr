'use client';
/**
 * useImgFallback — A PLATE'S PHOTO WITH SOMEWHERE TO FALL BACK TO (Nov 30 2026).
 *
 * A plate is handed its candidate photos in order of preference. The first that paints stays. One that errors, or
 * arrives with no pixels, or is still not there a few seconds after its plate came into view (some auction image
 * hosts neither answer nor refuse), hands over to the next. The last candidate is never timed out: a slow photo is
 * better than none. With every candidate gone `src` is undefined and the plate shows its own mark.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

export function useImgFallback(srcs: readonly string[] | undefined, stallMs = 3000) {
  const [at, setAt] = useState(0);
  const ref = useRef<HTMLImageElement | null>(null);
  const n = srcs?.length ?? 0;
  const src = srcs?.[at];
  const next = useCallback(() => setAt(i => i + 1), []);
  useEffect(() => {
    const el = ref.current;
    if (!el || !src || at >= n - 1) return;
    if (el.complete && el.naturalWidth > 0) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const arm = () => {
      if (timer) return;
      timer = setTimeout(() => { if (!(el.complete && el.naturalWidth > 0)) next(); }, stallMs);
    };
    if (typeof IntersectionObserver === 'undefined') { arm(); return () => { if (timer) clearTimeout(timer); }; }
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { arm(); io.disconnect(); } }, { rootMargin: '200px' });
    io.observe(el);
    return () => { io.disconnect(); if (timer) clearTimeout(timer); };
  }, [src, at, n, next, stallMs]);
  const onLoad = useCallback((e: { currentTarget: HTMLImageElement }) => {
    if (e.currentTarget.naturalWidth > 0) e.currentTarget.dataset.on = '1'; else next();
  }, [next]);
  return { src, ref, onLoad, onError: next };
}
