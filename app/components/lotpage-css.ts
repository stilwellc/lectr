/**
 * lotpage-css.ts — the catalogue-page stylesheet (moved out of LotPage.tsx,
 * perf wave W27): the entity, ref, book and sub pages print LOTPAGE_CSS for
 * the comp-row ledger grammar, and importing it from LotPage pulled the
 * whole lot page (and what it imports) into their bundles.
 *
 * (Nov 30 2026, the one-shot pass) rebuilt on the shared layer
 * (app/lectr-system.css): its type sizes, weights, spacing and roles; the
 * verdict rail; the facts row in the stat grammar; one quiet pill skin for
 * the actions; a designed phone layout. Every class name the other pages and
 * the tests read is kept.
 */

/* The copy button styles itself (id-guarded head injection, LotCard's
   pattern) — it mounts inside ComparableModal too, where LOTPAGE_CSS never
   renders. Also concatenated into LOTPAGE_CSS so the prerendered flagged
   pages carry it in their first HTML. The quiet pill skin (lectr-system
   .lx-pill), no gold. */
export const COPY_BTN_STYLE_ID = 'lectr-lot-copy-style';
export const COPY_BTN_CSS = `
.lectr-lot-copy{display:inline-flex;align-items:center;justify-content:center;gap:7px;background:var(--color-bg-elevated, var(--color-bg));border:1px solid var(--color-border-mid, var(--color-border));color:var(--color-fg);border-radius:999px;padding:10px 18px;font-family:var(--font-sans), sans-serif;font-size:14px;font-weight:450;letter-spacing:0;line-height:1;white-space:nowrap;cursor:pointer;transition:background var(--duration-fast) var(--ease-signature),color var(--duration-fast) var(--ease-signature)}
.lectr-lot-copy:hover{background:var(--color-hover-item, rgba(0,0,0,.04))}
.lectr-lot-copy:active{transform:scale(0.98)}
.lectr-lot-copy[data-copied=true]{background:var(--color-hover-item, rgba(0,0,0,.04));color:var(--color-fg)}
`;

/* The catalogue-page layout. Injected via dangerouslySetInnerHTML — raw-text
   <style> children with quotes break hydration on prerendered pages
   (see RecordBand/ComparableModal); __html serializes raw, deterministic. */
// exported for RefPage, which reuses the comp-row ledger grammar
export const LOTPAGE_CSS = COPY_BTN_CSS + `
.lectr-lot{padding-block:26px 64px}
.lectr-lot-grid{display:grid;grid-template-columns:minmax(0,42%) minmax(0,1fr);column-gap:44px;row-gap:26px;align-items:start}
/* ≥900px the two columns are independent flows: the certificate column
   carries the comps ledger under the leader rows, and provenance / the grade
   ladder ride the plate column. ≤899px the wrappers dissolve
   (display:contents) and CSS order restores the single-column reading order:
   plate → certificate → provenance → ladder → comps. */
.lectr-lot-cola,.lectr-lot-colb{min-width:0}
@media (min-width:900px){
  .lectr-lot-cola{position:sticky;top:84px;align-self:start}
}
/* the plate head — quiet sentence case over a single hairline with crop-mark
   dots at the rule ends (registration grammar) */
.lectr-lot-head{position:relative;padding-top:14px;border-top:1px solid var(--hairline);font-size:var(--t-label, 13px);font-weight:400;letter-spacing:0;color:var(--color-text-muted);display:flex;justify-content:space-between;gap:8px 18px;flex-wrap:wrap;margin-bottom:12px}
.lectr-lot-head::before,.lectr-lot-head::after{content:"";position:absolute;top:-2px;width:3px;height:3px;border-radius:50%;background:var(--color-border-mid)}
.lectr-lot-head::before{left:-1.5px}
.lectr-lot-head::after{right:-1.5px}
.lectr-lot-head .no{color:var(--color-text-muted);font-weight:400;font-variant-numeric:tabular-nums}
/* the lot's name: the system title, light */
.lectr-lot-title{font-size:var(--t-title, clamp(28px,3vw,40px));font-weight:var(--w-display, 320);letter-spacing:-0.02em;line-height:1.1;color:var(--color-fg);margin:0 0 6px;text-wrap:balance}
/* a catalogue sentence in the title field steps down so the whole title prints once, in two or three lines */
.lectr-lot-title.lectr-lot-title-long{font-size:clamp(22px,2.3vw,28px);line-height:1.18;text-wrap:pretty}
.lectr-lot-title.lectr-lot-title-xlong{font-size:clamp(18px,1.6vw,21px);font-weight:350;letter-spacing:-0.01em;line-height:1.3;text-wrap:pretty}
.lectr-lot-medium{font-size:var(--t-ui, 14px);color:var(--color-text-muted);line-height:1.5;margin:2px 0 0;max-width:68ch}
.lectr-lot-leaders{margin-top:16px;border-top:1px solid var(--hairline);padding-top:4px}
/* the -row/-k/-v/-fill/-sub family serves PlayerPage */
.lectr-lot-row{display:flex;align-items:baseline;gap:10px;padding:10px 0;font-size:var(--t-ui, 14px)}
.lectr-lot-k{color:var(--color-text-muted)}
.lectr-lot-fill{flex:1;border-bottom:1px dotted var(--color-border-mid);transform:translateY(-3px)}
.lectr-lot-v{font-weight:500;font-variant-numeric:tabular-nums;color:var(--color-fg);white-space:nowrap}
.lectr-lot-v.up{color:var(--color-up)}
.lectr-lot-v.down{color:var(--color-down-text, var(--color-down))}
.lectr-lot-sub{font-size:var(--t-cap, 12.5px);font-weight:400;color:var(--color-text-muted);margin-right:2px;white-space:nowrap}
/* the monogram plate (no photograph, or the photograph failed) */
.lectr-lot-mono{display:flex;align-items:center;justify-content:center;background:var(--color-bg-elevated)}
.lectr-lot-monorules{position:absolute;top:10px;left:12px;right:12px;height:1px;background:var(--hairline)}
.lectr-lot-monoglyph{font-size:64px;font-weight:300;color:var(--color-text-faint);letter-spacing:-0.02em;line-height:1}
/* the photograph: the frame takes the image's own shape (no cover crop, no
   fixed box), sits on the mat with no second ground under it */
.lectr-lot .ray-plate-mat{padding:18px;margin-bottom:0}
.lectr-lot .ray-plate-img{height:auto;min-height:140px;display:flex;align-items:center;justify-content:center;background:transparent;outline:none}
.lectr-lot .ray-plate-img img{width:100%;height:auto;max-height:min(64vh,560px);object-fit:contain}
/* light mode: no grey inset gradient under a white-ground photograph */
html[data-lectr-light] .lectr-lot .ray-plate-img::after{display:none}
.lectr-lot .ray-plate-img.lectr-lot-mono{height:220px;background:var(--color-bg-elevated)}
.lectr-lot .ray-plate-img.lectr-lot-skel-block{height:380px}
.lectr-lot .ray-plate-cap{margin-top:12px;border-top:1px solid var(--hairline);padding-top:10px;font-size:var(--t-cap, 12.5px);font-weight:400;letter-spacing:0;line-height:1.45;color:var(--color-text-muted);text-align:left;text-wrap:pretty}
/* ── the actions: one ink pill, the rest one quiet skin ── */
.lectr-lot-ctas{display:flex;flex-wrap:wrap;gap:var(--s-2, 8px);margin-top:var(--s-4, 16px)}
.lectr-lot-ctas .lectr-lot-copy{min-height:40px;padding:0 18px}
/* Follow (FollowButton, a shared component) wears the same quiet pill here */
.lectr-lot-ctas .ray-call-btn{min-height:40px;padding:0 18px;border:1px solid var(--color-border-mid, var(--hairline));border-radius:999px;background:var(--color-bg-elevated, var(--color-bg)) !important;color:var(--color-fg) !important;box-shadow:none !important;font-size:var(--t-ui, 14px);font-weight:450;letter-spacing:0;line-height:1;white-space:nowrap;justify-content:center}
.lectr-lot-ctas .ray-call-btn:hover,.lectr-lot-ctas .lx-pill:not(.lx-pill--ink)[aria-pressed=true],.lectr-lot-ctas .ray-call-btn[aria-pressed=true]{background:var(--color-hover-item, rgba(28,25,23,.04)) !important}
.lectr-lot-comps{margin-top:var(--s-8, 72px)}
.lectr-lot-comps-head{position:relative;padding-top:9px;border-top:1px solid var(--hairline);font-size:var(--t-cap, 12.5px);font-weight:400;letter-spacing:0;text-transform:none;color:var(--color-text-muted);display:flex;justify-content:space-between;gap:8px 18px;flex-wrap:wrap}
.lectr-lot-comps-head .ctx{color:var(--color-text-muted);font-weight:400}
/* ── the comp row (shared with Ref / Sub / entity pages) ── */
.lectr-lot-comp{display:flex;align-items:center;gap:14px;min-height:56px;padding:10px 2px;border-bottom:1px solid var(--hairline-soft);text-decoration:none;color:inherit;transition:background var(--duration-fast) var(--ease-signature)}
.lectr-lot-comp:hover{background:var(--color-hover-item)}
.lectr-lot-comp-i{font-family:var(--font-mono),monospace;font-size:11px;color:var(--color-text-faint);font-variant-numeric:tabular-nums;width:18px;text-align:right;flex-shrink:0}
.lectr-lot-comp-thumb{width:40px;height:40px;flex-shrink:0;position:relative;overflow:hidden;border-radius:8px;background:var(--color-bg-elevated);border:1px solid var(--hairline);display:flex;align-items:center;justify-content:center}
.lectr-lot-comp-thumb span{font-family:var(--font-sans), sans-serif;font-style:normal;font-weight:400;font-size:16px;line-height:1;color:var(--color-text-faint)}
.lectr-lot-comp-thumb img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.lectr-lot-comp-t{flex:1;min-width:0}
.lectr-lot-comp-title{font-size:var(--t-ui, 14px);font-weight:450;color:var(--color-fg);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lectr-lot-comp-meta{font-size:var(--t-cap, 12.5px);color:var(--color-text-muted);margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lectr-lot-comp-p{font-family:var(--font-mono),monospace;font-size:var(--t-data, 13px);font-weight:500;font-variant-numeric:tabular-nums;color:var(--color-fg);flex-shrink:0;text-align:right}
/* the median row: a faint wash and the word */
.lectr-lot-comp.is-median{background:color-mix(in srgb, var(--color-fg) 5%, transparent);margin-inline:-8px;padding-inline:10px;border-radius:8px;border-bottom-color:transparent}
.lectr-lot-comp-tag{display:block;margin-top:4px;font-family:var(--font-sans), sans-serif;font-size:11.5px;font-weight:400;color:var(--color-text-muted)}
.lectr-lot-quiet{padding:34px 0;text-align:center;color:var(--color-text-muted);font-size:var(--t-ui, 14px)}
.lectr-lot-skel-block{background:var(--color-bg-elevated);border-radius:4px}
@media (prefers-reduced-motion: no-preference){
  .lectr-lot-skel-block{animation:lectrLotPulse 1.4s ease-in-out infinite}
  @keyframes lectrLotPulse{0%,100%{opacity:1}50%{opacity:0.45}}
}
.lectr-lot-skelrow{display:flex;align-items:center;gap:14px;min-height:56px;padding:10px 2px;border-bottom:1px dotted var(--color-border-mid)}
/* ── lot-only rules — scoped under .lectr-lot (or a class only this page
   renders), so the shared comp-ledger grammar above is all the other pages
   take ── */
/* THE FACTS — House / Hammers / the money / Category in the system stat
   grammar (.lx-stats > .lx-stat), at a fact's size: every value ink, the
   money one step heavier (it is the fact the decision turns on) */
.lectr-lot-byline{margin:var(--s-5, 24px) 0 0}
.lectr-lot-facts.lx-stats{grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:var(--s-4, 16px) var(--s-5, 24px)}
.lectr-lot-facts .lx-stat{gap:3px}
.lectr-lot-facts .lx-stat-v{font-size:17px;font-weight:400;letter-spacing:-0.01em;line-height:1.3;color:var(--color-fg)}
.lectr-lot-facts .lectr-lot-fact-money .lx-stat-v{font-weight:500}
.lectr-lot-facts .lx-stat-s{margin-top:1px}
.lectr-lot .lectr-lot-leaders{border-top:none;padding-top:0;margin-top:var(--s-5, 24px)}
.lectr-lot .ns-ledger-row{padding:11px 0}
.lectr-lot-lk{font-size:var(--t-ui, 14px);color:var(--color-text-muted);flex:none}
.lectr-lot-lval{display:flex;align-items:baseline;justify-content:flex-end;gap:10px;min-width:0;text-align:right}
.lectr-lot-lsub{font-size:var(--t-cap, 12.5px);font-weight:400;color:var(--color-text-muted);white-space:normal;min-width:0;text-wrap:pretty}
.lectr-lot-lv{font-size:var(--t-ui, 14px);font-weight:500;font-variant-numeric:tabular-nums;color:var(--color-fg);white-space:nowrap;flex:none}
.lectr-lot-lv.up{color:var(--color-up)}
.lectr-lot-lv.down{color:var(--color-down-text, var(--color-down))}
/* (W23) a long sub WRAPS IN PLACE between label and figure; the figure never wraps away from it */
.lectr-lot .ns-ledger-row>.lectr-lot-lval{flex:0 1 auto}
/* ── THE VERDICT — the call (or the value) as a plate: label, figure, one
   money rail, the honest line. Left-aligned. The ground is the signal. ── */
.lectr-lot-read{min-height:0;padding:22px 24px 20px;border-radius:var(--r-card, 16px);margin:var(--s-5, 24px) 0 0}
.ns-cell-color.lectr-lot-read:not(.vd-call-cell){text-align:left;align-items:stretch}
.lectr-lot-read .ns-cell-label{font-size:var(--t-label, 13px);font-weight:400;margin:0}
.lectr-lot-read-stat{font-family:var(--font-mono),monospace;font-size:clamp(34px,3.4vw,44px);font-weight:500;letter-spacing:-0.02em;line-height:1;font-variant-numeric:tabular-nums;margin:10px 0 0}
.lectr-lot-read-how{display:block;margin-top:8px;font-size:var(--t-cap, 12.5px);line-height:1.45;color:rgba(253,252,252,.72)}
.lectr-lot-read .ns-cell-body{font-size:var(--t-ui, 14px);font-weight:400;letter-spacing:0;line-height:1.5;max-width:none;margin-top:14px}
/* the rail: one axis in dollars (hammer), positions linear */
.lectr-lot-rail{position:relative;margin:20px 0 0}
.lectr-lot-rail-plot{position:relative;height:var(--rail-h, 18px)}
.lectr-lot-rail-axis{position:absolute;left:0;right:0;top:var(--rail-y, 9px);height:1px;background:rgba(253,252,252,.4)}
.lectr-lot-rail-bar{position:absolute;top:calc(var(--rail-y, 9px) - 4px);height:9px;border-radius:var(--r-bar, 2px);background:rgba(253,252,252,.24)}
.lectr-lot-rail-tick{position:absolute;top:var(--rail-y, 9px);width:0;height:0;display:flex;align-items:center;justify-content:center}
.lectr-lot-g{display:block;flex:none;box-sizing:border-box;color:#FDFCFC}
.lectr-lot-g.is-bid{width:10px;height:10px;border-radius:50%;background:currentColor}
.lectr-lot-g.is-comps{width:10px;height:10px;border-radius:50%;border:1.5px solid currentColor}
.lectr-lot-g.is-walk{width:3px;height:16px;border-radius:1px;background:currentColor}
.lectr-lot-g.is-ask{width:8px;height:8px;border:1.5px solid currentColor;transform:rotate(45deg)}
.lectr-lot-g.is-likely{width:14px;height:8px;border-radius:2px;background:rgba(253,252,252,.3)}
.lectr-lot-rail-lab{position:absolute;display:inline-flex;align-items:center;gap:6px;height:22px;font-size:var(--t-cap, 12.5px);line-height:1;color:rgba(253,252,252,.78);white-space:nowrap}
.lectr-lot-rail-lab[data-anchor=mid]{transform:translateX(-50%)}
.lectr-lot-rail-lab b,.lectr-lot-rail-legend b{font-family:var(--font-mono),monospace;font-weight:500;color:#FDFCFC;font-variant-numeric:tabular-nums}
.lectr-lot-rail-basis{display:block;margin-top:8px;font-size:11.5px;line-height:1.4;color:rgba(253,252,252,.6)}
/* phone: the labels leave the bar and stack under it as a small legend, in axis order */
.lectr-lot-rail-legend{display:none;list-style:none;margin:12px 0 0;padding:0}
.lectr-lot-rail-legend li{display:flex;align-items:center;gap:10px;padding:5px 0;font-size:var(--t-cap, 12.5px);line-height:1.3;color:rgba(253,252,252,.78)}
.lectr-lot-rail-legend li+li{border-top:1px solid rgba(253,252,252,.12)}
.lectr-lot-rail-legend .g{flex:none;width:16px;height:16px;display:flex;align-items:center;justify-content:center}
.lectr-lot-rail-legend b{margin-left:auto;padding-left:10px;white-space:nowrap}
/* the one status sentence under the plate: where the bid sits against the walk-away */
.lectr-lot-status{margin:var(--s-3, 12px) 0 0;font-size:var(--t-body, 15px);line-height:1.5;color:var(--color-fg);max-width:62ch;text-wrap:pretty}
.lectr-lot-status.is-bad{color:var(--color-down-text, var(--color-down))}
.lectr-lot-status .is-good{color:var(--color-up)}
/* no engine read: said once, where the plate would be */
.lectr-lot .lectr-lot-noread{margin-top:var(--s-5, 24px)}
/* section heads — quiet kicker + light head on a registration plate */
.lectr-lot-shead{display:flex;justify-content:space-between;align-items:flex-end;gap:8px 18px;flex-wrap:wrap;padding-top:var(--s-4, 16px)}
.lectr-lot-shead .ns-kicker,.lectr-lot-shead .lx-kicker{margin-bottom:4px}
.lectr-lot-h2{font-size:clamp(20px,2.2vw,24px);font-weight:350;letter-spacing:-0.015em;line-height:1.2;color:var(--color-fg);margin:0}
.lectr-lot-shctx{font-size:var(--t-cap, 12.5px);line-height:1.45;color:var(--color-text-muted);padding-bottom:2px;max-width:46ch}
.lectr-lot .lectr-lot-comp{border-bottom:1px dotted var(--color-border-mid)}
.lectr-lot .lectr-lot-comp.is-median{border-bottom-color:transparent}
/* (W29) the engine's other works, after the comparables — the group's own kicker */
.lectr-lot-ow{padding-top:22px}
.lectr-lot-ow:first-child{padding-top:10px}
.lectr-lot-ow .ns-kicker,.lectr-lot-ow .lx-kicker{margin-bottom:2px}
.lectr-lot .lectr-lot-note{padding:14px 16px;margin-top:14px}
/* (W11) the head's catalogue id holds one line */
.lectr-lot-cert .lectr-lot-head{flex-wrap:nowrap}
.lectr-lot-cert .lectr-lot-head>span:first-child{flex:none;max-width:70%}
.lectr-lot-head .no{min-width:0;flex:0 1 auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
/* the quiet "more" under a paper-trail section (ladder fold, dossier link) */
.lectr-lot-more{display:inline-flex;align-items:center;gap:4px;min-height:40px;margin-top:6px;padding:4px 0;background:none;border:none;font:inherit;font-size:var(--t-ui, 14px);font-weight:450;color:var(--color-fg);cursor:pointer;text-decoration:underline;text-decoration-color:var(--color-border-mid);text-underline-offset:4px}
.lectr-lot-more:hover{text-decoration-color:currentColor}
.lectr-lot-comp[aria-current] .lectr-lot-comp-title{color:var(--color-fg)}
.lectr-lot-comp[aria-current]{background:var(--color-hover-item)}
@media (max-width:899px){
  .lectr-lot{padding-block-start:14px}
  .lectr-lot-grid{grid-template-columns:minmax(0,1fr);row-gap:var(--s-5, 24px)}
  .lectr-lot-cola,.lectr-lot-colb{display:contents}
  /* dissolved wrappers make the sections grid items — kill the auto
     min-content floor or a nowrap comp title widens the page */
  .lectr-lot-grid>*{min-width:0}
  .lectr-lot-cola>.ray-plate-mat{order:1}
  .lectr-lot-cert{order:2}
  .lectr-lot-prov,.lectr-lot-record{order:3}
  .lectr-lot-ladder{order:4}
  .lectr-lot-pool{order:5}
  /* inside the grid the row-gap already separates the sections — the two
     together make the phone rhythm (--s-7) */
  .lectr-lot-grid .lectr-lot-comps{margin-top:var(--s-5, 24px)}
  .lectr-lot .ray-plate-img img{max-height:46vh}
  .lectr-lot .ray-plate-img.lectr-lot-mono{height:160px}
  .lectr-lot .ray-plate-img.lectr-lot-skel-block{height:260px}
  .lectr-lot-monoglyph{font-size:44px}
  /* narrow screens: subs wrap, rows may stack, values ellipsize */
  .lectr-lot-row{flex-wrap:wrap}
  .lectr-lot-sub{white-space:normal}
  .lectr-lot-v{max-width:100%;overflow:hidden;text-overflow:ellipsis}
  .lectr-lot-lv{max-width:100%;overflow:hidden;text-overflow:ellipsis}
  .lectr-lot-read-stat{font-size:34px}
}
/* ── PHONE, designed: the photograph, the title, the price facts and the top
   of the verdict in the first screen ── */
@media (max-width:640px){
  .lectr-lot{padding-block-start:8px}
  .lectr-lot-grid{row-gap:var(--s-4, 16px)}
  /* no mat, no caption (the lot number and the house print in the head and the facts) */
  .lectr-lot .ray-plate-mat{padding:0;border:0;background:none}
  .lectr-lot .ray-plate-cap{display:none}
  .lectr-lot .ray-plate-img{min-height:0}
  .lectr-lot .ray-plate-img img{max-height:38vh}
  .lectr-lot .ray-plate-img.lectr-lot-mono{height:112px}
  .lectr-lot .ray-plate-img.lectr-lot-skel-block{height:38vh}
  .lectr-lot-head{padding-top:10px;margin-bottom:8px}
  .lectr-lot-title{font-size:28px}
  .lectr-lot-title.lectr-lot-title-long{font-size:22px}
  .lectr-lot-title.lectr-lot-title-xlong{font-size:18px}
  .lectr-lot-byline{margin-top:var(--s-4, 16px)}
  .lectr-lot-facts.lx-stats{grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--s-3, 12px) var(--s-4, 16px)}
  /* the money first: it is what the decision turns on */
  .lectr-lot-facts .lectr-lot-fact-money{order:-1}
  .lectr-lot-facts .lx-stat-v{font-size:16px}
  .lectr-lot-read{padding:18px 16px 16px;margin-top:var(--s-4, 16px)}
  .lectr-lot-rail{margin-top:16px}
  .lectr-lot-rail-plot{--rail-h:18px !important;--rail-y:9px !important}
  .lectr-lot-rail-lab{display:none}
  .lectr-lot-rail-legend{display:block}
  /* the primary takes the row; the quiet four share the one beneath */
  .lectr-lot-ctas>.lx-pill--ink{flex:1 0 100%}
  .lectr-lot-ctas>:not(.lx-pill--ink){flex:1 1 auto;min-height:44px;padding:0 10px !important;gap:6px;font-size:13px}
  .lectr-lot-shctx{max-width:none}
  .lectr-lot-comp.is-median{margin-inline:-6px;padding-inline:8px}
  /* (W23) a row with a sentence-long sub reads label + figure on one line
     and the sub under them as its caption */
  .lectr-lot .ns-ledger-row.lectr-lot-lrow-long{display:grid;grid-template-columns:auto minmax(0,1fr);column-gap:16px;row-gap:3px;align-items:baseline}
  .lectr-lot-lrow-long>.lectr-lot-lval{display:contents}
  .lectr-lot-lrow-long .lectr-lot-lv{grid-column:2;grid-row:1;justify-self:end}
  .lectr-lot-lrow-long .lectr-lot-lsub{grid-column:1/-1;grid-row:2;margin:0}
}
`;
