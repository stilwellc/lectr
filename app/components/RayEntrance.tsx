'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * The crawl delivers — Ray's loading + arrival choreography.
 *
 * RayLoading: one 1px wine hairline (~120px) in the content column,
 * looping scaleX 0.2 -> 1 origin-left over 1.2s. Reduced motion:
 * static full line + the mono label.
 *
 * RayEntrance: on resolve, elements marked .ray-enter (sections,
 * 90ms stagger via --enter-delay) and .ray-enter-card (grid cards,
 * min(index, 8) * 60ms) rise 16px/12px + fade over 600ms — pure CSS,
 * triggered by flipping ONE data-ray-ready attribute. Gated on
 * useRayData module cache via the animate prop: revisits render
 * instantly (attribute never armed, so late-mounted Show More
 * batches also appear instantly). Final state is transform: none,
 * which releases the containing block for fixed-position modals.
 *
 * NOTE: keep the style blocks free of quotes, apostrophes and angle
 * brackets — React escapes them server-side and hydration of
 * raw-text elements then fails.
 */

const entranceCss = `
  [data-ray-animate] .ray-enter {
    opacity: 0;
    transform: translateY(16px);
  }
  [data-ray-animate] .ray-enter-card {
    opacity: 0;
    transform: translateY(12px);
  }
  [data-ray-animate][data-ray-ready=true] .ray-enter,
  [data-ray-animate][data-ray-ready=true] .ray-enter-card {
    opacity: 1;
    transform: none;
    transition:
      opacity 600ms var(--ease-signature) var(--enter-delay, 0ms),
      transform 600ms var(--ease-signature) var(--enter-delay, 0ms);
  }
`;

export default function RayEntrance({
  animate,
  children,
}: {
  animate: boolean;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Armed AFTER mount, never during the first render: the initializer used
  // to read matchMedia synchronously, so SSG HTML (no window → attribute
  // absent) hydrated against a client first render with
  // data-ray-animate="true" — a prop mismatch on every prerendered page.
  // useLayoutEffect re-renders before first paint, so the hidden pre-state
  // still lands before the double-rAF flip and the choreography is unchanged;
  // cached revisits and reduced motion stay un-armed (instant render).
  const [armed, setArmed] = useState(false);
  useLayoutEffect(() => {
    if (animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setArmed(true);
    }
    // decided once at mount, like the initializer it replaces
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!armed) return;
    const el = ref.current;
    if (!el) return;
    let r2 = 0;
    // Double rAF: the hidden pre-state must paint before the flip.
    const r1 = requestAnimationFrame(() => {
      r2 = requestAnimationFrame(() => el.setAttribute('data-ray-ready', 'true'));
    });
    return () => {
      cancelAnimationFrame(r1);
      if (r2) cancelAnimationFrame(r2);
    };
  }, [armed]);

  return (
    <div ref={ref} data-ray-animate={armed ? 'true' : undefined}>
      <style>{entranceCss}</style>
      {children}
    </div>
  );
}

/**
 * RayLoading — the shared loading face, in the system's own skeleton
 * (lectr-system .lx-skel: the ink's tint, one slow shimmer; reduced motion:
 * still blocks). A page with a first screen of its own draws its own
 * skeleton from its own classes (the home briefing, ValueSkeleton, the lot
 * page, the desk); this is the face for everything that loads BELOW or
 * INSIDE a page, and the fallback for a page without one:
 *
 *   shape="page"  a title, a line, a stat strip and a list — a whole page
 *                 still to come (fills the first viewport, so the footer
 *                 never paints on screen and then jumps away)
 *   shape="list"  rows of a lot list: a plate, two lines, a figure
 *   shape="band"  one section still to come: its heading and a stat strip
 *
 * ONE root element (a first-paint island hides exactly its next sibling).
 */
export function RayLoading({ shape = 'page', rows }: { shape?: 'page' | 'list' | 'band'; rows?: number }) {
  const n = rows ?? (shape === 'page' ? 6 : 5);
  const stats = (
    <div className="lx-load-stats" aria-hidden="true">
      {[0, 1, 2, 3].map(i => (
        <span key={i}>
          <span className="lx-skel lx-skel-line" style={{ width: '58%', height: 11, marginTop: 0 }} />
          <span className="lx-skel lx-skel-line" style={{ width: '40%', height: 24, marginTop: 10 }} />
        </span>
      ))}
    </div>
  );
  const list = (
    <div className="lx-load-list" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="lx-load-row">
          <span className="lx-skel lx-load-plate" />
          <span className="lx-load-lines">
            <span className="lx-skel lx-skel-line" style={{ width: `${66 - (i % 3) * 12}%`, height: 13, marginTop: 0 }} />
            <span className="lx-skel lx-skel-line" style={{ width: `${38 - (i % 2) * 8}%`, height: 11, marginTop: 9 }} />
          </span>
          <span className="lx-skel lx-skel-line lx-load-fig" />
        </div>
      ))}
    </div>
  );
  return (
    <div className={`ray-loading lx-load${shape === 'page' ? ' rail' : ''}`} data-shape={shape} role="status" aria-label="Loading">
      {/* styles live in globals.css (the R4 block) — raw-text style blocks
          with quotes or apostrophes break hydration */}
      {shape !== 'list' && (
        <div className="lx-load-head" aria-hidden="true">
          <span className="lx-skel lx-load-title" />
          {shape === 'page' && <span className="lx-skel lx-skel-line" style={{ width: 'min(340px, 78%)', height: 13, marginTop: 14 }} />}
        </div>
      )}
      {shape !== 'list' && stats}
      {shape !== 'band' && list}
    </div>
  );
}
