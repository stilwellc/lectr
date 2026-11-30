import React from 'react';
import type { Metadata, Viewport } from 'next';
import { Inter, IBM_Plex_Mono } from 'next/font/google';
import './globals.css';
import './lectr-system.css';
import ThemeProvider from './components/ThemeProvider';
import { MarketProvider } from './lib/market';
import { AccountProvider } from './lib/account';
import { ROSTER_PHRASE } from './constants';
import { DelegatedTrackers } from './components/retention/trackers';
import RayDataPreloads from './components/RayDataPreloads';
import JsonLd from './components/JsonLd';
import { siteLd } from './lib/seo';
import ServiceWorker from './components/ServiceWorker';
import ToastHost from './components/Toast';

// One voice. Inter carries everything — display numerals, labels, body —
// with tabular figures for anything that counts money.
const inter = Inter({
  subsets: ['latin'],
  // load the VARIABLE font (no fixed weight list) so every weight renders,
  // including the 650/750 used on prominent numerals (static cuts snapped them).
  variable: '--font-inter',
  display: 'swap',
});

// The lander type system (research: serif-for-authority + mono-for-data). Fraunces
// = an editorial "museum voice" display serif (optical sizing, high contrast) for
// headline authority; IBM Plex Mono = terminal-grade tabular figures for all data.
// Exposed as --font-serif-display / --font-mono-data; Inter stays the neutral UI sans.
const serifDisplay = Inter({
  // the display serif is RETIRED (Collin, Aug 25 2026: 'that very specific
  // serif font'). The variable stays so every var(--font-serif-display)
  // consumer resolves to Inter — display surfaces carry weight/tracking
  // overrides in the de-slop block at the end of globals.css.
  subsets: ['latin'],
  variable: '--font-serif-display',
});
const plexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono-data',
  display: 'swap',
});

// THE RECOVERY BOOT (Nov 30). A page is its HTML plus the scripts that HTML names: the page's data script
// (/_next/static/chunks/flight/<hash>.js — scripts/csp-postbuild moves Next's inline flight data there) and its code
// chunks. Every data change is a whole new deploy, and Cloudflare stops serving the old deploy's files the moment the
// new one is live. A reader whose HTML came from the deploy before (opened seconds before a nightly finished, held by
// the worker, or a tab left open) asks for files that are gone: the data script 404s, React throws "Connection closed"
// (minified #412), and the page stays on its skeleton — or blank where the whole page waits on the data — for good.
// Nothing inside React can catch it: the tree itself never arrives. So this runs first, in <head>, outside React: a
// same-origin script or stylesheet that fails to load reloads the page onto the network copy (the worker's saved pages
// dropped first), twice at most inside a minute; after that, or offline, it prints a designed notice with a Reload
// pill instead of a dead page. Its sha256 is listed in public/_headers script-src (the build fails if it is not).
const RECOVER_JS = `(function(){var K='lectr-recover',busy=false,O=location.origin+'/_next/static/',d=document;function show(){if(!d.body){d.addEventListener('DOMContentLoaded',show);return}if(d.getElementById(K))return;var h=d.documentElement,dark=h.getAttribute('data-theme')==='dark',up=h.hasAttribute('data-lectr-up'),ink=dark?'#f7f8f8':'#1C1917',bg=dark?'#08090a':'#FDFCFC',line=dark?'rgba(255,255,255,.16)':'rgba(28,25,23,.14)',sub=dark?'#a0a5ad':'#5F5952',pill='display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 18px;border-radius:999px;font-size:14px;font-weight:450;text-decoration:none;white-space:nowrap;',b=d.createElement('div'),here=location.pathname+location.search;b.id=K;b.setAttribute('role','alert');b.style.cssText='position:fixed;z-index:2147483000;box-sizing:border-box;font-family:Inter,system-ui,sans-serif;color:'+ink+';background:'+bg+';'+(up?'left:16px;right:16px;bottom:calc(84px + env(safe-area-inset-bottom));max-width:520px;margin:0 auto;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 16px;padding:12px 12px 12px 18px;border:1px solid '+line+';border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.16)':'inset:0;overflow:auto;display:flex;flex-direction:column;justify-content:center;gap:14px;padding:32px max(16px,calc(50vw - 340px))');var t=d.createElement(up?'p':'h1');t.textContent=up?'Part of this page did not load.':'This page did not load.';t.style.cssText=up?'margin:0;font-size:14px;line-height:1.4':'margin:0;font-size:clamp(28px,5.2vw,52px);font-weight:320;letter-spacing:-.025em;line-height:1.08';b.appendChild(t);if(!up){var p=d.createElement('p');p.textContent=navigator.onLine===false?'You appear to be offline. Reload when the connection is back.':'lectr may have been updated while it was opening, or the connection dropped. Reloading fetches the current copy.';p.style.cssText='margin:0;max-width:56ch;font-size:16px;line-height:1.55;color:'+sub;b.appendChild(p)}var r=d.createElement('div');r.style.cssText='display:flex;flex-wrap:wrap;gap:10px;'+(up?'':'margin-top:8px');var a=d.createElement('a');a.href=here;a.textContent='Reload';a.style.cssText=pill+'background:'+ink+';color:'+bg;a.addEventListener('click',function(e){e.preventDefault();try{sessionStorage.removeItem(K)}catch(x){}location.reload()});r.appendChild(a);if(!up){var m=d.createElement('a');m.href='/';m.textContent='Back to the market';m.style.cssText=pill+'color:'+ink+';border:1px solid '+line;r.appendChild(m)}b.appendChild(r);d.body.appendChild(b)}function fail(){if(busy)return;busy=true;var n=0,s,done=false;try{s=JSON.parse(sessionStorage.getItem(K)||'null');if(s&&Date.now()-s.t<6e4)n=s.n;sessionStorage.setItem(K,JSON.stringify({n:n+1,t:Date.now()}))}catch(e){n=9}if(n>1||navigator.onLine===false)return show();function go(){if(!done){done=true;location.reload()}}setTimeout(function(){try{caches.delete('lectr-sw1-pages').then(go,go)}catch(e){go()}setTimeout(go,1500)},n?2500:0)}addEventListener('error',function(e){var t=e.target,u;if(t&&t!==window&&t.tagName){u=t.tagName==='SCRIPT'?t.src:t.tagName==='LINK'&&t.rel==='stylesheet'?t.href:'';if(u&&u.indexOf(O)===0)fail()}else if(/Connection closed|React error #412|ChunkLoadError|Failed to load chunk/.test(e.message||''))fail()},true);addEventListener('unhandledrejection',function(e){var r=e.reason;if(/ChunkLoadError|Failed to load chunk|Loading chunk/.test(String(r&&((r.name||'')+' '+(r.message||''))||r)))fail()})})();`;

export const metadata: Metadata = {
  metadataBase: new URL('https://lectr.bid'),
  // NO global canonical: './' collapsed every query/dossier URL onto its bare
  // shell for crawlers (audit-urls); pages declare their own canonicals.
  title: {
    default: 'lectr — auction intelligence',
    template: '%s — lectr',
  },
  description: `Auction intelligence for the collectibles market — ${ROSTER_PHRASE} tracked across major houses, crawled nightly.`,
  openGraph: {
    title: 'lectr — auction intelligence',
    description: `Auction intelligence for the collectibles market — ${ROSTER_PHRASE} tracked across major houses, crawled nightly.`,
    siteName: 'lectr',
    type: 'website',
    locale: 'en_US',
  },
  // Add to Home Screen: a standalone app named "lectr" (the manifest carries
  // the icons). The status bar keeps the system's own dark-on-light text: the
  // default theme is light, and the top bar pads itself by the safe area.
  appleWebApp: { capable: true, title: 'lectr', statusBarStyle: 'default' },
  formatDetection: { telephone: false, date: false, address: false, email: false },
  twitter: {
    card: 'summary_large_image',
    title: 'lectr — auction intelligence',
    description: `Auction intelligence for the collectibles market — ${ROSTER_PHRASE} tracked across major houses, crawled nightly.`,
  },
};

export const viewport: Viewport = {
  themeColor: '#FDFCFC',
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${inter.variable} ${serifDisplay.variable} ${plexMono.variable}`}>
      <head>
        {/* Phase-1 data preloads live with the routes that read the live
            book (app/components/RayDataPreloads) — React hoists them here
            into <head>. /about and /blog read none, so they preload none. */}
        <RayDataPreloads />
        {/* THE PORCELAIN is the shipped default. This runs synchronously in
            <head> so the first paint is already light — no dark flash.
            `?light=0` opts a session back to the dark catalogue (stored),
            `?light=1` clears the opt-out. ThemeProvider mirrors this exact
            logic post-hydration; the pair data-theme="light" + data-lectr-light
            is what every porcelain rule keys on. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){var d=document.documentElement,dark=false;try{var q=new URLSearchParams(location.search).get('light');if(q==='0')localStorage.setItem('lectr-dark','1');else if(q==='1')localStorage.removeItem('lectr-dark');localStorage.removeItem('lectr-light-poc');dark=localStorage.getItem('lectr-dark')==='1'}catch(e){}d.toggleAttribute('data-lectr-light',!dark);d.setAttribute('data-theme',dark?'dark':'light')})();`,
          }}
        />
        {/* the recovery boot — see RECOVER_JS above */}
        <script dangerouslySetInnerHTML={{ __html: RECOVER_JS }} />
        <style>{`
          .ray-shell { font-variant-numeric: tabular-nums; }
          .ray-chart-draw .recharts-area,
          .ray-chart-draw .recharts-line { clip-path: inset(0 100% 0 0); }
          .ray-chart-draw[data-drawn=true] .recharts-area,
          .ray-chart-draw[data-drawn=true] .recharts-line {
            clip-path: inset(0 0 0 0);
            transition: clip-path 800ms var(--ease-signature);
          }
          .ray-save-btn {
            transition:
              background var(--duration-fast) var(--ease-signature),
              border-color var(--duration-fast) var(--ease-signature),
              transform 120ms var(--ease-signature);
          }
          .ray-save-btn:active { transform: scale(0.88); }
          @media (prefers-reduced-motion: reduce) {
            .ray-chart-draw .recharts-area,
            .ray-chart-draw .recharts-line { clip-path: none; }
            .ray-save-btn:active { transform: none; }
          }
        `}</style>
      </head>
      <body style={{ margin: 0, padding: 0 }}>
        <a href="#content" className="skip-link">Skip to content</a>
        <ThemeProvider>
          <MarketProvider>
            <AccountProvider>
              <main id="main" className="ray-shell">{children}</main>
            </AccountProvider>
          </MarketProvider>
        </ThemeProvider>
        {/* schema.org Organization + WebSite — the site's name and logo for
            search results; a data block, never executed (CSP-safe) */}
        <JsonLd data={siteLd(`Auction intelligence for the collectibles market — ${ROSTER_PHRASE} tracked across major houses, crawled nightly.`)} />
        {/* anonymous product-event counts (outbound + pick opens) — renders nothing */}
        <DelegatedTrackers />
        {/* registers public/sw.js (the last-seen-book cache + push) after
            load; prints the offline line when the book is a saved copy */}
        <ServiceWorker />
        {/* the one toast: every action's confirmation and its next step (components/Toast) */}
        <ToastHost />
      </body>
    </html>
  );
}
