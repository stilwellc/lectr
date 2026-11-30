'use client';

import { ResponsiveContainer, ComposedChart, Area, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine } from 'recharts';
import type { Backtest } from '../hooks/useRayData';
import FigCap from './FigCap';
import { fmtSignedPct } from '../utils';

/**
 * RecordByYear — the backtest's per-year series, rendered for the first time:
 * what flagged vs unflagged lots realized against their estimates, year by
 * year since 2000. The whole point of the record is that the green line sits
 * above the gray one in EVERY year — this chart lets a skeptic check. Its
 * head says what is measured and on how many lots (the system figure head).
 */
export default function RecordByYear({ backtest, compact = false }: { backtest: Backtest; /** the chart alone: no section, no head, a one-line caption (the /value record band) */ compact?: boolean }) {
  const raw = (backtest.series || []).filter(p => p.flaggedMedianPct != null && p.unflaggedMedianPct != null);
  if (raw.length < 5) return null;
  // THE EDGE BAND — the story is the DISTANCE between the lines; shade it.
  // A range area (unflagged → flagged) prints the edge as a green wash the
  // way a lab shades the region between treatment and control.
  // counted, not asserted (the line used to say "and do" over a chart with 2008 under the control)
  const lostYears = raw.filter(p => !((p.flaggedMedianPct as number) > (p.unflaggedMedianPct as number))).map(p => p.year);
  const data = raw.map(p => ({ ...p, edge: [p.unflaggedMedianPct, p.flaggedMedianPct] as [number, number] }));
  const last = data[data.length - 1];

  // the set this chart draws: every flag that sold, at every house — wider
  // than the headline record, which counts only houses that also publish
  // what did not sell. The head says so (it used to sit in grey small print).
  const nAll = raw.reduce((t, p) => t + (p.nFlagged || 0), 0);
  const headN = backtest.flagged.n;

  // the chart in words (its accessible name) and in rows (the table under "How this is measured")
  const summary = `Median result against the estimate by hammer year, ${raw[0].year} to ${last.year}. Flagged lots beat unflagged lots in ${raw.length - lostYears.length} of ${raw.length} years${lostYears.length ? `, not in ${lostYears.join(', ')}` : ''}. Latest year: flagged ${fmtSignedPct(last.flaggedMedianPct as number)}, unflagged ${fmtSignedPct(last.unflaggedMedianPct as number)}.`;
  const table = (
    <div className="rby-tablewrap">
      <table className="rby-table">
        <caption className="sr-only">Median result against the estimate, by hammer year</caption>
        <thead><tr><th scope="col">Year</th><th scope="col">Flagged</th><th scope="col">Unflagged</th><th scope="col">Flags</th></tr></thead>
        <tbody>
          {raw.slice().reverse().map(r => (
            <tr key={r.year}>
              <th scope="row">{r.year}</th>
              <td className={(r.flaggedMedianPct as number) > (r.unflaggedMedianPct as number) ? 'is-good' : 'is-bad'}>{fmtSignedPct(r.flaggedMedianPct as number)}</td>
              <td>{fmtSignedPct(r.unflaggedMedianPct as number)}</td>
              <td>{(r.nFlagged || 0).toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const css = `
        .rby { padding-top: var(--s-7, 48px); }
        .rby-head { display: flex; flex-direction: column; gap: 6px; margin-bottom: var(--s-4, 16px); }
        .rby-head h3 { color: var(--color-fg); }
        .rby-head p { margin: 0; font-size: var(--t-ui, 14px); line-height: 1.45; color: var(--color-text-muted); max-width: 78ch; }
        .rby-card { padding: 16px 16px 8px; }
        .rby-legend { display: flex; flex-wrap: wrap; gap: 6px 18px; padding: 10px 0 10px 2px; font-size: 12.5px; color: var(--color-text-faint); }
        .rby-legend > span { white-space: nowrap; }
        .rby-legend i { display: inline-block; width: 14px; height: 2px; vertical-align: middle; margin-right: 6px; }
        .rby-compact { margin: 0; }
        .rby-compact .rby-legend { padding: 8px 0 0 2px; }
        .rby-compact figcaption { margin: 8px 0 0; font-size: 12.5px; line-height: 1.45; color: var(--color-text-muted); }
        .rby-meas > summary {
          display: inline-flex; align-items: center; min-height: 44px; cursor: pointer; list-style: none; color: var(--color-text-muted);
          text-decoration: underline; text-decoration-color: var(--color-border-mid, var(--hairline)); text-underline-offset: 3px;
        }
        .rby-meas > summary::-webkit-details-marker { display: none; }
        .rby-meas[open] > summary, .rby-meas > summary:hover { color: var(--color-fg); }
        .rby-meas > summary:focus-visible { outline: 2px solid var(--color-fg); outline-offset: 2px; border-radius: 4px; }
        .rby-meas > p { margin: 0 0 4px; color: var(--color-text-secondary); }
        .rby-meas { display: block; }
        .rby-tablewrap { max-height: 264px; overflow-y: auto; margin: 10px 0 4px; border: 1px solid var(--hairline); border-radius: 10px; }
        .rby-table { width: 100%; border-collapse: collapse; font-size: 12.5px; font-variant-numeric: tabular-nums; }
        .rby-table th, .rby-table td { padding: 7px 12px; text-align: right; border-top: 1px solid var(--hairline); font-weight: 400; color: var(--color-text-secondary); white-space: nowrap; }
        .rby-table thead th { position: sticky; top: 0; border-top: 0; background: var(--color-bg-elevated, var(--color-bg)); color: var(--color-text-muted); box-shadow: 0 1px 0 var(--hairline); }
        .rby-table th:first-child { text-align: left; color: var(--color-fg); }
        .rby-table td { font-family: var(--font-mono), monospace; }
        .rby-table td.is-good { color: var(--color-up); }
        .rby-table td.is-bad { color: var(--color-down-text, var(--color-down)); }
        @media (max-width: 640px) { .rby-compact { margin-inline: -6px; } .rby-compact figcaption, .rby-compact .rby-legend { margin-inline: 6px; } }
      `;
  const chart = (
    <>
        <div style={{ height: compact ? 220 : 240 }} role="img" aria-label={summary}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 6, right: compact ? 72 : 70, left: 0, bottom: 2 }}>
              <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
              <XAxis
                dataKey="year"
                tick={{ fontSize: 11.5, fill: 'var(--chart-tick)', fontFamily: 'var(--font-sans), sans-serif' }}
                axisLine={false} tickLine={false} minTickGap={36}
              />
              <YAxis
                tickFormatter={(v: number) => `${v > 0 ? '+' : ''}${v}%`}
                tick={{ fontSize: 11.5, fill: 'var(--chart-tick)', fontFamily: 'var(--font-sans), sans-serif' }}
                axisLine={false} tickLine={false} width={48}
              />
              <ReferenceLine y={0} stroke="var(--chart-ref)" strokeDasharray="4 4" />
              <Tooltip
                cursor={{ stroke: 'var(--chart-cursor)', strokeWidth: 1 }}
                content={({ active, payload, label }) => {
                  if (!active || !payload?.length) return null;
                  const d = payload[0].payload as { flaggedMedianPct: number; unflaggedMedianPct: number; nFlagged: number };
                  return (
                    <div style={{ background: 'var(--color-bg-elevated)', border: '1px solid var(--color-border)', borderRadius: 10, padding: '10px 14px', fontFamily: 'var(--font-sans), sans-serif' }}>
                      <div style={{ fontSize: 12.5, color: 'var(--color-text-muted)', marginBottom: 5 }}>{label} · {d.nFlagged} flagged lots</div>
                      {/* signed formatter — a down year must print "−12%", never "+-12%" */}
                      <div style={{ fontSize: 13.5, color: 'var(--color-up)', fontWeight: 600 }}>flagged {fmtSignedPct(d.flaggedMedianPct)}</div>
                      <div style={{ fontSize: 13.5, color: 'var(--color-text-secondary)' }}>unflagged {fmtSignedPct(d.unflaggedMedianPct)}</div>
                    </div>
                  );
                }}
              />
              <Area type="monotone" dataKey="edge" stroke="none" fill="var(--edge-fill, rgba(47, 191, 113, 0.06))" isAnimationActive={false} activeDot={false} />
              <Line type="monotone" dataKey="unflaggedMedianPct" stroke="var(--chart-line-2)" strokeWidth={1.5} dot={false} isAnimationActive={false}
                label={(p: { index?: number; x?: number; y?: number }) => (p.index === data.length - 1 && p.x != null && p.y != null ? (
                  <text x={p.x + 8} y={p.y + 3} fontSize={11.5} fontFamily="var(--font-sans), sans-serif" fill="var(--chart-line-2)">unflagged</text>
                ) : <g />)} />
              <Line type="monotone" dataKey="flaggedMedianPct" stroke="var(--color-up)" strokeWidth={1.75} dot={false} isAnimationActive={false}
                label={(p: { index?: number; x?: number; y?: number }) => (p.index === data.length - 1 && p.x != null && p.y != null ? (
                  <text x={p.x + 8} y={p.y + 3} fontSize={11.5} fontFamily="var(--font-sans), sans-serif" fontWeight={600} fill="var(--color-up)">flagged</text>
                ) : <g />)} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <div className="rby-legend">
          <span><i style={{ background: 'var(--color-up)' }} />flagged</span>
          <span><i style={{ background: 'var(--chart-line-2)' }} />unflagged</span>
          <span>the shaded band is the edge</span>
        </div>
    </>
  );
  if (compact) {
    return (
      <figure className="rby-compact">
        <style dangerouslySetInnerHTML={{ __html: css }} />
        {chart}
        <figcaption>
          Median result against the estimate, all-in, by hammer year. Flagged beat unflagged
          in {raw.length - lostYears.length} of {raw.length} years{lostYears.length ? ` (not ${lostYears.join(', ')})` : ''}.
          {/* the chart's own basis, opened in place (it used to sit in a hover title a phone never shows) */}
          <details className="rby-meas">
            <summary>How this is measured</summary>
            <p>
              Every flag that sold, at every house: n = {nAll.toLocaleString()}
              {nAll !== headN ? <> (a wider set than the headline record, n = {headN.toLocaleString()}, which counts only houses that also publish what did not sell)</> : null}.
              The whole history is replayed weekly{last?.year ? `, through ${last.year}` : ''}.
            </p>
            {table}
          </details>
        </figcaption>
      </figure>
    );
  }

  return (
    <section className="rail ray-enter rby">
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <div className="rby-head">
        <h3 className="lx-h3">The record, year by year</h3>
        <p>
          Median result against the estimate midpoint, all-in, by hammer year. Flagged lots beat unflagged lots
          in {raw.length - lostYears.length} of {raw.length} years{lostYears.length ? ` (not ${lostYears.join(', ')})` : ''}.
          Every flag that sold, at every house: n = {nAll.toLocaleString()}
          {nAll !== headN ? <> (a wider set than the headline record, n = {headN.toLocaleString()})</> : null}.
        </p>
      </div>
      <div className="glass glass-quiet rby-card">
        {chart}
        <FigCap>
          Median realized price vs estimate midpoint, flagged against unflagged lots, by hammer year. New closes are
          added nightly and the whole history is replayed weekly; {last?.year ? `through ${last.year}` : 'full history'}, all-in (the buyer&rsquo;s premium included).
        </FigCap>
        <details className="rby-meas" style={{ fontSize: 12.5 }}>
          <summary>The years as a table</summary>
          {table}
        </details>
      </div>
    </section>
  );
}
