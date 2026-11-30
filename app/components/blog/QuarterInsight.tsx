import Link from 'next/link';
import ArtistNav from '../ArtistNav';
import Flick from '../Flick';
import { Colophon } from '../Terminal';
import { formatPrice } from '../../utils';
import { EditorialStyle, FigCap } from './Editorial';
import { makerHref } from '../../lib/entity/retired';

/** `id` is the lot's own id on lectr: with it the row's title opens the lot
 *  (/lot?id=), and the maker keeps a second, quieter link under it. */
export interface TopSale { title: string; priceUsd: number; house: string; date: string; maker: string; id?: string }
export interface Mover { label: string; chgPct: number; n: number; slug?: string }

/* The note's grammar is the shared layer's (app/lectr-system.css) seated on a
   640px measure — the classes live in Editorial.tsx (nt-*): prose 17px/1.55,
   in-note heads 28px at 350, the post title in light Inter. */

/** the market as a reader says it ("Watches", never the data key "watch") */
const MARKET_LABEL: Record<string, string> = { watch: 'Watches', watches: 'Watches', art: 'Art', design: 'Design', sports: 'Sports', science: 'Science', tcg: 'TCG', pop: 'Pop culture' };
const marketLabel = (m: string) => MARKET_LABEL[m] ?? (m.charAt(0).toUpperCase() + m.slice(1));

/** Prose paragraph + section head for the narrative body. `lede` marks the
 *  note's opening paragraph: it takes the drop cap only when the note has no
 *  lot-of-the-quarter plate above it (the plate's paragraph is the first
 *  paragraph then, and the drop cap sits there — Editorial.tsx). */
export function P({ children, lede }: { children: React.ReactNode; lede?: boolean }) { return <p className={lede ? 'nt-p nt-lede' : 'nt-p'}>{children}</p>; }
export function H({ children }: { children: React.ReactNode }) { return <h2 className="nt-h2">{children}</h2>; }
export function B({ children }: { children: React.ReactNode }) { return <span style={{ color: 'var(--color-fg)', fontWeight: 600 }}>{children}</span>; }

/** Shared frame for the quarterly market notes — a stat band, the narrative
 *  sections, the top-sales table, movers, and the standing honesty footnote. */
export interface HeadlineLot {
  image: string;
  /** short display title for the caption */
  caption: string;
  priceUsd: number;
  house: string;
  saleLine: string;      // e.g. "May 18, 2026 · New York"
  para: React.ReactNode; // the lot's own paragraph
}

export default function QuarterInsight({
  market, title, dek, date, asOf, asOfNote, stats, children, topSales, movers, coolers, footnote, headline,
  quarter = 'Q2 2026', months = 'April–June', moversHeader = 'Demand vs estimate, trailing year', basis = 'hammer',
}: {
  market: string;
  title: string;
  dek: string;
  date: string;
  /** the date the note's live figures were read ("Nov 29, 2026") — printed in
   *  the byline as "Figures as of". Only a note that re-reads figures at build
   *  time passes it; a note of fixed history has no such date and no row. */
  asOf?: string;
  /** one quiet line under the as-of date saying WHICH figures move */
  asOfNote?: string;
  stats: { label: string; value: string; sub?: string; tone?: 'up' | 'down' }[];
  children: React.ReactNode;
  topSales: TopSale[];
  movers?: Mover[];
  coolers?: Mover[];
  footnote?: string;
  headline?: HeadlineLot;
  /** the series this note belongs to — "Q3 2026" (Q2 2026 notes predate the prop) */
  quarter?: string;
  /** the quarter's months, for the coverage footnote — "July–September" */
  months?: string;
  /** what the Movers figure is, said plainly. The default names what the
   *  figures are when a note passes none: each maker's demand line (median
   *  sold vs estimate) over the trailing year — never a quarter-on-quarter
   *  median, which the old default header claimed. */
  moversHeader?: string;
  /** 'sold': vs-estimate reads compare the PUBLISHED sold price to the estimate (the site's
   *  basis rule since Aug 4 2026 — app/lib/demand.ts). 'hammer': the Q2 2026 notes' wording. */
  basis?: 'hammer' | 'sold';
}) {
  return (
    <div className="terminal-shell" style={{ minHeight: '100vh', background: 'var(--color-bg)', color: 'var(--color-fg)', fontFamily: 'var(--font-sans), sans-serif' }}>
      <EditorialStyle />
      <ArtistNav activeSlug="blog" />
      <div style={{ paddingTop: 28, paddingBottom: 60 }}>
        <header className="nt-wrap nt-head">
          <p className="lx-kicker">
            <Link href="/blog">Notes from the desk</Link>
          </p>
          <h1 className="lx-h2">{title}</h1>
          {/* the provenance ledger — gray label over ink value, closed by the dotted rule.
              No author row: the notes carry no byline in the data, and none is invented. */}
          <div className="ns-byline nt-byline">
            <div>
              <span className="k">Published</span>
              <span className="v">{date}</span>
            </div>
            {asOf && (
              <div>
                <span className="k">Figures as of</span>
                <span className="v">{asOf}</span>
                {asOfNote && <span className="s">{asOfNote}</span>}
              </div>
            )}
            <div>
              <span className="k">Market</span>
              <span className="v">{marketLabel(market)}</span>
            </div>
            <div>
              <span className="k">Series</span>
              <span className="v">{quarter} in review</span>
            </div>
          </div>
          <p className="lx-lede">{dek}</p>
        </header>

        {/* the stat band — the system stat cell between two hairlines. Green and
            red are the page's own call (tone): good or bad for the reader. */}
        <figure className="lx-figure nt-wrap nt-fig">
          <div className="lx-figure-head">
            <h2 className="lx-h3">The quarter at a glance</h2>
            <p>The headline measures from the {market} sales lectr tracked in {quarter} ({months}).</p>
          </div>
          <div className="lx-stats nt-stats">
            {stats.map(s => (
              <div key={s.label} className="lx-stat">
                <span className="lx-stat-k">{s.label}</span>
                <span className={s.tone === 'up' ? 'lx-stat-v is-good' : s.tone === 'down' ? 'lx-stat-v is-bad' : 'lx-stat-v'}>{s.value}</span>
                {s.sub && <span className="lx-stat-s">{s.sub}</span>}
              </div>
            ))}
          </div>
          {/* the stat plate signs itself — FIG. folio in the light catalogue only */}
          <FigCap>Prices are premium-inclusive, as published by the houses.</FigCap>
        </figure>

        <article className={headline ? 'nt-wrap nt-art nt-art--plate' : 'nt-wrap nt-art'}>
          {headline && (
            <figure className="lx-figure nt-plate">
              {/* the lot of the quarter as a system figure: its title, one
                  sentence saying what it sold for and where, the photo on a
                  plain hairline plate, then its own paragraph — the note's
                  first, so it carries the drop cap */}
              <div className="lx-figure-head">
                <h2 className="lx-h3">{headline.caption}</h2>
                <p>Sold for {formatPrice(headline.priceUsd)}, premium included — {headline.house}, {headline.saleLine}.</p>
              </div>
              <div className="nt-plate-frame">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={headline.image}
                  alt={headline.caption}
                  referrerPolicy="no-referrer"
                  loading="lazy"
                />
              </div>
              <p className="nt-p lectr-dropcap">{headline.para}</p>
            </figure>
          )}
          {children}

          <h2 className="nt-h2">The top of the market</h2>
          <table className="lx-table nt-table nt-table--lots">
            <thead><tr><th>Lot</th><th>House</th><th className="num">Realized</th></tr></thead>
            <tbody>
              {topSales.map(s => (
                <tr key={s.title + s.priceUsd}>
                  <td>
                    {/* the lot itself where the note knows its id; the maker otherwise */}
                    <Link href={s.id ? `/lot?id=${encodeURIComponent(s.id)}` : makerHref(s.maker)} className="nt-link">{s.title}<Flick size={11} /></Link>
                    {s.id && <span className="sub"><Link href={makerHref(s.maker)} className="nt-link">More from this maker<Flick size={10} /></Link></span>}
                  </td>
                  <td>{s.house}</td>
                  <td className="num">{formatPrice(s.priceUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {(movers?.length || coolers?.length) ? (
            <>
              <h2 className="nt-h2">Movers</h2>
              <table className="lx-table nt-table">
                <thead><tr><th>Maker</th><th className="num">{moversHeader}</th><th className="num">Sales</th></tr></thead>
                <tbody>
                  {[...(movers || []), ...(coolers || [])].map(m => (
                    <tr key={m.label}>
                      <td>{m.slug ? <Link href={makerHref(m.slug)} className="nt-link">{m.label}<Flick size={11} /></Link> : m.label}</td>
                      <td className="num"><span className={m.chgPct >= 0 ? 'is-good' : 'is-bad'}>{m.chgPct >= 0 ? '+' : '−'}{Math.abs(Math.round(m.chgPct))}%</span></td>
                      <td className="num">{m.n}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : null}

          <p className="nt-foot">
            Figures cover the {market} sales lectr tracked in {quarter} ({months}) — our coverage, not the
            entire market. Prices are premium-inclusive as published by the houses; {basis === 'sold'
              ? <>&ldquo;vs estimate&rdquo; reads compare that published sold price to the estimate midpoint, so at most houses they include the buyer&rsquo;s premium.</>
              : <>&ldquo;vs estimate&rdquo; reads are taken at the hammer, since estimates are set on hammer.</>} Small samples are flagged
            where they occur.{footnote ? ` ${footnote}` : ''}
          </p>
          <p className="nt-back">
            <Link href="/blog" className="lx-pill lx-pill--sm"><Flick size={11} style={{ transform: 'scaleX(-1)', marginLeft: 0 }} /> All notes</Link>
          </p>
        </article>
      </div>
      <Colophon record={null} />
    </div>
  );
}
