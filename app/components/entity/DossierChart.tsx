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
/** 'pct' is a signed change (+12%); 'share' is a plain share of a whole (84%) */
export type ChartUnit = 'money' | 'pct' | 'count' | 'share';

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
  if (unit === 'share') return `${Math.round(v)}%`;
  return Math.round(v).toLocaleString('en-US');
}
function fmtValue(v: number, unit: ChartUnit): string {
  if (unit === 'pct') { const r = Math.round(v * 10) / 10; return `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r)}%`; }
  return fmtTick(v, unit);
}

/** "1 sale", "12 sales": the count with its noun in the right number */
const counted = (n: number, noun: string): string => `${n.toLocaleString('en-US')} ${n === 1 ? noun.replace(/s$/, '') : noun}`;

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
  // a share of a whole keeps to its own range (60% to 100%, never a flat line
  // against an empty 0 to 60) and never runs past 0 or 100
  const floor = unit === 'pct' ? Math.min(0, min) : unit === 'share' ? Math.max(0, min - 2) : 0;
  const ceil = unit === 'pct' ? Math.max(0, max) : max;
  const step = niceStep(ceil - floor);
  const lo = Math.floor(floor / step) * step;
  const top = Math.max(lo + step, Math.ceil(ceil / step) * step);
  const hi = unit === 'share' && top > 100 && max <= 100 ? 100 : top;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 1000; v += step) ticks.push(+v.toPrecision(12));
  return { lo, hi, ticks, log: false };
}

export default function DossierChart({ points, periods, unit = 'money', height: asked = 220, label, nNoun = 'sales', settledTo, lateWord = 'not final', read = 'always' }: {
  points: ChartPoint[];
  /** the whole x-axis, in order; a period with no point is left as a gap. Default: the points' own periods */
  periods?: string[];
  unit?: ChartUnit;
  height?: number;
  /** what the line is, for screen readers */
  label: string;
  /** what a point's n counts ("sales", "lots", "pairs") */
  nNoun?: string;
  /** the period the headline figure ends on: the chart rests its readout
   *  there, and draws every later reading as provisional (hollow dot, dashed
   *  line) so the line and the headline cannot be read as two answers */
  settledTo?: string;
  /** the word a provisional reading carries in the readout */
  lateWord?: string;
  /** 'hover': the readout line shows only while a reading is pointed at (the
   *  card around the chart already prints the latest one) */
  read?: 'always' | 'hover';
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

  if (!points.length) return null;
  // one reading is a sentence, never a chart
  if (!drawn) {
    const p = points[0];
    return (
      <p className="nsp-plot-one">
        One reading so far: <b>{fmtValue(p.value, unit)}</b> in {p.period}{p.n != null && unit !== 'count' ? `, over ${counted(p.n, nNoun)}` : ''}. A line needs two.
      </p>
    );
  }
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
  // the last settled reading (the headline's end): everything after it is provisional
  const settledAt = settledTo ? placed.findIndex(q => q.p.period === settledTo) : -1;
  const restAt = settledAt >= 0 ? settledAt : placed.length - 1;
  const late = (k: number) => settledAt >= 0 && k > settledAt;
  // straight segments, broken wherever a period between two readings is missing
  let d = '', dLate = '';
  placed.forEach((q, k) => {
    const joined = k > 0 && q.i - placed[k - 1].i === 1;
    if (late(k)) {
      const from = placed[k - 1];
      dLate += `${k - 1 === settledAt || !dLate ? `M${from.x.toFixed(1)} ${from.y.toFixed(1)}` : ''}${joined ? 'L' : 'M'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
    } else d += `${joined ? 'L' : 'M'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
  });
  // x labels: both ends and as many between as fit
  const want = Math.max(2, Math.min(axis.length, Math.floor(plotW / (phone ? 76 : 110)) + 1));
  const xIdx = new Set<number>();
  for (let k = 0; k < want; k++) xIdx.add(Math.round((k / (want - 1)) * (axis.length - 1)));
  const shownAt = hover != null && placed[hover] ? hover : restAt;
  const shown = placed[shownAt];
  const band = axis.length > 1 ? plotW / (axis.length - 1) : plotW;
  // the reading nearest the pointer (mouse, pen or finger): the whole plot scrubs
  const nearest = (clientX: number, el: SVGSVGElement): number => {
    const x = clientX - el.getBoundingClientRect().left;
    let best = 0, gap = Infinity;
    placed.forEach((q, k) => { const g = Math.abs(q.x - x); if (g < gap) { gap = g; best = k; } });
    return best;
  };
  const onKey = (e: React.KeyboardEvent) => {
    const at = hover ?? restAt;
    const to = e.key === 'ArrowLeft' ? Math.max(0, at - 1) : e.key === 'ArrowRight' ? Math.min(placed.length - 1, at + 1)
      : e.key === 'Home' ? 0 : e.key === 'End' ? placed.length - 1 : null;
    if (e.key === 'Escape') { setHover(null); return; }
    if (to == null) return;
    e.preventDefault();
    setHover(to);
  };
  const say = (q: ChartPoint) => `${q.period}: ${fmtValue(q.value, unit)}${q.n != null && unit !== 'count' ? `, ${counted(q.n, nNoun)}` : ''}`;

  return (
    <div ref={wrap} className="nsp-plot">
      {width > 0 && shown ? (
        <>
          <div className="nsp-plot-read" aria-hidden style={read === 'hover' && hover == null ? { visibility: 'hidden' } : undefined}>
            <b>{fmtValue(shown.p.value, unit)}</b>
            <span>{unit === 'count' ? `${nNoun} · ${shown.p.period}` : `${shown.p.period}${shown.p.n != null ? ` · ${counted(shown.p.n, nNoun)}` : ''}`}{late(shownAt) ? ` · ${lateWord}` : ''}</span>
          </div>
          <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" tabIndex={0}
            aria-label={`${label}. ${placed.length} readings, ${placed[0].p.period} to ${placed[placed.length - 1].p.period}. ${say(shown.p)}. Arrow keys step through the readings.`}
            className="nsp-plot-svg" onKeyDown={onKey} onBlur={() => setHover(null)}
            onPointerMove={e => setHover(nearest(e.clientX, e.currentTarget))}
            onPointerDown={e => setHover(nearest(e.clientX, e.currentTarget))}
            onPointerLeave={e => { if (e.pointerType === 'mouse') setHover(null); }}
            style={{ display: 'block', overflow: 'visible', touchAction: 'pan-y' }}>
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
            {hover != null && placed[hover] ? (
              <line x1={shown.x} x2={shown.x} y1={padT} y2={padT + plotH} stroke="var(--color-border-mid)" strokeWidth={1} />
            ) : null}
            <path d={d} fill="none" stroke="var(--color-fg)" strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
            {dLate ? <path d={dLate} fill="none" stroke="var(--lx-ink-3, var(--color-text-muted))" strokeWidth={1.4} strokeDasharray="3 4" strokeLinecap="round" /> : null}
            {placed.map((q, k) => (late(k) ? (
              <circle key={q.p.period} cx={q.x} cy={q.y} r={k === shownAt ? 4 : 2.8}
                fill="var(--lx-raised, var(--color-bg))" stroke="var(--lx-ink-3, var(--color-text-muted))" strokeWidth={1.4} />
            ) : (
              <circle key={q.p.period} cx={q.x} cy={q.y} r={k === shownAt ? 4 : placed.length > 40 ? 1.6 : 2.6}
                fill="var(--color-fg)" stroke="var(--lx-raised, var(--color-bg))" strokeWidth={1} />
            )))}
            {/* the whole plot answers the pointer; this plate only gives it a surface */}
            <rect x={padL - band / 2} y={padT} width={plotW + band} height={plotH} fill="transparent" />
          </svg>
          {/* the same readings as a table, for a reader who cannot see the line */}
          <table className="sr-only">
            <caption>{label}</caption>
            <thead><tr><th scope="col">Period</th><th scope="col">{unit === 'count' ? nNoun : 'Value'}</th>{unit !== 'count' && placed.some(q => q.p.n != null) ? <th scope="col">{nNoun}</th> : null}</tr></thead>
            <tbody>
              {placed.map(q => (
                <tr key={q.p.period}><th scope="row">{q.p.period}{late(placed.indexOf(q)) ? ` (${lateWord})` : ''}</th><td>{fmtValue(q.p.value, unit)}</td>{unit !== 'count' && placed.some(x => x.p.n != null) ? <td>{q.p.n != null ? q.p.n.toLocaleString('en-US') : ''}</td> : null}</tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
    </div>
  );
}
