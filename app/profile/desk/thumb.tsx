'use client';
/**
 * THE DESK'S PHOTOS (Oct 20 2026) — the desk read like a book: rows of black
 * text on paper. Every lot row now leads with its house photo, the way a
 * feed leads with the picture. The lot IS the product art (NORTHSTAR lamp law).
 *
 *   <Thumb>   a square (or round, for the Tonight strip) photo tile over a
 *             quiet monogram; a dead or ORB-blocked hotlink falls back to the
 *             letter (PlateImg). `tone` rings it in the market's own ink —
 *             the only color a photo frame may borrow.
 *   <SigPill> the signal as a filled pill (green under the market, red over):
 *             the ticker chip a trading screen prints beside a price.
 */
import React, { useEffect, useRef, useState } from 'react';
import PlateImg from '../../components/PlateImg';
import { httpsImg, sizedImg } from '../../utils';

export function Thumb({ src, label, size = 56, round = false, wide = false, tone }: {
  src?: string | null;
  /** the lot's title or maker — its first letter is the fallback */
  label?: string | null;
  size?: number;
  round?: boolean;
  /** a full-width 16:10 photo atop a card (the feed post) */
  wide?: boolean;
  tone?: 'up' | 'down' | 'ink';
}) {
  const letter = ((label || '').match(/[A-Za-zÀ-ÿ]/)?.[0] ?? '·').toUpperCase();   // a year or lot number never stands for the lot
  // ONE SOURCE for a row's photo: the same 200px rendition the agenda's plate asks for (a row and the card above it
  // used to fetch two sizes of one photo — one could land while the other stood as a letter)
  const u = src ? sizedImg(httpsImg(src), wide ? 400 : size <= 68 ? 200 : size * 3) : undefined;
  // (pass 6) a photo is decorative — the row's text says what it is; the
  // initial that stands in for a missing photo is labelled as that
  const a11y = u ? { 'aria-hidden': 'true' as const } : { role: 'img', 'aria-label': `${letter} — no photo${label ? ` of ${label}` : ''}` };
  return (
    <span className="ck-thumb" data-round={round || undefined} data-wide={wide || undefined} data-tone={tone}
      style={{ '--th': `${size}px` } as React.CSSProperties} {...a11y}>
      <span className="ck-thumb-l">{letter}</span>
      <PlateImg src={u} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
    </span>
  );
}

export function SigPill({ dir, children, title, label }: { dir: 'up' | 'down' | 'flat'; children: React.ReactNode; title?: string;
  /** the pill's meaning in words ("+12% vs estimate") — never the colour alone */
  label?: string }) {
  return <span className="ck-sigpill" data-dir={dir} title={title} role={label ? 'img' : undefined} aria-label={label}>{children}</span>;
}

/** THE PLATE (Nov 30 2026) — a lot's photo at a fixed aspect, whole
 *  (object-fit: contain) on a white plate with a 12px radius: the dashboard's
 *  cards, the picks, the week's cells. With no photo the plate stays, quiet,
 *  with the lot's initial small in its centre — never a wall of letter tiles. */
export function Plate({ src, label, ratio = '1 / 1', px = 480, className, eager = false }: {
  src?: string | null; label?: string | null;
  /** on the first screen: fetched at once, not when it nears the viewport */
  eager?: boolean;
  /** the plate's aspect (CSS aspect-ratio) */
  ratio?: string;
  /** the width the house CDN is asked for */
  px?: number;
  className?: string;
}) {
  const letter = ((label || '').match(/[A-Za-zÀ-ÿ]/)?.[0] ?? '·').toUpperCase();
  const u = src ? sizedImg(httpsImg(src), px) : undefined;
  // LOADED: the plate turns to the photo's light ground only once the photo has arrived — until then (and for a
  // photo that never does) it is the quiet well with the lot's initial. In dark mode an unloaded plate used to
  // stand as a pale or a black square. `load` does not bubble: it is caught on the way down.
  const ref = useRef<HTMLSpanElement | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const el = ref.current;
    setLoaded(false);
    if (!el || !u) return;
    const check = () => { const img = el.querySelector('img'); if (img && img.complete && img.naturalWidth > 0) setLoaded(true); };
    check();
    el.addEventListener('load', check, true);
    return () => el.removeEventListener('load', check, true);
  }, [u]);
  return (
    <span ref={ref} className={className ? `dh-plate ${className}` : 'dh-plate'} data-empty={u ? undefined : ''} data-loaded={loaded ? '' : undefined} style={{ aspectRatio: ratio }} aria-hidden>
      <span className="dh-plate-l">{letter}</span>
      <PlateImg src={u} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" referrerPolicy="no-referrer" />
    </span>
  );
}
