import type { Metadata } from 'next';
import JsonLd from '../../components/JsonLd';
import { postMeta, postLd } from '../posts';
import BookTotal from '../../components/BookTotal';
import Link from 'next/link';
import ArtistNav from '../../components/ArtistNav';
import meta from '../../../public/data/ray/meta.json';
import marketJson from '../../../public/data/ray/market.json';
import { Colophon } from '../../components/Terminal';
import { verifiedMovers, fmtPct } from '../../preview/terminal/verified';
import type { MarketData } from '../../hooks/useRayData';
import { EditorialStyle, PullQuote } from '../../components/blog/Editorial';
import { H, NoteHead, NoteBody, NoteNav, StackTable, Formula } from '../../components/blog/Note';

// BUILD-TIME figures, not literals: the movers table below reads the shipped
// market.json through the SAME selection the live VerifiedMovers panel uses
// (verifiedMovers: longest horizon whose 95% CI resolves the sign). The
// engine refits nightly and this page rebuilds nightly with it, so the post
// can never drift from the product (audit C2 pre-GA-8; the corrections
// register logged one drift-and-fix cycle under the old hardcoded rows).
const movers = verifiedMovers(marketJson as unknown as MarketData);
const COUNT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const countWord = (n: number) => COUNT_WORDS[n] ?? String(n);

const POST = {
  title: 'How we built the price-movement engine — a hedonic index that abstains',
  description:
    'The math behind lectr\'s appreciation numbers: a per-maker Huber-robust hedonic log-price regression that controls for the within-maker mix, and a confidence gate that publishes a return only when its 95% CI resolves the sign. The result is that almost everything abstains — and the few makers that clear the bar are the whole point.',
};
export const metadata: Metadata = postMeta('how-we-built-the-pricing-engine', POST);

/* The note's grammar (Editorial.tsx, nt-*) and parts (Note.tsx): prose on a
   640px measure, sections that fold on a phone, tables that stack. */
const V = ({ children }: { children: React.ReactNode }) => <code className="nt-code">{children}</code>;

export default function PricingEnginePost() {
  return (
    <>
      <JsonLd data={postLd('how-we-built-the-pricing-engine', POST)} />
    <div className="terminal-shell" style={{ minHeight: '100vh', background: 'var(--color-bg)', color: 'var(--color-fg)', fontFamily: 'var(--font-sans), sans-serif' }}>
      <EditorialStyle />
      <ArtistNav activeSlug="blog" />
      <div className="nt-page">
        <NoteHead
          title="How we built the price-movement engine"
          market="Method"
          date="July 24, 2026"
          extra={<><BookTotal fallback={meta.totalLots} /> lots on file</>}
        >
          <p className="nt-dek">
            An index that says how much a market has actually moved is easy to fake and hard to earn.
            Ours is a per-maker hedonic regression with a confidence gate bolted to the front of it —
            and the gate&rsquo;s job is to make the engine <span className="nt-b">shut up</span>. Across
            everything we track, only three makers currently clear the bar. That is the feature, not the
            bug, and this is how it works.
          </p>
        </NoteHead>

        <article className="nt-wrap nt-art">
          <NoteBody>
          <H>0 · The number we refuse to fake</H>
          <p className="nt-p">
            &ldquo;This market is up 40%&rdquo; is the single most abused sentence in collectibles. A
            median sale price jumps because a marquee quarter over-sampled expensive lots; a cohort
            index rounds and drifts; a partial quarter reports half its sales and prints a spike. None of
            those is price movement. Price movement is what a <em>like-for-like</em> object did over
            time — the same reference, the same form, the same size — with the changing <em>mix</em> of
            what happened to sell held constant. Everything below is one apparatus for estimating that
            one quantity, and refusing to state it when we can&rsquo;t.
          </p>

          <H>1 · The data underneath — from raw lot to labeled object</H>
          <p className="nt-p">
            The index this whole post describes leans on controls — a reference, a form, a size, a
            decade — that don&rsquo;t arrive labeled. A crawler pulls a <em>string</em>:{' '}
            <V>PATEK PHILIPPE. A fine stainless steel automatic wristwatch, Ref. 5711/1A, circa 2015</V>.
            Before any of the math below can hold quality constant, that string becomes a{' '}
            <span className="nt-b">structured object</span> — maker <V>patek-philippe</V>, reference{' '}
            <V>5711</V>, form <V>wristwatch</V>, decade <V>2010s</V>, its native price a fact and its
            USD a derivation. Quality has to be <em>labeled</em> before it can be held constant.
          </p>
          <p className="nt-p">
            Every field the rest of this post relies on is parsed at crawl time
            (<V>scripts/ray-crawl.ts</V>) and hardened over the whole corpus at build time
            (<V>scripts/lib/corpus-normalize.ts</V>):
          </p>
          {/* overflow wrapper: the table's intrinsic width exceeds a 390px
              viewport — scroll the table, never the page (the Formula blocks'
              exact pattern) */}
          <StackTable
            head={['Raw signal', 'Structured label', 'What consumes it']}
            rows={[
              { cells: ['title / creator line', 'maker · vertical (the router)', 'which market; the per-maker index'] },
              { cells: ['reference / model line', 'reference · modelKey (Daytona ≠ Datejust)', 'the within-maker mix control'] },
              { cells: ['catalogue wording', 'form (42-form taxonomy) · size · medium · decade', 'the hedonic controls + the comp gate'] },
              { cells: ['card title', '_card fingerprint: player · year · set · cardNo · grade', 'the repeat-sales index key'] },
              { cells: ['native price + sale year', 'USD via a dated FX table', 'every money figure on the site'] },
            ]}
          />
          <p className="nt-p">
            The discipline is the one the engine itself runs on: <span className="nt-b">a label is a
            gate, not a guess</span>. A field we can&rsquo;t read confidently is left <V>null</V>, never
            invented — <V>unknown</V> comps nothing, a Daytona reference matches only another Daytona,
            and a lot whose form we can&rsquo;t pin never enters a comp pool at all. A wrong label is
            worse than a missing one, so we carry the blank.
          </p>
          <p className="nt-p">
            And labeling is never a one-time migration. Every night a normalization pass re-derives the
            corpus end to end — it clamps impossible years, reroutes mislabeled lots (a blue-chip print
            misfiled under science), recovers references the parser missed, reconciles fallback sale
            dates, and re-keys the card fingerprints — so a single fix to how we read a title heals the
            entire back-catalogue at once. One object, labeled once, then feeds everything downstream:
            the hedonic regresses on its controls, the comps engine matches on its identity, the
            repeat-sales index keys on its fingerprint, the backtest replays it. The rest of this post is
            what the engine <em>does</em> with a labeled object — the label is where the honesty starts.
          </p>

          <H>2 · The hedonic price-movement index</H>
          <p className="nt-p">
            The engine is a <span className="nt-b">hedonic log-price regression</span>, fit per maker in{' '}
            <V>scripts/hedonic-index.ts</V>. We regress the log of the realized price on a set of quality
            controls plus a dummy for every calendar quarter. The quarter coefficients are the pure time
            effect — the price movement of a like-for-like lot — because the quality dummies absorb the
            mix:
          </p>
          <Formula caption="τ_q = the coefficient on quarter q's dummy; the other terms are the like-for-like controls. A quarter's τ is the log-price of a fixed lot in that quarter — mix already differenced out — so it is movement, not composition.">
{`ln R_i  =  α  +  Σ_q τ_q · 1[quarter_i = q]

            +  β·refModel_i + β·form_i + β·size_i
            +  β·decade_i  + β·house_i  +  ε_i`}
          </Formula>
          <p className="nt-p">
            For a per-maker index the maker is constant, so its dummy drops and the{' '}
            <span className="nt-b">within-maker</span> drivers carry the mix: a watch reference (a Daytona
            vs a Datejust), a furniture model (a Conoid bench vs a slab table), the form, the size, the
            object&rsquo;s decade, and the auction house. That is exactly what a naive median can&rsquo;t
            give you — if a quarter happens to sell more Daytonas, the median jumps even when nothing
            appreciated; the hedonic <V>τ</V> doesn&rsquo;t, because the reference dummy already ate it.
          </p>
          <p className="nt-p">
            Auction tails are heavy — a handful of whale lots would drag ordinary least squares — so the
            fit is <span className="nt-b">Huber IRLS</span>: five reweighting passes that trust residuals
            inside a robust band and down-weight everything outside it, with a tiny ridge on the
            non-intercept coefficients for numerical stability. The design matrix is sparse (each lot
            lights up ~6 dummies out of a few hundred columns), so we never materialize the dense{' '}
            <V>n×p</V> matrix; we accumulate <V>X&rsquo;WX</V> and <V>X&rsquo;Wy</V> over each row&rsquo;s
            nonzeros and solve the small system by Cholesky (via <V>ml-matrix</V>, eigen-pseudo-inverse
            fallback):
          </p>
          <Formula caption="β̂ from the Huber-weighted normal equations; the index level rebases quarter τ to 100 at the base quarter. The 95% CI on any horizon comes straight from the covariance Cov(β̂) = σ̂²·(X'WX+ridge)⁻¹.">
{`β̂        =  ( X'WX + λI )⁻¹ X'Wy

index_q  =  100 · exp( τ_q − τ_base )

change%  =  100 · ( exp( τ_end − τ_start ) − 1 )`}
          </Formula>

          <H>3 · Confidence gating — the part that abstains</H>
          <p className="nt-p">
            Here is the whole thesis. A horizon — 1Y, 3Y, 5Y — publishes a return{' '}
            <span className="nt-b">only when its 95% confidence interval resolves the sign</span>. If the
            interval straddles zero, we don&rsquo;t say &ldquo;roughly flat&rdquo; and we don&rsquo;t
            round toward a story. We <span className="nt-b">abstain</span>: the horizon is marked
            not-publishable with a human-readable reason, and the site says so out loud.
          </p>
          <Formula caption="Δln with standard error se from the covariance of the two quarter coefficients. A horizon publishes only if the CI clears zero AND its half-width isn't larger than the point estimate (a wide interval that happens to miss zero is still noise).">
{`publish(h)  ⟺   CI₉₅( Δln )  excludes 0
              ∧   half-width  <  2 · | change% |`}
          </Formula>
          <p className="nt-p">
            The sign gate is the headline, but it&rsquo;s the last of a stack. A horizon also has to end
            on a <span className="nt-b">complete, dense</span> quarter (we never end on the current stub
            quarter, and the endpoint&rsquo;s volume must be ≥60% of its trailing-4-quarter median, which
            catches a half-reported latest quarter); it needs enough distinct references or forms that
            the within-maker mix is actually controlled; and it fails on a{' '}
            <span className="nt-b">composition break</span> — any single source or house that is &gt;40% of
            one endpoint but &lt;12% of the other, which is how an archive backfill or a house
            entering/leaving would otherwise leak into the &ldquo;time&rdquo; effect. Clear all of them,
            and only then does the CI get a vote.
          </p>
          <p className="nt-p">
            The consequence is deliberate and severe. The market-level index abstains almost everywhere.
            Most per-maker indices abstain. Every composite we assemble bottom-up from makers abstains
            when it can&rsquo;t seat enough measurable components. We publish{' '}
            <span className="nt-b">less, on purpose</span> — because a confident-looking wrong number is
            worse than an honest blank.
          </p>

          {/* the pull — §8's closing sentence, lifted verbatim */}
          <PullQuote>We publish less, on purpose — and everything we publish, we can defend.</PullQuote>

          <H>4 · The verified movers</H>
          <p className="nt-p">
            The makers that clear the bar are the entire product. As of tonight&rsquo;s refit there{' '}
            {movers.length === 1 ? 'is' : 'are'}{' '}
            <span className="nt-b">{countWord(movers.length)}</span>, each surfaced at the longest horizon
            whose CI resolves (5Y &gt; 3Y &gt; 1Y) — the numbers below are read straight out of{' '}
            <V>makerIndex</V> in <V>market.json</V> at build time, so this table is always the current
            engine&rsquo;s:
          </p>
          {movers.length > 0 && (
            <StackTable
              head={['Maker', 'Horizon', 'Change', '95% CI', 'Lots']}
              num={[1, 2, 3, 4]}
              rows={movers.map(m => ({
                key: m.slug,
                cells: [m.label, m.horizon, fmtPct(m.changePct).replace('-', '−'), `[${Math.round(m.ciLoPct)}, ${Math.round(m.ciHiPct)}]`, m.n.toLocaleString()],
                tone: { 2: m.changePct >= 0 ? 'good' as const : 'bad' as const },
              }))}
            />
          )}
          <p className="nt-p">
            Even the makers that publish abstain at their shorter windows wherever those intervals still
            span zero — the site holds them. Everything
            else — every artist, every design name, every sports and science bucket —{' '}
            <span className="nt-b">abstains</span>, and the &ldquo;verified movers&rdquo; panel simply says
            so where a market has none. A handful of intervals that resolve the sign, standing behind
            real money, is the honest yield of a very large corpus.
          </p>

          <H>5 · Demand vs ROI: two reads, and the divergence flag</H>
          <p className="nt-p">
            The hedonic index is one of two market reads, and they check each other.{' '}
            <span className="nt-b">Demand</span> (<V>app/lib/demand.ts</V>) is the median percent a lot
            sold <em>over its own estimate midpoint</em>, trailing twelve months. It&rsquo;s mix-proof by
            construction — a $900 print and a $3M canvas each beating ask by 60% count identically — which
            makes it a fast, wide signal. But it is a <span className="nt-b">relative</span> beat, and the
            houses set the bar. A market can run &ldquo;hot&rdquo; on demand while the specialists quietly
            trim estimates: the lots keep beating ask, but ask keeps falling.
          </p>
          <p className="nt-p">
            That is exactly what the hedonic ROI is the <span className="nt-b">absolute</span> check for.
            When demand is positive but the appreciation trend is meaningfully negative, the two are read
            together, so a buyer reads the heat correctly: it&rsquo;s clearing a softening bar, not real
            strength. Demand
            answers &ldquo;are lots beating the ask?&rdquo;; the hedonic index answers &ldquo;is the ask
            worth beating?&rdquo; The divergence is the interesting part.
          </p>

          <H>6 · Sub-markets: the strongest honest read</H>
          <p className="nt-p">
            Not everything is a maker, and not every maker earns an index. So every tracked slug is a
            &ldquo;sub-market&rdquo; (<V>scripts/sub-markets.ts</V>) that carries the{' '}
            <span className="nt-b">strongest honest read its data supports</span>, and no stronger:
          </p>
          <StackTable
            head={['Read', 'When', 'What it shows']}
            rows={[
              { cells: [<V key="k">index</V>, <>a real maker with a publishable CI&rsquo;d horizon</>, 'the verified price move + interval (the movers in §4)'] },
              { cells: [<V key="k">demand</V>, 'the slug carries estimates across enough quarters', 'quarterly median %-over-estimate (hammer basis)'] },
              { cells: [<V key="k">descriptive</V>, 'no estimates, or not a maker', 'typical price · all-time record · volume — no appreciation'] },
            ]}
          />
          <p className="nt-p">
            The last row is the discipline. A collectible <em>bucket</em> — meteorites, game-used,
            tickets-passes, trophies — is tagged <V>entityClass:&lsquo;category&rsquo;</V> in the type
            system: its lots are mutually incomparable objects under one thematic slug, so a
            like-for-like index is impossible (it posts <V>+900%</V> artifacts). The maker index refuses
            those at the door and they fall to a descriptive read: a typical price and a record, and{' '}
            <span className="nt-b">no appreciation number at all</span>. There is no honest way to say a
            &ldquo;meteorites index is up 30%,&rdquo; so we don&rsquo;t.
          </p>

          <H>7 · Why not a naive market index</H>
          <p className="nt-p">
            This engine replaced a legacy cohort/appreciation index, and the replacement is a reaction to
            specific artifacts that index produced — the reasons a marketplace-wide &ldquo;the whole
            market is up X%&rdquo; number is a lie waiting to happen:
          </p>
          <StackTable
            pair
            head={['Artifact', 'What it did']}
            rows={[
              { cells: ['Seasonal cohort swing', 'A marquee-sale quarter over-samples expensive makers; the index jumps with the mix, not the market'] },
              { cells: ['Partial-quarter endpoints', 'A half-reported latest quarter prints a spike or crater that reverses when the rest of the sales land'] },
              { cells: ['Integer rounding / mean-pinning', 'Rounding and mean sensitivity manufacture motion out of a thin, heavy-tailed quarter'] },
              { cells: ['Backfill composition breaks', <>An archive backfill floods one endpoint with one source; the &ldquo;change&rdquo; is the flood, not price</>] },
              { cells: [<>Card-dominated &lsquo;all&rsquo;</>, <>Sports-cards are 66–88% of the whole-corpus quarters under one slug — a shift in <em>which</em> cards sold masquerades as market movement</>] },
            ]}
          />
          <p className="nt-p">
            The honest engine answers each of these by <em>abstaining</em> rather than emitting a
            confident number. That card-dominance case is live: the market-wide <V>&lsquo;all&rsquo;</V>{' '}
            index refuses every horizon because a single maker-slug (<V>sports-cards</V>) dominates the
            endpoint quarters outright, so the hedonic control can&rsquo;t hold quality constant within
            it. The art market shows the subtler version: even where its market-level fit points down,
            the bottom-up composite still abstains whenever no art maker publishes a defensible
            per-maker horizon. Picasso is the reason in miniature — his recent quarters are
            overwhelmingly prints with no reference-level control, so a shift in <em>which</em> prints
            sold would leak straight into the time effect. The gate catches it and the maker abstains.
          </p>

          <H>8 · What this costs, and what it buys</H>
          <p className="nt-p">
            The cost is coverage: {countWord(movers.length)} verified mover{movers.length === 1 ? '' : 's'} across a corpus of{' '}
            <span className="nt-b"><BookTotal fallback={meta.totalLots} /> lots</span> from <BookTotal fallback={meta.sources.length} field="sources" format={false} />{' '}
            sources. Most verticals never seat enough measurable components to assemble a composite
            at all. That is a small published surface for a very large amount of data — and it is
            the point. Every appreciation figure the site shows has a 95% interval behind it that
            resolves the sign, ends on a complete quarter, survives a composition-break check, and holds
            the within-maker mix constant. Where it can&rsquo;t, it says so.{' '}
            <span className="nt-b">We publish less, on purpose — and everything we publish, we can defend.</span>
          </p>
          </NoteBody>
          <p className="nt-cta">
            <Link href="/analytics" className="lx-pill lx-pill--ink">See the verified movers</Link>
            <Link href="/about" className="nt-link" style={{ fontSize: 14 }}>Or read the systems walk-through</Link>
          </p>
          <NoteNav slug="how-we-built-the-pricing-engine" />
        </article>
      </div>
      <Colophon record={null} />
    </div>
    </>
  );
}
