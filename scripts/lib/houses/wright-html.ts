/**
 * The Wright group's REBUILT site (seen Nov 29 2026; it changed on Oct 20).
 *
 * The group's sites (wright20.com, ragoarts.com, lamodern.com) moved off Inertia: there is no `#app[data-page]` JSON
 * any more, so the crawler read 200-OK pages and parsed nothing for 41 nights. An artist's lots are now server-rendered
 * cards at `/artists/<slug>/items?page=N` — 250 a page, newest first, group-wide as before, grouped under one heading
 * per sale (the sale's name, link and date).
 *
 * This module turns that HTML back into the ITEM OBJECTS the old feed carried, so the existing row builders
 * (parseWrightAdvancedItem, parseLamaItem) and all their doctrine — house attribution, Rago re-namespacing, LAMA's own
 * lots only, sold needs a price — run unchanged.
 *
 * IDENTITY. A card carries the platform's numeric item id (wire:key="artist-item-433140"). The corpus holds two id
 * schemes from the old feed: that same numeric id, and the older `fd_key` ('295567~') which the new pages do not print.
 * The same lot must never get a second id, so a row whose URL the segment already knows KEEPS the id it has
 * (keepKnownIds); only a lot never seen before takes `<house>-<item id>`.
 */
import { parseEstimateRange } from '../estimate-range';
import type { AuctionLot } from '../../../app/types';

const decode = (s: string) => s
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&ndash;/g, '–').replace(/&mdash;/g, '—').replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
const textOf = (h: string) => decode(h.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<svg[\s\S]*?<\/svg>/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

const MONTHS: Record<string, number> = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
/** "8 December 2026" / "8–9 December 2026" / "30 November – 2 December 2026" → the FIRST day, ISO; null when unreadable */
export function saleDayOfHeading(s: string): string | null {
  const m = s.match(/(\d{1,2})(?:\s*[–-]\s*\d{1,2})?\s+([A-Za-z]+)(?:\s*[–-]\s*\d{1,2}\s+[A-Za-z]+)?\s+(\d{4})/);
  if (!m) return null;
  const mo = MONTHS[m[2].toLowerCase()];
  return mo ? `${m[3]}-${String(mo).padStart(2, '0')}-${String(Number(m[1])).padStart(2, '0')}` : null;
}

/** does this page carry the rebuilt site's item cards at all? */
export const isWrightItemsHtml = (html: string): boolean => /wire:key="artist-item-\d+"/.test(html);

/** the highest ?page=N the page links to (1 when it links to none) */
export function lastItemsPage(html: string): number {
  let max = 1;
  for (const m of Array.from(html.matchAll(/[?&](?:amp;)?page=(\d+)/g))) max = Math.max(max, Number(m[1]));
  return max;
}

export interface WrightHtmlItem {
  id: number; name: string; lot_number: string | null; alias: string; is_buy_now?: boolean;
  result_premium_amount: number | null; result_amount: null;
  estimate_low: number | null; estimate_high: number | null;
  primary_index_image: { filename: string; seo_filename: string } | null;
  session: { start_date: string | null; title: string };
  auction: { date: string | null; title: string };
}

/**
 * Every card on one items page (fetched from `pageHost`, e.g. 'www.wright20.com'), as old-feed item objects. A card belongs to the sale heading above it (name + date).
 * A card with no heading above it, or a heading with no readable date, yields an item with a null date — the row
 * builders then leave the lot undated rather than guess. The printed result is the price WITH premium
 * ($355,600 on a $280,000 hammer), as the old feed's `result_premium_amount` was.
 */
export function parseWrightItemsHtml(html: string, pageHost: string): WrightHtmlItem[] {
  const out: WrightHtmlItem[] = [];
  let sale = { title: '', date: null as string | null };
  // headings and cards in document order
  const re = /<h3[^>]*>([\s\S]*?)<\/h3>|<div\s+class="___item"([\s\S]*?)(?=<div\s+class="___item"|<h3[\s>]|$)/g;
  for (const m of Array.from(html.matchAll(re))) {
    if (m[1] !== undefined) {
      const dateHtml = (m[1].match(/class="date[^"]*"[^>]*>([\s\S]*?)<\/span>/) || [])[1] || '';
      const dateText = textOf(dateHtml);
      const all = textOf(m[1]);
      // a real sale heading links to its auction; the page has other h3s (filters, counts)
      if (!/href="[^"]*\/auctions\/\d{4}\/\d{2}\//.test(m[1])) {
        // a heading that links somewhere else starts a group that is not a sale: its cards must not inherit the
        // previous sale's name and date
        if (/href="/.test(m[1])) sale = { title: '', date: null };
        continue;
      }
      sale = { title: (dateText ? all.replace(dateText, '') : all).trim(), date: saleDayOfHeading(dateText || all) };
      continue;
    }
    const c = m[2];
    const id = Number((c.match(/wire:key="artist-item-(\d+)"/) || [])[1]);
    // a RELATIVE link is the page's own house (a Wright lot on wright20.com, a LAMA lot on lamodern.com); a sibling
    // house's lot links to its own domain. Made absolute here, so the selling house can be read off the host — the
    // row builders treat a link with no host as "no signal" and fall back to their own house.
    const href = decode((c.match(/<a\s+href="([^"]+)"/) || [])[1] || '');
    const alias = !href ? '' : /^(?:https?:)?\/\//.test(href) ? href : `//${pageHost}/${href.replace(/^\/+/, '')}`;
    const name = decode((c.match(/data-name="([^"]*)"/) || [])[1] || '').trim();
    if (!id || !alias || !name) continue;
    const lotNo = textOf((c.match(/class="lot_no"[^>]*>([\s\S]*?)<\/span>/) || [])[1] || '') || null;
    const res = Number((c.match(/data-result="([\d.]+)"/) || [])[1]);
    const cardText = textOf(c);
    // LAMA's buy-now / direct-sales channel is an ask, not a hammer: flagged, and parseLamaItem drops it (doctrine)
    const buyNow = /\bbuy now\b|\bdirect sales?\b|\bpurchase now\b/i.test(cardText);
    const estText = (cardText.match(/estimate:\s*([^a-z]+)/i) || [])[1] || '';
    const est = parseEstimateRange(estText);
    // below the fold the image is lazy: its address is in data-src
    const img = decode((c.match(/<img[^>]*\s(?:data-)?src="([^"]+)"/) || [])[1] || '');
    const file = img ? img.split('?')[0].split('/').pop() || '' : '';
    out.push({
      id, name, lot_number: lotNo, alias, ...(buyNow ? { is_buy_now: true } : {}),
      result_premium_amount: res > 0 ? res : null, result_amount: null,
      estimate_low: est.low ?? null, estimate_high: est.high ?? null,
      primary_index_image: file ? { filename: file, seo_filename: file } : null,
      session: { start_date: sale.date, title: sale.title },
      auction: { date: sale.date, title: sale.title },
    });
  }
  return out;
}

const urlKey = (u: string | null | undefined) => String(u || '').replace(/^https?:\/\//, '').replace(/[?#].*$/, '').replace(/\/+$/, '').toLowerCase();

/** url → id for every row a segment already holds (the join keepKnownIds uses) */
export function knownIdsByUrl(rows: readonly { id?: unknown; url?: unknown }[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of rows) { const k = urlKey(r.url as string); if (k && typeof r.id === 'string' && !m.has(k)) m.set(k, r.id); }
  return m;
}

/** A lot whose URL the segment already knows keeps that row's id (see IDENTITY above). In place; returns how many kept. */
export function keepKnownIds(lots: AuctionLot[], known: ReadonlyMap<string, string>): number {
  let kept = 0;
  for (const l of lots) {
    const id = known.get(urlKey(l.url));
    if (id && id !== l.id) { l.id = id; kept++; }
  }
  return kept;
}
