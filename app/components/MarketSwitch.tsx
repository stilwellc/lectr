'use client';

import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { MARKETS, type Market } from '../constants';
import { useMarket } from '../lib/market';
import MarketIcon from './MarketIcon';

/**
 * MarketSwitch — the market door, one component on every page that scopes by
 * market (home, /value, /makers, /analytics).
 *
 * Nov 30 2026 — ONE FORM, TWO SHAPES:
 *   · a desk (≥900px): a tab strip on a hairline. Icon, name, and on the door
 *     the live-lot count beside it; the chosen market is ink with an ink rule
 *     under it. No box, no cells.
 *   · a phone: a segmented row of pills that scrolls sideways. The chosen
 *     market is the one filled pill (ink), carries its live count, and is
 *     scrolled into view.
 * It was a hairline-framed band of eight fused cells (and, before that, a
 * 2 x 4 keypad on a phone) with a caption line repeating the choice under it.
 *
 * Every tab carries ONE standardized read — the live-lot count (Collin,
 * Aug 22 2026: no % in the rail). `compact` (inner pages) is the same strip
 * without the counts.
 */

function fmtCount(n: number): string {
  return n.toLocaleString('en-US');
}

/* The rail's base rules live in globals.css (.ray-rail …); these sit on top of
   them and travel with the component, so every page that mounts the switch
   gets the same strip. Selectors carry `.lx-rail[role][data-variant]` so they
   outrank the base and the pages' own compact rules without !important. */
const R = '.ray-rail.lx-rail[role][data-variant]';
const RAIL_CSS = `
${R} {
  display: flex; flex-wrap: nowrap; gap: 0 26px; width: auto; min-width: 0;
  border: 0; border-bottom: 1px solid var(--lx-line); border-radius: 0; background: none; box-shadow: none;
  overflow-x: auto; overflow-y: hidden; scrollbar-width: none; -webkit-mask-image: none; mask-image: none;
}
${R}::-webkit-scrollbar { display: none; }
${R} .ray-rail-cell, ${R} .ray-rail-anchor {
  position: relative; flex: 0 0 auto; flex-direction: row; align-items: center; gap: 7px;
  min-width: 0; height: 46px; padding: 0 1px; border: 0; background: none; box-shadow: none; filter: none;
}
${R} .ray-rail-top { flex-direction: row; align-items: center; gap: 8px; color: var(--lx-ink-3); }
${R} .ray-rail-top svg { width: 15px; height: 15px; }
${R} .ray-rail-name { font-size: 14.5px; font-weight: 400; letter-spacing: 0; color: var(--lx-ink-2); }
/* the count beside the name: the figure alone, in mono (the word is for AT) */
${R} .ray-rail-read { margin: 0; font-size: 0; letter-spacing: 0; color: var(--lx-ink-3); }
${R} .ray-rail-read b { font-family: var(--font-mono), monospace; font-size: 12px; font-weight: 400; color: var(--lx-ink-3); }
${R} .ray-rail-cell:hover { background: none; }
${R} .ray-rail-cell:hover .ray-rail-name, ${R} .ray-rail-cell:hover .ray-rail-top { color: var(--lx-ink); }
${R} .ray-rail-cell::before { inset: auto 0 0 0; height: 2px; border-radius: 2px 2px 0 0; background: var(--lx-ink); }
${R} .ray-rail-cell[data-active=true] { background: none; box-shadow: none; }
${R} .ray-rail-cell[data-active=true] .ray-rail-name { color: var(--lx-ink); font-weight: 500; }
${R} .ray-rail-cell[data-active=true] .ray-rail-top { color: var(--lx-ink); }
${R} .ray-rail-cell[data-active=true] .ray-rail-read b { color: var(--lx-ink-2); }
${R} .ray-rail-cell:focus-visible { outline: 2px solid var(--lx-ink); outline-offset: -2px; border-radius: 6px; }
@media (min-width: 900px) and (max-width: 1180px) {
  ${R} { gap: 0 20px; }
  ${R} .ray-rail-top svg { display: none; }
}
@media (max-width: 899px) {
  ${R} {
    gap: 8px; padding: 2px 0; border-bottom: 0;
    overscroll-behavior-x: contain; -webkit-overflow-scrolling: touch; scroll-padding-inline: 16px;
  }
  ${R} .ray-rail-cell, ${R} .ray-rail-anchor {
    height: 40px; padding: 0 15px; border: 1px solid var(--lx-line); border-radius: 999px; background: var(--lx-raised);
    transition: background .18s ease, border-color .18s ease;
  }
  /* a 40px pill with a 44px touch target */
  ${R} .ray-rail-cell::after { content: ''; position: absolute; inset: -3px 0; }
  ${R} .ray-rail-cell::before { display: none; }
  ${R} .ray-rail-top svg { display: none; }
  ${R} .ray-rail-name { font-size: 14px; }
  ${R} .ray-rail-name-full { display: none; }
  ${R} .ray-rail-name-short { display: inline; }
  ${R} .ray-rail-read { display: none; }
  ${R} .ray-rail-cell[data-active=true] { background: var(--lx-ink); border-color: var(--lx-ink); }
  ${R} .ray-rail-cell[data-active=true] .ray-rail-name { color: var(--lx-ground); font-weight: 450; }
  ${R} .ray-rail-cell[data-active=true] .ray-rail-read { display: inline; }
  ${R} .ray-rail-cell[data-active=true] .ray-rail-read b { color: var(--lx-ground); opacity: 0.66; }
  ${R} .ray-rail-cell:focus-visible { outline-offset: 2px; border-radius: 999px; }
}
`;

export default function MarketSwitch({
  compact = false,
  lit = false,
  open = false,
  reads,
  readsPending = false,
}: {
  /** inner-page variant: the rail dimmed to navigation duty — no reads, no
   *  caption. Home omits it and gets the full door. */
  compact?: boolean;
  /** the active cell wears the view's single lit treatment — ONLY pass true
   *  where the switch is that view's lit element (home). */
  lit?: boolean;
  /** arms the once-per-session "board energizes" entrance (motion-gated). */
  open?: boolean;
  /** per-market live-lot counts (door only) — the one standardized read.
   *  Missing key → the cell simply prints no read. */
  reads?: Partial<Record<Market, number>>;
  /** the reads are counts over the whole live book and it has not landed
   *  yet (a first-screen slice, or still loading): each prints '—' */
  readsPending?: boolean;
}) {
  const { market, setMarket } = useMarket();
  const railRef = useRef<HTMLDivElement>(null);

  // The energize beat is a pure enhancement over the already-correct resting
  // rail. Armed once per session (same key the pill ripple used), motion
  // allowed, first non-cached paint only. The filament + halo are CSS on
  // [data-active] from first paint — a skipped beat still shows one lamp.
  const [energize, setEnergize] = useState(false);
  useEffect(() => {
    if (!open) return;
    try {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      if (sessionStorage.getItem('lectr-marketopen')) return;
      sessionStorage.setItem('lectr-marketopen', '1');
    } catch {
      return;
    }
    setEnergize(true);
    const t = setTimeout(() => setEnergize(false), 1900);
    return () => clearTimeout(t);
    // decided once at mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Roving tabindex — a tablist owes arrow keys. Arrows move focus (manual
  // activation: Enter/Space press the button natively).
  const onKeys = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const delta =
      e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 :
      e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!delta) return;
    e.preventDefault();
    const cells = railRef.current?.querySelectorAll<HTMLButtonElement>('.ray-rail-cell');
    if (!cells?.length) return;
    cells[(i + delta + cells.length) % cells.length].focus();
  };

  const door = !compact;

  // the one-line phone strip scrolls sideways: keep the chosen market in
  // view. Only the rail's own scrollLeft moves (never scrollIntoView, which
  // would also scroll the page to the rail).
  useEffect(() => {
    const rail = railRef.current;
    if (!rail || rail.scrollWidth <= rail.clientWidth) return;
    const cell = rail.querySelector<HTMLElement>('.ray-rail-cell[data-active="true"]');
    if (!cell) return;
    const r = rail.getBoundingClientRect(), c = cell.getBoundingClientRect();
    rail.scrollLeft = Math.max(0, rail.scrollLeft + (c.left - r.left) - (r.width - c.width) / 2);
  }, [market]);

  /** the cell's micro-read — one grammar for all eight: "N live" */
  const readOf = (key: Market): number | '—' | null => {
    if (!door) return null;
    if (readsPending) return '—';
    const n = reads?.[key];
    return n ?? null;
  };

  const rail = (
    <div
      ref={railRef}
      className={`ray-rail lx-rail${energize ? ' is-open' : ''}`}
      data-variant={door ? 'door' : 'compact'}
      data-lit={door && lit ? 'true' : undefined}
      role="tablist"
      aria-label="Markets"
    >
      {MARKETS.map((m, i) => {
        const readCount = readOf(m.key);
        const isActive = market === m.key;
        return (
          <button
            key={m.key}
            role="tab"
            aria-selected={isActive}
            tabIndex={isActive ? 0 : -1}
            className={`ray-rail-cell${m.key === 'all' ? ' ray-rail-anchor' : ''}`}
            data-market={m.key}
            data-active={isActive}
            style={{ '--cell-i': i } as CSSProperties}
            onClick={() => setMarket(m.key)}
            onKeyDown={e => onKeys(e, i)}
          >
            <span className="ray-rail-top">
              <MarketIcon market={m.key} size={14} />
              <span className="ray-rail-name">
                <span className="ray-rail-name-full">{m.label}</span>
                <span className="ray-rail-name-short">{m.short}</span>
              </span>
            </span>
            {readCount != null && (
              <span className="ray-rail-read">
                <b>{readCount === '—' ? '—' : fmtCount(readCount)}</b> live
              </span>
            )}
          </button>
        );
      })}
    </div>
  );

  return (
    <>
      <style>{RAIL_CSS}</style>
      {rail}
    </>
  );
}
