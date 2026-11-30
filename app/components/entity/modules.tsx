'use client';
/**
 * The entity page's sections below the live book (makers overhaul P2,
 * Oct 10 2026): the kind module (§3), the ONE yearly line (§4), the results
 * (§5) and the context ledger (§6). Every figure comes from the entity's
 * detail bucket (pages/entity-<bb>.json — the same entityFigures pass as the
 * /makers row), every median prints with its n, every split speaks the live
 * chips' words (taxonomy lens labels, app/lib/facets keys).
 *
 * Grammar: the north-star dossier set (app/northstar-pages.css — nsp-section,
 * ns-plate, nsp-shead, nsp-ledger / ns-ledger-row, the lectr-lot-comp rows),
 * on the shared system's type and controls (app/lectr-system.css).
 * Nothing here declares a new style.
 */
import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import type { EntityDetail, EntityResultRow, EntityKind } from '../../lib/entity/model';
import { ladderNote } from '../../lib/entity/facets';
import type { MarketData, SubMarketRead } from '../../hooks/useRayData';
import { useRefs, refsForMaker } from '../../hooks/useRefs';
import { encodeRefPath } from '../../ref/ref-path';
import { closeCut, formatDate, formatPrice, httpsImg, isShouting, sizedImg, refLabel, tidyTitle, unshoutTitle } from '../../utils';
import PlateImg from '../PlateImg';
import { signedPct, dirOf } from '../SubMarketDirectory';
import type { Market } from '../../constants';
import { shortLens, drillSlugOf } from '../../lib/entity/lens';
import { useMediaQuery } from '../../preview/terminal/hooks';
import { useLotLinks } from '../../lib/lot-resolve';
import { usesLogScale } from './DossierChart';
export { shortLens, drillSlugOf };

const DossierChart = dynamic(() => import('./DossierChart'), { ssr: false, loading: () => <div style={{ height: 244 }} aria-hidden /> });

type Cat = EntityDetail['cats'][number];

/* ── shared bits ───────────────────────────────────────────────────── */

function SectionHead({ kicker, title, ctx }: { kicker: string; title: React.ReactNode; ctx?: React.ReactNode }) {
  return (
    <div className="nsp-shead">
      <div>
        <span className="ns-kicker">{kicker}</span>
        <h2 className="nsp-h2">{title}</h2>
      </div>
      {ctx ? <span className="nsp-shctx">{ctx}</span> : null}
    </div>
  );
}

/** one median cell — the figure with its n, or why there is none */
function MedCell({ med, n, matched, days }: { med: number | null; n: number; matched?: boolean; days?: number }) {
  // (r8) a matched grade rung: its n is the cards priced at that grade AND another
  // (W17) each cell names its window — a matched rung reads the ladder's
  // years (LADDER_DAYS), a plain cell the past 12 months — beside a row
  // count that is all-time
  if (matched) {
    const yrs = days ? Math.round(days / 365) : null;
    const win = yrs ? `, ${yrs === 1 ? 'past year' : `past ${yrs} yrs`}` : '';
    return (
      <span className="nsp-lval">
        {med != null
          ? <><span className="nsp-lsub" style={{ marginLeft: 0 }}>{n.toLocaleString()} {n === 1 ? 'card' : 'cards'}{win}</span><span className="nsp-lv">{formatPrice(med)}</span></>
          : <span className="nsp-lsub" style={{ marginLeft: 0 }}>{n ? `${n} matched ${n === 1 ? 'card' : 'cards'}${win}, too few to price` : 'no card matched'}</span>}
      </span>
    );
  }
  return (
    <span className="nsp-lval">
      {med != null
        ? <><span className="nsp-lsub" style={{ marginLeft: 0 }}>n={n.toLocaleString()} in 12 mo</span><span className="nsp-lv">{formatPrice(med)}</span></>
        : <span className="nsp-lsub" style={{ marginLeft: 0 }}>{n ? `${n} in 12 mo, too few to typify` : 'none in 12 mo'}</span>}
    </span>
  );
}

/** a long ledger shows its first CAP rows and a "Show all N" line (round 7:
 *  the page scans first — nothing is dropped, one tap opens the rest). A
 *  ledger only CAP + 1 long shows whole: a toggle for one row costs more
 *  than the row. */
const CAP = 5;
/** (r8, QA3 E1) a phone scrolls every row: its ledgers open on 3, the
 *  results on 3, the context on 2 — each with the same one-tap Show all */
const PHONE_CAP = 3;
const PHONE_Q = '(max-width: 640px)';
/** the ledger cap at this width (SSR + first paint: the desktop cap) */
function useCap(): number { return useMediaQuery(PHONE_Q) ? PHONE_CAP : CAP; }
function capRows<T>(rows: T[], open: boolean, cap = CAP): T[] {
  return open || rows.length <= cap + 1 ? rows : rows.slice(0, cap);
}
function ShowAll({ total, open, onToggle, noun, cap = CAP }: { total: number; open: boolean; onToggle: () => void; noun: string; cap?: number }) {
  if (total <= cap + 1) return null;
  return (
    <button type="button" className="nsp-more" aria-expanded={open} onClick={onToggle}
      style={{ display: 'block', background: 'none', border: 0, padding: 0, cursor: 'pointer' }}>
      {open ? (noun ? `Show fewer ${noun}` : 'Show fewer') : `Show all ${total.toLocaleString()}${noun ? ` ${noun}` : ''}`}
    </button>
  );
}

/* ── §3 THE KIND MODULE ────────────────────────────────────────────── */

/** a split row under this many sales all-time, with no 12-month median, folds into the note */
const FOLD_N = 100;

export interface SplitRow { key: string; label: string; n: number; med: number | null; n12: number; href?: string | null; live?: number; matched?: boolean; days?: number }

/** a split ledger: one row per lens / facet — sales all-time, the trailing
 *  year's median with its n, and the live lots in that cut (a tap narrows the
 *  live book above to them) */
function SplitLedger({ rows, onLive, noun = '' }: { rows: SplitRow[]; onLive?: (key: string) => void; noun?: string }) {
  const [open, setOpen] = useState(false);
  const cap = useCap();
  return (
    <>
    <div className="nsp-ledger">
      {capRows(rows, open, cap).map(r => (
        <div key={r.key} className="ns-ledger-row">
          <span className="nsp-lk">
            {r.href ? <Link href={r.href} className="t" style={{ textDecoration: 'none' }}>{r.label}</Link> : <span className="t">{r.label}</span>}
            <span className="nsp-lsub">{r.n.toLocaleString()} {r.n === 1 ? 'sale' : 'sales'} all-time</span>
            {r.live && onLive ? (
              <button type="button" className="nsp-more" onClick={() => onLive(r.key)}
                style={{ marginLeft: 10, marginTop: 0, background: 'none', border: 0, padding: 0, cursor: 'pointer' }}>
                {r.live} live &rsaquo;
              </button>
            ) : null}
          </span>
          <MedCell med={r.med} n={r.n12} matched={r.matched} days={r.days} />
        </div>
      ))}
    </div>
    <ShowAll total={rows.length} open={open} onToggle={() => setOpen(o => !o)} noun={noun} cap={cap} />
    </>
  );
}

const MODULE_HEAD: Record<string, { kicker: string; title: string; noun: string }> = {
  art: { kicker: 'By medium', title: 'What sells, medium by medium', noun: 'media' },
  design: { kicker: 'By form', title: 'What sells, form by form', noun: 'forms' },
  player: { kicker: 'By category', title: 'Cards and the physical record', noun: 'categories' },
  pokemon: { kicker: 'By era', title: 'Era, grade and language', noun: 'eras' },
  set: { kicker: 'By era', title: 'What sells from the set', noun: 'eras' },
  mission: { kicker: 'By object', title: 'What sells from the mission', noun: 'kinds' },
  subject: { kicker: 'By object', title: 'What kind of object sells', noun: 'kinds' },
};

export function KindModule({ id, kind, subKind, market, slug, label, detail, marketData, liveByLens, onLive, sportKey }: {
  id: string; kind: EntityKind; subKind: string | null; market: Market; slug: string | null; label: string;
  detail: EntityDetail; marketData: MarketData | null;
  /** live lots per clean `cat:sub` (the live book's own pool) */
  liveByLens: Map<string, number>;
  onLive: (lensKey: string) => void;
  sportKey: string | null;
}) {
  if (kind === 'sub') return null;
  if (market === 'watches' && slug) return <WatchModule slug={slug} label={label} marketData={marketData} />;
  const head = MODULE_HEAD[market === 'art' || market === 'design' ? market : kind === 'player' ? 'player'
    : subKind === 'pokemon' ? 'pokemon' : kind === 'set' ? 'set' : subKind === 'mission' ? 'mission' : 'subject'];
  const drills = drillIndex(marketData);
  const rows: SplitRow[] = detail.cats.map((c: Cat) => {
    const slugD = drillSlugOf(c.key, sportKey);
    return {
      key: c.key, label: shortLens(c.key, c.label), n: c.n, med: c.med12m, n12: c.med12mN,
      href: slugD && drills.has(slugD) ? `/sub/${slugD.replace(':', '/')}` : null,
      live: liveByLens.get(c.key) || 0,
    };
  });
  const facets = detail.facets || [];
  if (rows.length < 2 && !facets.length) return null;
  // a cut with no printable median and under FOLD_N sales all-time folds into
  // one line under the ledger — named, with its n, never dropped
  const shown = rows.filter(r => r.med != null || r.n >= FOLD_N || r.live);
  const folded = rows.filter(r => !shown.includes(r));
  return (
    <section className="nsp-section ns-plate" aria-label={head.kicker}>
      <SectionHead kicker={head.kicker} title={head.title} ctx="sales all-time · median of the past 12 months, n beside it" />
      {rows.length >= 2 && <SplitLedger rows={shown} onLive={onLive} noun={head.noun} />}
      {rows.length >= 2 && folded.length > 0 && (
        <p className="nsp-note">Also {folded.map(r => `${r.label} (${r.n.toLocaleString()} ${r.n === 1 ? 'sale' : 'sales'})`).join(', ')} — too few in the past 12 months to typify.</p>
      )}
      {facets.map((g, i) => (
        <div key={g.key} style={{ marginTop: rows.length >= 2 || i > 0 ? 24 : 0 }}>
          {rows.length >= 2 || i > 0 || g.label !== head.kicker ? (
            <span className="nsp-sub-kicker" style={{ marginTop: 0 }} title={g.basis === 'matched' ? ladderNote(g) : undefined}>
              {g.label}{g.scope ? ` · ${shortLens(g.scope, detail.cats.find(c => c.key === g.scope)?.label || g.scope)} only` : ''}{g.basis === 'matched' ? ' · same cards at each grade' : ''}
            </span>
          ) : null}
          <SplitLedger rows={g.rows.map(r => ({ key: `${g.key}:${r.key}`, label: r.label, n: r.n, med: r.med12m, n12: r.n12, matched: g.basis === 'matched', days: g.days }))} />
          {g.basis === 'matched' ? <p className="nsp-note">{ladderNote(g)}.</p> : null}
        </div>
      ))}
      {id.startsWith('mk:') && market === 'art' ? (
        <p className="nsp-note">Each medium is its own median — a print and a painting never share one. The page&rsquo;s typical sale reads the medium that sold most this year.</p>
      ) : null}
    </section>
  );
}

/* watch brands: model families (one metric type per column), then the true
   references (a reference number, never a family name) into /ref */
function WatchModule({ slug, label, marketData }: { slug: string; label: string; marketData: MarketData | null }) {
  const families = useMemo(() => ((marketData?.drills?.watches || []) as (SubMarketRead & { parent?: string })[])
    .filter(r => r.parent === slug || r.slug.startsWith(`${slug}:`))
    .sort((a, b) => b.lots - a.lots), [marketData, slug]);
  const { refs, failed, retry } = useRefs();
  const rows = useMemo(() => refsForMaker(refs, slug).filter(r => /\d/.test(r.ref)).slice(0, 8), [refs, slug]);
  const [famOpen, setFamOpen] = useState(false);
  const [refOpen, setRefOpen] = useState(false);
  const cap = useCap();
  return (
    <section className="nsp-section ns-plate" aria-label="Model families and references">
      <SectionHead kicker="By family" title={`${label}'s model families`} ctx="one measure per column, blank where a family has none · typical = median of the past 12 months" />
      {families.length ? (
        <>
          <ReadColsHead first="Family" />
          <div className="nsp-ledger">
            {capRows(families, famOpen, cap).map(r => (
              <Link key={r.slug} href={`/sub/${r.slug.replace(':', '/')}`} className="ns-ledger-row nsp-cols" style={{ textDecoration: 'none', color: 'inherit' }}>
                <span className="nsp-lk">
                  <span className="t">{r.label.replace(new RegExp(`\\s*·?\\s*${label}$`), '')}</span>
                  <span className="nsp-lsub">{r.lots.toLocaleString()} lots</span>
                </span>
                <ReadCols r={r} />
              </Link>
            ))}
          </div>
        </>
      ) : <p className="nsp-note">No model family is tracked for {label} yet.</p>}
      <ShowAll total={families.length} open={famOpen} onToggle={() => setFamOpen(o => !o)} noun="families" cap={cap} />
      <div>
        <span className="nsp-sub-kicker">References</span>
        {failed ? (
          <p className="nsp-note">The reference book didn&rsquo;t load. <button type="button" className="nsp-more" onClick={retry} style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }}>Try again</button></p>
        ) : refs === null ? (
          <p className="nsp-note">Loading the reference book&hellip;</p>
        ) : rows.length ? (
          <div className="nsp-ledger">
            {capRows(rows, refOpen, cap).map(r => (
              <Link key={r.key} href={`/ref/${slug}/${encodeRefPath(r.ref)}`} className="ns-ledger-row" style={{ textDecoration: 'none', color: 'inherit' }}>
                <span className="nsp-lk">
                  <span className="t">{refLabel(r.ref)}</span>
                  <span className="nsp-lsub">{r.line ? `${refLabel(r.line)} · ` : ''}{r.n.toLocaleString()} sales · {r.houses.length} {r.houses.length === 1 ? 'house' : 'houses'}</span>
                </span>
                <span className="nsp-lval">
                  <span className="nsp-lsub" style={{ marginLeft: 0 }}>median, all sales</span>
                  <span className="nsp-lv">{formatPrice(r.medianUsd)}</span>
                </span>
              </Link>
            ))}
          </div>
        ) : <p className="nsp-note">No reference with a number on it has enough sales yet.</p>}
        {rows.length ? <ShowAll total={rows.length} open={refOpen} onToggle={() => setRefOpen(o => !o)} noun="references" cap={cap} /> : null}
      </div>
    </section>
  );
}

/** A drill row's reads as three FIXED columns — Index · vs estimate · Typical —
 *  one measure per column, blank where the row has none. A verified index move
 *  and measured demand are signed and judged (green up, red down); a typical
 *  price is a level and stays ink. On a phone each figure carries its label. */
export function ReadCols({ r }: { r: SubMarketRead }) {
  const idx = r.readType === 'index' && r.index ? r.index : null;
  const dem = r.readType === 'demand' && r.demandNow != null ? r.demandNow : null;
  return (
    <>
      <span className={`c pct ${idx ? dirOf(idx.changePct) ?? '' : ''}`}
        title={idx ? `verified index, ${idx.horizon}, 95% interval [${idx.ciLoPct.toFixed(0)}%, ${idx.ciHiPct.toFixed(0)}%]` : undefined}>
        {idx ? <>{signedPct(idx.changePct)}<small>index, {idx.horizon}</small></> : null}
      </span>
      <span className={`c pct ${dem != null ? dirOf(dem) ?? '' : ''}`}>
        {dem != null ? <>{signedPct(dem)}<small>vs estimate</small></> : null}
      </span>
      <span className="c">
        {r.typicalUsd != null ? <>{formatPrice(r.typicalUsd)}<small>typical</small></> : null}
      </span>
    </>
  );
}
/** the column heads those three sit under (hidden on a phone, where each figure is labelled) */
export function ReadColsHead({ first }: { first: string }) {
  return (
    <div className="nsp-cols nsp-cols-head" aria-hidden>
      <span>{first}</span>
      <span className="c" title="A verified index move over its horizon: published only when the 95% interval clears the sign">Index</span>
      <span className="c" title="Median realized price over the house estimate, trailing year">vs estimate</span>
      <span className="c" title="Median sale, past 12 months">Typical</span>
    </div>
  );
}

/* ── §4 THE ONE YEARLY LINE ────────────────────────────────────────── */

type Year = EntityDetail['yearly'][number];

export function YearlyLine({ detail, name, defaultLens }: { detail: EntityDetail; name: string; defaultLens: string | null }) {
  // the lenses worth a line of their own (≥3 years with a printable median)
  const lenses = useMemo(() => (detail.lensSplit || [])
    .filter(l => l.n >= LENS_PILL_N && l.yearly.filter(y => y.med != null && !y.partial).length >= 3)
    .map(l => ({ key: l.key, label: l.label, yearly: l.yearly, n: l.n })), [detail]);
  const initial = defaultLens && lenses.some(l => l.key === defaultLens) ? defaultLens : 'all';
  const [lens, setLens] = useState<string>(initial);
  const cur = lenses.find(l => l.key === lens);
  const yearly: Year[] = cur ? cur.yearly : detail.yearly;
  const lensLabel = cur ? shortLens(cur.key, cur.label) : 'every sale';

  const { points, axis, partial } = useMemo(() => {
    const done = yearly.filter(y => !y.partial);
    const drawn = done.filter(y => y.med != null);
    if (!drawn.length) return { points: [], axis: [], partial: yearly.find(y => y.partial) ?? null };
    const lo = drawn[0].y, hi = drawn[drawn.length - 1].y;
    const axis: string[] = [];
    for (let y = lo; y <= hi; y++) axis.push(String(y));
    return {
      points: drawn.map(y => ({ period: String(y.y), value: y.med!, n: y.n })),
      axis,
      partial: yearly.find(y => y.partial) ?? null,
    };
  }, [yearly]);
  const gaps = axis.length - points.length;

  if (points.length < 3 && lenses.length === 0) return null;
  const sales = points.reduce((t, p) => t + p.n, 0);
  const log = usesLogScale(points);
  return (
    <section className="nsp-section ns-plate" aria-label="Yearly median">
      <SectionHead
        kicker="The line"
        title={points.length ? `Yearly median, ${axis[0]}–${axis[axis.length - 1]}` : 'Yearly median'}
        ctx={`${lensLabel} · a year needs 5+ sales · gaps left open`}
      />
      {lenses.length > 1 && (
        <div className="nsp-pills" role="group" aria-label="Which sales the line reads">
          <button type="button" className="ray-toolbar-pill" data-active={lens === 'all'} aria-pressed={lens === 'all'} onClick={() => setLens('all')}>Every sale</button>
          {lenses.map(l => (
            <button key={l.key} type="button" className="ray-toolbar-pill" data-active={lens === l.key} aria-pressed={lens === l.key} onClick={() => setLens(l.key)}>
              {shortLens(l.key, l.label)}
            </button>
          ))}
        </div>
      )}
      {points.length >= 2 ? (
        <figure className="lx-figure nsp-figure">
          <div className="lx-figure-head">
            <p>
              The median price of what sold each year{cur ? ` (${lensLabel.toLowerCase()} only)` : ''}: {sales.toLocaleString()} {sales === 1 ? 'sale' : 'sales'} over {points.length} years, one dot a year.
              {log ? ' Log scale: each step up the axis is the same multiple, so a quiet year stays readable beside a record one.' : ''}
            </p>
          </div>
          <DossierChart points={points} periods={axis} unit="money" height={220} label={`${name}, yearly median, ${lensLabel}`} />
          <figcaption className="lx-figure-cap">
            A level that moves with the mix of what came up, not an appreciation rate.
            {gaps > 0 ? ` ${gaps} ${gaps === 1 ? 'year' : 'years'} inside the span had fewer than five sales and ${gaps === 1 ? 'is' : 'are'} left as a gap.` : ''}
            {partial ? ` ${partial.y} so far: ${partial.med != null ? `${formatPrice(partial.med)} over ` : ''}${partial.n.toLocaleString()} ${partial.n === 1 ? 'sale' : 'sales'} — not drawn until the year closes.` : ''}
          </figcaption>
        </figure>
      ) : (
        <p className="nsp-note">
          Too few years with five or more sales to draw a line for this cut.
          {partial ? ` ${partial.y} so far: ${partial.med != null ? `${formatPrice(partial.med)} over ` : ''}${partial.n.toLocaleString()} ${partial.n === 1 ? 'sale' : 'sales'}.` : ''}
        </p>
      )}
    </section>
  );
}

/* ── §5 RESULTS ────────────────────────────────────────────────────── */

/** a house title set in capitals reads as shouting in a list: cased like the rest */
const rowTitle = (raw: string | null | undefined): string => {
  const t = tidyTitle(raw);
  return isShouting(t) ? unshoutTitle(t) : t;
};
const titleKey = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '');
/** One sale, one row: two houses' feeds (or one feed twice) can file the same
 *  hammer under a bare title and a "Maker (b. 1974) Title" one. Same price,
 *  same house, same day and one title inside the other is the same sale; the
 *  row with the photo (else the first) stays. */
export function dedupeSales(rows: EntityResultRow[]): EntityResultRow[] {
  const out: EntityResultRow[] = [];
  for (const r of rows) {
    const k = titleKey(tidyTitle(r.t));
    const at = out.findIndex(o => {
      if (o.id && o.id === r.id) return true;
      if (o.p !== r.p || o.h !== r.h || o.d !== r.d) return false;
      const ok = titleKey(tidyTitle(o.t));
      return !k || !ok || k.includes(ok) || ok.includes(k);
    });
    if (at < 0) out.push(r);
    else if (!out[at].img && r.img) out[at] = r;
  }
  return out;
}

/** `href`: the lot id to open (its alias when the table keys it so), null =
 *  no lot page answers for it (r8 lot-resolve) — the row prints unlinked.
 *  `initial`: the page's own name, for the well of a row with no photo (the
 *  title's first character read as a rank: "4", "K", "R") */
function ResultRow({ row, href, initial }: { row: EntityResultRow; href: string | null; initial: string }) {
  const t = rowTitle(row.t);
  const title = t.length >= 119 ? closeCut(t, 119) : t;
  const img = httpsImg(row.img);
  const body = (
    <>
      <span className="lectr-lot-comp-thumb" aria-hidden>
        <span>{initial}</span>
        {img && <PlateImg src={sizedImg(img, 160)} alt="" loading="lazy" referrerPolicy="no-referrer" />}
      </span>
      <span className="lectr-lot-comp-t">
        <span className="lectr-lot-comp-title" style={{ display: 'block' }}>{title}</span>
        <span className="lectr-lot-comp-meta" style={{ display: 'block' }}>
          {[row.cat, row.h, formatDate(row.d, { month: 'short', year: 'numeric' })].filter(Boolean).join(' · ')}
        </span>
      </span>
      <span className="lectr-lot-comp-p">{formatPrice(row.p)}</span>
    </>
  );
  return row.id && href
    ? <Link href={`/lot?id=${encodeURIComponent(href)}`} className="lectr-lot-comp">{body}</Link>
    : <span className="lectr-lot-comp" style={{ cursor: 'default' }}>{body}</span>;
}

const RESULT_ROWS = 6;
/** the rows a results view opens with; the rest of its RESULT_ROWS one tap away */
const RESULT_FIRST = 4;
const LENS_PILL_N = 100;

export function Results({ detail, sold, name, onEvery }: { detail: EntityDetail; sold: number | null; name: string; onEvery?: (() => void) | null }) {
  // a lens earns its own "Top" pill with real depth (≥ LENS_PILL_N sales), three at most
  const lenses = (detail.lensSplit || []).filter(l => l.top.length > 0 && l.n >= LENS_PILL_N).slice(0, 3);
  const [view, setView] = useState<string>('recent');
  const [open, setOpen] = useState(false);
  const first = useMediaQuery(PHONE_Q) ? PHONE_CAP : RESULT_FIRST;
  const rows = useMemo(
    () => dedupeSales(view === 'recent' ? detail.recent : view === 'top' ? detail.top : (lenses.find(l => l.key === view)?.top || [])).slice(0, RESULT_ROWS),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [detail, view],
  );
  const linkOf = useLotLinks(rows);
  if (!detail.recent.length && !detail.top.length) return null;
  const sorted = view === 'recent'
    ? rows.slice().sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : b.p - a.p))
    : rows.slice().sort((a, b) => b.p - a.p || (a.d < b.d ? 1 : -1));
  const initial = (name || '?').trim().charAt(0).toUpperCase();
  return (
    <section id="results" className="nsp-section ns-plate" aria-label="Results">
      <SectionHead
        kicker="Results"
        title={view === 'recent' ? 'Latest sales' : view === 'top' ? 'Top results' : `Top results, ${shortLens(view, lenses.find(l => l.key === view)?.label || '').toLowerCase()}`}
        ctx="realized, buyer’s premium included"
      />
      <div className="nsp-pills" role="group" aria-label="Which results">
        <button type="button" className="ray-toolbar-pill" data-active={view === 'recent'} aria-pressed={view === 'recent'} onClick={() => setView('recent')}>Latest</button>
        <button type="button" className="ray-toolbar-pill" data-active={view === 'top'} aria-pressed={view === 'top'} onClick={() => setView('top')}>Top</button>
        {lenses.length > 1 && lenses.map(l => (
          <button key={l.key} type="button" className="ray-toolbar-pill" data-active={view === l.key} aria-pressed={view === l.key} onClick={() => setView(l.key)}>
            Top · {shortLens(l.key, l.label)}
          </button>
        ))}
      </div>
      <div className="nsp-rows">
        {(open ? sorted : sorted.slice(0, first)).map((r, i) => <ResultRow key={`${r.id}-${i}`} row={r} href={r.id ? linkOf(r.id) : null} initial={initial} />)}
      </div>
      <div className="nsp-after">
        {!open && sorted.length > first ? (
          <button type="button" className="lx-pill lx-pill--sm" aria-expanded={false} onClick={() => setOpen(true)}>
            Show all {sorted.length} {view === 'recent' ? 'latest sales' : 'top results'}
          </button>
        ) : null}
        {onEvery && sold && sold > sorted.length ? (
          <button type="button" className="lx-pill lx-pill--sm" onClick={onEvery}>
            Every result, {sold.toLocaleString()}
          </button>
        ) : null}
      </div>
    </section>
  );
}

/* ── §6 CONTEXT ────────────────────────────────────────────────────── */

type Drill = SubMarketRead & { parent?: string };

function drillIndex(marketData: MarketData | null): Map<string, Drill> {
  const m = new Map<string, Drill>();
  for (const rows of Object.values(marketData?.drills || {})) for (const r of rows as Drill[]) if (!m.has(r.slug)) m.set(r.slug, r);
  return m;
}

const DOMAIN_DRILL: Record<string, string> = { 'Film & TV': 'culture:hollywood', Music: 'culture:music' };

export function Context({ name, detail, marketData, sportKey, discipline, market }: {
  name: string; detail: EntityDetail | null; marketData: MarketData | null; sportKey: string | null; discipline: string | null; market: Market;
}) {
  const rows = useMemo(() => {
    const idx = drillIndex(marketData);
    const out: Drill[] = [];
    const add = (s: string | null) => { const r = s ? idx.get(s) : null; if (r && !out.includes(r)) out.push(r); };
    if (discipline) add(DOMAIN_DRILL[discipline] ?? null);
    for (const c of detail?.cats || []) add(drillSlugOf(c.key, sportKey));
    if (market === 'tcg') add('tcg:pokemon-cards');
    return out.slice(0, 4);
  }, [marketData, detail, sportKey, discipline, market]);
  // phone: the first 2, the rest one tap away (a 3-row context shows whole)
  const cap = useMediaQuery(PHONE_Q) ? 2 : CAP;
  const [open, setOpen] = useState(false);
  if (!rows.length) return null;
  return (
    <section className="nsp-section ns-plate" aria-label="The markets it trades in">
      <SectionHead kicker="Context" title={`The markets ${name} trades in`} ctx={`sub-market reads across every lot — not ${name}'s own figures`} />
      <ReadColsHead first="Sub-market" />
      <div className="nsp-ledger">
        {capRows(rows, open, cap).map(r => (
          <Link key={r.slug} href={`/sub/${r.slug.replace(':', '/')}`} className="ns-ledger-row nsp-cols" style={{ textDecoration: 'none', color: 'inherit' }}>
            <span className="nsp-lk">
              <span className="t">{r.label}</span>
              <span className="nsp-lsub">{r.lots.toLocaleString()} lots</span>
            </span>
            <ReadCols r={r} />
          </Link>
        ))}
      </div>
      <ShowAll total={rows.length} open={open} onToggle={() => setOpen(o => !o)} noun="markets" cap={cap} />
    </section>
  );
}
