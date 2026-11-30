'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { LazyMotion, domAnimation, m } from 'framer-motion';
import type { MarketData, DemandPoint, DemandByMarket, RealizedByMarket } from '../../hooks/useRayData';
import type { RealizedPoint, BidCompetitionPoint } from '../../types';
import type { Market } from '../../constants';
import type { HeroPoint } from './HeroChart';
import { MarketTape, SubTape, TapeMonument, pickLead } from './MarketTape';
import { fmtInt, useReducedMotion } from './hooks';


/** Market keys read naturally lowercase in the kicker ("the design market") —
 *  except initialisms, which keep their case ("the TCG market"). */
const KICKER_NAME: Partial<Record<Market, string>> = { tcg: 'TCG' };
const kickerName = (k: Market): string => KICKER_NAME[k] ?? k;
import styles from './style.module.css';

/** (Nov 30) EVERY MARKET ANNOUNCES ITSELF — the headline was the same
 *  sentence on all eight pages. One sentence shape, the market's own noun. */
const MARKET_HEADLINE: Record<Market, string> = {
  all: 'Every lot on the block, priced against the record.',
  art: 'Every artwork on the block, priced against the record.',
  design: 'Every design lot on the block, priced against the record.',
  watches: 'Every watch on the block, priced against the record.',
  sports: 'Every sports lot on the block, priced against the record.',
  tcg: 'Every trading card on the block, priced against the record.',
  science: 'Every science lot on the block, priced against the record.',
  culture: 'Every pop-culture lot on the block, priced against the record.',
};
/** the kicker over the board's rows: what the rows are */
const BOARD_KICKER: Record<Market, string> = {
  all: 'The seven markets, each at the strongest read its data supports',
  art: 'Art, by maker',
  design: 'Design, by maker',
  watches: 'Watches, by model family',
  sports: 'Sports, by era and sport',
  tcg: 'TCG, by sub-market',
  science: 'Science, by sub-market',
  culture: 'Pop culture, by sub-market',
};

/* RAIL MARKS — the constructed-mark language on the "Right now" metrics:
   on the block = an auction paddle, value trend = a rising line + arrow, bid
   competition = competing bids, below market = a lot under the market line,
   search = a loupe. 24-grid, currentColor, round caps. */
function RailMark({ k }: { k: 'onBlock' | 'trend' | 'bids' | 'below' | 'search' }) {
  const paths: Record<string, React.ReactNode> = {
    onBlock: <><rect x="6.5" y="4" width="9" height="7" rx="2" /><path d="M11 11v8.5" /></>,
    trend: <><path d="M4.5 15.5l4-4 3 2.5 5-6" /><path d="M14.5 8H18.5V12" /></>,
    bids: <><path d="M8 19V8M8 8l-2.4 2.4M8 8l2.4 2.4" /><path d="M16 19v-7M16 12l-2.4 2.4M16 12l2.4 2.4" /></>,
    below: <><path d="M4.5 9h15" /><path d="M12 15.6V11" /><circle cx="12" cy="16.4" r="2" fill="currentColor" stroke="none" /></>,
    search: <><circle cx="10.5" cy="10.5" r="6" /><path d="M19.5 19.5l-4.8-4.8" /></>,
  };
  return (
    <svg className={styles.railMark} width="15" height="15" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {paths[k]}
    </svg>
  );
}

/* ============================================================
   THE MARKET-SCOPED INDEX HERO. The honest engine will NOT
   stand behind a market-level return (the pooled index abstains
   when a quarter can't hold quality constant), so the hero leads
   with DEMAND — the median amount lots beat their estimates over
   the window, a real measured quantity — never a fabricated
   appreciation number. Beneath it, the VERIFIED MOVERS: the only
   makers whose price movement clears the 95% confidence bar.
     1. demand[market]  (%-over-estimate, quarterly) — the lead
     2. realized[market] ($ median) — sports, which has no estimates
   The horizon toggle scopes the window the headline median reads over.
   THE STAGE (Aug 2026): the multi-line HeroChart is gone — it drew six
   base-100-rebased index lines and a demand median on one stage, two
   different measures sharing axes, which read as a portfolio but wasn't.
   The stage is now the MARKET TAPE (MarketTape.tsx): per-vertical rows
   on the 02 board's honesty ladder, and on a scoped lander the
   vertical's CI-gated horizon ladder with abstentions shown verbatim.

   BID-COMPETITION READ (sports/cards): Goldin publishes no estimate, so cards
   get no %-over-estimate demand — but every lot carries bidCount, a genuine
   demand primitive. bidComp[market] (median bids/lot, quarterly) surfaces in
   the rail as an ADDITIONAL, distinctly-labelled read ("Bid competition · N
   bids/lot") — never as a % move or a price. It rides ALONGSIDE the headline
   (which stays the realized-$ cohort median for sports) and never masquerades
   as the CI'd repeat-sale index.
   ============================================================ */

const EASE = [0.23, 1, 0.32, 1] as const;

/* ── THE WORD REVEAL (north star §1.6, `text-reveal-word`) ────────────────
   The masthead headline resolves word by word: each word enters at
   opacity 0, scaleY(.95) scaleX(.92), blur(12px) and settles sharp on the
   measured signature curve cubic-bezier(.76,.31,.04,1.01). ~48ms stagger,
   whole line settled ~1.05s. Gated on the SAME fresh-arrival contract as
   rise(): reduce || !play → initial:false → renders resolved instantly
   (cached back-nav / prefers-reduced-motion never see the blur). Plays
   once on entrance only — nothing rebinds it to hover or scroll. */
const REVEAL_EASE = [0.76, 0.31, 0.04, 1.01] as const;
const revealLine = {
  hidden: {},
  visible: { transition: { delayChildren: 0.04, staggerChildren: 0.048 } },
};
// a plain fade per word (§2.6: no blur, no scale — the words simply arrive)
const revealWord = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { duration: 0.5, ease: REVEAL_EASE },
  },
};

/** The headline, split into word spans for the reveal. innerText stays the
 *  full sentence (spans hold the words, real spaces sit between them, so
 *  copy/SEO read the exact string); the h2 carries the sentence as its
 *  aria-label and the spans go aria-hidden so screen readers hear one
 *  unbroken line, never nine fragments. */
function RevealHeadline({ text, className, play }: { text: string; className: string; play: boolean }) {
  const words = useMemo(() => text.split(' '), [text]);
  return (
    <m.h2
      className={className}
      aria-label={text}
      variants={revealLine}
      initial={play ? 'hidden' : false}
      animate="visible"
    >
      {words.map((w, i) => (
        <span key={i} aria-hidden>
          {i > 0 ? ' ' : null}
          <m.span className={styles.nsMastWord} variants={revealWord}>{w}</m.span>
        </span>
      ))}
    </m.h2>
  );
}

/* ── THE PULSE BOARD PRIMITIVES ─────────────────────────────────────────────
   The "Right now" panel is the lander's heartbeat: a bento of live blocks
   (Block's geometry), numerals that settle like a ticker (Robinhood's data-as-
   protagonist), hairline precision and choreographed micro-motion (Linear).
   Everything below is display grammar only — every figure keeps its existing
   honest label; nothing new masquerades as a verified read. */

/** Ticker settle: the numeral counts to its value on fresh arrival. Tabular
 *  nums upstream keep the width stable; reduced-motion (or a cached back-nav)
 *  renders resolved instantly. */
function useCountUp(target: number, animate: boolean): number {
  const [shown, setShown] = useState(animate ? 0 : target);
  const raf = useRef<number | null>(null);
  useEffect(() => {
    if (!animate) { setShown(target); return; }
    const t0 = performance.now();
    const dur = 900;
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - p, 3); // ease-out cubic — fast start, soft landing
      setShown(Math.round(target * e));
      if (p < 1) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => { if (raf.current) cancelAnimationFrame(raf.current); };
  }, [target, animate]);
  return shown;
}

/** 'YYYY-MM-DD' → the room's shorthand: tonight / today / tmrw / Fri / Aug 16.
 *  "tonight" only when the house's own close time is this evening — a
 *  date-only sale (Phillips, Christie's, Wright…) says the day, never an hour. */
function relDay(iso: string, tonight = false): string {
  const d = new Date(`${iso}T12:00:00`);
  if (isNaN(d.getTime())) return iso;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - today.getTime()) / 86400000);
  if (days <= 0) return tonight ? 'tonight' : 'today';
  if (days === 1) return 'tmrw';
  if (days < 7) return d.toLocaleDateString('en-US', { weekday: 'short' });
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export interface ClosingHouse { house: string; when: string; n: number; /** the house's first close that day is a real evening time */ tonight?: boolean }

// the hero series' point shape (period/value/n)
type IndexPoint = HeroPoint;

interface Props {
  activeKey: Market;
  marketLabel: string;
  market: MarketData | null;
  demand: DemandPoint[] | undefined;
  /** the FULL per-market demand map — the tape reads every vertical, not
      just the scoped one */
  demandAll: DemandByMarket;
  realized: RealizedByMarket;
  /** bid-competition series (median bids/lot, quarterly) for the scoped market —
      populated for sports/cards only. A DEMAND primitive from Goldin's bidCount,
      surfaced as a distinct rail read, never a % move or a price. */
  bidComp?: BidCompetitionPoint[] | undefined;
  /** honest full-corpus lot total for the ⌘K search pill */
  totalLots: number;
  /** below-market signal count in the current live book (scoped) */
  belowMkt: number;
  /** the market's below-market lens — the flagged figure opens the feed */
  onOpenBelow: () => void;
  /** wire the dead ⌘K to the real palette */
  onCommand: () => void;
  /** the appreciation read, if the market has one — the yearly value trend
      that the left tile cross-checks against demand */
  appreciation: number | null;
  /** lots on the block right now in the scoped market */
  onBlock: number;
  /** (perf W13) the page painted from a first-screen slice: onBlock and
   *  belowMkt are counts over the whole live book, not known yet — '—' */
  countsPending?: boolean;
  /** gate the entrance animation — a cached back-nav renders resolved */
  play: boolean;
  /** mobile gets its OWN hero composition — not the desktop scaled down */
  isMobile?: boolean;
  /** the data date, worn as the masthead serial (NO. YYYYMMDD) */
  serial?: string | null;
  /** the live book's nearest closes, per house (soonest first) — the pulse
      board's "closing next" ticker */
  closingNext?: ClosingHouse[];
  /** (Nov 30) TODAY'S CALL, on the first screen. The product is the flagged lot; the first screen showed six market
   *  indices and a count, and the first actual flagged lot sat four screens down. It is the dominant element of the
   *  right column on a desk and the first thing after the buttons on a phone: one card, the whole card a link to
   *  the lot. `gap` is the magnitude alone ("3.6×"); the card prints "under comps" beside it. */
  call?: {
    href: string; who: string; what: string; gap: string;
    /** the lot's photograph (already sized), when it has one */
    img?: string | null;
    /** the ask and what it is ("Estimate" / "Current bid") */
    ask?: string | null; askLabel?: string | null;
    /** the comps median and its basis line ("weighted · 10 closest of 21 sales") */
    comps?: string | null; compsSub?: string | null;
    /** "Christie's · closes in 4 days" */
    when?: string | null;
  } | null;
  /** the record behind the calls, in one line under the lede (basis, n and scope included) */
  recordLine?: string | null;
  /** (Oct 11) a reader lectr knows nothing about yet: the thesis line ends
      with a door to the feed's For you quick start */
  onPersonalize?: () => void;
}

// Resolve the hero series for the active market — DEMAND first (measured,
// defensible), then the realized-cohort median for markets without estimates.
// Returns index points (period/value/n) for the chart + a unit describing them.
function useHeroSeries(
  activeKey: Market,
  demand: DemandPoint[] | undefined,
  realized: RealizedByMarket,
) {
  return useMemo(() => {
    // 1 — the %-over-estimate demand curve (the honest market-heat read)
    if (demand && demand.length >= 4) {
      const idx: IndexPoint[] = demand.map((p) => ({ period: p.date, value: p.value, n: p.n }));
      return {
        idx,
        kicker: activeKey === 'all' ? 'The collectibles market' : `The ${kickerName(activeKey)} market`,
        // NOT "hammer": the series is the raw published sold price vs estimate,
        // and for most houses that price already includes their buyer's premium.
        // Saying "sell" keeps the sentence true to the number underneath it.
        explain: 'How far lots sell above their estimates',
        unit: 'demand' as const,
      };
    }
    // 2 — realized-cohort median ($) — sports (Goldin publishes no estimates)
    const rz = (realized[activeKey] as RealizedPoint[] | undefined) || [];
    if (rz.length >= 4) {
      const idx: IndexPoint[] = rz.map((p) => ({ period: p.date, value: p.value, n: p.n }));
      return {
        idx,
        kicker: `The ${kickerName(activeKey)} market`,
        explain: 'Typical price paid at hammer',
        unit: 'realized' as const,
      };
    }
    return { idx: [] as IndexPoint[], kicker: `The ${kickerName(activeKey)} market`, explain: '', unit: 'demand' as const };
  }, [activeKey, demand, realized]);
}

export default function IndexHero({
  activeKey,
  market,
  demand,
  demandAll,
  realized,
  bidComp,
  totalLots,
  belowMkt,
  onBlock,
  onOpenBelow,
  onCommand,
  play,
  isMobile,
  closingNext,
  countsPending = false,
  onPersonalize,
  call,
  recordLine,
}: Props) {
  const reduce = useReducedMotion();
  const hero = useHeroSeries(activeKey, demand, realized);
  const lead = useMemo(() => pickLead(market, demandAll, realized, activeKey), [market, demandAll, realized, activeKey]);
  const showMonument = activeKey !== 'all' && !!lead;   // never on Total market

  // ── BID-COMPETITION read (sports/cards). Goldin publishes no estimate, so the
  // cards vertical has no %-over-estimate demand — but every lot carries a
  // bidCount, a genuine demand primitive (competitive tension). Surface the
  // latest quarter's MEDIAN bids/lot + its quarter-over-quarter trend as a
  // distinct rail read. This is NOT a % move and NOT a price — it's labelled
  // "bids/lot" and can never render through fmtPct/fmtMoneyCompact.
  const bc = useMemo(() => {
    const s = bidComp || [];
    if (s.length < 2) return null; // need at least a level + a prior quarter to trend
    const now = s[s.length - 1].value;
    const prev = s[s.length - 2].value;
    // dir tints the read by its quarter-over-quarter move (rising/falling
    // competition) — never implies price appreciation.
    const dir: 'up' | 'down' | undefined = now === prev ? undefined : now > prev ? 'up' : 'down';
    return { now: Math.round(now), dir };
  }, [bidComp]);

  const rise = (delay: number) => ({
    // gated on play: a cached back-nav must render RESOLVED, not re-fade the
    // hero from nothing (audit-lifecycle #3c)
    initial: reduce || !play ? false : { opacity: 0, y: 16, scale: 0.98 },
    animate: { opacity: 1, y: 0, scale: 1 },
    transition: { duration: 0.6, ease: EASE, delay: reduce || !play ? 0 : delay },
  });

  // ── TODAY'S CALL — the product, as a card: the photograph, the maker and
  // the title, how far under its comps (large, green: good for the reader),
  // the ask and the comps median with their labels, one ink pill.
  const callCard = call ? (
    <a className={`lx-card ${styles.callCard}`} href={call.href} data-call="true">
      <span className={styles.callTop}>
        <span className="lx-kicker">Today&rsquo;s call</span>
        {call.when && <span className={`lx-kicker ${styles.callWhen}`}>{call.when}</span>}
      </span>
      <span className={styles.callLot}>
        <span className={styles.callThumb} aria-hidden>
          <span className={styles.callMono}>{(call.who || '?').charAt(0)}</span>
          {call.img && (
            <img
              src={call.img}
              alt=""
              decoding="async"
              referrerPolicy="no-referrer"
              onError={(e) => { e.currentTarget.style.display = 'none'; }}
            />
          )}
        </span>
        <span className={styles.callName}>
          <span className={styles.callWho}>{call.who}</span>
          <span className={styles.callWhat}>{call.what}</span>
        </span>
      </span>
      <span className={styles.callGap}>
        <span className={styles.callGapFig}>{call.gap}</span>
        <span className={styles.callGapWords}>under comps</span>
      </span>
      {(call.ask || call.comps) && (
        <span className={styles.callFacts}>
          {call.ask && (
            <span className={styles.callFact}>
              <span className="lx-stat-k">{call.askLabel || 'Ask'}</span>
              <span className={styles.callFactV}>{call.ask}</span>
            </span>
          )}
          {call.comps && (
            <span className={styles.callFact}>
              <span className="lx-stat-k">Comps median</span>
              <span className={styles.callFactV}>{call.comps}</span>
              {call.compsSub && <span className="lx-stat-s">{call.compsSub}</span>}
            </span>
          )}
        </span>
      )}
      <span className={`lx-pill lx-pill--ink ${styles.callCta}`}>Open the lot</span>
    </a>
  ) : null;

  // ── THE MASTHEAD — the north-star split hero: quiet kicker, one LIGHT
  // display headline left, the thesis copy right, pill CTAs beneath left.
  // Impact through lightness (weight 300) — no display bold anywhere.
  // Same element on both shells; ns-split collapses under 900px.
  const masthead = (
    <m.div className={`ns-split ${styles.nsMast}`} {...rise(0.02)}>
      <div>
        {/* no kicker here — the headline opens the lander (Collin: the
            eyebrow line spent a full row of prime space). It enters on the
            north-star word reveal, same play gate as every rise. */}
        <RevealHeadline
          className={styles.nsMastHead}
          text={MARKET_HEADLINE[activeKey] ?? MARKET_HEADLINE.all}
          play={play && !reduce}
        />
      </div>
      {/* right column: the doors first, the thesis under them (Collin) */}
      <div>
        <div className={styles.nsMastCtas}>
          {/* one primary per view: the call card's "Open the lot" when there
              is a call, else this door */}
          <a href="#on-the-block" className={`lx-pill${call ? '' : ' lx-pill--ink'}`}>
            See what&rsquo;s on the block
          </a>
          <Link href="/value" className="lx-pill">
            Open the value desk
          </Link>
        </div>
        {/* phone: the call is the first thing after the buttons */}
        {isMobile && callCard}
        <p className={styles.nsMastThesis}>
          {/* the script mark IS the word — the light-mode ink swap in globals
              retargets this src automatically */}
          <img src="/brand/lectr-ink-nav.png" alt="lectr" className={styles.nsMastMark} />
          {' '}reads the live auction book each night and checks every ask against
          where its comparables actually sold — {fmtInt(totalLots)} lots on file.
          {recordLine && <span className={styles.heroRecord}>{' '}{recordLine}</span>}
          {onPersonalize && (
            <>
              {' '}
              <a href="#on-the-block" className="ck-away-link" onClick={e => { e.preventDefault(); onPersonalize(); }}>
                Tell it what you collect →
              </a>
            </>
          )}
        </p>
      </div>
    </m.div>
  );

  // ── THE PULSE BOARD — the shared "Right now" composition (desktop rail +
  // mobile card render the same instrument; only the shell differs).
  const settle = play && !reduce;
  const onBlockShown = useCountUp(onBlock, settle);
  const belowShown = useCountUp(belowMkt, settle);
  const closes = (closingNext || []).slice(0, 3);
  const pulseBoard = (
    <div className={styles.pulse} data-play={play ? 'true' : undefined}>
      <div className={styles.pulseHead} data-live="true" aria-hidden>
        <span className={styles.pulseTitle}>Right now</span>
        <i className={styles.pulseRule} />
      </div>

      {/* every cell speaks the same grammar: words left, instrument right —
          slim rows, zero dead space */}
      <div className={styles.pulseGrid}>
        <div className={styles.pulseBlock} data-lead="true">
          <span className={styles.pulseCellText}>
            <span className={styles.pulseLabel}>On the block</span>
            <span className={styles.pulseSub}>{onBlock === 0 && !countsPending ? 'the room is quiet right now' : 'lots open across the room'}</span>
          </span>
          <span className={styles.pulseValLead} data-zero={onBlock === 0 && !countsPending ? 'true' : undefined}>
            {countsPending ? '—' : fmtInt(onBlockShown)}
          </span>
        </div>

        {bc && (
          <div className={styles.pulseBlock}
            title="Median number of bids drawn per sold lot — a demand primitive from Goldin's bid auctions. Not a price move.">
            <span className={styles.pulseCellText}>
              <span className={styles.pulseLabel}>Bid competition</span>
            </span>
            <span className={styles.pulseVal}>
              {bc.now}
              <em className={styles.pulseUnit}>bids/lot</em>
              {bc.dir && <i className={styles.pulseDir} data-dir={bc.dir} aria-hidden>{bc.dir === 'up' ? '▲' : '▼'}</i>}
            </span>
          </div>
        )}

        {/* the one action on the board — butter, full width, unmissable */}
        {belowMkt || countsPending ? (
          <button type="button" className={styles.pulseAction} data-below="true" onClick={onOpenBelow}>
            <span className={styles.pulseLabel}>Below market now</span>
            <span className={styles.pulseTag}>
              <span className={styles.pulseTagVal}>{countsPending ? '—' : fmtInt(belowShown)}</span>
            </span>
            <span className="sr-only"> lots — see them</span>
          </button>
        ) : activeKey === 'all' ? (
          // the empty state keeps the object language: blank tag stock,
          // waiting to be hung. TOTAL MARKET ONLY — a scoped lander with no
          // flags just drops the row (several verticals rarely flag, and a
          // permanent ghost there reads as a broken feature, not a fact).
          <div className={styles.pulseBlock} data-below="true">
            <span className={styles.pulseCellText}>
              <span className={styles.pulseLabel}>Below market now</span>
              <span className={styles.pulseSub}>no flags in the live book</span>
            </span>
            <span className={`${styles.pulseTag} ${styles.pulseTagGhost}`} aria-hidden>
              <span className={styles.pulseTagVal}>0</span>
            </span>
          </div>
        ) : null}
      </div>

    </div>
  );

  // the departures line — inside the board on desktop, after the search on
  // the phone (the shell decides; the element is one and the same)
  // (perf W13) while the counts are pending the line holds its place with
  // one '—' chip: each house's next close is read off the whole live book
  const tickerEl = closes.length > 0 || countsPending ? (
    <div className={styles.pulseTicker} role="group" aria-label="Auctions closing next">
      <div className={styles.pulseHead} aria-hidden>
        <span className={styles.pulseTitle}>Closing next</span>
        <i className={styles.pulseRule} />
      </div>
      <span className={styles.pulseTickerChips}>
        {countsPending && <span className={styles.pulseChip}>—</span>}
        {!countsPending && closes.map((c) => (
          <span key={c.house} className={styles.pulseChip} data-tonight={['tonight', 'today'].includes(relDay(c.when, c.tonight)) ? 'true' : undefined}>
            {c.house}<em>{relDay(c.when, c.tonight)}</em>
          </span>
        ))}
      </span>
    </div>
  ) : null;


  // ── MOBILE: its own scene — a compact "index card" (a premium trading-app
  // asset tile), NOT the desktop slab scaled down.
  if (isMobile) {
    return (
      <LazyMotion features={domAnimation} strict>
        <section className={styles.mHero}>
          {/* the north-star masthead — the thesis, then the instruments */}
          {masthead}
          {showMonument && (
            <m.div className={styles.mtMonWrapM} {...rise(0.07)}>
              <TapeMonument row={lead!} play={play} />
            </m.div>
          )}

          {/* the pulse board — the lander's heartbeat, phone-native shell.
              (Nov 30) Phone order: headline → buttons → TODAY'S CALL (in
              the masthead above) → lede → the market's read → live counts →
              search → departures → the indices. */}
          <m.div className={styles.mRightNow} {...rise(0.12)}>
            {pulseBoard}
            <button type="button" className={styles.cmdPillFull} onClick={onCommand}>
              <RailMark k="search" />
              <span className={styles.cmdLabel}>Search {fmtInt(totalLots)} lots</span>
            </button>
            {tickerEl}
          </m.div>

          <m.div className={styles.mtStage} {...rise(0.3)}>
            <span className={`lx-kicker ${styles.boardKicker}`}>{BOARD_KICKER[activeKey]}</span>
            {activeKey === 'all'
              ? <MarketTape market={market} demandAll={demandAll} realized={realized} play={play} />
              : <SubTape market={market} activeKey={activeKey} play={play} />}
          </m.div>

        </section>
      </LazyMotion>
    );
  }

  // ── DESKTOP: the board and the call. Left: the market reads as a
  // departures board, with the search and the next closes at its foot.
  // Right: TODAY'S CALL as the column's dominant card, then (on a market
  // page) that market's lead read, then the live counts.
  return (
    <LazyMotion features={domAnimation} strict>
      {/* data-play gates the CSS choreography (masthead glint, serial stamp,
          rail settle) on the same fresh-arrival contract as the framer rises */}
      <section className={styles.mtHero} data-play={play ? 'true' : undefined}>
        {/* the north-star split masthead (Aug 29) — the old masthead line was
            retired Aug 22 as a duplicate title row; this is a different organ:
            the site's thesis in the split-hero grammar, above the board. */}
        {masthead}
        <div className={styles.mtBoard}>
          <m.div className={styles.mtBoardMain} {...rise(0.1)}>
            <span className={`lx-kicker ${styles.boardKicker}`}>{BOARD_KICKER[activeKey]}</span>
            {activeKey === 'all'
              ? <MarketTape market={market} demandAll={demandAll} realized={realized} play={play} />
              : <SubTape market={market} activeKey={activeKey} play={play} />}
            {/* the board's foot: search the whole file, and the next closes.
                (Nov 30: these sat under the live counts in the right column;
                the right column now leads with today's call, and the two
                columns end level.) */}
            <div className={styles.boardFoot}>
              <button type="button" className={`lx-pill ${styles.boardSearch}`} onClick={onCommand}>
                <RailMark k="search" />
                <span className={styles.cmdLabel}>Search {fmtInt(totalLots)} lots</span>
                <kbd className={styles.cmdKbd} aria-hidden>⌘K</kbd>
              </button>
              {tickerEl}
            </div>
          </m.div>

          <m.aside className={styles.mtSide} data-plain="true" {...rise(0.16)}>
            {/* the call leads the column; the market's own read and the live
                counts follow it */}
            {callCard}
            {showMonument && <TapeMonument row={lead!} play={play} />}
            <div className={styles.heroRail} data-under-monument={showMonument ? 'true' : undefined}>
              {pulseBoard}
            </div>
          </m.aside>
        </div>
      </section>
    </LazyMotion>
  );
}
