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
import DossierChart from '../entity/DossierChart';
import type { MarketData } from '../../hooks/useRayData';
import { ChartCard, marketName, marketNameLc, usePhone } from './parts';
import { usePersisted } from './return-state';
import { localToday } from '../../utils';
import '../../northstar-pages.css';

/** every calendar quarter from the first reading to the last, in the series'
 *  own "2024 Q3" spelling: a quarter with no reading is then a GAP in the
 *  line (the plot never bridges it, and never draws it as 0) */
function quarterAxis(periods: string[]): string[] {
  const no = (p: string): number => { const m = /^(\d{4})\D+(\d)/.exec(p); return m ? Number(m[1]) * 4 + Number(m[2]) - 1 : NaN; };
  const a = no(periods[0] ?? ''), b = no(periods[periods.length - 1] ?? '');
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a || b - a > 400) return periods;
  const out: string[] = [];
  for (let q = a; q <= b; q++) out.push(`${Math.floor(q / 4)} Q${(q % 4) + 1}`);
  // (a series spelled another way keeps its own periods)
  return periods.every(p => out.includes(p)) ? out : periods;
}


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
      // the newest reading may be the quarter still in progress: say so, and draw it as not final
      const t = localToday();
      const nowQ = `${t.slice(0, 4)} Q${Math.ceil(Number(t.slice(5, 7)) / 3)}`;
      const open = last.period === nowQ && win.length > 1;
      const head = open ? win[win.length - 2] : last;
      const axis = quarterAxis(win.map(p => p.period));
      const gaps = axis.length - win.length;
      out.push({
        id: 'st',
        label: 'Sell-through',
        // the headline is the newest COMPLETE quarter (the one in progress is on the plot, hollow)
        value: `${Math.round(head.value)}%`,
        valueNote: `sold, ${head.period}`,
        says: <>The share of offered lots that found a buyer, each quarter{stGated ? ` with ${ST_MIN_N} or more on offer` : ''}.{gaps > 0 ? ' A break in the line is a quarter with too little on file to read.' : ''}</>,
        how: (
          <>
            The share of offered lots that sold in {where}, each quarter from {win[0].period} to {last.period}
            {offered > 0 ? <>, on {offered.toLocaleString()} lots</> : null}. Unsold lots are counted only where the house publishes them; a quarter with fewer than {ST_MIN_N} lots on offer, or with no sold lot on file, is left out{gaps > 0 ? <> ({gaps} {gaps === 1 ? 'quarter' : 'quarters'} here: the line breaks there, it is never drawn as 0%)</> : null}.{open ? <> {last.period} is still in progress (the hollow dot): its sales are not all in.</> : null}
          </>
        ),
        chart: (
          <div className="an-plot">
            <DossierChart
              points={win.map(p => ({ period: p.period, value: p.value, n: p.n ?? undefined }))}
              periods={axis} unit="share" height={CHART_H} nNoun="lots offered" read="hover"
              settledTo={open ? win[win.length - 2].period : undefined} lateWord="in progress"
              label={`Sell-through in ${where}, by quarter`}
            />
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
            <div className="an-plot">
              <DossierChart
                points={win.map(p => ({ period: p.period, value: p.value }))}
                periods={quarterAxis(win.map(p => p.period))} unit="count" height={CHART_H} nNoun="lots sold" read="hover"
                label={`Lots sold per quarter in ${where}`}
              />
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
