import type { Metadata } from 'next';
import Link from 'next/link';
import ArtistNav from '../components/ArtistNav';
import { Colophon } from '../components/Terminal';
import Flick from '../components/Flick';
import { POSTS } from './posts';
import { seoMeta } from '../lib/seo';

export const metadata: Metadata = seoMeta({
  title: 'Notes from the desk',
  description: 'Writing from lectr — how the pricing engine works, what the market data actually says, and what we got wrong on the way.',
  path: '/blog',
  image: '/og/page/blog.png',
});


function fmtLong(date: string): string {
  return new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}
function fmtShort(date: string): string {
  return new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric', timeZone: 'UTC' });
}

/* The notes shelf — ONE design at every width (Nov 30 2026, the one-shot
   pass; it was a ledger on a desk and twelve bordered cards on a phone):
   the newest note as the one featured card, then every other note as a
   ledger row — its date as a quiet prefix, its title, a two-line dek — and
   the corrections register as the ledger's last row. Built from the shared
   layer (app/lectr-system.css: lx-h1, lx-lede, lx-card, lx-pill, lx-kicker).
   Injected via __html — raw-text <style> children with quotes break
   hydration on prerendered pages (LotPage's convention). */
const BLOG_CSS = `
.bx-wrap{max-width:860px;margin:0 auto;padding:0 var(--gutter)}
.bx-head{padding-bottom:var(--s-5);margin-bottom:var(--s-6);border-bottom:1px solid var(--lx-line)}
.bx-head .lx-lede{margin-top:var(--s-4)}
.bx-lead{display:block;text-decoration:none;color:inherit;transition:border-color .18s ease}
.bx-lead:hover{border-color:var(--color-border-mid)}
.bx-lead .lx-h2{margin:var(--s-2) 0 var(--s-3);max-width:24ch}
.bx-lead-dek{margin:0;font-size:var(--t-prose);line-height:1.55;color:var(--lx-ink-2);max-width:62ch}
.bx-lead-go{margin-top:var(--s-5)}
.bx-list{margin-top:var(--s-7)}
.bx-list .lx-sec-head{margin-bottom:0;border-bottom:0}
.bx-row{display:grid;grid-template-columns:104px minmax(0,1fr) auto;gap:2px var(--s-5);align-items:baseline;min-height:56px;padding:var(--s-4) 0;border-top:1px solid var(--lx-line);text-decoration:none;color:inherit}
.bx-row:last-child{border-bottom:1px solid var(--lx-line)}
.bx-row-date{font-size:var(--t-cap);line-height:1.4;color:var(--lx-ink-3);font-variant-numeric:tabular-nums;white-space:nowrap}
.bx-row-t{grid-column:2;margin:0;font-family:var(--font-sans),sans-serif;font-size:var(--t-sub);font-weight:400;letter-spacing:-0.012em;line-height:1.25;color:var(--lx-ink)}
.bx-row:hover .bx-row-t{text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:4px;text-decoration-color:var(--color-border-mid)}
.bx-row:focus-visible,.bx-lead:focus-visible{outline:2px solid var(--lx-ink);outline-offset:4px;border-radius:4px}
.bx-row-dek{grid-column:2;margin:4px 0 0;font-size:var(--t-ui);line-height:1.5;color:var(--lx-ink-2);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.bx-row-go{grid-column:3;grid-row:1;color:var(--lx-ink-3)}
@media (max-width:640px){
  .bx-head{margin-bottom:var(--s-5)}
  .bx-list{margin-top:var(--s-6)}
  .bx-row{grid-template-columns:minmax(0,1fr);gap:2px}
  .bx-row-t,.bx-row-dek{grid-column:1}
  .bx-row-t{font-size:17px}
  .bx-row-go{display:none}
}
`;

export default function BlogIndex() {
  // newest first — the featured card is the freshest note on the desk
  const posts = [...POSTS].sort((a, b) => b.date.localeCompare(a.date));
  const [lead, ...rest] = posts;
  return (
    <div className="terminal-shell" style={{ minHeight: '100vh', background: 'var(--color-bg)', color: 'var(--color-fg)', fontFamily: 'var(--font-sans), sans-serif' }}>
      <style dangerouslySetInnerHTML={{ __html: BLOG_CSS }} />
      <ArtistNav activeSlug="blog" />
      <div style={{ paddingTop: 28, paddingBottom: 60 }}>
        <header className="bx-wrap">
          <div className="bx-head">
            <h1 className="lx-h1">What the data taught us.</h1>
            <p className="lx-lede">
              {POSTS.length} notes on file · occasional writing on how lectr reads the auction market —
              the methods, the measurements, and the wrong turns we kept the receipts for.
            </p>
          </div>
        </header>

        <section className="bx-wrap" aria-label="Notes">
          {/* the one card on the page: the newest note */}
          <Link href={lead.href ?? `/blog/${lead.slug}`} className="lx-card bx-lead">
            <span className="lx-kicker">Latest · {fmtLong(lead.date)}</span>
            <h2 className="lx-h2">{lead.title}</h2>
            <p className="bx-lead-dek">{lead.dek}</p>
            <span className="lx-pill lx-pill--ink bx-lead-go">Read the note <Flick size={12} style={{ marginLeft: 0 }} /></span>
          </Link>

          {/* every other note — one ledger at every width */}
          <div className="bx-list">
            <div className="lx-sec-head">
              <div><h2 className="lx-h3">More notes</h2></div>
            </div>
            {rest.map(p => (
              <Link key={p.slug} href={p.href ?? `/blog/${p.slug}`} className="bx-row">
                <span className="bx-row-date">{fmtShort(p.date)}</span>
                <h3 className="bx-row-t">{p.title}</h3>
                <p className="bx-row-dek">{p.dek}</p>
                <span className="bx-row-go" aria-hidden><Flick size={13} /></span>
              </Link>
            ))}
            {/* the integrity shelf — the corrections register, the ledger's standing last row */}
            <Link href="/blog/corrections" className="bx-row">
              <span className="bx-row-date">Standing</span>
              <h3 className="bx-row-t">Corrections register</h3>
              <p className="bx-row-dek">We keep the receipts — a dated log of when a published figure was reconciled to the live build.</p>
              <span className="bx-row-go" aria-hidden><Flick size={13} /></span>
            </Link>
          </div>
        </section>
      </div>
      <Colophon record={null} />
    </div>
  );
}
