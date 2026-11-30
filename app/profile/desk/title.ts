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

/* ── ONE PER SUBJECT (Nov 30 2026) ─────────────────────────────────────────
   A desk that watches "Donald Trump Signed $2 Dollar Bill" listed, as its top
   picks, "Donald Trump Signed $1 Dollar Bill" and "… $5 Dollar Bill": the same
   object at another denomination, their titles cut at the one word that
   differed. A short list of picks shows ONE lot per subject, and none that is
   a near-clone of a lot already watched. The subject is the lot's title with
   what varies inside a series taken out: money figures, bare numbers, lot and
   serial marks, grades. Two lots with the same key are the same subject. */
const GRADE = /\b(?:psa|bgs|sgc|cgc|pcgs|pmg|ngc|jsa|dna|beckett)\b(?:\s*\/\s*dna)?(?:\s+(?:gem|mint|mt|nm|ex|vg|good|authentic|auto|pristine|perfect))*(?:\s*-?\s*\d+(?:\.\d)?)?/g;
export function subjectKey(title: string, house?: string | null, maker?: string | null): string {
  const t = craftTitle(title || '', house).toLowerCase()
    .replace(GRADE, ' ')
    .replace(/\b(?:gem\s+)?(?:mint|mt)\s*\d+(?:\.\d)?\b/g, ' ')
    .replace(/[$£€]\s*[\d,.]+\s*[kmb]?\b/g, ' ')
    .replace(/#?\b\d[\d,./-]*\b/g, ' ')
    .replace(/\b(?:one|two|five|ten|twenty|fifty|hundred)\b/g, ' ')
    .replace(/[^a-zÀ-ɏ]+/g, ' ')
    .trim();
  return `${(maker || '').toLowerCase().trim()}|${t}`;
}

/** rows in their order, one per subject; a row whose subject is in `taken` (the watched lots) is dropped */
export function onePerSubject<T>(rows: readonly T[], keyOf: (row: T) => string, taken: Iterable<string> = []): T[] {
  const seen = new Set<string>(taken);
  const out: T[] = [];
  for (const r of rows) {
    const k = keyOf(r);
    // a title with nothing left to compare (a bare number) is its own subject
    if (k.endsWith('|') || !seen.has(k)) { out.push(r); if (!k.endsWith('|')) seen.add(k); }
  }
  return out;
}
