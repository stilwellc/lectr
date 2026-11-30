'use client';

import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { MARKETS, type Market } from '../constants';
import { useMarket } from '../lib/market';
import MarketIcon from './MarketIcon';

/**
 * MarketSwitch — THE EXCHANGE RAIL (Aug 2026 redesign; "the door to the app").
 *
 * Not a row of floating pills: one hairline-framed band, eight markets as
 * fused CELLS on shared hairlines — the index rail of a trading floor. Every
 * cell carries ONE standardized micro-read — the live-lot count (Collin,
 * Aug 22 2026: no % in the rail; one grammar, eight cells) — so the floor
 * hums before you choose. The active cell is marked the same way on every
 * page: an ink bar on its bottom edge, a faint ink wash, the name in ink.
 *
 * Total market is the ANCHOR — first cell, wider. Its read is the total live
 * count.
 *
 * ≤899px the rail is ONE line: short names in a row that scrolls sideways
 * (the chosen market is kept in view), with a one-line caption under it on
 * the door: "Watches · 463 live lots".
 *
 * `compact` (inner pages) is the same chassis with the data stripped: one
 * row, no reads, no caption.
 */

function fmtCount(n: number): string {
  return n.toLocaleString('en-US');
}

/* THE ONE FORM (Nov 30 2026). The rail's base rules live in globals.css
   (.ray-rail …); these sit on top of them and travel with the component, so
   every page that mounts the switch gets the same strip:
     · one active state everywhere: an ink bar on the cell's bottom edge, a
       faint ink wash, the name in ink (no gold filament, no halo)
     · the stray ink rule right of "Total market" is gone (it was the anchor's
       dark-era shadow), the anchor is parted by the same hairline as the rest
     · at 899px and under ONE line: short names in a row that scrolls sideways,
       44px tall, in place of a 2 x 4 keypad
   Selectors carry `.lx-rail[role]` so they outrank the base and the makers
   page's own compact rules without !important. */
const RAIL_CSS = `
.ray-rail.lx-rail[role] { border: 1px solid var(--lx-line); border-radius: 12px; background: var(--lx-raised); box-shadow: none; }
.ray-rail.lx-rail[role] .ray-rail-cell { border-left-color: var(--lx-line); }
.ray-rail.lx-rail[role] .ray-rail-anchor { border-right: 0; box-shadow: none; }
.ray-rail.lx-rail[role] .ray-rail-top { color: var(--lx-ink-3); }
.ray-rail.lx-rail[role] .ray-rail-name { font-weight: 450; letter-spacing: 0; color: var(--lx-ink-2); }
.ray-rail.lx-rail[role] .ray-rail-read { letter-spacing: 0; color: var(--lx-ink-3); }
.ray-rail.lx-rail[role] .ray-rail-read b { font-weight: 500; color: var(--lx-ink-2); }
.ray-rail.lx-rail[role] .ray-rail-cell:hover .ray-rail-name { color: var(--lx-ink); }
.ray-rail.lx-rail[role] .ray-rail-cell::before { inset: auto 0 0 0; height: 2px; background: var(--lx-ink); }
.ray-rail.lx-rail[role] .ray-rail-cell[data-active=true] { background: color-mix(in srgb, var(--lx-ink) 5%, transparent); box-shadow: none; }
.ray-rail.lx-rail[role] .ray-rail-cell[data-active=true] .ray-rail-name { color: var(--lx-ink); font-weight: 500; }
.ray-rail.lx-rail[role] .ray-rail-cell[data-active=true] .ray-rail-top { color: var(--lx-ink); }
.ray-rail.lx-rail[role] .ray-rail-cell[data-active=true] .ray-rail-read { color: var(--lx-ink-3); }
.ray-rail.lx-rail[role] .ray-rail-cell[data-active=true] .ray-rail-read b { color: var(--lx-ink); }
.ray-rail.lx-rail[role] .ray-rail-cell:focus-visible { outline: 2px solid var(--lx-ink); outline-offset: -3px; }
.lx-rail-cap { display: none; }
@media (min-width: 900px) and (max-width: 1080px) {
  .ray-rail.lx-rail[role][data-variant=door] .ray-rail-anchor { background: var(--lx-raised); }
}
@media (max-width: 899px) {
  .ray-rail.lx-rail[role] {
    display: flex; flex-wrap: nowrap; overflow-x: auto; overscroll-behavior-x: contain;
    scrollbar-width: none; -webkit-overflow-scrolling: touch;
  }
  .ray-rail.lx-rail[role]::-webkit-scrollbar { display: none; }
  .ray-rail.lx-rail[role] .ray-rail-cell,
  .ray-rail.lx-rail[role] .ray-rail-anchor {
    flex: 1 0 auto; height: 44px; min-width: 0; padding: 0 14px;
    border-top: 0; border-left: 1px solid var(--lx-line);
  }
  .ray-rail.lx-rail[role] .ray-rail-cell:first-child { border-left: 0; }
  .ray-rail.lx-rail[role] .ray-rail-top { flex-direction: row; gap: 0; }
  .ray-rail.lx-rail[role] .ray-rail-top svg { display: none; }
  .ray-rail.lx-rail[role] .ray-rail-name { font-size: 13.5px; }
  .ray-rail.lx-rail[role] .ray-rail-name-full { display: none; }
  .ray-rail.lx-rail[role] .ray-rail-name-short { display: inline; }
  .ray-rail.lx-rail[role] .ray-rail-read { display: none; }
  .lx-rail-cap {
    display: block; margin: 8px 2px 0;
    font-family: var(--font-sans), sans-serif; font-size: var(--t-label, 13px); line-height: 1.4;
    color: var(--lx-ink-3); font-variant-numeric: tabular-nums;
  }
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
  const active = MARKETS.find(m => m.key === market) ?? MARKETS[0];

  // the one-line phone strip scrolls sideways: keep the chosen market in
  // view. Only the rail's own scrollLeft moves (never scrollIntoView, which
  // would also scroll the page to the rail).
  useEffect(() => {
    const rail = railRef.current;
    if (!rail || rail.scrollWidth <= rail.clientWidth) return;
    const cell = rail.querySelector<HTMLElement>('.ray-rail-cell[data-active="true"]');
    if (!cell) return;
    rail.scrollLeft = Math.max(0, cell.offsetLeft - (rail.clientWidth - cell.offsetWidth) / 2);
  }, [market]);

  /** the cell's micro-read — one grammar for all eight: "N live" */
  const readOf = (key: Market): number | '—' | null => {
    if (!door) return null;
    if (readsPending) return '—';
    const n = reads?.[key];
    return n ?? null;
  };

  // THE CAPTION (phone door) — the chosen market and its live count in one
  // quiet sentence-case line under the strip (it was an uppercase mono
  // "flap" inside a 2 x 4 keypad).
  const caption = (() => {
    if (!door) return null;
    const n = reads?.[active.key];
    if (readsPending) return `${active.label} · — live lots`;
    if (n != null) return `${active.label} · ${fmtCount(n)} live ${n === 1 ? 'lot' : 'lots'}`;
    return active.label;
  })();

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
      {caption && (
        // the caption repeats the selected tab's own name + count (already
        // announced on the tab) — hidden from AT, and outside the tablist so
        // the tablist owns only tabs
        <p className="lx-rail-cap" aria-hidden="true">{caption}</p>
      )}
    </>
  );
}
