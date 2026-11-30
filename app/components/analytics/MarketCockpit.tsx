'use client';
/**
 * MarketCockpit — two quarterly liquidity reads on one plot, switched by a
 * pair of chips:
 *   · Sell-through — % of offered lots finding a buyer, quarterly
 *                    (bought-ins observed, never inferred)
 *   · Sales volume — sales per quarter; liquidity, NOT price — counts are
 *                    never dressed as price movement, and the current
 *                    partial quarter stays excluded
 *
 * Nov 30 2026: the "Hottest month" tab is gone (the calendar directly below
 * prints the same twelve months in full), the annotation chip that sat on the
 * line's end is now the sentence in the head, and the plot has a labelled
 * y-axis in a gutter (the rules HeroChart draws, named).
 */
import React, { useMemo } from 'react';
import HeroChart from '../../preview/terminal/HeroChart';
import type { MarketData } from '../../hooks/useRayData';
import { ChartCard, ChartText, heroTicks, YTicks, marketName, marketNameLc, usePhone } from './parts';
import { usePersisted } from './return-state';


/** lots on offer a quarter needs before its sell-through is drawn */
const ST_MIN_N = 20;

interface Tab {
  id: string;
  label: string;
  /** the latest reading and the quarter it is for */
  value: string;
  valueNote: string;
  /** one short sentence */
  says: React.ReactNode;
  /** the full basis, behind the disclosure */
  how: React.ReactNode;
  chart: React.ReactNode;
}

export default function MarketCockpit({ marketData, scope }: { marketData: MarketData | null; scope: string }) {
  const [activeId, setActiveId] = usePersisted<string>('an:liq', 'st');
  const phone = usePhone();
  const CHART_H = phone ? 200 : 240;

  const tabs = useMemo(() => {
    const out: Tab[] = [];
    const where = marketNameLc(scope);

    // ── sell-through ──
    // a quarter with a handful of lots on offer is not a rate (science printed
    // 0% for quarters with 6 to 12 lots): those quarters are left out, and the
    // basis says so
    // …and a quarter with no sold lot on file is a gap in the house's results,
    // not a 0% rate (pop culture printed 0% for 34 of its 55 quarters, the last
    // in 2020). The window is the last 24 CALENDAR quarters up to the market's
    // latest quarter, so a series that stopped years ago is not drawn as today's.
    const stAll = marketData?.markets?.[scope]?.sellThrough || [];
    const qOf = (period: string): number => { const m = /^(\d{4})\D+(\d)/.exec(period); return m ? Number(m[1]) * 4 + Number(m[2]) - 1 : NaN; };
    const volAll = marketData?.markets?.[scope]?.volume || [];
    const latestQ = Math.max(...[...stAll, ...volAll].map(p => qOf(p.period)).filter(Number.isFinite), -Infinity);
    const st = stAll.filter(p => (p.n ?? ST_MIN_N) >= ST_MIN_N && p.value > 0 && qOf(p.period) > latestQ - 24);
    const stGated = st.length < stAll.filter(p => qOf(p.period) > latestQ - 24).length;
    // a read needs eight quarters, the newest no older than a year
    if (st.length >= 8 && qOf(st[st.length - 1].period) >= latestQ - 4) {
      const win = st;
      const last = win[win.length - 1];
      const offered = win.reduce((s, p) => s + (p.n ?? 0), 0);
      out.push({
        id: 'st',
        label: 'Sell-through',
        value: `${Math.round(last.value)}%`,
        valueNote: `sold, ${last.period}`,
        says: <>The share of offered lots that found a buyer, each quarter{stGated ? ` with ${ST_MIN_N} or more on offer` : ''}.</>,
        how: (
          <>
            The share of offered lots that sold in {where}, each quarter from {win[0].period} to {last.period}
            {offered > 0 ? <>, on {offered.toLocaleString()} lots</> : null}. Unsold lots are counted only where the house publishes them; a quarter with fewer than {ST_MIN_N} lots on offer, or with no sold lot on file, is left out.
          </>
        ),
        chart: (
          <div className="an-chart">
            <HeroChart
              anchor={{ key: '_st', label: 'Sell-through', color: '', unit: 'pct', points: win.map(p => ({ period: p.period, value: p.value, n: p.n ?? 0 })) }}
              height={CHART_H}
              compact
              hideTickLabels
              play={false}
            />
            <YTicks ticks={heroTicks(win.map(p => p.value), CHART_H)} fmt={v => `${Math.round(v)}%`} />
            <ChartText lines={[{ label: `Sell-through in ${where}`, points: win }]} fmt={v => `${Math.round(v)}%`} />
          </div>
        ),
      });
    }

    // ── sales volume — the current partial quarter stays excluded ──
    const vol = marketData?.markets?.[scope]?.volume || [];
    if (vol.length >= 8) {
      const win = vol.slice(-25, -1);
      if (win.length >= 8) {
        const last = win[win.length - 1];
        const total = win.reduce((s, p) => s + p.value, 0);
        out.push({
          id: 'depth',
          label: 'Sales volume',
          value: Math.round(last.value).toLocaleString(),
          valueNote: `lots sold, ${last.period}`,
          says: <>Lots sold each quarter: a count of activity, not a price.</>,
          how: (
            <>
              Lots sold per quarter in {where}, {win[0].period} to {last.period}, on {Math.round(total).toLocaleString()} sales.
              A count of activity, not a price; the quarter in progress is left out.
            </>
          ),
          chart: (
            <div className="an-chart">
              <HeroChart
                anchor={{ key: '_vol', label: 'Sales', color: '', unit: 'count', points: win.map(p => ({ period: p.period, value: p.value, n: p.n ?? 0 })) }}
                height={CHART_H}
                compact
                hideTickLabels
                play={false}
              />
              <YTicks ticks={heroTicks(win.map(p => p.value), CHART_H)} fmt={v => Math.round(v).toLocaleString()} />
              <ChartText lines={[{ label: `Lots sold per quarter in ${where}`, points: win }]} fmt={v => Math.round(v).toLocaleString()} />
            </div>
          ),
        });
      }
    }

    return out;
  }, [marketData, scope, CHART_H]);

  if (!tabs.length) return null;
  // scope changes can retire the active view — fall back to the first
  const tab = tabs.find(t => t.id === activeId) ?? tabs[0];

  return (
    <ChartCard
      className="ray-mc"
      go={scope === 'all' ? { href: '/?tab=all#on-the-block', label: 'Lots on the block now' } : { href: `/${scope}?tab=all#on-the-block`, label: `Live ${marketName(scope)} lots` }}
      title={tab.label}
      says={tab.says}
      value={tab.value}
      valueNote={tab.valueNote}
      action={tabs.length > 1 ? (
        <span className="an-seg" role="group" aria-label="Liquidity read">
          {tabs.map(t => (
            <button key={t.id} type="button" className="lx-chip"
              aria-pressed={t.id === tab.id} onClick={() => setActiveId(t.id)}>{t.label}</button>
          ))}
        </span>
      ) : undefined}
      how={<p>{tab.how}</p>}
    >
      {tab.chart}
    </ChartCard>
  );
}
