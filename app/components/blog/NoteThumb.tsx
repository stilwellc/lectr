'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * The photo on a note's small plates (the shelf's tiles, a lot row's
 * thumbnail). It hangs OVER the plate's own quiet mark — a letter or the drawn
 * line — and is only ever visible once it has really arrived:
 *   · still on its way after the page is live → hidden (data-wait), so the
 *     mark shows instead of a blank white tile, then it fades in;
 *   · refused, missing, or blocked by the house (an image that "loads" with no
 *     pixels) → unmounted, and the mark stays.
 * A broken-image icon can never print. Decorative: the row's title names the
 * lot, so the alt is empty.
 */
export default function NoteThumb({ src, eager, size }: { src?: string; eager?: boolean; size?: number }) {
  const [state, setState] = useState<'first' | 'wait' | 'ok' | 'dead'>('first');
  const ref = useRef<HTMLImageElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) { setState('first'); return; }
    setState(el.complete ? (el.naturalWidth > 0 ? 'ok' : 'dead') : 'wait');
  }, [src]);
  if (!src || state === 'dead') return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={ref}
      src={src}
      alt=""
      width={size}
      height={size}
      data-wait={state === 'wait' ? '' : undefined}
      referrerPolicy="no-referrer"
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      onLoad={e => setState(e.currentTarget.naturalWidth > 0 ? 'ok' : 'dead')}
      onError={() => setState('dead')}
    />
  );
}
