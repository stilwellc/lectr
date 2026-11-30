import FigCap from '../FigCap';

/* ── THE EDITORIAL LAYER (blog-scoped) — NORTH STAR magazine grammar
   (docs/NORTHSTAR_UI.md): feature notes open on a designed initial and
   carry one lifted sentence between paragraphs. No serif, no new fonts,
   no new colors — the drop cap is Inter at low weight seated on the
   cream cell-chip plate, the pull is light and tight behind a 2px ink
   rule. Injected via __html per the blog index's convention (raw-text
   <style> children with quotes break hydration on prerendered pages). ── */
const EDITORIAL_CSS = `
/* THE DROP CAP — the first letter of the note's FIRST paragraph (and only
   that one) as a large light initial on a cream plate with a 1px hairline.
   Impact through lightness: weight 320, never bold, never serif. A quarterly
   note's first paragraph is its lot-of-the-quarter paragraph; a note without
   that plate opens on its lede paragraph. */
.lectr-dropcap::first-letter,
.nt-art:not(.nt-art--plate) .nt-lede::first-letter{
  float:left;
  font-family:var(--font-sans),sans-serif;
  font-weight:320;
  font-size:58px;
  line-height:1;
  letter-spacing:-0.02em;
  color:var(--color-fg);
  background:var(--color-bg-deep);
  border:1px solid var(--hairline);
  border-radius:10px;
  padding:10px 14px 12px;
  margin:5px 14px 0 0;
}
/* THE PULL — one existing sentence, lifted verbatim between paragraphs:
   Inter 330, tight leading, a 2px ink left rule. Ink only — the lamp
   stays with the market. */
.lectr-pull{
  margin:30px 0 28px;
  padding:2px 0 2px 22px;
  border-left:2px solid var(--color-fg);
  font-family:var(--font-sans),sans-serif;
  font-size:clamp(21px,2.4vw,25px);
  font-weight:330;
  letter-spacing:-0.018em;
  line-height:1.32;
  color:var(--color-fg);
}
/* THE NOTE (Nov 30 2026, the one-shot pass) — one reading column for every
   note, built from the shared layer's tokens (app/lectr-system.css): prose
   17px/1.55 on a 640px measure (about 70 characters), in-note heads 28px at
   weight 350, stats as the system stat cell, figures as the system figure,
   tables as the system table. A phone keeps 16px gutters and reads a lot
   table as stacked rows (title, then house and price), never a side scroll. */
.nt-wrap{max-width:688px;margin:0 auto;padding:0 24px}
.nt-head{margin-bottom:var(--s-5)}
.nt-head .lx-kicker{margin-bottom:var(--s-3)}
.nt-head .lx-kicker a{color:inherit;text-decoration:none}
.nt-head .lx-kicker a:hover{color:var(--color-fg)}
.nt-head .lx-h2{margin-bottom:var(--s-4)}
.nt-byline{margin:0 0 var(--s-4)}
.nt-byline .k,.nt-byline .v{display:block}
.nt-byline .s{display:block;margin-top:2px;font-size:var(--t-cap);line-height:1.4;color:var(--color-text-muted);max-width:26ch}
.nt-p{font-size:var(--t-prose);line-height:1.55;color:var(--color-text-secondary);margin:0 0 var(--s-4)}
.nt-h2{font-family:var(--font-sans),sans-serif;font-size:28px;font-weight:350;letter-spacing:-0.02em;line-height:1.15;color:var(--color-fg);margin:var(--s-7) 0 14px;text-wrap:balance}
.nt-fig{margin-top:var(--s-5);margin-bottom:var(--s-6)}
.nt-stats{padding:var(--s-5) 0;border-top:1px solid var(--lx-line);border-bottom:1px solid var(--lx-line)}
.nt-plate{margin:var(--s-6) 0 var(--s-6)}
.nt-plate-frame{border-radius:var(--r-card);overflow:hidden;border:1px solid var(--lx-line);background:var(--color-bg-elevated);display:flex;align-items:center;justify-content:center;min-height:220px;max-height:460px;margin-bottom:var(--s-4)}
.nt-plate-frame img{width:100%;max-height:460px;object-fit:contain;display:block;padding:18px}
.nt-plate .nt-p{margin-bottom:0}
/* a link from a note to live data: ink, a visible mid-grey underline, the flick */
.nt-link{color:var(--color-fg);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px;text-decoration-color:color-mix(in srgb,var(--color-fg) 45%,transparent)}
.nt-link:hover{text-decoration-color:var(--color-fg)}
.nt-link svg{color:var(--color-text-muted)}
.nt-table{margin:var(--s-1) 0 var(--s-2)}
.nt-table thead th{white-space:normal;vertical-align:bottom}
.nt-table th:first-child,.nt-table td:first-child{padding-left:0}
.nt-table th:last-child,.nt-table td:last-child{padding-right:0}
.nt-table .sub .nt-link{color:var(--color-text-secondary)}
.nt-foot{font-size:var(--t-cap);line-height:1.6;color:var(--color-text-muted);margin:var(--s-6) 0 0;border-top:1px solid var(--lx-line);padding-top:14px}
.nt-back{margin:var(--s-5) 0 0}
@media (min-width:641px){
  .nt-stats{grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:var(--s-5)}
}
@media (max-width:640px){
  .nt-wrap{padding:0 16px}
  .nt-h2{font-size:24px;margin-top:var(--s-6)}
  .nt-plate-frame{min-height:180px}
  .nt-table--lots thead{display:none}
  .nt-table--lots,.nt-table--lots tbody{display:block}
  .nt-table--lots tbody tr{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 12px;align-items:baseline;padding:12px 0;border-bottom:1px solid var(--lx-line)}
  .nt-table--lots tbody tr:last-child{border-bottom:0}
  .nt-table--lots tbody td{display:block;padding:0;border:0}
  .nt-table--lots tbody td:first-child{grid-column:1 / -1}
  .nt-table--lots tbody td:nth-child(2){font-size:var(--t-cap);color:var(--color-text-muted)}
}
/* FIG. duality — FigCap is light-mode furniture (it renders nothing in
   dark), so every plate that adopts the numbered folio keeps a plain
   twin carrying the same words for the dark archive. */
html[data-lectr-light] .lectr-fig-dark{display:none}
/* mobile — the initial drops to two lines tall, the pull runs full width */
@media (max-width:768px){
  .lectr-dropcap::first-letter,.nt-art:not(.nt-art--plate) .nt-lede::first-letter{font-size:36px;padding:6px 10px 8px;margin:4px 10px 0 0;border-radius:8px}
  .lectr-pull{margin:26px 0 24px;padding-left:16px;font-size:20px}
}
`;

/** One <style> per feature page — the engine post and QuarterInsight both mount it. */
export function EditorialStyle() {
  return <style dangerouslySetInnerHTML={{ __html: EDITORIAL_CSS }} />;
}

/** A key sentence lifted from the prose below/above it — verbatim, never new
 *  copy. aria-hidden: the sentence already exists in the reading order. */
export function PullQuote({ children }: { children: React.ReactNode }) {
  return <aside className="lectr-pull" aria-hidden>{children}</aside>;
}

export { FigCap };
