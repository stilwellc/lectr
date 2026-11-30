'use client';

import { useEffect, useState } from 'react';
import { resetLectrStorage } from './lib/safe-storage';

/** Root error boundary — a last resort so an uncaught client exception shows a
 *  branded, recoverable screen instead of Next's unstyled "Application error"
 *  white page. Must render its own <html>/<body> (it replaces the layout). */
export default function GlobalError({ error, reset }: { error: Error; reset: () => void }) {
  // Surface the crash instead of swallowing it — the only place we'd learn a
  // real user hit a fatal error. (Wire to a RUM beacon here when one is added.)
  useEffect(() => { console.error('[lectr] fatal:', error?.message, error?.stack); }, [error]);
  // the last resort when a reload does not clear it: what lectr keeps in this
  // browser (follows made signed out, what it learned, interests, view
  // memory) may be what breaks the page — clear it and start clean. The
  // sign-in session and anything saved to an account are not touched.
  const [resetting, setResetting] = useState(false);
  const resetDevice = () => {
    setResetting(true);
    resetLectrStorage();
    window.location.reload();
  };
  // (Nov 30) the same shell as every page — a bar above, a footer below, the
  // system H1, ONE ink pill — but drawn here by hand: this boundary replaces
  // the root layout, so the providers the real nav and colophon read (the
  // account, the market, the search palette) are not mounted, and the
  // stylesheet may not be either. Plain links, inline styles, nothing that
  // can fail a second time.
  // the reader's theme (the same key the boot script in layout.tsx reads),
  // decided after mount: this screen never flashes dark at a light reader
  const [dark, setDark] = useState(false);
  useEffect(() => { try { setDark(window.localStorage.getItem('lectr-dark') === '1'); } catch { /* blocked storage: light */ } }, []);
  const ink = dark ? '#f7f8f8' : '#1C1917', ground = dark ? '#08090a' : '#FDFCFC', ink3 = dark ? '#8a8f98' : '#6B655D';
  const line = dark ? 'rgba(255,255,255,0.14)' : 'rgba(28,25,23,0.12)';
  const pill = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minHeight: 44, padding: '0 18px', borderRadius: 999, fontSize: 14, fontWeight: 450, lineHeight: 1, cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'none', whiteSpace: 'nowrap' } as const;
  const quiet = { ...pill, background: 'transparent', color: ink, border: `1px solid ${line}` } as const;
  const navLink = { display: 'inline-flex', alignItems: 'center', minHeight: 44, padding: '0 10px', fontSize: 14, color: ink, textDecoration: 'none' } as const;
  return (
    <html lang="en">
      <head>
        {/* this boundary replaces the root layout, head and all: without these a
            phone lays the page out 980px wide and shows it at a third of its size */}
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content={ground} />
        <title>Something went sideways — lectr</title>
      </head>
      <body style={{ margin: 0, background: ground, color: ink, fontFamily: 'Inter, system-ui, sans-serif' }}>
        <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
          <header style={{ borderBottom: `1px solid ${line}`, background: ground }}>
            <nav aria-label="Sections" style={{ maxWidth: 1200, margin: '0 auto', padding: 'max(8px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) 8px max(16px, env(safe-area-inset-left))', minHeight: 48, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <a href="/" aria-label="lectr — home" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, marginRight: 12 }}>
                <img src={dark ? '/brand/lectr-nav.png' : '/brand/lectr-ink-nav.png'} alt="lectr" width={249} height={160} style={{ height: 26, width: 'auto', display: 'block' }} />
              </a>
              <a href="/" style={navLink}>Home</a>
              <a href="/value" style={navLink}>Value</a>
              <a href="/makers" style={navLink}>Makers</a>
              <a href="/analytics" style={navLink}>Analytics</a>
              <a href="/profile" style={navLink}>Desk</a>
            </nav>
          </header>
          <main style={{ flex: '1 0 auto', width: '100%', maxWidth: 1200, margin: '0 auto', boxSizing: 'border-box', padding: 'clamp(56px, 14vh, 140px) 16px', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 16 }}>
            <h1 style={{ fontSize: 'clamp(28px, 5.2vw, 64px)', fontWeight: 320, letterSpacing: '-0.025em', lineHeight: 1.08, margin: 0, maxWidth: '16ch', textWrap: 'balance' }}>Something went sideways.</h1>
            <p style={{ fontSize: 'clamp(15.5px, 1.6vw, 17px)', lineHeight: 1.55, color: ink3, margin: 0, maxWidth: '60ch' }}>
              The desk hit an unexpected error. Reloading usually clears it.
            </p>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 8 }}>
              <button onClick={() => reset()} style={{ ...pill, background: ink, color: ground, border: '1px solid transparent' }}>
                Try again
              </button>
              <a href="/" style={quiet}>
                Back to the market
              </a>
              <a href="/profile" style={quiet}>
                Your desk
              </a>
            </div>
            <p style={{ fontSize: 14, color: ink3, margin: '24px 0 0', maxWidth: '60ch', lineHeight: 1.5 }}>
              Still stuck after a reload? Clear what lectr keeps in this browser — follows made while signed out, what it
              learned here, your quick-start answers and view settings. Lots you are watching and your account are not touched.
            </p>
            <div>
              <button onClick={resetDevice} disabled={resetting} style={{ ...quiet, opacity: resetting ? 0.55 : 1, cursor: resetting ? 'default' : 'pointer' }}>
                {resetting ? 'Resetting…' : 'Reset this device’s lectr data'}
              </button>
            </div>
          </main>
          <footer style={{ borderTop: `1px solid ${line}` }}>
            <div style={{ maxWidth: 1200, margin: '0 auto', padding: '20px 16px calc(28px + env(safe-area-inset-bottom))', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 20px', fontSize: 13, color: ink3 }}>
              <span suppressHydrationWarning>© {new Date().getFullYear()} lectr · auction intelligence</span>
              <a href="/receipts" style={{ ...navLink, fontSize: 13, padding: 0, minHeight: 40 }}>The record</a>
              <a href="/about" style={{ ...navLink, fontSize: 13, padding: 0, minHeight: 40 }}>How it works</a>
              <a href="/blog" style={{ ...navLink, fontSize: 13, padding: 0, minHeight: 40 }}>Notes from the desk</a>
            </div>
          </footer>
        </div>
      </body>
    </html>
  );
}
