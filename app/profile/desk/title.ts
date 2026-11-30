/**
 * title.ts — the desk's lot title: the site's craftTitle (the house's noise
 * trimmed, utils.ts) with one more tidy for what it can leave behind. When a
 * catalogue line is only the maker and a note ("Pablo Picasso, signée"),
 * trimming the maker leaves ", signée" — a title that opens on a comma. The
 * desk prints it without the stray punctuation, capitalised: "Signée".
 */
import { craftTitle as siteTitle } from '../../utils';

const LEAD = /^[\s,;:.·•|–—-]+/;

export function craftTitle(raw: string, house?: string | null): string {
  const t = siteTitle(raw, house);
  if (!LEAD.test(t)) return t;
  const cut = t.replace(LEAD, '');
  return cut ? cut.charAt(0).toUpperCase() + cut.slice(1) : t;
}
