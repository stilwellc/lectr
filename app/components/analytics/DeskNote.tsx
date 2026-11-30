'use client';

import Link from 'next/link';
import Flick from '../Flick';
import type { Market } from '../../constants';
import { MARKETS } from '../../constants';
import { POSTS } from '../../blog/posts';

/** the market's NEWEST quarterly note, read off the shelf (app/blog/posts): a hand-kept map here still pointed at the
 *  Q2 notes a month after the Q3 notes were published. A market with no note (and 'all') shows nothing. */
const NOTE_SLUG: Partial<Record<Market, string>> = (() => {
  const out: Partial<Record<Market, string>> = {};
  const byDate = POSTS.filter(p => /^q\d-\d{4}-/.test(p.slug)).slice().sort((a, b) => (a.date < b.date ? 1 : -1));
  for (const p of byDate) {
    const m = p.slug.replace(/^q\d-\d{4}-/, '') as Market;
    if (!(m in out)) out[m] = p.slug;
  }
  return out;
})();

/**
 * DeskNote — a one-line cross-link to the market's current-quarter note from
 * the desk. Mounted under the analytics masthead and on maker heroes.
 */
export default function DeskNote({ market, style }: { market: Market; style?: React.CSSProperties }) {
  const slug = NOTE_SLUG[market];
  if (!slug) return null;
  const label = MARKETS.find(m => m.key === market)?.label || market;
  // the quarter is read off the note's own slug (q3-2026-art): a fixed "Q2" outlived the Q2 notes
  const q = /^q(\d)-(\d{4})-/.exec(slug);
  return (
    <p style={{ fontSize: 'var(--t-ui)', color: 'var(--color-text-muted)', margin: 0, ...style }}>
      Notes from the desk:{' '}
      <Link
        href={`/blog/${slug}`}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
          color: 'var(--color-fg)',
          fontWeight: 500,
          textDecoration: 'none',
        }}
      >
        {label} in {q ? `Q${q[1]} ${q[2]}` : 'the latest quarter'} <Flick size={11} />
      </Link>
    </p>
  );
}
