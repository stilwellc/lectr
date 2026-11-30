import Link from 'next/link';
import type { Metadata } from 'next';
import ArtistNav from './components/ArtistNav';
import { Colophon } from './components/Terminal';
import { OpenSearchButton } from './components/CommandK';

// Branded head for the 404 — without this the shell ships the site-default
// title (audit C4 post-GA-2). The root template appends " — lectr".
export const metadata: Metadata = {
  title: 'Not on the block',
  description: 'This address didn’t match anything the desk tracks.',
};

/** Branded 404 — replaces Next's bare default so an unknown URL is never a dead
 *  end. Renders inside the root layout (theme + fonts + providers already
 *  applied), so it wears the same shell as every page: the nav above, the
 *  colophon below, the system H1, ONE ink pill home and a quiet Search pill
 *  that opens the palette. */
export default function NotFound() {
  return (
    // a <div>, not another <main id="main"> — the root layout already wraps
    // every page in the landmark the skip link targets
    <div className="terminal-shell" style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--color-bg)', color: 'var(--color-fg)', fontFamily: 'var(--font-sans), sans-serif' }}>
      <ArtistNav activeSlug="" />
      <div className="rail lx-404">
        <span className="lx-404-code" aria-hidden="true">404</span>
        <h1 className="lx-h1">This page isn&rsquo;t on the block.</h1>
        <p className="lx-lede">
          The address didn&rsquo;t match anything the desk tracks. It may have moved, or never existed.
        </p>
        <div className="lx-404-actions">
          <Link href="/" className="lx-pill lx-pill--ink">Back to the market</Link>
          <OpenSearchButton className="lx-pill lx-pill--quiet">Search lectr</OpenSearchButton>
        </div>
        {/* where people were usually headed */}
        <nav className="lx-404-ways" aria-label="Places to go">
          <span className="lx-kicker">Or go to</span>
          <div>
            <Link href="/value" className="lx-chip">Value</Link>
            <Link href="/makers" className="lx-chip">Makers</Link>
            <Link href="/watches" className="lx-chip">Watches</Link>
            <Link href="/art" className="lx-chip">Art</Link>
            <Link href="/sports" className="lx-chip">Sports</Link>
            <Link href="/receipts" className="lx-chip">The record</Link>
            <Link href="/profile" className="lx-chip">My profile</Link>
          </div>
        </nav>
      </div>
      <Colophon record={null} />
    </div>
  );
}
