import type { Metadata } from 'next';
import Link from 'next/link';
import ArtistNav from '../components/ArtistNav';
import { Colophon } from '../components/Terminal';
import Flick from '../components/Flick';
import NotesShelf from '../components/blog/NotesShelf';
import { POSTS } from './posts';
import { seoMeta } from '../lib/seo';

export const metadata: Metadata = seoMeta({
  title: 'Notes from the desk',
  description: 'Writing from lectr — how the pricing engine works, what the market data actually says, and what we got wrong on the way.',
  path: '/blog',
  image: '/og/page/blog.png',
});


/* The notes shelf — a published index (Dec 2026 upgrade). Market chips, the
   newest note as the one feature card (its lot-of-the-quarter photo, three of
   its own figures), every other note as a cell with its photo, a market and a
   date, a title and ONE line of dek — one column on a phone, two on a desk —
   and the corrections register as the shelf's standing last row. The shelf is
   app/components/blog/NotesShelf.tsx; the data is ./posts.
   Injected via __html — raw-text <style> children with quotes break
   hydration on prerendered pages (LotPage's convention). */
const BLOG_CSS = `
.bx-page{padding-top:32px;padding-bottom:48px}
.bx-wrap{max-width:1040px;margin:0 auto;padding:0 var(--gutter)}
.bx-head{display:flex;align-items:flex-end;justify-content:space-between;gap:var(--s-4) var(--s-7);flex-wrap:wrap;margin-bottom:var(--s-5)}
.bx-head .lx-h1{font-size:48px;line-height:1.04}
.bx-head .lx-lede{max-width:44ch;font-size:15.5px;line-height:1.5}
.bx-filter{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 var(--s-5)}
.bx-filter .lx-chip{flex:none;min-height:36px;padding:0 14px;font-size:13.5px}
.bx-filter .lx-chip:active{transform:scale(.97)}
.bx-meta{display:flex;align-items:center;gap:8px;min-width:0;font-size:12.5px;line-height:1.3;color:var(--lx-ink-3);white-space:nowrap;font-variant-numeric:tabular-nums}
.bx-meta .lx-chip{min-height:26px;padding:0 10px;color:var(--lx-ink)}
.bx-meta-m{color:var(--lx-ink)}

.bx-lead{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);border:1px solid var(--lx-line);border-radius:20px;background:var(--lx-raised);overflow:hidden;text-decoration:none;color:inherit;transition:border-color .18s ease}
.bx-lead:hover,.bx-cell:hover{border-color:var(--color-border-mid,var(--lx-ink-3))}
.bx-lead:active,.bx-cell:active{background:color-mix(in srgb,var(--lx-ink) 4%,var(--lx-raised))}
.bx-corr:active .bx-corr-t{opacity:.7}
.bx-lead:focus-visible,.bx-cell:focus-visible,.bx-corr:focus-visible{outline:2px solid var(--lx-ink);outline-offset:3px}
.bx-lead-img{position:relative;display:flex;align-items:center;justify-content:center;min-height:380px;border-right:1px solid var(--lx-line);color:var(--lx-ink-3)}
.bx-lead-img img{position:absolute;inset:0;width:100%;height:100%;box-sizing:border-box;object-fit:contain;padding:28px;background:var(--lx-plate,#fff)}
.bx-lead-img img,.bx-cell-img img{transition:opacity .2s ease}
.bx-lead-img img[data-wait],.bx-cell-img img[data-wait]{opacity:0}
.bx-lead-body{display:flex;flex-direction:column;justify-content:center;gap:14px;padding:36px;min-width:0}
.bx-lead-t{margin:0;font-family:var(--font-sans),sans-serif;font-size:32px;font-weight:330;letter-spacing:-0.022em;line-height:1.1;color:var(--lx-ink);text-wrap:balance}
.bx-lead-dek{font-size:15.5px;line-height:1.5;color:var(--lx-ink-2);display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}
.bx-lead-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;padding-top:14px;border-top:1px solid var(--lx-line)}
.bx-stat{display:flex;flex-direction:column;gap:4px;min-width:0}
.bx-stat-v{font-family:var(--font-mono),monospace;font-size:20px;letter-spacing:-0.035em;line-height:1.1;color:var(--lx-ink);font-variant-numeric:tabular-nums}
.bx-stat-k{font-size:12.5px;line-height:1.3;color:var(--lx-ink-3)}
.bx-lead-go{align-self:flex-start;margin-top:4px}

.bx-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:12px}
.bx-cell{display:grid;grid-template-columns:96px minmax(0,1fr);gap:16px;align-items:center;min-height:120px;padding:12px;border:1px solid var(--lx-line);border-radius:var(--r-card);background:var(--lx-raised);text-decoration:none;color:inherit;transition:border-color .18s ease}
/* an odd last cell takes the row, so the grid never ends on a hole */
.bx-cell:last-child:nth-child(odd){grid-column:1 / -1}
.bx-cell-img{position:relative;display:flex;align-items:center;justify-content:center;width:96px;height:96px;border-radius:12px;border:1px solid var(--lx-line);background:var(--lx-raised);overflow:hidden;color:var(--lx-ink-3)}
.bx-cell-img img{position:absolute;inset:0;width:100%;height:100%;box-sizing:border-box;object-fit:contain;padding:6px;background:var(--lx-plate,#fff)}
.bx-cell-body{display:flex;flex-direction:column;gap:6px;min-width:0}
.bx-cell-t{margin:0;font-family:var(--font-sans),sans-serif;font-size:17px;font-weight:400;letter-spacing:-0.012em;line-height:1.25;color:var(--lx-ink);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.bx-dek-s{display:none !important}
.bx-cell-dek{font-size:13.5px;line-height:1.4;color:var(--lx-ink-2);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}

.bx-corr{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:64px;margin-top:var(--s-6);padding:14px 2px;border-top:1px solid var(--lx-line);border-bottom:1px solid var(--lx-line);text-decoration:none;color:inherit}
.bx-corr-t{display:block;font-size:16px;line-height:1.3;color:var(--lx-ink)}
.bx-corr-s{display:block;margin-top:3px;font-size:13px;line-height:1.4;color:var(--lx-ink-3)}
.bx-corr svg{flex:none;color:var(--lx-ink-3)}
.bx-corr:hover .bx-corr-t{text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:4px}

@media (max-width:860px){
  .bx-lead{grid-template-columns:minmax(0,1fr)}
  .bx-lead-img{min-height:0;aspect-ratio:2 / 1;border-right:0;border-bottom:1px solid var(--lx-line)}
}
/* touch layouts (the shell shows its tab bar up to a tablet): 44px targets */
@media (max-width:1024px),(pointer:coarse){
  .bx-filter .lx-chip{min-height:44px;min-width:44px;justify-content:center}
}
@media (max-width:640px){
  /* ~80px of clear ground under the page for the phone tab bar */
  .bx-page{padding-top:20px;padding-bottom:64px}
  .bx-head{display:block;margin-bottom:var(--s-4)}
  .bx-head .lx-lede{margin-top:10px;font-size:15px !important}
  .bx-filter{margin:0 0 var(--s-4);gap:8px 6px}
  .bx-filter .lx-chip{padding:0 13px}
  .bx-lead{border-radius:var(--r-card)}
  .bx-lead-img{aspect-ratio:16 / 10}
  .bx-lead-img img{padding:16px}
  .bx-lead-body{gap:12px;padding:16px}
  .bx-lead-t{font-size:22px;line-height:1.16;letter-spacing:-0.015em}
  .bx-lead-dek{font-size:15px;-webkit-line-clamp:4}
  .bx-lead-stats{padding-top:12px}
  .bx-stat-v{font-size:17px}
  .bx-lead-go{display:none}
  .bx-grid{grid-template-columns:minmax(0,1fr);gap:10px;margin-top:10px}
  .bx-cell{grid-template-columns:72px minmax(0,1fr);gap:12px;min-height:96px;padding:11px}
  .bx-cell-img{width:72px;height:72px;border-radius:10px}
  .bx-cell-img img{padding:4px}
  .bx-cell-body{gap:4px}
  .bx-cell-t{font-size:16px;-webkit-line-clamp:3}
  .bx-dek-l{display:none !important}
  .bx-dek-s{display:-webkit-box !important}
  .bx-corr{margin-top:var(--s-5)}
}
@media (prefers-reduced-motion:reduce){
  .bx-page *{transition:none !important}
  .bx-filter .lx-chip:active{transform:none}
}
`;

export default function BlogIndex() {
  // newest first — the feature card is the freshest note on the desk
  const posts = [...POSTS].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <div className="terminal-shell" style={{ minHeight: '100vh', background: 'var(--color-bg)', color: 'var(--color-fg)', fontFamily: 'var(--font-sans), sans-serif' }}>
      <style dangerouslySetInnerHTML={{ __html: BLOG_CSS }} />
      <ArtistNav activeSlug="blog" />
      <div className="bx-page">
        <header className="bx-wrap bx-head">
          <h1 className="lx-h1">What the data taught us.</h1>
          <p className="lx-lede">
            {POSTS.length} notes on file — a review of each market every quarter, and the methods
            behind the numbers.
          </p>
        </header>

        <section className="bx-wrap" aria-label="Notes">
          <NotesShelf posts={posts} />
          {/* the integrity shelf — the corrections register, the standing last row */}
          <Link href="/blog/corrections" className="bx-corr">
            <span>
              <span className="bx-corr-t">Corrections register</span>
              <span className="bx-corr-s">We keep the receipts — a dated log of every published figure we reconciled.</span>
            </span>
            <Flick size={14} />
          </Link>
        </section>
      </div>
      <Colophon record={null} />
    </div>
  );
}
