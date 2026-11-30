'use client';

import React from 'react';

/**
 * SECTION BOUNDARY (Nov 30) — one section that throws while rendering must
 * not take the page with it. Wrap a section that reads live data; when it
 * fails the reader sees one designed line in its place — "This section did
 * not load" and a Retry pill — and the rest of the page keeps working.
 * Retry renders the section again; a second failure after a retry reloads
 * the page (the code or the data it needs is most likely from an older
 * deploy). `label` names the section in the line ("The comps did not load").
 */
type Props = { children: React.ReactNode; label?: string; compact?: boolean };
type State = { failed: boolean; tries: number };

export default class SectionBoundary extends React.Component<Props, State> {
  state: State = { failed: false, tries: 0 };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('[lectr] section failed:', this.props.label || '', error);
  }

  retry = () => {
    if (this.state.tries >= 1) { window.location.reload(); return; }
    this.setState(s => ({ failed: false, tries: s.tries + 1 }));
  };

  render() {
    if (!this.state.failed) return this.props.children;
    const what = this.props.label ? `${this.props.label} did not load` : 'This section did not load';
    return (
      <div className={`lx-failed${this.props.compact ? ' lx-failed--compact' : ''}`} role="alert">
        <p className="lx-failed-line">{what}.</p>
        <button type="button" className="lx-pill lx-pill--sm" onClick={this.retry}>Retry</button>
      </div>
    );
  }
}
