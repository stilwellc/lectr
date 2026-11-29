/**
 * record-lead.ts — THE RECORD, one figure, one label (r8, Oct 10 2026).
 *
 * QA3 N10: /analytics led "The record" with +32% (the all-in median,
 * unlabelled) while /value led with +5% (hammer vs estimate, all-in in the
 * sub). Every surface that prints the record's headline figure takes it from
 * recordLead: the HAMMER median when the replay publishes one (the basis the
 * Flags are called on), all-in in the sub; the all-in median, labelled, when
 * it does not; a market-scoped all-in median where the build published one
 * (n ≥ 50) and the caller asked for that scope.
 */
import { fmtSignedPct } from '../utils';
import { MARKETS } from '../constants';

export interface RecordLike {
  flagged: { n: number; medianPerfPct: number; hammerMedianPct?: number | null };
  byMarket?: Record<string, { flagged: { n: number; medPct: number | null } }>;
}

export interface RecordLead {
  pct: number;
  basis: 'hammer' | 'all-in';
  n: number;
  /** the market the figure is scoped to (null = every market) */
  scope: string | null;
  /** "hammer vs estimate · all-in +32% · n 9,399" */
  sub: string;
}

/** WHAT THE RECORD COVERS, counted from the record itself: the markets that hold replayed flags (lower-case labels),
 *  and the years the flags span. null where the record does not say. Every surface that prints the record prints this
 *  beside it — the replayed flags are art and design lots only, and no flag is older than 2006. */
export function recordCoverage(bt: { byMarket?: Record<string, { flagged?: { n?: number } } | undefined>; series?: { year: number; flaggedMedianPct?: number | null; unflaggedMedianPct?: number | null; nFlagged?: number | null }[] } | null | undefined):
  { markets: string | null; partial: boolean; years: [number, number] | null; lost: { year: number; n: number | null }[]; nYears: number } {
  const byM = bt?.byMarket || {};
  const keys = Object.keys(byM).filter(k => k !== 'all');
  const covered = keys.filter(k => (byM[k]?.flagged?.n || 0) > 0);
  const label = (k: string) => (MARKETS.find(m => m.key === k)?.label || k).toLowerCase();
  const rows = (bt?.series || []).filter(r => r.flaggedMedianPct != null && r.unflaggedMedianPct != null);
  return {
    markets: covered.length ? covered.map(label).join(' + ') : null,
    partial: covered.length > 0 && covered.length < keys.length,
    years: rows.length ? [rows[0].year, rows[rows.length - 1].year] : null,
    lost: rows.filter(r => !((r.flaggedMedianPct as number) > (r.unflaggedMedianPct as number))).map(r => ({ year: r.year, n: r.nFlagged ?? null })),
    nYears: rows.length,
  };
}

/** the record publishes at this many replayed flags */
export const RECORD_MIN_N = 100;

export function recordLead(bt: RecordLike | null | undefined, scope?: { key: string; label: string } | null): RecordLead | null {
  if (!bt?.flagged) return null;
  if (scope && scope.key !== 'all') {
    const s = bt.byMarket?.[scope.key]?.flagged;
    if (s?.medPct != null && s.n >= 50) {
      return { pct: s.medPct, basis: 'all-in', n: s.n, scope: scope.key, sub: `${scope.label} flags realized vs estimate, all-in, bought-ins counted · n\u00a0${s.n.toLocaleString()}` };
    }
  }
  // (Nov 29) THE RECORD SAYS WHAT IT COVERS. Every replayed flag is an art or a design lot (the houses that publish
  // their unsold lots); watches, sports, science and culture have none. A market page with no flags of its own used to
  // print the all-market figure as if it were that market's: it now has no record yet. And the all-market figure
  // names the markets it is made of.
  const byM = bt.byMarket || {};
  const covered = Object.keys(byM).filter(k => k !== 'all' && (byM[k]?.flagged?.n || 0) > 0);
  if (scope && scope.key !== 'all' && covered.length && !covered.includes(scope.key)) return null;
  const of = covered.length && covered.length < Object.keys(byM).filter(k => k !== 'all').length
    ? ` · ${covered.map(k => (MARKETS.find(m => m.key === k)?.label || k).toLowerCase()).join(' + ')} only` : '';
  const F = bt.flagged;
  if (!(F.n >= RECORD_MIN_N)) return null;
  if (F.hammerMedianPct != null) {
    return { pct: F.hammerMedianPct, basis: 'hammer', n: F.n, scope: null, sub: `hammer vs estimate · all-in ${fmtSignedPct(F.medianPerfPct)} · n\u00a0${F.n.toLocaleString()}${of}` };
  }
  return { pct: F.medianPerfPct, basis: 'all-in', n: F.n, scope: null, sub: `realized vs estimate, all-in, bought-ins counted · n\u00a0${F.n.toLocaleString()}${of}` };
}

/** the scope a market page asks the record for — /value's and /analytics' one label */
export function recordScope(key: string): { key: string; label: string } {
  const label = key === 'all' ? 'collectible' : key === 'tcg' ? 'TCG' : (MARKETS.find(m => m.key === key)?.label || key).toLowerCase();
  return { key, label };
}
