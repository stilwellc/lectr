import FigCap from '../FigCap';

/* ── THE NOTE (blog-scoped) — the reading page, phone first (Dec 2026 upgrade).
   One column on a 640px measure. A note opens on its title, a one-line byline
   (market chip · published · figures as of) and its dek; then the quarter's
   four figures as one card (2-up on a phone), the lot of the quarter as a
   photo plate, and the prose. On a phone the prose sections fold under their
   own headings (the first is open), a table reads as stacked label: value
   cards, the lot list carries a thumbnail per lot and shows five until asked,
   and the method footnote sits behind a disclosure. Nothing is deleted — a
   long note is a short page with doors.
   No serif, no drop cap, no tracked labels; role tokens only, so the dark
   archive reads the same. Injected via __html per the blog convention
   (raw-text <style> children with quotes break hydration on prerendered pages). ── */
const EDITORIAL_CSS = `
.nt-page{padding-top:28px;padding-bottom:72px}
.nt-wrap{max-width:688px;margin:0 auto;padding:0 24px}

/* the head */
.nt-top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 var(--s-3)}
.nt-top .lx-chip{min-height:28px;padding:0 12px;cursor:default;color:var(--lx-ink)}
.nt-crumb{display:inline-flex;align-items:center;gap:6px;min-height:32px;font-size:13px;line-height:1;color:var(--lx-ink-3);text-decoration:none}
.nt-crumb:hover{color:var(--lx-ink)}
.nt-more>summary:hover{border-color:var(--lx-ink-3)}
.nt-more--quiet>summary:hover{color:var(--lx-ink)}
.nt-formula-box:focus-visible{outline:2px solid var(--lx-ink);outline-offset:2px}
.nt-title{margin:0;font-family:var(--font-sans),sans-serif;font-size:40px;font-weight:320;letter-spacing:-0.025em;line-height:1.08;color:var(--lx-ink);text-wrap:balance}
.nt-by{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;margin:var(--s-4) 0 0;font-size:13px;line-height:1.4;color:var(--lx-ink-3);font-variant-numeric:tabular-nums}
.nt-by-i{white-space:nowrap}
.nt-by-i::before{content:'·';margin-right:8px;opacity:.6}
.nt-dek{margin:var(--s-5) 0 0;font-size:19px;font-weight:350;line-height:1.5;letter-spacing:-0.005em;color:var(--lx-ink)}

/* the four figures — one card, hairline cells */
.nt-stats{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);margin:var(--s-6) 0 0;border:1px solid var(--lx-line);border-radius:var(--r-card);background:var(--lx-raised);overflow:hidden}
.nt-stats .lx-stat{padding:16px 16px 15px;gap:5px;border-left:1px solid var(--lx-line)}
.nt-stats .lx-stat:first-child{border-left:0}
.nt-stats .lx-stat-k{font-size:12.5px}
.nt-stats .lx-stat-v{font-family:var(--font-mono),monospace;font-size:22px !important;font-weight:400;letter-spacing:-0.035em;line-height:1.1}
.nt-stats .lx-stat-s{font-size:12.5px;line-height:1.4;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.nt-cap{margin:10px 2px 0;font-size:12.5px;line-height:1.45;color:var(--lx-ink-3)}

/* the lot of the quarter — a photo plate with one caption row */
.nt-plate{margin:var(--s-6) 0 var(--s-5)}
.nt-plate-frame{position:relative;aspect-ratio:3 / 2;border-radius:var(--r-card);overflow:hidden;border:1px solid var(--lx-line);background:var(--lx-plate,#fff)}
.nt-plate-frame img{position:absolute;inset:0;width:100%;height:100%;box-sizing:border-box;object-fit:contain;padding:22px;display:block}
.nt-plate-frame:not(:has(img)){display:none}
.nt-plate-cap{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 16px;align-items:baseline;margin:12px 2px 0}
.nt-plate-t{margin:0;font-family:var(--font-sans),sans-serif;font-size:16px;font-weight:450;letter-spacing:-0.005em;line-height:1.3;color:var(--lx-ink)}
.nt-plate-v{font-family:var(--font-mono),monospace;font-size:19px;letter-spacing:-0.03em;color:var(--lx-ink);white-space:nowrap;font-variant-numeric:tabular-nums}
.nt-plate-m{grid-column:1 / -1;margin:0;font-size:12.5px;line-height:1.45;color:var(--lx-ink-3)}

/* prose */
.nt-art{margin-top:var(--s-6)}
.nt-p{font-size:17px;line-height:1.62;color:var(--lx-ink-2);margin:0 0 var(--s-4)}
.nt-p em{font-style:italic}
.nt-b{color:var(--lx-ink);font-weight:600}
.nt-code{font-family:var(--font-mono),ui-monospace,monospace;font-size:.82em;color:var(--lx-ink);overflow-wrap:anywhere}
.nt-h2{font-family:var(--font-sans),sans-serif;font-size:26px;font-weight:350;letter-spacing:-0.02em;line-height:1.18;color:var(--lx-ink);margin:var(--s-7) 0 14px;text-wrap:balance}
.nt-sec-btn{all:unset;display:block;box-sizing:border-box;width:100%}
.nt-sec-ico,.nt-secs-bar{display:none}
.nt-link{color:var(--lx-ink);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px;text-decoration-color:color-mix(in srgb,var(--lx-ink) 40%,transparent)}
.nt-link:hover{text-decoration-color:var(--lx-ink)}
.nt-link svg{color:var(--lx-ink-3)}

/* THE PULL — one existing sentence, lifted verbatim: light, behind an ink rule */
.lectr-pull{margin:28px 0;padding:2px 0 2px 20px;border-left:2px solid var(--lx-ink);font-family:var(--font-sans),sans-serif;font-size:23px;font-weight:330;letter-spacing:-0.018em;line-height:1.32;color:var(--lx-ink)}

/* the lot list — thumbnail, title, one line of meta, the price on the right */
.nt-lots{list-style:none;margin:0;padding:0;border-top:1px solid var(--lx-line)}
.nt-lot{position:relative;display:grid;grid-template-columns:56px minmax(0,1fr) auto;column-gap:14px;row-gap:3px;align-items:center;min-height:56px;padding:12px 0;border-bottom:1px solid var(--lx-line)}
.nt-lot-ph{grid-row:1 / span 2;position:relative;display:flex;align-items:center;justify-content:center;width:56px;height:56px;border-radius:10px;border:1px solid var(--lx-line);background:var(--lx-raised);overflow:hidden;font-size:15px;font-weight:400;color:var(--lx-ink-3);text-decoration:none}
.nt-lot-ph img{position:absolute;inset:0;width:100%;height:100%;box-sizing:border-box;object-fit:contain;padding:4px;background:var(--lx-plate,#fff)}
.nt-lot-ph img{transition:opacity .2s ease}
.nt-lot-ph img[data-wait]{opacity:0}
.nt-lot-t{grid-column:2;align-self:end;font-size:15px;line-height:1.35;color:var(--lx-ink);text-decoration:none}
/* the title is printed twice, cut at a whole word for each measure: .nt-t-l on a desk, .nt-t-s on a phone */
.nt-lot-t>span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.nt-lot-t>.nt-t-s{display:none}
.nt-lot-t::after{content:'';position:absolute;inset:0}
.nt-lot-t:focus-visible{outline:none}
.nt-lot-t:focus-visible::after{outline:2px solid var(--lx-ink);outline-offset:-2px;border-radius:10px}
.nt-lot:hover .nt-lot-t>span{text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px}
.nt-lot:active{background:color-mix(in srgb,var(--lx-ink) 3%,transparent)}
.nt-lot-m{grid-column:2;align-self:start;font-size:12.5px;line-height:1.4;color:var(--lx-ink-3);min-width:0}
.nt-lot-m a:hover{color:var(--lx-ink);text-decoration-color:var(--lx-ink)}
.nt-lot-m a{position:relative;z-index:1;color:var(--lx-ink-2);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px;text-decoration-color:var(--lx-line)}
.nt-lot-v{grid-column:3;grid-row:1 / span 2;font-family:var(--font-mono),monospace;font-size:14px;letter-spacing:-0.02em;color:var(--lx-ink);white-space:nowrap;font-variant-numeric:tabular-nums}
.nt-more .nt-lots{border-top:0}

/* a disclosure — a pill that opens what sits under it */
.nt-more>summary{list-style:none;display:inline-flex;align-items:center;gap:8px;min-height:40px;margin-top:14px;padding:0 16px;border:1px solid var(--color-border-mid,var(--lx-line));border-radius:var(--r-pill);background:var(--lx-raised);font-size:14px;font-weight:450;line-height:1;color:var(--lx-ink);cursor:pointer;user-select:none}
.nt-more>summary::-webkit-details-marker{display:none}
.nt-more>summary::after{content:'';width:6px;height:6px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:translateY(-2px) rotate(45deg);opacity:.6}
.nt-more[open]>summary::after{transform:translateY(1px) rotate(-135deg)}
.nt-more>summary:focus-visible{outline:2px solid var(--lx-ink);outline-offset:2px}
.nt-more--swap[open]>summary{display:none}
.nt-more--quiet>summary{min-height:32px;margin-top:8px;padding:0;border:0;background:none;font-size:12.5px;font-weight:400;color:var(--lx-ink-3)}
.nt-foot{margin:12px 0 0;font-size:13px;line-height:1.6;color:var(--lx-ink-3)}

/* movers — a maker, its count, the measured figure on the right */
.nt-mv-head{display:flex;justify-content:space-between;gap:16px;margin:0;padding:0 0 10px;font-size:12.5px;color:var(--lx-ink-3);border-bottom:1px solid var(--lx-line)}
.nt-mvs{list-style:none;margin:0;padding:0}
.nt-mv{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:12px;min-height:52px;padding:8px 0;border-bottom:1px solid var(--lx-line)}
.nt-mv-n{font-size:15px;line-height:1.3;color:var(--lx-ink);min-width:0}
.nt-mv-n .nt-link{display:inline-block;min-width:44px;padding:12px 0;margin:-12px 0}
.nt-mv-s{display:block;margin-top:2px;font-size:12.5px;color:var(--lx-ink-3);font-variant-numeric:tabular-nums}
.nt-mv-v{font-family:var(--font-mono),monospace;font-size:15px;letter-spacing:-0.02em;font-variant-numeric:tabular-nums;color:var(--lx-ink)}
.nt-mv-v.is-good{color:var(--lx-good)}
.nt-mv-v.is-bad{color:var(--lx-bad)}

/* a table — a card on a desk; on a phone every row is its own small card of
   label: value pairs (never three squeezed columns, never a side scroll) */
.nt-tbl-wrap{margin:8px 0 22px;border:1px solid var(--lx-line);border-radius:var(--r-card);background:var(--lx-raised);overflow:hidden}
.nt-tbl{width:100%;border-collapse:collapse;font-size:14.5px;line-height:1.45}
.nt-tbl th{padding:12px 16px;text-align:left;font-size:12.5px;font-weight:400;color:var(--lx-ink-3);border-bottom:1px solid var(--lx-line)}
.nt-tbl td{padding:12px 16px;vertical-align:top;color:var(--lx-ink-2);border-bottom:1px solid var(--lx-line)}
.nt-tbl td:first-child{color:var(--lx-ink)}
.nt-tbl tbody tr:last-child td{border-bottom:0}
.nt-tbl .num{text-align:right;font-family:var(--font-mono),monospace;font-size:13.5px;white-space:nowrap;font-variant-numeric:tabular-nums;color:var(--lx-ink)}
.nt-tbl .is-good{color:var(--lx-good)}
.nt-tbl .is-bad{color:var(--lx-bad)}

/* display math — mono on the raised ground; it scrolls inside its own card */
.nt-formula{margin:18px 0 22px}
.nt-formula-box{border:1px solid var(--lx-line);border-radius:var(--r-card);background:var(--lx-raised);padding:16px 18px;overflow-x:auto}
/* one system mono for the whole formula: the figure mono has no Greek, and a fallback glyph beside it reads a size too big */
.nt-formula-box pre{margin:0 auto;width:fit-content;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,DejaVu Sans Mono,monospace;font-size:13px;line-height:1.9;color:var(--lx-ink);white-space:pre}

/* the end of a note — where to go next */
.nt-cta{display:flex;flex-wrap:wrap;align-items:center;gap:12px 18px;margin:var(--s-5) 0 0}
.nt-next{margin:var(--s-7) 0 0;padding-top:var(--s-5);border-top:1px solid var(--lx-line);scroll-margin-top:96px}
.nt-next .nt-h2{margin-top:0}
.nt-next-k{margin:0 0 10px;font-size:13.5px;line-height:1.4;color:var(--lx-ink-3)}
.nt-next .nt-lot-v .lx-signal{font-family:var(--font-sans),sans-serif;letter-spacing:0;font-size:12.5px}
.nt-next .nt-lot-v:empty{display:none}
.nt-next-pills{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}
.nt-lot--skel{pointer-events:none}
.nt-lot--skel .nt-lot-ph{border-color:transparent}
.nt-lot--skel .lx-skel-line{margin-top:0}
.nt-lot--skel .nt-lot-t>span,.nt-lot--skel .nt-lot-m>span{display:block}
.nt-next + .nt-nav{margin-top:var(--s-5)}
.nt-nav{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:var(--s-7) 0 0;padding-top:var(--s-5);border-top:1px solid var(--lx-line)}
.nt-nav-a{display:flex;flex-direction:column;gap:8px;min-height:44px;padding:16px;border:1px solid var(--lx-line);border-radius:var(--r-card);background:var(--lx-raised);text-decoration:none;color:inherit;transition:border-color .18s ease}
.nt-nav-a:hover{border-color:var(--color-border-mid,var(--lx-ink-3))}
.nt-nav-a:active{background:color-mix(in srgb,var(--lx-ink) 4%,var(--lx-raised))}
.nt-nav-a:focus-visible{outline:2px solid var(--lx-ink);outline-offset:2px}
.nt-nav-a--next{text-align:right;align-items:flex-end}
.nt-nav-k{font-size:12.5px;line-height:1.2;color:var(--lx-ink-3)}
.nt-nav-t{font-size:15.5px;line-height:1.3;letter-spacing:-0.005em;color:var(--lx-ink);text-wrap:balance}
.nt-back{margin:var(--s-4) 0 0}

/* FIG. duality — kept for any plate that still uses the numbered folio */
html[data-lectr-light] .lectr-fig-dark{display:none}

@media (max-width:640px){
  /* ~80px of clear ground under the page for the phone tab bar */
  .nt-page{padding-top:16px;padding-bottom:64px}
  .nt-wrap{padding:0 16px}
  .nt-title{font-size:26px;line-height:1.14;letter-spacing:-0.02em}
  .nt-by{margin-top:12px}
  .nt-dek{margin-top:var(--s-4);font-size:16px;line-height:1.5}
  .nt-stats{grid-auto-flow:row;grid-template-columns:repeat(2,minmax(0,1fr));margin-top:var(--s-5)}
  .nt-stats .lx-stat{padding:14px 14px 13px}
  .nt-stats .lx-stat:nth-child(odd){border-left:0}
  .nt-stats .lx-stat:nth-child(n+3){border-top:1px solid var(--lx-line)}
  .nt-stats .lx-stat-v{font-size:20px !important}
  .nt-plate{margin:var(--s-5) 0 var(--s-4)}
  .nt-plate-frame{aspect-ratio:4 / 3}
  .nt-plate-frame img{padding:16px}
  .nt-plate-t{font-size:15.5px}
  .nt-plate-v{font-size:17px}
  .nt-art{margin-top:var(--s-5)}
  .nt-p{font-size:16px;line-height:1.6}
  .lectr-pull{margin:22px 0;padding-left:16px;font-size:19px}

  /* the sections fold: a heading is a 56px row with a plus; its prose opens under it */
  .nt-secs{margin:var(--s-5) 0 0}
  .nt-secs-bar{display:flex;align-items:center;justify-content:space-between;min-height:44px;font-size:13px;color:var(--lx-ink-3);border-bottom:1px solid var(--lx-line)}
  .nt-secs-all{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;min-height:44px;padding:0 2px;font-size:13px;color:var(--lx-ink);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px;text-decoration-color:var(--color-border-mid,var(--lx-line));cursor:pointer}
  .nt-sec{border-bottom:1px solid var(--lx-line)}
  .nt-sec .nt-h2{margin:0;font-size:18px;font-weight:400;letter-spacing:-0.012em;line-height:1.25;text-wrap:pretty}
  .nt-sec-btn{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:56px;padding:12px 0;cursor:pointer;-webkit-tap-highlight-color:transparent}
  .nt-sec-btn:focus-visible{outline:2px solid var(--lx-ink);outline-offset:2px;border-radius:6px}
  .nt-sec-ico{display:block;position:relative;flex:none;width:28px;height:28px;border-radius:50%;border:1px solid var(--color-border-mid,var(--lx-line))}
  .nt-sec-ico::before,.nt-sec-ico::after{content:'';position:absolute;left:50%;top:50%;width:10px;height:1.5px;margin:-0.75px 0 0 -5px;background:var(--lx-ink);transition:transform .18s ease}
  .nt-sec-ico::after{transform:rotate(90deg)}
  .nt-sec[data-open] .nt-sec-ico::after{transform:rotate(0deg)}
  .nt-sec:not([data-open]) .nt-sec-body{display:none}
  .nt-sec-body{padding:2px 0 10px}
  .nt-after{margin-top:var(--s-6)}
  .nt-after .nt-h2{font-size:21px;margin:var(--s-6) 0 12px}
  .nt-after .nt-next .nt-h2{margin-top:0}
  .nt-next{margin-top:var(--s-6)}
  /* after the folded sections the last row's own hairline already closes the prose */
  .nt-secs + .nt-next{border-top:0;padding-top:0}

  .nt-tbl-wrap{margin:6px 0 18px}
  .nt-tbl,.nt-tbl tbody,.nt-tbl tr,.nt-tbl td{display:block}
  .nt-tbl thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  .nt-tbl tr{padding:13px 14px 12px;border-bottom:1px solid var(--lx-line)}
  .nt-tbl tbody tr:last-child{border-bottom:0}
  .nt-tbl td{padding:0;border:0}
  .nt-tbl td:first-child{margin-bottom:7px;font-size:15px;font-weight:500;line-height:1.35}
  .nt-tbl td:not(:first-child){display:grid;grid-template-columns:120px minmax(0,1fr);gap:10px;padding:3px 0;font-size:14px;line-height:1.45;text-align:left;white-space:normal}
  .nt-tbl td:not(:first-child)::before{content:attr(data-label);font-family:var(--font-sans),sans-serif;font-size:12.5px;line-height:1.6;letter-spacing:0;color:var(--lx-ink-3)}
  .nt-tbl td.num:not(:first-child){grid-template-columns:minmax(0,1fr) auto}
  .nt-tbl--pair td:not(:first-child){display:block}
  .nt-tbl--pair td:not(:first-child)::before{content:none}
  .nt-formula-box{padding:14px}
  /* the longest line is 49 characters: size the mono so it fits the card on any phone (it still scrolls if it must) */
  .nt-formula-box pre{font-size:min(12px,calc((100vw - 60px) / 30));line-height:1.8;margin:0}
  /* a flagged lot: the call sits under the meta line, so the words keep the row's width */
  .nt-next .nt-lot-v{grid-column:2;grid-row:3;justify-self:start;margin-top:5px}
  .nt-next .nt-lot-ph{grid-row:1 / span 3}

  .nt-lot-t>.nt-t-l{display:none}
  .nt-lot-t>.nt-t-s{display:-webkit-box}
  .nt-top{margin-bottom:var(--s-2,8px)}
  .nt-more--quiet>summary{margin-top:4px}
  .nt-nav{grid-template-columns:minmax(0,1fr);gap:10px;margin-top:var(--s-6)}
  .nt-nav-a--next{text-align:left;align-items:flex-start}
}
/* touch layouts (the shell shows its tab bar up to a tablet): 44px targets */
@media (max-width:1024px),(pointer:coarse){
  .nt-crumb{min-height:44px}
  .nt-more>summary,.nt-more--quiet>summary{min-height:44px}
  .nt-page .lx-pill{min-height:44px}
  /* the maker link in a lot row: a 44px hit area that reaches down into the row's own padding, not up into the title */
  .nt-lot-m a{padding:7px 4px 22px;margin:0 -4px}
}
@media (prefers-reduced-motion:reduce){
  .nt-page *,.nt-page *::before,.nt-page *::after{transition:none !important}
}
`;

/** One <style> per note page — the engine post and QuarterInsight both mount it. */
export function EditorialStyle() {
  return <style dangerouslySetInnerHTML={{ __html: EDITORIAL_CSS }} />;
}

/** A key sentence lifted from the prose below/above it — verbatim, never new
 *  copy. aria-hidden: the sentence already exists in the reading order. */
export function PullQuote({ children }: { children: React.ReactNode }) {
  return <aside className="lectr-pull" aria-hidden>{children}</aside>;
}

export { FigCap };
