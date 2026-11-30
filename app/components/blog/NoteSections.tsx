'use client';

import { useEffect, useState, type ReactNode } from 'react';

/** The prose of a note, section by section. On a desk every section is open
 *  and the headings are plain headings (the CSS in Editorial.tsx ignores the
 *  open state above 640px). On a phone each heading is a row that opens its
 *  own prose — the first is open — so a fourteen-screen note is a short page
 *  the reader walks through; "Open all" restores the long read in one tap. */
export default function NoteSections({ intro, sections }: { intro?: ReactNode; sections: { title: ReactNode; body: ReactNode }[] }) {
  const [open, setOpen] = useState<Set<number>>(() => new Set([0]));
  // a link can arrive with its sections chosen: ?sections=all, or ?sections=2,4 (counted from 0)
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('sections');
    if (!q) return;
    setOpen(new Set(q === 'all' ? sections.map((_, i) => i) : q.split(',').map(Number).filter(n => Number.isInteger(n) && n >= 0 && n < sections.length)));
  }, [sections.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const all = open.size >= sections.length;
  const toggle = (i: number) => setOpen(prev => {
    const next = new Set(prev);
    if (next.has(i)) next.delete(i); else next.add(i);
    return next;
  });
  return (
    <>
      {intro}
      {sections.length > 0 && (
        <div className="nt-secs">
          {sections.length > 1 && (
            <div className="nt-secs-bar">
              <span>{sections.length} sections</span>
              <button type="button" className="nt-secs-all" onClick={() => setOpen(all ? new Set() : new Set(sections.map((_, i) => i)))}>
                {all ? 'Close all' : 'Open all'}
              </button>
            </div>
          )}
          {sections.map((s, i) => (
            <section key={i} className="nt-sec" data-open={open.has(i) ? '' : undefined}>
              <h2 className="nt-h2">
                <button type="button" className="nt-sec-btn" aria-expanded={open.has(i)} onClick={() => toggle(i)}>
                  <span>{s.title}</span>
                  <span className="nt-sec-ico" aria-hidden />
                </button>
              </h2>
              <div className="nt-sec-body">{s.body}</div>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
