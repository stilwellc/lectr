'use client';
/**
 * DossierChart — the one line chart of the reference pages (a maker's yearly
 * median, a watch reference's, a sub-market's series). Plain SVG, drawn at
 * the pixel width it is given:
 *
 *   · a labelled y-axis on the left (four to six round ticks)
 *   · a dot on every reading, so a year is a point and not a guess on a curve
 *   · straight segments between neighbouring readings; a missing period is a
 *     gap in the line, never a bridge
 *   · money on a log scale once the highest reading is more than twenty times
 *     the lowest (a $100K year no longer flattens six $1K years onto zero)
 *   · the reading under the pointer (or the latest one) called out above the
 *     plot: the figure large, its period and its n beside it
 *   · on a phone the plot is 190px tall, whatever height was asked for
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { formatPrice } from '../../utils';

export interface ChartPoint { period: string; value: number; n?: number }
export type ChartUnit = 'money' | 'pct' | 'count';

/** money goes to a log axis when max / min is above this */
const LOG_RATIO = 20;

/** true when these money readings will be drawn on a log axis */
export function usesLogScale(points: ChartPoint[], unit: ChartUnit = 'money'): boolean {
  if (unit !== 'money' || points.length < 2) return false;
  let lo = Infinity, hi = -Infinity;
  for (const p of points) { if (p.value < lo) lo = p.value; if (p.value > hi) hi = p.value; }
  return lo > 0 && hi / lo > LOG_RATIO;
}

function niceStep(span: number, target = 4): number {
  const raw = (span > 0 ? span : 1) / target;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / mag;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
}

function fmtTick(v: number, unit: ChartUnit): string {
  if (unit === 'money') return formatPrice(v);
  if (unit === 'pct') { const r = Math.round(v); return `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r)}%`; }
  return Math.round(v).toLocaleString('en-US');
}
function fmtValue(v: number, unit: ChartUnit): string {
  if (unit === 'pct') { const r = Math.round(v * 10) / 10; return `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r)}%`; }
  return fmtTick(v, unit);
}

interface Scale { lo: number; hi: number; ticks: number[]; log: boolean }

function scaleOf(points: ChartPoint[], unit: ChartUnit): Scale {
  let min = Infinity, max = -Infinity;
  for (const p of points) { if (p.value < min) min = p.value; if (p.value > max) max = p.value; }
  if (usesLogScale(points, unit)) {
    const cands: number[] = [];
    for (let k = Math.floor(Math.log10(min)); k <= Math.ceil(Math.log10(max)); k++) {
      for (const m of [1, 2, 5]) cands.push(+(m * Math.pow(10, k)).toPrecision(1));
    }
    let lo = cands[0], hi = cands[cands.length - 1];
    for (const c of cands) { if (c <= min) lo = c; }
    for (let i = cands.length - 1; i >= 0; i--) { if (cands[i] >= max) hi = cands[i]; }
    let ticks = cands.filter(c => c >= lo && c <= hi);
    // too many to read: keep the powers of ten and the two ends
    if (ticks.length > 6) ticks = ticks.filter(c => c === lo || c === hi || /^1e|^10*$/.test(String(c)));
    return { lo, hi, ticks, log: true };
  }
  const floor = unit === 'pct' ? Math.min(0, min) : 0;
  const ceil = unit === 'pct' ? Math.max(0, max) : max;
  const step = niceStep(ceil - floor);
  const lo = Math.floor(floor / step) * step;
  const hi = Math.max(lo + step, Math.ceil(ceil / step) * step);
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 1000; v += step) ticks.push(+v.toPrecision(12));
  return { lo, hi, ticks, log: false };
}

export default function DossierChart({ points, periods, unit = 'money', height: asked = 220, label, nNoun = 'sales' }: {
  points: ChartPoint[];
  /** the whole x-axis, in order; a period with no point is left as a gap. Default: the points' own periods */
  periods?: string[];
  unit?: ChartUnit;
  height?: number;
  /** what the line is, for screen readers */
  label: string;
  /** what a point's n counts ("sales", "lots", "pairs") */
  nNoun?: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const drawn = points.length >= 2;
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const read = () => setWidth(Math.round(el.getBoundingClientRect().width));
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [drawn]);

  const axis = useMemo(() => (periods && periods.length ? periods : points.map(p => p.period)), [periods, points]);
  const scale = useMemo(() => scaleOf(points, unit), [points, unit]);

  if (!drawn) return null;
  const phone = width > 0 && width < 520;
  const height = phone ? Math.min(asked, 190) : asked;
  const padL = phone ? 44 : 56, padR = 10, padT = 10, padB = 26;
  const plotW = Math.max(1, width - padL - padR), plotH = Math.max(1, height - padT - padB);
  const xAt = (i: number) => padL + (axis.length > 1 ? (i / (axis.length - 1)) * plotW : plotW / 2);
  const yAt = (v: number) => {
    const t = scale.log
      ? (Math.log(v) - Math.log(scale.lo)) / (Math.log(scale.hi) - Math.log(scale.lo))
      : (v - scale.lo) / (scale.hi - scale.lo || 1);
    return padT + (1 - t) * plotH;
  };
  const placed = points
    .map(p => ({ p, i: axis.indexOf(p.period) }))
    .filter(q => q.i >= 0)
    .map(q => ({ ...q, x: xAt(q.i), y: yAt(q.p.value) }));
  // straight segments, broken wherever a period between two readings is missing
  let d = '';
  placed.forEach((q, k) => {
    const joined = k > 0 && q.i - placed[k - 1].i === 1;
    d += `${joined ? 'L' : 'M'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
  });
  // x labels: both ends and as many between as fit
  const want = Math.max(2, Math.min(axis.length, Math.floor(plotW / (phone ? 76 : 110)) + 1));
  const xIdx = new Set<number>();
  for (let k = 0; k < want; k++) xIdx.add(Math.round((k / (want - 1)) * (axis.length - 1)));
  const shown = hover != null && placed[hover] ? placed[hover] : placed[placed.length - 1];
  const band = axis.length > 1 ? plotW / (axis.length - 1) : plotW;

  return (
    <div ref={wrap} className="nsp-plot">
      {width > 0 && shown ? (
        <>
          <div className="nsp-plot-read" aria-hidden>
            <b>{fmtValue(shown.p.value, unit)}</b>
            <span>{unit === 'count' ? `${nNoun} · ${shown.p.period}` : `${shown.p.period}${shown.p.n != null ? ` · ${shown.p.n.toLocaleString('en-US')} ${nNoun}` : ''}`}</span>
          </div>
          <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}
            onMouseLeave={() => setHover(null)} style={{ display: 'block', overflow: 'visible' }}>
            {scale.ticks.map(t => {
              const y = yAt(t);
              const zero = unit === 'pct' && t === 0;
              return (
                <g key={t}>
                  <line x1={padL} x2={width - padR} y1={y} y2={y} stroke={zero ? 'var(--color-border-mid)' : 'var(--hairline, rgba(28,25,23,0.10))'} strokeWidth={1} />
                  <text x={padL - 10} y={y} dy="0.32em" textAnchor="end" className="nsp-plot-tick">{fmtTick(t, unit)}</text>
                </g>
              );
            })}
            {axis.map((per, i) => (xIdx.has(i) ? (
              <text key={per} x={xAt(i)} y={height - 6} textAnchor={i === 0 ? 'start' : i === axis.length - 1 ? 'end' : 'middle'} className="nsp-plot-tick">{per}</text>
            ) : null))}
            <path d={d} fill="none" stroke="var(--color-fg)" strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
            {placed.map((q, k) => (
              <circle key={q.p.period} cx={q.x} cy={q.y} r={k === (hover ?? placed.length - 1) ? 4 : placed.length > 40 ? 1.6 : 2.6}
                fill="var(--color-fg)" stroke="var(--color-bg)" strokeWidth={1} />
            ))}
            {placed.map((q, k) => (
              <rect key={`h-${q.p.period}`} x={q.x - band / 2} y={padT} width={band} height={plotH} fill="transparent"
                onMouseEnter={() => setHover(k)} onTouchStart={() => setHover(k)}>
                <title>{`${q.p.period} · ${fmtValue(q.p.value, unit)}${q.p.n != null ? ` · ${q.p.n.toLocaleString('en-US')} ${nNoun}` : ''}`}</title>
              </rect>
            ))}
          </svg>
        </>
      ) : null}
    </div>
  );
}
