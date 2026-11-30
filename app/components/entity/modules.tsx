'use client';
/**
 * The entity page's sections below the live book (makers overhaul P2,
 * Oct 10 2026): the kind module (§3), the ONE yearly line (§4), the results
 * (§5) and the context ledger (§6). Every figure comes from the entity's
 * detail bucket (pages/entity-<bb>.json — the same entityFigures pass as the
 * /makers row), every median prints with its n, every split speaks the live
 * chips' words (taxonomy lens labels, app/lib/facets keys).
 *
 * Grammar (Nov 30 2026, the dossier's next version): the dz- set in
 * app/northstar-pages.css — a plain section head, tiles (a name, ONE figure,
 * a trend chip, one grey line), photo cells (a sale as its photograph and its
 * price), a chart card, and "How this is measured" for everything a figure's
 * one line cannot hold. The same parts build the watch reference page
 * (components/RefPage) and the sub-market page (app/sub/SubPage).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import type { EntityDetail, EntityResultRow, EntityKind } from '../../lib/entity/model';
import { ladderNote } from '../../lib/entity/facets';
import type { MarketData, SubMarketRead } from '../../hooks/useRayData';
import { useRefs, refsForMaker } from '../../hooks/useRefs';
import { encodeRefPath } from '../../ref/ref-path';
import { closeCut, formatDate, formatPrice, httpsImg, isShouting, sizedImg, refLabel, tidyTitle, unshoutTitle } from '../../utils';
import { signedPct, dirOf } from '../SubMarketDirectory';
import type { Market } from '../../constants';
import { shortLens, drillSlugOf } from '../../lib/entity/lens';
import { useMediaQuery } from '../../preview/terminal/hooks';
import { useLotLinks } from '../../lib/lot-resolve';
import { usesLogScale } from './DossierChart';
import { setTrail } from '../../lib/lot-trail';
export { shortLens, drillSlugOf };

const DossierChart = dynamic(() => import('./DossierChart'), { ssr: false, loading: () => <div className="nsp-plot" aria-hidden /> });

type Cat = EntityDetail['cats'][number];

/* ── shared bits ───────────────────────────────────────────────────── */

/** (Nov 30, the flows) a choice the reader made on this page — the chart's
 *  series, the results tab, an opened "Show all" — kept for the tab session
 *  per address, so Back from a lot or a reference finds the page as it was
 *  left (the scroll is app/lib/use-back-scroll's). Read once at mount: these
 *  sections mount on the client, after their data, never in the build's HTML. */
export function useKept<T extends string | boolean>(slot: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    if (typeof window === 'undefined') return initial;
    try {
      const raw = window.sessionStorage.getItem(keptKey(slot));
      if (raw != null) { const got = JSON.parse(raw) as unknown; if (typeof got === typeof initial) return got as T; }
    } catch { /* private mode: the default */ }
    return initial;
  });
  const set = useCallback((n: T) => {
    setV(n);
    try { window.sessionStorage.setItem(keptKey(slot), JSON.stringify(n)); } catch { /* ignore */ }
  }, [slot]);
  return [v, set];
}
function keptKey(slot: string): string {
  let id = '';
  try { id = new URLSearchParams(window.location.search).get('id') || ''; } catch { /* ignore */ }
  return `dz-kept:${window.location.pathname}${id ? `?${id}` : ''}:${slot}`;
}

/** a section's head: ONE title (a count beside it when it has one) and one grey qualifier */
export function SectionHead({ title, count, ctx }: { title: React.ReactNode; count?: number | null; ctx?: React.ReactNode }) {
  return (
    <div className="dz-shead">
      <h2 className="dz-h2">{title}{count != null ? <i>{count.toLocaleString('en-US')}</i> : null}</h2>
      {ctx ? <span className="dz-shctx">{ctx}</span> : null}
    </div>
  );
}

/** the basis of a figure, one tap away (a phone has no hover for a title attribute) */
export function How({ label = 'How this is measured', bare, children }: { label?: string; bare?: boolean; children: React.ReactNode }) {
  return (
    <details className={`dz-how${bare ? ' is-bare' : ''}`}>
      <summary>{label}</summary>
      <div className="dz-how-body">{children}</div>
    </details>
  );
}

/* ── the hero strip ── */
export interface HeroTile { key: string; img: string | null | undefined; href: string | null; cap: string; fig?: string | null; good?: boolean; title?: string;
  /** called as the tile's lot opens: the page records the list it belongs to (app/lib/lot-trail) */
  onOpen?: () => void }

/** the page's photographs: the record first (wider), then what is live or
 *  what sold.
 *
 *  (Nov 30) NOTHING IN THE STRIP MOVES ONCE IT IS DRAWN. Every photograph has a fixed slot (the first is the wide
 *  one) and shows there as a quiet plate until its pixels land; a photo that arrives later takes the next slot,
 *  never one in front. Until the page knows whether a record leads the strip (`settled`) it holds four quiet
 *  plates; a photo whose host refuses it gives its slot up. The strip used to re-flow as each photo loaded and
 *  again when the record arrived in front: a maker page measured 0.10 of layout shift on a desktop. */
export function HeroStrip({ tiles, ready, show, settled = ready }: { tiles: HeroTile[]; ready: boolean; show: boolean;
  /** the lead slot is decided: the record's photo is in `tiles`, or there is none to wait for */
  settled?: boolean }) {
  // a photo's fate by tile key: 'ok' once it has pixels, 'dead' when its host refused it
  const [fate, setFate] = useState<Record<string, 'ok' | 'dead'>>({});
  const mark = (k: string, f: 'ok' | 'dead') => setFate(m => (m[k] === f ? m : { ...m, [k]: f }));
  // slot order is sticky: a tile keeps the place it was first given (the record always leads)
  const orderRef = useRef<string[]>([]);
  const offered = show && settled ? tiles.filter(t => t.img && fate[t.key] !== 'dead') : [];
  const lead = offered.find(t => t.key.startsWith('rec:')) ?? null;
  const rest = offered.filter(t => t !== lead);
  // a slot whose photo is gone is taken by the next photo standing by (the ones past the fifth), so its
  // neighbours stay where they are; with none standing by the strip closes up
  const alive = (k: string) => rest.some(t => t.key === k);
  const shownN = lead ? 4 : 5;
  const order = [...orderRef.current, ...rest.map(t => t.key).filter(k => !orderRef.current.includes(k))];
  for (let i = 0; i < Math.min(shownN, order.length); i++) {
    if (alive(order[i])) continue;
    const j = order.findIndex((k, at) => at >= shownN && alive(k));
    if (j >= 0) { order[i] = order[j]; order.splice(j, 1); }
  }
  const kept = order.filter(alive);
  orderRef.current = kept;
  const live = [...(lead ? [lead] : []), ...kept.map(k => rest.find(t => t.key === k)!)].slice(0, 5);
  // a host that neither answers nor refuses: a photo still not there five seconds after the last one landed gives
  // its slot up (a refusal proper is caught at once by onError). It was twelve: a blank tile stood in the strip
  // for the whole first look at the page (critic 5).
  const pendingKeys = live.filter(t => !fate[t.key]).map(t => t.key).join('|');
  useEffect(() => {
    if (!pendingKeys) return;
    const keys = pendingKeys.split('|');
    const t = setTimeout(() => setFate(m => { const o = { ...m }; let ch = false; for (const k of keys) if (!o[k]) { o[k] = 'dead'; ch = true; } return ch ? o : m; }), 5000);
    return () => clearTimeout(t);
  }, [pendingKeys]);
  // while the book loads quiet plates hold the slots still to fill
  const wait = !ready ? Math.max(0, 4 - live.length) : 0;
  if (!live.length && !wait) return null;
  return (
    <div className="dz-hero" data-n={ready ? live.length : undefined} data-lit={live.some(t => fate[t.key] === 'ok') || undefined}>
      {live.map((t, i) => {
        const ok = fate[t.key] === 'ok';
        const body = (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={sizedImg(httpsImg(t.img)!, 640)} alt="" referrerPolicy="no-referrer" decoding="async"
              onError={() => mark(t.key, 'dead')}
              onLoad={e => mark(t.key, e.currentTarget.naturalWidth === 0 ? 'dead' : 'ok')}
              ref={el => { if (el && el.complete) mark(t.key, el.naturalWidth === 0 ? 'dead' : 'ok'); }}
            />
            <span className={`dz-hero-cap${t.good ? ' is-good' : ''}`}>{t.cap}{t.fig ? <b>{t.fig}</b> : null}</span>
          </>
        );
        const cls = `dz-hero-tile${i === 0 ? ' is-lead' : ''}${ok ? '' : ' is-pending'}`;
        return t.href
          ? <Link key={t.key} href={t.href} className={cls} title={t.title} aria-label={[t.cap, t.fig, t.title].filter(Boolean).join(', ')} onClick={t.onOpen} tabIndex={ok ? undefined : -1} aria-hidden={ok ? undefined : true}>{body}</Link>
          : <span key={t.key} className={cls} title={t.title} aria-hidden={ok ? undefined : true}>{body}</span>;
      })}
      {Array.from({ length: wait }, (_, i) => <span key={`w${live.length + i}`} className={`dz-hero-tile is-wait${live.length === 0 && i === 0 ? ' is-lead' : ''}`} aria-hidden />)}
    </div>
  );
}

/** A photograph on its plate. Until the photo has pixels — still loading, none
 *  on file, or its host refused it — the plate is a quiet monogram on the
 *  page's own ground; it turns to a white plate only under a real photograph,
 *  which fades in. (Christie's and a few others answer a hotlink with nothing:
 *  no error event, just an image that never has a width.) */
export function PhotoPlate({ img, initial, w = 400, className = 'dz-plate', eager }: { img: string | null | undefined; initial: string; w?: number; className?: string; eager?: boolean }) {
  const src = httpsImg(img ?? null) ?? null;
  const [fate, setFate] = useState<{ src: string | null; f: 'ok' | 'dead' } | null>(null);
  const f = fate && fate.src === src ? fate.f : null;
  const mark = (v: 'ok' | 'dead') => setFate(c => (c && c.src === src && c.f === v ? c : { src, f: v }));
  return (
    <span className={className} data-photo={f === 'ok' ? '' : undefined} aria-hidden>
      <span>{initial}</span>
      {src && f !== 'dead' ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={sizedImg(src, w)} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" referrerPolicy="no-referrer"
          onError={() => mark('dead')}
          onLoad={e => mark(e.currentTarget.naturalWidth === 0 ? 'dead' : 'ok')}
          ref={el => { if (el && el.complete) mark(el.naturalWidth === 0 ? 'dead' : 'ok'); }}
        />
      ) : null}
    </span>
  );
}

/** a sale (or a live lot) as a photo cell: the plate, the price, the title on
 *  two lines, one line of meta. `initial`: the page's own name, for the plate
 *  of a row with no photo. */
export function SaleCell({ img, price, title, meta, href, initial, onOpen }: { img: string | null | undefined; price: string; title: string; meta: string; href: string | null; initial: string; onOpen?: () => void }) {
  const body = (
    <>
      <PhotoPlate img={img} initial={initial} />
      <span className="dz-cell-p">{price}</span>
      <span className="dz-cell-t">{title}</span>
      <span className="dz-cell-m">{meta}</span>
    </>
  );
  return href
    ? <Link href={href} className="dz-cell" onClick={onOpen}>{body}</Link>
    : <span className="dz-cell">{body}</span>;
}

/** a list longer than CAP + 1 shows its first CAP and a "Show all N" pill —
 *  nothing is dropped, one tap opens the rest. One over the cap shows whole:
 *  a toggle for one more tile costs more than the tile. */
const CAP = 6;
const PHONE_Q = '(max-width: 640px)';
function capRows<T>(rows: T[], open: boolean, cap = CAP): T[] {
  return open || rows.length <= cap + 1 ? rows : rows.slice(0, cap);
}
export function ShowAll({ total, open, onToggle, noun, cap = CAP }: { total: number; open: boolean; onToggle: () => void; noun: string; cap?: number }) {
  if (total <= cap + 1) return null;
  return (
    <div className="dz-after">
      <button type="button" className="lx-pill lx-pill--sm" aria-expanded={open} onClick={onToggle}>
        {open ? (noun ? `Show fewer ${noun}` : 'Show fewer') : `Show all ${total.toLocaleString()}${noun ? ` ${noun}` : ''}`}
      </button>
    </div>
  );
}

/* ── §3 THE KIND MODULE ────────────────────────────────────────────── */

/** a split row under this many sales all-time, with no 12-month median, folds into the note */
const FOLD_N = 100;

export interface SplitRow { key: string; label: string; n: number; med: number | null; n12: number; href?: string | null; live?: number; matched?: boolean; days?: number }

/** a split as tiles: one per lens / facet — its name, the trailing year's
 *  median, and one grey line (the sales behind it); a cut with live lots
 *  carries "N live" (a tap narrows the live book above to them) */
function SplitTiles({ rows, onLive, noun = '', slot = 'split' }: { rows: SplitRow[]; onLive?: (key: string) => void; noun?: string; slot?: string }) {
  const [open, setOpen] = useKept<boolean>(`all:${slot}`, false);
  return (
    <>
      <div className="dz-tiles">
        {capRows(rows, open).map(r => {
          const yrs = r.days ? Math.round(r.days / 365) : null;
          const win = yrs ? (yrs === 1 ? 'past year' : `past ${yrs} yrs`) : '';
          // ONE short line; its window and the all-time count ride the tile's title:
          // a matched rung reads the ladder's years, a plain cut the past 12 months
          const sub = r.matched
            ? (r.n12 ? `${r.n12.toLocaleString()} matched ${r.n12 === 1 ? 'card' : 'cards'}` : 'no card matched')
            : r.n12 ? `${r.n12.toLocaleString()} sold in 12 mo` : `${r.n.toLocaleString()} sold all-time`;
          const full = r.matched
            ? `${sub}${win ? `, ${win}` : ''}`
            : `${r.med != null ? `median of the past 12 months, n=${r.n12.toLocaleString()}` : r.n12 ? `${r.n12} in 12 mo, too few to typify` : 'none in 12 mo'} · ${r.n.toLocaleString()} ${r.n === 1 ? 'sale' : 'sales'} all-time`;
          return (
            <div key={r.key} className="dz-t" title={full}>
              <span className="dz-t-top">
                {r.href ? <Link href={r.href} className="dz-t-name">{r.label}</Link> : <span className="dz-t-name">{r.label}</span>}
                {r.live && onLive ? (
                  <button type="button" className="dz-t-live" onClick={() => onLive(r.key)} title={`Show the ${r.live} live`}>{r.live} live</button>
                ) : null}
              </span>
              <span className="dz-t-figs">
                {r.med != null
                  ? <span className="dz-t-fig">{formatPrice(r.med)}</span>
                  : <span className="dz-t-fig is-none">Too few to price</span>}
              </span>
              <span className="dz-t-sub">{sub}</span>
            </div>
          );
        })}
      </div>
      <ShowAll total={rows.length} open={open} onToggle={() => setOpen(!open)} noun={noun} />
    </>
  );
}

/** a sub-market as a tile: its name, the typical sale, the strongest verified
 *  move as a chip (an index move or measured demand — signed and judged, green
 *  up / red down; a typical price is a level and stays ink), the lots behind it */
export function DrillTile({ r, label }: { r: SubMarketRead; label?: string }) {
  const idx = r.readType === 'index' && r.index ? r.index : null;
  const dem = r.readType === 'demand' && r.demandNow != null ? r.demandNow : null;
  return (
    <Link href={`/sub/${r.slug.replace(':', '/')}`} className="dz-t">
      <span className="dz-t-top"><span className="dz-t-name">{label ?? r.label}</span></span>
      <span className="dz-t-figs">
        {r.typicalUsd != null ? <span className="dz-t-fig" title="Median sale, past 12 months">{formatPrice(r.typicalUsd)}</span> : null}
        {/* the chips say what they are in their own words ("+9% in 5 yrs", "3% over estimate"): no legend */}
        {idx ? (
          <span className={`dz-chip ${dirOf(idx.changePct) ?? ''}`} title={`The same items sold twice: verified index over ${idx.horizon}, 95% interval [${idx.ciLoPct.toFixed(0)}%, ${idx.ciHiPct.toFixed(0)}%]`}>{signedPct(idx.changePct)}<i>{horizonWords(idx.horizon)}</i></span>
        ) : dem != null ? (
          <span className={`dz-chip ${dirOf(dem) ?? ''}`} title="Median realized price against the house estimate, trailing year">
            {Math.abs(dem) < 0.5 ? <i>at estimate</i> : <>{`${Math.abs(dem) >= 10 ? Math.round(Math.abs(dem)) : Math.abs(dem).toFixed(1).replace(/\.0$/, '')}%`}<i>{dem > 0 ? 'over estimate' : 'under estimate'}</i></>}
          </span>
        ) : null}
        {r.typicalUsd == null && !idx && dem == null ? <span className="dz-t-fig is-none">No verified read</span> : null}
      </span>
      <span className="dz-t-sub">{r.lots.toLocaleString()} lots</span>
    </Link>
  );
}
/** an index horizon in words: "5Y" -> "in 5 yrs", "MAX" -> "all-time" */
function horizonWords(h: string | null | undefined): string {
  const m = /^(\d+)Y$/i.exec(h || '');
  if (m) return `in ${m[1]} ${m[1] === '1' ? 'yr' : 'yrs'}`;
  return /^(max|all)$/i.test(h || '') ? 'all-time' : (h || 'index');
}

const MODULE_HEAD: Record<string, { kicker: string; title: string; noun: string }> = {
  art: { kicker: 'By medium', title: 'By medium', noun: 'media' },
  design: { kicker: 'By form', title: 'By form', noun: 'forms' },
  player: { kicker: 'By category', title: 'By category', noun: 'categories' },
  pokemon: { kicker: 'By era', title: 'By era, grade and language', noun: 'eras' },
  set: { kicker: 'By era', title: 'By era', noun: 'eras' },
  mission: { kicker: 'By object', title: 'By object', noun: 'kinds' },
  subject: { kicker: 'By object', title: 'By object', noun: 'kinds' },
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
  // every cut is thin: say so in the open — an empty grid under a head is not a section
  const allThin = rows.length >= 2 && shown.length === 0;
  const notes: string[] = [];
  if (folded.length && !allThin) notes.push(`Also ${folded.map(r => `${r.label} (${r.n.toLocaleString()} ${r.n === 1 ? 'sale' : 'sales'})`).join(', ')} — too few in the past 12 months to typify.`);
  for (const g of facets) if (g.basis === 'matched') notes.push(`${ladderNote(g)}.`);
  if (id.startsWith('mk:') && market === 'art') notes.push('Each medium is its own median — a print and a painting never share one. The page’s typical sale reads the medium that sold most this year.');
  return (
    <section className="dz-sec" aria-label={head.kicker}>
      <SectionHead title={head.title} ctx={allThin && !facets.length ? undefined : 'typical sale = median of the past 12 months'} />
      {allThin ? (
        <p className="dz-empty">
          {folded.map(r => `${r.label} (${r.n.toLocaleString()} ${r.n === 1 ? 'sale' : 'sales'})`).join(', ')}: too few sold in the past 12 months to print a typical price for any of them.
        </p>
      ) : rows.length >= 2 ? <SplitTiles rows={shown} onLive={onLive} noun={head.noun} /> : null}
      {facets.map((g, i) => (
        <div key={g.key}>
          {rows.length >= 2 || i > 0 || g.label !== head.kicker ? (
            <span className="dz-sub-h" style={rows.length >= 2 || i > 0 ? undefined : { marginTop: 0 }} title={g.basis === 'matched' ? ladderNote(g) : undefined}>
              {g.label}<i>{g.scope ? ` · ${shortLens(g.scope, detail.cats.find(c => c.key === g.scope)?.label || g.scope)} only` : ''}{g.basis === 'matched' ? ` · same cards at each grade${g.days ? `, past ${Math.max(1, Math.round(g.days / 365))} ${Math.round(g.days / 365) <= 1 ? 'year' : 'years'}` : ''}` : ''}</i>
            </span>
          ) : null}
          <SplitTiles slot={g.key} rows={g.rows.map(r => ({ key: `${g.key}:${r.key}`, label: r.label, n: r.n, med: r.med12m, n12: r.n12, matched: g.basis === 'matched', days: g.days }))} />
        </div>
      ))}
      {notes.length ? <How bare>{notes.map((n, i) => <p key={i}>{n}</p>)}</How> : null}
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
  const rows = useMemo(() => refsForMaker(refs, slug).filter(r => /\d/.test(r.ref)).slice(0, 12), [refs, slug]);
  const [famOpen, setFamOpen] = useKept<boolean>('all:families', false);
  const [refOpen, setRefOpen] = useKept<boolean>('all:refs', false);
  const famName = (r: SubMarketRead) => r.label.replace(new RegExp(`\\s*·?\\s*${label}$`), '');
  return (
    <>
      <section className="dz-sec" aria-label="Model families">
        <SectionHead title="Model families" count={families.length || null} ctx="typical sale, past 12 months" />
        {families.length ? (
          <>
            <div className="dz-tiles">
              {capRows(families, famOpen).map(r => <DrillTile key={r.slug} r={r} label={famName(r)} />)}
            </div>
            <ShowAll total={families.length} open={famOpen} onToggle={() => setFamOpen(!famOpen)} noun="families" />
          </>
        ) : <p className="dz-empty">No model family is tracked for {label} yet.</p>}
      </section>
      <section id="references" className="dz-sec" aria-label="References">
        <SectionHead title="References" count={rows.length || null} ctx="median of all sales" />
        {failed ? (
          <p className="dz-empty">The reference book didn&rsquo;t load. <button type="button" className="nsp-stat-act" onClick={retry}>Try again</button></p>
        ) : refs === null ? (
          /* the book is on its way: plates in the shape of what lands, so nothing below moves */
          <div className="dz-tiles is-photo" aria-busy="true" aria-label="Loading the reference book">
            {Array.from({ length: 6 }, (_, i) => (
              <span key={i} className="dz-t is-photo is-skel" aria-hidden>
                <span className="dz-plate" />
                <span className="dz-t-name">&nbsp;</span>
                <span className="dz-t-fig">&nbsp;</span>
                <span className="dz-t-sub">&nbsp;</span>
              </span>
            ))}
          </div>
        ) : rows.length ? (
          <>
            <div className="dz-tiles is-photo">
              {capRows(rows, refOpen).map(r => {
                const img = httpsImg(r.recent.find(x => x.img)?.img ?? null);
                return (
                  <Link key={r.key} href={`/ref/${slug}/${encodeRefPath(r.ref)}`} className="dz-t is-photo">
                    <PhotoPlate img={img} initial={label.trim().charAt(0).toUpperCase()} />
                    <span className="dz-t-name">{refLabel(r.ref)}</span>
                    <span className="dz-t-fig" title="Median, all sales">{formatPrice(r.medianUsd)}</span>
                    <span className="dz-t-sub" title={`${r.line ? `${refLabel(r.line)} · ` : ''}${r.n.toLocaleString()} sales · ${r.houses.length} ${r.houses.length === 1 ? 'house' : 'houses'}`}>{r.n.toLocaleString()} sales</span>
                  </Link>
                );
              })}
            </div>
            <ShowAll total={rows.length} open={refOpen} onToggle={() => setRefOpen(!refOpen)} noun="references" />
          </>
        ) : <p className="dz-empty">No reference with a number on it has enough sales yet.</p>}
      </section>
    </>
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
/** a full year this many times below (or above) both neighbouring years reads the year's intake, not prices */
const MIX_BREAK = 4;

export function YearlyLine({ detail, name, defaultLens }: { detail: EntityDetail; name: string; defaultLens: string | null }) {
  // the lenses worth a line of their own (≥3 years with a printable median)
  const lenses = useMemo(() => (detail.lensSplit || [])
    .filter(l => l.n >= LENS_PILL_N && l.yearly.filter(y => y.med != null && !y.partial).length >= 3)
    .map(l => ({ key: l.key, label: l.label, yearly: l.yearly, n: l.n })), [detail]);
  const initial = defaultLens && lenses.some(l => l.key === defaultLens) ? defaultLens : 'all';
  const [keptLens, setLens] = useKept<string>('line', initial);
  const lens = keptLens === 'all' || lenses.some(l => l.key === keptLens) ? keptLens : initial;
  const cur = lenses.find(l => l.key === lens);
  const yearly: Year[] = cur ? cur.yearly : detail.yearly;
  const lensLabel = cur ? shortLens(cur.key, cur.label) : 'every sale';

  const { points, axis, partial, breaks } = useMemo(() => {
    const done = yearly.filter(y => !y.partial);
    const all = done.filter(y => y.med != null);
    // A YEAR THAT READS THE MIX, NOT THE MARKET (Nov 30): a full year whose median sits four times or more below
    // (or above) BOTH of its neighbours is one year's intake, not a price move — Michael Jordan's 2023 printed $50
    // between $2.5K and $826 because 5,937 low-value card lots were filed that year against 600 the year before.
    // It is left out of the line (a gap) and named, with its count, under "How this is measured".
    const breaks = all.filter((y, i) => {
      const a = all[i - 1]?.med, c = all[i + 1]?.med, b = y.med!;
      if (a == null || c == null || !(a > 0) || !(c > 0) || !(b > 0)) return false;
      return b * MIX_BREAK < Math.min(a, c) || b > MIX_BREAK * Math.max(a, c);
    });
    const drawn = all.filter(y => !breaks.includes(y));
    if (!drawn.length) return { points: [], axis: [], partial: yearly.find(y => y.partial) ?? null, breaks: [] as Year[] };
    const lo = drawn[0].y, hi = drawn[drawn.length - 1].y;
    const axis: string[] = [];
    for (let y = lo; y <= hi; y++) axis.push(String(y));
    return {
      points: drawn.map(y => ({ period: String(y.y), value: y.med!, n: y.n })),
      axis,
      partial: yearly.find(y => y.partial) ?? null,
      breaks: breaks.filter(y => y.y > lo && y.y < hi),
    };
  }, [yearly]);
  const gaps = axis.length - points.length - breaks.length;
  const breakSay = breaks.length
    ? ` ${breaks.map(y => `${y.y} (a median of ${formatPrice(y.med!)} over ${y.n.toLocaleString()} sales)`).join(' and ')} ${breaks.length === 1 ? 'is' : 'are'} left out of the line: ${breaks.length === 1 ? 'that year sits' : 'those years sit'} four times or more away from the years on both sides, which is the mix of what was filed that year, not a price move.`
    : '';

  if (points.length < 3 && lenses.length === 0) return null;
  const sales = points.reduce((t, p) => t + p.n, 0);
  const log = usesLogScale(points);
  const partialSay = partial ? `${partial.y} so far: ${partial.med != null ? `${formatPrice(partial.med)} over ` : ''}${partial.n.toLocaleString()} ${partial.n === 1 ? 'sale' : 'sales'}` : '';
  return (
    <section className="dz-sec" aria-label="Yearly median">
      <SectionHead title="What it sells for" ctx={points.length ? `yearly median of ${cur ? lensLabel.toLowerCase() : 'every sale'}, ${axis[0]}–${axis[axis.length - 1]}${breaks.length ? ` · ${breaks.map(y => y.y).join(', ')} not drawn` : ''}` : 'yearly median'} />
      {lenses.length > 1 && (
        <div className="dz-pills" role="group" aria-label="Which sales the line reads">
          <button type="button" className="lx-chip" aria-pressed={lens === 'all'} onClick={() => setLens('all')}>Every sale</button>
          {lenses.map(l => (
            <button key={l.key} type="button" className="lx-chip" aria-pressed={lens === l.key} onClick={() => setLens(l.key)}>
              {shortLens(l.key, l.label)}
            </button>
          ))}
        </div>
      )}
      {points.length >= 2 ? (
        <figure className="lx-figure dz-card">
          <DossierChart points={points} periods={axis} unit="money" height={220} label={`${name}, yearly median, ${lensLabel}`} />
          <How>
            <p>
              The median price of what sold each year{cur ? ` (${lensLabel.toLowerCase()} only)` : ''}: {sales.toLocaleString()} {sales === 1 ? 'sale' : 'sales'} over {points.length} years, one dot a year; a year needs five or more sales.
              {' '}A level that moves with the mix of what came up, not an appreciation rate.
              {log ? ' Log scale: each step up the axis is the same multiple, so a quiet year stays readable beside a record one.' : ''}
              {gaps > 0 ? ` ${gaps} ${gaps === 1 ? 'year' : 'years'} inside the span had fewer than five sales and ${gaps === 1 ? 'is' : 'are'} left as a gap.` : ''}
              {breakSay}
              {partialSay ? ` ${partialSay} — not drawn until the year closes.` : ''}
            </p>
          </How>
        </figure>
      ) : (
        <p className="dz-empty">
          {points.length === 1
            ? `One full year with five or more sales so far: ${points[0].period}, a median of ${formatPrice(points[0].value)} over ${points[0].n.toLocaleString()} sales. A line needs two.`
            : 'Too few years with five or more sales to draw a line for this cut.'}
          {partialSay ? ` ${partialSay}.` : ''}
        </p>
      )}
    </section>
  );
}

/* ── §5 RESULTS ────────────────────────────────────────────────────── */

/** a house title set in capitals reads as shouting in a list: cased like the rest */
const rowTitle = (raw: string | null | undefined, name?: string): string => {
  let t = tidyTitle(raw);
  // a house that files the maker and their dates ahead of the work ("PABLO
  // PICASSO (1881-1973) Le repas frugal"): on the maker's own page the work is the title
  if (name) {
    const esc = name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = esc ? t.match(new RegExp(`^${esc}\\s*(?:\\((?:b\\.\\s*|born\\s+)?\\d{4}(?:\\s*[-–]\\s*\\d{4})?\\)\\s*[,:|–-]?|[:|])\\s*(.{3,})$`, 'i')) : null;
    if (m) t = m[1];
  }
  // capitals read as shouting in a list, an all-lowercase feed title as a typo: cased like the rest
  return isShouting(t) || (t && t === t.toLowerCase() && /[a-z]/.test(t)) ? unshoutTitle(t) : t;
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

const RESULT_ROWS = 8;
/** the rows a results view opens with; the rest of its RESULT_ROWS one tap away */
const RESULT_FIRST = 6;
const LENS_PILL_N = 100;

export function Results({ detail, sold, name, onEvery }: { detail: EntityDetail; sold: number | null; name: string; onEvery?: (() => void) | null }) {
  // a lens earns its own "Top" pill with real depth (≥ LENS_PILL_N sales), three at most
  const lenses = (detail.lensSplit || []).filter(l => l.top.length > 0 && l.n >= LENS_PILL_N).slice(0, 3);
  const [keptView, setView] = useKept<string>('results', 'recent');
  const view = keptView === 'recent' || keptView === 'top' || lenses.some(l => l.key === keptView) ? keptView : 'recent';
  const [open, setOpen] = useKept<boolean>('all:results', false);
  const first = useMediaQuery(PHONE_Q) ? 4 : RESULT_FIRST;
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
  const lensName = shortLens(view, lenses.find(l => l.key === view)?.label || '').toLowerCase();
  // one over the opening count shows whole (a pill for one more cell costs more than the cell)
  const visible = open || sorted.length <= first + 1 ? sorted : sorted.slice(0, first);
  // a sale opened from here: the lot page's Previous / Next walk these cells
  const trailLabel = `${name} · ${view === 'recent' ? 'latest sales' : 'top results'}`;
  const openFrom = () => setTrail(visible.map(r => (r.id ? linkOf(r.id) : null)).filter((x): x is string => !!x), trailLabel, `${window.location.pathname}${window.location.search}#results`);
  return (
    <section id="results" className="dz-sec" aria-label="Results">
      <SectionHead
        title={view === 'recent' ? 'Latest sales' : view === 'top' ? 'Top results' : `Top results, ${lensName}`}
        ctx="realized, buyer’s premium included"
      />
      <div className="dz-pills" role="group" aria-label="Which results">
        <button type="button" className="lx-chip" aria-pressed={view === 'recent'} onClick={() => setView('recent')}>Latest</button>
        <button type="button" className="lx-chip" aria-pressed={view === 'top'} onClick={() => setView('top')}>Top</button>
        {lenses.length > 1 && lenses.map(l => (
          <button key={l.key} type="button" className="lx-chip" aria-pressed={view === l.key} onClick={() => setView(l.key)}>
            Top · {shortLens(l.key, l.label)}
          </button>
        ))}
      </div>
      <div className="dz-cells">
        {visible.map((r, i) => {
          const t = rowTitle(r.t, name);
          const href = r.id ? linkOf(r.id) : null;
          return (
            <SaleCell
              key={`${r.id}-${i}`} img={r.img} price={formatPrice(r.p)} initial={initial}
              title={t.length >= 119 ? closeCut(t, 119) : t}
              meta={[r.h, formatDate(r.d, { month: 'short', year: 'numeric' })].filter(Boolean).join(' · ')}
              href={href ? `/lot?id=${encodeURIComponent(href)}` : null}
              onOpen={openFrom}
            />
          );
        })}
      </div>
      <div className="dz-after">
        {visible.length < sorted.length ? (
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
  if (!rows.length) return null;
  return (
    <section className="dz-sec" aria-label="The markets it trades in">
      <SectionHead title="The markets it trades in" ctx={`typical sale, past 12 months · every lot in the sub-market, not just ${name && name.length <= 28 ? name : 'this name'}`} />
      <div className="dz-tiles" data-n={rows.length}>
        {rows.map(r => <DrillTile key={r.slug} r={r} />)}
      </div>
    </section>
  );
}
