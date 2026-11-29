/**
 * /lot — the lot query shell, with a per-lot head for link-preview bots.
 *
 * Every /lot?id=<id> link used to unfurl as the generic site card: one static
 * HTML serves every lot. For an unfurler (functions/_lib/share.ts isUnfurler)
 * this looks the lot up through the read-only lot API (same store, same id
 * aliases) and rewrites the head to that lot's title, sale facts and house
 * photo. Everyone else — and any miss, error or slow store — gets the static
 * page untouched, so a broken lookup can never break the page.
 */
import { lotPreview, type LotCtx } from '../_lib/lot-preview';

export const onRequestGet = (ctx: LotCtx): Promise<Response> =>
  lotPreview(ctx, new URL(ctx.request.url).searchParams.get('id'));
