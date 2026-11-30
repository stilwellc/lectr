/** THE ONE MONEY RULE (Nov 30 2026): $850 / $1.2K / $12K / $1.25M / $1.2B.
    One decimal under $10K so close numbers stay distinguishable ($6,548 and $7,400 are "$6.5K" and "$7.4K"); whole
    thousands from $10K; millions and billions to two decimals with trailing zeros dropped, so a round estimate reads
    "$1M–$2M" (never "$1.00M–$2.00M") and a record reads "$17.75M" on every page (never "$17.8M" on one of them).
    `formatPrice` (app/utils.ts) IS this function — one rule, two historical names.
    A module of its own so the ranker can print with it without importing
    the verdict (verdict → lanes → priority would be a cycle). */
const trim2 = (x: number): string => x.toFixed(2).replace(/\.?0+$/, '');
export function fmtUsd(n: number): string {
  if (n >= 999_995_000) return `$${trim2(n / 1_000_000_000)}B`;
  if (n >= 999_500) return `$${trim2(n / 1_000_000)}M`;   // 999,500+ is $1M, not "$1000K"
  if (n >= 10_000) return `$${Math.round(n / 1000)}K`;
  if (n >= 1_000) return `$${(n / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  return `$${Math.round(n).toLocaleString()}`;
}
