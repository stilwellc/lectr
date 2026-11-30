'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Flick from '../Flick';
import NoteThumb from './NoteThumb';
import { cutWords } from './text';
import type { Post } from '../../blog/posts';

function fmtShort(date: string): string {
  return new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}
const hrefOf = (p: Post) => p.href ?? `/blog/${p.slug}`;

/** the dek's opening sentence, whole — what the feature card prints */
function firstSentence(dek: string): string {
  const m = dek.match(/^(.+?[.!?])\s+(?=[A-Z0-9“"])/);
  return m ? m[1] : dek;
}
/** a cell's one-glance line: the opening sentence if it is short, else the
 *  dek cut at a whole word with an ellipsis (never mid-word; the note itself
 *  prints the dek in full). A cell prints it twice, cut for a desk's measure
 *  and for a phone's; the stylesheet shows one. */
function teaser(dek: string, max: number): string {
  const first = firstSentence(dek);
  if (first.length <= max) return first;
  return cutWords(dek, max);
}

/** the tile of a note that has no lot photo (a method note): a quiet drawn
 *  index line inside its interval — what those notes are about */
function MethodMark() {
  return (
    <svg viewBox="0 0 48 48" width="44" height="44" fill="none" aria-hidden>
      <path d="M6 31 C14 27 20 30 27 22 S38 13 42 11 L42 23 C38 25 34 27 27 32 S14 39 6 40 Z" fill="currentColor" opacity=".12" />
      <path d="M6 36 C14 33 20 35 27 27 S38 18 42 16" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** the photo hangs over the drawn mark: a photo that is blocked or missing
 *  leaves the mark on a quiet plate, never an empty frame or a broken icon.
 *  `first` is the feature card's photo — on the first screen, so it loads at once. */
function Thumb({ p, cls, first }: { p: Post; cls: string; first?: boolean }) {
  return (
    <span className={cls} aria-hidden>
      <MethodMark />
      {p.image && <NoteThumb src={p.image} eager={first} />}
    </span>
  );
}

/** The shelf: market chips (state always visible), the newest note as the one
 *  feature card with its lot photo and three of its own figures, then every
 *  other note as a cell — photo, market · date, title, one line of dek. A
 *  chosen market shows that market's notes as cells only. `posts` arrives
 *  newest first. */
export default function NotesShelf({ posts }: { posts: Post[] }) {
  const [market, setMarketState] = useState<string>('All');
  const markets = ['All', ...Array.from(new Set(posts.map(p => p.market)))];
  // the chosen market lives in the address (?m=Watches): Back from a note
  // returns to the shelf as it was left, and the filtered shelf can be shared
  useEffect(() => {
    const read = () => {
      const m = new URLSearchParams(window.location.search).get('m');
      setMarketState(m && posts.some(p => p.market === m) ? m : 'All');
    };
    read();
    window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, [posts]);
  const setMarket = (m: string) => {
    setMarketState(m);
    try {
      const sp = new URLSearchParams(window.location.search);
      if (m === 'All') sp.delete('m'); else sp.set('m', m);
      const q = sp.toString();
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${q ? `?${q}` : ''}${window.location.hash}`);
    } catch { /* the filter still works; it just is not kept */ }
  };
  const count = (m: string) => (m === 'All' ? posts.length : posts.filter(p => p.market === m).length);
  const lead = market === 'All' ? posts[0] : null;
  const cells = market === 'All' ? posts.slice(1) : posts.filter(p => p.market === market);

  return (
    <>
      <div className="bx-filter" role="group" aria-label="Show notes about">
        {markets.map(m => (
          <button key={m} type="button" aria-pressed={market === m} className="lx-chip" onClick={() => setMarket(m)}>
            {m} <i aria-label={`${count(m)} ${count(m) === 1 ? 'note' : 'notes'}`}>{count(m)}</i>
          </button>
        ))}
      </div>

      {lead && (
        <Link href={hrefOf(lead)} className="bx-lead">
          <Thumb p={lead} cls="bx-lead-img" first />
          <div className="bx-lead-body">
            <span className="bx-meta"><span className="lx-chip">{lead.market}</span><span>Latest · {fmtShort(lead.date)}</span></span>
            <h2 className="bx-lead-t">{lead.title}</h2>
            <span className="bx-lead-dek">{firstSentence(lead.dek)}</span>
            {lead.stats && (
              <span className="bx-lead-stats">
                {lead.stats.map(([k, v]) => (
                  <span key={k} className="bx-stat"><span className="bx-stat-v">{v}</span><span className="bx-stat-k">{k}</span></span>
                ))}
              </span>
            )}
            <span className="lx-pill lx-pill--ink bx-lead-go">Read the note <Flick size={12} style={{ marginLeft: 0 }} /></span>
          </div>
        </Link>
      )}

      <div className="bx-grid" aria-live="polite">
        {cells.map(p => (
          <Link key={p.slug} href={hrefOf(p)} className="bx-cell">
            <Thumb p={p} cls="bx-cell-img" />
            <div className="bx-cell-body">
              <span className="bx-meta"><span className="bx-meta-m">{p.market}</span><span aria-hidden>·</span><span>{fmtShort(p.date)}</span></span>
              <h2 className="bx-cell-t">{p.title}</h2>
              <span className="bx-cell-dek bx-dek-l">{teaser(p.dek, 84)}</span>
              <span className="bx-cell-dek bx-dek-s">{teaser(p.dek, 54)}</span>
            </div>
          </Link>
        ))}
      </div>
    </>
  );
}
