'use client';

import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine } from 'recharts';
import FigCap from '../FigCap';
import type { Backtest } from '../../hooks/useRayData';
import { FigHead } from './parts';

const BUCKET_LABELS = ['<0.6×', '0.6–0.9×', '0.9–1.3×', '1.3–2×', '2–10×', '10×+'];
// cool categorical set (the IndexLab layer palette) — the all-market cohort is
// the hero and is drawn in INK (gold is for FIG. marks only); per-market
// cohorts stay distinguishable
const NAMES: Record<string, string> = { global: 'All markets', art: 'Art', design: 'Design', watches: 'Watches' };
/** the closing point's category: it carries no tick label */
const CLOSE = '';
const MARKET_COLORS: Record<string, string> = {
  global: 'var(--color-fg)',
  art: 'var(--lab-art, #7EA4CC)',
  design: 'var(--lab-design, #6FB5AC)',
  watches: 'var(--lab-watches, #A98BC8)',
};

/**
 * CalibrationCurve — "what a flag is worth": the measured chance a lot beats
 * its high estimate, by how far its comps trade over the ask (compRatio),
 * refit from every nightly replay (per-market, recency-weighted, shrunk).
 * The honesty is the point: the final bucket (10×+) DROPS — extreme ratios
 * under-deliver, and the engine says so instead of extrapolating.
 */
export default function CalibrationCurve({ backtest, bare = false, flagThreshold = false, scope = 'all' }: {
  backtest: Backtest;
  /** active market — scoped views draw global + THEIR line only */
  scope?: string;
  /** render only the chart panel — the caller owns the section head/copy */
  bare?: boolean;
  /** draw the 1.3× flag-bar witness at the first flag-eligible bucket */
  flagThreshold?: boolean;
}) {
  const cal = backtest.calibration;
  if (!cal?.beatRate?.global || cal.beatRate.global.length !== 6) return null;

  const base = BUCKET_LABELS.map((label, i) => ({
    bucket: label,
    global: cal.beatRate.global[i],
    art: cal.beatRate.art?.[i],
    design: cal.beatRate.design?.[i],
    watches: cal.beatRate.watches?.[i],
  }));
  // a step line draws each bucket from its own tick to the next: without a
  // closing point the last bucket (10×+) had no width at all
  const rows = [...base, { ...base[base.length - 1], bucket: CLOSE }];

  const drawn = (['global', 'art', 'design', 'watches'] as const).filter(m => m === 'global' || scope === 'all' || m === scope);
  // the axis is the data's own range, rounded out to whole tens (a fixed
  // 30–85 hid every bucket that beats under 30%)
  const vals = base.flatMap(r => drawn.map(m => r[m])).filter((v): v is number => typeof v === 'number');
  const lo = Math.max(0, Math.floor(Math.min(...vals) / 10) * 10);
  const hi = Math.min(100, Math.ceil(Math.max(...vals) / 10) * 10);
  const step = hi - lo > 60 ? 20 : 10;
  const ticks: number[] = [];
  for (let t = lo; t <= hi; t += step) ticks.push(t);
  if (ticks[ticks.length - 1] !== hi) ticks.push(hi);
  const tickStyle = { fontSize: 11.5, fill: 'var(--chart-tick)', fontFamily: 'var(--font-sans), sans-serif' };

  const panel = (
    <div style={{ marginTop: bare ? 0 : 4 }}>
      <div style={{ height: 260 }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 8, right: 88, left: 0, bottom: 2 }}>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis dataKey="bucket" tick={tickStyle} axisLine={false} tickLine={false} interval={0} />
            <YAxis domain={[lo, hi]} ticks={ticks} tickFormatter={(v: number) => `${v}%`} tick={tickStyle} axisLine={false} tickLine={false} width={46} />
            {flagThreshold && (
              /* the flag bar: comps ≥1.3× the ask is where a flag becomes
                 legal — the witness stands at the first eligible bucket */
              <ReferenceLine x="1.3–2×" stroke="var(--chart-ref)" strokeWidth={1}
                label={{ value: 'flags start here · 1.3×', position: 'insideTopLeft', fill: 'var(--color-text-muted)', fontSize: 11, fontFamily: 'var(--font-sans), sans-serif' }} />
            )}
            <Tooltip
              cursor={{ stroke: 'var(--chart-cursor)', strokeWidth: 1 }}
              content={({ active, payload, label }) => {
                if (!active || !payload?.length || label === CLOSE) return null;
                return (
                  <div style={{ background: 'var(--color-bg-elevated)', border: '1px solid var(--color-border)', borderRadius: 10, padding: '10px 14px', fontFamily: 'var(--font-sans), sans-serif' }}>
                    <div style={{ fontSize: 12.5, color: 'var(--color-text-muted)', marginBottom: 5 }}>comps at {label} the estimate</div>
                    {payload.map(p => (
                      <div key={String(p.dataKey)} style={{ fontSize: 12.5, color: MARKET_COLORS[String(p.dataKey)] || 'var(--color-fg)' }}>
                        {NAMES[String(p.dataKey)] || String(p.dataKey)}: {p.value}% beat the high estimate, all-in
                      </div>
                    ))}
                  </div>
                );
              }}
            />
            {(['watches', 'design', 'art'] as const).filter(m => scope === 'all' || m === scope).map(m => (
              <Line key={m} type="stepAfter" dataKey={m} stroke={MARKET_COLORS[m]} strokeWidth={1.4} dot={false} isAnimationActive={false} strokeOpacity={0.85} />
            ))}
            <Line type="stepAfter" dataKey="global" stroke={MARKET_COLORS.global} strokeWidth={2} dot={false} isAnimationActive={false}
              label={(p: { index?: number; x?: number; y?: number }) => (p.index === rows.length - 1 && p.x != null && p.y != null ? (
                <text x={p.x + 8} y={p.y + 4} fontSize={11.5} fontFamily="var(--font-sans), sans-serif" fontWeight={500} fill="var(--color-fg)">All markets</text>
              ) : <g />)} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="an-key" style={{ paddingLeft: 46 }}>
        {drawn.map(m => (
          <span key={m}><i style={{ background: MARKET_COLORS[m] }} aria-hidden />{NAMES[m]}</span>
        ))}
      </div>
      <p className="lx-figure-cap" style={{ paddingLeft: 46 }}>
        Y-axis: the share of lots that beat their high estimate. X-axis: how far the comparable sales run over the asking estimate.
      </p>
      <FigCap>
        Beat rate vs the high estimate by comp-ratio bucket, per market — recency-weighted and shrunk, refit at every
        nightly replay{cal.n?.toLocaleString ? ` over ${cal.n.toLocaleString()} sales` : ''}. The 10×+ bucket drops on
        purpose: extreme ratios under-deliver and the curve says so.
      </FigCap>
    </div>
  );
  if (bare) return panel;

  // NO .rail here: the only mount (analytics' engine section) already sits
  // inside a rail.
  return (
    <figure className="ray-calibration lx-figure" style={{ fontVariantNumeric: 'tabular-nums' }}>
      <FigHead title="What a flag is worth">
        The measured chance a lot beats its high estimate, by how far its comparable sales run over the ask, on{' '}
        {cal.n?.toLocaleString?.() || 'every'} replayed sales. The last bucket (10×+) drops on purpose: extreme gaps under-deliver, and the engine says so.
      </FigHead>
      {panel}
    </figure>
  );
}
