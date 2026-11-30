'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import type { MarketData, DemandByMarket, HedonicHorizon, SubMarketRead } from '../../hooks/useRayData';
import type { RealizedByMarket } from '../../hooks/useRayData';
import type { RealizedPoint } from '../../types';
import type { Market } from '../../constants';
import { MARKETS } from '../../constants';
import { useMarket } from '../../lib/market';
import { CIBeam, DemandLine } from './SubMarketBoard';
import { fmtInt, fmtMoneyCompact } from './hooks';
import { fmtPct, indexVolume, subFrontRow } from './verified';
import styles from './style.module.css';
import { makerHref } from '../../lib/entity/retired';

/* ============================================================
   THE MARKET TAPE — the hero's stage, in the 02 board's grammar.

   Replaces the multi-line HeroChart, which drew six base-100-rebased
   index lines AND a demand median on one stage: two different measures
   sharing axes, which is why it read as a portfolio but wasn't.

   One row per vertical, on the same honesty ladder as the sub-market
   tape: a CI-gated hedonic index where one publishes (market.hedonic —
   shipped by build-market since Jul 2026, consumed nowhere until now),
   else the measured demand read, else the realized-$ descriptive. As of
   Aug 2026 only Art clears the CI bar at this altitude — that scarcity
   is the point, and the tape says so instead of drawing around it.

   Scoped to a market, the tape becomes that vertical's HORIZON LADDER:
   every horizon is a gated claim (1Y/3Y/5Y/MAX), and an unpublishable
   horizon prints its abstention reason verbatim. This keeps the old
   1Y/3Y/5Y/ALL toggle's *idea* but makes each window an honest claim
   rather than a slice of a demand line.

   Row click = the market pill click (the same in-place setMarket swap),
   so the tape is also a picker — the pills above stay as the primary
   toggle because they scope the whole page, not just the hero.
   ============================================================ */

const HORIZON_PREF = ['5Y', '3Y', '1Y'] as const; // the house rule: longest CI-resolved horizon (verified.ts)

interface TapeRowData {
  key: Market;
  label: string;
  read:
    | { kind: 'index'; method: 'repeat-sale' | 'hedonic' | 'composite'; horizon: string;
        changePct: number; ciLo: number; ciHi: number; n: number;
        /** the identity/population the read covers — printed, never implied */
        scope?: string | null }
    | { kind: 'demand'; now: number; series: { period: string; value: number }[]; qN: number; q: string }
    | { kind: 'descriptive'; typicalUsd: number; qN: number; series: { period: string; value: number }[] };
  /** vertical corpus size, for the row sub */
  lots: number;
}

const RS_HORIZON_PREF = ['5Y', '3Y', '1Y'] as const;

function resolveTape(
  market: MarketData | null,
  demandAll: DemandByMarket,
  realized: RealizedByMarket,
): TapeRowData[] {
  const rows: TapeRowData[] = [];
  for (const m of MARKETS) {
    if (m.key === 'all') continue;
    const lots = market?.markets?.[m.key]?.n ?? 0;

    // ── THE LADDER, best rung first (repeat-sale > hedonic > composite >
    //    demand > typical). Each rung publishes only what its own gates
    //    certified upstream; this file never re-decides statistics.

    // 1 — repeat-sale: the same object/model priced twice. No quality-mix
    //     assumption at all, which is why it outranks the hedonic — with ONE
    //     refinement: at vertical altitude a SCOPED repeat-sale (art's covers
    //     prints & multiples only) yields to an UNSCOPED certified hedonic of
    //     the whole vertical. A prints figure must not wear the Art headline
    //     while a whole-vertical read exists; the scoped read still leads its
    //     own drill row (art:prints) directly below. Sports' cards-scoped read
    //     leads because nothing unscoped certifies there — and says "cards".
    const rs = market?.repeatSale?.[m.key];
    const unscopedHedonicExists = HORIZON_PREF.some((h) => {
      const x = market?.hedonic?.[m.key]?.horizons?.[h];
      return !!(x?.publishable && x.changePct != null);
    });
    let placedRs = false;
    if (rs && !(rs.scope && unscopedHedonicExists)) {
      for (const h of RS_HORIZON_PREF) {
        const x = rs.horizons?.[h];
        if (x?.publishable && x.changePct != null) {
          rows.push({
            key: m.key, label: m.label, lots,
            read: {
              kind: 'index', method: 'repeat-sale', horizon: h, changePct: x.changePct,
              ciLo: x.ciLoPct ?? x.changePct, ciHi: x.ciHiPct ?? x.changePct,
              n: rs.nPairs, scope: rs.scope,
            },
          });
          placedRs = true; break;
        }
      }
    }
    if (placedRs) continue;

    // 2 — the vertical's own CI-gated hedonic read
    const hz = market?.hedonic?.[m.key]?.horizons;
    let pick: HedonicHorizon | null = null;
    let pickKey = '';
    for (const h of HORIZON_PREF) {
      const x = hz?.[h];
      if (x?.publishable && x.changePct != null) { pick = x; pickKey = h; break; }
    }
    if (pick) {
      rows.push({
        key: m.key, label: m.label, lots,
        read: {
          kind: 'index', method: 'hedonic', horizon: pickKey, changePct: pick.changePct as number,
          ciLo: pick.ciLoPct ?? (pick.changePct as number), ciHi: pick.ciHiPct ?? (pick.changePct as number),
          n: pick.nEnd ?? 0,
        },
      });
      continue;
    }

    // 3 — the bottom-up composite (same CI discipline, assembled from the
    //     vertical's publishable makers — watches 5Y ships this today and it
    //     was consumed NOWHERE until Aug 2026)
    const comp = (market?.hedonic?.[m.key] as { composite?: { horizons?: Record<string, HedonicHorizon> } } | undefined)?.composite;
    if (comp) {
      let placed = false;
      for (const h of HORIZON_PREF) {
        const x = comp.horizons?.[h];
        if (x?.publishable && x.changePct != null) {
          rows.push({
            key: m.key, label: m.label, lots,
            read: {
              kind: 'index', method: 'composite', horizon: h, changePct: x.changePct,
              ciLo: x.ciLoPct ?? x.changePct, ciHi: x.ciHiPct ?? x.changePct,
              n: x.nEnd ?? 0,
            },
          });
          placed = true; break;
        }
      }
      if (placed) continue;
    }

    // 2 — measured demand (%-over-estimate), where estimates exist
    const d = demandAll[m.key] || [];
    if (d.length >= 2) {
      rows.push({
        key: m.key, label: m.label, lots,
        read: {
          kind: 'demand', now: d[d.length - 1].value,
          series: d.map((p) => ({ period: p.date, value: p.value })),
          qN: d[d.length - 1].n, q: d[d.length - 1].date,
        },
      });
      continue;
    }

    // 3 — descriptive: the realized-$ cohort median (no estimates to read against)
    const rz = (realized[m.key] as RealizedPoint[] | undefined) || [];
    if (rz.length) {
      rows.push({
        key: m.key, label: m.label, lots,
        read: {
          kind: 'descriptive', typicalUsd: rz[rz.length - 1].value, qN: rz[rz.length - 1].n,
          series: rz.map((p) => ({ period: p.date, value: p.value })),
        },
      });
    }
  }
  // certified first — the scarce tier leads and its scarcity reads as meaning —
  // then demand by strength, then descriptive by size. Same rank as the 02 board.
  const rank = { index: 0, demand: 1, descriptive: 2 } as const;
  return rows.sort((a, b) =>
    rank[a.read.kind] - rank[b.read.kind] ||
    (b.read.kind === 'demand' && a.read.kind === 'demand' ? b.read.now - a.read.now : b.lots - a.lots));
}

const tagFor = (read: TapeRowData['read']): string => {
  if (read.kind === 'index') {
    const m = read.method === 'repeat-sale' ? 'Repeat-sale index'
      : read.method === 'composite' ? 'Hedonic composite' : 'Hedonic index';
    // the '95% CI' suffix retired in the unification pass — the CI range
    // already prints in full under the figure; the kicker names the method.
    // the separator BINDS to the scope (\u00A0) so a wrap reads '· pokémon'
    // on line two — never a dangling middot at a line end
    return `${m}${read.scope ? ` ·\u00A0${read.scope}` : ''}`;
  }
  return read.kind === 'demand' ? 'Demand read' : 'Descriptive';
};

/** (r7, QA2 Q9) a demand read in words: the median sold lot's hammer over
 *  its estimate midpoint. A median that lands ON the midpoint (Art, Watches
 *  and Total since 2026 Q2 — 3–5% of sales hammer exactly at mid and the
 *  rest split evenly) is a real read, not a missing one: it prints "0%" in
 *  ink with "at estimate", never a green "+0.0%" wearing an up arrow. */
function demandFig(v: number): { text: string; dir: 'up' | 'down' | undefined; word: string } {
  // (Nov 30) a flat read prints its WORDS at label size ("At estimate") —
  // a "0%" in display type was the loudest thing on the board and said
  // nothing; a negative read is "under estimate" (it printed "−8.3% · over
  // estimate", which contradicts itself)
  if (Math.abs(v) < 0.5) return { text: 'At estimate', dir: undefined, word: 'at estimate' };
  return { text: fmtPct(v), dir: v > 0 ? 'up' : 'down', word: v > 0 ? 'over estimate' : 'under estimate' };
}

/** (r8, QA3 N8) a demand read's OWN n: the estimated sales in its trailing
 *  12-month window, and the quarter that window ends ("n 203 · Q3") — never
 *  the vertical's all-time corpus beside a one-window figure. Short: it
 *  shares the row with the sparkline; the full reading rides the title. */
const demandN = (r: { qN: number; q: string }) => `n ${fmtInt(r.qN)} · ${r.q.replace(/^\d{4} /, '')}`;
const demandNTitle = (r: { qN: number; q: string }) =>
  `Median hammer over estimate across the ${fmtInt(r.qN)} estimated ${r.qN === 1 ? 'sale' : 'sales'} of the 12 months to the end of ${r.q}`;

const fmtCI = (v: number) => { const r = Math.round(v); return r === 0 ? '0' : `${r > 0 ? '+' : '−'}${Math.abs(r)}`; }; // never '−0'

/** the phone tag — same claim, fewer letters (the two-line tracker gives the
    tag ~120px; 'REPEAT-SALE INDEX · POKÉMON' clipped at any honest size) */
const tagShortFor = (read: TapeRowData['read']): string => {
  if (read.kind === 'index') {
    const m = read.method === 'repeat-sale' ? 'Repeat-sale' : read.method === 'composite' ? 'Composite' : 'Hedonic';
    // the separator BINDS to the scope (\u00A0) so a wrap reads '· pokémon'
    // on line two — never a dangling middot at a line end
    return `${m}${read.scope ? ` ·\u00A0${read.scope}` : ''}`;
  }
  return read.kind === 'demand' ? 'Demand read' : 'Descriptive';
};

/** the lead read — the row the monument enthrones. Certified beats measured
    beats descriptive, so as more verticals clear the CI bar the monument
    upgrades itself; today it is Art's certified 5Y. Scoped, it is that
    vertical's own strongest read. */
export function pickLead(
  market: MarketData | null,
  demandAll: DemandByMarket,
  realized: RealizedByMarket,
  scope?: Market,
): TapeRowData | null {
  const rows = resolveTape(market, demandAll, realized);
  if (scope && scope !== 'all') return rows.find((r) => r.key === scope) ?? null;
  return rows[0] ?? null;
}

/** THE MONUMENT — the hero's focal object. The big demand-median numeral is
    gone (it was one number wearing the whole market); its place is taken by
    the product's signature instrument at display scale: the strongest honest
    read, drawn as the full CI beam with its bounds, or the demand line where
    nothing certifies. Clicking it scopes to that market, like any tape row. */
export function TapeMonument({ row, play }: { row: TapeRowData; play: boolean }) {
  const { setMarket } = useMarket();
  const r = row.read;
  return (
    <button type="button" className={styles.mtMon} data-play={play ? 'true' : undefined}
      data-dir={r.kind === 'index' ? (r.changePct >= 0 ? 'up' : 'down') : r.kind === 'demand' ? demandFig(r.now).dir : undefined}
      onClick={() => setMarket(row.key)}
      aria-label={`${row.label} — open the ${row.label} lander`}>
      {/* the certificate row — the ledger's dotted leader carries the horizon
          to the edge (a first-class read, not a mid-sentence aside) */}
      <span className={styles.mtMonKicker}>
        <span>
          {r.kind === 'index'
            ? (r.method === 'repeat-sale' ? 'Certified · repeat-sale' : r.method === 'composite' ? 'Certified · composite' : 'Certified · hedonic')
            : r.kind === 'demand' ? 'Measured · demand' : 'Descriptive · typical'}
        </span>
        <i className={styles.mtMonLead} aria-hidden />
        {r.kind === 'index' && <em className={styles.mtMonHorizon}>{r.horizon}</em>}
      </span>
      <span className={styles.mtMonMarket}>{row.label}</span>
      {r.kind === 'index' && (
        <>
          <span className={`${styles.mtMonFigure} ${styles.pctData}`} data-dir={r.changePct >= 0 ? 'up' : 'down'}>
            {fmtPct(r.changePct)}
          </span>
          <span className={styles.mtMonBeam}><CIBeam lo={r.ciLo} hi={r.ciHi} point={r.changePct}
            dir={r.changePct >= 0 ? 'up' : 'down'} play={play} large /></span>
          {/* the meta footer — basis left, sample right, the micro-ledger voice */}
          <span className={styles.mtMonMeta}>
            <span>
              {r.method === 'repeat-sale'
                ? `Same ${row.key === 'sports' || row.key === 'tcg' ? 'card' : row.key === 'watches' ? 'reference' : 'edition'} resold`
                : r.method === 'composite' ? 'Hedonic composite' : 'Hedonic index'}
            </span>
            <span>
              {r.method === 'repeat-sale'
                ? `${fmtInt(r.n)} pairs${r.scope ? ` · ${r.scope}` : ''}`
                : `${fmtInt(row.lots)} lots`}
            </span>
          </span>
        </>
      )}
      {r.kind === 'demand' && (
        <>
          <span
            className={demandFig(r.now).dir ? `${styles.mtMonFigure} ${styles.pctData}` : `${styles.mtMonFigure} ${styles.mtMonFlat}`}
            data-dir={demandFig(r.now).dir}
          >
            {demandFig(r.now).text}
          </span>
          <span className={styles.mtMonBeam}>{r.series.length >= 2 && <DemandLine series={r.series} dir={demandFig(r.now).dir} />}</span>
          <span className={styles.mtMonMeta}>
            <span>Demand · sold {demandFig(r.now).word}</span>
            <span title={demandNTitle(r)}>{demandN(r)}</span>
          </span>
        </>
      )}
      {r.kind === 'descriptive' && (
        <>
          <span className={styles.mtMonFigure}>{fmtMoneyCompact(r.typicalUsd)}</span>
          <span className={styles.mtMonMeta}>
            <span>Typical at hammer</span>
            <span>{fmtInt(row.lots)} lots</span>
          </span>
        </>
      )}
    </button>
  );
}

/** the all-markets stage: one row per vertical, one honest read each */
export function MarketTape({ market, demandAll, realized, play, omit }: {
  market: MarketData | null;
  demandAll: DemandByMarket;
  realized: RealizedByMarket;
  play: boolean;
  /** the vertical the monument already shows — never printed twice */
  omit?: Market;
}) {
  const { setMarket } = useMarket();
  const rows = useMemo(
    () => resolveTape(market, demandAll, realized).filter((r) => r.key !== omit),
    [market, demandAll, realized, omit]);
  if (!rows.length) return null;
  return (
    <div className={styles.mtTape} data-play={play ? 'true' : undefined}>
      {rows.map((r, i) => (
        <button
          key={r.key} type="button" className={styles.mtRow}
          onClick={() => setMarket(r.key)}
        >
          <span className={styles.mtLabelBlock}>
            <span className={styles.mtLabel}>{r.label}</span>
            <span className={styles.mtTag}>
              <span className={styles.mtTagFull}>{tagFor(r.read)}</span>
              <span className={styles.mtTagShort}>{tagShortFor(r.read)}</span>
            </span>
          </span>
          <span className={styles.mtInstrument} aria-hidden>
            {r.read.kind === 'index' && (
              <CIBeam mini lo={r.read.ciLo} hi={r.read.ciHi} point={r.read.changePct}
                dir={r.read.changePct >= 0 ? 'up' : 'down'} play={play} delay={i * 0.08} />
            )}
            {r.read.kind === 'demand' && r.read.series.length >= 2 && <DemandLine mini series={r.read.series} dir={demandFig(r.read.now).dir} />}
            {/* descriptive series draw NEUTRAL — delta ink is for certified/
                measured reads; a typical-$ drift earns no green/red */}
            {r.read.kind === 'descriptive' && (r.read.series.length >= 2
              ? <DemandLine mini series={r.read.series} />
              : <span className={styles.mtAbstain}>—</span>)}
          </span>
          <span className={styles.mtRight}>
            {r.read.kind === 'index' && (
              <>
                <span className={`${styles.mtFigure} ${styles.pctData}`} data-dir={r.read.changePct >= 0 ? 'up' : 'down'}>
                  <span className={styles.tri} data-dir={r.read.changePct >= 0 ? 'up' : 'down'} aria-hidden />
                  {fmtPct(r.read.changePct)}<span className={styles.mtHz}>{r.read.horizon}</span>
                </span>
                <span className={styles.mtSub}>
                  CI {fmtCI(r.read.ciLo)} to {fmtCI(r.read.ciHi)} · {r.read.method === 'repeat-sale' ? `${fmtInt(r.read.n)} pairs` : `${fmtInt(r.lots)} lots`}
                </span>
              </>
            )}
            {r.read.kind === 'demand' && (
              <>
                {demandFig(r.read.now).dir ? (
                  <span className={`${styles.mtFigure} ${styles.pctData}`} data-dir={demandFig(r.read.now).dir}>
                    <span className={styles.tri} data-dir={demandFig(r.read.now).dir} aria-hidden />
                    {demandFig(r.read.now).text}<span className={styles.mtHz} aria-hidden />
                  </span>
                ) : (
                  <span className={`${styles.mtFigure} ${styles.mtFlat}`}>
                    {demandFig(r.read.now).text}<span className={styles.mtHz} aria-hidden />
                  </span>
                )}
                <span className={styles.mtSub} title={demandNTitle(r.read)}>
                  {demandFig(r.read.now).dir ? `${demandFig(r.read.now).word} · ` : 'median sale · '}{demandN(r.read)}
                </span>
              </>
            )}
            {r.read.kind === 'descriptive' && (
              <>
                <span className={styles.mtFigure}>Typical {fmtMoneyCompact(r.read.typicalUsd)}<span className={styles.mtHz} aria-hidden /></span>
                <span className={styles.mtSub}>at hammer · {fmtInt(r.lots)} lots</span>
              </>
            )}
          </span>
        </button>
      ))}
    </div>
  );
}

/** THE SUB TAPE — the scoped stage. Pick a market and the board becomes its
    sub-markets in the 02 grammar: watch families, card eras, art kinds — each
    with the strongest honest read its data supports. Same rank as the 02
    resolver (certified by |move|, then demand by strength, then descriptive
    by size); rows link to the dossier the 02 rows link to. The full board
    lives in "The markets" below — this is the front row, not a replacement. */
/* Art and Design lead with their MAKERS (Picasso, Warhol / Eames, Nakashima) —
   the names ARE those markets. The structural drills (kinds, families, eras)
   stay for watches, sports, science, culture, where the sub-market is the
   recognizable unit. Collin's call, Aug 6. The pick itself lives in
   verified.ts (subFrontRow) so "The markets" plate below can leave out the
   rows this front row already shows. */

function subHref(r: SubMarketRead): string {
  return r.slug.includes(':') ? `/sub/${r.slug.replace(':', '/')}` : makerHref(r.slug);
}

const subTag = (r: SubMarketRead): string =>
  r.readType === 'index' ? (r.indexMethod === 'repeat-sale' ? 'Repeat-sale index' : 'Hedonic index')
  : r.readType === 'demand' ? 'Demand read' : 'Descriptive';
const subTagShort = (r: SubMarketRead): string =>
  r.readType === 'index' ? (r.indexMethod === 'repeat-sale' ? 'Repeat-sale' : 'Hedonic')
  : r.readType === 'demand' ? 'Demand read' : 'Descriptive';

export function SubTape({ market, activeKey, play }: {
  market: MarketData | null;
  activeKey: Market;
  play: boolean;
}) {
  const rows = useMemo(() => subFrontRow(market, activeKey), [market, activeKey]);
  if (!rows.length) return null;
  return (
    <div className={styles.mtTape} data-play={play ? 'true' : undefined}>
      {rows.map((r, i) => {
        const idx = r.readType === 'index' ? r.index : null;
        return (
          <Link key={r.slug} href={subHref(r)} className={styles.mtRow}>
            <span className={styles.mtLabelBlock}>
              <span className={styles.mtLabel}>{r.label}</span>
              <span className={styles.mtTag}>
                <span className={styles.mtTagFull}>{subTag(r)}</span>
                <span className={styles.mtTagShort}>{subTagShort(r)}</span>
              </span>
            </span>
            <span className={styles.mtInstrument} aria-hidden>
              {idx && idx.changePct != null && (
                <CIBeam mini lo={idx.ciLoPct ?? idx.changePct} hi={idx.ciHiPct ?? idx.changePct}
                  point={idx.changePct} dir={idx.changePct >= 0 ? 'up' : 'down'} play={play} delay={i * 0.08} />
              )}
              {!idx && r.readType === 'demand' && (r.demandSeries?.length ?? 0) >= 2 && (
                <DemandLine mini series={r.demandSeries as { period: string; value: number }[]} dir={demandFig(r.demandNow ?? 0).dir} />
              )}
              {!idx && r.readType !== 'demand' && <span className={styles.mtAbstain}>—</span>}
            </span>
            <span className={styles.mtRight}>
              {idx && idx.changePct != null && (
                <>
                  <span className={`${styles.mtFigure} ${styles.pctData}`} data-dir={idx.changePct >= 0 ? 'up' : 'down'}>
                    <span className={styles.tri} data-dir={idx.changePct >= 0 ? 'up' : 'down'} aria-hidden />
                    {fmtPct(idx.changePct)}<span className={styles.mtHz}>{idx.horizon || ''}</span>
                  </span>
                  <span className={styles.mtSub}>
                    CI {fmtCI(idx.ciLoPct ?? idx.changePct)} to {fmtCI(idx.ciHiPct ?? idx.changePct)} · {indexVolume(r)}
                  </span>
                </>
              )}
              {!idx && r.readType === 'demand' && (
                <>
                  {demandFig(r.demandNow ?? 0).dir ? (
                    <span className={`${styles.mtFigure} ${styles.pctData}`} data-dir={demandFig(r.demandNow ?? 0).dir}>
                      <span className={styles.tri} data-dir={demandFig(r.demandNow ?? 0).dir} aria-hidden />
                      {demandFig(r.demandNow ?? 0).text}<span className={styles.mtHz} aria-hidden />
                    </span>
                  ) : (
                    <span className={`${styles.mtFigure} ${styles.mtFlat}`}>
                      {demandFig(r.demandNow ?? 0).text}<span className={styles.mtHz} aria-hidden />
                    </span>
                  )}
                  <span className={styles.mtSub}>
                    {demandFig(r.demandNow ?? 0).dir ? demandFig(r.demandNow ?? 0).word : 'median sale'}{r.lots ? ` · ${fmtInt(r.lots)} lots` : ''}
                  </span>
                </>
              )}
              {!idx && r.readType !== 'demand' && (
                <>
                  <span className={styles.mtFigure}>{r.typicalUsd ? `Typical ${fmtMoneyCompact(r.typicalUsd)}` : '—'}<span className={styles.mtHz} aria-hidden /></span>
                  <span className={styles.mtSub}>{r.record?.usd ? `record ${fmtMoneyCompact(r.record.usd)} · ` : ''}{fmtInt(r.lots ?? 0)} lots</span>
                </>
              )}
            </span>
          </Link>
        );
      })}
    </div>
  );
}
