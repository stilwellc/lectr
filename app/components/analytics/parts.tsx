'use client';
/**
 * parts — the research desk's shared furniture (Nov 30 2026). One section head,
 * one figure head, one y-axis, one money format: every room on /analytics is
 * built from these and from the lx- classes in app/lectr-system.css, so the
 * desk reads as one instrument instead of sixteen cards.
 */
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { MARKETS } from '../../constants';
import { formatPrice } from '../../utils';
import { usePersisted } from './return-state';

/** a market key as a reader's name: 'tcg' → 'TCG', 'culture' → 'Pop Culture' */
export const marketName = (key: string): string =>
  key === 'all' ? 'Every market' : (MARKETS.find(m => m.key === key)?.label || key);

/** the same name inside a sentence: 'art', 'pop culture' — but 'TCG' keeps its capitals */
export const marketNameLc = (key: string): string => (key === 'tcg' ? 'TCG' : marketName(key).toLowerCase());

/** the section head: quiet kicker, light title, one note; an action on the right */
export function SecHead({ kicker, title, note, action }: {
  kicker?: React.ReactNode;
  title: React.ReactNode;
  note?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="lx-sec-head">
      <div>
        {kicker ? <span className="lx-kicker">{kicker}</span> : null}
        <h2 className="lx-h2">{title}</h2>
        {note ? <p className="lx-sec-note">{note}</p> : null}
      </div>
      {action ?? null}
    </div>
  );
}

/** a figure's head: its title and ONE sentence — what it measures, on how many */
export function FigHead({ title, children, action }: {
  title: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="lx-figure-head an-fighead">
      <div>
        <h3 className="lx-h3">{title}</h3>
        {children ? <p>{children}</p> : null}
      </div>
      {action ?? null}
    </div>
  );
}

/** STRAIGHT SEGMENTS (Nov 30): every line chart on the desk joins its readings with straight segments, so a quarter
    that jumps reads as a jump and never as a wave between readings (the Watches index drew as a row of humps).
    HeroChart draws them itself (preview/terminal/HeroChart linePath); these two remain as plain pass-throughs for
    the charts that were wrapped while it still drew curves. */
export const STRAIGHT: object = {};
export function StraightLines({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

/** true on a phone-width screen (after mount; the first paint is the desktop
    value, and every chart here mounts after its data lands) */
export function usePhone(): boolean {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px)');
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return phone;
}

/** the basis of a figure, one tap away: method, base and caveats live here */
export function How({ children, label = 'How this is measured' }: { children: React.ReactNode; label?: string }) {
  return (
    <details className="an-how">
      <summary>{label}</summary>
      <div className="an-how-body">{children}</div>
    </details>
  );
}

/** one chart on the dashboard: a title and its headline figure, ONE sentence,
    the plot, its key, and the basis behind a disclosure */
export function ChartCard({ title, value, tone, valueNote, says, action, how, children, className, go }: {
  title: React.ReactNode;
  value?: React.ReactNode;
  tone?: 'good' | 'bad' | null;
  /** what the headline figure is, a few words */
  valueNote?: React.ReactNode;
  says?: React.ReactNode;
  action?: React.ReactNode;
  how?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  /** where the card leads: the thing it describes, one tap away */
  go?: { href: string; label: React.ReactNode } | null;
}) {
  return (
    <figure className={`an-card${className ? ` ${className}` : ''}`}>
      <div className="an-card-head">
        <h2 className="an-card-h">{title}</h2>
        {value != null ? (
          <div className="an-card-fig">
            {valueNote ? <span className="an-card-vn">{valueNote}</span> : null}
            <span className={`an-card-v${tone === 'good' ? ' is-good' : tone === 'bad' ? ' is-bad' : ''}`}>{value}</span>
          </div>
        ) : null}
      </div>
      {says ? <p className="an-card-says">{says}</p> : null}
      {action ? <div className="an-card-acts">{action}</div> : null}
      {children}
      {go || how ? (
        <div className="an-card-foot">
          {how ? <How>{how}</How> : null}
          {go ? <Link href={go.href} className="an-card-go">{go.label} <span aria-hidden>→</span></Link> : null}
        </div>
      ) : null}
    </figure>
  );
}

/** a section of secondary material, closed until asked for; its body mounts
    only once opened (the deep panels fetch the corpus on mount) */
export function Fold({ id, title, note, children, bare = false }: {
  /** the row's anchor: /analytics#<id> opens it on arrival */
  id: string;
  title: string;
  note?: string;
  children: React.ReactNode;
  /** the body brings its own rails: render it outside the row's rail */
  bare?: boolean;
}) {
  // an opened row stays open when the reader comes back to the page
  const [open, setOpen] = usePersisted<boolean>(`an:fold:${id}`, false);
  useEffect(() => {
    if (window.location.hash === `#${id}`) setOpen(true);
  }, [id, setOpen]);
  const row = (
    // the accordion pattern: the row's title is a heading, the button sits inside it
    <h2 className="an-fold-h">
    <button type="button" className="an-fold-row" aria-expanded={open} aria-controls={`${id}-body`} onClick={() => setOpen(!open)}>
      <span className="an-fold-t">{title}</span>
      {note ? <span className="an-fold-n">{note}</span> : null}
      <svg className="an-fold-c" width="14" height="14" viewBox="0 0 14 14" aria-hidden>
        <path d="M3 5.25 7 9.25l4-4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
    </h2>
  );
  return (
    <div className="an-fold" id={id} data-open={open ? '' : undefined}>
      <div className="rail">{row}</div>
      {open ? (bare ? <div className="an-fold-body" id={`${id}-body`}>{children}</div> : <div className="rail an-fold-body" id={`${id}-body`}>{children}</div>) : null}
    </div>
  );
}

/** a chart's text equivalent, for a reader who cannot see the plot: each
    line's first and latest reading and its range (screen readers only) */
export function ChartText({ lines, fmt }: {
  lines: { label: string; points: { period: string; value: number }[] }[];
  fmt: (v: number) => string;
}) {
  const said = lines.filter(l => l.points.length > 0).map(l => {
    const a = l.points[0], z = l.points[l.points.length - 1];
    const vs = l.points.map(p => p.value);
    return `${l.label}: ${fmt(a.value)} in ${a.period}, ${fmt(z.value)} in ${z.period}; lowest ${fmt(Math.min(...vs))}, highest ${fmt(Math.max(...vs))}, over ${l.points.length} readings`;
  });
  return said.length ? <p className="sr-only">{said.join('. ')}.</p> : null;
}

/** money, the one rounding every page prints (utils formatPrice): a record reads the same in the rankings, on its
    maker's page and on its lot. (It was a three-significant-figure rule of its own: $17.8M here, $17.75M there.) */
export function fmtMoney3(n: number): string {
  return formatPrice(Math.max(0, n || 0));
}

/* HeroChart's own tick maths (app/preview/terminal/HeroChart.tsx: niceTicks and
   the pane's 18px top pad, 22/26px bottom pad, 10% domain pad), repeated here
   so a y-axis label can sit in a gutter beside each rule the chart draws. */
function niceTicks(min: number, max: number, count: number): number[] {
  if (!(max > min)) return [min];
  const span = max - min;
  const step0 = span / (count + 1);
  const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => span / s <= count + 1.6) || 10 * mag;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(Math.abs(v) < 1e-9 ? 0 : v);
  return out.slice(0, count + 2);
}

/** the rules HeroChart draws for these values, with their pixel heights */
export function heroTicks(values: number[], height: number, compact = true): { v: number; y: number }[] {
  if (!values.length) return [];
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) { min -= 1; max += 1; }
  const pad = (max - min) * 0.10;
  min -= pad; max += pad;
  const padTop = 18;
  const padBot = compact ? 22 : 26;
  const yOf = (v: number) => padTop + (1 - (v - min) / (max - min)) * (height - padTop - padBot);
  return niceTicks(min, max, compact ? 2 : 3)
    .map(v => ({ v, y: yOf(v) }))
    .filter(t => t.y >= 12 && t.y <= height - 18);
}

/** labels for those rules, set in the chart's right-hand gutter (.an-chart) */
export function YTicks({ ticks, fmt }: { ticks: { v: number; y: number }[]; fmt: (v: number) => string }) {
  return (
    <>
      {ticks.map(t => (
        <span key={t.v} className="an-ytick" style={{ top: t.y }} aria-hidden>{fmt(t.v)}</span>
      ))}
    </>
  );
}

const CSS = `
/* a room: the plate rule and its crop marks divide; no card around a room */
.an-room{padding-top:var(--s-7)}
.an-room > .ns-plate{padding-top:var(--s-5)}
.an-room:has(> .ns-plate:empty),.an-room:has(> .ns-plate > .an-l-solo:empty){display:none}
.an-l-fig{margin-bottom:var(--s-6)}
.an-l-fig:empty{display:none}
.an-l-solo{margin-bottom:0}
.an-stack{display:flex;flex-direction:column;gap:var(--s-6)}
.an-stack > *{min-width:0}
/* cards in a row are equal; a card alone takes the row; nothing stretches */
.an-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--s-4);align-items:start}
.an-grid > *{min-width:0}
.an-grid > .an-wide,.an-grid > :only-child{grid-column:1 / -1}
.an-grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--s-4);align-items:start}
.an-grid3 > *{min-width:0}
@media (max-width:1000px){.an-grid,.an-grid3{grid-template-columns:minmax(0,1fr)}}
.an-fighead{flex-direction:row;align-items:flex-end;justify-content:space-between;gap:var(--s-3) var(--s-5);flex-wrap:wrap}
.an-fighead > div:first-child{display:flex;flex-direction:column;gap:6px;min-width:0;flex:1 1 320px}
/* the y-axis: tick labels in a gutter to the right of the plot, never on the line's end */
.an-chart{--an-ygut:48px;position:relative;padding-right:var(--an-ygut);min-width:0}
.an-chart svg text[class*="hcTick"]{transform:translateX(var(--an-ygut));font-size:11px;letter-spacing:0;fill:var(--lx-ink-2)}
.an-ytick{position:absolute;right:0;width:calc(var(--an-ygut) - 8px);text-align:right;transform:translateY(-50%);font-family:var(--font-mono),monospace;font-size:11px;line-height:1;color:var(--lx-ink-2);font-variant-numeric:tabular-nums;white-space:nowrap;pointer-events:none}
.an-key{display:flex;flex-wrap:wrap;gap:6px 18px;margin-top:var(--s-3);font-size:var(--t-cap);color:var(--lx-ink-2)}
.an-key > span{display:inline-flex;align-items:center;gap:7px}
.an-key i{width:12px;height:2px;border-radius:1px;flex:none;background:var(--lx-ink)}
.an-key .v{font-family:var(--font-mono),monospace;font-variant-numeric:tabular-nums;color:var(--lx-ink)}
.an-key .v.is-good{color:var(--lx-good)}
.an-key .v.is-bad{color:var(--lx-bad)}
.an-seg{display:inline-flex;gap:6px;flex:none}
.an-seg .lx-chip{min-height:32px;padding:0 14px}
.an-more{display:flex;justify-content:center;margin-top:var(--s-5)}
.an-foot{margin:var(--s-3) 0 0;font-size:var(--t-cap);line-height:1.5;color:var(--lx-ink-3);max-width:90ch}
@media (max-width:640px){
  .an-room{padding-top:var(--s-6)}
  .an-chart{--an-ygut:40px}
  .an-seg .lx-chip{min-height:40px;padding:0 16px}
}
`;

/** mounted once by the page, above every room */
export function DeskStyles() {
  return <style dangerouslySetInnerHTML={{ __html: CSS }} />;
}
