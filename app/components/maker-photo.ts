/**
 * THE STAND-IN PHOTO (Nov 30 2026) — a live lot with no usable photo (the house blocks hotlinks, or published none)
 * used to show a letter tile: "A", "K", "P" stood where a Picasso should be. When the data ALREADY IN HAND carries a
 * sold lot by the same named maker with a photo, the plate shows the most recent one instead — marked as a stand-in
 * (plate[data-standin]: set smaller and quieter, alt "Another work by <maker>") so it never passes for the lot itself.
 * Named makers only (Picasso, Rolex, Eames): a pseudo-maker bucket ("historical documents") would lend an unrelated
 * object. No fetches: nothing in hand → the quiet small monogram.
 *
 * Use:  rememberMakerPhotos(lots)   wherever a page holds a pool that includes sold lots (cheap; each array is read once)
 *       makerPhotoOf(lot)           → a URL or undefined
 * A photo that fails after mount can swap itself: put data-standin={makerPhotoOf(lot)} on an <img> inside a .lx-plate
 * and the site-wide image listener (components/ThemeProvider) tries it once before the plate steps back.
 */
import type { AuctionLot } from '../types';
import { ARTIST_LABEL, ARTIST_MARKET, MAKER_MARKETS } from '../constants';

const best = new Map<string, { day: string; url: string; id: string }>();
const seen = new WeakSet<object>();

const named = (slug: string | null | undefined): slug is string =>
  !!slug && slug in ARTIST_LABEL && MAKER_MARKETS.has(ARTIST_MARKET[slug]);

export function rememberMakerPhotos(lots: readonly AuctionLot[] | null | undefined): void {
  if (!lots || !lots.length || seen.has(lots)) return;
  seen.add(lots);
  for (const l of lots) {
    if (l.status !== 'sold' || !l.imageUrl || !named(l.artist)) continue;
    const day = (l.saleDate || '').slice(0, 10);
    const cur = best.get(l.artist);
    if (!cur || day > cur.day) best.set(l.artist, { day, url: l.imageUrl, id: l.id });
  }
}

/** the maker's most recent sold-lot photo in hand — never the lot's own */
export function makerPhotoOf(lot: Pick<AuctionLot, 'id' | 'artist' | 'imageUrl'>): string | undefined {
  if (!named(lot.artist)) return undefined;
  const hit = best.get(lot.artist);
  return hit && hit.id !== lot.id && hit.url !== lot.imageUrl ? hit.url : undefined;
}

export function standInAlt(lot: Pick<AuctionLot, 'artist'>): string {
  return `Another work by ${ARTIST_LABEL[lot.artist] || 'this maker'} (this lot has no photo)`;
}
