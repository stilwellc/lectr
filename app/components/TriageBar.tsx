'use client';
/**
 * TriageBar — the compact triage row for /value and /makers (Oct 8): closing
 * window, "new since last visit", the clean sub-categories present in the
 * current pool, house and value floor. Same pills/selects as the home feed's
 * FeedToolbar so the three pages read as one system. Counts come from `lots`
 * (the page's live pool for the current market) so a chip never offers an
 * empty cut.
 */
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { taxonOf, subChipsOf, CAT_LABEL, type CatKey, type SubChip } from '../lib/taxonomy';
import FollowChip from './FollowChip';
import { catFollow, houseFollow } from '../lib/follows';
import { facetCatOf, facetChips, toggleFacet } from '../lib/facets';
import {
  WINDOWS, VALUE_FLOORS, VALUE_CEILINGS, fmtCeiling, houseOptions, valueOptionOf, valuePatchOf, TRIAGE_DEFAULTS, isTriageActive, passesTriage, patchTriage, type TriageFilters, type HouseBaselines,
} from '../lib/feed-filters';

type TriageLot = Parameters<typeof passesTriage>[0];

const fmtFloor = (n: number) => (n >= 1000 ? `$${n / 1000}K+` : `$${n}+`);

export default function TriageBar({
  lots, filters, countFilters, onChange, prevVisitDay = null, baselines = null, shown, total, showSubs = true, label = 'Narrow the board', cats: onlyCats,
  lead, omit, pending = false, subsLabel,
}: {
  lots: TriageLot[];
  filters: TriageFilters;
  /** the filters the chip COUNTS read (default `filters`): a page that
   *  defers its re-cut (useDeferredValue) passes the deferred copy, so a
   *  click lights the chip at once and the ~10K-lot recount runs behind it */
  countFilters?: TriageFilters;
  onChange: (next: TriageFilters) => void;
  prevVisitDay?: string | null;
  /** houses' onboarding days (feed-filters houseBaselines over the page's
   *  whole book — this bar's `lots` may be a narrow lane pool) */
  baselines?: HouseBaselines | null;
  /** optional "N of M" read-out */
  shown?: number;
  total?: number;
  /** hide the sub-category chips (a page that already groups by them) */
  showSubs?: boolean;
  label?: string;
  /** offer chips only for these categories (a market's own) — a stray lot
   *  filed in another category still counts, it just gets no chip */
  cats?: readonly CatKey[];
  /** chips the page prints at the head of the first row (/makers' quick
   *  lenses: Closing tonight · Flagged · New since last visit) */
  lead?: ReactNode;
  /** first-row chips the page's `lead` already offers */
  omit?: readonly ('today' | 'new')[];
  /** (perf W13) `lots` is a first-screen slice, not the live book: the
   *  windows and value stand (no counts), the counted chips wait — their row
   *  holds its place with one '—' pill */
  pending?: boolean;
  /** one short caption over the category chips, naming what they cut ("Category within Watches"): the chips are a
   *  level BELOW the market switch, never a second set of markets */
  subsLabel?: string;
}) {
  const set = (patch: Partial<TriageFilters>) => onChange(patchTriage(filters, patch));
  const cf = countFilters ?? filters;

  // Chips adapt to the pool: a pool spanning 3+ clean categories (the total
  // market) gets CATEGORY chips; inside one or two (a single market — sports
  // is cards + memorabilia) it gets that market's SUB-category chips. Once a
  // category chip is picked, its subs appear so the reader can go one deeper.
  const chips = useMemo(() => {
    const byCat = new Map<CatKey, number>();
    // chips count the pool under every OTHER filter (window, house, value,
    // new) so a count always matches what tapping it shows
    const pool = (cf.win || cf.house || cf.minUsd || cf.newOnly)
      ? lots.filter(l => passesTriage(l, { ...cf, cat: null, sub: null, fx: [] }, { prevVisitDay, baselines }))
      : lots;
    for (const l of pool) {
      const t = taxonOf(l);
      if (onlyCats && !onlyCats.includes(t.cat)) continue;
      byCat.set(t.cat, (byCat.get(t.cat) || 0) + 1);
    }
    // the picked chip never vanishes under another filter — it shows its 0
    if (cf.cat && !byCat.has(cf.cat)) byCat.set(cf.cat, 0);
    // a market's strip (one or two categories): the shared sub builder —
    // the same chips, order and cuts as the home feed (taxonomy subChipsOf)
    if (byCat.size <= 2) return { level: 'sub' as const, items: subChipsOf(pool, cf, onlyCats) };
    const cats = Array.from(byCat.entries()).sort((a, b) => b[1] - a[1])
      .map(([cat, n]): SubChip => ({ key: `${cat}:`, cat, sub: null, label: CAT_LABEL[cat], n }));
    return { level: 'cat' as const, items: cats, deeper: cf.cat ? subChipsOf(pool, cf, [cf.cat]) : [] };
  }, [lots, cf, onlyCats, prevVisitDay, baselines]);
  // every house in the pool, plus the picked one at 0 when the pool has none
  // of it — the select never reads "All houses" while a house cuts the list
  const houses = useMemo(() => houseOptions(lots as { auctionHouse?: string | null }[], filters.house), [lots, filters.house]);
  const newCount = useMemo(
    () => lots.filter(l => passesTriage(l, { ...TRIAGE_DEFAULTS, newOnly: true }, { prevVisitDay, baselines })).length,
    [lots, prevVisitDay, baselines]
  );
  // in-category facets (Graded / Rookie / era, Film & TV / Music): counted over
  // the pool as every OTHER filter already narrows it
  const facets = useMemo(() => {
    const fc = facetCatOf(cf.cat, lots, { cats: onlyCats, fx: cf.fx });
    if (!fc) return [];
    const pool = lots.filter(l => passesTriage(l, { ...cf, fx: [] }, { prevVisitDay, baselines }));
    return facetChips(fc, pool, cf.fx);
  }, [lots, cf, onlyCats, prevVisitDay, baselines]);
  // a sub chip is active on its exact cat + sub; a category chip (the total
  // market's, or a guest category's in a market strip) while its cat is picked
  const subActive = (c: SubChip) => filters.cat === c.cat && (c.sub == null || filters.sub === c.sub);
  const catActive = (cat: CatKey) => filters.cat === cat;
  const toggleSub = (c: SubChip, inCat: boolean) => {
    // un-picking a sub inside a picked category steps back to the category
    if (subActive(c)) { set(c.sub != null && inCat ? { sub: null } : { cat: null, sub: null }); return; }
    set({ cat: c.cat, sub: c.sub });
  };
  const subPill = (c: SubChip, inCat: boolean) => (
    <button key={c.key} type="button" className="ray-toolbar-pill" data-active={subActive(c)} aria-pressed={subActive(c)}
      onClick={() => toggleSub(c, inCat)}>
      {c.label} <i>{c.n.toLocaleString()}</i>
    </button>
  );

  // PHONES: each row is one swipeable strip, so a picked control can sit
  // past the right edge ("Under $5K" lived off-screen at 390px — the reader
  // couldn't see the filter cutting the board). After any change, every
  // scrolling row brings its first active control into view — the row
  // scrolls, never the page.
  const rootRef = useRef<HTMLDivElement | null>(null);
  const activeKey = JSON.stringify(filters);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    root.querySelectorAll<HTMLElement>('.ray-triagebar-row').forEach(row => {
      if (row.scrollWidth <= row.clientWidth + 1) return;
      const on = row.querySelector<HTMLElement>('[data-active="true"]');
      if (!on) return;
      const r = row.getBoundingClientRect(), c = on.getBoundingClientRect();
      if (c.left >= r.left && c.right <= r.right) return;
      // land the control with a chip's breath of context on its left
      row.scrollLeft = Math.max(0, row.scrollLeft + (c.left - r.left) - 24);
    });
  }, [activeKey]);

  return (
    <div ref={rootRef} className="ray-triagebar" role="group" aria-label={label}>
      <style dangerouslySetInnerHTML={{ __html: `
        .ray-triagebar { display: flex; flex-direction: column; gap: 8px; margin: 0 0 14px; }
        .ray-triagebar-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
        .ray-triagebar-subs { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; padding-bottom: 2px; }
        .ray-triagebar-subs::-webkit-scrollbar { display: none; }
        .ray-triagebar-subs .ray-toolbar-pill { flex: none; }
        .ray-triagebar .ray-toolbar-select {
          -webkit-appearance: none; appearance: none; cursor: pointer; padding-right: 26px;
          background-image: linear-gradient(45deg, transparent 50%, currentColor 50%), linear-gradient(135deg, currentColor 50%, transparent 50%);
          background-position: calc(100% - 13px) 52%, calc(100% - 9px) 52%;
          background-size: 4px 4px, 4px 4px; background-repeat: no-repeat;
        }
        .ray-triagebar-cap { margin: 10px 0 6px; font-size: 12.5px; line-height: 1.3; color: var(--color-text-muted); }
        .ray-triagebar-count { margin-left: auto; font-size: 12.5px; color: var(--color-text-muted); white-space: nowrap; }
        @media (max-width: 767px) {
          .ray-triagebar .ray-toolbar-pill, .ray-triagebar .ray-toolbar-select { min-height: 44px; flex: none; }
          /* one swipeable strip per row on a phone — never a 4-row wall above the board */
          .ray-triagebar-row { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; }
          .ray-triagebar-row::-webkit-scrollbar { display: none; }
          .ray-triagebar-count { display: none; }
        }
      ` }} />
      <div className="ray-triagebar-row">
        {lead}
        {WINDOWS.filter(w => !(w.key === 'today' && omit?.includes('today'))).map(w => (
          <button key={w.key} type="button" className="ray-toolbar-pill ray-triagebar-win" data-active={filters.win === w.key} aria-pressed={filters.win === w.key}
            onClick={() => set({ win: filters.win === w.key ? null : w.key })}>
            {w.label}
          </button>
        ))}
        {newCount > 0 && !pending && !omit?.includes('new') && (
          <button type="button" className="ray-toolbar-pill" data-active={filters.newOnly} aria-pressed={filters.newOnly}
            onClick={() => set({ newOnly: !filters.newOnly })}>
            {prevVisitDay ? 'New since last visit' : 'New today'} <i>{newCount.toLocaleString()}</i>
          </button>
        )}
        {(houses.length > 1 || filters.house != null) && !pending && (
          <select className="ray-toolbar-pill ray-toolbar-select" aria-label="Auction house" data-active={filters.house != null}
            value={filters.house ?? ''} onChange={e => set({ house: e.target.value || null })}>
            <option value="">All houses</option>
            {houses.map(([h, n]) => <option key={h} value={h}>{h} ({n.toLocaleString()})</option>)}
          </select>
        )}
        <select className="ray-toolbar-pill ray-toolbar-select" aria-label="Value" data-active={filters.minUsd != null || filters.maxUsd != null}
          value={valueOptionOf(filters)} onChange={e => set(valuePatchOf(e.target.value))}>
          <option value="">Any value</option>
          {VALUE_FLOORS.map(v => <option key={`min:${v}`} value={`min:${v}`}>{fmtFloor(v)}</option>)}
          {VALUE_CEILINGS.map(v => <option key={`max:${v}`} value={`max:${v}`}>{fmtCeiling(v)}</option>)}
        </select>
        {filters.cat && <FollowChip follow={catFollow(filters.cat, filters.sub)} />}
        {filters.house && <FollowChip follow={houseFollow(filters.house)} />}
        {isTriageActive(filters) && (
          <button type="button" className="ray-toolbar-reset" onClick={() => onChange(TRIAGE_DEFAULTS)}>Clear</button>
        )}
        {shown != null && total != null && isTriageActive(filters) && (
          <span className="ray-triagebar-count">{shown.toLocaleString()} of {total.toLocaleString()}</span>
        )}
      </div>
      {/* a market strip shows even one chip (subChipsOf already dropped the
          ones that cut nothing — "Pocket & Pendant 1" is a real cut) */}
      {showSubs && pending && (
        <div className="ray-triagebar-row ray-triagebar-subs ray-markets-fade" aria-hidden>
          <span className="ray-toolbar-pill">—</span>
        </div>
      )}
      {subsLabel && showSubs && !pending && chips.items.length > (chips.level === 'cat' ? 1 : 0) && (
        <p className="ray-triagebar-cap">{subsLabel}</p>
      )}
      {showSubs && !pending && chips.items.length > (chips.level === 'cat' ? 1 : 0) && (
        <div className="ray-triagebar-row ray-triagebar-subs ray-markets-fade">
          {chips.level === 'cat'
            ? chips.items.map(c => (
              <button key={c.key} type="button" className="ray-toolbar-pill" data-active={catActive(c.cat)} aria-pressed={catActive(c.cat)}
                onClick={() => (catActive(c.cat) ? set({ cat: null, sub: null }) : set({ cat: c.cat, sub: null }))}>
                {c.label} <i>{c.n.toLocaleString()}</i>
              </button>
            ))
            : chips.items.map((c, i) => (
              <span key={c.key} style={{ display: 'contents' }}>
                {i > 0 && chips.items[i - 1].cat !== c.cat && <span className="ray-toolbar-divider" aria-hidden="true" />}
                {subPill(c, chips.items.some(x => x.cat === c.cat && x.sub == null))}
              </span>
            ))}
        </div>
      )}
      {showSubs && !pending && chips.level === 'cat' && chips.deeper.length > 0 && (
        <div className="ray-triagebar-row ray-triagebar-subs ray-markets-fade">
          {chips.deeper.map(c => subPill(c, true))}
        </div>
      )}
      {facets.length > 0 && !pending && (
        <div className="ray-triagebar-row ray-triagebar-subs ray-markets-fade" role="group" aria-label="Refine">
          {facets.map((c, i) => (
            <span key={c.key} style={{ display: 'contents' }}>
              {i > 0 && facets[i - 1].group !== c.group && <span className="ray-toolbar-divider" aria-hidden="true" />}
              <button type="button" className="ray-toolbar-pill" data-active={filters.fx.includes(c.key)} aria-pressed={filters.fx.includes(c.key)}
                onClick={() => set({ fx: toggleFacet(filters.fx, c.key, c.via) })}>
                {c.label} <i>{c.n.toLocaleString()}</i>
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
