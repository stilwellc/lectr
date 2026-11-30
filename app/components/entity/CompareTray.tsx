'use client';
/**
 * CompareTray — up to four entities of ANY kind side by side (makers overhaul
 * P2): a maker beside a player beside a Pokémon. Docked to the bottom edge as
 * one bar (the picks, then what to do with them); "Side by side" opens ONE
 * table — a column per pick, a row per fact — so the same figure of every pick
 * sits on one line at every width. Each pick keeps its own trend (complete
 * quarters, gaps as gaps — never rebased onto a shared axis, the mix artefact
 * that printed "Basquiat +6926%"). The picks ride the URL (cmp=).
 *
 * The tray measures itself (--mkc-h on <html>): the page reserves exactly that
 * much room under its last row, and the toast clears it (components/Toast).
 */
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { formatPrice } from '../../utils';
import { liveBookHref } from '../../lib/lot-browser';
import { fmtPct, yoyDir, yoyTitle, type Row } from '../../lib/entity/ledger';
import { Spark, sparkReadable, medianTitle, sparkTitle } from './EntityRow';
import { LiveLotRow } from './EntityPanel';
import { yoySign } from './EntityRow';

const NUM_WORD = ['no', 'one', 'two', 'three', 'four'];

export default function CompareTray({ picked, search, onRemove, onClear, onSeeLots, max = 4, picking = false }: {
  /** the picks that resolve, in pick order */
  picked: Row[];
  search: string;
  onRemove: (id: string) => void;
  onClear: () => void;
  /** the lots body scoped to these ids */
  onSeeLots: (ids: string[]) => void;
  /** how many names the tray holds */
  max?: number;
  /** a phone's pick mode is on (the rows carry a + each) */
  picking?: boolean;
}) {
  // collapsed by default: the bar keeps the ledger's rows visible; the table
  // opens on request, capped in height
  const [expanded, setExpanded] = useState(false);
  const open = expanded && picked.length >= 2;
  const root = useRef<HTMLDivElement | null>(null);
  const toggle = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const html = document.documentElement;
    const put = () => html.style.setProperty('--mkc-h', `${Math.round(el.getBoundingClientRect().height)}px`);
    put();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(put) : null;
    ro?.observe(el);
    return () => { ro?.disconnect(); html.style.removeProperty('--mkc-h'); };
  }, []);
  // Escape folds the open table and hands focus back to its button
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setExpanded(false);
      toggle.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const liveTotal = picked.reduce((n, r) => n + r.live, 0);
  const left = Math.max(0, max - picked.length);
  const hint = picked.length === 0 ? `Tap + on up to ${NUM_WORD[max] ?? max} names`
    : picked.length === 1 ? (picking ? 'Tap + on one more name' : 'Add one more name to compare')
    : null;
  const none = (t: string) => <span className="mkc-na">{t}</span>;
  return (
    <div className="mkc" role="region" aria-label="Compare" ref={root} data-open={open || undefined}>
      <div className="rail mkc-bar">
        <span className="mkc-title">Compare <i>{picked.length} of {max}</i></span>
        <span className="mkc-chips">
          {picked.map(r => (
            <span key={r.id} className="mkc-chip">
              <span className="mkc-chip-t">{r.label}</span>
              <button type="button" onClick={() => onRemove(r.id)} aria-label={`Remove ${r.label} from compare`}>
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden><path d="M1.5 1.5l7 7M8.5 1.5l-7 7" /></svg>
              </button>
            </span>
          ))}
          {hint && <span className="mkc-hint">{hint}</span>}
        </span>
        <span className="mkc-acts">
          {picked.length >= 2 && (
            <button type="button" ref={toggle} className="mkc-btn mkc-btn-main" onClick={() => setExpanded(v => !v)} aria-expanded={open}
              title={left > 0 ? `Room for ${NUM_WORD[left] ?? left} more` : undefined}>
              {open ? 'Hide' : 'Side by side'}
            </button>
          )}
          {picked.length > 1 && liveTotal > 0 && (
            <button type="button" className="mkc-btn" onClick={() => onSeeLots(picked.map(r => r.id))}
              aria-label={`See the ${liveTotal.toLocaleString('en-US')} live lots of these names together`}>
              {liveTotal.toLocaleString('en-US')} live {liveTotal === 1 ? 'lot' : 'lots'}
            </button>
          )}
          <button type="button" className="mkc-btn" onClick={onClear}>{picked.length ? 'Clear' : 'Done'}</button>
        </span>
      </div>
      {open && (
        <div className="mkc-body">
          <div className="rail">
          <table className="mkc-table" style={{ '--n': picked.length } as React.CSSProperties}>
            <caption className="sr-only">The picked names, side by side</caption>
            <thead>
              <tr>
                <td />
                {picked.map(r => (
                  <th key={r.id} scope="col">
                    {r.page
                      ? <Link href={liveBookHref(r.page, search, { land: false })} className="mkc-col-name">{r.label}</Link>
                      : <span className="mkc-col-name">{r.label}</span>}
                    {r.tag && <span className="mkc-col-tag">{r.tag}</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="mkc-tr-trend">
                <th scope="row" title="The last 12 complete quarters, each on its own scale">Trend</th>
                {picked.map(r => (
                  <td key={r.id} title={r.spark && sparkReadable(r.spark) ? sparkTitle(r.bundle.s.sparkBasis, r.bundle.s.sparkYoyOff, r.yoy?.basis) : 'Fewer than six readable quarters in a row'}>
                    {r.spark && sparkReadable(r.spark) ? <Spark values={r.spark} w={132} h={34} /> : none('Too thin to draw')}
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row" title="Median sale over the past 12 months">Typical sale</th>
                {picked.map(r => (
                  <td key={r.id} title={medianTitle(r)}>
                    {r.median ? <b>{formatPrice(r.median)}</b> : none('Too few sales')}
                    {r.median && r.medianN ? <i className="mkc-sub">{r.medianN.toLocaleString('en-US')} sales{r.medianScope ? <span className="mkc-scope"> · {r.medianScope}</span> : null}</i> : null}
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row" title="Like for like, printed only where the read is clear enough to stand behind">Year on year</th>
                {picked.map(r => (
                  <td key={r.id} title={yoyTitle(r.yoy)}>
                    {r.yoy ? <span className="mk-trend" data-dir={yoyDir(r.yoy)} data-sign={yoySign(r.yoy)}>{fmtPct(r.yoy.pct)}</span> : none('No clear read')}
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">Live now</th>
                {picked.map(r => (
                  <td key={r.id}>
                    {r.live > 0 ? <b>{r.live.toLocaleString('en-US')}</b> : none('None')}
                    {r.flags > 0 ? <i className="mkc-sub mkc-good">{r.flags.toLocaleString('en-US')} flagged</i> : null}
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row" title="Sales tracked in the last 12 months">Sold in a year</th>
                {picked.map(r => <td key={r.id}>{r.sold12 > 0 ? r.sold12.toLocaleString('en-US') : none('None')}</td>)}
              </tr>
              <tr>
                <th scope="row">Record</th>
                {picked.map(r => <td key={r.id}>{r.record ? formatPrice(r.record.p) : none('None tracked')}</td>)}
              </tr>
              {liveTotal > 0 && (
                <tr className="mkc-tr-lots">
                  <th scope="row">Live lots that matter</th>
                  {picked.map(r => (
                    <td key={r.id}>
                      {r.liveLots.length > 0 ? (
                        <div className="mkc-lots">
                          {r.liveLots.slice(0, 2).map(l => <LiveLotRow key={l.id} l={l} letter={r.label.charAt(0)} kind={r.kind} />)}
                          {r.live > 2 && (
                            <button type="button" className="mkx-live-more" onClick={() => onSeeLots([r.id])}>
                              See all {r.live.toLocaleString('en-US')}
                            </button>
                          )}
                        </div>
                      ) : none('None live')}
                    </td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
          </div>
        </div>
      )}
    </div>
  );
}
