/**
 * value.ts — the lot value engine. Two honest products, both validated by
 * temporal holdout on the real corpus (see scripts/validate-engine.ts):
 *
 * 1. THE DIRECTIONAL SIGNAL (lots WITH a house estimate).
 *    Absolute comp valuation loses to expert house estimates on heterogeneous
 *    art (holdout: engine 1.6× vs house 1.3× median error — same title ≠ same
 *    value on fungibles). So we DON'T claim to out-price the house. Instead we
 *    measure where comparable sales trade relative to the lot's estimate — a
 *    signal that DOES predict beating estimate, monotonically, in every market
 *    (beat-high rate: art 43%→63%, design 53%→67%, watches 47%→82% as comps go
 *    from below-estimate to above). This is the "under/over comparable market"
 *    call — a lean against the house's own number, never a fabricated price.
 *
 * 2. GOLDIN VALUE (lots with NO house estimate — ~10k sports/science).
 *    Here there is no expert number to defer to, so the comp estimate IS the
 *    value (holdout ~1.4× median error, the only estimate that exists). Shown
 *    with a confidence tier from pool size + dispersion, and compared to the
 *    live bid for an under/over read.
 *
 * Every output is traceable to an inspectable pool of real sales (`poolIds`).
 */
import type { AuctionLot } from '../types';
import { similarity, sizeRatio, type IdfTable, type Match } from './similarity';
import { lotAllInFactor, lotHammerFromAllIn, setPremiumRules } from './premiums';
import { weightedMedian, quantileSorted } from './stats';
import { lotShapeOf, shapesCompatible, isCompExcluded, setShapeRules } from './comps';
import type { CardGateCell } from './cards-gate';
import { numericWatchRef, editionIdentityKey, isEditionLot, WATCH_SLUGS, ART_SLUGS } from './identity';
import { compBoundaryFault, compPurityFault, isIdentityLessTitle, isIdentityLessArtTarget, sameWorkComp, mediumFamilyMatch, objectBoundaryFault, isBareSubjectTitle, catalogueNumberOf, uniqueSupportConflict, uniqueSizeConflict, workYearConflict, estMidUsdOf, setPurityRules, type Boundary5Rules } from './comp-purity';

/** THE signal-label vocabulary — one source (P2, Sep 2 2026). Re-exported from
 *  lanes.ts; UI files that hardcode the strings should import from there
 *  (app/makers/[slug]/page.tsx, ComparableModal.tsx, LotCard.tsx,
 *  app/preview/terminal/TerminalHome.tsx — listed in docs/ENGINE_SPEC_V2.md). */
export const SIGNAL_LABEL = {
  below: 'below comparable market',
  above: 'above comparable market',
  at: 'at comparable market',
} as const;
export type SignalLabel = (typeof SIGNAL_LABEL)[keyof typeof SIGNAL_LABEL];

/** THE basis caption every UI surface that prints a realized-vs-estimate or
 *  bid-vs-value figure should use (P1-5). Realized prices are all-in
 *  (premium-inclusive); house estimates are hammer-basis; the engine's
 *  compValue is all-in (a median of realized prices); bid comparisons gross
 *  the bid to all-in through the house premium before comparing. */
export function basisNote(kind: 'estimate' | 'bid' | 'value' = 'estimate'): string {
  switch (kind) {
    case 'bid': return 'bid grossed to all-in (house premium) vs all-in comp value';
    case 'value': return 'comp value is all-in (median of premium-inclusive realized prices)';
    default: return 'all-in realized vs hammer-basis estimate — the gap carries the buyer\'s premium by design';
  }
}

export interface Comp {
  id: string; match: Match; realizedUsd: number; saleDate: string;
  /** (Oct 6 2026, pricing wave 2) the comp's own lot row — resolveComps
   *  attaches it so the comp-purity readers (title, medium, edition class,
   *  signedness, subject) can judge the comp against the target */
  lot?: AuctionLot;
}

/* ── ENGINE VERSION + THE SHADOW/PROMOTE SEAM (Oct 3 2026) ────────────────
   Every served value carries `engineVersion`; every backtest observation and
   value-tape row carries the version that produced it. The engine runs under
   one EngineFlags set at a time: ENGINE_FLAGS_CURRENT serves the book;
   ENGINE_FLAGS_CANDIDATE is the next engine, run ALONGSIDE it on the holdout
   (validate-engine, RAY_ENGINE_CANDIDATE=1) and on the live book as shadow
   value-tape rows (build-market, RAY_ENGINE_CANDIDATE=1) — never served.
   Promotion = copy the candidate's flags into CURRENT and bump its version,
   only when validate-engine's comparison reports `promote: true` (candidate
   ≥ current on holdout value error, no loss of directional edge). */
export interface EngineFlags {
  /** version string stamped on everything this flag set produces */
  version: string;
  /** THE FLAGS read comps against the HOUSE-ADJUSTED estimate (houseFactorOf):
   *  `flagRatio` = comp median / (estimate mid × the house's own habit) */
  houseNormFlags: boolean;
  /** the estimate-lot prediction anchors on the house's own estimate habit
   *  (house-bias index) — blendPredict */
  houseAnchor: boolean;
  /** card / TCG tiers publish a value only in tier × confidence × market
   *  cells that clear CARD_GATE on recent out-of-sample sales (build-market) */
  cardGate: boolean;
  /** the no-estimate (absolute) hedonic value publishes only in market ×
   *  confidence cells whose recent replayed record clears the SAME bar
   *  (calibration.noEstGate; build-market applies it at publish — the record
   *  keeps scoring every value, gated or not) */
  noEstGate: boolean;
  /** (Oct 6 2026) THE HAMMER BASIS: compRatio / flagRatio compare the comps'
   *  HAMMER (the all-in median through this lot's dated premium inverse) to
   *  the hammer-basis estimate, and the Flags' odds count a beat only when the
   *  HAMMER clears the (house-adjusted) top — so at-market reads 1 and the
   *  1.3 / 0.75 thresholds sit symmetric on one basis */
  hammerBasis?: boolean;
  /** (Oct 6) beat-rate calibration recency half-life of 1 year (was 3) */
  calHalfLife1y?: boolean;
  /** (Oct 6) a single printed figure (low == high) is its own estimate kind
   *  's' — never read as a range; flags only where its own odds row exists */
  singleFigure?: boolean;
  /** (Oct 6) confidence demotes at most ONE notch (else-if), on the record's
   *  error of the PUBLISHED value (rp), not the comp pool's (r) */
  confOnPublished?: boolean;
  /** (Oct 6, pricing wave 2) HARD comp boundaries (comp-purity.compBoundaryFault):
   *  signed vs unsigned, a different subject, a different designator
   *  ("Apollo 13" vs "Apollo 10"), a different object class — such a comp
   *  never enters the pool */
  compBoundary?: boolean;
  /** (Oct 6, pricing wave 2) THE PURITY GATE: a flag needs ≥ PURITY.minPure
   *  comps with an object-naming title, the target's medium family and
   *  edition class, ≤ PURITY.maxAgeY old and within PURITY.band× of the pool
   *  median; else signal = null. The signal is also stripped whenever the
   *  comp ratio sits outside the ×5 estimate-band sanity. */
  purityGate?: boolean;
  /** (Oct 6, pricing wave 2) the value pool itself keeps only pure comps when
   *  ≥ PURITY.minPure of them exist (else the pool stands, unflagged).
   *  Measured, NOT adopted: holdout medErr 28.4% → 29.0% (§13) */
  purityPool?: boolean;
  /** (Oct 6, pricing wave 2) RECENCY: no comp carries more than
   *  COMP_WEIGHT_CAP of the pool's weight; a pool whose every comp is older
   *  than PURITY.maxAgeY abstains ('stale'). Measured, NOT adopted: holdout
   *  medErr 28.4% → 28.7%, live ±30% 54.1% → 53.7%; the stale abstention
   *  leaves the remaining values' error unchanged (§13) */
  weightCap?: boolean;
  /** (Oct 6, pricing wave 2) estimate lots with ≥ EXACT_BLEND.minN exact comps
   *  (cosine ≥ EXACT_BLEND.cos) put at least EXACT_BLEND.w on the comps.
   *  Measured, NOT adopted: holdout medErr 28.4% → 29.6%; a point-in-time
   *  fit per house × exact count learned LOWER weights (0.05–0.30) than the
   *  tier weights and did not transfer to the test year (§13) */
  exactBlend?: boolean;
  /** (Oct 6, pricing wave 3) THE CLEAN-POOL READ: the directional ratio (and
   *  the comp median the read prints) is the purity-gated comps' own
   *  weighted median — the gate used to only COUNT them while the ratio
   *  stayed on the whole pool. Measured, NOT adopted: holdout precision
   *  50.2 → 50.5%, edge 21.1 → 21.7pt, but live edge 39.9 → 37.3pt (two
   *  flags swung, both misses) — the Flags edge must not degrade (§14) */
  pureRead?: boolean;
  /** (Oct 6, pricing wave 3) the extended hard boundaries
   *  (comp-purity.compBoundaryFault ext): plate / state numbers incl. a lone
   *  "I", catalogue-raisonné numbers, a single plate vs the whole portfolio
   *  or set (BOUNDARY2; the item-count rule is measured and off) */
  boundary2?: boolean;
  /** (Oct 6, pricing wave 3) an art target with no object identity — no
   *  catalogue citation and no medium / edition evidence — whose comps span
   *  more than ID_LESS.spread× abstains ('identity-less'): the title names
   *  several different works (Phillips 'Homme assis': 10 of 10 comps wrong) */
  idLessAbstain?: boolean;
  /** (Oct 6, pricing wave 3) EXACT COMPS: ≥ EXACT_W.minN comps at cosine ≥
   *  EXACT_W.cos, sold ≤ EXACT_W.maxAgeY, inside EXACT_W.spread× of each
   *  other → the comp weight is at least EXACT_W.w. Measured, NOT adopted:
   *  holdout medErr 27.7 → 27.9%, band 68.1 → 67.8% (w 0.4: 27.8%, 67.9%);
   *  live band 71.8 → 71.4% (§14) */
  exactWeight?: boolean;
  /** (Oct 6, pricing wave 3) a comp pool whose weighted median sale date is
   *  more than STALE_FLOOR.ageY old never prices an estimate lot under its
   *  printed low estimate (STALE_FLOOR) */
  staleFloor?: boolean;
  /** (Oct 6, pricing wave 3) card exact tier: a pool of ≤ CARD_THIN.n sales
   *  prices at its plain median — the short-half-life weighted median of 2
   *  sales IS the newest sale (build-market priceCard) */
  cardThinMedian?: boolean;
  /** (Oct 6, pricing wave 3) watch dial / nickname variants (Stella, agate,
   *  Aquatic, Dual Time, …) are a hard comp boundary */
  watchVariant?: boolean;
  /** (Oct 6, pricing wave 4) THE PARTIAL HABIT: a single-point estimate
   *  ("$500+") whose pure comps (≥ PURITY.minPure) read under the house's
   *  habit (flagRatio < PARTIAL_HABIT.fr) anchors on only (1 − s) of the
   *  habit — such lots sell near the printed figure × premium, not the
   *  house's average over-run */
  partialHabit?: boolean;
  /** (Oct 6, pricing wave 4) THE SAME WORK: ≥ SAME_WORK.minN comps that are
   *  the same work by the strict test (comp-purity.sameWorkComp: same title,
   *  same house family, height and width ±10%) and sold ≤ SAME_WORK.maxAgeY
   *  ago put at least SAME_WORK.w of the prediction on the comps */
  sameWork?: boolean;
  /** (Oct 6, pricing wave 4) THE WRONG-SCALE POOL: an estimate lot whose
   *  comp median sits outside [1/POOL_SCALE.ratio, POOL_SCALE.ratio]× its
   *  estimate abstains ('pool-scale') — the pool prices another object
   *  (prints for a painting, a single for a set) */
  poolScale?: boolean;
  /** (W33 candidate, Nov 29 2026) nicknamed / issued watch variants are their own watch (comp-purity WATCH_VARIANTS_2) */
  variants2?: boolean;
  /** (W33 candidate) a count before a quoted name, and "(N)" before a plural noun, are quantities (comps lotShapeOf) */
  shapeQty2?: boolean;
  /** (Oct 6, pricing wave 4) the card tiers' published band is the 10/90
   *  quantile band of their point-in-time residuals (cards-gate
   *  CARD_BAND_WIDE_Q), not 13/87 */
  cardBandWide?: boolean;
  /** (Oct 6, pricing wave 4) an art / design target with a known medium
   *  family whose pool holds ≥ MEDIUM_POOL.minN comps carrying that family as
   *  evidence prices off those alone — medium-less rows (Christie's archive
   *  "Mao" / "Mao": painting or print) leave the pool */
  mediumKnownPool?: boolean;
  /** (Oct 6, pricing wave 4) FLAG_HOLD_MARKETS carry no 'below' read */
  flagHold?: boolean;
  /** (Oct 6, pricing wave 4) no calibrated odds row → no odds (NaN → no
   *  directional call), never the pre-calibration legacy curve */
  uncalNoOdds?: boolean;
  /** (Oct 6, pricing wave 4) the live-bid floor is the bid itself at every
   *  distance from the close (no BID_FLOOR_LATE_LIFT). Measured, NOT
   *  adopted: worse on the Sep 14 tape (RR lots 1–3 days out realized 1.21×
   *  the bid) — §15 */
  bidLiftOff?: boolean;
  /** (Oct 6, pricing wave 4) inside the last BID_FLOOR_FINAL_DAYS before the
   *  close the floor is the bid itself — the late lift applies 1–3 days out
   *  only (Sep 24 tape: floored lots closing within 24h realized 1.00× the
   *  bid, 10 of 14 exactly at it) */
  bidLift24h?: boolean;
  /** (Oct 6, pricing wave 5) OBJECT-TYPE BOUNDARIES (comp-purity
   *  objectBoundaryFault, the BOUNDARY5 rules): a cut signature never prices
   *  a letter, a manuscript never a letter, another space mission or flight
   *  status, a subject-only archive title ("Woodrow Wilson") never prices an
   *  object, jewelry / material culture never priced by paper (the work /
   *  colorway rules are measured and off — §16) */
  objectBoundary?: boolean;
  /** (Oct 6, pricing wave 5) a memorabilia target whose own title is only a
   *  subject (comp-purity.isBareSubjectTitle) abstains ('identity-less') when
   *  its comps span more than MEM_ID_LESS.spread× (0 = always) */
  memIdLessAbstain?: boolean;
  /** (Oct 6, pricing wave 5) another named work of the suite / another
   *  colorway (comp-purity workConflict / colorConflict) is a PURITY fault —
   *  it carries no directional call; the value pool keeps it */
  workPurity?: boolean;
  /** (Oct 6, pricing wave 6) THE SCALE-CONSISTENT POOL: on an art / design
   *  estimate lot, a comp whose hammer sits more than COMP_SCALE.est× outside
   *  the printed estimate AND more than COMP_SCALE.pool× off the would-be
   *  pool's own median leaves the pool (another object that shares the title:
   *  the "dans la nuit" plate for "Minotaure aveugle … I", the book for one
   *  of its plates), provided COMP_SCALE.minKeep comps remain. The
   *  identity-less and pool-scale abstentions still read the unfiltered
   *  pool. Measured, NOT adopted: hand-judged TEST art wrong share 21.9 →
   *  16.9% and holdout art 27.2 → 27.1%, but live art error 25.2 → 26.7%
   *  (Sep 14) and 25.2 → 27.2% (Sep 24) — §17 */
  compScale?: boolean;
  /** (Oct 6, pricing wave 6) THE CATALOGUE POOL: an art target citing a
   *  catalogue-raisonné number whose gated pool holds ≥ CR_POOL.minN comps
   *  citing the same number prices off those alone. Measured, NOT adopted:
   *  no DEV pool qualifies (§17) */
  crPool?: boolean;
  /** (Oct 6, pricing wave 6) THE CATALOGUE FLOOR: the same-work comp floor
   *  on catalogue identity, art only — ≥ CR_WORK.minN comps sold ≤
   *  CR_WORK.maxAgeY ago that cite the target's catalogue-raisonné number
   *  (CR_WORK.idExact = 1: or share its full edition identity key) put at
   *  least CR_WORK.w of the prediction on the comps */
  crWork?: boolean;
  /** (Oct 6, pricing wave 7) THE MARKET TAILS: each market × path stretches
   *  (or tightens) the global path×tier value band's two tails so its own
   *  recency-weighted residuals fall below / above them VB_MARKET.q of the
   *  time (backtest-core.fitValueBands → valueBandByMarket) */
  vbMarket?: boolean;
  /** (Oct 6, pricing wave 7) THE REFERENCE FAMILY BOUND: a watch target with a
   *  numeric reference never prices off a comp of ANOTHER reference family
   *  (watchRefFamily: the leading digit run — 116610 ≠ 16610, 5711/1 = 5711);
   *  WATCH_REF_BOUND.refless = 0 also drops comps without a reference */
  watchRefBound?: boolean;
  /** (Oct 6, pricing wave 7) THE RR BID PULL (pullTowardBid): an RR value
   *  above BID_PULL.above × the live bid moves BID_PULL.w of the way (in log)
   *  to the bid — a quarter of RR lots hammer AT the snapshot bid */
  bidPull?: boolean;
  /** (Oct 6, pricing wave 7) THE NEW RELEASE: a sports card whose set year
   *  is within CARD_NEW.years of the valuation year abstains
   *  ('card:new-release') — a fresh release trades down as its print run
   *  reaches the market, so its comps (weeks old) over-call it */
  cardNewRelease?: boolean;
  /** (Oct 6, pricing wave 7) the calibrated odds clamp at ODDS_FLOOR.lo, not
   *  0.30 (backtest-core.calibrationOf) */
  oddsFloor?: boolean;
  /** (Oct 6, pricing wave 8) THE HABIT PREMIUM: an estimate lot whose comps
   *  read at least HABIT_PREMIUM.fr × the house's habit (flagRatio) carries a
   *  premium the printed estimate understates — the value × HABIT_PREMIUM.k.
   *  Measured and NOT adopted (docs/ENGINE_LANES.md §19) */
  habitPremium?: boolean;
  /** (Oct 6, pricing wave 10) THE TIER TAILS: each market × path × tier
   *  cell of the value band has its two tails raised to VB_TIER.k — the
   *  exponents that put 10% of the current engine's own point-in-time
   *  residuals below and 10% above it over the training window (2023-10 →
   *  2025-10, oneoff/qa/band-tier-fit.ts). The calibration rows carry the
   *  tier of the engine that wrote them (art / culture calObs are all 'low'),
   *  so the fitted tier bands cannot see the served 'high' tier's spread
   *  (backtest-core.fitValueBands) */
  vbTier?: boolean;
  /** (Oct 11 2026, W24) THE ESTIMATE SCALE: on an art / design estimate lot,
   *  a comp whose OWN house estimate (time-carried to the valuation day) sits
   *  more than EST_SCALE.ratio× from the target's estimate is another object
   *  that shares the title — the houses' experts priced the two an order of
   *  magnitude apart (Picasso's unique "Deux femmes à leur toilette", est.
   *  $80–120k, in the pool of a $7–9k aquatint; a $1k poster in a $10k
   *  triptych's). Unlike the wave-6 scale filter (compScale) it reads the
   *  comp's estimate, never its result: a hot sale over its own estimate
   *  stays in the pool */
  estScale?: boolean;
  /** (Oct 11 2026, W24) a unique work on paper never prices one on canvas /
   *  panel, or the reverse (comp-purity.uniqueSupportConflict) */
  uniqueSupport?: boolean;
  /** (Oct 11 2026, W24) unique 2-D works more than UNIQUE_SIZE.ratio× apart
   *  in surface area are different objects (comp-purity.uniqueSizeConflict) */
  uniqueSize?: boolean;
  /** (Oct 11 2026, W24) art lots dated more than WORK_YEAR.d years apart
   *  are different works (comp-purity.workYearConflict) */
  workYear?: boolean;
  /** (Oct 11 2026, W24) THE MAX BID IS THE ENGINE'S OWN: the live-bid floor
   *  (floorAtBid) lifts the expected hammer and the band low to the bid but
   *  never the max bid. It used to clamp the max bid into [bid, expected], so
   *  every lot whose bid had passed the engine's walk-away printed "worth up
   *  to" the live bid itself (137 of 969 valued live lots with a bid on Oct
   *  11: an NFL game-worn jersey at $2,500 on $1.5k comps, the Obama-signed
   *  Declaration print). The walk-away now stays where the comps put it —
   *  under the bid when the room has passed it, which is the call */
  maxBidOwn?: boolean;
  /** (Oct 11 2026, W24) THE MIXED POOL: an art / design estimate lot whose
   *  top-K pool is at least MIXED_POOL.share other works — comps the
   *  estimate-scale or work-date readers call another object (the estScale /
   *  workYear tests, applied as a COUNT, never as a filter) — abstains
   *  ('pool-mixed'). Filtering those comps out of the pool was measured and
   *  not adopted (the value got worse on both live books); a pool that is
   *  mostly other works is not a value either */
  mixedPoolAbstain?: boolean;
  /** (Oct 11 2026, W24) THE OTHER WORKS, MARKED: every served art / design
   *  estimate value names the pool comps the estimate-scale and work-date
   *  readers call another work (`value.otherWorkIds`). The value is
   *  unchanged — filtering them out, or abstaining on a mostly-other pool,
   *  measured worse or level (docs/ENGINE_LANES.md §22) — but the comps a
   *  page lists can say which rows are the same object */
  otherWorkMark?: boolean;
  /** (Oct 11 2026, W32) THE ESTIMATE CARRIED THROUGH TIME: an estimate lot's
   *  anchor (the estimate mid in blendPredict, the staleFloor's low, the W24
   *  target scale) is carried from its sale quarter to the index's asOf by
   *  the market index the comps already ride (estimateCarryOf). A live lot
   *  carries ×1 by construction; a settled row (W31) read years after its
   *  hammer is marked at today's level of its market, n-gated (thin index →
   *  confidence demotes a notch, `value.estCarry.thin`), and abstains
   *  ('no-index') when its market has no index to carry with */
  estCarry?: boolean;
  /** (W34, served Nov 30 2026) THE THIN GAP: a 'below' read at LOW confidence needs the comps at least
   *  LOW_CONF_GAP.fr × the house-adjusted ask — a small gap on a thin, loose pool is the one cell of the record that
   *  does not carry the claim (served record since Oct 2023: low-confidence flags at 1.3–2× beat their adjusted top
   *  44.8% of the time on open-ended estimates, n 612, and 39.0% on ranges, n 200, against 52.2% for all flags; the
   *  same tier at 2–3× runs 60.2% / 56.3%). Else signal = null, abstain 'flag:thin-gap'. The value is unchanged. */
  lowConfGap?: boolean;
  /** (W35, served Nov 30 2026) THE SMALLEST ASKS: an estimate under FLAG_MIN_EST.usd
   *  carries no 'below' read (abstain 'flag:small'). The served record put RR's "$100+" tier at 44.6% over 1,005
   *  flags since 2021 against 54% above it. Two holdout readings of the ~90 flags it removes disagreed (54.4% locally,
   *  38.9% on the workflow) because each was a different stride sample; on the whole holdout population the rule
   *  removes 1,028 flags that beat their adjusted top 47.2% of the time against 55.0% for the ones it keeps
   *  (docs/ENGINE_LANES.md section 26). The value is unchanged either way. */
  flagMinEst?: boolean;
  /** (W34) A WATCH WITH NO REFERENCE never claims 'high' confidence: valued off the model name alone its
   *  'high' tier ran 22.5% median error (n 389, since Oct 2023) — the referenced watches' 'low' tier (21.8%; their
   *  'high' 16.6%) — and its band covered 76.6% against 85.7%. Its directional read is NOT weaker (an 'above' call
   *  landed under the adjusted estimate 72.0% without a reference, 73.2% with one), so the call stays. */
  watchRefConf?: boolean;
  /** (W34) THE FORMS THE CLASS TABLE COULD NOT READ (comp-purity OBJECT_CLASSES_2 / FORM_RULES_2): artwork,
   *  cel, currency, more record formats, and a painted "portrait" is not a photograph — a photograph no longer
   *  prices off sketches, a cel off drawings, a signed bill off signed photographs (the hard object-class boundary).
   *  The art-print class is measured and OFF: a signed print and a signed photograph price alike (the 22 holdout
   *  flags that rule removed beat their top 59.1% of the time) */
  formClasses2?: boolean;
  /** (W34) THE ROOM HAS PASSED THE WALK-AWAY: a live lot whose bid is at or over the engine's own max bid
   *  (maxBidUsd, the comps' — FLAGS.maxBidOwn) is no longer called 'below' — the flag says "under what the comps
   *  support" while the value beside it says the bid is already past what to pay. Applied where the bid meets the
   *  value (floorAtBid, at publish and on the client's intraday bids): value.signal = null, abstain
   *  'flag:bid-passed', so the build stamp (engineFlagOf of this value), isFlagged and every surface agree. */
  bidPassed?: boolean;
  /** (W35, served Nov 30 2026) THE PREMIUM CLIFF: the undated tiered buyer's-premium table (Phillips and
   *  Bonhams always; Christie's / Sotheby's lots with no saleDate) is read as MARGINAL bands — premiums.ts
   *  setPremiumRules. Whole-hammer bands drop the all-in price $50k–$80k one dollar past $1M and do not invert.
   *  Touches only amounts over $1M hammer at those houses: every value, flag ratio and comp hammer under that is
   *  byte-identical. docs/ENGINE_LANES.md section 27. */
  premiumMarginal?: boolean;
}
/** The engine before the Oct 3 pass (raw-estimate Flags, premium-only
 *  anchor, ungated card tiers) — kept so the harnesses can replay it. */
export const ENGINE_FLAGS_LEGACY: EngineFlags = {
  version: '2026.09.27-blend-tadj', houseNormFlags: false, houseAnchor: false, cardGate: false, noEstGate: false,
};
/** The Oct 3 engine (house-normalized Flags on the all-in basis) — kept so
 *  the harnesses can replay it against CURRENT. */
export const ENGINE_FLAGS_HOUSE_GATE: EngineFlags = {
  version: '2026.10.03-house-gate',
  houseNormFlags: true, houseAnchor: true, cardGate: true, noEstGate: true,
};
/** (Oct 6 2026) THE HAMMER BASIS + one-notch confidence, promoted on the
 *  test-year holdout (oneoff/qa/engine-ab.ts, 4,917 estimate lots, one
 *  yardstick for both: the hammer over the house-adjusted top): flags 2,257 →
 *  1,148 at FLAG_GATE.minOddsHammer 45, precision 43.4% → 49.7%, edge 19.0 →
 *  21.2pt; flagged-odds calibration error per quarter 0.5–5.8pt (mean 3.0) →
 *  0.2–3.3pt (mean 1.4); value medErr 32.3% = 32.3%, ±30% 47.7% → 47.8%;
 *  band coverage 72.0% → 68.2%. Measured and NOT adopted: calHalfLife1y
 *  (fewer flags, odds calibration 1.4 → 3.1pt), singleFigure (flat: 1,152
 *  flags, same edge). docs/ENGINE_LANES.md §11. Kept so the harnesses can
 *  replay it against CURRENT. */
export const ENGINE_FLAGS_HAMMER_BASIS: EngineFlags = {
  ...ENGINE_FLAGS_HOUSE_GATE,
  version: '2026.10.06-hammer-basis',
  hammerBasis: true, confOnPublished: true,
};
/** (Oct 6 2026, pricing wave 2) COMP PURITY: the purity gate on every
 *  directional read + the ×5 strip, and the hard comp boundaries. Measured
 *  (docs/ENGINE_LANES.md §13): live (Sep 14 book graded to Oct 5) flag
 *  precision 47.5% → 56.0%, edge 24.7 → 38.7pt, estimate-lot medErr 26.5% →
 *  26.4%, band 70.7% → 71.8%; holdout precision 49.9% → 49.6%, edge 21.4 →
 *  20.1pt (within EDGE_TOL_PT), medErr 28.0% → 27.7% on the same lots; the
 *  hand-judged comp sample good 42.7% → 65.5%, wrong 18.0% → 11.0% among
 *  the comps that may carry a call. Measured and NOT adopted: purityPool,
 *  weightCap, exactBlend (§13). */
export const ENGINE_FLAGS_COMP_PURITY: EngineFlags = {
  ...ENGINE_FLAGS_HAMMER_BASIS,
  version: '2026.10.06-comp-purity',
  purityGate: true, compBoundary: true,
};
/** (Oct 6 2026, pricing wave 3) THE CLEAN POOL: the extended hard boundaries
 *  (plate / catalogue numbers, single plate vs set), the identity-less art
 *  abstention, watch dial variants, the stale-pool floor at the low
 *  estimate, the thin card pool's plain median. Measured on the comp-purity
 *  engine (docs/ENGINE_LANES.md §14): holdout flags 680 → 658, precision
 *  49.6 → 50.2%, edge 20.1 → 21.1pt, medErr 27.8% = 27.8% on the same lots
 *  (103 values withdrawn, 26.9% medErr); live (Sep 14 book) estimate medErr
 *  26.4 → 26.0%, ±30% 54.9 → 55.9%, band 71.8 → 72.8%, flag precision 56.0
 *  → 57.8%, edge 38.7 → 39.9pt; live card values medErr 21.0 → 19.9%, band
 *  78.1 → 80.0%. Measured and NOT adopted: pureRead, exactWeight, the
 *  quantity boundary (§14). Kept so the harnesses can replay it. */
export const ENGINE_FLAGS_WAVE3: EngineFlags = {
  ...ENGINE_FLAGS_COMP_PURITY,
  version: '2026.10.06-wave3',
  boundary2: true, idLessAbstain: true, watchVariant: true, staleFloor: true, cardThinMedian: true,
};
/** (Oct 6 2026, pricing wave 4) the partial house habit on single-point
 *  estimates, the wrong-scale pool abstention, the held sports / watches
 *  Flags, the 10/90 card band, no odds without calibration, no bid lift
 *  inside the final day. Measured per rule on the wave-3 engine
 *  (docs/ENGINE_LANES.md §15). Measured and NOT adopted: sameWork (no live
 *  lot qualifies), mediumKnownPool (live worse), bidLiftOff (Sep 14 tape
 *  worse). Kept so the harnesses can replay it. */
export const ENGINE_FLAGS_WAVE4: EngineFlags = {
  ...ENGINE_FLAGS_WAVE3,
  version: '2026.10.06-wave4',
  partialHabit: true, poolScale: true, flagHold: true, cardBandWide: true, uncalNoOdds: true, bidLift24h: true,
};
/** (Oct 6 2026, pricing wave 5) OBJECT-TYPE BOUNDARIES: a cut signature
 *  never prices a letter, a manuscript never anything else, another space
 *  mission or flight status, a subject-only archive title never prices an
 *  object, jewelry / material culture never priced by paper or photographs
 *  (BOUNDARY5); a subject-only memorabilia title abstains. Measured on the
 *  wave-4 engine (docs/ENGINE_LANES.md §16): hand-judged TEST comps wrong
 *  17.0% → 15.0% (culture 8.9 → 6.0%); holdout same-lot medErr 31.7 →
 *  31.6%, 133 values withdrawn at 56.8% medErr, flags precision 54.0 →
 *  54.1%, edge 24.3 → 25.3pt; live Sep 14 medErr 22.8% = 22.8% (14
 *  withdrawn at 32.7%), flag hit rate 67.1 → 67.9%; Sep 24 unchanged.
 *  Measured and NOT adopted: the work / colorway boundaries in the pool and
 *  as purity faults (workPurity), bulk, stamped unique-vs-multiple. */
export const ENGINE_FLAGS_WAVE5: EngineFlags = {
  ...ENGINE_FLAGS_WAVE4,
  version: '2026.10.06-wave5',
  objectBoundary: true, memIdLessAbstain: true,
};
/** (Oct 6 2026, pricing wave 6) THE CATALOGUE FLOOR: an art lot with ≥
 *  CR_WORK.minN comps sold in the last CR_WORK.maxAgeY years that are the
 *  same work by catalogue identity (the same catalogue-raisonné number, or
 *  the same edition identity key) puts at least CR_WORK.w of the
 *  prediction on the comps. Measured on the wave-5 engine
 *  (docs/ENGINE_LANES.md §17): holdout art medErr 27.2 → 26.6%, ±30% 53.4
 *  → 53.9%, band 70.1 → 70.3%, flags unchanged (90 values changed: 22.1 →
 *  20.4%); live Sep 14 art 25.2% = 25.2% (5 values changed), Sep 24
 *  untouched. Pools unchanged (hand-judged TEST wrong share as wave 5).
 *  Measured and NOT adopted: compScale (purer pools, TEST art wrong 21.9 →
 *  16.9%, but live art error 25.2 → 26.7% / 27.2%), crWork on watch
 *  references (live worse), crPool (no pool qualifies). */
export const ENGINE_FLAGS_WAVE6: EngineFlags = {
  ...ENGINE_FLAGS_WAVE5,
  version: '2026.10.06-wave6',
  crWork: true,
};
/** (Oct 6 2026, pricing wave 7) THE MARKET TAILS on the value band
 *  (vbMarket), THE RR BID PULL (bidPull), THE NEW RELEASE card abstention
 *  (cardNewRelease) and THE ODDS FLOOR (oddsFloor). Measured on the wave-6
 *  engine (docs/ENGINE_LANES.md §18). Measured and NOT adopted: the
 *  reference-family bound (watchRefBound), the Phillips structured
 *  reference (corpus-normalize USE_HOUSE_REFERENCE). */
export const ENGINE_FLAGS_WAVE7: EngineFlags = {
  ...ENGINE_FLAGS_WAVE6,
  version: '2026.10.06-wave7',
  vbMarket: true, bidPull: true, cardNewRelease: true, oddsFloor: true,
};
/** (Oct 6 2026, pricing wave 10) THE TIER TAILS on the value band (vbTier).
 *  Measured on the wave-7 engine (docs/ENGINE_LANES.md §21): holdout band
 *  coverage high 70.0 → 80.4%, medium 77.4 → 80.6%, low 77.9 → 79.4% (all
 *  76.6 → 80.1%, mean log width 1.22 → 1.34); values unchanged. */
export const ENGINE_FLAGS_WAVE10: EngineFlags = {
  ...ENGINE_FLAGS_WAVE7,
  version: '2026.10.06-wave10',
  vbTier: true,
};
/** (Oct 11 2026, W24) THE BUYER REVIEW: a unique work on paper never prices
 *  one on canvas / panel (uniqueSupport), unique works 2.5× apart in area are
 *  different objects (uniqueSize), the max bid stays the engine's own under
 *  the live-bid floor (maxBidOwn), and the pool rows that are other works
 *  are marked (otherWorkMark). Measured on the wave-10 engine
 *  (docs/ENGINE_LANES.md §22). Measured and NOT adopted: estScale and
 *  workYear as pool filters, mixedPoolAbstain. */
export const ENGINE_FLAGS_W24: EngineFlags = {
  ...ENGINE_FLAGS_WAVE10,
  version: '2026.10.11-w24',
  uniqueSupport: true, uniqueSize: true, maxBidOwn: true, otherWorkMark: true,
};
/** (Oct 11 2026, W32) THE ESTIMATE CARRIED THROUGH TIME (estCarry): the
 *  settled appraisal's anchor moved with the market index. Live values are
 *  byte-identical to W24 (the carry is ×1 on a live lot). MEASURED AND NOT
 *  ADOPTED: on 13,339 repeat-sale pairs (the same object / work / reference
 *  / edition sold at t1 and again at t2, the t1 row valued as of t2 against
 *  the t2 price) the carried value was worse at every age gap under 4 years
 *  (object-level medErr 0–1y 30.6 → 32.7%, 1–2y 34.3 → 37.8%, 2–4y 39.7 →
 *  42.2%, 4y+ 102.5 → 102.1%) — the market index's move carries no
 *  information about one object's own move (slope 0.03, corr 0.01).
 *  docs/ENGINE_LANES.md §24. Kept as a replayable flag set for the harness
 *  (scripts/oneoff/qa/w32-repeat-pairs.ts); never served. */
export const ENGINE_FLAGS_W32: EngineFlags = {
  ...ENGINE_FLAGS_W24,
  version: '2026.10.11-w32',
  estCarry: true,
};
/** (Nov 29 2026, W33) COMPS THAT ARE A DIFFERENT OBJECT. An audit of the live book found 16 of the 40 largest flags
 *  pooled unlike things — a set of four against single pieces, a nicknamed or military watch against the standard
 *  reference. Two rules narrow what may sit in a pool: variants2 (comp-purity WATCH_VARIANTS_2) and shapeQty2 (comps
 *  lotShapeOf). MEASURED on the holdout, the candidate forming its own pools (12,770 lots valued by both):
 *  value error unchanged (medErr 25.7%, within 30% 55.4%, band 82.8%); flags 2,048 -> 2,022; adjusted edge
 *  25.6 -> 25.8 pt; adjusted precision 53.8 -> 54.1%. PROMOTED. docs/ENGINE_LANES.md section 25. */
export const ENGINE_FLAGS_W33: EngineFlags = { ...ENGINE_FLAGS_W24, version: '2026.11.29-w33', variants2: true, shapeQty2: true };
/** (Nov 30 2026, W34) WHICH CALLS THE EVIDENCE CARRIES. Four rules, each weighed alone on the holdout by the
 *  engine-candidate workflow (run 46357956697, full corpus) before it was served: lowConfGap — flags 2,014 -> 1,614,
 *  adjusted precision 51.5 -> 54.3%, edge 25.8 pt, the 400 flags it removed beat their top 40.5% of the time;
 *  watchRefConf — neutral (watch medErr 21.5 -> 21.4%, band 82.3 -> 82.5%); formClasses2 — neutral (8 flags removed, 1
 *  added); bidPassed — a consistency rule the holdout cannot replay (no bids). PROMOTED. flagMinEst was measured
 *  beside them and left out on conflicting evidence. docs/ENGINE_LANES.md section 26. */
export const ENGINE_FLAGS_W34: EngineFlags = { ...ENGINE_FLAGS_W33, version: '2026.11.30-w34', lowConfGap: true, watchRefConf: true, formClasses2: true, bidPassed: true };
/** (Nov 30 2026, W35) THE SMALLEST ASKS AND THE PREMIUM CLIFF. Both weighed alone on W34 by the engine-candidate
 *  workflow (run 46445597020, main, full corpus): flagMinEst — flags 1,609 -> 1,529, adjusted precision 54.3 -> 55.1%,
 *  edge 26.8 pt, the 80 flags removed beat their top 38.8%; on the WHOLE holdout population the rule removes 1,111
 *  flags that beat 46.3% ± 1.5 (a floor of $150 removes the same tier, $250 removes 7,323 at 53.9% — $200 is the
 *  edge). premiumMarginal — neutral on the holdout (medErr 25.7%, flags 1,609, 0 removed, 0 added): a correctness
 *  rule that moves only amounts over $1M hammer on the undated tiered table. Whole candidate: PROMOTE.
 *  docs/ENGINE_LANES.md sections 26-27. premiums.PREMIUM_MARGINAL_DEFAULT moves with it. */
export const ENGINE_FLAGS_W35: EngineFlags = { ...ENGINE_FLAGS_W34, version: '2026.11.30-w35', flagMinEst: true, premiumMarginal: true };
export const ENGINE_FLAGS_CURRENT: EngineFlags = ENGINE_FLAGS_W35;
/** The candidate under evaluation. Equal to CURRENT's flags when nothing is
 *  pending — a candidate run then reports a no-op comparison. Nothing is pending. */
export const ENGINE_FLAGS_CANDIDATE: EngineFlags = {
  ...ENGINE_FLAGS_CURRENT, version: `${ENGINE_FLAGS_CURRENT.version}+cand`,
};
/** THE RULES UNDER MEASUREMENT, ONE AT A TIME. validate-engine prices the holdout once more per key (CURRENT + that
 *  flag alone) so each rule is weighed by itself, whether or not the candidate carries it. `pool`: the rule changes
 *  what may sit in a comp pool, so it forms its own. `publishOnly`: it acts where a live bid meets the value
 *  (floorAtBid) — the holdout has no bid and the replay cannot see it. A key the served engine already carries is
 *  skipped. */
export const CANDIDATE_FLAG_KEYS: { key: keyof EngineFlags; pool?: true; publishOnly?: true }[] = [
  { key: 'lowConfGap' }, { key: 'flagMinEst' }, { key: 'watchRefConf' }, { key: 'formClasses2', pool: true }, { key: 'bidPassed', publishOnly: true },
  { key: 'premiumMarginal' },
];
/** THE served engine version (= ENGINE_FLAGS_CURRENT.version) */
export const ENGINE_VERSION = ENGINE_FLAGS_CURRENT.version;
let FLAGS: EngineFlags = ENGINE_FLAGS_CURRENT;
export function setEngineFlags(f: EngineFlags | null) {
  FLAGS = f || ENGINE_FLAGS_CURRENT;
  // the purity and shape readers live in their own modules: they follow the flag set in force
  setPurityRules({ variants2: !!FLAGS.variants2, shapeQty2: !!FLAGS.shapeQty2, formClasses2: !!FLAGS.formClasses2 });
  setShapeRules({ shapeQty2: !!FLAGS.shapeQty2 });
  // and the premium schedule (premiumMarginal: the undated tiered table as marginal bands)
  setPremiumRules({ marginal: !!FLAGS.premiumMarginal });
}
export function getEngineFlags(): EngineFlags { return FLAGS; }
// the purity and shape readers start on the served set's rules
setEngineFlags(null);

/* ── THE HOUSE-BIAS INDEX (Oct 3 2026; built by indices.makeHouseBiasIndexer) ──
   Point-in-time recency-weighted median of log(realized all-in / estimate
   mid) per house × market × estimate kind, shrunk up a ladder to the global.
   `ref` is the global BAND habit — houseFactorOf returns exp(cell − ref), the
   house's habit RELATIVE to a typical band estimate (≈1 for a typical band
   house; RR's single-point lows read ≈2–3). Set by the caller (build-market
   for today, the backtest replay and validate-engine per quarter). */
export interface HouseBias {
  asOf: string;
  ref: number;
  /** 'g:et' · 'm:<market>:et' · 'h:<house>:et' · 'mh:<market>|<house>:et' → shrunk log ratio */
  cells: Record<string, number>;
  n: Record<string, number>;
}
let HB: HouseBias | null = null;
export function setHouseBias(hb: HouseBias | null) { HB = hb; }
export function getHouseBias(): HouseBias | null { return HB; }
/** clamp on the house multiplier — past ×/÷4 the cell is a data fault */
const HOUSE_FACTOR_CLAMP = [0.25, 4] as const;
/** The house's estimate habit for this lot: the most specific cell present
 *  (market×house → house → market → global). `log` is the cell itself
 *  (log realized all-in / estimate mid); `f` = exp(log − ref), the habit
 *  relative to the global band habit. */
export function houseFactorOf(market: string | null | undefined, house: string | null | undefined, et: EstKind, hb: HouseBias | null = HB): { f: number; log: number; key: string } | null {
  if (!hb) return null;
  const m = market || 'other';
  // (Oct 6) under the single-figure split a band reads the TRUE-range cells
  // ('r': low < high) and a single figure its own ('s'); both relative to the
  // true-range global habit
  if (FLAGS.singleFigure && (et === 'b' || et === 's')) {
    const k2 = et === 'b' ? 'r' : 's';
    const ref = hb.cells['g:r'] ?? hb.ref;
    const keys2 = house ? [`mh:${m}|${house}:${k2}`, `h:${house}:${k2}`, `m:${m}:${k2}`, `g:${k2}`] : [`m:${m}:${k2}`, `g:${k2}`];
    for (const k of keys2) {
      const c = hb.cells[k];
      if (typeof c === 'number' && Number.isFinite(c)) {
        const f = Math.min(HOUSE_FACTOR_CLAMP[1], Math.max(HOUSE_FACTOR_CLAMP[0], Math.exp(c - ref)));
        return { f, log: Math.log(f) + ref, key: k };
      }
    }
    if (et === 's') return null;
  }
  const keys = house ? [`mh:${m}|${house}:${et}`, `h:${house}:${et}`, `m:${m}:${et}`, `g:${et}`] : [`m:${m}:${et}`, `g:${et}`];
  for (const k of keys) {
    const c = hb.cells[k];
    if (typeof c === 'number' && Number.isFinite(c)) {
      const f = Math.min(HOUSE_FACTOR_CLAMP[1], Math.max(HOUSE_FACTOR_CLAMP[0], Math.exp(c - hb.ref)));
      return { f, log: Math.log(f) + hb.ref, key: k };
    }
  }
  return null;
}
/** The estimate kind of a lot under the flags in force: 'b' a two-sided band,
 *  'p' a single bound (RR's "$500+"), and — with FLAGS.singleFigure — 's' a
 *  single printed figure (low == high; Wright/Rago "$5,000"), which clears its
 *  "high" 78–89% of the time against 45–68% for real ranges. */
export type EstKind = 'b' | 'p' | 's';
export function estKindOf(estLow: number | null | undefined, estHigh: number | null | undefined, flags: EngineFlags = FLAGS): EstKind {
  const lo = estLow || 0, hi = estHigh || 0;
  if (lo > 0 && hi > 0) return flags.singleFigure && lo === hi ? 's' : 'b';
  return 'p';
}

/** Median estimate high / estimate mid over band estimates (sold archive,
 *  n=4,496: 1.20, IQR 1.17–1.33) — the band-equivalent top of a single-point
 *  estimate. */
export const BAND_TOP_RATIO = 1.2;
/** THE HOUSE-ADJUSTED TOP (Oct 3 2026): the estimate's high as a typical
 *  band house would have written it — band estimates: high × the house
 *  factor; single-point ("$500+") estimates: the point × the house factor ×
 *  BAND_TOP_RATIO. "Beat" in the Flags' odds and precision means realized
 *  above THIS (a single-point low is beaten ~85% of the time by policy, which
 *  made every RR flag read 85% odds). f = 1 when no index is loaded. */
export function adjustedTop(estLow: number | null | undefined, estHigh: number | null | undefined, f = 1, kind?: EstKind): number {
  const lo = estLow || 0, hi = estHigh || 0;
  if (kind === 's') return lo * f * BAND_TOP_RATIO;
  if (lo > 0 && hi > 0) return hi * f;
  return (lo || hi) * f * BAND_TOP_RATIO;
}

/* ── THE BUYER'S FIELDS (Oct 3 2026): expected hammer + band + max bid ──
   The product leads with the HAMMER — what the gavel most likely falls at,
   on the SAME basis as the house estimate printed next to it (house
   estimates are hammer-basis; every engine price — compValueUsd, low, high —
   is all-in, premium-inclusive). One rule:
     expectedHammerUsd  = compValueUsd ÷ premiumFactor     (the median prediction)
     bandLowUsd/HighUsd = low/high ÷ premiumFactor         (the calibrated outcome band)
     maxBidUsd          = the MAXBID_Q (30%) quantile of the calibrated
                          outcome distribution ÷ premiumFactor — the hammer
                          only ~30% of comparable outcomes cleared at or
                          below: bid to here and you are buying in the cheap
                          third of where this lot is expected to land.
                          Clamped into [bandLowUsd, expectedHammerUsd].
   premiumFactor = the lot's stamped premium, else the house schedule
   (premiums.lotAllInFactor). backtest.json calibration.maxBidCalibration
   measures the realized share below max bid per market (nominal 30%). */
export const MAXBID_Q = 0.3;
/** uncalibrated max-bid position: the q=0.30 point between the median and a
 *  ~13% band low under a log-normal outcome (z0.30 / z0.13 = 0.524 / 1.126) */
const MAXBID_T = 0.465;
export interface BuyerFields {
  expectedHammerUsd: number;
  bandLowUsd: number;
  bandHighUsd: number;
  maxBidUsd: number;
  premiumFactor: number;
  engineVersion: string;
}
export function buyerFields(
  lot: { auctionHouse?: string | null; buyerPremiumPct?: number | null; saleDate?: string | null },
  predAllIn: number, lowAllIn: number, highAllIn: number, mbAllIn?: number | null,
): BuyerFields {
  let mb = typeof mbAllIn === 'number' && mbAllIn > 0 ? mbAllIn
    : lowAllIn > 0 && lowAllIn < predAllIn ? predAllIn * Math.pow(lowAllIn / predAllIn, MAXBID_T) : predAllIn;
  if (mb > predAllIn) mb = predAllIn;
  if (lowAllIn > 0 && mb < lowAllIn) mb = lowAllIn;
  // every figure through the lot's own all-in → hammer inverse (the dated
  // schedule in force on its sale date where the house has one; else the
  // undated schedule read at the predicted hammer's band, as before)
  const hammerOf = (x: number) => lotHammerFromAllIn(lot, x, predAllIn / 1.25);
  const xh = hammerOf(predAllIn);
  const pf = xh > 0 ? predAllIn / xh : lotAllInFactor(lot, predAllIn / 1.25);
  const r = (x: number) => Math.round(hammerOf(x));
  return {
    expectedHammerUsd: Math.round(xh), bandLowUsd: r(lowAllIn), bandHighUsd: r(highAllIn), maxBidUsd: r(mb),
    premiumFactor: Math.round(pf * 1000) / 1000, engineVersion: FLAGS.version,
  };
}

/** (Oct 6 2026) THE LIVE-BID FLOOR. A live lot's hammer cannot land below the
 *  bid already on it (currentBid is a HAMMER bid), so every served value is
 *  floored there: expectedHammerUsd = max(xh, bid), and inside the last
 *  BID_FLOOR_LATE_DAYS of the sale max(xh, bid × BID_FLOOR_LATE_LIFT) — a lot
 *  that close still draws at least one more increment. The band low and max
 *  bid are floored at the bid itself; the all-in fields keep their meaning
 *  (compValueUsd / low / estimateUsd = hammer × the lot's premium at that
 *  hammer). vsBid stays the COMPS read (it is computed before the floor).
 *  Measured on the served tape (Sep 20 – Oct 5, 3,189 graded lots, first
 *  served value): median abs error 154% → 86.0% (floor alone 86.9%), ±30%
 *  17.8% → 25.0%, bias 1.61 → 1.29; last served value 154% → 60.2% (floor
 *  alone 66.5%); card exact tier 67% → 36%. Applied at publish (build-market),
 *  never inside the replay — a holdout lot has no bid at valuation time. */
export const BID_FLOOR_LATE_DAYS = 3;
export const BID_FLOOR_LATE_LIFT = 1.1;
/** (wave 4) EngineFlags.bidLift24h: the window before the close with no lift */
export const BID_FLOOR_FINAL_DAYS = 1;
export function floorAtBid<V extends Partial<ValueResult> & { compValueUsd: number }>(
  v: V, lot: { currentBid?: number | null; auctionHouse?: string | null; buyerPremiumPct?: number | null; saleDate?: string | null; saleDateTime?: string | null },
  nowMs: number,
): V {
  return bidPassedOf(floorAtBid0(v, lot, nowMs), lot);
}
/** (W34, EngineFlags.bidPassed) THE ROOM HAS PASSED THE WALK-AWAY. A 'below' read on a lot whose live bid
 *  is at or over the engine's own max bid is withdrawn: signal = null, abstain 'flag:bid-passed'. It lives here, on
 *  the value, because every reader of the call derives from the value — the build stamps lot.signal =
 *  comps.engineFlagOf(lot) from it, isFlagged reads that stamp, the face prints it — so the four cannot disagree (a
 *  display-level version of this rule left the stamp at 131 flags and the surfaces at 119). A lot object that already
 *  WEARS a build stamp (the client's intraday re-floor, lib/eager-book) has the stamp withdrawn with it. */
export function bidPassedOf<V extends Partial<ValueResult>>(v: V, lot: { currentBid?: number | null }): V {
  if (!FLAGS.bidPassed) return v;
  const bid = lot.currentBid || 0;
  if (!(bid > 0) || !v.signal || !v.signal.label.startsWith('below')) return v;
  if (!(typeof v.maxBidUsd === 'number' && v.maxBidUsd > 0 && bid >= v.maxBidUsd)) return v;
  const stamped = lot as { signal?: { label?: string | null } | null };
  if (stamped.signal && stamped.signal.label === 'Below Market') stamped.signal = null;
  return { ...v, signal: null, abstain: 'flag:bid-passed' };
}
function floorAtBid0<V extends Partial<ValueResult> & { compValueUsd: number }>(
  v: V, lot: { currentBid?: number | null; auctionHouse?: string | null; buyerPremiumPct?: number | null; saleDate?: string | null; saleDateTime?: string | null },
  nowMs: number,
): V {
  const bid = lot.currentBid || 0;
  if (!(bid > 0)) return v;
  const closeMs = Date.parse(String(lot.saleDateTime || lot.saleDate || ''));
  const daysOut = Number.isFinite(closeMs) ? (closeMs - nowMs) / 86_400_000 : Infinity;
  const late = daysOut <= BID_FLOOR_LATE_DAYS;
  // (wave 4, FLAGS.bidLift24h) the final day's bid is close to the hammer:
  // no lift inside BID_FLOOR_FINAL_DAYS
  const final = !!FLAGS.bidLift24h && daysOut <= BID_FLOOR_FINAL_DAYS;
  const floor = bid * (late && !final && !FLAGS.bidLiftOff ? BID_FLOOR_LATE_LIFT : 1);
  const xh = v.expectedHammerUsd ?? (v.premiumFactor ? v.compValueUsd / v.premiumFactor : lotHammerFromAllIn(lot, v.compValueUsd));
  const bidAllIn = Math.round(bid * lotAllInFactor(lot, bid));
  // (wave 4) a value without the hammer band (no bandLowUsd) still has its
  // all-in low floored — it used to pass through under the bid
  const lowUnder = v.bandLowUsd != null ? v.bandLowUsd < bid : (v.low ?? Infinity) < bidAllIn;
  if (xh >= floor && !lowUnder) return v;
  const out = { ...v } as V;
  if (xh < floor) {
    const pf = lotAllInFactor(lot, floor);
    const allIn = Math.round(floor * pf);
    out.expectedHammerUsd = Math.round(floor);
    out.premiumFactor = Math.round(pf * 1000) / 1000;
    out.compValueUsd = allIn;
    if (out.estimateUsd != null) out.estimateUsd = allIn;
    if ((out.high ?? 0) < allIn) out.high = allIn;
    if ((out.bandHighUsd ?? 0) < out.expectedHammerUsd) out.bandHighUsd = out.expectedHammerUsd;
    out.bidFloor = Math.round(floor);
  }
  if (out.bandLowUsd != null && out.bandLowUsd < bid) out.bandLowUsd = Math.round(bid);
  if (out.low != null && out.low < bidAllIn) out.low = bidAllIn;
  if (out.maxBidUsd != null) {
    const lo = out.bandLowUsd ?? Math.round(bid), hi = out.expectedHammerUsd ?? Infinity;
    // (W24, FLAGS.maxBidOwn) the walk-away is the comps', never the bid: the
    // floor only ever raises the expected hammer, so the engine's max bid
    // (≤ the unfloored expected hammer) still sits inside [0, expected]
    out.maxBidUsd = FLAGS.maxBidOwn ? Math.min(hi, out.maxBidUsd) : Math.min(hi, Math.max(lo, out.maxBidUsd));
  }
  return out;
}

/** (Oct 6 2026, pricing wave 7, EngineFlags.bidPull) THE RR BID PULL. RR
 *  Auction's hammers are bimodal around the live bid: on the Sep 14 book 56
 *  of 253 valued RR lots hammered AT the snapshot bid (no further bidding)
 *  while the rest ran on — the comps value, which only sees the second mode,
 *  over-called the book (median realized / value 0.91). A value above
 *  BID_PULL.above × the live bid moves BID_PULL.w of the way to the bid in
 *  log (value^(1−w) · bid^w); the band and every all-in figure scale with
 *  it. Applied at publish before floorAtBid (the floor still holds). Tuned
 *  on the Sep 14 RR book only (docs/ENGINE_LANES.md §18). */
export const BID_PULL = { houses: ['RR Auction'] as string[], above: 1.15, w: 0.15 };
export function pullTowardBid<V extends Partial<ValueResult> & { compValueUsd: number }>(
  v: V, lot: { currentBid?: number | null; auctionHouse?: string | null; buyerPremiumPct?: number | null; saleDate?: string | null },
): V {
  if (!FLAGS.bidPull) return v;
  const bid = lot.currentBid || 0;
  if (!(bid > 0) || !BID_PULL.houses.includes(String(lot.auctionHouse || ''))) return v;
  const xh = v.expectedHammerUsd ?? (v.premiumFactor ? v.compValueUsd / v.premiumFactor : lotHammerFromAllIn(lot, v.compValueUsd));
  if (!(xh > BID_PULL.above * bid)) return v;
  const q = Math.exp((1 - BID_PULL.w) * Math.log(xh) + BID_PULL.w * Math.log(bid));
  const s = q / xh;
  const sc = (x: number) => Math.round(x * s);
  const out = { ...v } as V;
  out.compValueUsd = sc(v.compValueUsd);
  out.expectedHammerUsd = Math.round(q);
  if (typeof v.low === 'number') out.low = sc(v.low);
  if (typeof v.high === 'number') out.high = sc(v.high);
  if (v.estimateUsd != null) out.estimateUsd = sc(v.estimateUsd);
  if (v.bandLowUsd != null) out.bandLowUsd = sc(v.bandLowUsd);
  if (v.bandHighUsd != null) out.bandHighUsd = sc(v.bandHighUsd);
  if (v.maxBidUsd != null) out.maxBidUsd = sc(v.maxBidUsd);
  return out;
}

export interface ValueResult {
  /** the pool this was computed from (real sales, inspectable) */
  poolIds: string[];
  /** (W24) the poolIds the estimate-scale / work-date readers call ANOTHER
   *  work (comp-purity W24) — they still price the value; a comps list can
   *  set them apart. Absent when none (or the target has no estimate). */
  otherWorkIds?: string[];
  n: number;
  /** weighted-median comp value in USD */
  compValueUsd: number;
  /** comp dispersion (q1..q3) for the band */
  low: number;
  high: number;
  /** DIRECTIONAL (estimate lots): comps vs the lot's estimate midpoint */
  compRatio: number | null;
  signal: { label: SignalLabel; strength: 'strong' | 'moderate' | 'slight'; beatRatePct: number } | null;
  /** ABSOLUTE (Goldin/no-estimate): the value estimate + under/over vs live bid */
  estimateUsd: number | null;
  vsBid: { label: 'below recent comps' | 'above recent comps' | 'in line'; pct: number } | null;
  confidence: 'high' | 'medium' | 'low';
  /** which gate built the pool: 'main' = strict 0.50/65; 'fallback' = the
   *  relaxed 0.45/55 tier used only when the strict pool is thin (validated:
   *  marginal cohort +38.9%/63.1% — indistinguishable from the main engine) */
  tier?: 'main' | 'fallback';
  /** the strongest identity match found, if any (drives "this exact item…") */
  exact: { id: string; realizedUsd: number; saleDate: string; cls: 'physicalMatch' | 'modelMatch' } | null;
  /** provenance of this value. Absent/'hedonic' = the estimateValue engine above.
   *  'card-comp' = the tiered SPORTS-CARD comp value (build-market.ts §3): a live
   *  bid-only Goldin card valued from past sales of that exact card / that player,
   *  NOT the hedonic engine — signal is always null on these. */
  basis?: 'hedonic' | 'card-comp';
  /** count of exact-identity comps (same watch reference / same art edition)
   *  in the top pool — the non-card analogue of a card tier-1 match */
  idn?: number;
  /** PARTIAL abstention (P1-6): a value exists but a product on top of it was
   *  withheld and why (e.g. a tier-3 card median that carries no vsBid call).
   *  Full abstentions come back as { value: null, abstain } from
   *  estimateValueEx and are stamped on the LOT as `abstain`. */
  abstain?: string;
  /** card-comp tier that produced this value (build-market §3e) */
  cardTier?: 'exact' | 'grade-adj' | 'player' | 'tcg-exact' | 'tcg-grade-adj';
  /** (Sep 27 2026) THE POOL'S OWN MEDIAN: the recency-weighted median of the
   *  comp prices exactly as listed (unadjusted) — the statistic compRatio and
   *  the Flags are computed on (= compRatio × estimate mid on estimate lots).
   *  compValueUsd is now the published PREDICTION (on estimate lots the house
   *  estimate × premium × a shrunk comp adjustment — see `blendW`; on
   *  no-estimate lots the time-adjusted comp value), so every surface that
   *  prints "the comps' median" next to the pool rows must read THIS field. */
  compMedianUsd?: number;
  /** (Sep 27 2026) the comp median with every comp carried to the valuation
   *  date by its market's point-in-time index — the prediction's comp input */
  compAdjUsd?: number;
  /** weight the prediction put on the comps vs the house estimate (0 = pure
   *  house × premium, 1 = pure comps); absent on no-estimate lots */
  blendW?: number;
  /** (Oct 3 2026) THE FLAG STATISTIC: comp median / (estimate mid × the
   *  house's own estimate habit, houseFactor). The signal (label, strength,
   *  beatRatePct) is called on THIS ratio; compRatio stays the raw
   *  comps-vs-estimate ratio (the ×5 data-fault sanity reads it). Equal to
   *  compRatio when no house-bias index is loaded or the flag is off. */
  flagRatio?: number | null;
  /** the house multiplier the flag ratio divided by (1 = typical band house) */
  houseFactor?: number;
  /** (Oct 3 2026) THE BUYER'S FIELDS — hammer basis (see buyerFields) */
  expectedHammerUsd?: number;
  bandLowUsd?: number;
  bandHighUsd?: number;
  maxBidUsd?: number;
  /** all-in = hammer × premiumFactor */
  premiumFactor?: number;
  /** the engine version that produced this value */
  engineVersion?: string;
  /** (Oct 6 2026) set when the live-bid floor lifted the expected hammer:
   *  the floor it was lifted to (hammer USD) — see floorAtBid */
  bidFloor?: number;
  /** (Oct 3 2026, card/TCG values) the publish-gate record of this value's
   *  market × tier × confidence cell over the trailing year, out of sample:
   *  graded n, share within ±30%, median realized / value */
  gate?: { n: number; within30Pct: number | null; bias: number | null };
  /** (Oct 11 2026, W32) THE ESTIMATE CARRY on an estimate lot read after its
   *  sale quarter (the settled appraisal): the multiplier the anchor was
   *  carried by (market index at asOf / at the sale quarter), the smaller of
   *  the two quarters' sale counts, the quarters, and `thin` when the index
   *  was under EST_CARRY.minN at either end or fell back past the sale
   *  quarter (confidence was demoted a notch). Absent when nothing was
   *  carried (a live lot, a no-estimate lot). */
  estCarry?: { f: number; n: number; from: string; to: string; thin?: true };
}

/** Why the engine declined to value a lot (P1-6). Stable, greppable codes —
 *  served on the lot as `abstain` so a client can tell "abstained" from
 *  "never ran" (a lot with neither `value` nor `abstain` was never scored). */
export type AbstainReason =
  | 'pool<3'            // fewer than 3 comps cleared even the relaxed gate
  | 'no-candidates'     // nothing to compare against (empty prior roster)
  | 'no-identity'       // card/TCG tiers: the title yields no comp key
  | 'dispersion'        // pool disagrees with itself past the guard
  | 'no-value'          // weighted median collapsed to 0
  | 'stale'             // (Oct 6) every comp in the pool sold > PURITY.maxAgeY ago
  | 'identity-less'     // (Oct 6, wave 3) an art title naming no object, comps spanning > ID_LESS.spread×
  | 'pool-scale'        // (Oct 6, wave 4) comp median outside ×/÷ POOL_SCALE.ratio of the estimate
  | 'pool-mixed'        // (Oct 11, W24) most of the top pool is other works (another estimate scale / date)
  | 'no-index'          // (Oct 11, W32) an estimate lot read after its sale quarter whose market has no index to carry the estimate with
  | 'card:pool<2'       // card tiers: exact/ladder pools too thin, no player pool
  | 'card:player<5'     // card tier 3: player pool under the floor (legacy)
  | 'card:player-tier'  // (Sep 27) only a PLAYER median exists — abstains (2.87× live)
  | 'card:stale'        // (Sep 27) the card's pools hold no sale in the last 3 years
  | 'tcg:pool<2'        // TCG tier: exact/ladder pools too thin
  | 'card:new-release'  // (Oct 6, wave 7) a release under CARD_NEW.years old (cardNewRelease)
  // (Oct 3 2026) THE PUBLISH GATES — a value was computed but its cell's
  // trailing-year out-of-sample record misses the bar (cards-gate.CARD_GATE)
  | 'card:uncalibrated'   // card/TCG cell under 50 graded rows
  | 'card:gate-accuracy'  // card/TCG cell under 45% within ±30%
  | 'card:gate-bias'      // card/TCG cell biased past ×/÷1.15 after correction
  | 'noest:uncalibrated'  // no-estimate market × tier never measured
  | 'noest:gate-accuracy' // no-estimate cell under 45% within ±30%
  | 'noest:gate-bias';    // no-estimate cell biased past ×/÷1.15

const MIN_COS = 0.65;   // comp-pool inclusion (calibrated: below this is a different object)
const TOP_K = 10;

// Comp-pool inclusion gate. Admits a comp when its title cosine clears a floor
// AND cos+bonus (score) clears a bar — so comps whose wording dips just under the
// old 0.65 floor but whose STRUCTURED agreement (same reference/model/entity →
// bonus) lifts score to ≥65 are kept (the engine already calls them the same
// object). Validated via scripts/gate-ab.ts temporal-holdout A/B: vs the old raw
// 0.65 floor this values +5% more lots and +172 below-market calls with IDENTICAL
// predictive edge (+40% flagged median, 63% beatHigh, 24-pt edge — all unchanged).
// Mutable so the A/B harness can flip it. score = round((cosine+bonus)*100).
export const COMP_GATE = { cosFloor: 0.50, minScore: 65 };
// Tier-b fallback gate (validated ADOPT): used ONLY when the strict gate yields
// <3 comps — never replaces a strict pool. Holdout: +1,744 lots (30.6→37.5%
// coverage) whose flagged cohort measured +38.9%/63.1%, statistically
// indistinguishable from the main engine; confidence is capped at 'medium'.
export const FALLBACK_GATE = { cosFloor: 0.45, minScore: 55 };
function passesGateWith(g: { cosFloor: number; minScore: number }, m: { cls: string; cosine: number; score: number; idExact?: boolean }): boolean {
  if (m.cls === 'none') return false;
  // exact structured identity (same numeric watch reference / same art
  // edition) IS the object — admit past the wording gates. similarity already
  // floors these at cosine 0.2 so pure noise never carries the flag.
  if (m.idExact) return true;
  return m.cosine >= g.cosFloor
    && (g.minScore === 0 || m.score >= g.minScore);
}
function passesGate(m: { cls: string; cosine: number; score: number }): boolean {
  return passesGateWith(COMP_GATE, m);
}

/** THE quantile (P2, Sep 2 2026): linear interpolation on a SORTED array —
 *  the one convention shared by the engine band, the comps.ts dispersion
 *  guards, the backtest's conformal bands and the value book. Defined once in
 *  stats.ts (quantileSorted); this export keeps the legacy 0-on-empty
 *  contract its existing callers rely on (emit-value-book). */
export function quantile(sortedVals: number[], q: number): number {
  const v = quantileSorted(sortedVals, q);
  return Number.isNaN(v) ? 0 : v;
}
const lerpQuantile = quantile;

/* ── POINT-IN-TIME DATE SEMANTICS (data contract, Sep 27 2026) ───────────
   A lot may carry `datePrecision: 'month' | 'year'` (absent = 'day'). A sale
   dated only to its month is KNOWN only once that month has ended; one dated
   only to its year, once that year has ended. `knownKey` sorts after every
   day of the sale's period and before the next period, so every
   point-in-time cut in the engine is `knownKey(comp) < valuationDay`. */
export function knownKey(l: { saleDate?: string | null; datePrecision?: string | null }): string {
  const d = (l.saleDate || '').slice(0, 10);
  const p = l.datePrecision;
  // 'unknown' precision (undated Goldin lots, empty saleDate) or no parseable
  // day: NEVER known at any cut — sorts after every real date
  if (p === 'unknown' || !/^\d{4}/.test(d)) return UNKNOWN_KEY;
  if (p === 'month' && d.length >= 7) return `${d.slice(0, 7)}-32`;
  if (p === 'year' && d.length >= 4) return `${d.slice(0, 4)}-13`;
  return d;
}
/** knownKey of an undated sale — greater than every real date */
export const UNKNOWN_KEY = '9999-99-99';
/** The data contract's precision union (app/types.ts) — absent = 'day'. */
export type DatePrecision = 'day' | 'month' | 'year' | 'unknown';

/* ── TIME ADJUSTMENT (Sep 27 2026) ──────────────────────────────────────
   Each comp is carried to the valuation date by its MARKET's price index
   before the median: a 2019 sale in a market that has since risen 30% is
   evidence of a 30%-higher price today. The index is built point-in-time
   (indices.buildTimeIndex over sales known before `asOf` only) and set here
   by the caller — build-market for the live book, the backtest replay per
   quarter. No index loaded → factor 1 everywhere (the pre-change engine). */
export interface TimeIndex {
  /** the valuation cut the index was built for (exclusive) */
  asOf: string;
  marketBySlug: Record<string, string>;
  /** market → quarter ('2024Q3') → index level (any base) */
  levels: Record<string, Record<string, number>>;
  /** market → the last quarter with a level strictly before asOf's quarter */
  lastQ: Record<string, string>;
  /** (Oct 11 2026, W32) market → quarter → the sales the quarter's level
   *  rests on — the n-gate of the estimate carry (estimateCarryOf). Absent
   *  on an index built before W32: every carry then reads as thin. */
  n?: Record<string, Record<string, number>>;
}
let TIDX: TimeIndex | null = null;
export function setTimeIndex(ti: TimeIndex | null) { TIDX = ti; }
export function getTimeIndex(): TimeIndex | null { return TIDX; }
export const quarterKey = (d: string | null | undefined): string =>
  (d && d.length >= 7 ? `${d.slice(0, 4)}Q${Math.floor((+d.slice(5, 7) - 1) / 3) + 1}` : '');
/** clamp for one comp's time factor — past ±2× an index move is a data fault
 *  or a regime the index cannot carry, not a price adjustment */
const TIME_ADJ_CLAMP = [0.5, 2] as const;
/** Factor carrying a sale in `market` on `saleDate` to the index's asOf. */
export function timeFactor(market: string | null | undefined, saleDate: string, ti: TimeIndex | null = TIDX): number {
  if (!ti || !market) return 1;
  const lv = ti.levels[market];
  const last = ti.lastQ[market];
  if (!lv || !last || !(lv[last] > 0)) return 1;
  let q = quarterKey(saleDate);
  if (!q || q >= last) return 1;
  let l = lv[q];
  if (!(l > 0)) {
    // nearest earlier quarter with a level, else the index's first level
    const qs = Object.keys(lv).filter(k => lv[k] > 0).sort();
    let pick: string | null = null;
    for (const k of qs) { if (k <= q) pick = k; else break; }
    q = pick || qs[0];
    l = lv[q];
  }
  if (!(l > 0)) return 1;
  return Math.min(TIME_ADJ_CLAMP[1], Math.max(TIME_ADJ_CLAMP[0], lv[last] / l));
}

/* ── THE ESTIMATE CARRY (Oct 11 2026, W32) ───────────────────────────────
   The estimate-lot prediction anchors on the house estimate (blendPredict:
   blendW 0.10–0.25 toward the comps). The comps are carried to the index's
   asOf by timeFactor; the ESTIMATE was not — so a settled row (W31: a 2023
   sale valued today) read "its 2023 estimate × premium" at every sale age
   (docs/ENGINE_LANES.md §23: realized / value ≈ 1.03 with the same IQR in
   every cohort). EngineFlags.estCarry carries the anchor by the SAME market
   index the comps ride: estimate × index(asOf) / index(sale quarter).
   On a live lot (or the replay's point-in-time index) the lot's own quarter
   is ≥ the index's last quarter, so the factor is exactly 1 — the live path
   and the engine gate are untouched by construction. */
export interface EstimateCarry {
  /** the multiplier on the estimate (1 when nothing is carried) */
  f: number;
  /** 'current' = the sale sits in or after the index's last quarter (no
   *  carry); 'ok' = carried on a quarter with ≥ EST_CARRY.minN sales at both
   *  ends; 'thin' = carried on a thin or fallen-back quarter (confidence
   *  demotes one notch); 'none' = a carry is needed and the market has no
   *  index (the engine abstains: 'no-index') */
  status: 'current' | 'ok' | 'thin' | 'none';
  /** the smaller of the two quarters' sale counts (0 when unknown) */
  n: number;
  /** the quarter the estimate was carried from (the sale's, or the nearest
   *  earlier quarter with a level) and to (the index's last quarter) */
  from: string;
  to: string;
}
/** EngineFlags.estCarry's bars: `minN` sales under BOTH the sale quarter's
 *  and the last quarter's level, else thin; a sale quarter with no level of
 *  its own may fall back at most `maxFallbackQ` quarters before it reads
 *  thin. A sale older than the index window (24 quarters) is carried from
 *  the window's first level and always reads thin. */
export const EST_CARRY = { minN: 30, maxFallbackQ: 2 };
const prevQuarter = (q: string): string => { let y = +q.slice(0, 4), n = +q.slice(5); n--; if (n < 1) { n = 4; y--; } return `${y}Q${n}`; };
const quartersBetween = (a: string, b: string): number => (+b.slice(0, 4) - +a.slice(0, 4)) * 4 + (+b.slice(5) - +a.slice(5));
/** (W32) a carry on a thin or fallen-back index earns one notch less confidence. ONE function for the published
 *  confidence and for the rules that read it before it is stamped (the W34 thin-gap rule). */
function thinCarryConfidence(confidence: ValueResult['confidence'], carry: EstimateCarry | null): ValueResult['confidence'] {
  if (!carry || carry.status !== 'thin' || confidence === 'low') return confidence;
  return confidence === 'high' ? 'medium' : 'low';
}
/** The estimate carry of a sale in `market` on `saleDate` to the index's asOf. */
export function estimateCarryOf(market: string | null | undefined, saleDate: string | null | undefined, ti: TimeIndex | null = TIDX): EstimateCarry {
  const q = quarterKey(saleDate);
  const none = (from: string): EstimateCarry => ({ f: 1, status: 'none', n: 0, from, to: '' });
  const current = (): EstimateCarry => ({ f: 1, status: 'current', n: 0, from: q, to: q });
  // no index loaded at all: the pre-W32 engine everywhere (no clock to carry to)
  if (!ti || !q) return current();
  const lv = market ? ti.levels[market] : undefined;
  const last = market ? ti.lastQ[market] : undefined;
  if (!lv || !last || !(lv[last] > 0)) {
    // the market has no index: nothing to carry WITH — current when the sale
    // sits in the quarter before asOf's or later (timeFactor would return 1
    // for a market with an index too), else no figure
    const asOfQ = quarterKey(ti.asOf);
    return !asOfQ || q >= prevQuarter(asOfQ) ? current() : none(q);
  }
  if (q >= last) return current();
  const qs = Object.keys(lv).filter(k => lv[k] > 0).sort();
  let from = q;
  if (!(lv[from] > 0)) {
    let pick: string | null = null;
    for (const k of qs) { if (k <= q) pick = k; else break; }
    from = pick || qs[0];
  }
  const f = Math.min(TIME_ADJ_CLAMP[1], Math.max(TIME_ADJ_CLAMP[0], lv[last] / lv[from]));
  const nf = ti.n?.[market!]?.[from] ?? 0, nl = ti.n?.[market!]?.[last] ?? 0;
  const n = Math.min(nf, nl);
  const fellBack = from > q || quartersBetween(from, q) > EST_CARRY.maxFallbackQ;
  const thin = n < EST_CARRY.minN || fellBack;
  return { f, status: thin ? 'thin' : 'ok', n, from, to: last };
}

/**
 * AUTO-CALIBRATION (set at build time by build-market from the previous
 * backtest's emitted calibration block — per-market, recency-weighted,
 * shrunk, refit every corpus build so it can never go stale the way the
 * original hand-fit constants did). The hardcoded steps below are the
 * fallback when no calibration is loaded.
 */
export interface EngineCalibration {
  edges: number[];
  beatRate: Record<string, number[]>;
  band: Record<string, { lo: number; hi: number }>;
  /** per-market tier bands where the market had ≥150 rows for the tier (P1-2);
   *  a missing market/tier falls back to `band` */
  bandByMarket?: Record<string, Record<string, { lo: number; hi: number }>>;
  /** per-market MdAPE by tier from the record (P2): 'high' is demoted where
   *  the market's own high-tier error runs past 30% */
  mdape?: Record<string, Record<string, number | null>>;
  marketBySlug?: Record<string, string>;
  /** (Sep 27) THE ESTIMATE-LOT PREDICTOR, learned point-in-time from the
   *  record: log(realized / estMid) = a[market:et] + w[tier] · log(comps /
   *  estMid). `a` carries the house premium + the houses' own bias (per
   *  market, per estimate kind — a single-point RR "$500+" low reads very
   *  differently from a band mid), shrunk toward the global intercept; `w`
   *  is the shrunk weight on the comps' disagreement with the estimate. */
  blend?: { a: Record<string, number>; w: Record<string, number>; n?: number };
  /** (Sep 27) per market × tier multiplicative bias of the PURE comp value on
   *  NO-ESTIMATE lots (median realized / compMedian, recency-weighted, shrunk
   *  toward 1), learned point-in-time. Missing cell → 1. */
  bias?: Record<string, Record<string, number>>;
  /** (Sep 27) outcome bands for the PUBLISHED value (realized / compValueUsd
   *  15/85 quantiles, recency-weighted) by path ('e' estimate-blend, 'n'
   *  no-estimate) × tier, and per market where n allows. */
  valueBand?: Record<string, Record<string, { lo: number; hi: number; mb?: number }>>;
  valueBandByMarket?: Record<string, Record<string, Record<string, { lo: number; hi: number; mb?: number }>>>;
  /** (Oct 3) the no-estimate publish gate: market → confidence → the cell's
   *  record over the trailing year (cards-gate.gateCell on log realized /
   *  published value). A missing cell = uncalibrated (abstains). */
  noEstGate?: Record<string, Record<string, CardGateCell>>;
}
/** (Oct 3) The no-estimate publish gate verdict for a valued lot (its
 *  market × confidence cell in calibration.noEstGate). Never measured →
 *  'noest:uncalibrated'. Only meaningful when FLAGS.noEstGate is on. */
export function noEstGateOf(artist: string, confidence: string, cal: EngineCalibration | null = CAL): CardGateCell {
  const market = cal?.marketBySlug?.[artist] ?? TIDX?.marketBySlug?.[artist] ?? 'other';
  return cal?.noEstGate?.[market]?.[confidence]
    || { n: 0, within30Pct: null, bias: null, pass: false, reason: 'noest:uncalibrated' };
}

/** 'high' must mean ≤~30% MdAPE in the lot's own market; 'medium' ≤~50%. */
export const CONF_MDAPE_CEIL = { high: 0.30, medium: 0.50 } as const;
let CAL: EngineCalibration | null = null;
export function setCalibration(cal: EngineCalibration | null) { CAL = cal; }
export function getCalibration(): EngineCalibration | null { return CAL; }

/** Uncalibrated fallback comp weights for the estimate-lot predictor — the
 *  2019–2024 fit of the record (scratch blend study, Sep 27): the comps earn
 *  weight only where the pool is tight. */
export const BLEND_W_DEFAULT: Record<string, number> = { high: 0.4, medium: 0.25, low: 0.05 };
/** THE ESTIMATE-LOT PREDICTION: house estimate × the house's habit × a
 *  shrunk comp adjustment. `compMedian` is the time-adjusted comp value.
 *  Returns the all-in prediction and the comp weight used.
 *
 *  (Oct 3 2026) THE HOUSE ANCHOR (FLAGS.houseAnchor): the prediction anchors
 *  on the house-bias index cell for this house × market × estimate kind —
 *  h = log(realized all-in / estimate mid), the house's premium AND its
 *  estimating habit, learned point-in-time from every sold estimate lot —
 *  and moves toward the comps by the comp weight w:
 *      log(value / mid) = (1 − w)·h + w·log(comps / mid)
 *  w is the calibrated per-tier weight (blend.w) or BLEND_W_DEFAULT.
 *  Measured on the test-year holdout (docs/ENGINE_LANES.md §Oct 3). Without
 *  the anchor (legacy engine): the fitted market intercept a (+ house cell)
 *  when calibrated, else house mid × premium × (comps vs house all-in)^w. */
export function blendPredict(
  lot: { artist: string; auctionHouse?: string | null; buyerPremiumPct?: number | null },
  estMid: number, estKind: EstKind, compMedian: number, confidence: string,
  cal: EngineCalibration | null = CAL, nExact = 0,
  /** (wave 3, FLAGS.exactWeight) a floor on the comp weight — the pool holds
   *  enough recent, tight exact comps */
  minW = 0,
  /** (wave 4, FLAGS.partialHabit) the share of the house habit withheld */
  habitShrink = 0,
): { value: number; w: number } {
  const market = cal?.marketBySlug?.[lot.artist];
  const ratio = compMedian > 0 && estMid > 0 ? compMedian / estMid : 1;
  const b = cal?.blend;
  // (Oct 6, FLAGS.exactBlend) a pool holding ≥ EXACT_BLEND.minN exact comps
  // (the same object by title) earns at least EXACT_BLEND.w on the comps
  const exactW = (w: number) => Math.max(minW, FLAGS.exactBlend && nExact >= EXACT_BLEND.minN ? Math.max(w, exactBlendW(lot.auctionHouse)) : w);
  if (FLAGS.houseAnchor) {
    const hf = houseFactorOf(market ?? TIDX?.marketBySlug?.[lot.artist], lot.auctionHouse, estKind);
    const w = exactW(b?.w[confidence] ?? BLEND_W_DEFAULT[confidence] ?? 0.1);
    if (hf) return { value: estMid * Math.exp((1 - w) * (1 - habitShrink) * hf.log + w * Math.log(ratio)), w };
  }
  if (b) {
    const w = exactW(b.w[confidence] ?? BLEND_W_DEFAULT[confidence] ?? 0.1);
    // house × market intercept (the house's own estimate habit) → market → global
    const ek = estKind === 's' ? 'b' : estKind;
    const a = (market != null && lot.auctionHouse ? b.a[`${market}|${lot.auctionHouse}:${ek}`] : undefined)
      ?? (market != null ? b.a[`${market}:${ek}`] : undefined) ?? b.a[`global:${ek}`] ?? b.a['global:b'];
    if (typeof a === 'number' && Number.isFinite(a)) {
      return { value: estMid * Math.exp(a + w * Math.log(ratio)), w };
    }
  }
  // uncalibrated: house mid × the lot's own premium × (comps vs house all-in)^w
  const pm = lotAllInFactor(lot, estMid);
  const w = exactW(BLEND_W_DEFAULT[confidence] ?? 0.1);
  return { value: estMid * pm * Math.pow(ratio / pm, w), w };
}

/* ── PRICING WAVE 2 (Oct 6 2026): comp purity, recency cap, exact blend ── */
/** The purity gate's bar (EngineFlags.purityGate / purityPool): a flag needs
 *  ≥ minPure comps that pass comp-purity.compPurityFault, sold ≤ maxAgeY
 *  before the valuation, and inside band× of the pure comps' median. */
export const PURITY = { minPure: 3, maxAgeY: 10, band: 5, ratioCap: 5 };
/** The most of a pool's weight one comp may carry (EngineFlags.weightCap) —
 *  an effective pool of at least 1 / 0.35 ≈ 3 comps. */
export const COMP_WEIGHT_CAP = { share: 0.35 };
/** EngineFlags.exactBlend: ≥ minN comps at title cosine ≥ cos → comp weight
 *  ≥ w (per house where measured — EXACT_BLEND.byHouse). */
export const EXACT_BLEND: { minN: number; cos: number; w: number; byHouse: Record<string, number> } = { minN: 2, cos: 0.95, w: 0.5, byHouse: {} };
/** (wave 3) EngineFlags.exactWeight's bar */
export const EXACT_W = { minN: 3, cos: 0.9, maxAgeY: 3, spread: 1.5, w: 0.6 };
/** (wave 3) EngineFlags.idLessAbstain: the comp spread (max / min of the top
 *  comps) past which an identity-less art title abstains */
export const ID_LESS = { spread: 20 };
/** (wave 3) EngineFlags.staleFloor: the weighted median comp age (years) past
 *  which the value never sits under the low estimate. `allIn` 0 = the floor
 *  is the printed low estimate itself (measured: the all-in floor
 *  over-lifted — holdout ±30% on its changed lots 42.9 → 37.4%) */
export const STALE_FLOOR = { ageY: 5, allIn: 0 };
/** (wave 3) EngineFlags.boundary2's sub-rules (1 = on) — the harness sweep.
 *  quantity is OFF: measured, it cost the holdout culture cell (medErr 29.1
 *  → 29.6%, edge 31.9 → 31.0pt) */
export const BOUNDARY2 = { designator: 1, catalogue: 1, unit: 1, quantity: 0 };
/** (wave 5) EngineFlags.objectBoundary's sub-rules (1 = on) — the harness
 *  sweep (comp-purity.Boundary5Rules) */
export const BOUNDARY5: Required<Boundary5Rules> = { format: 1, idLessComp: 1, idLessArt: 0, mission: 1, flight: 1, jewelry: 1, work: 0, color: 0, stampedUnique: 0, bulk: 0 };
/** (wave 5) EngineFlags.memIdLessAbstain: the comp spread (max / min of the
 *  top comps) past which a subject-only memorabilia title abstains; 0 =
 *  abstain whenever the title names no object */
export const MEM_ID_LESS = { spread: 0 };
/** (wave 3) EngineFlags.cardThinMedian: the exact-tier pool size at or under
 *  which the plain median prices the card */
export const CARD_THIN = { n: 3 };
/** (wave 4) EngineFlags.partialHabit: the flag ratio under which a
 *  single-point estimate's pure comps shrink the house habit by `s` */
export const PARTIAL_HABIT = { fr: 0.8, s: 0.3 };
/** (W34) EngineFlags.lowConfGap: the flag ratio a LOW-confidence 'below' read needs, and the estimate
 *  kinds it reads (1 = on) — the harness sweep. Holdout, flags removed and how often THEY beat their adjusted top
 *  (all flags: 51.5%): 1.6 → 171 at 38.0%; 2 → 354 at 44.6%; 2.5 → 473 at 45.9%; 3 → 534 at 46.6%. At 2,
 *  open-ended estimates alone: 196 at 41.8%; ranges alone: 158 at 48.1% */
export const LOW_CONF_GAP = { fr: 2, point: 1, band: 1 };
/** (W35) EngineFlags.flagMinEst: the estimate (mid, hammer USD) under which a lot carries no 'below'
 *  read. Estimates sit on a grid: any floor from $101 to $200 removes exactly RR's "$100+" tier (whole holdout
 *  population: 1,028 flags at 47.2%); $250 and up also removes the "$200+" tier, the best cell (5,298 at 57.0%).
 *  200 is the top of the stable region (docs/ENGINE_LANES.md section 26) */
export const FLAG_MIN_EST = { usd: 200 };
/** (wave 4) EngineFlags.sameWork's bar */
export const SAME_WORK = { minN: 3, maxAgeY: 3, dimTol: 0.1, w: 0.5 };
/** (wave 4) EngineFlags.poolScale: comp median vs estimate past this ratio
 *  (either way) is a different object's pool */
export const POOL_SCALE = { ratio: 5 };
/** (wave 6) EngineFlags.compScale: a comp's hammer outside [estLow / est,
 *  estHigh × est] and outside ×/÷ pool of the would-be pool median (0 = the
 *  pool test is off) leaves the pool when ≥ minKeep comps remain; markets
 *  the rule reads (1 = on) */
export const COMP_SCALE = { est: 4, pool: 0, minKeep: 3, art: 1, design: 1, other: 0 };
/** (wave 6) EngineFlags.crPool's bar */
export const CR_POOL = { minN: 3 };
/** (wave 6) EngineFlags.crWork's bar */
export const CR_WORK = { minN: 3, maxAgeY: 3, w: 0.5, idExact: 1 };
/** (wave 7) EngineFlags.vbMarket: the per-market tail share `q` (each
 *  tail), the market × path row floor, and the clamp on the tail exponent k
 *  (the market's tail = the global tier tail^k) */
export const VB_MARKET = { q: 0.10, minN: 150, kMin: 0.6, kMax: 2.5, hlY: 0.75, windowY: 3 };
/** (wave 7) EngineFlags.oddsFloor's clamp on a calibrated odds bucket */
export const ODDS_FLOOR = { lo: 0.1 };
/** (wave 10) EngineFlags.vbTier: path ('e' estimate / 'n' no-estimate) →
 *  market → tier → [kLo, kHi], the exponents on the calibrated band's lower
 *  and upper multiples (lo^kLo, hi^kHi). Fit by oneoff/qa/band-tier-fit.ts on
 *  the training window (q 0.10, ≥ 100 rows a cell, k clamped to [0.8, 2]);
 *  a cell absent here keeps its calibrated band. */
export const VB_TIER: { k: Record<string, Record<string, Record<string, [number, number]>>> } = {
  // band-tier-fit.ts --q 0.10 --q-high 0.08 --kmin 1 on the training window;
  // 'high' at q 0.08: fit before Oct 2024 and scored on the year after, the
  // high tier reached 79.8% at 0.08 (77.3% at 0.10), the others 81–83% at 0.10
  k: {
    e: {
      art: { high: [1.23, 1.89], medium: [1, 1.19] },
      culture: { high: [1.15, 1.79], medium: [1, 1.3], low: [1, 1.25] },
      design: { medium: [1.11, 1.06], low: [1.3, 1] },
      science: { medium: [1, 1.05], low: [1.14, 1] },
      sports: { medium: [1, 1.44] },
      watches: { high: [1.27, 1.05], low: [1.03, 1] },
    },
    n: {
      sports: { medium: [1.1, 1], low: [1.02, 1.21] },
    },
  },
};
/** (wave 7) EngineFlags.cardNewRelease: a card whose set year (the first
 *  year of a season, "2025-26" → 2025) is ≥ the valuation year − years */
export const CARD_NEW = { years: 1 };
export function isNewReleaseCard(year: string | null | undefined, nowMs: number): boolean {
  const y = parseInt(String(year || '').slice(0, 4), 10);
  if (!(y > 1800)) return false;
  return y >= new Date(nowMs).getUTCFullYear() - CARD_NEW.years;
}
/** (wave 7) EngineFlags.watchRefBound: keep comps that carry no reference (1) */
export const WATCH_REF_BOUND = { refless: 1 };
/** (wave 7) a watch lot's reference FAMILY — `maker|<leading digit run>` of
 *  its numeric reference key (126719blro → 126719, 5711/1 → 5711,
 *  pt25695 → 25695), or null without a numeric reference */
export function watchRefFamily(l: Pick<AuctionLot, 'artist' | 'reference'>): string | null {
  const k = numericWatchRef(l);
  if (!k) return null;
  const m = k.slice(k.indexOf('|') + 1).match(/^[a-z]{0,3}(\d+)/);
  return m ? `${l.artist}|${m[1]}` : null;
}
/** The comp recency half-life (years) by the target's estimate kind: a
 *  banded estimate, a single printed figure (RR's "$500+"), none (Goldin).
 *  (wave 8) a sweep handle; point 1 / 0.5 measured and not taken (RR's old
 *  comps are not its under-call — docs/ENGINE_LANES.md §19). */
export const COMP_HL = { band: 2, point: 2, noEst: 1 };
/** (wave 8) EngineFlags.habitPremium's bar and lift — measured, OFF
 *  (docs/ENGINE_LANES.md §19) */
export const HABIT_PREMIUM = { fr: 1.4, k: 1.1 };
/** (wave 4) EngineFlags.mediumKnownPool's floor */
export const MEDIUM_POOL = { minN: 3 };
/** (W24) EngineFlags.estScale: the estimate-to-estimate ratio past which a
 *  comp is another object, per market (1 = the rule applies there) */
export const EST_SCALE = { ratio: 6, art: 1, design: 1, other: 0 };
/** (W24) EngineFlags.uniqueSize: the surface-area ratio between two unique works */
export const UNIQUE_SIZE = { ratio: 2.5 };
/** (W24) EngineFlags.workYear: the years two dated art lots may lie apart */
export const WORK_YEAR = { d: 2 };
/** (W24) EngineFlags.mixedPoolAbstain: the share of the top-K pool that may be other works */
export const MIXED_POOL = { share: 0.5 };
export function exactBlendW(house: string | null | undefined): number {
  const v = house ? EXACT_BLEND.byHouse[house] : undefined;
  return typeof v === 'number' ? v : EXACT_BLEND.w;
}
/** Water-fill weights so no one carries more than `cap` of the total (its
 *  excess goes to the others pro rata). Under 1/cap weights the cap cannot
 *  hold — every weight becomes equal. */
export function capWeights(ws: number[], cap = COMP_WEIGHT_CAP.share): number[] {
  const n = ws.length;
  const tot = ws.reduce((s, w) => s + Math.max(0, w), 0);
  if (!n || !(tot > 0)) return ws.slice();
  if (n * cap <= 1) return ws.map(() => 1 / n);
  const share = ws.map(w => Math.max(0, w) / tot);
  const fixed = new Array<boolean>(n).fill(false);
  for (let it = 0; it < n; it++) {
    let fixedMass = 0, freeMass = 0;
    for (let i = 0; i < n; i++) { if (fixed[i]) fixedMass += cap; else freeMass += share[i]; }
    const scale = freeMass > 0 ? (1 - fixedMass) / freeMass : 0;
    let changed = false;
    for (let i = 0; i < n; i++) if (!fixed[i] && share[i] * scale > cap + 1e-12) { fixed[i] = true; changed = true; }
    if (!changed) return share.map((s, i) => (fixed[i] ? cap : s * scale));
  }
  return share.map(() => 1 / n);
}

/** Whether the engine applies the no-estimate bias (measured: no — see
 *  estimateValueEx; re-measured Oct 5 2026, still no). The 'n' value band is
 *  fit on the SAME basis. */
export const APPLY_NOEST_BIAS = false;
/** The shrunk no-estimate bias multiplier for a market × tier (1 = none). */
export function noEstimateBias(artist: string, confidence: string, cal: EngineCalibration | null = CAL): number {
  const market = cal?.marketBySlug?.[artist];
  const f = market != null ? cal?.bias?.[market]?.[confidence] : undefined;
  return typeof f === 'number' && f > 0 && Number.isFinite(f) ? f : 1;
}

/** The Flags' admission bar under the house-normalized engine: calibrated
 *  odds of beating the HOUSE-ADJUSTED top ≥ minOdds, and ≥ minLiftPt over
 *  the market's own at-market bucket. 55, not the legacy 50: on the adjusted
 *  yardstick sports' 1.3–2× bucket calibrates at 51% and realized 49% out of
 *  sample with a 6.6pt edge (179 flags, test year) — a coin flip is not a
 *  flag; every other market's flag buckets calibrate at 57–75%. The legacy
 *  engine keeps its 50 (raw-high odds). Mutable for the harness sweep. */
export const FLAG_GATE = { minOdds: 55, minLiftPt: 10, minOddsHammer: 45 };
/** (Oct 6 2026, pricing wave 4, EngineFlags.flagHold) markets whose Flags
 *  are HELD: the test-year holdout put sports flags at 20.8% precision (24
 *  flags, edge −1.8pt — calibrated odds ≥ 45%) and watches at 23 flags, under
 *  the n ≥ 50 a market's flags need before their edge counts. A held market
 *  keeps its value and its at / above reads; a would-be 'below' read ships
 *  no signal (abstain 'flag:held'). Release a market when its holdout flags
 *  reach n ≥ 50 with an edge over EDGE_TOL_PT. */
export const FLAG_HOLD_MARKETS = new Set<string>(['sports', 'watches']);

/** Calibrated beat-high rate as a function of compRatio (comps / estimate-mid).
 *  Falls back to the original holdout fit (n=5,215, monotonic 42% → 69%). */
function beatRate(compRatio: number, market?: string, estKind?: EstKind): number {
  if (CAL) {
    // single-point (RR "$500+") lots read the ':pt' row when calibrated —
    // there "beat" means beating the LOW estimate, a different base rate.
    // (Oct 6) a single printed figure reads ONLY its own ':sf' row (market,
    // then global); none calibrated → NaN (the caller never flags on it)
    if (estKind === 's') {
      const sf = (market && CAL.beatRate[`${market}:sf`]) || CAL.beatRate['global:sf'];
      if (!sf || sf.length !== CAL.edges.length + 1) return NaN;
      let b = 0;
      for (const e of CAL.edges) { if (compRatio < e) break; b++; }
      return sf[b];
    }
    const row = (market && estKind === 'p' && CAL.beatRate[`${market}:pt`])
      || (market && CAL.beatRate[market]) || CAL.beatRate.global;
    if (row && row.length === CAL.edges.length + 1) {
      let b = 0;
      for (const e of CAL.edges) { if (compRatio < e) break; b++; }
      return row[b];
    }
  }
  // (Oct 6, wave 4, FLAGS.uncalNoOdds) no calibrated row: no odds at all —
  // the original holdout fit below is not this book's calibration
  if (FLAGS.uncalNoOdds) return NaN;
  if (compRatio < 0.6) return 42;
  if (compRatio < 0.9) return 48;
  if (compRatio < 1.3) return 55;
  if (compRatio < 2.0) return 64;
  return 69;
}

/**
 * Estimate value for `lot` from its comparable prior sales in `pool`.
 * `pool` MUST be pre-filtered to sales strictly before lot.saleDate when used
 * for validation; for a live upcoming lot, pass all sold comps.
 *
 * `resolveComps` yields scored, in-pool comps (already candidate-blocked).
 */
export function estimateValue(
  lot: AuctionLot & { _v?: Record<string, number> },
  comps: Comp[],
  tbl: IdfTable,
): ValueResult | null {
  return estimateValueEx(lot, comps, tbl).value;
}

/** estimateValue with the abstention reason surfaced (P1-6). `value` is the
 *  exact object estimateValue returns (null on abstention); `abstain` names why. */
export function estimateValueEx(
  lot: AuctionLot & { _v?: Record<string, number> },
  comps: Comp[],
  tbl: IdfTable,
): { value: ValueResult | null; abstain: AbstainReason | null } {
  // rank by match score; keep the comp-worthy pool. If the strict gate can't
  // seat 3 comps, retry once at the relaxed tier-b gate (validated: marginal
  // quality indistinguishable from the main engine) — never mix the two.
  let tier: 'main' | 'fallback' = 'main';
  // (Oct 6, FLAGS.compBoundary) a comp across a HARD boundary — signed vs
  // unsigned, another subject, another designator, another object class —
  // never enters either gate's pool (comp-purity.compBoundaryFault)
  const bOpts = { ext: !!FLAGS.boundary2, watchVariant: !!FLAGS.watchVariant, rules: BOUNDARY2 };
  let src = FLAGS.compBoundary ? comps.filter(c => !c.lot || !compBoundaryFault(lot, c.lot, bOpts)) : comps;
  // (Oct 6, wave 5, FLAGS.objectBoundary) the object-type boundaries
  if (FLAGS.objectBoundary) src = src.filter(c => !c.lot || !objectBoundaryFault(lot, c.lot, BOUNDARY5));
  // (Oct 6, wave 7, FLAGS.watchRefBound) another reference family is another watch
  if (FLAGS.watchRefBound) {
    const fam = watchRefFamily(lot);
    if (fam) src = src.filter(c => { if (!c.lot) return true; const f = watchRefFamily(c.lot); return f ? f === fam : !!WATCH_REF_BOUND.refless; });
  }
  // (Oct 11 2026, W24) THE OBJECT A COMP IS: its own estimate's scale, a
  // unique work's support and size, the work's date (comp-purity W24)
  const w24mk = CAL?.marketBySlug?.[lot.artist] ?? TIDX?.marketBySlug?.[lot.artist] ?? 'other';
  // (Oct 11 2026, W32, FLAGS.estCarry) THE ESTIMATE CARRY: the house
  // estimate is evidence AS OF ITS SALE; read after that quarter (the settled
  // appraisal) it is carried to the index's asOf by the market index the
  // comps ride — ×1 on a live lot. A market with no index cannot carry an
  // old estimate: no figure.
  const hasEst = (lot.estLowUsd || 0) > 0 || (lot.estHighUsd || 0) > 0;
  const carry: EstimateCarry | null = FLAGS.estCarry && hasEst ? estimateCarryOf(TIDX?.marketBySlug?.[lot.artist] ?? CAL?.marketBySlug?.[lot.artist], lot.saleDate) : null;
  if (carry && carry.status === 'none') return { value: null, abstain: 'no-index' };
  const cf = carry && carry.status !== 'current' ? carry.f : 1;
  const w24tMid = (EST_SCALE as Record<string, number>)[w24mk === 'art' || w24mk === 'design' ? w24mk : 'other'] ? estMidUsdOf(lot) * cf : 0;
  /** another work by its own estimate's scale or its date (W24 readers) */
  const otherWork = (c: Comp, scale: boolean, year: boolean): boolean => {
    const cl = c.lot;
    if (!cl) return false;
    if (year && workYearConflict(lot, cl, WORK_YEAR.d)) return true;
    if (scale && w24tMid > 0) {
      const cMid = estMidUsdOf(cl) * timeFactor(w24mk, c.saleDate);
      if (cMid > 0 && Math.max(w24tMid, cMid) / Math.min(w24tMid, cMid) > EST_SCALE.ratio) return true;
    }
    return false;
  };
  if (FLAGS.estScale || FLAGS.uniqueSupport || FLAGS.uniqueSize || FLAGS.workYear) {
    src = src.filter(c => {
      const cl = c.lot;
      if (!cl) return true;
      if (FLAGS.uniqueSupport && uniqueSupportConflict(lot, cl)) return false;
      if (FLAGS.uniqueSize && uniqueSizeConflict(lot, cl, UNIQUE_SIZE.ratio)) return false;
      return !otherWork(c, !!FLAGS.estScale, !!FLAGS.workYear);
    });
  }
  let pool = src
    .filter(c => passesGate(c.match) && c.realizedUsd > 0)
    .sort((a, b) => b.match.score - a.match.score);
  if (pool.length < 3) {
    const relaxed = src
      .filter(c => passesGateWith(FALLBACK_GATE, c.match) && c.realizedUsd > 0)
      .sort((a, b) => b.match.score - a.match.score);
    if (relaxed.length < 3) return { value: null, abstain: comps.length ? 'pool<3' : 'no-candidates' };
    pool = relaxed;
    tier = 'fallback';
  }
  // (Oct 6, wave 4, FLAGS.mediumKnownPool) the comps that carry the target's
  // own medium family as evidence price it, when there are enough of them
  if (FLAGS.mediumKnownPool) {
    const known = pool.filter(c => c.lot && mediumFamilyMatch(lot, c.lot) === true);
    if (known.length >= MEDIUM_POOL.minN && known.length < pool.length) pool = known;
  }

  // the top-K before the wave-6 scale filter: the abstentions (identity-less,
  // pool-scale) still read it — dropping the off-scale comps never rescues a
  // pool that prices another object
  let unscaledTop: Comp[] | null = null;
  // (Oct 6, wave 6, FLAGS.crPool) the same catalogue-raisonné number is the
  // same work: enough of them price the cited target alone
  if (FLAGS.crPool) {
    const cr = catalogueNumberOf(lot);
    if (cr) {
      const same = pool.filter(c => { const k = c.lot ? catalogueNumberOf(c.lot) : null; return !!k && k.sys === cr.sys && k.no === cr.no; });
      if (same.length >= CR_POOL.minN && same.length < pool.length) pool = same;
    }
  }
  // (Oct 6, wave 6, FLAGS.compScale) a comp off the estimate's scale AND off
  // the pool's own median prices another object
  if (FLAGS.compScale && (lot.estLowUsd || lot.estHighUsd)) {
    const mk0 = CAL?.marketBySlug?.[lot.artist] ?? TIDX?.marketBySlug?.[lot.artist] ?? 'other';
    const on = (COMP_SCALE as Record<string, number>)[mk0 === 'art' || mk0 === 'design' ? mk0 : 'other'];
    const lo = (lot.estLowUsd ?? lot.estHighUsd)!, hi = (lot.estHighUsd ?? lot.estLowUsd)!;
    if (on && lo > 0 && hi > 0) {
      const head = pool.slice(0, TOP_K).map(c => c.realizedUsd).sort((a, b) => a - b);
      const m = quantile(head, 0.5);
      const off = (c: Comp) => {
        const h = lotHammerFromAllIn(lot, c.realizedUsd);
        if (!(h > hi * COMP_SCALE.est || h < lo / COMP_SCALE.est)) return false;
        return !COMP_SCALE.pool || !(m > 0) || c.realizedUsd > m * COMP_SCALE.pool || c.realizedUsd < m / COMP_SCALE.pool;
      };
      const keep = pool.filter(c => !off(c));
      if (keep.length >= COMP_SCALE.minKeep && keep.length < pool.length) { unscaledTop = pool.slice(0, TOP_K); pool = keep; }
    }
  }

  const refMs = (() => { const t = new Date(lot.saleDate || '').getTime(); return isNaN(t) ? Date.now() : t; })();
  const ageYOf = (c: Comp) => { const t = new Date(c.saleDate || '').getTime(); return isNaN(t) ? Infinity : (refMs - t) / 31_557_600_000; };
  // (Oct 6, FLAGS.purityGate / purityPool) THE PURE COMPS: an object-naming
  // title, the target's medium family + edition class (comp-purity), sold ≤
  // PURITY.maxAgeY before the valuation, inside PURITY.band× of their own
  // median. A target whose own title names no object has none.
  const targetIdLess = FLAGS.purityGate || FLAGS.purityPool ? isIdentityLessTitle(lot) : false;
  const pureOf = (cs: Comp[]): Comp[] => {
    if (targetIdLess) return [];
    const st = cs.filter(c => ageYOf(c) <= PURITY.maxAgeY && !(c.lot && compPurityFault(lot, c.lot, !!FLAGS.workPurity)));
    if (!st.length) return st;
    const m = quantile(st.map(c => c.realizedUsd).sort((a, b) => a - b), 0.5);
    return st.filter(c => c.realizedUsd <= m * PURITY.band && c.realizedUsd >= m / PURITY.band);
  };
  if (FLAGS.purityPool) {
    const p = pureOf(pool);
    if (p.length >= PURITY.minPure) pool = p;
  }

  const top = pool.slice(0, TOP_K);
  // (Oct 11, W24, FLAGS.mixedPoolAbstain) a pool that is mostly other works
  if (FLAGS.mixedPoolAbstain && w24tMid > 0 && top.length) {
    const other = top.filter(c => otherWork(c, true, true)).length;
    if (other / top.length >= MIXED_POOL.share) return { value: null, abstain: 'pool-mixed' };
  }
  // (Oct 6, wave 3, FLAGS.idLessAbstain) an art target that names no object
  // — no catalogue citation, no medium / edition evidence — priced by comps
  // that span more than ID_LESS.spread×: the title is shared by different
  // works (a 'Homme assis' drawing vs the $8M painting); no value
  if (FLAGS.idLessAbstain && isIdentityLessArtTarget(lot)) {
    const ps = (unscaledTop || top).map(c => c.realizedUsd).filter(p => p > 0);
    if (ps.length && Math.max(...ps) / Math.min(...ps) > ID_LESS.spread) return { value: null, abstain: 'identity-less' };
  }
  // (Oct 6, wave 5, FLAGS.memIdLessAbstain) a memorabilia title that is only
  // its subject ("Woodrow Wilson") names no object: the same row is a cut
  // signature or a signed photograph — no value
  if (FLAGS.memIdLessAbstain && isBareSubjectTitle(lot)) {
    const ps = top.map(c => c.realizedUsd).filter(p => p > 0);
    if (!MEM_ID_LESS.spread || (ps.length && Math.max(...ps) / Math.min(...ps) > MEM_ID_LESS.spread)) return { value: null, abstain: 'identity-less' };
  }
  // (Oct 6, FLAGS.weightCap) a pool whose every comp is older than
  // PURITY.maxAgeY says nothing about today's price
  if (FLAGS.weightCap && top.every(c => ageYOf(c) > PURITY.maxAgeY)) return { value: null, abstain: 'stale' };
  // Recency decay (validated ADOPT, halflife 2y): a comp's weight halves every
  // 2 years of age relative to the lot's own sale (or now for a live lot).
  // Measured on temporal holdout: identical coverage, edge 23.9→25.0pt, +199
  // flags with clean churn (removed flags realize like unflagged).
  // hl=2y for estimate lots (directional signal); hl=1y on the no-estimate
  // (Goldin absolute) path — memorabilia cycles faster, and the uncapped
  // holdout measured MdAPE 41.2%→38.8% at hl≈1y there.
  // ANY estimate (incl. RR's single-point low) = the directional path → 2y;
  // only the true no-estimate (Goldin absolute) path takes the 1y halflife.
  const halflife = (lot.estLowUsd || lot.estHighUsd) ? ((lot.estLowUsd && lot.estHighUsd) ? COMP_HL.band : COMP_HL.point) : COMP_HL.noEst;
  const decay = (c: Comp) => {
    const t = new Date(c.saleDate || '').getTime();
    if (isNaN(t)) return 0.25; // undated comp: penalty weight, never max recency
    const ageYears = Math.max(0, (refMs - t) / 31_557_600_000);
    return Math.pow(0.5, ageYears / halflife);
  };
  const market = CAL?.marketBySlug?.[lot.artist] ?? TIDX?.marketBySlug?.[lot.artist];
  // the comp's price carried to the valuation date by its market's index
  const adjOf = (c: Comp) => c.realizedUsd * timeFactor(TIDX?.marketBySlug?.[lot.artist] ?? market, c.saleDate);
  // the CERTIFIED statistic (compRatio → the Flags) stays on the unadjusted
  // pool; the time-adjusted median is the value's comp input
  // (Oct 6, FLAGS.weightCap) no single comp carries more than
  // COMP_WEIGHT_CAP of the pool (24% of live pools had one comp > 50%)
  const wmed = (cs: Comp[], px: (c: Comp) => number) => {
    const ws = cs.map(c => (c.match.cosine ** 2) * decay(c));
    const cw = FLAGS.weightCap ? capWeights(ws) : ws;
    return weightedMedian(cs.map((c, i) => [px(c), cw[i]] as [number, number]));
  };
  let compRawUsd = wmed(top, c => c.realizedUsd);
  let compAdjUsd = wmed(top, adjOf);
  if (!(compRawUsd > 0) || !(compAdjUsd > 0)) return { value: null, abstain: 'no-value' };
  const vals = top.map(c => c.realizedUsd).sort((a, b) => a - b);
  const adjVals = top.map(adjOf).sort((a, b) => a - b);

  // confidence from pool size, best-match strength, and dispersion. disp stays
  // on the tight q1..q3 (unchanged from the tier experiment); thresholds
  // tightened (2.2→1.5, 4→2.5) so the tiers order strictly by accuracy —
  // "high" now earns its label (medAbsErr 31%→27%, holds in split-half).
  const bestCos = top.reduce((m, c) => Math.max(m, c.match.cosine), 0);
  const dLow = quantile(vals, 0.25);
  const dHigh = quantile(vals, 0.75);
  const disp = dHigh > 0 ? dHigh / Math.max(dLow, 1) : 99;
  // idExact comps (same watch reference / same art edition) carry identity the
  // title cosine can't see — a pool anchored on them earns tiers on pool size
  // + dispersion alone, bestCos waived.
  const idn = top.filter(c => c.match.idExact).length;
  let confidence: ValueResult['confidence'] = 'low';
  if (pool.length >= 6 && (bestCos >= 0.85 || idn >= 4) && disp <= 1.5) confidence = 'high';
  else if (pool.length >= 4 && (bestCos >= 0.72 || idn >= 3) && disp <= 2.5) confidence = 'medium';
  // a relaxed-gate pool never claims the top tier
  if (tier === 'fallback' && confidence === 'high') confidence = 'medium';
  // (W34, FLAGS.watchRefConf) a watch read off its model name alone has not earned the top tier either
  if (FLAGS.watchRefConf && confidence === 'high' && WATCH_SLUGS.has(lot.artist) && !lot.reference) confidence = 'medium';
  // PER-MARKET HONESTY (P2): the record's own MdAPE for this market × tier
  // decides whether the tier label is earned — 'high' must run ≤30% MdAPE in
  // this market, 'medium' ≤50%; otherwise demote one notch. No calibration →
  // the structural ladder above stands alone.
  const md = market ? CAL?.mdape?.[market] : undefined;
  if (md) {
    if (confidence === 'high' && typeof md.high === 'number' && md.high > CONF_MDAPE_CEIL.high) confidence = 'medium';
    // (Oct 6, FLAGS.confOnPublished) at most ONE notch: a 'high' demoted for
    // its own tier's error is not demoted again for the 'medium' tier's
    else if (confidence === 'medium' && typeof md.medium === 'number' && md.medium > CONF_MDAPE_CEIL.medium) confidence = 'low';
    if (!FLAGS.confOnPublished && confidence === 'medium' && typeof md.medium === 'number' && md.medium > CONF_MDAPE_CEIL.medium) confidence = 'low';
  }


  // the identity match → "this exact item / this model last sold for $Z".
  // (r9, QA4 B3) the LATEST sale of that identity, not the first (most
  // similar) one: Tête de fou printed $575K · 1996 over a $1.06M 2020 sale
  // of the same work in the same pool. Physical matches first (the item
  // itself), else same-model matches.
  const latestOf = (cs: Comp[]) => cs.reduce<Comp | undefined>((b, c) => (!b || String(c.saleDate) > String(b.saleDate) ? c : b), undefined);
  const exactC = latestOf(top.filter(c => c.match.cls === 'physicalMatch'))
    || latestOf(top.filter(c => c.match.cls === 'modelMatch' && c.match.cosine >= 0.92));
  const exact = exactC ? { id: exactC.id, realizedUsd: exactC.realizedUsd, saleDate: exactC.saleDate, cls: exactC.match.cls as 'physicalMatch' | 'modelMatch' } : null;

  // single-point fallback (RR posts low only) — mirror estUsdBand/demand.ts
  const eLo = lot.estLowUsd ?? lot.estHighUsd;
  const eHi = lot.estHighUsd ?? lot.estLowUsd;
  const estMid = eLo && eHi ? (eLo + eHi) / 2 : null;
  const estKind: EstKind = estKindOf(lot.estLowUsd, lot.estHighUsd);

  // DIRECTIONAL signal (estimate lots)
  let signal: ValueResult['signal'] = null;
  let partial: string | null = null;
  let compRatio: number | null = null;
  let flagRatio: number | null = null;
  // (Oct 6, wave 3, FLAGS.pureRead) the read's own comps: the purity-gated
  // pool when it seats PURITY.minPure, its weighted median the read's median
  const readPool = FLAGS.pureRead && FLAGS.purityGate ? pureOf(top) : [];
  const pureReadOk = readPool.length >= PURITY.minPure;
  let readRawUsd: number | null = null;
  let houseF: number | undefined;
  // (Oct 6, FLAGS.hammerBasis) the comps' median through THIS lot's dated
  // premium inverse — hammer vs the hammer-basis estimate
  const ratioOf = (allIn: number) => (FLAGS.hammerBasis ? lotHammerFromAllIn(lot, allIn) : allIn) / estMid!;
  if (estMid && estMid > 0) {
    if (pureReadOk) readRawUsd = wmed(readPool, c => c.realizedUsd);
    compRatio = ratioOf(readRawUsd != null && readRawUsd > 0 ? readRawUsd : compRawUsd);
    // EXACT-MATCH CONSISTENCY GUARD (holdout-validated ADOPT): an extreme
    // ratio that contradicts the lot's own strongest evidence — an exact comp
    // realized inside the estimate band — is comp-pool pollution, not alpha.
    // Recompute from the exact-class comps only; cap confidence at medium.
    // Fired cohort measured unflagged-like (+16%/−7% hammer, 52% beat); the
    // base compValue was 7.3× high vs 0.87 after. Edge 20.4→20.6pt, art +0.8.
    // eLo/eHi (not the raw fields): RR posts estLow only, and 2*undefined=NaN
    // made this guard DEAD on every single-point lot — the exact cohort it
    // was validated to protect.
    if (compRatio > 5 && exactC
        && exactC.realizedUsd >= 0.5 * eLo! && exactC.realizedUsd <= 2 * eHi!) {
      const exactPool = top.filter(c => c.match.cls === 'physicalMatch'
        || (c.match.cls === 'modelMatch' && c.match.cosine >= 0.92));
      if (exactPool.length) {
        compRawUsd = wmed(exactPool, c => c.realizedUsd);
        compAdjUsd = wmed(exactPool, adjOf);
        compRatio = ratioOf(compRawUsd);
        readRawUsd = null;
        if (confidence === 'high') confidence = 'medium';
      }
    }
    // (Oct 3 2026) THE HOUSE-NORMALIZED FLAG: the signal is called on comps vs
    // the estimate AS THIS HOUSE HABITUALLY CLEARS IT (house-bias index,
    // point-in-time) — a house that prints low estimates by policy no longer
    // reads as a flag on every lot. compRatio itself stays raw.
    // (Oct 6, wave 4, FLAGS.poolScale) comps at a different SCALE from the
    // estimate (outside ×/÷ POOL_SCALE.ratio, after the exact-match guard)
    // price another object — a unique painting off its prints, one plate off
    // the set: no value, not merely no flag
    if (FLAGS.poolScale && !(compRatio <= POOL_SCALE.ratio && compRatio >= 1 / POOL_SCALE.ratio)) return { value: null, abstain: 'pool-scale' };
    if (FLAGS.poolScale && unscaledTop) {
      // the unfiltered pool's ratio, through the same exact-match guard
      const isEx = (c: Comp) => c.match.cls === 'physicalMatch' || (c.match.cls === 'modelMatch' && c.match.cosine >= 0.92);
      let r0 = ratioOf(wmed(unscaledTop, c => c.realizedUsd));
      const ex0 = unscaledTop.find(c => c.match.cls === 'physicalMatch') || unscaledTop.find(c => c.match.cls === 'modelMatch' && c.match.cosine >= 0.92);
      if (r0 > 5 && ex0 && ex0.realizedUsd >= 0.5 * eLo! && ex0.realizedUsd <= 2 * eHi!) r0 = ratioOf(wmed(unscaledTop.filter(isEx), c => c.realizedUsd));
      if (!(r0 <= POOL_SCALE.ratio && r0 >= 1 / POOL_SCALE.ratio)) return { value: null, abstain: 'pool-scale' };
    }
    flagRatio = compRatio;
    if (FLAGS.houseNormFlags) {
      const hf = houseFactorOf(market, lot.auctionHouse, estKind);
      if (hf) { houseF = hf.f; flagRatio = compRatio / hf.f; }
    }
    const br = beatRate(flagRatio, CAL?.marketBySlug?.[lot.artist], estKind);
    // ODDS GATE (Aug 13 value audit): admission by the market's CALIBRATED
    // beat rate, not the raw ratio alone. The 1.3 threshold was near a coin
    // flip in watches' low buckets (35-36%) while cr>2.0 runs 69-72% in every
    // market — a 'below' flag must carry ≥50% calibrated odds, 'strong' ≥60%.
    // This deletes the weak tail per-vertical automatically as calibration
    // refits, and keeps every strong flag.
    // (Oct 3) ODDS LIFT: under the house-adjusted yardstick a market's base
    // beat rate varies (a house that over-estimates its sports lots makes the
    // adjusted top easy to beat), so a flag must also LIFT the odds over the
    // market's own at-market bucket (flag ratio ≈ 1) by FLAG_GATE.minLiftPt —
    // a flag that only reads a soft yardstick is not a flag
    const lifted = !FLAGS.houseNormFlags || !CAL
      || br - beatRate(1, CAL?.marketBySlug?.[lot.artist], estKind) >= FLAG_GATE.minLiftPt;
    const minOdds = FLAGS.houseNormFlags && CAL ? (FLAGS.hammerBasis ? FLAG_GATE.minOddsHammer : FLAG_GATE.minOdds) : 50;
    // (Oct 6) a single printed figure with no odds row of its own carries no
    // directional call either way (br NaN)
    const uncal = Number.isNaN(br);
    const label: SignalLabel = uncal ? SIGNAL_LABEL.at
      : flagRatio >= 1.3 && br >= minOdds && lifted ? SIGNAL_LABEL.below
        : flagRatio <= 0.75 ? SIGNAL_LABEL.above
          : SIGNAL_LABEL.at;
    const strength = (flagRatio >= 2 && br >= 60) || flagRatio <= 0.55 ? 'strong'
      : flagRatio >= 1.3 || flagRatio <= 0.75 ? 'moderate' : 'slight';
    signal = { label, strength, beatRatePct: uncal ? 0 : br };
    // (Oct 6, wave 4, FLAGS.flagHold) a held market's would-be flag ships no
    // signal — not 'at market', which it is not
    const mk = CAL?.marketBySlug?.[lot.artist] ?? market;
    if (FLAGS.flagHold && label === SIGNAL_LABEL.below && mk && FLAG_HOLD_MARKETS.has(mk)) { signal = null; partial = 'flag:held'; }
    // (Oct 6, FLAGS.purityGate) no directional read without the evidence for
    // one: a comp ratio outside the ×5 estimate-band sanity is a data fault
    // (engineFlagOf already hid it; the signal itself kept 'strong, 64%'),
    // and a read needs ≥ PURITY.minPure pure comps
    if (FLAGS.purityGate) {
      if (!(compRatio <= PURITY.ratioCap && compRatio >= 1 / PURITY.ratioCap)) { signal = null; partial = 'flag:ratio-x5'; }
      else if (pureOf(top).length < PURITY.minPure) { signal = null; partial = 'flag:purity'; }
    }
    // (W34) the two cells of the record where a 'below' read does not carry its claim: the smallest asks
    // (FLAGS.flagMinEst) and a small gap on a low-confidence pool (FLAGS.lowConfGap). The value stands; the call goes.
    if (signal && signal.label === SIGNAL_LABEL.below) {
      // the rule reads the confidence the value is PUBLISHED with: a carry on a thin index (FLAGS.estCarry, below)
      // takes one notch off after this point, and a 'medium' read demoted to 'low' kept a flag the rule exists to
      // withdraw. estCarry is in no served or candidate set (W32, replay only), so `carry` is null and this is the
      // same confidence on every served lot.
      const confFinal = thinCarryConfidence(confidence, carry);
      if (FLAGS.flagMinEst && estMid < FLAG_MIN_EST.usd) { signal = null; partial = 'flag:small'; }
      else if (FLAGS.lowConfGap && confFinal === 'low' && flagRatio < LOW_CONF_GAP.fr
        && (estKind === 'p' ? LOW_CONF_GAP.point : LOW_CONF_GAP.band)) { signal = null; partial = 'flag:thin-gap'; }
    }
  }

  // THE PUBLISHED VALUE (Sep 27 2026 engine pass). Measured live (659 estimate
  // lots, Sep 14 → 27): the pure comp median ran 0.60 median abs error vs the
  // house midpoint × premium at 0.32 — comps lose to the specialist on
  // heterogeneous objects. So on estimate lots the prediction IS the house
  // estimate × premium, moved by a SHRUNK comp adjustment whose weight the
  // record learns point-in-time (tight pools earn weight, loose ones ~none).
  // No-estimate lots keep the pure comp value, bias-corrected per market ×
  // tier (learned point-in-time, shrunk to 1).
  let blendW: number | undefined;
  let predUsd: number;
  if (estMid && estMid > 0) {
    const nExact = top.filter(c => c.match.cosine >= EXACT_BLEND.cos).length;
    // (Oct 6, wave 3, FLAGS.exactWeight) enough recent, tight exact comps
    // earn the comps EXACT_W.w of the prediction
    let minW = 0;
    if (FLAGS.exactWeight) {
      const ex = pool.filter(c => c.match.cosine >= EXACT_W.cos && ageYOf(c) <= EXACT_W.maxAgeY).map(c => c.realizedUsd).sort((a, b) => a - b);
      if (ex.length >= EXACT_W.minN && quantile(ex, 0.75) <= EXACT_W.spread * quantile(ex, 0.25)) minW = EXACT_W.w;
    }
    // (Oct 6, wave 4, FLAGS.sameWork) ≥ SAME_WORK.minN recent comps that are
    // the SAME WORK by the strict test (title, house family, dimensions)
    if (FLAGS.sameWork) {
      const sw = pool.filter(c => c.lot && ageYOf(c) <= SAME_WORK.maxAgeY && sameWorkComp(lot, c.lot, SAME_WORK.dimTol));
      if (sw.length >= SAME_WORK.minN) minW = Math.max(minW, SAME_WORK.w);
    }
    // (Oct 6, wave 6, FLAGS.crWork) the same catalogue-raisonné number (or,
    // CR_WORK.idExact, the same edition identity) is the same work
    if (FLAGS.crWork && ART_SLUGS.has(lot.artist)) {
      const cr = catalogueNumberOf(lot);
      const same = (c: Comp) => {
        if (CR_WORK.idExact && c.match.idExact) return true;
        const k = cr && c.lot ? catalogueNumberOf(c.lot) : null;
        return !!k && k.sys === cr!.sys && k.no === cr!.no;
      };
      if (pool.filter(c => ageYOf(c) <= CR_WORK.maxAgeY && same(c)).length >= CR_WORK.minN) minW = Math.max(minW, CR_WORK.w);
    }
    // (Oct 6, wave 4, FLAGS.partialHabit) a single-point estimate whose pure
    // comps read under the house's habit anchors on only part of the habit
    let habitShrink = 0;
    if (FLAGS.partialHabit && estKind === 'p' && flagRatio != null && flagRatio < PARTIAL_HABIT.fr
        && pureOf(top).length >= PURITY.minPure) habitShrink = PARTIAL_HABIT.s;
    // (W32) the anchor at the index's asOf: estimate mid × the estimate carry
    const bp = blendPredict(lot, estMid * cf, estKind, compAdjUsd, confidence, CAL, nExact, minW, habitShrink);
    predUsd = bp.value; blendW = bp.w;
    // (W32) a carry on a thin or fallen-back index earns one notch less
    // confidence — the band widens with it (valueBand by confidence)
    confidence = thinCarryConfidence(confidence, carry);
  } else {
    // The no-estimate market×tier bias (calibration.bias) is FITTED and
    // published but NOT applied: re-scored live (Sep 14 → 27, the same 187
    // hedonic no-estimate lots) it moved median abs error 1.00 → 1.05 — the
    // replay's no-estimate pools don't yet mirror production's same-player /
    // roster-tier pools closely enough for its level to transfer. The time
    // adjustment alone carries this path (0.97 → 1.00 vs 1.05 before).
    // RE-MEASURED Oct 5 2026 with point-in-time fits by market × tier (and by
    // house × market, 4y/2y/1y windows) on the full-replay record, test year
    // Oct 25 → Oct 26 (7,936 no-estimate lots): bias 1.069 → 1.00–1.04 but
    // median abs error 67.1% → 67.1–67.9% and ±30% 29.2% → 28.7–29.0% — it
    // recentres the level without making a single value more accurate; live
    // (Sep 14 book, 197 lots) 99.5% → 101.0% error. Stays off.
    // docs/ENGINE_LANES.md §10.
    predUsd = compAdjUsd * (APPLY_NOEST_BIAS ? noEstimateBias(lot.artist, confidence) : 1);
  }
  if (!(predUsd > 0) || !Number.isFinite(predUsd)) return { value: null, abstain: 'no-value' };
  // (Oct 6, wave 8, FLAGS.habitPremium) comps well over the house's habit:
  // the estimate understates a premium the comps carry
  if (FLAGS.habitPremium && estMid && flagRatio != null && flagRatio >= HABIT_PREMIUM.fr) predUsd *= HABIT_PREMIUM.k;
  // (Oct 6, wave 3, FLAGS.staleFloor) a pool whose weighted median sale is
  // more than STALE_FLOOR.ageY old says little about today's level — the
  // value never sits under the house's printed low estimate
  if (FLAGS.staleFloor && eLo && eLo > 0) {
    const medAge = weightedMedian(top.map(c => [ageYOf(c), (c.match.cosine ** 2) * decay(c)] as [number, number]));
    if (medAge > STALE_FLOOR.ageY) {
      // (W32) the printed low at the index's asOf — the estimate carry
      const loC = eLo * cf;
      const loAllIn = STALE_FLOOR.allIn ? loC * lotAllInFactor(lot, loC) : loC;
      if (predUsd < loAllIn) predUsd = loAllIn;
    }
  }

  // OUTCOME BAND for the published value. Calibrated: the prediction × the
  // path×tier (per market where deep enough) 15/85 quantiles of realized /
  // prediction — recency-weighted so the width tracks the current market
  // (the uncalibrated comp-quantile band ran 48% coverage on 'high' live).
  // Legacy calibration (no valueBand yet) → the conformal comp band on the
  // pure comp value; nothing loaded → the pool's own 15/85 spread.
  const path = estMid ? 'e' : 'n';
  let bandLow: number, bandHigh: number;
  let mbAllIn: number | null = null;
  const vb = (market && CAL?.valueBandByMarket?.[market]?.[path]?.[confidence]) || CAL?.valueBand?.[path]?.[confidence];
  const bandCal = (market && CAL?.bandByMarket?.[market]?.[confidence]) || CAL?.band?.[confidence];
  if (vb) {
    bandLow = predUsd * vb.lo; bandHigh = predUsd * vb.hi;
    if (typeof vb.mb === 'number' && vb.mb > 0) mbAllIn = predUsd * vb.mb;
  } else if (bandCal) {
    bandLow = predUsd * bandCal.lo; bandHigh = predUsd * bandCal.hi;
  } else {
    // Displayed band widened to q0.15..q0.85 (lerp) so it honestly covers
    // ~50% of realized outcomes, re-centred on the prediction.
    const scale = predUsd / compAdjUsd;
    bandLow = lerpQuantile(adjVals, 0.15) * scale;
    bandHigh = lerpQuantile(adjVals, 0.85) * scale;
  }
  if (bandLow > predUsd) bandLow = predUsd;
  if (bandHigh < predUsd) bandHigh = predUsd;

  // ABSOLUTE value (Goldin / no estimate) + under/over vs live bid
  let estimateUsd: number | null = null;
  let vsBid: ValueResult['vsBid'] = null;
  if (!estMid) {
    estimateUsd = predUsd;
    const bid = lot.currentBid || 0;
    if (bid > 0) vsBid = vsBidRead(lot, bid, predUsd);
  }

  // (W24, FLAGS.otherWorkMark) the pool rows that are other works — marked, never dropped
  const otherIds = FLAGS.otherWorkMark && w24tMid > 0 ? top.filter(c => otherWork(c, true, true)).map(c => c.id) : [];
  return { value: {
    poolIds: top.map(c => c.id),
    n: pool.length,
    compValueUsd: Math.round(predUsd),
    low: Math.round(bandLow),
    high: Math.round(bandHigh),
    compRatio,
    signal,
    estimateUsd: estimateUsd != null ? Math.round(estimateUsd) : null,
    vsBid,
    confidence,
    tier,
    exact,
    idn: idn || undefined,
    ...(partial ? { abstain: partial } : {}),
    ...(otherIds.length ? { otherWorkIds: otherIds } : {}),
    compMedianUsd: Math.round(readRawUsd != null && readRawUsd > 0 && signal ? readRawUsd : compRawUsd),
    compAdjUsd: Math.round(compAdjUsd),
    ...(blendW != null ? { blendW: Math.round(blendW * 100) / 100 } : {}),
    ...(flagRatio != null ? { flagRatio: Math.round(flagRatio * 1000) / 1000 } : {}),
    ...(houseF != null ? { houseFactor: Math.round(houseF * 1000) / 1000 } : {}),
    ...(carry && carry.status !== 'current' && estMid ? { estCarry: { f: Math.round(carry.f * 1000) / 1000, n: carry.n, from: carry.from, to: carry.to, ...(carry.status === 'thin' ? { thin: true as const } : {}) } } : {}),
    ...buyerFields(lot, predUsd, bandLow, bandHigh, mbAllIn),
  }, abstain: null };
}

/** BASIS-CONSISTENT bid read (P1-5): compValue is all-in (a median of
 *  premium-inclusive realized prices), so the live bid is grossed to all-in
 *  through the lot's house premium BEFORE the comparison — a raw hammer bid
 *  read ~20% "below comps" on every lot by construction. Shared by the
 *  hedonic path and the card tiers (build-market) so the ±12% band means one
 *  thing everywhere. */
export function vsBidRead(lot: { auctionHouse?: string | null; buyerPremiumPct?: number | null }, bid: number, compValueUsd: number): NonNullable<ValueResult['vsBid']> {
  const bidAllIn = bid * lotAllInFactor(lot, bid);
  const pct = Math.round((bidAllIn / compValueUsd - 1) * 100);
  return { label: pct <= -12 ? 'below recent comps' : pct >= 12 ? 'above recent comps' : 'in line', pct };
}

/** (Oct 6 2026, pricing wave 2) THE BID READ'S CLOCK: the comps-vs-bid read
 *  (vsBid) means something only near the hammer — inside the last
 *  VSBID_WINDOW_DAYS before the close a live bid is close to its final; far
 *  out it is merely early (the closing surge is still ahead). True when the
 *  lot closes within the window of `nowMs` (an undated close never reads). */
export const VSBID_WINDOW_DAYS = 1;
export function vsBidLive(lot: { saleDate?: string | null; saleDateTime?: string | null }, nowMs: number): boolean {
  const closeMs = Date.parse(String(lot.saleDateTime || lot.saleDate || ''));
  if (!Number.isFinite(closeMs)) return false;
  return (closeMs - nowMs) / 86_400_000 <= VSBID_WINDOW_DAYS;
}

/* ── THE COMP CANDIDATE INDEX (Oct 5 2026 scale pass) ─────────────────────
   resolveComps scores every candidate it is handed; the live book handed it
   the lot's WHOLE maker roster, so valuing the upcoming book cost
   O(upcoming × maker book) cosines — superlinear in corpus size (161s at 1×,
   3,476s at a 3× synthetic corpus). The backtest replay has carried an EXACT
   pre-filter since Sep 2 (backtest-core.candidatePriors); this is the same
   necessary-condition filter as a shared, order-preserving index:
     a comp is admitted only with cosine ≥ FALLBACK_GATE.cosFloor (or an exact
     ref/edition identity), and cosine(a,b) ≤ ‖a restricted to the tokens b
     shares‖ / ‖a‖ — so a candidate sharing NO token from the lot's
     heaviest-IDF prefix (the prefix after which the remaining suffix norm
     fraction drops under the floor) can never be admitted. Exact-identity
     candidates come from their own posting list.
   compCandidates returns the surviving roster positions in ASCENDING order, so
   resolveComps sees the admissible candidates in the roster's own order and
   returns byte-identically the comps the full scan would (proved on the real
   corpus by scripts/ci/equivalence.ts; unit-tested in engine-core.test.ts).
   CONTRACT: the roster and the lot carry `_v`/`_vn` from ONE buildVectors
   pass (the norms cosine() trusts); the roster is not mutated after the index
   is built. A lot without a vector gets `null` (caller scans the roster). */
export interface CompCandidateIndex {
  roster: readonly AuctionLot[];
  posting: Map<string, number[]>;
  idPosting: Map<string, number[]>;
  mark: Int32Array;
  gen: number;
}
/** The exact-identity key similarity's exactIdentity compares (numeric watch
 *  reference / art edition) — a superset key: materials are checked later. */
export function compIdentityKey(l: Pick<AuctionLot, 'artist' | 'reference' | 'title' | 'formKey' | 'medium'>): string | null {
  if (WATCH_SLUGS.has(l.artist)) return numericWatchRef(l);
  return isEditionLot(l) ? editionIdentityKey(l) : null;
}
export function buildCompCandidateIndex(roster: readonly (AuctionLot & { _v?: Record<string, number> })[]): CompCandidateIndex {
  const posting = new Map<string, number[]>();
  const idPosting = new Map<string, number[]>();
  for (let i = 0; i < roster.length; i++) {
    const c = roster[i];
    const toks = c._v ? Object.keys(c._v) : Array.from(new Set(c.titleTokens || []));
    for (const t of toks) { const p = posting.get(t); if (p) p.push(i); else posting.set(t, [i]); }
    const k = compIdentityKey(c);
    if (k) { const p = idPosting.get(k); if (p) p.push(i); else idPosting.set(k, [i]); }
  }
  return { roster, posting, idPosting, mark: new Int32Array(roster.length), gen: 0 };
}
/** Roster positions (ascending) that can possibly pass resolveComps' admission
 *  gate for `lot`; null when the lot carries no precomputed vector. */
export function compCandidates(ix: CompCandidateIndex, lot: AuctionLot & { _v?: Record<string, number>; _vn?: number }): number[] | null {
  const v = lot._v;
  const vn = lot._vn;
  if (!v || typeof vn !== 'number') return null;
  ix.gen++;
  if (ix.gen === 0x7fffffff) { ix.mark.fill(0); ix.gen = 1; }
  const gen = ix.gen, mark = ix.mark;
  const hits: number[] = [];
  const visit = (list: number[] | undefined) => {
    if (!list) return;
    for (let k = 0; k < list.length; k++) { const i = list[k]; if (mark[i] !== gen) { mark[i] = gen; hits.push(i); } }
  };
  if (vn > 0) {
    // heaviest-IDF first; stop once the remaining suffix can no longer carry
    // the cosine floor on its own
    const toks = Object.keys(v).sort((a, b) => v[b] - v[a]);
    const floor = FALLBACK_GATE.cosFloor - 1e-9;
    let suffix2 = vn * vn;
    for (const t of toks) {
      if (Math.sqrt(Math.max(0, suffix2)) / vn < floor) break;
      visit(ix.posting.get(t));
      suffix2 -= v[t] * v[t];
    }
  }
  const idk = compIdentityKey(lot);
  if (idk) visit(ix.idPosting.get(idk));
  return hits.sort((a, b) => a - b);
}

/**
 * Score `lot` against candidate comps and return the in-pool Comp list. Used
 * by build-market.ts (and validate-engine.ts with a prior-only filter).
 *
 * Point-in-time: with `priorTo`, a comp is admitted only once its sale was
 * KNOWN before that day (knownKey — month/year-precision dates count from the
 * end of their period). Never admits a `compExclude`-stamped lot, and never a
 * comp of a different SHAPE (comps.lotShapeOf: a part never comps a whole, a
 * single never a set/lot, original art never a printed object).
 */
export function resolveComps(
  lot: AuctionLot & { _v?: Record<string, number> },
  candidates: (AuctionLot & { _v?: Record<string, number> })[],
  tbl: IdfTable,
  priorTo?: string,
): Comp[] {
  const out: Comp[] = [];
  const shapeA = lotShapeOf(lot.title);
  for (const c of candidates) {
    if (c.id === lot.id) continue;
    if (priorTo && !(knownKey(c as { saleDate?: string; datePrecision?: string | null }) < priorTo)) continue;
    if (c.status !== 'sold' || !(c.realizedUsd! > 0)) continue;
    if (isCompExcluded(c)) continue;
    if (!shapesCompatible(shapeA, lotShapeOf(c.title))) continue;
    const m = similarity(lot, c, tbl);
    // admit down to the RELAXED tier-b gate — estimateValue applies the strict
    // gate first and only reaches for these when the strict pool is thin
    if (!passesGateWith(FALLBACK_GATE, m)) continue;
    out.push({ id: c.id, match: m, realizedUsd: compAllInUsd(c), saleDate: c.saleDate, lot: c });
  }
  return out;
}

/** (Oct 6 2026) A comp's price ON THE POOL'S BASIS (all-in). Every pool
 *  statistic is a median of premium-inclusive realized prices, but a row whose
 *  priceBasis says the number is the HAMMER ('hammer-only' — Bonhams/Phillips
 *  lots published without a premium; 'hammer' — the struts houses' stamp)
 *  carries realizedUsd = hammer. Gross it with the house premium in force on
 *  ITS sale date (premiums.lotAllInFactor — the stamped premium, else the dated
 *  schedule; the exact inverse of lotHammerFromAllIn), so a hammer never sits
 *  ~20% low in an all-in pool. */
export function compAllInUsd(c: { realizedUsd?: number | null; hammerUsd?: number | null; priceBasis?: string | null; auctionHouse?: string | null; buyerPremiumPct?: number | null; saleDate?: string | null }): number {
  const r = c.realizedUsd || 0;
  if (c.priceBasis !== 'hammer-only' && c.priceBasis !== 'hammer') return r;
  const h = (c.hammerUsd || 0) > 0 ? c.hammerUsd! : r;
  return h > 0 ? Math.round(h * lotAllInFactor(c, h) * 100) / 100 : r;
}
