/**
 * /lot/<id> — the path form of a lot's address (the one the page puts in the address bar "for sharing"), with the
 * lot's own head for link-preview bots (functions/_lib/lot-preview). A lot with a pinned static page keeps that page's
 * head; a malformed id is left to the page.
 */
import { lotPreview, type LotCtx } from '../_lib/lot-preview';

export const onRequestGet = (ctx: LotCtx & { params: { id?: string | string[] } }): Promise<Response> => {
  const raw = Array.isArray(ctx.params.id) ? ctx.params.id[0] : ctx.params.id;
  let id: string | null = null;
  try { id = raw ? decodeURIComponent(raw) : null; } catch { id = null; }
  return lotPreview(ctx, id, true);
};
