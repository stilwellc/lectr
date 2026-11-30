'use client';

import Link from 'next/link';
import type { Market } from '../../constants';
import { FeatureCard, CallSkeleton, type BriefLot, type CallsPath } from './Briefing';
import { fmtInt } from './hooks';
import styles from './style.module.css';

/* ============================================================
   THE BRIEFING'S HEAD (Nov 30 2026).

   The first screen was a headline, two buttons, a card, a
   paragraph and a "Right now" panel: five blocks before the
   reader met a second lot. It is now one head:

     · the day, the market's sentence, and three live figures
       (lots live, lots under comps, the next close)
     · on a desk, the featured lot's photograph large beside it

   On a phone the DAY is the headline and the sentence is the
   quiet line under it; on a desk the sentence is the headline
   and the day sits above it. Same elements, one order in the
   DOM; only the sizes trade places.

   Figures are counts over the scoped live book. While the page
   paints from its first-screen slice they are not known yet and
   print '—' (`countsPending`), never a number from the slice.
   ============================================================ */

/** EVERY MARKET ANNOUNCES ITSELF — one sentence shape, the market's own noun */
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

/** the market's own noun, for a sentence about one lot of it ("No watch is flagged…") */
export const MARKET_NOUN: Record<Market, string> = {
  all: 'lot', art: 'artwork', design: 'design lot', watches: 'watch', sports: 'sports lot',
  tcg: 'trading card', science: 'science lot', culture: 'pop-culture lot',
};

/** 'YYYY-MM-DD' → today / tonight / tomorrow / Friday / Dec 16. "tonight"
 *  only when the house's own close time is this evening — a date-only sale
 *  says the day, never an hour. */
function relDay(iso: string, tonight = false): string {
  const d = new Date(`${iso}T12:00:00`);
  if (isNaN(d.getTime())) return iso;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - today.getTime()) / 86400000);
  if (days <= 0) return tonight ? 'Tonight' : 'Today';
  if (days === 1) return 'Tomorrow';
  if (days < 7) return d.toLocaleDateString('en-US', { weekday: 'long' });
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export interface ClosingHouse { house: string; when: string; n: number; /** the house's first close that day is a real evening time */ tonight?: boolean }

interface Props {
  activeKey: Market;
  /** the reader's day, in words ("Sunday, November 29") */
  dateLine: string;
  /** honest full-corpus lot total, printed in the lede */
  totalLots: number;
  /** lots on the block right now in the scoped market */
  onBlock: number;
  /** below-market signal count in the current live book (scoped) */
  belowMkt: number;
  /** (perf W13) the page painted from a first-screen slice: onBlock and
   *  belowMkt are counts over the whole live book, not known yet — '—' */
  countsPending?: boolean;
  /** the value desk scoped to this market — the flagged figure's list */
  belowHref: string;
  /** SINCE THE LAST VISIT (counts the page already holds; 0 = say nothing):
   *  flagged lots that are new, and lots that are new, in this market */
  newFlags?: number;
  newLots?: number;
  /** lots in this market whose sale is today (0 once the day's sales have all closed) */
  closeToday?: number;
  /** each figure opens exactly its list in the live book below */
  onOpenToday: () => void;
  onOpenNext: (c: ClosingHouse) => void;
  onOpenNew: () => void;
  onOpenLive: () => void;
  /** the live book's nearest closes, per house (soonest first) */
  closingNext?: ClosingHouse[];
  /** mobile gets its own composition (no feature card: the calls row leads) */
  isMobile?: boolean;
  /** the desk's featured lot — today's call, or the lot closing next on a
   *  market with no call — and what to call it on its plate */
  feature?: BriefLot | null;
  featureLabel?: string;
  /** the feature is not known yet: hold its place */
  featurePending?: boolean;
  /** the calls row the feature leads, and the trail of a feature that is not a call */
  path?: CallsPath;
  onFeatureOpen?: () => void;
}

export default function IndexHero({
  activeKey, dateLine, totalLots, onBlock, belowMkt, countsPending = false,
  belowHref, newFlags = 0, newLots = 0, closeToday = 0, onOpenToday, onOpenNext, onOpenNew, onOpenLive,
  closingNext, isMobile, feature, featureLabel = 'Today’s call', featurePending = false, path, onFeatureOpen,
}: Props) {
  const next = (closingNext || [])[0];
  const flagged = !countsPending && belowMkt > 0;
  const fresh = !countsPending && newLots > 0;

  // THREE FIGURES, EACH A DOOR TO EXACTLY ITS LIST — what is under its comps
  // (the value desk, this market), what closes today (the live book, today
  // only; on a day with no close, the next sale), and what is new since the
  // reader was last here (the live book, new only; with nothing new, the
  // whole book). A figure with no list behind it is not a link.
  // a figure not known yet holds its place with a bar the figure's own size
  // (never a dash, never a 0 that the book then corrects)
  const hold = (
    <span className={styles.bfStatV} data-hold="true">
      <span className={`${styles.bfSk} ray-sk`} aria-hidden />
      <span className={styles.bfSr}>Loading</span>
    </span>
  );
  const stats = (
    <div className={styles.bfStats} role="group" aria-label="The live book" aria-busy={countsPending || undefined}>
      {flagged ? (
        <Link href={belowHref} className={styles.bfStat} data-below="true">
          <span className={`${styles.bfStatV} is-good`}>
            {fmtInt(belowMkt)}
            {newFlags > 0 && <span className={styles.bfStatNew}>+{fmtInt(newFlags)} new</span>}
          </span>
          <span className={styles.bfStatK}>under comps</span>
        </Link>
      ) : (
        <span className={styles.bfStat} data-below="true">
          {countsPending ? hold : <span className={styles.bfStatV}>0</span>}
          <span className={styles.bfStatK}>under comps</span>
        </span>
      )}
      {!countsPending && closeToday > 0 ? (
        <button type="button" className={styles.bfStat} onClick={onOpenToday}>
          <span className={styles.bfStatV}>{fmtInt(closeToday)}</span>
          <span className={styles.bfStatK}>{closeToday === 1 ? 'hammers today' : 'hammer today'}</span>
        </button>
      ) : !countsPending && next ? (
        <button type="button" className={styles.bfStat} onClick={() => onOpenNext(next)}>
          <span className={styles.bfStatV} data-words="true">{relDay(next.when, next.tonight)}</span>
          <span className={styles.bfStatK}>{next.house} closes</span>
        </button>
      ) : (
        <span className={styles.bfStat}>
          {countsPending ? hold : <span className={styles.bfStatV} data-words="true">None</span>}
          <span className={styles.bfStatK}>{countsPending ? 'hammer today' : 'closing soon'}</span>
        </span>
      )}
      {fresh ? (
        <button type="button" className={styles.bfStat} onClick={onOpenNew}>
          <span className={styles.bfStatV}>{fmtInt(newLots)}</span>
          <span className={styles.bfStatK}>{newLots === 1 ? 'new lot' : 'new lots'}</span>
        </button>
      ) : countsPending || onBlock === 0 ? (
        // no list behind the figure (yet): not a door
        <span className={styles.bfStat}>
          {countsPending ? hold : <span className={styles.bfStatV}>0</span>}
          <span className={styles.bfStatK}>lots live</span>
        </span>
      ) : (
        <button type="button" className={styles.bfStat} onClick={onOpenLive}>
          <span className={styles.bfStatV}>{fmtInt(onBlock)}</span>
          <span className={styles.bfStatK}>{onBlock === 1 ? 'lot live' : 'lots live'}</span>
        </button>
      )}
    </div>
  );

  return (
    <section className={styles.bfHero} data-feature={!isMobile && (feature || featurePending) ? 'true' : undefined}>
      <div className={styles.bfHeroCopy}>
        {/* the day is the reader's own: until the page wakes it holds its place */}
        <p className={styles.bfDate}>{dateLine || <span className={`${styles.bfSk} ray-sk`} data-em="true" style={{ width: '9.5em' }} aria-hidden />}</p>
        <h2 className={styles.bfTitle}>{MARKET_HEADLINE[activeKey] ?? MARKET_HEADLINE.all}</h2>
        {!isMobile && (
          <p className={styles.bfLede}>
            {/* the script mark IS the word — the light-mode ink swap in globals
                retargets this src automatically */}
            <img src="/brand/lectr-ink-nav.png" alt="lectr" className={styles.bfMark} />
            {' '}reads the live auction book each night and checks every ask against where its comparables sold:{' '}
            {totalLots > 0 ? fmtInt(totalLots) : <span className={`${styles.bfSk} ray-sk`} data-em="true" style={{ width: '4.6em' }} aria-hidden />} lots on file.
          </p>
        )}
        {stats}
        {!isMobile && (
          <div className={styles.bfCtas}>
            {(countsPending || onBlock > 0) && (
              <a href="#on-the-block" className={`lx-pill${feature || featurePending ? '' : ' lx-pill--ink'}`}>See what&rsquo;s on the block</a>
            )}
            <Link href={belowHref} className={`lx-pill${!feature && !featurePending && !countsPending && onBlock === 0 ? ' lx-pill--ink' : ''}`}>Open the value desk</Link>
          </div>
        )}
      </div>
      {!isMobile && (feature
        ? <FeatureCard item={feature} label={featureLabel} path={path} onOpen={onFeatureOpen} />
        : featurePending ? <CallSkeleton feature /> : null)}
    </section>
  );
}
