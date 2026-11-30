'use client';

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { ARTISTS, MARKETS } from '../constants';
import { useMarket, MARKET_PATH } from '../lib/market';
import CommandK, { OPEN_CK_EVENT } from './CommandK';
import Flick from './Flick';
import { useDialogFocus } from './useDialogFocus';
import { useAuth } from '../lib/account';
import { useUnseenAlertCount } from '../lib/alerts';
import { makerHref } from '../lib/entity/retired';

/* NAV MARKS — the constructed line-mark language on the top bar: overview is a
   dashboard grid, value the CI caliper (lectr's own read), makers a signature,
   analytics an axis + rising line, blog a document, profile a bust, sign-in an
   arrow through a door. 24-grid, currentColor, round caps — one family with
   the category glyphs. */
function NavMark({ d }: { d: React.ReactNode }) {
  return (
    <svg className="ray-nav-mark" width="15" height="15" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {d}
    </svg>
  );
}
const NAV_ICONS: Record<string, React.ReactNode> = {
  overview: <NavMark d={<>
    <rect x="4.5" y="4.5" width="6.3" height="6.3" rx="1.2" />
    <rect x="13.2" y="4.5" width="6.3" height="6.3" rx="1.2" />
    <rect x="4.5" y="13.2" width="6.3" height="6.3" rx="1.2" />
    <rect x="13.2" y="13.2" width="6.3" height="6.3" rx="1.2" />
  </>} />,
  value: <NavMark d={<>
    <path d="M5 12h14M5 9.4v5.2M19 9.4v5.2" />
    <path d="M12 9.3 14.7 12 12 14.7 9.3 12Z" fill="currentColor" stroke="none" />
  </>} />,
  makers: <NavMark d={<>
    <path d="M4.8 14.6c1.4 0 1.8-5.4 3-5.4.8 0 .5 4.8 1.5 4.8 1.1 0 1.5-3.4 2.6-3.4.8 0 .7 2.8 1.7 2.8.7 0 1.1-1 2-1" />
    <path d="M6 18h9" />
  </>} />,
  analytics: <NavMark d={<>
    <path d="M5 5v14h14" />
    <path d="M8.2 15l3-3 2.4 1.9 4-4.9" />
    <circle cx="17.6" cy="9" r="1.1" fill="currentColor" stroke="none" />
  </>} />,
  blog: <NavMark d={<>
    <rect x="5.5" y="4.5" width="13" height="15" rx="1.6" />
    <path d="M8.6 9h6.8M8.6 12.4h6.8M8.6 15.8h4" />
  </>} />,
  profile: <NavMark d={<>
    <circle cx="12" cy="8.7" r="3.2" />
    <path d="M6 19a6 6 0 0 1 12 0" />
  </>} />,
  signin: <NavMark d={<>
    <path d="M13 5.5h4.4a1.6 1.6 0 0 1 1.6 1.6v9.8a1.6 1.6 0 0 1-1.6 1.6H13" />
    <path d="M4.5 12h9M10 8.5l3.5 3.5L10 15.5" />
  </>} />,
};

export default function ArtistNav({ activeSlug, savedCount = 0, upcomingCounts = {} }: { activeSlug: string | null; savedCount?: number; upcomingCounts?: Record<string, number>; lastCrawl?: string }) {
  const [open, setOpen] = useState(false);
  const [lit, setLit] = useState(false);
  const [query, setQuery] = useState('');
  // the sheet's "All makers" disclosure — collapsed on every open
  const [showAll, setShowAll] = useState(false);
  const { authEnabled, user, openLogin } = useAuth();
  const unseenAlerts = useUnseenAlertCount();
  // On phones the maker finder is a full-screen sheet (portaled to <body> to
  // escape the nav's backdrop-filter containing block), not a cramped dropdown.
  const [isMobile, setIsMobile] = useState(false);
  const router = useRouter();
  const { market } = useMarket();
  // Every "home" affordance resolves to the active market's lander — the
  // watches user who bounces home never sees Picasso unless she asks.
  const homePath = MARKET_PATH[market] || '/';

  // The switch-on ritual — once per session the mark warms from dim to full.
  // Client-only: sessionStorage guard, class added after mount so SSR markup
  // stays identical. Keyframes (lectrSwitchOn) live in globals.css behind a
  // prefers-reduced-motion gate; without them the class is a no-op.
  useEffect(() => {
    try {
      if (!sessionStorage.getItem('lectr-lit')) {
        sessionStorage.setItem('lectr-lit', '1');
        setLit(true);
      }
    } catch {
      // sessionStorage unavailable (private mode edge cases) — skip the ritual.
    }
  }, []);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const filterRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 768px)');
    const on = () => setIsMobile(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // Lock the page behind the mobile sheet so the body doesn't scroll under it.
  useEffect(() => {
    if (!(open && isMobile)) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [open, isMobile]);

  // Type-to-filter over the maker index. Group headers stay visible while
  // any of their makers match; empty groups drop out.
  const filteredGroups = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return MARKETS
      .filter(m => m.live && m.key !== 'all')
      .map(m => ({
        market: m,
        makers: ARTISTS.filter(a =>
          a.market === m.key && (!needle || a.label.toLowerCase().includes(needle))
        ),
      }))
      .filter(g => g.makers.length > 0);
  }, [query]);

  // The sheet's resting state — the five busiest makers by live lots. When
  // nothing is live the list is empty and only "Browse all makers" renders.
  const topMakers = useMemo(() =>
    ARTISTS
      .filter(a => (upcomingCounts[a.slug] || 0) > 0)
      .sort((a, b) => (upcomingCounts[b.slug] || 0) - (upcomingCounts[a.slug] || 0))
      .slice(0, 5),
    [upcomingCounts]);

  // The sheet (the only surface `open` still gates — the desktop finder now
  // opens CommandK): reset the filter, and let Escape or the scrim dismiss.
  // No focus-steal on open — the keyboard must not pop over the list.
  // the sheet keeps Tab inside itself and hands focus back to the menu
  // button on close; 'container' = no keyboard pop over the list
  const sheetRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(open && isMobile, sheetRef, { initial: 'container' });
  useEffect(() => {
    if (!open) return;
    setQuery('');
    setShowAll(false);
    if (dropdownRef.current) dropdownRef.current.scrollTop = 0;
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open]);

  function navigate(path: string) {
    setOpen(false);
    router.push(path);
  }
  /** a real <a href>: modified clicks (new tab/window) keep the browser's
   *  default; a plain click routes client-side like the old buttons did */
  function linkNav(e: React.MouseEvent<HTMLAnchorElement>, path: string) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(path);
  }

  // Makers opens where the reader left it: bare /makers is the all-market
  // roster (its links get shared), so the nav carries the market in the path.
  const makersPath = market === 'all' ? '/makers' : `/makers/m/${market}`;

  // The primary sections — the same rooms the desktop top bar links to. On
  // mobile they lead the full-screen menu so it is a real nav, not just a
  // maker finder.
  const sections = [
    { label: 'Overview', path: homePath, active: activeSlug === null, icon: NAV_ICONS.overview },
    { label: 'Value', path: '/value', active: activeSlug === 'value', icon: NAV_ICONS.value },
    { label: 'Makers', path: makersPath, active: activeSlug === 'artists', icon: NAV_ICONS.makers },
    { label: 'Analytics', path: '/analytics', active: activeSlug === 'analytics', icon: NAV_ICONS.analytics },
    { label: 'Blog', path: '/blog', active: activeSlug === 'blog', icon: NAV_ICONS.blog },
    // My profile, LAST — for EVERYONE (Oct 11 2026): signed out it is the
    // quick start, the picks and the device's saves, so hiding it behind
    // Sign in hid the site's personal half. Signed out, the sheet's Sign in
    // row still follows it.
    { label: `My profile${savedCount > 0 ? ` · ${savedCount}` : ''}`, path: '/profile', active: activeSlug === 'saved', icon: NAV_ICONS.profile },
  ];

  // Shared finder pieces — the filter input and the grouped maker list — reused
  // by the desktop dropdown and the mobile full-screen sheet.
  const filterInput = (
    <input
      ref={filterRef}
      className="ray-artist-dropdown-filter"
      type="text"
      value={query}
      onChange={e => setQuery(e.target.value)}
      placeholder="Filter makers…"
      aria-label="Filter makers"
      onKeyDown={e => {
        if (e.key === 'Enter') {
          const first = filteredGroups[0]?.makers[0];
          if (query.trim() && first) navigate(makerHref(first.slug));
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          dropdownRef.current
            ?.querySelector<HTMLButtonElement>('button.ray-artist-dropdown-item')
            ?.focus({ preventScroll: true });
        }
      }}
    />
  );
  const groupList = (
    <>
      {filteredGroups.length === 0 && (
        <div className="ray-artist-dropdown-item" style={{ color: 'var(--color-text-faint)', cursor: 'default' }}>
          No maker matches
        </div>
      )}
      {filteredGroups.map(({ market: m, makers }) => (
        <React.Fragment key={m.key}>
          <button
            className="ray-artist-dropdown-label"
            onClick={() => navigate(MARKET_PATH[m.key])}
          >
            {m.label}
          </button>
          {makers.map(a => (
            <button
              key={a.slug}
                className="ray-artist-dropdown-item"
              data-active={activeSlug === a.slug ? 'true' : 'false'}
              onClick={() => navigate(makerHref(a.slug))}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
            >
              <span>{a.label}</span>
              {(upcomingCounts[a.slug] || 0) > 0 && (
                <span className="ray-artist-count">{upcomingCounts[a.slug]}</span>
              )}
            </button>
          ))}
        </React.Fragment>
      ))}
    </>
  );

  return (
    <>
    <div className="ray-artist-nav">
      <style>{`
        .ray-artist-nav {
          position: sticky;
          top: 0;
          z-index: 40;
          /* (Nov 30) the bar is opaque at every width: page text ghosted
             through the old translucent glass while it was pinned */
          background: var(--color-bg);
          border-bottom: 1px solid var(--hairline);
          padding-block: 8px;
        }
        .ray-artist-nav-inner {
          position: relative;
          display: flex;
          align-items: center;
          gap: 12px;
          /* north star: the bar breathes at ~64px total (8px padding-block x2) */
          min-height: 48px;
        }
        .ray-wordmark {
          display: inline-flex;
          align-items: center;
          flex: 0 0 auto;
          gap: 9px;
          font-family: var(--font-sans), sans-serif;
          font-weight: 500;
          font-size: 18px;
          line-height: 1;
          letter-spacing: -0.02em;
          color: var(--color-fg);
          text-decoration: none;
          white-space: nowrap;
          padding: 6px 0;
          margin: -6px 0;
          transition: opacity var(--duration-fast) var(--ease-signature);
        }
        .ray-mark-r { display: block; height: 26px; width: auto; flex: none; }
        .ray-nav-count { font-family: var(--font-mono), monospace; font-size: 11.5px; font-weight: 500; font-variant-numeric: tabular-nums; color: var(--color-text-secondary); margin-left: 2px; }
        .ray-nav-link[data-active=true] .ray-nav-count { color: inherit; }
        .ray-mark-r.lectr-on { animation: lectrSwitchOn 480ms var(--ease-signature) 1 both; }
        .ray-wordmark:hover,
        .ray-wordmark:focus-visible { opacity: 0.85; }
        .ray-artist-select-wrap {
          position: relative;
          flex: 1;
        }
        /* On wide screens the selector stays a compact control pinned to the
           right, back-link on the left, instead of stretching into a big empty
           bar. Mobile keeps the full-width tap target. NOTE: no apostrophes,
           quotes or angle brackets in this block - React escapes them server
           side and hydration of the raw-text style element then fails. */
        @media (min-width: 769px) {
          /* the search is the row's one flexible part: it gives before the
             wordmark or a nav link ever would (the img used to absorb a 30px
             overflow and shrink to 9px) */
          .ray-artist-select-wrap {
            flex: 0 1 clamp(210px, 24vw, 310px);
            width: clamp(210px, 24vw, 310px);
            min-width: 150px;
            margin-left: auto;
          }
          .ray-nav-links { flex: 0 0 auto; }
        }
        .ray-artist-select-btn {
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 9px;
          min-height: 40px;
          padding: 8px 14px;
          color: var(--color-fg);
          font-family: var(--font-sans), sans-serif;
          font-size: 12.5px;
          font-weight: 500;
          letter-spacing: 0.01em;
          cursor: pointer;
          /* NORTH STAR pill era: the finder is a full pill. The important
             beats the legacy 10px-radius important in globals because this
             block renders later in the document. Press = house scale. */
          border-radius: 999px !important;
          transition:
            background var(--duration-fast) var(--ease-signature),
            transform 120ms var(--ease-signature);
        }
        .ray-artist-select-btn:active { transform: scale(0.98); }
        .ray-nav-find-ico { flex: none; width: 15px; height: 15px; color: var(--color-text-muted); }
        .ray-nav-find-label {
          flex: 1 1 auto;
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          text-align: left;
          color: var(--color-text-secondary);
        }
        .ray-artist-dropdown-item {
          display: block;
          width: 100%;
          padding: 10px 16px;
          font-family: var(--font-sans), sans-serif;
          font-size: 12.5px;
          font-weight: 500;
          letter-spacing: 0.04em;
          color: var(--color-text-muted);
          text-decoration: none;
          border: none;
          background: transparent;
          text-align: left;
          cursor: pointer;
          transition: background var(--duration-fast) var(--ease-signature), color var(--duration-fast) var(--ease-signature);
          border-bottom: 1px solid var(--color-border);
        }
        .ray-artist-dropdown-item:last-child { border-bottom: none; }
        .ray-artist-dropdown-item:hover {
          background: var(--color-hover-item);
          color: var(--color-fg);
        }
        /* NOTE: keep this style block free of quotes and angle brackets.
           React HTML-escapes them in server-rendered style text, but the
           browser keeps the escaped entity literally inside a raw-text
           element - the text node then differs between server and client
           and hydration fails. */
        .ray-artist-dropdown-item[data-active=true] {
          color: var(--color-fg);
          background: var(--color-hover-item);
          font-weight: 500;
        }
        .ray-artist-count {
          font-size: 12.5px;
          font-weight: 500;
          color: var(--color-bg);
          background: var(--color-fg);
          border-radius: var(--r-pill, 999px);
          padding: 1px 7px;
          margin-left: 8px;
        }
        .ray-artist-dropdown-label {
          display: block;
          width: 100%;
          padding: 8px 16px 4px;
          font-family: var(--font-sans), sans-serif;
          font-size: 12.5px;
          font-weight: 400;
          /* north star: sentence case, untracked (matches the de-slop layer) */
          letter-spacing: 0;
          text-transform: none;
          color: var(--color-text-faint);
          border: none;
          border-bottom: 1px solid var(--color-border);
          background: transparent;
          text-align: left;
          cursor: pointer;
          transition: background var(--duration-fast) var(--ease-signature), color var(--duration-fast) var(--ease-signature);
        }
        .ray-artist-dropdown-label:hover,
        .ray-artist-dropdown-label:focus-visible {
          background: var(--color-hover-item);
          color: var(--color-fg);
        }
        .ray-artist-dropdown-filter {
          position: sticky;
          top: 0;
          z-index: 1;
          display: block;
          width: 100%;
          padding: 10px 16px;
          font-family: var(--font-sans), sans-serif;
          font-size: 12.5px;
          font-weight: 500;
          letter-spacing: 0.04em;
          color: var(--color-fg);
          background: var(--color-bg-elevated);
          border: none;
          border-bottom: 1px solid var(--color-border);
          outline: none;
        }
        .ray-artist-dropdown-filter::placeholder { color: var(--color-text-faint); }
        .ray-nav-burger { display: none; }
        .ray-nav-search { display: none; }
        @media (max-width: 768px) {
          .ray-artist-nav { top: 0; }
          /* the maker-only trigger gives way to a real menu button on phones */
          .ray-artist-select-wrap { display: none; }
          /* search + menu cluster on the right; the search carries the auto so
             the two sit side by side with the inner flex gap between them */
          .ray-nav-search {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            margin-left: auto;
            padding: 8px 8px;
            min-height: 44px;
            min-width: 44px;
            background: none;
            border: none;
            color: var(--color-fg);
            cursor: pointer;
          }
          .ray-nav-search svg { width: 21px; height: 21px; }
          .ray-nav-burger {
            display: inline-flex;
            align-items: center;
            gap: 7px;
            padding: 8px 12px;
            min-height: 44px;
            background: none;
            border: none;
            color: var(--color-fg);
            font-family: var(--font-sans), sans-serif;
            font-size: 14px;
            font-weight: 500;
            letter-spacing: 0;
            cursor: pointer;
          }
          .ray-nav-burger svg { width: 21px; height: 21px; }
        }
        /* Mobile maker finder — a full-screen sheet, portaled to body so it
           escapes the nav backdrop-filter. Large rows, a big search field,
           comfortable touch targets. NOTE: this block must stay free of
           quotes, apostrophes and angle brackets (raw-text hydration). */
        @keyframes rayScrimIn { from { opacity: 0; } to { opacity: 1; } }
        @keyframes raySheetIn { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: none; } }
        .ray-maker-scrim {
          position: fixed;
          inset: 0;
          z-index: 300;
          background: rgba(8, 9, 10, 0.6);
          -webkit-backdrop-filter: blur(6px);
          backdrop-filter: blur(6px);
          animation: rayScrimIn 160ms var(--ease-signature) both;
        }
        .ray-maker-sheet {
          position: fixed;
          inset: 0;
          z-index: 301;
          display: flex;
          flex-direction: column;
          background: var(--color-bg);
          animation: raySheetIn 240ms var(--ease-signature) both;
        }
        .ray-maker-sheet-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 14px 18px calc(14px);
          padding-top: calc(14px + env(safe-area-inset-top, 0px));
          border-bottom: 1px solid var(--color-border);
          flex: none;
        }
        .ray-maker-sheet-title {
          font-family: var(--font-sans), sans-serif;
          font-size: 17px;
          font-weight: 500;
          letter-spacing: -0.01em;
          color: var(--color-fg);
        }
        .ray-maker-sheet-close {
          border: none;
          background: none;
          color: var(--color-fg);
          font-family: var(--font-sans), sans-serif;
          font-size: 16px;
          font-weight: 500;
          padding: 8px 4px;
          margin: -8px -4px;
          min-height: 44px;
          min-width: 44px;
          cursor: pointer;
        }
        .ray-maker-sheet .ray-artist-dropdown-filter {
          position: static;
          flex: none;
          font-size: 16px;
          padding: 15px 18px;
          letter-spacing: 0;
        }
        .ray-maker-sheet-list {
          flex: 1;
          overflow-y: auto;
          -webkit-overflow-scrolling: touch;
          overscroll-behavior: contain;
          padding-bottom: env(safe-area-inset-bottom, 0px);
        }
        .ray-maker-sheet .ray-artist-dropdown-item {
          font-size: 15px;
          padding: 15px 20px;
          min-height: 54px;
          letter-spacing: 0;
        }
        .ray-maker-sheet .ray-artist-dropdown-label {
          position: sticky;
          top: 0;
          z-index: 1;
          font-size: 11.5px;
          padding: 14px 20px 8px;
          letter-spacing: 0.02em;
          background: var(--color-bg);
        }
        .ray-maker-sheet .ray-artist-count {
          font-size: 13.5px;
          padding: 2px 9px;
        }
        .ray-maker-sheet-nav {
          display: flex;
          flex-direction: column;
          border-bottom: 1px solid var(--color-border);
          padding: 4px 0 6px;
        }
        .ray-maker-navitem {
          display: flex;
          align-items: center;
          gap: 13px;
          width: 100%;
          text-align: left;
          padding: 15px 20px;
          min-height: 54px;
          border: none;
          background: transparent;
          cursor: pointer;
          text-decoration: none;
          font-family: var(--font-sans), sans-serif;
          font-size: 17px;
          font-weight: 500;
          letter-spacing: -0.01em;
          color: var(--color-fg);
        }
        .ray-maker-navitem[data-active=true] { color: var(--color-fg); }
        .ray-navitem-mark { display: inline-flex; flex: none; opacity: 0.85; }
        .ray-navitem-mark svg { width: 19px; height: 19px; }
        .ray-maker-sheet-sub {
          padding: 18px 20px 4px;
          font-family: var(--font-sans), sans-serif;
          font-size: 13px;
          font-weight: 400;
          letter-spacing: 0;
          color: var(--color-text-muted);
        }
      `}</style>

      <div className="ray-artist-nav-inner rail">
        <a href={homePath} onClick={e => linkNav(e, homePath)} className="ray-wordmark" aria-label="lectr — home">
          {/* the script mark stands alone — the mark IS the name; its upward tilt is intentional */}
          <img className={`ray-mark-r${lit ? ' lectr-on' : ''}`} src="/brand/lectr-ink-nav.png" alt="lectr" />
        </a>

        {/* Desktop quick links — one click to each room; the dropdown stays
            the artist index. Hidden on mobile where the dropdown covers all. */}
        <nav className="ray-nav-links" aria-label="Sections">
          {/* real links (open-in-new-tab, AT link list, aria-current); a plain
              click still routes client-side */}
          <a href={homePath} className="ray-nav-link" data-active={activeSlug === null} aria-current={activeSlug === null ? 'page' : undefined} onClick={e => linkNav(e, homePath)}>{NAV_ICONS.overview}Overview</a>
          <a href="/value" className="ray-nav-link ray-nav-link-value" data-active={activeSlug === 'value'} aria-current={activeSlug === 'value' ? 'page' : undefined} onClick={e => linkNav(e, '/value')}>{NAV_ICONS.value}Value</a>
          <a href={makersPath} className="ray-nav-link" data-active={activeSlug === 'artists'} aria-current={activeSlug === 'artists' ? 'page' : undefined} onClick={e => linkNav(e, makersPath)}>{NAV_ICONS.makers}Makers</a>
          <a href="/analytics" className="ray-nav-link" data-active={activeSlug === 'analytics'} aria-current={activeSlug === 'analytics' ? 'page' : undefined} onClick={e => linkNav(e, '/analytics')}>{NAV_ICONS.analytics}Analytics</a>
          <a href="/blog" className="ray-nav-link" data-active={activeSlug === 'blog'} aria-current={activeSlug === 'blog' ? 'page' : undefined} onClick={e => linkNav(e, '/blog')}>{NAV_ICONS.blog}Blog</a>
          {/* My profile for everyone; signed out, Sign in rides beside it */}
          <a href="/profile" className="ray-nav-link" data-active={activeSlug === 'saved'} aria-current={activeSlug === 'saved' ? 'page' : undefined} onClick={e => linkNav(e, '/profile')} title={user?.email || undefined}>
            {NAV_ICONS.profile}My profile{savedCount > 0 && <b className="ray-nav-count" aria-label={`${savedCount} saved`}>{savedCount}</b>}
            {unseenAlerts > 0 && (
              // ink marker: "something new happened" is a verb — the lamp
              // law keeps green for the market's up-read only
              <span style={{
                display: 'inline-block', width: 5, height: 5, borderRadius: '50%',
                background: 'var(--color-fg)', marginLeft: 6, verticalAlign: '2px',
              }}><span className="sr-only">, {unseenAlerts} new matches</span></span>
            )}
          </a>
          {authEnabled && !user && (
            <button className="ray-nav-link" onClick={openLogin} aria-haspopup="dialog">{NAV_ICONS.signin}Sign in</button>
          )}
        </nav>


        {/* ONE search on desktop — the pill IS the search (opens the CommandK
            palette, which browses the full roster by market when empty and
            searches the archive when typed). The old separate "Search ⌘K"
            hint button did the exact same thing; folded into this pill's ⌘K
            badge so there's a single, unambiguous affordance. */}
        <div className="ray-artist-select-wrap">
        <button
          className="ray-artist-select-btn glass glass-pill glass-quiet"
          onClick={() => window.dispatchEvent(new Event(OPEN_CK_EVENT))}
          aria-haspopup="dialog"
        >
          {/* (Nov 30) the field says what the palette searches — it read
              "Find a maker" while the home card said "Search 1,264,352 lots"
              for the same palette */}
          <svg className="ray-nav-find-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="M21 21l-4.35-4.35" />
          </svg>
          <span className="ray-nav-find-label">Search lots, makers, references</span>
          <kbd className="ray-nav-kbd" aria-hidden="true">&#8984;K</kbd>
        </button>
        </div>

        {/* Mobile-only search — icon that opens the same CommandK palette as the
            desktop pill and ⌘K. Sits just left of the menu button; the two
            cluster on the right (this one carries the margin-left:auto). */}
        <button
          className="ray-nav-search"
          aria-label="Search lots, makers, references"
          aria-haspopup="dialog"
          onClick={() => window.dispatchEvent(new Event(OPEN_CK_EVENT))}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="M21 21l-4.35-4.35" />
          </svg>
        </button>

        {/* Mobile-only menu button — opens the full-screen nav sheet (sections
            + maker finder). Desktop uses the links + Find a maker above. */}
        <button
          className="ray-nav-burger"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(o => !o)}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
          <span>Menu</span>
        </button>
      </div>

    </div>
      {/* the skip link's landing (layout.tsx "Skip to content"): just past the
          bar, so Tab after skipping starts on the page, not the nav again.
          scroll-margin keeps the sticky bar from covering where it lands. */}
      <div id="content" tabIndex={-1} style={{ outline: 'none', scrollMarginTop: 80 }} />

      {/* The mobile bottom tab bar was retired — the hamburger sheet now
          carries every section, so the bar was redundant chrome. */}

      {open && isMobile && typeof document !== 'undefined' && createPortal(
        <div className="ray-maker-scrim" onClick={() => setOpen(false)} role="presentation">
          <div
            ref={sheetRef}
            className="ray-maker-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
            onClick={e => e.stopPropagation()}
          >
            <div className="ray-maker-sheet-head">
              <span className="ray-maker-sheet-title">Menu</span>
              <button className="ray-maker-sheet-close" onClick={() => setOpen(false)}>Done</button>
            </div>
            <div className="ray-maker-sheet-list" ref={dropdownRef}>
              <nav className="ray-maker-sheet-nav" aria-label="Sections">
                {sections.map(s => (
                  <a
                    key={s.path}
                    href={s.path}
                    className="ray-maker-navitem"
                    data-active={s.active ? 'true' : 'false'}
                    aria-current={s.active ? 'page' : undefined}
                    onClick={e => linkNav(e, s.path)}
                  >
                    <span className="ray-navitem-mark" aria-hidden>{s.icon}</span>
                    {s.label}
                    {s.path === '/profile' && unseenAlerts > 0 && (
                      <span style={{
                        display: 'inline-block', width: 5, height: 5, borderRadius: '50%',
                        background: 'var(--color-fg)', marginLeft: 7, verticalAlign: '2px',
                      }}><span className="sr-only">, {unseenAlerts} new matches</span></span>
                    )}
                  </a>
                ))}
                {authEnabled && !user && (
                  /* signed-out only — for signed-in users the account (and
                     sign-out) lives on My profile, not in the menu */
                  <button
                    className="ray-maker-navitem"
                    onClick={() => { openLogin(); setOpen(false); }}
                  >
                    <span className="ray-navitem-mark" aria-hidden>{NAV_ICONS.signin}</span>
                    Sign in
                  </button>
                )}
              </nav>
              <div className="ray-maker-sheet-sub">Find a maker</div>
              {filterInput}
              {/* the full ~38-row roster only unrolls once the user TYPES —
                  the resting sheet stays two screens shorter. Empty state:
                  the five busiest makers by live lots, then the full index. */}
              {query.trim() ? groupList : (
                <>
                  {topMakers.map(a => (
                    <button
                      key={a.slug}
                                className="ray-artist-dropdown-item"
                      data-active={activeSlug === a.slug ? 'true' : 'false'}
                      onClick={() => navigate(makerHref(a.slug))}
                      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
                    >
                      <span>{a.label}</span>
                      <span className="ray-artist-count">{upcomingCounts[a.slug]}</span>
                    </button>
                  ))}
                  {/* the disclosure — unrolls the full grouped roster IN the
                      sheet; the down Flick flips while it is open */}
                  <button
                            className="ray-artist-dropdown-item"
                    aria-expanded={showAll}
                    onClick={() => setShowAll(s => !s)}
                    style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 500, color: 'var(--color-fg)' }}
                  >
                    All makers{' '}
                    <Flick
                      size={11}
                      style={{
                        marginLeft: 0,
                        transform: showAll ? 'scaleY(-1) rotate(180deg)' : 'scaleY(-1)',
                        transition: 'transform var(--duration-fast) var(--ease-signature)',
                      }}
                    />
                  </button>
                  {showAll && groupList}
                  <button
                            className="ray-artist-dropdown-item"
                    onClick={() => navigate('/makers')}
                    style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 500, color: 'var(--color-fg)' }}
                  >
                    Browse all makers <Flick size={11} style={{ marginLeft: 0 }} />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      <CommandK upcomingCounts={upcomingCounts} savedCount={savedCount} />
    </>
  );
}
