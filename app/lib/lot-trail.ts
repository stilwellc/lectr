/**
 * THE TRAIL (Nov 30 2026) — where a reader came from when they opened a lot.
 *
 * Every list of lots (today's calls, the value desk's flags, a maker's live lots, the desk's watch list, a search)
 * records itself here at the moment a lot in it is opened: its ids in the order shown, a short name and the address
 * to return to. The lot page reads it back to offer Previous / Next within that same list and a "Back to <name>"
 * link, so working through a list never means going back and finding your place again.
 *
 * Session storage only (per tab, gone when the tab closes); every access is guarded, and a missing or stale trail
 * simply means the lot page shows no trail controls. Nothing here is data — it is navigation state.
 */
const KEY = 'lectr:trail:v1';
const MAX_IDS = 400;

export interface LotTrail {
  /** lot ids in the order the list showed them */
  ids: string[];
  /** what the list is called, in a few words: "Today's calls", "The value desk", "Rolex", "Your desk" */
  label: string;
  /** the address that list lives at (path + query + hash), to go back to */
  href: string;
}

export interface TrailPosition {
  label: string;
  href: string;
  /** 1-based place of this lot in the list */
  index: number;
  total: number;
  prevId: string | null;
  nextId: string | null;
}

/** Record the list a lot is being opened from. Call it in the click handler of a lot link (or once when the list
 *  renders, if it is the only list on the page). `ids` are de-duplicated and capped. */
export function setTrail(ids: readonly string[], label: string, href?: string): void {
  if (typeof window === 'undefined') return;
  try {
    const seen = new Set<string>();
    const clean: string[] = [];
    for (const id of ids) { if (id && !seen.has(id)) { seen.add(id); clean.push(id); if (clean.length >= MAX_IDS) break; } }
    if (clean.length < 2) { window.sessionStorage.removeItem(KEY); return; }
    const at = href || `${window.location.pathname}${window.location.search}${window.location.hash}`;
    const t: LotTrail = { ids: clean, label: label.slice(0, 60), href: at };
    window.sessionStorage.setItem(KEY, JSON.stringify(t));
  } catch { /* private mode / quota: the lot page just shows no trail */ }
}

/** The stored trail, or null. */
export function readTrail(): LotTrail | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const t = JSON.parse(raw) as Partial<LotTrail>;
    if (!t || !Array.isArray(t.ids) || typeof t.label !== 'string' || typeof t.href !== 'string') return null;
    return { ids: t.ids.filter((x): x is string => typeof x === 'string'), label: t.label, href: t.href };
  } catch { return null; }
}

/** Where `lotId` sits in the stored trail; null when there is no trail or the lot is not on it. */
export function trailPosition(lotId: string, trail: LotTrail | null = readTrail()): TrailPosition | null {
  if (!trail) return null;
  const i = trail.ids.indexOf(lotId);
  if (i < 0) return null;
  return {
    label: trail.label, href: trail.href, index: i + 1, total: trail.ids.length,
    prevId: i > 0 ? trail.ids[i - 1] : null,
    nextId: i < trail.ids.length - 1 ? trail.ids[i + 1] : null,
  };
}

export function clearTrail(): void {
  if (typeof window === 'undefined') return;
  try { window.sessionStorage.removeItem(KEY); } catch { /* nothing to clear */ }
}
