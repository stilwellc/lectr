import type { MarketData, SubMarketRead } from '../../hooks/useRayData';
import { ARTIST_LABEL, ARTIST_MARKET, type Market } from '../../constants';
import { retiredTarget } from '../../lib/entity/retired';

/* ============================================================
   VERIFIED MOVERS — the ONLY price-movement reads the hedonic
   engine will stand behind. A maker publishes a horizon only
   when its 95% CI resolves the sign; everything else abstains.
   We surface the longest defensible horizon per maker (5Y > 3Y
   > 1Y) as its headline move, with the interval carried along.
   ============================================================ */

export interface VerifiedMover {
  slug: string;
  label: string;
  market: Market;
  horizon: string; // '5Y' | '3Y' | '1Y' | 'since <year>' (the full-span MAX read)
  changePct: number;
  ciLoPct: number;
  ciHiPct: number;
  dir: 'up' | 'down';
  n: number; // coverage lots behind the fit
  series: number[]; // rebased index level, for the sparkline
}

// longest window first — a 5Y read is the more meaningful collector signal.
// (P3, Oct 10) MAX last: a maker whose ONLY publishable read is the full
// span (Patek: 1Y/3Y/5Y CIs straddle zero, MAX +209% [154, 276]) still
// publishes it — labeled with its span ("since 1991"), never as a 5Y
const HORIZON_PREF = ['5Y', '3Y', '1Y', 'MAX'] as const;

/** a horizon's printed label: the fixed windows as-is, MAX as its span */
function horizonLabel(h: string, series: { period?: string }[] | undefined): string | null {
  if (h !== 'MAX') return h;
  const y = series?.[0]?.period?.slice(0, 4);
  return y && /^\d{4}$/.test(y) ? `since ${y}` : null;
}

/**
 * The publishable makers, optionally scoped to a market. Sorted by the
 * strongest absolute move. `all` (or no scope) returns every publishable maker.
 */
export function verifiedMovers(market: MarketData | null, scope?: Market): VerifiedMover[] {
  const mi = market?.makerIndex;
  if (!mi) return [];
  const out: VerifiedMover[] = [];
  for (const [slug, r] of Object.entries(mi)) {
    // (r7) a RETIRED pseudo-maker (app/lib/entity/retired — Space Exploration,
    // Graded Cards …) is a category, not a maker: its hedonic index is no
    // maker's read, and it has no page to link — never a verified mover
    if (retiredTarget(slug)) continue;
    const mkt = ARTIST_MARKET[slug];
    if (scope && scope !== 'all' && mkt !== scope) continue;
    // the longest horizon whose CI resolves the sign
    let pick: string | null = null;
    for (const h of HORIZON_PREF) {
      if (r.horizons?.[h]?.publishable) { pick = h; break; }
    }
    if (!pick) continue;
    const hz = r.horizons[pick];
    if (hz.changePct == null) continue;
    const horizon = horizonLabel(pick, r.series);
    if (!horizon) continue;
    out.push({
      slug,
      label: ARTIST_LABEL[slug] || slug,
      market: mkt,
      horizon,
      changePct: hz.changePct,
      ciLoPct: hz.ciLoPct ?? hz.changePct,
      ciHiPct: hz.ciHiPct ?? hz.changePct,
      dir: hz.changePct >= 0 ? 'up' : 'down',
      n: r.coverageMakerLots || 0,
      series: (r.series || []).map((p) => p.value),
    });
  }
  return out.sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct));
}

// a true minus (matches the CI line) and never a '−0.0'
export const fmtPct = (n: number) => { const r = Math.round(n * 10) / 10; return `${r >= 0 ? '+' : '−'}${Math.abs(r).toFixed(1)}%`; };

/* ── ONE N PER ROW (Nov 30 2026) ─────────────────────────────────────────────
   The hero's front row and "The markets" plate printed the same sub-market
   with two different n ("174,499 lots" above, "21,330 pairs" below). Both
   now take the volume from here, with its unit. */

/** The volume an INDEX read was fitted on. A repeat-sale CI is estimated
 *  from resale PAIRS (indexSeries.n is pairs per period); captioning it with
 *  the row's lot count overstated the evidence by an order of magnitude.
 *  Hedonic reads regress over lots. */
export function indexVolume(r: SubMarketRead): string {
  if (r.indexMethod === 'repeat-sale') {
    const pairs = (r.indexSeries || []).reduce((s, p) => s + (p.n || 0), 0);
    return pairs > 0 ? `${pairs.toLocaleString('en-US')} pairs` : 'repeat-sale pairs';
  }
  return `${(r.lots ?? 0).toLocaleString('en-US')} lots`;
}

/** a demand read in words: which side of the estimate the median sale lands */
export function demandWord(v: number): 'at estimate' | 'over estimate' | 'under estimate' {
  if (Math.abs(v) < 0.5) return 'at estimate';
  return v > 0 ? 'over estimate' : 'under estimate';
}

/* Art and Design lead with their MAKERS (Picasso, Warhol / Eames, Nakashima);
   the structural drills (kinds, families, eras) lead everywhere else. */
const MAKER_LED: ReadonlySet<string> = new Set(['art', 'design']);
const SUB_CAP = 6;

/** THE FRONT ROW — the scoped hero's sub-market rows, in order. One function
 *  so the plate below can leave out what the hero already shows. Ladder:
 *  repeat-sale > hedonic > demand > descriptive; certified rows rank by the
 *  size of the certified move, everything else by depth. */
export function subFrontRow(market: MarketData | null, activeKey: Market): SubMarketRead[] {
  if (activeKey === 'all') return [];
  const makerLed = MAKER_LED.has(activeKey);
  const pool: SubMarketRead[] = makerLed
    ? (market?.subMarkets?.[activeKey] ?? [])
    : (market?.drills?.[activeKey] ?? []);
  const cap = makerLed ? 5 : SUB_CAP;
  const rank = (r: SubMarketRead) =>
    r.readType === 'index' ? (r.indexMethod === 'repeat-sale' ? 0 : 1)
    : r.readType === 'demand' ? 2 : 3;
  const strength = (r: SubMarketRead) =>
    r.readType === 'index' ? Math.abs(r.index?.changePct ?? 0) : (r.lots ?? 0);
  return [...pool]
    .sort((a, b) => rank(a) - rank(b) || strength(b) - strength(a))
    .slice(0, cap);
}
