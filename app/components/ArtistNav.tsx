'use client';

import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useRouter, usePathname } from 'next/navigation';
import { MARKETS, ARTIST_LABEL } from '../constants';
import { readTrail, type LotTrail } from '../lib/lot-trail';
import { makerHref } from '../lib/entity/retired';
import { useMarket, MARKET_PATH } from '../lib/market';
import CommandK, { OPEN_CK_EVENT } from './CommandK';
import { useDialogFocus } from './useDialogFocus';
import { useAuth } from '../lib/account';
import { useUnseenAlertCount } from '../lib/alerts';
import { useTheme } from './ThemeProvider';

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
  record: <NavMark d={<>
    <path d="M6.5 4.5h11v15l-2.75-1.8L12 19.5l-2.75-1.8L6.5 19.5Z" />
    <path d="M9.5 9h5M9.5 12.4h5" />
  </>} />,
  about: <NavMark d={<>
    <circle cx="12" cy="12" r="7.5" />
    <path d="M12 11.2v4.6" />
    <circle cx="12" cy="8.3" r="0.9" fill="currentColor" stroke="none" />
  </>} />,
  search: <NavMark d={<>
    <circle cx="11" cy="11" r="6.5" />
    <path d="M20 20l-4.2-4.2" />
  </>} />,
  home: <NavMark d={<>
    <path d="M4.5 11.2 12 4.8l7.5 6.4" />
    <path d="M6.5 10v8.5h11V10" />
  </>} />,
  // the maker's nib (the phone tab: the signature mark is too slight at 23px)
  nib: <NavMark d={<>
    <path d="M12 4 17.2 11.4 12 20 6.8 11.4Z" />
    <path d="M12 12.6V20" />
    <circle cx="12" cy="10.9" r="1.5" />
  </>} />,
  more: <NavMark d={<>
    <circle cx="5.5" cy="12" r="1.3" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" />
    <circle cx="18.5" cy="12" r="1.3" fill="currentColor" stroke="none" />
  </>} />,
  signin: <NavMark d={<>
    <path d="M13 5.5h4.4a1.6 1.6 0 0 1 1.6 1.6v9.8a1.6 1.6 0 0 1-1.6 1.6H13" />
    <path d="M4.5 12h9M10 8.5l3.5 3.5L10 15.5" />
  </>} />,
};

/* ── NAV AWARENESS (Nov 30) ──────────────────────────────────────────────────
   A deep page (a lot, a maker, a reference, a note) knows where it sits: the
   tab bar keeps its room lit, and the phone's top bar shows "‹ <parent>" in
   place of the mark. A lot's parent is the list it was opened from (the trail,
   app/lib/lot-trail) when there is one. */
type Room = 'home' | 'value' | 'makers' | 'desk' | 'more' | null;
/** which room an address belongs to */
function roomOfHref(href: string): Room {
  const p = href.split(/[?#]/)[0];
  if (p === '/value' || p.startsWith('/value/')) return 'value';
  if (p === '/profile' || p.startsWith('/profile/')) return 'desk';
  if (/^\/(makers|player|p|e|entity|ref)(\/|$)/.test(p)) return 'makers';
  if (/^\/(analytics|sub|receipts|blog|about)(\/|$)/.test(p)) return 'more';
  return 'home';
}
const pagePart = (href: string) => href.split('#')[0].replace(/\/$/, '') || '/';
/** the page before this one in this tab (module memory: the nav re-mounts per page) */
let navCur: string | null = null;
let navPrev: string | null = null;
/** the page the More sheet is open on (null = closed) */
let moreSheetOn: string | null = null;
/** the address's hash as the page arrived (read when this module loads, before
 *  any page effect can rewrite the URL): `/#more` opens the phone's More sheet */
let bootHash: string | null = typeof window !== 'undefined' ? window.location.hash : null;
function lotIdFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  const m = /^\/lot\/([^/]+)\/?$/.exec(window.location.pathname);
  try {
    if (m) return decodeURIComponent(m[1]);
    return new URLSearchParams(window.location.search).get('id');
  } catch { return null; }
}

export default function ArtistNav({ activeSlug, savedCount = 0, upcomingCounts = {} }: { activeSlug: string | null; savedCount?: number; upcomingCounts?: Record<string, number>; lastCrawl?: string }) {
  // the phone's "More" sheet (Analytics, the record, the blog, how it works, the markets)
  const [open, setOpenState] = useState(false);
  // (the nav re-mounts when a page swaps its loading shell for its content:
  // an open sheet survives that in module memory)
  const setOpen = (v: boolean | ((o: boolean) => boolean)) => setOpenState(o => {
    const next = typeof v === 'function' ? v(o) : v;
    moreSheetOn = next && typeof window !== 'undefined' ? window.location.pathname : null;
    return next;
  });
  const [lit, setLit] = useState(false);
  const { authEnabled, user, openLogin } = useAuth();
  const unseenAlerts = useUnseenAlertCount();
  const { theme, toggleTheme } = useTheme();
  const [isMobile, setIsMobile] = useState(false);
  const router = useRouter();
  const pathname = usePathname() || '';
  const { market } = useMarket();
  // the list a lot was opened from — read after mount (session storage)
  const [trail, setTrail] = useState<LotTrail | null>(null);
  useEffect(() => {
    // (a lot's two addresses, /lot?id=<id> and /lot/<id>, are one page)
    const lotHere = /^\/lot(\/|$)/.test(window.location.pathname) ? lotIdFromLocation() : null;
    const here = lotHere ? `/lot/${lotHere}` : `${window.location.pathname}${window.location.search}`;
    if (here !== navCur) { navPrev = navCur; navCur = here; }
    if (!/^\/lot(\/|$)/.test(pathname)) { setTrail(null); return; }
    const t = readTrail();
    const id = lotIdFromLocation();
    setTrail(t && id && t.ids.includes(id) ? t : null);
  }, [pathname]);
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

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 768px)');
    const on = () => setIsMobile(mq.matches);
    on();
    // a link can open the sheet on a phone: /#more (once: the hash has then
    // done its job, so a reload or a Back does not reopen the sheet)
    const openFromHash = () => {
      if (!mq.matches || (window.location.hash !== '#more' && bootHash !== '#more')) return;
      bootHash = null;
      setOpen(true);
      if (window.location.hash === '#more') {
        try { window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}`); } catch { /* ignore */ }
      }
    };
    openFromHash();
    bootHash = null;
    if (mq.matches && moreSheetOn === window.location.pathname) setOpenState(true); else moreSheetOn = null;
    mq.addEventListener('change', on);
    window.addEventListener('hashchange', openFromHash);
    return () => { mq.removeEventListener('change', on); window.removeEventListener('hashchange', openFromHash); };
  }, []);

  // PHONE: the top bar steps out of the way while the reader scrolls down and
  // returns on the first scroll up (the tab bar at the bottom never moves).
  // The state is one attribute on <html> (data-lx-nav=hidden): the bar slides
  // by transform, and --lx-top (globals) drops to 0 so every bar that sticks
  // under the nav follows it. Never hidden near the top or under a sheet.
  useEffect(() => {
    const root = document.documentElement;
    if (!isMobile) { delete root.dataset.lxNav; return; }
    let last = window.scrollY;
    let hidden = false;
    let raf = 0;
    const apply = (h: boolean) => {
      if (h === hidden) return;
      hidden = h;
      if (h) root.dataset.lxNav = 'hidden'; else delete root.dataset.lxNav;
    };
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const y = window.scrollY;
        const d = y - last;
        if (y < 72) apply(false);
        else if (d > 6) apply(true);
        else if (d < -6) apply(false);
        if (Math.abs(d) > 6) last = y;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (raf) cancelAnimationFrame(raf);
      delete root.dataset.lxNav;
    };
  }, [isMobile]);

  // Lock the page behind the sheet so the body doesn't scroll under it.
  useEffect(() => {
    if (!(open && isMobile)) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [open, isMobile]);

  // the sheet keeps Tab inside itself and hands focus back to its opener on
  // close; Escape or the scrim dismiss it
  const sheetRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(open && isMobile, sheetRef, { initial: 'container' });
  useEffect(() => {
    if (!open) return;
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
  const openSearch = () => window.dispatchEvent(new Event(OPEN_CK_EVENT));

  // Makers opens where the reader left it: bare /makers is the all-market
  // roster (its links get shared), so the nav carries the market in the path.
  const makersPath = market === 'all' ? '/makers' : `/makers/m/${market}`;

  // WHERE THIS PAGE SITS. `parent` = the page one level up (deep pages only).
  const makerSlug = activeSlug && activeSlug in ARTIST_LABEL ? activeSlug : null;
  const onLot = /^\/lot(\/|$)/.test(pathname);
  const onMakerPage = /^\/makers\/(?!m\/)[^/]+/.test(pathname);
  const onName = onMakerPage || /^\/(player|p|e|entity)(\/|$)/.test(pathname);
  let parent: { label: string; href: string } | null = null;
  if (onLot) {
    parent = trail ? { label: trail.label, href: trail.href }
      : makerSlug ? { label: ARTIST_LABEL[makerSlug], href: makerHref(makerSlug) }
      : { label: 'Home', href: homePath };
  } else if (onName) parent = { label: 'Makers', href: makersPath };
  else if (/^\/ref\/[^/]+/.test(pathname)) parent = makerSlug ? { label: ARTIST_LABEL[makerSlug], href: makerHref(makerSlug) } : { label: 'Makers', href: makersPath };
  // a sub-market sits under the sub-market directory (its own breadcrumb says so), not under Home
  else if (/^\/sub\/[^/]+/.test(pathname)) parent = { label: 'Sub-markets', href: '/sub' };
  else if (/^\/blog\/[^/]+/.test(pathname)) parent = { label: 'Blog', href: '/blog' };
  const room: Room = activeSlug === null ? 'home'
    : activeSlug === 'value' ? 'value'
    : activeSlug === 'artists' ? 'makers'
    : activeSlug === 'saved' ? 'desk'
    : parent ? roomOfHref(parent.href)
    // an index with no parent (/ref, /player) still belongs to its room; anything else (404) to none
    : /^\/(makers|player|p|e|entity|ref)(\/|$)/.test(pathname) ? 'makers'
    : null;
  const isHome = room === 'home';
  const isValue = room === 'value';
  const isMakers = room === 'makers';
  const isDesk = room === 'desk';
  const moreActive = activeSlug === 'analytics' || activeSlug === 'blog' || activeSlug === 'about' || activeSlug === 'receipts';
  /** up one level: a real Back when the parent is the page we came from (the
   *  list returns to the same row, filters intact), else a plain visit */
  function goUp(e: React.MouseEvent<HTMLAnchorElement>) {
    if (!parent || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    // (a search trail reopens the palette on its term: that is a visit, not a Back)
    if (!parent.href.includes('#search') && navPrev && pagePart(navPrev) === pagePart(parent.href) && window.history.length > 1) window.history.back();
    else navigate(parent.href);
  }

  // THE PHONE'S TAB BAR — the four rooms a collector lives in, and search
  const tabs: { key: string; label: string; path: string; active: boolean; icon: React.ReactNode }[] = [
    { key: 'home', label: 'Home', path: homePath, active: isHome, icon: NAV_ICONS.home },
    { key: 'value', label: 'Value', path: '/value', active: isValue, icon: NAV_ICONS.value },
    { key: 'makers', label: 'Makers', path: makersPath, active: isMakers, icon: NAV_ICONS.nib },
    { key: 'desk', label: 'Desk', path: '/profile', active: isDesk, icon: NAV_ICONS.profile },
  ];
  // everything else lives in the More sheet
  const more: { label: string; hint: string; path: string; active: boolean; icon: React.ReactNode }[] = [
    { label: 'Analytics', hint: 'The market, measured', path: '/analytics', active: activeSlug === 'analytics', icon: NAV_ICONS.analytics },
    { label: 'The record', hint: 'How the flagged lots closed', path: '/receipts', active: activeSlug === 'receipts', icon: NAV_ICONS.record },
    { label: 'Blog', hint: 'Notes from the desk', path: '/blog', active: activeSlug === 'blog', icon: NAV_ICONS.blog },
    { label: 'How lectr works', hint: 'The engine, in plain words', path: '/about', active: activeSlug === 'about', icon: NAV_ICONS.about },
  ];
  const initial = (user?.email || '').trim().charAt(0).toUpperCase();

  return (
    <>
    <div className="ray-artist-nav" data-lx-shell>
      <div className="ray-artist-nav-inner rail">
        {/* PHONE, deep page: the way back up, named, in place of the mark */}
        {parent && (
          <a href={parent.href} onClick={goUp} className="lx-navback" aria-label={`Back to ${parent.label}`}>
            <svg width="9" height="16" viewBox="0 0 9 16" fill="none" aria-hidden="true">
              <path d="M7.5 1.5 1.5 8l6 6.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>{parent.label}</span>
          </a>
        )}
        <a href={homePath} onClick={e => linkNav(e, homePath)} className="ray-wordmark" data-deep={parent ? 'true' : undefined} aria-label="lectr — home">
          {/* the script mark stands alone — the mark IS the name; its upward tilt is intentional */}
          <img className={`ray-mark-r${lit ? ' lectr-on' : ''}`} src="/brand/lectr-ink-nav.png" alt="lectr" width={249} height={160} decoding="async" />
        </a>

        {/* DESKTOP: the rooms as plain words (real links: open-in-new-tab, the
            AT link list, aria-current; a plain click routes client-side) */}
        <nav className="ray-nav-links" aria-label="Sections">
          <a href={homePath} className="ray-nav-link" data-active={isHome} aria-current={isHome ? 'page' : undefined} onClick={e => linkNav(e, homePath)}>Home</a>
          <a href="/value" className="ray-nav-link ray-nav-link-value" data-active={isValue} aria-current={isValue ? 'page' : undefined} onClick={e => linkNav(e, '/value')}>Value</a>
          <a href={makersPath} className="ray-nav-link" data-active={isMakers} aria-current={isMakers ? 'page' : undefined} onClick={e => linkNav(e, makersPath)}>Makers</a>
          <a href="/analytics" className="ray-nav-link" data-active={activeSlug === 'analytics'} aria-current={activeSlug === 'analytics' ? 'page' : undefined} onClick={e => linkNav(e, '/analytics')}>Analytics</a>
          <a href="/receipts" className="ray-nav-link" data-active={activeSlug === 'receipts'} aria-current={activeSlug === 'receipts' ? 'page' : undefined} onClick={e => linkNav(e, '/receipts')}>Record</a>
          <a href="/blog" className="ray-nav-link" data-active={activeSlug === 'blog'} aria-current={activeSlug === 'blog' ? 'page' : undefined} onClick={e => linkNav(e, '/blog')}>Blog</a>
        </nav>

        {/* ONE search on desktop — the field IS the search (opens the palette:
            live lots, makers and players, references, the sold archive) */}
        <div className="ray-artist-select-wrap">
          <button
            className="ray-artist-select-btn"
            onClick={openSearch}
            aria-haspopup="dialog"
          >
            <svg className="ray-nav-find-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="M21 21l-4.35-4.35" />
            </svg>
            <span className="ray-nav-find-label">Search lots, makers, references</span>
            <kbd className="ray-nav-kbd" aria-hidden="true">&#8984;K</kbd>
          </button>
        </div>

        {/* the reader's own corner: the desk (for everyone — signed
            out it is the quick start, the picks and this device's saves), then
            the one ink pill: Sign in. Signed in, the pill is the account disc. */}
        <div className="ray-nav-me">
          <a href="/profile" className="ray-nav-link ray-nav-desk" data-active={isDesk} aria-current={isDesk ? 'page' : undefined} onClick={e => linkNav(e, '/profile')} title={user?.email || undefined}>
            Desk{savedCount > 0 && <b className="ray-nav-count" aria-label={`watching ${savedCount}`}>{savedCount}</b>}
            {unseenAlerts > 0 && (
              // ink marker: "something new happened" — green stays the market's up-read
              <span className="ray-nav-dot"><span className="sr-only">, {unseenAlerts} new matches</span></span>
            )}
          </a>
          {/* PHONE: the way to everything that is not a tab */}
          <button
            type="button"
            className="ray-nav-more"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-label="More"
            data-active={moreActive || undefined}
            onClick={() => setOpen(o => !o)}
          >
            {NAV_ICONS.more}
          </button>
          {authEnabled && !user && (
            <button type="button" className="ray-nav-signin" onClick={openLogin} aria-haspopup="dialog">Sign in</button>
          )}
          {user && (
            <a href="/profile" className="ray-nav-avatar" onClick={e => linkNav(e, '/profile')} aria-label="Your desk" title={user.email || undefined}>
              {initial || NAV_ICONS.profile}
            </a>
          )}
        </div>
      </div>
    </div>
      {/* the skip link's landing (layout.tsx "Skip to content"): just past the
          bar, so Tab after skipping starts on the page, not the nav again.
          scroll-margin keeps the sticky bar from covering where it lands. */}
      <div id="content" tabIndex={-1} style={{ outline: 'none', scrollMarginTop: 80 }} />

      {/* THE PHONE'S TAB BAR (Nov 30): fixed to the bottom edge, opaque, safe-
          area aware. Four rooms and search; the active room is ink. Hidden at
          desktop widths in CSS (globals: the shell block). */}
      <nav className="lx-tabbar" aria-label="Primary">
        {tabs.map(t => (
          <a
            key={t.key}
            href={t.path}
            className="lx-tabbar-tab"
            data-active={t.active || undefined}
            aria-current={t.active ? 'page' : undefined}
            onClick={e => linkNav(e, t.path)}
          >
            <span className="lx-tabbar-ico" aria-hidden>
              {t.icon}
              {t.key === 'desk' && unseenAlerts > 0 && <i className="lx-tabbar-dot" />}
            </span>
            <span className="lx-tabbar-label">{t.label}</span>
            {t.key === 'desk' && unseenAlerts > 0 && <span className="sr-only">, {unseenAlerts} new matches</span>}
          </a>
        ))}
        <button type="button" className="lx-tabbar-tab" aria-haspopup="dialog" onClick={openSearch}>
          <span className="lx-tabbar-ico" aria-hidden>{NAV_ICONS.search}</span>
          <span className="lx-tabbar-label">Search</span>
        </button>
      </nav>

      {open && isMobile && typeof document !== 'undefined' && createPortal(
        <div className="ray-maker-scrim" onClick={() => setOpen(false)} role="presentation">
          <div
            ref={sheetRef}
            className="ray-maker-sheet lx-moresheet"
            role="dialog"
            aria-modal="true"
            aria-label="More"
            tabIndex={-1}
            onClick={e => e.stopPropagation()}
          >
            <div className="lx-sheet-grip" aria-hidden="true" />
            <div className="lx-moresheet-head">
              <span className="lx-moresheet-title">More</span>
              <button type="button" className="lx-sheet-close" onClick={() => setOpen(false)} aria-label="Close">
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                  <path d="M2.5 2.5l9 9M11.5 2.5l-9 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </button>
            </div>
            <div className="lx-moresheet-body">
              <nav className="lx-moresheet-list" aria-label="More sections">
                {more.map(s => (
                  <a
                    key={s.path}
                    href={s.path}
                    className="lx-moresheet-row"
                    data-active={s.active || undefined}
                    aria-current={s.active ? 'page' : undefined}
                    onClick={e => linkNav(e, s.path)}
                  >
                    <span className="lx-moresheet-ico" aria-hidden>{s.icon}</span>
                    <span className="lx-moresheet-text">
                      <b>{s.label}</b>
                      <i>{s.hint}</i>
                    </span>
                    <svg className="lx-moresheet-chev" width="8" height="14" viewBox="0 0 8 14" fill="none" aria-hidden="true">
                      <path d="M1.5 1.5 6.5 7l-5 5.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </a>
                ))}
              </nav>
              <span className="lx-kicker lx-moresheet-k" id="lx-moresheet-markets">Markets</span>
              <div className="lx-moresheet-markets" role="group" aria-labelledby="lx-moresheet-markets">
                {MARKETS.filter(m => m.live).map(m => (
                  <a
                    key={m.key}
                    href={MARKET_PATH[m.key]}
                    className="lx-chip"
                    aria-current={isHome && market === m.key ? 'page' : undefined}
                    data-on={isHome && market === m.key ? 'true' : undefined}
                    onClick={e => linkNav(e, MARKET_PATH[m.key])}
                  >
                    {m.short}
                  </a>
                ))}
              </div>
              {/* the theme: the reader's choice, kept on this device */}
              <span className="lx-kicker lx-moresheet-k" id="lx-moresheet-theme">Appearance</span>
              <div className="lx-moresheet-markets" role="radiogroup" aria-labelledby="lx-moresheet-theme">
                {(['light', 'dark'] as const).map(t => (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={theme === t}
                    className="lx-chip"
                    onClick={() => { if (theme !== t) toggleTheme(); }}
                  >
                    {t === 'light' ? 'Light' : 'Dark'}
                  </button>
                ))}
              </div>
              {authEnabled && !user && (
                <button type="button" className="lx-pill lx-pill--ink lx-moresheet-signin" onClick={() => { openLogin(); setOpen(false); }}>
                  Sign in
                </button>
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
