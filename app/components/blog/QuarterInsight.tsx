import Link from 'next/link';
import ArtistNav from '../ArtistNav';
import PlateImg from '../PlateImg';
import NoteThumb from './NoteThumb';
import { cutWords } from './text';
import { Colophon } from '../Terminal';
import { formatPrice, httpsImg, sizedImg } from '../../utils';
import { ARTIST_LABEL } from '../../constants';
import { EditorialStyle } from './Editorial';
import { P, H, B, NoteHead, NoteBody, NoteNav } from './Note';
import { makerHref } from '../../lib/entity/retired';

export { P, H, B };

/** `id` is the lot's own id on lectr: with it the row opens the lot (/lot?id=)
 *  and `img` is that lot's own photo, copied from the corpus record of the
 *  same id. The maker keeps a second, quieter link in the row's meta line. */
export interface TopSale { title: string; priceUsd: number; house: string; date: string; maker: string; id?: string; img?: string }
export interface Mover { label: string; chgPct: number; n: number; slug?: string }

/* The note's grammar lives in Editorial.tsx (nt-*) and its parts in Note.tsx. */

/** the market as a reader says it ("Watches", never the data key "watch") */
const MARKET_LABEL: Record<string, string> = { watch: 'Watches', watches: 'Watches', art: 'Art', design: 'Design', sports: 'Sports', science: 'Science', tcg: 'TCG', pop: 'Pop culture' };
const marketLabel = (m: string) => MARKET_LABEL[m] ?? (m.charAt(0).toUpperCase() + m.slice(1));

const saleDay = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** one cited lot: its photo, its title (opens the lot), house · day · maker, the price */
function LotRow({ s }: { s: TopSale }) {
  const href = s.id ? `/lot?id=${encodeURIComponent(s.id)}` : makerHref(s.maker);
  const makerName = ARTIST_LABEL[s.maker];
  return (
    <li className="nt-lot">
      <Link href={href} className="nt-lot-ph" tabIndex={-1} aria-hidden>
        {(s.house || s.title).charAt(0)}
        {s.img && <NoteThumb src={sizedImg(httpsImg(s.img), 160)} size={56} />}
      </Link>
      <Link href={href} className="nt-lot-t" title={s.title}><span className="nt-t-s">{cutWords(s.title, 48)}</span><span className="nt-t-l">{cutWords(s.title, 110)}</span></Link>
      <span className="nt-lot-m">
        {s.house} · {saleDay(s.date)}
        {s.id && makerName ? <> · <Link href={makerHref(s.maker)}>{makerName}</Link></> : null}
      </span>
      <span className="nt-lot-v">{formatPrice(s.priceUsd)}</span>
    </li>
  );
}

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
  const slug = `${quarter.toLowerCase().replace(' ', '-')}-${market === 'watch' ? 'watches' : market}`;
  const allMovers = [...(movers || []), ...(coolers || [])];
  const SHOWN = 5;
  // the makers this note discusses, in its own order: the movers it ranks, then the makers of its top lots
  const noteMakers: { slug: string; label: string }[] = [];
  for (const m of allMovers) if (m.slug && !noteMakers.some(x => x.slug === m.slug)) noteMakers.push({ slug: m.slug, label: m.label });
  for (const t of topSales) if (t.maker && ARTIST_LABEL[t.maker] && !noteMakers.some(x => x.slug === t.maker)) noteMakers.push({ slug: t.maker, label: ARTIST_LABEL[t.maker] });
  return (
    <div className="terminal-shell" style={{ minHeight: '100vh', background: 'var(--color-bg)', color: 'var(--color-fg)', fontFamily: 'var(--font-sans), sans-serif' }}>
      <EditorialStyle />
      <ArtistNav activeSlug="blog" />
      <div className="nt-page">
        {/* No author: the notes carry no byline in the data, and none is invented. */}
        <NoteHead title={title} market={marketLabel(market)} date={date} asOf={asOf} asOfNote={asOfNote}>
          <p className="nt-dek">{dek}</p>
        </NoteHead>

        {/* the quarter's four figures — one card. Green and red are the page's
            own call (tone): good or bad for the reader. */}
        <figure className="lx-figure nt-wrap" aria-label={`${quarter} at a glance`}>
          <div className="nt-stats">
            {stats.map(s => (
              <div key={s.label} className="lx-stat">
                <span className="lx-stat-k">{s.label}</span>
                <span className={s.tone === 'up' ? 'lx-stat-v is-good' : s.tone === 'down' ? 'lx-stat-v is-bad' : 'lx-stat-v'}>{s.value}</span>
                {s.sub && <span className="lx-stat-s" title={s.sub}>{s.sub}</span>}
              </div>
            ))}
          </div>
          <figcaption className="nt-cap">{quarter} · prices include the buyer&rsquo;s premium</figcaption>
        </figure>

        <article className="nt-wrap nt-art">
          {headline && (
            <>
              {/* the lot of the quarter: the photo on a white plate, one caption
                  row (title, price; house and sale under it), then its paragraph */}
              <figure className="lx-figure nt-plate">
                <div className="nt-plate-frame">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <PlateImg src={headline.image} alt={headline.caption} referrerPolicy="no-referrer" loading="eager" decoding="async" />
                </div>
                <figcaption className="nt-plate-cap">
                  <h2 className="nt-plate-t">{headline.caption}</h2>
                  <span className="nt-plate-v">{formatPrice(headline.priceUsd)}</span>
                  <p className="nt-plate-m">Sold at {headline.house} · {headline.saleLine}</p>
                </figcaption>
              </figure>
              <p className="nt-p">{headline.para}</p>
            </>
          )}

          <NoteBody>{children}</NoteBody>

          <div className="nt-after">
            <h2 className="nt-h2">The top of the market</h2>
            <ul className="nt-lots">
              {topSales.slice(0, SHOWN).map(s => <LotRow key={s.title + s.priceUsd} s={s} />)}
            </ul>
            {topSales.length > SHOWN && (
              <details className="nt-more nt-more--swap">
                <summary>Show all {topSales.length} lots</summary>
                <ul className="nt-lots">
                  {topSales.slice(SHOWN).map(s => <LotRow key={s.title + s.priceUsd} s={s} />)}
                </ul>
              </details>
            )}

            {allMovers.length ? (
              <>
                <h2 className="nt-h2">Movers</h2>
                <p className="nt-mv-head"><span>Maker</span><span>{moversHeader}</span></p>
                <ul className="nt-mvs">
                  {allMovers.map(m => (
                    <li key={m.label} className="nt-mv">
                      <span className="nt-mv-n">
                        {m.slug ? <Link href={makerHref(m.slug)} className="nt-link">{m.label}</Link> : m.label}
                        <span className="nt-mv-s">{m.n.toLocaleString('en-US')} sales</span>
                      </span>
                      <span className={m.chgPct >= 0 ? 'nt-mv-v is-good' : 'nt-mv-v is-bad'}>{m.chgPct >= 0 ? '+' : '−'}{Math.abs(Math.round(m.chgPct))}%</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}

            <details className="nt-more">
              <summary>About these figures</summary>
              <p className="nt-foot">
                Figures cover the {market} sales lectr tracked in {quarter} ({months}) — our coverage, not the
                entire market. Prices are premium-inclusive as published by the houses; {basis === 'sold'
                  ? <>&ldquo;vs estimate&rdquo; reads compare that published sold price to the estimate midpoint, so at most houses they include the buyer&rsquo;s premium.</>
                  : <>&ldquo;vs estimate&rdquo; reads are taken at the hammer, since estimates are set on hammer.</>} Small samples are flagged
                where they occur.{asOf && asOfNote ? ` Figures as of ${asOf}: ${asOfNote}.` : ''}{footnote ? ` ${footnote}` : ''}
              </p>
            </details>

            <NoteNav slug={slug} makers={noteMakers} />
          </div>
        </article>
      </div>
      <Colophon record={null} />
    </div>
  );
}
