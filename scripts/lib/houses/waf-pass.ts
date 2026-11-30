/**
 * THE BOT WALL in front of the Wright group's sites (wright20.com, ragoarts.com, lamodern.com), Nov 30 2026.
 *
 * Measured that day, from a GitHub runner and from a home connection alike: every page answers
 *   HTTP 202 · x-amzn-waf-action: challenge · an empty body (or a 2 KB script page when browser Accept headers are sent)
 * to any client that is not a browser. That is AWS WAF's JavaScript challenge: a browser runs the script, receives an
 * `aws-waf-token` cookie for that host, and reloads. Nothing a plain fetch sends gets past it. The first scheduled
 * crawl through the rebuilt-site parser fetched 50 Wright + 25 LAMA pages and read 0 lots — and, because a 202 is a
 * "2xx", the old page reader counted each as a lot-bearing page, so the night was reported as a parser that stopped
 * matching ("50 pages fetched, 0 parsed") when the truth was "we were never let in".
 *
 * What works (measured): a headless Chrome clears the challenge in about four seconds, and the token it is handed
 * lets a plain fetch from the same machine with the same User-Agent read the page (200, 1.5 MB, 250 item cards). The
 * token is per host (wright20's does not open ragoarts) and short-lived, so:
 *   · wafFetch sends the host's token when it holds one;
 *   · a challenged answer makes ONE browser visit to that host for a token (at most MAX_SOLVES per host per run,
 *     concurrent callers share the visit), then the page is fetched again;
 *   · a page still challenged after that is COUNTED (HEALTH.challenged) and returned as `challenged`, never as a
 *     fetched page — the leg then fails with "challenged by the site's bot wall", not "0 parsed".
 */
import { fetchWithRetry } from '../fetch-retry';
import { HEALTH, UA } from './common';

export interface WafPage { ok: boolean; status: number; html: string; challenged: boolean }

/** a browser visit that returns the host's `aws-waf-token`, or null when the wall did not open */
export type WafSolver = (url: string) => Promise<string | null>;
type FetchLike = (url: string, headers: Record<string, string>) => Promise<{ status: number; ok: boolean; headers: { get(name: string): string | null }; text(): Promise<string> }>;

export const MAX_SOLVES = 6;

/** AWS WAF's challenge / captcha answer: the action header, or its 202 (a real page is never a 202) */
export const isWafChallenge = (status: number, wafAction: string | null | undefined): boolean => status === 202 || !!wafAction;

const state = { tokens: new Map<string, string>(), solves: new Map<string, number>(), pending: new Map<string, Promise<string | null>>() };

const chromeSolver: WafSolver = async (url) => {
  // playwright-core drives the installed Chrome (CI: the "Install Chrome (headless legs)" step), as the RR Auction
  // resolver does; imported here so a leg that is never challenged never loads it
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  try {
    const ctx = await browser.newContext({ userAgent: UA, locale: 'en-US' });
    const page = await ctx.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    for (let i = 0; i < 30; i++) {
      const tok = (await ctx.cookies()).find(c => c.name === 'aws-waf-token');
      if (tok?.value) return tok.value;
      await page.waitForTimeout(1000);
    }
    return null;
  } finally {
    await browser.close().catch(() => undefined);
  }
};

let solver: WafSolver = chromeSolver;
let fetcher: FetchLike = (url, headers) => fetchWithRetry(url, { headers, timeoutMs: 30000 });

/** tests: swap the browser visit and the fetch, and start from a clean slate */
export function __setWafForTest(o: { solver?: WafSolver; fetcher?: FetchLike } = {}): void {
  solver = o.solver || chromeSolver;
  fetcher = o.fetcher || ((url, headers) => fetchWithRetry(url, { headers, timeoutMs: 30000 }));
  state.tokens.clear(); state.solves.clear(); state.pending.clear();
}

async function tokenFor(host: string, url: string, stale: string | undefined): Promise<string | null> {
  // another caller already replaced the token this one was refused with
  const held = state.tokens.get(host);
  if (held && held !== stale) return held;
  const running = state.pending.get(host);
  if (running) return running;
  const n = state.solves.get(host) || 0;
  if (n >= MAX_SOLVES) return null;
  state.solves.set(host, n + 1);
  const p = (async () => {
    try {
      const tok = await solver(url);
      if (tok) { state.tokens.set(host, tok); console.log(`  [bot wall] ${host}: a browser visit cleared the challenge (visit ${n + 1} of at most ${MAX_SOLVES})`); }
      else { state.tokens.delete(host); console.warn(`  [bot wall] ${host}: the browser visit was not handed a token`); }
      return tok;
    } catch (e) {
      state.tokens.delete(host);
      console.warn(`  [bot wall] ${host}: no browser pass — ${String((e as Error)?.message || e).split('\n')[0].slice(0, 200)}`);
      return null;
    } finally {
      state.pending.delete(host);
    }
  })();
  state.pending.set(host, p);
  return p;
}

/**
 * GET a page of a walled site. `houses` are the health keys a challenged page is counted under (LAMA is crawled
 * inside the wright leg, so its pages count for both). Never throws for a wall: `challenged` says so.
 */
export async function wafFetch(url: string, houses: readonly string[]): Promise<WafPage> {
  const host = new URL(url).host;
  const get = async (token: string | undefined) => {
    const res = await fetcher(url, token ? { 'User-Agent': UA, Cookie: `aws-waf-token=${token}` } : { 'User-Agent': UA });
    const html = await res.text();
    return { ok: res.ok, status: res.status, html, challenged: isWafChallenge(res.status, res.headers.get('x-amzn-waf-action')) };
  };
  const sent = state.tokens.get(host);
  let page = await get(sent);
  if (page.challenged) {
    const token = await tokenFor(host, url, sent);
    if (token) page = await get(token);
  }
  if (page.challenged) for (const h of houses) HEALTH.challenged[h] = (HEALTH.challenged[h] || 0) + 1;
  return page;
}

/** The leg-health reason for a house the wall kept out, or null. `parsed` = lots read this run. */
export function wallReason(house: string, parsed: number): string | null {
  const n = HEALTH.challenged[house] || 0;
  if (!n) return null;
  return parsed === 0
    ? `challenged by the site's bot wall: ${n} page(s) answered a bot challenge (HTTP 202) and no browser pass cleared it — 0 lots read`
    : `${n} page(s) answered the site's bot wall and were not read`;
}
