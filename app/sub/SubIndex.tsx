'use client';

/**
 * SubIndex — /sub with no dossier named: the index of every tracked
 * sub-market, grouped by top-level category (the vertical) and then by the
 * taxonomy parent (a watch maker's model families, a sport's kinds, art by
 * kind…). Rows are market.json's drills — the same honesty ladder as every
 * sub-market surface: CI'd index / measured demand / plain descriptive facts;
 * green-red ONLY on real deltas, mono ONLY on % figures.
 *
 * (Nov 30) One ledger per market with FIXED, labelled columns — Index · vs
 * estimate · Typical — instead of one coloured column that carried four
 * different measures as if they compared. A market switch under the dek
 * narrows the page to one market (it ran twelve phone screens with no way in).
 */
import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import ArtistNav from '../components/ArtistNav';
import { Colophon } from '../components/Terminal';
import { groupDrillsByParent } from '../components/SubMarketDirectory';
import { ReadCols, ReadColsHead } from '../components/entity/modules';
import { useRayData } from '../hooks/useRayData';
import { useSavedLots } from '../hooks/useSavedLots';
import { ARTIST_LABEL, MARKETS } from '../constants';
import { subCatLabel } from '../lib/subcat-labels';
import type { DrillRow } from '../lib/submarkets';
import { formatDate, getUpcomingCounts } from '../utils';
import '../northstar-pages.css';

/** a group's printed name: a proper name, never a raw lowercase slug ("cartier") */
const properName = (t: string): string => {
  if (ARTIST_LABEL[t]) return ARTIST_LABEL[t];
  const l = subCatLabel(t);
  const out = l && l !== t ? l : t.replace(/-/g, ' ');
  return out === out.toLowerCase() ? out.replace(/(^|\s)\S/g, c => c.toUpperCase()) : out;
};
/** the row's own name inside its group (the group already names the maker / kind) */
const rowName = (r: DrillRow, group: string): string => {
  const part = r.slug.split(':')[1];
  const own = part ? subCatLabel(part) : '';
  const base = own && own !== part ? own : r.label;
  // "Submariner · Rolex" under the Rolex group prints "Submariner"
  const tail = ` · ${group}`.toLowerCase();
  const cut = base.toLowerCase().endsWith(tail) ? base.slice(0, base.length - tail.length).trim() : base;
  return cut || base;
};

export default function SubIndex() {
  const { market, allLots, lastCrawl, totalLots } = useRayData();
  const { savedIds } = useSavedLots();
  const upcomingCounts = useMemo(() => getUpcomingCounts(allLots), [allLots]);

  useEffect(() => {
    const prev = document.title;
    document.title = 'Sub-markets — lectr';
    return () => { document.title = prev; };
  }, []);

  // one section per live vertical, in MARKETS order; inside, wells by parent
  const sections = useMemo(() => {
    const drills = market?.drills as Record<string, DrillRow[]> | undefined;
    if (!drills) return [];
    return MARKETS
      .filter(m => m.key !== 'all' && drills[m.key]?.length)
      .map(m => {
        const rows = drills[m.key];
        return {
          key: m.key,
          label: m.label,
          tagline: m.tagline,
          lots: rows.reduce((s, r) => s + r.lots, 0),
          wells: groupDrillsByParent(rows),
        };
      });
  }, [market]);
  const total = sections.reduce((s, v) => s + v.wells.reduce((t, w) => t + w.rows.length, 0), 0);
  // the market switch: every market, or one
  const [only, setOnly] = useState<string>('all');
  const shown = only === 'all' ? sections : sections.filter(s => s.key === only);

  const nav = <ArtistNav activeSlug="analytics" savedCount={savedIds.length} upcomingCounts={upcomingCounts} lastCrawl={lastCrawl ? formatDate(lastCrawl) : undefined} />;

  return (
    <div className="terminal-shell">
      {nav}
      <div className="rail nsp-doss" style={{ minHeight: market === null ? '100dvh' : undefined }}>
        <div className="nsp-kicker-row">
          <span className="ns-kicker">The taxonomy · every tracked split</span>
        </div>
        <h1 className="nsp-h1">Sub-markets</h1>
        <p className="nsp-dek">
          Cards by era and sport, watch model families, art and design kinds, the culture and science collections,
          each read at the strength its data supports: a verified index move, measured demand against the estimate,
          or the plain typical price. Where a split can&rsquo;t clear its evidence gate, it isn&rsquo;t here.
        </p>

        {sections.length > 1 && (
          <div className="nsp-switch" role="group" aria-label="Which market">
            <button type="button" className="lx-chip" aria-pressed={only === 'all'} onClick={() => setOnly('all')}>
              Every market <i>{total.toLocaleString('en-US')}</i>
            </button>
            {sections.map(sec => (
              <button key={sec.key} type="button" className="lx-chip" aria-pressed={only === sec.key} onClick={() => setOnly(sec.key)}>
                {sec.label} <i>{sec.wells.reduce((t, w) => t + w.rows.length, 0).toLocaleString('en-US')}</i>
              </button>
            ))}
          </div>
        )}

        {market === null ? (
          <p className="nsp-note" style={{ marginTop: 28 }}>Loading the sub-market book&hellip;</p>
        ) : sections.length === 0 ? (
          <p className="nsp-note" style={{ marginTop: 28 }}>No tracked sub-markets in this book yet.</p>
        ) : shown.map(sec => (
          <section key={sec.key} id={`sub-${sec.key}`} className="nsp-section ns-plate" aria-label={`${sec.label} sub-markets`}>
            <div className="nsp-shead">
              <div>
                <span className="ns-kicker">{sec.tagline.charAt(0).toUpperCase() + sec.tagline.slice(1)}</span>
                <h2 className="nsp-h2">
                  <Link href={`/analytics/${sec.key}`}>{sec.label}</Link>
                </h2>
              </div>
              <span className="nsp-shctx">
                {sec.wells.reduce((t, w) => t + w.rows.length, 0)} tracked · {sec.lots.toLocaleString()} lots
              </span>
            </div>
            <ReadColsHead first="Sub-market" />
            {sec.wells.map(w => {
              const group = properName(w.title);
              return (
                <div key={w.title}>
                  {sec.wells.length > 1 ? <h3 className="nsp-group">{group}</h3> : null}
                  <div className="nsp-ledger" style={{ marginTop: 0 }}>
                    {w.rows.map(r => (
                      <Link key={r.slug} href={`/sub/${r.slug.replace(':', '/')}`} className="ns-ledger-row nsp-cols" style={{ textDecoration: 'none', color: 'inherit' }}>
                        <span className="nsp-lk">
                          <span className="t">{rowName(r, group)}</span>
                          <span className="nsp-lsub">{r.lots.toLocaleString()} lots</span>
                        </span>
                        <ReadCols r={r} />
                      </Link>
                    ))}
                  </div>
                </div>
              );
            })}
          </section>
        ))}

        <div className="nsp-links">
          <Link href="/analytics" className="lx-pill">The research desk</Link>
          <Link href="/makers" className="lx-pill">The taxonomy on Makers</Link>
        </div>
      </div>
      <Colophon lotCount={totalLots || allLots.length} record={null} />
    </div>
  );
}
