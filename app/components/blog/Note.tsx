import { Children, isValidElement, type ReactNode } from 'react';
import Link from 'next/link';
import Flick from '../Flick';
import NoteSections from './NoteSections';
import { POSTS } from '../../blog/posts';
import NoteNext from './NoteNext';
import type { Market } from '../../constants';

/* The parts every note is built from (the classes live in Editorial.tsx, nt-*). */

/** Prose paragraph, section head and the in-prose strong. `lede` is kept for
 *  the notes that mark their opening paragraph; it no longer draws a drop cap. */
export function P({ children }: { children: ReactNode; lede?: boolean }) { return <p className="nt-p">{children}</p>; }
export function H({ children }: { children: ReactNode }) { return <h2 className="nt-h2">{children}</h2>; }
export function B({ children }: { children: ReactNode }) { return <span className="nt-b">{children}</span>; }

/** "October 22, 2026" → "Oct 22, 2026": the byline prints its two dates one
 *  way (the as-of date already arrives short). Anything else passes through. */
const shortDate = (s: string) => s.replace(/\b(January|February|March|April|June|July|August|September|October|November|December) (\d{1,2}, \d{4})/, (_, m: string, rest: string) => `${m.slice(0, 3)} ${rest}`);

/** The head of a note: back to the shelf, the title, ONE byline row (market
 *  chip · published · figures as of · anything else the note states), the dek. */
export function NoteHead({ title, market, date, asOf, asOfNote, extra, children }: {
  title: ReactNode;
  market: string;
  date: string;
  asOf?: string;
  /** which figures the as-of date applies to — the hover/long-press title here, printed in full under "About these figures" */
  asOfNote?: string;
  extra?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="nt-wrap nt-head">
      <div className="nt-top">
        <Link href="/blog" className="nt-crumb">
          <Flick size={10} style={{ transform: 'scaleX(-1)', marginLeft: 0 }} /> Notes from the desk
        </Link>
        <span className="lx-chip">{market}</span>
      </div>
      <h1 className="nt-title">{title}</h1>
      <p className="nt-by">
        <span>{shortDate(date)}</span>
        {asOf && <span className="nt-by-i" title={asOfNote}>figures as of {asOf}</span>}
        {extra && <span className="nt-by-i">{extra}</span>}
      </p>
      {children}
    </header>
  );
}

/** The prose body: everything before the first <H> is the opening, and each
 *  <H> starts a section (NoteSections folds them on a phone). */
export function NoteBody({ children }: { children: ReactNode }) {
  const intro: ReactNode[] = [];
  const sections: { title: ReactNode; body: ReactNode[] }[] = [];
  Children.toArray(children).forEach(c => {
    if (isValidElement(c) && c.type === H) {
      sections.push({ title: (c.props as { children: ReactNode }).children, body: [] });
    } else if (sections.length) {
      sections[sections.length - 1].body.push(c);
    } else {
      intro.push(c);
    }
  });
  return <NoteSections intro={intro.length ? <>{intro}</> : undefined} sections={sections.map(s => ({ title: s.title, body: <>{s.body}</> }))} />;
}

/** A table that is a card on a desk and stacked label: value cards on a phone.
 *  `num` marks the right-aligned mono columns; `tone` colours one cell by sign
 *  (a measured delta only). `pair` is a two-column table: no labels on a phone. */
export function StackTable({ head, rows, num = [], pair }: {
  head: string[];
  rows: { key?: string; cells: ReactNode[]; tone?: Record<number, 'good' | 'bad' | undefined> }[];
  num?: number[];
  pair?: boolean;
}) {
  return (
    <div className="nt-tbl-wrap">
      <table className={pair ? 'nt-tbl nt-tbl--pair' : 'nt-tbl'}>
        <thead>
          <tr>{head.map((h, i) => <th key={i} className={num.includes(i) ? 'num' : undefined}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => (
            <tr key={r.key ?? ri}>
              {r.cells.map((c, i) => {
                const tone = r.tone?.[i];
                const cls = [num.includes(i) ? 'num' : '', tone ? `is-${tone}` : ''].filter(Boolean).join(' ');
                return <td key={i} data-label={head[i]} className={cls || undefined}>{c}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Display math: mono on the raised ground. Its caption is one disclosure —
 *  the terms are there for the reader who wants them, not three grey lines for all. */
export function Formula({ children, caption }: { children: ReactNode; caption?: string }) {
  return (
    <figure className="nt-formula">
      <div className="nt-formula-box" tabIndex={0} role="group" aria-label="Formula"><pre>{children}</pre></div>
      {caption && (
        <details className="nt-more nt-more--quiet">
          <summary>What the terms mean</summary>
          <figcaption className="nt-foot" style={{ marginTop: 2 }}>{caption}</figcaption>
        </details>
      )}
    </figure>
  );
}

/** the shelf's market chip → the live market it reads (a method note has none) */
const NOTE_MARKET: Record<string, Market> = { Art: 'art', Watches: 'watches', Design: 'design', Sports: 'sports', Science: 'science', TCG: 'tcg' };

/** The end of a note: what to do with it (the live lots and makers it
 *  discusses, NoteNext), the next note to read, then the shelf. `makers` are
 *  the makers the note names, in its own order. */
export function NoteNav({ slug, makers = [], links }: { slug: string; makers?: { slug: string; label: string }[]; links?: { href: string; label: string }[] }) {
  const posts = [...POSTS].sort((a, b) => b.date.localeCompare(a.date));
  const i = posts.findIndex(p => p.slug === slug);
  const newer = i > 0 ? posts[i - 1] : null;
  const older = i >= 0 && i < posts.length - 1 ? posts[i + 1] : null;
  const href = (p: { slug: string; href?: string }) => p.href ?? `/blog/${p.slug}`;
  const me = i >= 0 ? posts[i] : null;
  const market = me ? NOTE_MARKET[me.market] ?? null : null;
  return (
    <>
      <NoteNext title={me?.title ?? 'Notes from the desk'} market={market} marketLabel={me && market ? me.market : undefined} makers={makers} links={links} />
      {(newer || older) && (
        <nav className="nt-nav" aria-label="More notes">
          {newer && (
            <Link href={href(newer)} className="nt-nav-a">
              <span className="nt-nav-k">Newer · {newer.market}</span>
              <span className="nt-nav-t">{newer.title}</span>
            </Link>
          )}
          {older && (
            <Link href={href(older)} className="nt-nav-a nt-nav-a--next" style={newer ? undefined : { gridColumn: '1 / -1' }}>
              <span className="nt-nav-k">Older · {older.market}</span>
              <span className="nt-nav-t">{older.title}</span>
            </Link>
          )}
        </nav>
      )}
      <p className="nt-back">
        <Link href="/blog" className="lx-pill lx-pill--sm"><Flick size={11} style={{ transform: 'scaleX(-1)', marginLeft: 0 }} /> All notes</Link>
      </p>
    </>
  );
}
