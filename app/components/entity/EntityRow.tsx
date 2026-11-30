'use client';
/**
 * EntityRow — ONE ledger row for every kind (makers overhaul P2): a maker, a
 * player, a Pokémon / film / mission / team (a subject), a set, a clean
 * sub-category, a market's remainder. Face · name · one kind tag · live (with
 * the flag dot) · 12-month median with its n · 12-month sold · the
 * complete-quarter trend (gaps drawn as gaps) · year-over-year only where the
 * build's n gate passed. Phone: name, live, the labeled median.
 *
 * Memoized: every prop is a primitive or a stable reference, so a chip click
 * re-renders only the rows whose live pool or summary changed.
 */
import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { liveBookHref } from '../../lib/lot-browser';
import { formatPrice, httpsImg, sizedImg } from '../../utils';
import Flick from '../Flick';
import type { ColKey, LiveSort, SortKey } from '../../lib/entity/view-state';
import { fmtPct, yoyDir, yoyTitle, type Row } from '../../lib/entity/ledger';
import { useImgFallback } from './use-img-fallback';
import EntityPanel from './EntityPanel';

/* ── THE COLUMNS — the Display menu toggles them; a sortable head sorts ── */
export interface ColSpec { k: ColKey; label: string; width: string; note: string; sort?: SortKey }
export const COLS: ColSpec[] = [
  { k: 'live', label: 'Live', width: '72px', note: 'Live lots on the block that pass the filters (the dot: some are flagged below their comparables)', sort: 'live' },
  { k: 'median', label: 'Median · 12 mo', width: '128px', note: 'Median sale over the trailing 12 months, with its n (hover a cell for the scope it covers)', sort: 'median' },
  { k: 'sold12', label: 'Sold · 12 mo', width: '92px', note: 'Sales tracked in the last 12 months', sort: 'sold12' },
  { k: 'curve', label: 'Trend · 12 q', width: '96px', note: 'The last 12 complete quarters, each point the trailing year to that quarter (so four points apart is the year-over-year comparison): the median sale — for cards, Pokémon, watch references and print editions, the same items\u2019 price level, chained (a repeat-sales line scaled to the typical sale). A gap is a quarter too thin to read; a line needs six quarters in a row, else the cell is blank' },
  { k: 'yoy', label: 'Year on year', width: '96px', note: 'Year over year, like for like: the median price ratio of the same items sold in both years, else the median sale when both years sold a similar number (n ≥ 10 each side). Printed only with a 90% interval within about ±30%, or one clear of no change; colored only for a clear move. Movers ranks by the move the interval guarantees', sort: 'movers' },
  { k: 'flags', label: 'Flags', width: '56px', note: 'Live lots the engine prices below their comparables', sort: 'flags' },
  { k: 'sold', label: 'Sold · all', width: '88px', note: 'Sales tracked, all time' },
  { k: 'record', label: 'Record', width: '84px', note: 'Highest price tracked' },
  { k: 'settled', label: 'Settled $', width: '84px', note: 'Total hammer tracked, all time' },
  { k: 'delta', label: 'Verified Δ', width: '84px', note: 'CI-verified repeat-sales move (the 95% interval resolves the sign)' },
];
export const colSpec = (k: ColKey) => COLS.find(c => c.k === k)!;

/** the grid template a column set prints on (rides a CSS var) */
export const gridTemplateOf = (cols: readonly ColKey[]) =>
  `36px minmax(0,1fr) ${cols.map(k => colSpec(k).width).join(' ')} 60px 18px`;

/* ── THE TREND — complete quarters; a thin quarter (null) breaks the line ── */
/** (r8) what a row's trend line reads, by its basis — and, where the line's
 *  year change falls outside the YoY's interval, how the two differ */
/** THE CHIP'S COLOUR IS THE SIGN OF THE FIGURE IT PRINTS (Nov 30): a rise is green, a fall red, no change ink —
 *  the name's own page colours its year-on-year the same way, so "+17%" is never grey here and green there. How
 *  SURE the move is stays where it was: the arrow (yoyDir: a 90% interval clear of no change) and the cell's title. */
export function yoySign(y: { pct: number } | null | undefined): 'up' | 'down' | 'flat' | undefined {
  if (!y) return undefined;
  const p = Math.round(y.pct);
  return p > 0 ? 'up' : p < 0 ? 'down' : 'flat';
}

/** THE PLATE'S PHOTO, WITH SOMEWHERE TO FALL BACK TO (Nov 30): the row's flagship, then its live lots' photos, one
 *  per house (a house whose image host refuses the browser used to leave Picasso and Warhol as a letter while
 *  eighty of their lots were live with photos elsewhere). The letter shows only when every candidate fails. */
function faceCandidates(r: Row): string[] {
  const out: string[] = [];
  const hosts = new Set<string>();
  const add = (u: string | null | undefined) => {
    const h = httpsImg(u ?? null);
    if (!h || out.includes(h) || out.length >= 4) return;
    const host = h.replace(/^https?:\/\//, '').split('/')[0];
    if (hosts.has(host)) return;
    hosts.add(host);
    out.push(h);
  };
  add(r.hero);
  for (const l of r.liveLots) { if (out.length >= 4) break; add(l.imageUrl); }
  return out;
}
function Face({ srcs }: { srcs: string[] }) {
  const { src, ref, onLoad, onError } = useImgFallback(srcs);
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img key={src} ref={ref} src={sizedImg(src, 120)} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async" onLoad={onLoad} onError={onError} />
  );
}

export function sparkTitle(basis: 'median' | 'matched' | null | undefined, off?: number | null, yoyBasis?: string | null): string {
  const head = basis === 'matched' ? 'Same items, the trailing year at each quarter, chained: a repeat-sales line scaled to the typical sale — four points apart is the year-over-year comparison'
    : basis === 'median' ? 'The trailing year\u2019s median sale at each quarter — four points apart is the year-over-year comparison'
      : 'Quarterly median sale';
  if (off == null) return head;
  const why = basis === 'median' && yoyBasis === 'matched'
    ? 'the line is the median sale, the YoY pairs the same items'
    : 'the line averages every repeat sale quarter to quarter, the YoY reads the median item\u2019s year';
  return `${head}. Its year change, ${fmtPct(off)}, falls outside the YoY\u2019s 90% interval: ${why}`;
}

/** a trend line is worth drawing once it has this many quarters in a row */
const SPARK_RUN = 6;
/** true when the series holds SPARK_RUN readings in a row: under that the line
 *  broke into dots and dashes that read as noise, so the cell stays blank */
export function sparkReadable(values: readonly (number | null)[]): boolean {
  let run = 0;
  for (const v of values) {
    run = v != null && v > 0 ? run + 1 : 0;
    if (run >= SPARK_RUN) return true;
  }
  return false;
}

export function Spark({ values, w = 90, h = 22 }: { values: readonly (number | null)[]; w?: number; h?: number }) {
  const nums = values.filter((v): v is number => v != null && v > 0);
  if (nums.length < 2 || !sparkReadable(values)) return null;
  const min = Math.min(...nums), max = Math.max(...nums);
  const span = max - min || 1;
  const px = (i: number) => (values.length > 1 ? (i / (values.length - 1)) * (w - 6) + 2 : w / 2);
  const py = (v: number) => h - 3 - ((v - min) / span) * (h - 6);
  const segs: string[][] = [];
  let cur: string[] = [];
  values.forEach((v, i) => {
    if (v == null || v <= 0) { if (cur.length) segs.push(cur); cur = []; return; }
    cur.push(`${px(i).toFixed(1)},${py(v).toFixed(1)}`);
  });
  if (cur.length) segs.push(cur);
  let last = values.length - 1;
  while (last >= 0 && !(values[last] != null && values[last]! > 0)) last--;
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
      {segs.map((pts, i) => pts.length > 1
        ? <polyline key={i} points={pts.join(' ')} fill="none" stroke="var(--lw-5, rgba(255, 255, 255, 0.5))" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        : null)}
      {last >= 0 && <circle cx={px(last)} cy={py(values[last]!)} r="2" fill="var(--color-fg)" />}
    </svg>
  );
}

/** the median cell's hover: n + scope */
export function medianTitle(r: Pick<Row, 'median' | 'medianN' | 'medianScope'>): string | undefined {
  if (!r.median) return 'No 12-month median: under 5 sales in the trailing year';
  return `12-month median${r.medianN ? ` · n ${r.medianN.toLocaleString()}` : ''}${r.medianScope ? ` · ${r.medianScope}` : ''}`;
}

/** perf instrumentation: NEXT_PUBLIC_MK_PROFILE=1 counts row renders on
 *  window.__mkR (the P1/P2 re-render measurements); compiled out otherwise */
function countRender(id: string) {
  if (process.env.NEXT_PUBLIC_MK_PROFILE && typeof window !== 'undefined') {
    const w = window as unknown as { __mkR?: number; __mkIds?: string[] };
    w.__mkR = (w.__mkR || 0) + 1;
    (w.__mkIds = w.__mkIds || []).push(id);
  }
}

export interface EntityRowProps {
  r: Row; soldMax: number; isOpen: boolean; cols: ColKey[];
  isSel: boolean; isFollowed: boolean; authEnabled: boolean;
  /** the compare tray is full: a row not in it cannot join */
  compareFull?: boolean;
  /** the panel's live-book order (the URL's `ls`, while this row is open) */
  liveSort: LiveSort;
  /** the /makers view as a query string (links carry it) */
  search: string;
  onToggleOpen: (id: string) => void;
  onToggleCompare: (id: string) => void;
  onToggleFollow: (key: string, label: string) => void;
  onLiveSort: (ls: LiveSort) => void;
  /** the lots body, scoped to this row */
  onSeeLots: (id: string) => void;
}

const EntityRow = React.memo(function EntityRow({
  r, soldMax, isOpen, cols, isSel, isFollowed, authEnabled, compareFull = false, liveSort, search,
  onToggleOpen, onToggleCompare, onToggleFollow, onLiveSort, onSeeLots,
}: EntityRowProps) {
  countRender(r.id);
  // the panel mounts on first open and stays (so it can animate closed) —
  // thousands of rows must not each carry a hidden panel in the DOM
  const [opened, setOpened] = useState(isOpen);
  if (isOpen && !opened) setOpened(true);
  // the plate: the row's flagship photo, else a photo of its first live lot
  const faces = useMemo(() => faceCandidates(r), [r]);
  // (Nov 30, the flows) the name is a real link to its page. On a phone the
  // whole cell goes there (the page carries Follow, the live lots, the sales);
  // on a desktop the row still opens its inline read and the name is the link.
  const pageHref = r.page ? liveBookHref(r.page, search, { land: false }) : null;
  const cell = (k: ColKey): React.ReactNode => {
    switch (k) {
      case 'live': return (
        <span key={k} className="mk-cell mk-livecell" data-live={r.live > 0 || undefined}
          title={r.flags > 0 ? `${r.live.toLocaleString('en-US')} live · ${r.flags.toLocaleString('en-US')} flagged below comparables` : undefined}>
          {r.flags > 0 && <span className="mk-flagdot"><span className="sr-only">{r.flags} flagged, </span></span>}
          {r.live > 0 ? r.live.toLocaleString('en-US') : <span className="sr-only">none live</span>}
        </span>
      );
      case 'median': return (
        <span key={k} className="mk-cell" title={medianTitle(r)}>
          {r.median ? <>{formatPrice(r.median)}{r.medianN ? <i className="mk-n">n {r.medianN.toLocaleString('en-US')}</i> : null}</> : <span className="mk-word">too few sales</span>}
        </span>
      );
      case 'sold12': return (
        <span key={k} className="mk-cell mk-faint" title={r.sold12Since ? `last ${r.sold12} sales, since ${r.sold12Since} — not a 12-month window` : undefined}>
          {r.sold12 > 0 ? (r.sold12Since ? `${r.sold12.toLocaleString('en-US')} since ${r.sold12Since}` : r.sold12.toLocaleString('en-US')) : <span className="sr-only">none</span>}
        </span>
      );
      case 'curve': return <span key={k} className="mk-cell mk-spark" aria-hidden title={r.spark && sparkReadable(r.spark) ? sparkTitle(r.bundle.s.sparkBasis, r.bundle.s.sparkYoyOff, r.yoy?.basis) : undefined}>{r.spark && sparkReadable(r.spark) ? <Spark values={r.spark} /> : <span className="mk-sparkgap" />}</span>;
      case 'yoy': return (
        <span key={k} className="mk-cell mk-delta" data-dir={yoyDir(r.yoy)} title={yoyTitle(r.yoy)}>
          {r.yoy ? <span className="mk-trend" data-dir={yoyDir(r.yoy)} data-sign={yoySign(r.yoy)}>{fmtPct(r.yoy.pct)}</span> : <span className="sr-only">no clear read</span>}
        </span>
      );
      case 'flags': return <span key={k} className="mk-cell mk-flags" data-hot={r.flags > 0 || undefined}>{r.flags > 0 ? r.flags.toLocaleString('en-US') : <span className="sr-only">none</span>}</span>;
      case 'sold': return (
        <span key={k} className="mk-cell mk-faint mk-soldcell">
          {r.sold != null && r.sold > 0 ? r.sold.toLocaleString('en-US') : <span className="sr-only">none</span>}
          {r.sold != null && r.sold > 0 && (
            <span className="mk-soldtrack" aria-hidden><span style={{ width: `${Math.max(3, Math.round((r.sold / soldMax) * 100))}%` }} /></span>
          )}
        </span>
      );
      case 'record': return <span key={k} className="mk-cell">{r.record ? formatPrice(r.record.p) : <span className="sr-only">none tracked</span>}</span>;
      case 'settled': return <span key={k} className="mk-cell mk-faint">{r.revenue > 0 ? formatPrice(r.revenue) : <span className="sr-only">none</span>}</span>;
      case 'delta': return (
        <span key={k} className="mk-cell mk-delta" data-dir={r.verified ? r.verified.dir : undefined}>
          {r.verified ? fmtPct(r.verified.changePct) : <span className="sr-only">not verified</span>}
        </span>
      );
    }
  };
  return (
    <div className="mk-item" data-mk-flip={r.id} data-open={isOpen || undefined} data-sel={isSel || undefined}
      onKeyDown={e => { if (e.key === 'Escape' && isOpen) { e.preventDefault(); onToggleOpen(r.id); } }}>
      <div
        role="button" tabIndex={0} data-mk-row data-slug={r.id}
        className="mk-row" aria-expanded={isOpen}
        onClick={e => {
          const a = pageHref && typeof matchMedia !== 'undefined' && matchMedia('(max-width: 939px)').matches
            ? e.currentTarget.querySelector<HTMLAnchorElement>('a.mk-name') : null;
          if (a) a.click(); else onToggleOpen(r.id);
        }}
        onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onToggleOpen(r.id); } }}
      >
        <span className="mk-mono" aria-hidden>
          <span className="mk-mono-letter">{r.label.charAt(0)}</span>
          <Face srcs={faces} />
        </span>
        <span className="mk-id">
          {pageHref
            ? <Link href={pageHref} className="mk-name" onClick={e => e.stopPropagation()}>{r.label}</Link>
            : <span className="mk-name">{r.label}</span>}
          {isFollowed && (
            <span className="mk-fmark" title="You follow this name: its new lots land on your desk">
              <svg width="10" height="10" viewBox="0 0 14 14" fill="none" aria-hidden><path d="M2.5 7.5l3 3 6-7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
              Following
            </span>
          )}
          <span className="mk-sub">
            {r.live > 0
              ? <>{r.live.toLocaleString('en-US')} live{r.flags > 0 ? <> · <b className="mk-sub-flag">{r.flags.toLocaleString('en-US')} flagged</b></> : null}</>
              : r.sold12 > 0 ? `${r.sold12.toLocaleString('en-US')} sold in 12 months` : 'None live'}
          </span>
          <span className="mk-tags">
            {r.tag && <span className="mk-tag">{r.tag}</span>}
            {r.verified && <span className="mk-tag mk-tag-verified" title={`CI-verified ${r.verified.horizon} move · 95% CI ${Math.round(r.verified.ciLoPct)}% to ${Math.round(r.verified.ciHiPct)}%`}>verified · {r.verified.horizon}</span>}
            {r.thin && r.kind !== 'rest' && <span className="mk-tag" title="Under 5 sales in the last 12 months — sorts below well-supported rows">thin</span>}
            {r.scoped && <span className="mk-tag" title="The search matched some of this row's live lots — the counts are those lots">matching lots</span>}
          </span>
        </span>
        {cols.map(cell)}
        <span className="mk-actslot" aria-hidden />
        <span className="mk-go" aria-hidden data-open={isOpen || undefined}><Flick size={10} /></span>
        {/* the phone cell's right side: ONE figure (the typical sale) and the
            year-on-year chip — green up, red down, grey when the move is not clear */}
        <span className="mk-mob">
          {r.median ? <span className="mk-mob-fig" title={medianTitle(r)}>{formatPrice(r.median)}</span> : null}
          {r.yoy && <span className="mk-trend" data-dir={yoyDir(r.yoy)} data-sign={yoySign(r.yoy)} title={yoyTitle(r.yoy)}>{fmtPct(r.yoy.pct)}</span>}
        </span>
      </div>

      {/* hover actions — SIBLINGS of the row button (never nested interactive) */}
      <span className="mk-acts" data-sel={isSel || undefined}>
        {authEnabled && r.follow && (
          <button type="button" className="mk-act mk-act-follow" data-on={isFollowed || undefined}
            aria-pressed={isFollowed} aria-label={isFollowed ? `Unfollow ${r.label}` : `Follow ${r.label}`}
            title={isFollowed ? 'Following: its new lots land on your desk' : 'Follow: its new lots land on your desk'}
            onClick={e => { e.stopPropagation(); onToggleFollow(r.follow!, r.label); }}>
            <svg width="11" height="11" viewBox="0 0 14 14" fill="none" aria-hidden>
              {isFollowed
                ? <path d="M2.5 7.5l3 3 6-7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                : <path d="M7 1.5v11M1.5 7h11" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />}
            </svg>
          </button>
        )}
        {r.canCompare && (
          <button type="button" className="mk-act" data-on={isSel || undefined}
            aria-pressed={isSel} aria-disabled={compareFull && !isSel ? true : undefined}
            aria-label={isSel ? `Remove ${r.label} from compare` : compareFull ? `Compare is full: remove a name to add ${r.label}` : `Compare ${r.label}`}
            title={isSel ? 'In compare: press to remove' : compareFull ? 'Compare holds four names: remove one first' : 'Add to compare (or press c on the row)'}
            onClick={e => { e.stopPropagation(); onToggleCompare(r.id); }}>
            <svg className="mk-act-cmp" width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
              <rect x="1.5" y="2" width="4.5" height="10" rx="1.2" /><rect x="8" y="2" width="4.5" height="10" rx="1.2" />
            </svg>
            <svg className="mk-act-pick" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              {isSel ? <path d="M2.5 7.5l3 3 6-7" /> : <path d="M7 1.5v11M1.5 7h11" />}
            </svg>
          </button>
        )}
      </span>

      <div className="mkx">
        <div className="mkx-in">
          {opened && (
            <EntityPanel r={r} open={isOpen} liveSort={liveSort} search={search}
              isSel={isSel} isFollowed={isFollowed} authEnabled={authEnabled}
              onLiveSort={onLiveSort} onToggleCompare={onToggleCompare} onToggleFollow={onToggleFollow} onSeeLots={onSeeLots} />
          )}
        </div>
      </div>
    </div>
  );
});
export default EntityRow;
