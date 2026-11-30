/**
 * lotpage-css.ts — the catalogue-page stylesheet (moved out of LotPage.tsx,
 * perf wave W27): the entity, ref, book and sub pages print LOTPAGE_CSS for
 * the comp-row ledger grammar, and importing it from LotPage pulled the
 * whole lot page (and what it imports) into their bundles.
 *
 * (Nov 30 2026, the upgrade) the lot page is a product page: a photograph
 * plate (sticky on a desk), the title, a compact facts strip, THE VERDICT as a
 * decision card (the call on a coloured head; bid / ask / walk-away / comps in
 * one row; one position bar; one status sentence), "The numbers" card, the
 * comparable sales as a photo list, and a related row. On a phone the primary
 * action rides the one bar fixed to the foot of the screen. The shared comp-row grammar
 * (.lectr-lot-comp*, -shead, -h2, the -row family) other pages print is kept;
 * everything new is lot-only (.lp-*, or scoped under .lectr-lot).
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
/* THE FIGURES AND THE POSITION BAR — the decision card's money row (one cell per figure, each with its glyph) and
   the one track under it. The comps sheet (ComparableModal) prints the same row, so the rules ship on their own. */
export const FIGURES_CSS = `
.lp-v-nums{display:grid;grid-template-columns:repeat(var(--lp-n, 3),minmax(0,1fr));gap:8px 14px;margin:0;padding:0}
.lp-v-num{display:flex;flex-direction:column;gap:4px;min-width:0;margin:0}
.lp-v-num-k{display:flex;align-items:center;gap:6px;font-size:12.5px;line-height:1.2;color:var(--lx-ink-2);white-space:nowrap}
.lp-v-num-v{font-family:var(--font-mono),monospace;font-size:22px;font-weight:500;letter-spacing:-0.02em;line-height:1.1;color:var(--lx-ink);font-variant-numeric:tabular-nums;white-space:nowrap}
.lp-v-num-v.is-good{color:var(--lx-good)}
.lp-v-num-v.is-bad{color:var(--lx-bad)}
.lp-v-num-s{font-size:11.5px;line-height:1.25;color:var(--lx-ink-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
/* the glyphs: one per figure, the same on the bar */
.lp-gk{flex:none;width:12px;height:14px;display:inline-flex;align-items:center;justify-content:center}
.lp-g{display:block;flex:none;box-sizing:border-box;color:var(--lx-ink)}
.lp-g.is-bid{width:11px;height:11px;border-radius:50%;background:currentColor}
.lp-g.is-comps{width:11px;height:11px;border-radius:50%;border:2px solid currentColor;background:var(--lx-raised)}
.lp-g.is-walk{width:3px;height:14px;border-radius:1.5px;background:currentColor}
.lp-g.is-ask{width:8px;height:8px;border:2px solid currentColor;background:var(--lx-raised);transform:rotate(45deg)}
.lp-g.is-good{color:var(--lx-good)}
.lp-g.is-bad{color:var(--lx-bad)}
/* the position bar: one track in dollars, the room under the walk-away in green */
.lp-bar{position:relative;height:26px;margin:16px 6px 0}
.lp-bar-track{position:absolute;left:-6px;right:-6px;top:10px;height:6px;border-radius:3px;background:color-mix(in srgb, var(--lx-ink) 10%, transparent)}
.lp-bar-room{position:absolute;left:-6px;top:10px;height:6px;border-radius:3px 0 0 3px;background:color-mix(in srgb, var(--lx-good) 42%, transparent)}
.lp-bar-mark{position:absolute;top:13px;width:0;height:0;display:flex;align-items:center;justify-content:center}
.lp-bar-mark .lp-g.is-walk{height:22px}
.lp-bar-mark .lp-g.is-bid{width:13px;height:13px;box-shadow:0 0 0 2px var(--lx-raised)}
.lp-bar-mark[data-tick=bid]{z-index:2}
.lp-bar-cap{display:flex;justify-content:space-between;gap:12px;margin-top:4px;font-size:11.5px;line-height:1.35;color:var(--lx-ink-3)}
`;

export const LOTPAGE_CSS = COPY_BTN_CSS + FIGURES_CSS + `
/* ── SHARED with Ref / Sub / entity / book pages: do not rename ── */
/* the -row/-k/-v/-fill/-sub family serves PlayerPage */
.lectr-lot-row{display:flex;align-items:baseline;gap:10px;padding:10px 0;font-size:var(--t-ui, 14px)}
.lectr-lot-k{color:var(--color-text-muted)}
.lectr-lot-fill{flex:1;border-bottom:1px dotted var(--color-border-mid);transform:translateY(-3px)}
.lectr-lot-v{font-weight:500;font-variant-numeric:tabular-nums;color:var(--color-fg);white-space:nowrap}
.lectr-lot-v.up{color:var(--color-up)}
.lectr-lot-v.down{color:var(--color-down-text, var(--color-down))}
.lectr-lot-sub{font-size:var(--t-cap, 12.5px);font-weight:400;color:var(--color-text-muted);margin-right:2px;white-space:nowrap}
.lectr-lot-comps-head{position:relative;padding-top:9px;border-top:1px solid var(--hairline);font-size:var(--t-cap, 12.5px);font-weight:400;letter-spacing:0;text-transform:none;color:var(--color-text-muted);display:flex;justify-content:space-between;gap:8px 18px;flex-wrap:wrap}
.lectr-lot-comps-head .ctx{color:var(--color-text-muted);font-weight:400}
/* the comp row */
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
.lectr-lot-comp.is-median{background:color-mix(in srgb, var(--color-fg) 5%, transparent);margin-inline:-8px;padding-inline:10px;border-radius:8px;border-bottom-color:transparent}
.lectr-lot-comp-tag{display:block;margin-top:4px;font-family:var(--font-sans), sans-serif;font-size:11.5px;font-weight:400;color:var(--color-text-muted)}
.lectr-lot-comp[aria-current] .lectr-lot-comp-title{color:var(--color-fg)}
.lectr-lot-comp[aria-current]{background:var(--color-hover-item)}
.lectr-lot-quiet{padding:34px 0;text-align:center;color:var(--color-text-muted);font-size:var(--t-ui, 14px)}
.lectr-lot-skel-block{background:var(--color-bg-elevated);border-radius:4px}
@media (prefers-reduced-motion: no-preference){
  .lectr-lot-skel-block{animation:lectrLotPulse 1.4s ease-in-out infinite}
  @keyframes lectrLotPulse{0%,100%{opacity:1}50%{opacity:0.45}}
}
.lectr-lot-skelrow{display:flex;align-items:center;gap:14px;min-height:56px;padding:10px 2px;border-bottom:1px solid var(--hairline-soft)}
.lectr-lot-shead{display:flex;justify-content:space-between;align-items:flex-end;gap:8px 18px;flex-wrap:wrap;padding-top:var(--s-4, 16px)}
.lectr-lot-shead .ns-kicker,.lectr-lot-shead .lx-kicker{margin-bottom:4px}
.lectr-lot-h2{font-size:clamp(20px,2.2vw,24px);font-weight:350;letter-spacing:-0.015em;line-height:1.2;color:var(--color-fg);margin:0}
.lectr-lot-shctx{font-size:var(--t-cap, 12.5px);line-height:1.45;color:var(--color-text-muted);padding-bottom:2px;max-width:46ch}
.lectr-lot-more{display:inline-flex;align-items:center;gap:4px;min-height:44px;margin-top:6px;padding:4px 0;background:none;border:none;font:inherit;font-size:var(--t-ui, 14px);font-weight:450;color:var(--color-fg);cursor:pointer;text-decoration:underline;text-decoration-color:var(--color-border-mid);text-underline-offset:4px}
.lectr-lot-more:hover{text-decoration-color:currentColor}

/* ── THE LOT PAGE (lot-only from here) ── */
.lectr-lot{padding-block:20px 56px}
.lectr-lot-grid{display:grid;grid-template-columns:minmax(0,46fr) minmax(0,54fr);column-gap:56px;row-gap:24px;align-items:start}
.lectr-lot-cola,.lectr-lot-colb{min-width:0}
@media (min-width:700px){
  .lectr-lot-cola{position:sticky;top:calc(var(--lx-top, 64px) + 24px);align-self:start}
}
/* the photograph: contain, on a white plate */
.lp-photo{margin:0}
/* ONE PLATE for every photograph: a square (never taller than the screen
   leaves room for), the image contained and centred — a tall card, a wide
   autograph and a house thumbnail all sit on the same frame, and nothing
   moves when the photograph lands */
.lp-photo-plate{position:relative;box-sizing:border-box;display:flex;align-items:center;justify-content:center;aspect-ratio:1/1;max-height:max(300px,calc(100vh - var(--lx-top, 64px) - 250px));width:100%;padding:28px;border-radius:16px;background:#fff;border:1px solid var(--lx-line);overflow:hidden}
.lp-photo-plate img{display:block;flex:none;width:100%;height:100%;min-width:0;min-height:0;object-fit:contain}
.lp-photo-plate.is-mono{background:var(--lx-raised);aspect-ratio:3/2;flex-direction:column;gap:14px}
.lp-photo-ghost{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:44px;font-weight:300;line-height:1;color:#DDD9D4;pointer-events:none}
.lp-photo-plate img{position:relative}
.lp-photo-plate.lectr-lot-skel-block{border-radius:16px;border-color:transparent;background:var(--color-bg-elevated)}
/* dark: the photograph keeps its white ground (most are shot on white) but
   the plate and the picture dim together, so nothing glares and no seam shows */
html:not([data-lectr-light]) .lp-photo-plate:not(.is-mono):not(.lectr-lot-skel-block),html:not([data-lectr-light]) .lp-rel-img{filter:brightness(.88);border-color:transparent}
/* the desk's side card: the call and the two actions, under the photograph
   once the actions row has scrolled away */
.lp-side{display:none}
@media (min-width:700px){
  .lp-side{display:block;margin-top:14px;padding:14px 16px 16px;border:1px solid var(--lx-line);border-radius:16px;background:var(--lx-raised)}
}
@media (min-width:700px) and (prefers-reduced-motion: no-preference){
  .lp-side{animation:lpSideIn .2s ease both}
  @keyframes lpSideIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
}
.lp-side-call{display:flex;align-items:baseline;flex-wrap:wrap;gap:2px 9px;margin:0;font-size:15px;line-height:1.3;color:var(--lx-ink)}
.lp-side-call b{font-family:var(--font-mono),monospace;font-size:22px;font-weight:500;letter-spacing:-0.02em;font-variant-numeric:tabular-nums}
.lp-side-call[data-tone=good] b{color:var(--lx-good)}
.lp-side-call[data-tone=bad] b{color:var(--lx-bad)}
.lp-side-call[data-plain] b{font-family:var(--font-sans),sans-serif;font-size:17px;font-weight:500;letter-spacing:-0.01em}
.lp-side-status{margin:5px 0 0;font-size:13px;line-height:1.4;color:var(--lx-ink-2);text-wrap:pretty}
.lp-side-status.is-good{color:var(--lx-good)}
.lp-side-status.is-bad{color:var(--lx-bad)}
.lp-side-acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.lp-side-acts .lx-pill{min-height:44px;padding:0 16px}
.lp-side-acts .lx-pill--ink{flex:1 1 auto;min-width:0}
.lp-side-acts .lx-pill--ink>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lp-side .lp-watch[aria-pressed=true]{background:color-mix(in srgb, var(--lx-ink) 8%, transparent);border-color:transparent}
.lp-side .lp-max{margin-top:12px;padding:12px 0 0;border:0;border-top:1px solid var(--lx-line);border-radius:0;background:none}
.lp-side .lp-max-row{flex-wrap:wrap}
.lp-side .lp-max-field{flex:1 1 100%}
.lp-side .lp-max-row .lx-pill{flex:1 1 0}
.lp-mono{width:68px;height:68px;border-radius:50%;border:1px solid var(--color-border-mid, var(--lx-line));display:flex;align-items:center;justify-content:center;font-size:26px;font-weight:300;line-height:1;color:var(--lx-ink-3)}
.lp-mono-note{font-size:12.5px;color:var(--lx-ink-3)}
.lp-photo-cap{margin-top:12px;font-size:12.5px;line-height:1.45;color:var(--lx-ink-3);text-wrap:pretty}
/* maker · lot number, the title, the medium line */
.lp-head{display:flex;justify-content:space-between;align-items:baseline;gap:8px 16px;margin-bottom:8px;font-size:13px;line-height:1.4;color:var(--lx-ink-3)}
.lp-head a{color:var(--lx-ink-2);text-decoration:none}
.lp-head a:hover{text-decoration:underline;text-underline-offset:3px}
.lp-head .no{flex:none;font-variant-numeric:tabular-nums}
.lp-head>span:first-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lectr-lot-title{font-size:var(--t-title, clamp(28px,3vw,40px));font-weight:var(--w-display, 320);letter-spacing:-0.02em;line-height:1.1;color:var(--color-fg);margin:0 0 6px;text-wrap:balance}
.lectr-lot-title.lectr-lot-title-long{font-size:clamp(22px,2.3vw,28px);line-height:1.18;text-wrap:pretty}
.lectr-lot-title.lectr-lot-title-xlong{font-size:clamp(18px,1.6vw,21px);font-weight:350;letter-spacing:-0.01em;line-height:1.3;text-wrap:pretty}
.lectr-lot-medium{font-size:var(--t-ui, 14px);color:var(--color-text-muted);line-height:1.5;margin:4px 0 0;max-width:68ch;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.lectr-lot .lectr-lot-title[data-open],.lectr-lot .lectr-lot-medium[data-open],.lectr-lot .lp-meta-m[data-open]{display:block;-webkit-line-clamp:unset;white-space:normal;overflow:visible}
/* THE FACTS: one compact two-column strip */
.lp-facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:28px;margin:20px 0 0;padding:0;border-top:1px solid var(--lx-line)}
.lp-fact{min-width:0;margin:0;padding:11px 0 12px;border-bottom:1px solid var(--lx-line);display:flex;flex-direction:column;gap:2px}
.lp-fact-k{font-size:12.5px;line-height:1.3;color:var(--lx-ink-3)}
.lp-fact-v{font-size:15px;font-weight:450;line-height:1.3;color:var(--lx-ink);overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.lp-fact dd{margin:0}
/* a sold lot's result card already carries the price, the estimate and the day: the strip keeps the house and the category */
.lp-facts.is-sold>.lp-fact:nth-child(-n+2){display:none}
.lp-fact-s.is-soon{color:var(--lx-ink);font-weight:500}
.lp-fact-s{font-size:12.5px;line-height:1.35;color:var(--lx-ink-3);overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;text-wrap:pretty}
/* ── THE VERDICT: a decision card. The head is the signal (green good for
   the reader, red bad, ink for a value with no call); the body is the money. ── */
.lp-v{margin:20px 0 0;border-radius:16px;border:1px solid var(--lx-line);background:var(--lx-raised);overflow:hidden}
.lp-v-top{padding:18px 22px 20px;color:#FDFCFC;background:linear-gradient(180deg,#34302B 0%,#1D1A17 100%)}
.lp-v[data-tone=good] .lp-v-top{background:linear-gradient(180deg,#1F5632 0%,#143B22 100%)}
.lp-v[data-tone=bad] .lp-v-top{background:linear-gradient(180deg,#70291A 0%,#4C1A10 100%)}
.lp-v-label{display:flex;align-items:center;gap:8px;font-size:13px;line-height:1.3;color:rgba(253,252,252,.8)}
.lp-v-label::before{content:"";flex:none;width:7px;height:7px;border-radius:50%;background:rgba(253,252,252,.55)}
.lp-v[data-tone=good] .lp-v-label::before{background:#6FD79C}
.lp-v[data-tone=bad] .lp-v-label::before{background:#F39A88}
.lp-v-call{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 12px;margin-top:10px}
.lp-v .lectr-lot-read-stat{font-family:var(--font-mono),monospace;font-size:44px;font-weight:500;letter-spacing:-0.03em;line-height:1;font-variant-numeric:tabular-nums;margin:0;color:#FDFCFC}
.lp-v-words{font-size:21px;font-weight:350;letter-spacing:-0.01em;line-height:1.1;color:#FDFCFC}
.lp-v-say{font-size:28px;font-weight:400;letter-spacing:-0.02em;line-height:1.12;color:#FDFCFC;text-wrap:balance}
.lp-v-fact{margin:8px 0 0;font-size:14px;line-height:1.45;color:rgba(253,252,252,.8);text-wrap:pretty}
.lp-v-fact b{font-weight:500;color:#FDFCFC;white-space:nowrap}
/* (E1) THE ONE STORY: the sentence that reconciles the call with the walk-away, directly under the call */
.lp-v-story{margin-top:12px;padding-top:12px;border-top:1px solid rgba(253,252,252,.16);font-size:15px;line-height:1.45;color:rgba(253,252,252,.92);max-width:62ch}
.lp-v-top>.lp-v-fact+.lp-v-story{margin-top:10px}
#lp-verdict{scroll-margin-top:calc(var(--lx-top, 64px) + 48px)}
/* (E6) the call in one compact line under the title: a phone's first screen (hidden on a desk, where the card is beside the photograph) */
.lp-callm{display:none}
.lp-v-skel .lp-v-body{background:var(--lx-raised)}
.lp-v-body{padding:18px 22px 6px}
.lp-v-status{margin:14px 0 0;padding:10px 14px;border-radius:10px;background:color-mix(in srgb, var(--lx-ink) 5%, transparent);font-size:15px;line-height:1.4;color:var(--lx-ink);text-wrap:pretty}
.lp-v-status.is-bad{background:var(--lx-bad-wash);color:var(--lx-bad)}
.lp-v-status.is-good{background:var(--lx-good-wash);color:var(--lx-good)}
.lp-v-status small{display:block;margin-top:2px;font-size:12.5px;color:var(--lx-ink-3)}
.lp-v-odds{margin:12px 0 0;font-size:13px;line-height:1.45;color:var(--lx-ink-3)}
.lp-how{margin-top:12px;border-top:1px solid var(--lx-line)}
.lp-how>summary{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;cursor:pointer;list-style:none;font-size:13px;color:var(--lx-ink-2)}
.lp-how>summary::-webkit-details-marker{display:none}
.lp-how>summary::after{content:"";flex:none;width:7px;height:7px;margin-right:4px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:translateY(-2px) rotate(45deg)}
.lp-how[open]>summary::after{transform:translateY(2px) rotate(-135deg)}
.lp-how>summary:hover{color:var(--lx-ink)}
.lp-how>summary:focus-visible{outline:2px solid var(--lx-ink);outline-offset:2px;border-radius:6px}
.lp-how ul{list-style:none;margin:0;padding:0 0 14px}
.lp-how li{padding:5px 0;font-size:13px;line-height:1.5;color:var(--lx-ink-2);text-wrap:pretty}
.lp-how li b{font-weight:500;color:var(--lx-ink)}
/* no engine read: said once, where the card would be */
.lectr-lot .lectr-lot-noread{margin-top:20px}
/* ── the actions: one ink pill, the rest one quiet skin ── */
.lectr-lot-ctas{display:flex;flex-wrap:wrap;gap:var(--s-2, 8px);margin-top:var(--s-4, 16px)}
.lectr-lot-ctas>*{flex:1 1 0;min-width:0}
.lectr-lot-ctas .lx-pill--ink{flex:1 0 100%;min-height:50px;padding:0 22px;font-size:16px}
.lectr-lot-ctas .lx-pill:not(.lx-pill--ink){min-height:44px;padding:0 12px}
.lectr-lot-ctas .lectr-lot-copy{min-height:44px;padding:0 12px}
/* Follow (FollowButton, a shared component) wears the same quiet pill here */
.lectr-lot-ctas .ray-call-btn{min-height:44px;padding:0 12px;border:1px solid var(--color-border-mid, var(--hairline));border-radius:999px;background:var(--color-bg-elevated, var(--color-bg)) !important;color:var(--color-fg) !important;box-shadow:none !important;font-size:var(--t-ui, 14px);font-weight:450;letter-spacing:0;line-height:1;white-space:nowrap;justify-content:center}
.lectr-lot-ctas .ray-call-btn:hover,.lectr-lot-ctas .lx-pill:not(.lx-pill--ink)[aria-pressed=true],.lectr-lot-ctas .ray-call-btn[aria-pressed=true]{background:var(--color-hover-item, rgba(28,25,23,.04)) !important}
/* every control answers the keyboard and the press */
.lectr-lot a:focus-visible,.lectr-lot button:focus-visible,.lp-actionbar a:focus-visible,.lp-actionbar button:focus-visible{outline:2px solid var(--lx-ink);outline-offset:2px;border-radius:8px}
.lectr-lot .lx-pill:focus-visible,.lp-actionbar .lx-pill:focus-visible,.lectr-lot .lectr-lot-copy:focus-visible,.lectr-lot .ray-call-btn:focus-visible,.lectr-lot .lp-trail-btn:focus-visible{border-radius:999px}
.lectr-lot .lp-rel-card:focus-visible{border-radius:12px}
.lp-trail-btn:active,.lp-ctx-back:active,.lectr-lot .lectr-lot-comp:active,.lp-rel-card:active,.lp-max-stop:active,.lectr-lot-more:active{opacity:.6}
.lp-max-field:focus-within{box-shadow:0 0 0 3px color-mix(in srgb, var(--lx-ink) 12%, transparent)}
.lp-max-row .lx-pill:disabled{opacity:.4;pointer-events:none}
/* the phone action bar (the one thing fixed to the foot of the screen) */
.lp-actionbar,.lp-barspace{display:none}
/* ── THE FLOWS (round 2) ── */
/* the context row: the list this lot was opened from, the place in it, Previous / Next */
.lp-ctx{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;margin:-10px 0 6px}
.lp-ctx-back{display:inline-flex;align-items:center;gap:7px;min-width:0;min-height:44px;padding:0;border:0;background:none;cursor:pointer;font-family:var(--font-sans),sans-serif;font-size:13.5px;font-weight:450;line-height:1.2;color:var(--lx-ink-2);text-decoration:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lp-ctx-back:hover{color:var(--lx-ink)}
.lp-ctx-back>span{font-size:18px;line-height:1;transform:translateY(-1px)}
/* the way back is said ONCE: where the shell's top bar prints "‹ <parent>" (a phone), the page does not repeat it
   (the page reads which, after mount: data-lp-shellback; the width rule is the first paint's guess) */
@media (max-width:600px){.lp-ctx-back{display:none}}
[data-lp-shellback="1"] .lp-ctx-back{display:none}
[data-lp-shellback="0"] .lp-ctx-back{display:inline-flex}
.lp-trailnav{display:flex;align-items:center;gap:6px;flex:none}
.lp-trail-n{padding:0 10px;font-family:var(--font-mono),monospace;font-size:12.5px;font-variant-numeric:tabular-nums;color:var(--lx-ink-3);white-space:nowrap}
.lp-trail-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:36px;padding:0 14px;border:1px solid var(--color-border-mid, var(--lx-line));border-radius:999px;background:var(--lx-ground);font-size:13.5px;font-weight:450;line-height:1;color:var(--lx-ink);text-decoration:none;white-space:nowrap}
.lp-trail-btn>span{font-size:16px;line-height:1;transform:translateY(-1px)}
.lp-trail-btn:hover{background:var(--color-hover-item, rgba(28,25,23,.04))}
.lp-trail-btn:focus-visible{outline:2px solid var(--lx-ink);outline-offset:2px}
.lp-trail-btn[aria-disabled=true]{opacity:.32;pointer-events:none}
/* Watch, pressed */
.lectr-lot-ctas .lp-watch[aria-pressed=true],.lp-actionbar .lp-watch[aria-pressed=true]{background:color-mix(in srgb, var(--lx-ink) 8%, transparent) !important;border-color:transparent}
.lectr-lot-ctas .lp-watch[aria-pressed=true]{flex:1.7 1 0}
/* MY MAX: one inline control — the field (the walk-away offered), Save My max, Not now */
.lp-max{display:flex;flex-direction:column;gap:10px;margin:12px 0 0;padding:14px 16px 10px;border:1px solid var(--lx-line);border-radius:16px;background:var(--lx-raised)}
.lp-max-h{display:flex;align-items:baseline;flex-wrap:wrap;gap:2px 10px;font-size:12.5px;line-height:1.35;color:var(--lx-ink-3)}
.lp-max-h b{font-size:15px;font-weight:500;color:var(--lx-ink)}
.lp-max-row{display:flex;align-items:center;gap:8px}
.lp-max-field{flex:1 1 0;min-width:0;display:flex;align-items:center;gap:6px;height:48px;padding:0 14px;border:1px solid var(--color-border-mid, var(--lx-line));border-radius:12px;background:var(--lx-ground);cursor:text}
.lp-max-field:focus-within{border-color:var(--lx-ink)}
.lp-max-field[data-bad]{border-color:var(--lx-bad)}
.lp-max-field i{font-style:normal;font-family:var(--font-mono),monospace;font-size:16px;color:var(--lx-ink-3)}
.lp-max-field input{flex:1;min-width:0;width:100%;border:0;outline:0;padding:0;background:none;font-family:var(--font-mono),monospace;font-size:17px;font-weight:500;color:var(--lx-ink);font-variant-numeric:tabular-nums}
.lp-max-row .lx-pill{flex:none;min-height:48px;padding:0 16px;font-size:14.5px}
.lp-max-f{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:12.5px;line-height:1.35;color:var(--lx-ink-3)}
.lp-max-err{color:var(--lx-bad)}
.lp-max-stop{flex:none;min-height:44px;padding:0;border:0;background:none;font:inherit;color:var(--lx-ink-2);text-decoration:underline;text-decoration-color:var(--color-border-mid);text-underline-offset:3px;cursor:pointer;white-space:nowrap}
.lp-max-stop:hover{color:var(--lx-ink)}
.lp-max-acts{flex:none;display:inline-flex;align-items:center;gap:16px}
.lp-how-rec{display:inline-flex;align-items:center;gap:5px;min-height:44px;margin:-8px 0 4px;font-size:13px;font-weight:450;color:var(--lx-ink);text-decoration:underline;text-decoration-color:var(--color-border-mid);text-underline-offset:4px}
.lp-how-rec:hover{text-decoration-color:currentColor}
/* the ways on: after the hammer, a withdrawn lot, a lot that is not on the book */
.lp-next{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
.lp-next .lx-pill{min-height:44px;padding:0 18px}
.lp-over{margin-top:20px;padding:16px 18px 18px;border:1px solid var(--lx-line);border-radius:16px;background:var(--lx-raised)}
.lp-over p{margin:0;font-size:15px;line-height:1.45;color:var(--lx-ink);text-wrap:pretty}
.lp-dead{max-width:520px;padding:40px 0 96px}
.lp-dead h1{margin:0 0 8px;font-size:clamp(22px,3vw,30px);font-weight:340;letter-spacing:-0.02em;line-height:1.15;color:var(--lx-ink)}
.lp-dead p{margin:0;font-size:15px;line-height:1.5;color:var(--lx-ink-2)}
.lp-dead .lp-next{margin-top:22px}
.lp-meta-m{display:none}
.lp-row[data-whole]{cursor:default}
/* ── sections under the verdict ── */
.lp-sec-h{display:flex;justify-content:space-between;align-items:baseline;gap:4px 16px;flex-wrap:wrap;margin:0 0 12px}
.lp-sec-h h2{margin:0;font-size:20px;font-weight:350;letter-spacing:-0.015em;line-height:1.25;color:var(--lx-ink)}
.lp-sec-h>span{font-size:12.5px;line-height:1.4;color:var(--lx-ink-3)}
/* THE NUMBERS: label left (one basis line under it), value right */
.lp-nums{margin-top:36px}
.lp-nums-list{border:1px solid var(--lx-line);border-radius:16px;background:var(--lx-raised);padding:2px 20px}
.lp-row{display:flex;align-items:center;justify-content:space-between;gap:20px;min-height:54px;padding:10px 0;border-top:1px solid var(--lx-line)}
.lp-row:first-child{border-top:0}
.lp-row-k{display:flex;flex-direction:column;gap:2px;min-width:0;font-size:14px;line-height:1.35;color:var(--lx-ink)}
.lp-row-k small{font-size:12.5px;line-height:1.4;color:var(--lx-ink-3);text-wrap:pretty}
.lp-row-v{flex:none;max-width:58%;text-align:right;font-family:var(--font-mono),monospace;font-size:14px;font-weight:500;line-height:1.35;color:var(--lx-ink);font-variant-numeric:tabular-nums;white-space:nowrap}
.lp-row-v.is-text{font-family:var(--font-sans),sans-serif;font-weight:450;white-space:normal;text-wrap:balance}
.lp-row-v.up{color:var(--lx-good)}
.lp-row-v.down{color:var(--lx-bad)}
.lp-row-v a{color:inherit;text-decoration:none}
.lp-row-v a:hover{text-decoration:underline;text-underline-offset:3px}
.lp-nums-more{display:none;min-height:44px}
/* the evidence sections */
.lectr-lot-comps{margin-top:40px}
.lectr-lot .lectr-lot-shead{padding-top:0;align-items:baseline}
.lectr-lot .lectr-lot-h2{font-size:20px}
.lectr-lot .lectr-lot-comp{gap:14px;min-height:68px;padding:9px 0;border-bottom:1px solid var(--lx-line)}
.lectr-lot .lectr-lot-comp:hover{background:transparent}
.lectr-lot .lectr-lot-comp:hover .lectr-lot-comp-title{text-decoration:underline;text-underline-offset:3px;text-decoration-color:var(--color-border-mid)}
.lectr-lot .lectr-lot-comp-thumb{width:52px;height:52px;border-radius:10px;background:var(--lx-raised);border-color:var(--lx-line)}
.lectr-lot .lectr-lot-comp-thumb img{object-fit:contain}
/* a long comp title: two lines, cut at a word (never mid-word); the whole of it is the row's own page */
.lectr-lot .lectr-lot-comp-title{font-size:14.5px;font-weight:450;white-space:normal;display:-webkit-box !important;-webkit-line-clamp:2;-webkit-box-orient:vertical;line-height:1.3;text-wrap:pretty}
.lectr-lot .lectr-lot-comp-p{font-size:14px}
.lectr-lot .lectr-lot-comp.is-median{margin-inline:-10px;padding-inline:10px;border-radius:12px;border-bottom-color:transparent;background:color-mix(in srgb, var(--lx-ink) 5%, transparent)}
.lectr-lot .lectr-lot-comp-tag{display:inline-flex;align-items:center;justify-content:center;margin:5px 0 0 auto;padding:2px 8px;border-radius:999px;background:var(--lx-ink);color:var(--lx-ground);font-size:11px;font-weight:450;line-height:1.4}
.lectr-lot .lectr-lot-comp-p{display:flex;flex-direction:column;align-items:flex-end}
.lectr-lot .lectr-lot-comp.is-bare{min-height:56px}
.lp-showall{margin-top:14px;width:100%;min-height:44px}
.lp-nums:has(.lp-nums-list:empty){display:none}
.lectr-lot-ow{padding-top:22px}
.lectr-lot-ow:first-child{padding-top:10px}
.lectr-lot-ow .ns-kicker,.lectr-lot-ow .lx-kicker{margin-bottom:2px}
.lectr-lot .lectr-lot-note{padding:14px 16px;margin-top:14px}
/* ── related lots: a photo-card row across the page ── */
.lp-rel{margin-top:64px;padding-top:28px;border-top:1px solid var(--lx-line)}
.lp-rel-row{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:24px}
.lp-rel-card{display:flex;flex-direction:column;gap:4px;min-width:0;text-decoration:none;color:inherit}
.lp-rel-img{position:relative;aspect-ratio:4/3;margin-bottom:6px;border-radius:12px;background:#fff;border:1px solid var(--lx-line);overflow:hidden;display:flex;align-items:center;justify-content:center}
.lp-rel-img>span{font-size:22px;font-weight:300;color:#A8A29B}
.lp-rel-img img{position:absolute;inset:0;width:100%;height:100%;padding:12px;box-sizing:border-box;object-fit:contain}
@media (prefers-reduced-motion: no-preference){.lp-how>summary::after{transition:transform .18s ease}.lp-rel-img img{transition:transform .25s ease}}
@media (hover:hover){.lp-rel-card:hover .lp-rel-img img{transform:scale(1.03)}}
.lp-rel-t{font-size:14px;font-weight:450;line-height:1.35;color:var(--lx-ink);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.lp-rel-m{font-size:12.5px;line-height:1.4;color:var(--lx-ink-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lp-rel-card .lx-signal{align-self:flex-start;margin-top:4px}
@media (min-width:641px){.lp-rel-card:nth-child(n+5){display:none}}
/* TABLET (700–899): still two columns — the photograph on a narrower plate
   beside the decision, so the call is on the first screen */
@media (max-width:899px){
  .lectr-lot{padding-block-start:12px}
  .lectr-lot-grid{grid-template-columns:minmax(0,38fr) minmax(0,62fr);column-gap:28px;row-gap:20px}
  .lectr-lot-grid>*{min-width:0}
  .lp-photo-plate{padding:18px}
  .lectr-lot-title{font-size:clamp(24px,3.6vw,30px)}
  .lp-rel-row{grid-template-columns:repeat(3,minmax(0,1fr))}
  .lp-rel-card:nth-child(n+4){display:none}
  .lp-bar-cap>span:first-child{display:none}
}
@media (max-width:699px){
  .lectr-lot-grid{grid-template-columns:minmax(0,1fr)}
  .lp-photo-plate{aspect-ratio:auto;height:min(44vh,400px);max-height:none;padding:20px}
  .lp-photo-plate.is-mono{height:200px}
}
/* PHONE CHROME (one column). Two slim bars and nothing else: the place in the list (Previous · 3 of 24 · Next)
   sticks under the top bar, and the action bar (Bid / View + Watch) is the only thing fixed to the foot of the
   screen. The shell hides its tab bar on a lot, so --lx-tabbar-h is 0 here. */
@media (max-width:699px){
  .lectr-lot-ctas>.lp-in-bar{display:none}
  .lp-actionbar{display:flex;flex-direction:column;gap:10px;position:fixed;left:0;right:0;bottom:var(--lx-tabbar-h, 0px);z-index:41;padding:8px 16px calc(8px + env(safe-area-inset-bottom, 0px));background:var(--lx-ground);border-top:1px solid var(--lx-line)}
  .lp-actionbar-row{display:flex;align-items:center;gap:8px}
  .lp-actionbar .lx-pill{min-height:48px}
  .lp-actionbar-row .lx-pill--ink{flex:1 1 0;min-width:0;padding:0 14px;font-size:15.5px}
  /* a long house name ("Bid at Huggins & Scott") prints whole: a size down, the Watch pill a little tighter */
  .lp-actionbar-row .lx-pill--ink[data-long]{font-size:14px;padding:0 10px;letter-spacing:-0.01em}
  .lp-actionbar-row .lx-pill--ink[data-long]+.lp-actionbar-save{padding:0 14px}
  .lp-actionbar-row .lx-pill--ink>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .lp-actionbar .lp-actionbar-save{flex:none;padding:0 18px;gap:9px}
  .lp-watch-2{display:flex;flex-direction:column;align-items:flex-start;gap:3px;line-height:1}
  .lp-watch-2 b{font-size:13.5px;font-weight:500}
  .lp-watch-2 small{font-size:11.5px;color:var(--lx-ink-2);font-variant-numeric:tabular-nums;white-space:nowrap}
  .lp-barspace{display:block;height:calc(65px + env(safe-area-inset-bottom, 0px))}
  /* My max, opened in the bar */
  .lp-actionbar .lp-max{margin:0;padding:6px 0 6px;border:0;border-radius:0;background:none;border-bottom:1px solid var(--lx-line)}
  .lp-actionbar .lp-max-row .lx-pill{padding:0 14px}
  [data-lp-maxing] .lp-actionbar{box-shadow:0 -12px 32px rgba(28,25,23,.10)}
  /* the place in the list: a 36px bar under the top bar (it rises to the screen's edge when the top bar slides away) */
  .lp-ctx{position:sticky;top:var(--lx-top, 52px);z-index:30;gap:8px;min-height:0;height:36px;margin:-8px 0 10px;transition:top 260ms cubic-bezier(0.2, 0.7, 0.2, 1)}
  .lp-ctx::before{content:"";position:absolute;top:0;bottom:0;left:calc(50% - 50vw);right:calc(50% - 50vw);z-index:-1;background:var(--lx-ground);border-bottom:1px solid var(--lx-line)}
  .lp-ctx:empty{display:none}
  .lp-ctx-back{min-height:36px;font-size:13px}
  .lp-trailnav{flex:1 1 auto;gap:0;justify-content:space-between;margin-inline:-8px}
  [data-lp-shellback="0"] .lp-ctx-back+.lp-trailnav{flex:none;margin-inline:0 -8px}
  .lp-trail-btn{position:relative;min-height:36px;padding:0 8px;border:0;border-radius:8px;background:none;font-size:14px}
  /* a 44px target on a 36px bar */
  .lp-trail-btn::after{content:"";position:absolute;inset:-4px 0}
  .lp-trail-btn:hover{background:none}
  .lp-trail-btn.is-next{font-weight:500}
  .lp-trail-n{flex:none;padding:0 8px;font-size:12.5px}
}
@media (min-width:601px) and (max-width:699px){.terminal-shell:not([data-lp-shellback]) .lp-ctx-back+.lp-trailnav{flex:none;margin-inline:0 -8px}}
/* no list and the way back in the top bar: the row has nothing to say */
@media (max-width:600px){.terminal-shell:not([data-lp-trail]) .lp-ctx{display:none}}
.terminal-shell[data-lp-shellback="1"]:not([data-lp-trail]) .lp-ctx{display:none}
.terminal-shell[data-lp-shellback="0"]:not([data-lp-trail]) .lp-ctx{display:flex}
/* ── PHONE, designed: the photograph, the title, the facts and the call in
   the first screen; the primary action on the one bar at the foot ── */
@media (max-width:640px){
  .lectr-lot{padding-block:8px 12px}
  .lp-cat-main{display:none}
  .lp-meta-m{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;margin:5px 0 0;font-size:13px;line-height:1.4;color:var(--lx-ink-3);overflow:hidden;text-wrap:pretty}
  .lp-fact-wide{display:none}
  .lp-bar-cap>span:first-child{display:none}
  .lp-row-k small{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
  .lp-row[data-whole] .lp-row-k small{display:block}
  .lp-over{margin-top:14px;padding:14px 16px 16px}
  .lp-dead{padding:20px 0 64px}
  .lectr-lot-grid{row-gap:14px}
  .lp-photo-plate{height:28vh;min-height:190px;padding:12px;border-radius:14px}
  /* a sold lot's result card already carries the price and the day */
  .lp-facts.is-sold{display:none}
  .lp-photo-plate.is-mono{min-height:0;height:132px;flex-direction:row}
  .lp-mono{width:48px;height:48px;font-size:19px}
  .lp-photo-cap{display:none}
  .lp-head{margin-bottom:4px}
  .lp-head a{display:inline-block;padding:13px 0;margin:-13px 0}
  /* a title is never cut on its own page: it prints whole (a runaway catalogue title already steps down a size) */
  .lectr-lot-title{margin-bottom:2px}
  .lp-callm{display:flex;align-items:baseline;flex-wrap:wrap;gap:2px 8px;min-height:44px;margin:8px 0 -2px;padding:9px 14px;box-sizing:border-box;border-radius:12px;background:color-mix(in srgb, var(--lx-ink) 5%, transparent);font-size:14.5px;line-height:1.3;color:var(--lx-ink);text-decoration:none}
  .lp-callm i{align-self:center;flex:none;width:7px;height:7px;border-radius:50%;background:var(--lx-ink-3)}
  .lp-callm b{font-family:var(--font-mono),monospace;font-size:17px;font-weight:500;letter-spacing:-0.02em;font-variant-numeric:tabular-nums}
  .lp-callm[data-plain] b{font-family:var(--font-sans),sans-serif;font-size:15px;letter-spacing:-0.01em}
  .lp-callm em{margin-left:auto;font-style:normal;font-size:13px;color:var(--lx-ink-2);font-variant-numeric:tabular-nums;white-space:nowrap}
  .lp-callm[data-tone=good]{background:var(--lx-good-wash);color:var(--lx-good)}
  .lp-callm[data-tone=good] i{background:var(--lx-good)}
  .lp-callm[data-tone=bad]{background:var(--lx-bad-wash);color:var(--lx-bad)}
  .lp-callm[data-tone=bad] i{background:var(--lx-bad)}
  .lp-callm:active{opacity:.7}
  .lp-v-story{font-size:14.5px;margin-top:10px;padding-top:10px}
  .lp-v-nums[data-n="4"]{gap:8px 6px}
  .lp-v-nums[data-n="4"] .lp-v-num-k{font-size:11.5px;gap:4px;letter-spacing:-0.01em}
  .lp-v-nums[data-n="4"] .lp-v-num-v{font-size:17px}
  .lectr-lot-title.lectr-lot-title-xlong{font-size:18px !important;line-height:1.28 !important}
  .lectr-lot-medium{font-size:13.5px;-webkit-line-clamp:2}
  .lp-facts{margin-top:12px;column-gap:16px}
  .lp-fact{padding:8px 0 9px;gap:1px}
  .lp-fact-k{font-size:12px}
  .lp-fact-v{font-size:14.5px;-webkit-line-clamp:1;display:block;white-space:nowrap;text-overflow:ellipsis}
  .lp-fact-s{font-size:12px;-webkit-line-clamp:1}
  .lp-v{margin-top:14px}
  .lp-v-top{padding:14px 16px 16px}
  .lp-v-call{margin-top:8px;gap:2px 10px}
  .lp-v-words{font-size:18px}
  .lp-v-say{font-size:22px}
  .lp-v-fact{font-size:13.5px}
  .lp-v-body{padding:16px 16px 4px}
  .lp-v-nums{display:flex;justify-content:space-between;gap:8px 10px}
  .lp-v-nums[data-n="1"],.lp-v-nums[data-n="2"]{justify-content:flex-start;gap:8px 40px}
  .lp-v-num-v{font-size:18px}
  .lp-v-num-k{font-size:12px;gap:5px}
  .lp-v-nums[data-n="4"] .lp-v-num-s{font-size:11px}
  .lectr-lot-ctas{margin-top:12px;flex-wrap:nowrap}
  .lectr-lot-ctas>*{flex:1 1 0;min-width:0;min-height:44px !important;padding:0 8px !important;gap:6px;font-size:13.5px !important}
  .lp-nums{margin-top:28px}
  .lp-nums-list{padding:2px 16px;border-radius:14px}
  .lp-row{gap:14px}
  .lp-nums-list[data-open=false]>.lp-row:nth-child(n+6){display:none}
  .lp-nums-list[data-open=false]:has(>.lp-row:nth-child(6))+.lp-nums-more{display:inline-flex;margin-top:12px;width:100%}
  .lectr-lot-comps{margin-top:32px}
  .lp-sec-h h2,.lectr-lot .lectr-lot-h2{font-size:19px}
  .lectr-lot-shctx{max-width:none}
  .lectr-lot .lectr-lot-comp{min-height:64px;gap:12px}
  .lectr-lot .lectr-lot-comp-thumb{width:48px;height:48px}
  .lectr-lot .lectr-lot-comp.is-median{margin-inline:-8px;padding-inline:8px}
  .lp-rel{margin-top:40px;padding-top:24px}
  .lp-rel-row{display:flex;gap:12px;overflow-x:auto;scroll-snap-type:x mandatory;margin-inline:-16px;padding-inline:16px;scroll-padding-inline:16px;scrollbar-width:none;-webkit-overflow-scrolling:touch}
  .lp-rel-row::-webkit-scrollbar{display:none}
  .lp-rel-card,.lp-rel-card:nth-child(n+4){display:flex;flex:0 0 46%;scroll-snap-align:start}
}
`;
