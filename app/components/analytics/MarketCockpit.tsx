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
import React, { useMemo, useState } from 'react';
import HeroChart from '../../preview/terminal/HeroChart';
import type { MarketData } from '../../hooks/useRayData';
import { FigHead, heroTicks, YTicks, marketNameLc } from './parts';

const CHART_H = 200;

interface Tab {
  id: string;
  label: string;
  title: string;
  says: React.ReactNode;
  chart: React.ReactNode;
}

export default function MarketCockpit({ marketData, scope }: { marketData: MarketData | null; scope: string }) {
  const [activeId, setActiveId] = useState('st');

  const tabs = useMemo(() => {
    const out: Tab[] = [];
    const where = marketNameLc(scope);

    // ── sell-through ──
    const st = marketData?.markets?.[scope]?.sellThrough || [];
    if (st.length >= 8) {
      const win = st.slice(-24);
      const last = win[win.length - 1];
      const offered = win.reduce((s, p) => s + (p.n ?? 0), 0);
      out.push({
        id: 'st',
        label: 'Sell-through',
        title: `Sell-through · ${Math.round(last.value)}% in ${last.period}`,
        says: (
          <>
            The share of offered lots that sold in {where}, each quarter from {win[0].period} to {last.period}
            {offered > 0 ? <>, on {offered.toLocaleString()} lots</> : null}. Unsold lots are counted only where the house publishes them.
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
          title: `Sales volume · ${Math.round(last.value).toLocaleString()} in ${last.period}`,
          says: (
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
            </div>
          ),
        });
      }
    }

    return out;
  }, [marketData, scope]);

  if (!tabs.length) return null;
  // scope changes can retire the active view — fall back to the first
  const tab = tabs.find(t => t.id === activeId) ?? tabs[0];

  return (
    <figure className="ray-mc lx-figure lx-card an-wide">
      <FigHead
        title={tab.title}
        action={tabs.length > 1 ? (
          <span className="an-seg" role="tablist" aria-label="Liquidity read">
            {tabs.map(t => (
              <button key={t.id} type="button" role="tab" className="lx-chip"
                aria-selected={t.id === tab.id} onClick={() => setActiveId(t.id)}>{t.label}</button>
            ))}
          </span>
        ) : undefined}
      >
        {tab.says}
      </FigHead>
      {tab.chart}
    </figure>
  );
}
