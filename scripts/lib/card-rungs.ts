/**
 * card-rungs.ts — the rungs of a card's grade ladder (lot.cardComps.gradeLadder).
 *
 * ONE POOL, ONE COUNT (Nov 29 2026). The card's own record (cardComps.n /
 * med) is its EXACT pool: the same card at the same grade as the pricer keys
 * it — company, number, qualifier ("OC"), tier ("Black Label") — after the
 * same-object veto. The ladder used to key a rung on company + number alone,
 * so qualified and tiered sales rode the plain rung and the page printed two
 * counts for what it called one pool ("12 sales" beside a "14 sales" rung).
 *
 *   · a rung is ONE grade as cardKey spells it: a sale with a qualifier or a
 *     tier is not in the plain rung (it is a different grade, at a different
 *     price, and the pricer already keeps it out of the plain pool);
 *   · the lot's OWN rung is its exact pool — the very rows the record counts.
 *
 * The rung label stays "<company> <number>" (the client finds the lot's own
 * rung by that label). Pure: build-market's cardRecordOf calls it for the
 * live stamp and the settled one.
 */
import { cardRecordStamp } from '../../app/lib/card-record';
import { median } from '../../app/lib/stats';

type Grade = { gradeCo?: string | null; gradeNum?: number | null; gradeQual?: string | null; gradeTier?: string | null };
type Sale = { saleDate?: string | null; realizedUsd?: number | null; _card?: Grade | null };

export interface CardRung { g: string; med: number; n: number; rn: number; rmed: number | null; y0?: number; y1?: number; m0?: number; m1?: number }

const labelOf = (g: Grade | null | undefined): string | null => (g && g.gradeCo && g.gradeNum != null ? `${g.gradeCo} ${g.gradeNum}` : null);
const isPlain = (g: Grade): boolean => !g.gradeQual && !g.gradeTier;

/**
 * @param ladder the card's sold rows at every grade (the ladder-key pool)
 * @param exact  the lot's exact pool (card + full grade, post-veto) — its own rung
 * @param own    the lot's own parsed card (for its rung label); ungraded → no own rung
 */
export function ladderRungs(ladder: readonly Sale[], exact: readonly Sale[], own: Grade | null | undefined, nowMs: number): CardRung[] {
  const ownLabel = labelOf(own);
  const pools = new Map<string, { d: string | null | undefined; p: number }[]>();
  const push = (key: string, s: Sale) => { (pools.get(key) || pools.set(key, []).get(key)!).push({ d: s.saleDate, p: s.realizedUsd! }); };
  if (ownLabel) for (const s of exact) push(ownLabel, s);
  for (const s of ladder) {
    const key = labelOf(s._card);
    if (!key || key === ownLabel || !isPlain(s._card!)) continue;
    push(key, s);
  }
  return Array.from(pools.entries())
    .map(([g, v]) => {
      const st = cardRecordStamp(v, nowMs);
      return {
        g, med: Math.round(median(v.map(x => x.p))), n: v.length,
        rn: st.r.n, rmed: st.r.med,
        ...(st.s ? { y0: st.s.y0, y1: st.s.y1, m0: st.s.m0, m1: st.s.m1 } : {}),
      };
    })
    .filter(r => r.n >= 2)
    .sort((a, b) => parseFloat(a.g.split(' ')[1]) - parseFloat(b.g.split(' ')[1]));
}
