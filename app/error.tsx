'use client';

import { useEffect } from 'react';
import ArtistNav from './components/ArtistNav';
import SectionBoundary from './components/SectionBoundary';

/**
 * The page boundary (Nov 30) — a page that throws while rendering shows this
 * inside the root layout (theme, fonts and providers stay mounted), never a
 * blank screen: the nav, one sentence, Retry. app/global-error.tsx remains
 * the last resort for a failure in the layout itself; a page whose files
 * never arrived is the recovery boot's (app/layout.tsx RECOVER_JS).
 */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error('[lectr] page failed:', error?.message, error?.stack); }, [error]);
  // code or data from a deploy that is gone cannot be retried in place
  const stale = /ChunkLoadError|Failed to load chunk|Loading chunk|Connection closed|#412/.test(`${error?.name} ${error?.message}`);
  const retry = () => { if (stale) window.location.reload(); else reset(); };
  return (
    <div className="terminal-shell" style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--color-bg)', color: 'var(--color-fg)', fontFamily: 'var(--font-sans), sans-serif' }}>
      {/* the nav reads the account and the market; if it is what failed, the page still stands */}
      <SectionBoundary compact label="The menu"><ArtistNav activeSlug="" /></SectionBoundary>
      <div className="rail lx-404" role="alert">
        <h1 className="lx-h1">This page did not load.</h1>
        <p className="lx-lede">
          {stale
            ? 'lectr was updated while this page was open. Reloading fetches the current copy.'
            : 'Something on this page failed. Trying again usually clears it; nothing you saved is affected.'}
        </p>
        <div className="lx-404-actions">
          <button type="button" className="lx-pill lx-pill--ink" onClick={retry}>{stale ? 'Reload' : 'Retry'}</button>
          {/* a full navigation: a fresh document, whatever state broke this one */}
          <a href="/" className="lx-pill lx-pill--quiet">Back to the market</a>
          <a href="/profile" className="lx-pill lx-pill--quiet">Your desk</a>
        </div>
      </div>
    </div>
  );
}
