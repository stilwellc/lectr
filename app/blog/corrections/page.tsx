import Link from 'next/link';
import ArtistNav from '../../components/ArtistNav';
import Flick from '../../components/Flick';
import { Colophon } from '../../components/Terminal';
import JsonLd from '../../components/JsonLd';
import { breadcrumbLd } from '../../lib/seo';
import { EditorialStyle } from '../../components/blog/Editorial';
import { NoteHead } from '../../components/blog/Note';

/* The corrections register reads as a note (Editorial.tsx, nt-*): the same
   head, measure and prose as every other note on the shelf. Each
   reconciliation is one card: where it was printed, what was printed, what it
   reads now — two labelled rows, so the change never rests on a strike-through
   or a colour alone. Injected via __html per the blog convention. */
const REG_CSS = `
.cr-date{margin:var(--s-7) 0 6px;font-size:13px;line-height:1.4;color:var(--lx-ink-3);font-variant-numeric:tabular-nums}
.cr-date + .nt-h2{margin-top:0}
.cr-list{list-style:none;margin:var(--s-5) 0 0;padding:0;display:grid;gap:12px}
.cr-rec{padding:16px;border:1px solid var(--lx-line);border-radius:var(--r-card);background:var(--lx-raised)}
.cr-where{margin:0 0 12px;font-family:var(--font-sans),sans-serif;font-size:15px;font-weight:450;line-height:1.3;letter-spacing:-0.005em;color:var(--lx-ink)}
.cr-rows{margin:0;display:grid;grid-template-columns:64px minmax(0,1fr);gap:10px 12px}
.cr-rows dt{font-size:12.5px;line-height:1.75;color:var(--lx-ink-3)}
.cr-rows dd{margin:0;font-size:14.5px;line-height:1.5;color:var(--lx-ink)}
.cr-rows dd.cr-was{color:var(--lx-ink-3);text-decoration:line-through;text-decoration-thickness:1px;text-decoration-color:var(--color-border-mid,var(--lx-line))}
.cr-end{margin:var(--s-7) 0 0;padding-top:var(--s-5);border-top:1px solid var(--lx-line)}
.cr-end .nt-h2{margin-top:0}
.cr-end .nt-p:last-of-type{margin-bottom:0}
@media (max-width:640px){
  .cr-date{margin-top:var(--s-6)}
  .cr-page .nt-h2{font-size:21px;margin-bottom:12px}
  .cr-rec{padding:14px}
  .cr-rows{grid-template-columns:52px minmax(0,1fr);gap:8px 10px}
  .cr-rows dd{font-size:14px}
  .cr-end{margin-top:var(--s-6)}
}
`;

/** the fixed date this register was first swept — every entry below is dated */
const SWEPT = '2026-08-02';
function fmtLong(date: string): string {
  return new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

/* one reconciliation: where it was printed, what was printed, what it reads now */
function Rec({ where, claim, truth }: { where: string; claim: React.ReactNode; truth: React.ReactNode }) {
  return (
    <li className="cr-rec">
      <h3 className="cr-where">{where}</h3>
      <dl className="cr-rows">
        <dt>Printed</dt>
        <dd className="cr-was">{claim}</dd>
        <dt>Now</dt>
        <dd>{truth}</dd>
      </dl>
    </li>
  );
}

export default function CorrectionsRegister() {
  return (
    <>
    <JsonLd data={[breadcrumbLd([['lectr', '/'], ['Notes from the desk', '/blog'], ['Corrections register', '/blog/corrections']])]} />
    <div className="terminal-shell" style={{ minHeight: '100vh', background: 'var(--color-bg)', color: 'var(--color-fg)', fontFamily: 'var(--font-sans), sans-serif' }}>
      <EditorialStyle />
      <style dangerouslySetInnerHTML={{ __html: REG_CSS }} />
      <ArtistNav activeSlug="blog" />
      <div className="nt-page cr-page">
        <NoteHead title="We keep the receipts." market="Corrections" date={`Last reconciled ${fmtLong(SWEPT)}`}>
          <p className="nt-dek">
            A standing, dated log of when a published figure gets reconciled against the live engine.
            The engine refits nightly; editorial is periodic; when the two drift apart, the gap is
            logged here rather than quietly patched.
          </p>
        </NoteHead>

        <article className="nt-wrap nt-art">
          <p className="nt-p">
            Our posts quote real numbers from the engine at the time they&rsquo;re written, and the engine
            keeps moving. That is a feature, not a defect — but it means a figure printed in April can read
            differently in August. Rather than silently edit the old copy, we sweep every published figure
            against the current build and log what changed, in full, on the date we did it.
          </p>

          <section aria-labelledby="cr-h-1">
            <p className="cr-date"><time dateTime={SWEPT}>{fmtLong(SWEPT)}</time></p>
            <h2 id="cr-h-1" className="nt-h2">Reconciled the editorial figures to the live build</h2>
            <p className="nt-p">
              On this date we swept every published figure across the notes and the systems pages against
              the current engine and updated the ones that had drifted. Each reconciliation below is stated
              as the original claim reconciled to the current truth — neutral, and exact.
            </p>
            <ul className="cr-list">
              <Rec
                where="Quarterly notes · index cards"
                claim="the art quarter carried $240M at 56% sell-through"
                truth="realigned to $508.8M at 66% — and the watches, sports, design and science cards were re-synced to the figures that stand in their own posts"
              />
              <Rec
                where="About page · sources"
                claim="the sources list named nine houses, including Heritage and Bruun Rasmussen"
                truth="corrected to the eight houses actually crawled; Heritage and Bruun Rasmussen were never integrated, and RR Auction — with its 30-year sold archive — is now credited"
              />
              <Rec
                where="About page · payload sizes"
                claim="first paint fetches ~400 KB; the history shards run ~9 MB"
                truth="~8 MB across the five JSON files actually loaded on first paint, and ~290 MB of history shards at the current build — now fetched on demand, not eagerly"
              />
              <Rec
                where="Engine post · watches quarter note · per-maker index"
                claim="Cartier +52.9%, Rolex +25.1%, Patek −18.2% (five-year, 95% CI)"
                truth="refreshed to the current build: Cartier +51.2%, Rolex +23.6%, Patek −12.9% (five-year, 95% CI)"
              />
              <Rec
                where="Engine post · shorter-window reads"
                claim="a three-year read on Rolex and a one-year read on Patek had resolved the sign"
                truth="both intervals now span zero, so the copy was changed to say the engine abstains — we would rather print “we can’t call this yet” than a stale number"
              />
            </ul>
          </section>

          {/* the standing note — what this register is, going forward */}
          <section className="cr-end" aria-labelledby="cr-h-2">
            <h2 id="cr-h-2" className="nt-h2">Standing note</h2>
            <p className="nt-p">
              This register updates whenever a published figure is reconciled. The engine refits nightly,
              editorial is periodic, and the gap between them is logged here — dated, in full — rather than
              quietly patched. <span className="nt-b">The confidence is in the openness:</span> a figure that
              drifts is not an error to hide, it&rsquo;s a receipt to keep.
            </p>
            <div className="nt-next-pills">
              <Link href="/blog" className="lx-pill lx-pill--sm"><Flick size={11} style={{ transform: 'scaleX(-1)', marginLeft: 0 }} /> All notes</Link>
              <Link href="/blog/how-we-built-the-pricing-engine" className="lx-pill lx-pill--sm">How the engine works</Link>
              <Link href="/receipts" className="lx-pill lx-pill--sm lx-pill--ink">The public record</Link>
            </div>
          </section>
        </article>
      </div>
      <Colophon record={null} />
    </div>
    </>
  );
}
