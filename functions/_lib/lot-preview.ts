/**
 * The lot shell wearing one lot's head, for link-preview bots — shared by the two addresses a lot has:
 * /lot?id=<id> (functions/lot/index.ts) and /lot/<id> (functions/lot/[id].ts). The page itself rewrites the address
 * bar from the first to the second "for sharing", and until Nov 29 2026 only the first unfurled: the link a reader
 * actually copied showed the generic site card.
 *
 * Everyone who is not an unfurler — and any miss, error or slow store — gets the static page untouched, so a broken
 * lookup can never break the page.
 */
import { handleApi } from './api';
import { isUnfurler, lotShareMeta, rewriteHead, type ShareLot } from './share';
import type { Env } from './store';

export interface LotCtx { request: Request; env: Env & { ASSETS: { fetch(req: Request): Promise<Response> } }; waitUntil(p: Promise<unknown>): void }

const LOOKUP_MS = 2500;
const edgeCache = () => ((globalThis as unknown as { caches?: { default?: unknown } }).caches?.default as Parameters<typeof handleApi>[3]) ?? null;
/** the shell's own title: a page that says anything else is a lot's pinned static page and already has its head */
const SHELL_TITLE = /<title>Lot — lectr<\/title>/;

/** an API body as text — stored rows may pass through gzipped */
async function textOf(res: Response): Promise<string> {
  if (res.headers.get('content-encoding') !== 'gzip' || !res.body) return res.text();
  return new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).text();
}

/** `id` is the lot asked for (null → nothing to look up); `shellOnly` leaves a page with its own head alone */
export async function lotPreview(ctx: LotCtx, id: string | null, shellOnly = false): Promise<Response> {
  const { request, env } = ctx;
  const page = await env.ASSETS.fetch(request);
  if (!id || !page.ok || !isUnfurler(request.headers.get('user-agent'))) return page;
  const url = new URL(request.url);
  const shell = await page.text();
  const asIs = () => new Response(shell, { status: page.status, headers: page.headers });
  if (shellOnly && !SHELL_TITLE.test(shell)) return asIs();
  try {
    const api = new Request(`${url.origin}/api/lot/${encodeURIComponent(id)}`, { method: 'GET' });
    const res = await Promise.race([
      handleApi(api, env, { waitUntil: p => ctx.waitUntil(p) }, edgeCache()),
      new Promise<null>(r => setTimeout(() => r(null), LOOKUP_MS)),
    ]);
    if (!res || !res.ok) return asIs();
    const { lot } = JSON.parse(await textOf(res)) as { lot?: ShareLot };
    if (!lot?.id) return asIs();
    const html = rewriteHead(shell, lotShareMeta(lot, url.origin));
    const headers = new Headers(page.headers);
    headers.delete('content-length');
    headers.set('cache-control', 'public, max-age=300');
    headers.set('vary', 'user-agent');
    return new Response(html, { status: 200, headers });
  } catch {
    return asIs();
  }
}
