'use client';

import Link from 'next/link';
import type { Market } from '../../constants';
import { FeatureCard, CallSkeleton, type BriefLot } from './Briefing';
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
  /** the market's below-market lens — the flagged figure opens the feed */
  onOpenBelow: () => void;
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
}

export default function IndexHero({
  activeKey, dateLine, totalLots, onBlock, belowMkt, countsPending = false,
  onOpenBelow, closingNext, isMobile, feature, featureLabel = 'Today’s call', featurePending = false,
}: Props) {
  const next = (closingNext || [])[0];
  const flagged = !countsPending && belowMkt > 0;

  const stats = (
    <div className={styles.bfStats} role="group" aria-label="The live book">
      <a href="#on-the-block" className={styles.bfStat}>
        <span className={styles.bfStatV}>{countsPending ? '—' : fmtInt(onBlock)}</span>
        <span className={styles.bfStatK}>{onBlock === 1 && !countsPending ? 'lot live' : 'lots live'}</span>
      </a>
      {flagged ? (
        <button type="button" className={styles.bfStat} data-below="true" onClick={onOpenBelow}>
          <span className={`${styles.bfStatV} is-good`}>{fmtInt(belowMkt)}</span>
          <span className={styles.bfStatK}>under comps</span>
        </button>
      ) : (
        <span className={styles.bfStat} data-below="true">
          <span className={styles.bfStatV}>{countsPending ? '—' : '0'}</span>
          <span className={styles.bfStatK}>under comps</span>
        </span>
      )}
      <a href="#on-the-block" className={styles.bfStat}>
        <span className={styles.bfStatV} data-words="true">{countsPending || !next ? '—' : relDay(next.when, next.tonight)}</span>
        <span className={styles.bfStatK}>{!countsPending && next ? `${next.house} closes` : 'next close'}</span>
      </a>
    </div>
  );

  return (
    <section className={styles.bfHero} data-feature={!isMobile && (feature || featurePending) ? 'true' : undefined}>
      <div className={styles.bfHeroCopy}>
        <p className={styles.bfDate}>{dateLine}</p>
        <h2 className={styles.bfTitle}>{MARKET_HEADLINE[activeKey] ?? MARKET_HEADLINE.all}</h2>
        {!isMobile && (
          <p className={styles.bfLede}>
            {/* the script mark IS the word — the light-mode ink swap in globals
                retargets this src automatically */}
            <img src="/brand/lectr-ink-nav.png" alt="lectr" className={styles.bfMark} />
            {' '}reads the live auction book each night and checks every ask against where its comparables sold: {fmtInt(totalLots)} lots on file.
          </p>
        )}
        {stats}
        {!isMobile && (
          <div className={styles.bfCtas}>
            <a href="#on-the-block" className={`lx-pill${feature && feature.gap ? '' : ' lx-pill--ink'}`}>See what&rsquo;s on the block</a>
            <Link href="/value" className="lx-pill">Open the value desk</Link>
          </div>
        )}
      </div>
      {!isMobile && (feature
        ? <FeatureCard item={feature} label={featureLabel} />
        : featurePending ? <CallSkeleton feature /> : null)}
    </section>
  );
}
