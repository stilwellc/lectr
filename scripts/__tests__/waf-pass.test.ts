// The bot wall in front of the Wright group's sites (Nov 30 2026, run 46458068504): every page answered
//   HTTP 202 · x-amzn-waf-action: challenge · content-length: 0
// (the headers below are that night's, re-read the same day from a second network). The crawl read 0 lots from 50
// Wright and 25 LAMA pages and reported a parser fault. The page behind the wall is the real one in
// fixtures/wright-items.html — it parses; the leg just has to be let in, or say that it was not.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { wafFetch, wallReason, isWafChallenge, __setWafForTest, MAX_SOLVES } from '../lib/houses/waf-pass';
import { crawlGroupItemsHtml, crawlWright, parseWrightAdvancedItem } from '../lib/houses/wright';
import { crawlLama } from '../lib/houses/lama';
import { HEALTH } from '../lib/houses/common';
import type { ArtistConfig } from '../lib/houses/artists';

const page = fs.readFileSync(path.join(__dirname, 'fixtures', 'wright-items.html'), 'utf8');
const reset = () => { for (const k of ['expected', 'parseErrors', 'fetched', 'challenged'] as const) for (const h of Object.keys(HEALTH[k])) delete HEALTH[k][h]; };

/** the site as measured: the challenge for any request without a current token, the page with one */
function site(valid: () => string | null) {
  const seen: { url: string; cookie: string | undefined }[] = [];
  const fetcher = async (url: string, headers: Record<string, string>) => {
    seen.push({ url, cookie: headers.Cookie });
    const tok = valid();
    const through = !!tok && headers.Cookie === `aws-waf-token=${tok}`;
    return through
      ? { status: 200, ok: true, headers: { get: () => null }, text: async () => page }
      : { status: 202, ok: true, headers: { get: (n: string) => (n.toLowerCase() === 'x-amzn-waf-action' ? 'challenge' : null) }, text: async () => '' };
  };
  return { seen, fetcher };
}
const build = (it: unknown) => parseWrightAdvancedItem(it as never, 'george-nakashima', { idKey: 'id' });
const ARTIST = { slug: 'george-nakashima', displayName: 'George Nakashima', wright: 'george-nakashima' } as unknown as ArtistConfig;

test('the challenge is recognised by its header or its 202; a real page is neither', () => {
  assert.equal(isWafChallenge(202, 'challenge'), true);
  assert.equal(isWafChallenge(202, null), true);
  assert.equal(isWafChallenge(200, 'captcha'), true);
  assert.equal(isWafChallenge(200, null), false);
  assert.equal(isWafChallenge(404, null), false);
});

test('walled, then one browser visit: the token is carried and the page is read — one visit for concurrent callers', async () => {
  reset();
  const s = site(() => 'tok-1');
  let visits = 0;
  __setWafForTest({ fetcher: s.fetcher, solver: async () => { visits++; await new Promise(r => setTimeout(r, 5)); return 'tok-1'; } });
  const url = 'https://www.wright20.com/artists/george-nakashima/items';
  const got = await Promise.all([1, 2, 3].map(() => crawlGroupItemsHtml(url, 'www.wright20.com', 'Wright', build)));
  for (const g of got) { assert.ok(Array.isArray(g)); assert.ok((g as unknown[]).length >= 3); }
  assert.equal(visits, 1);
  assert.deepEqual(HEALTH.challenged, {});
  assert.equal(HEALTH.fetched.wright, 3);
  // the next page goes straight through on the held token: one request, no visit
  const before = s.seen.length;
  const next = await wafFetch('https://www.wright20.com/artists/charles-ray-eames/items', ['wright']);
  assert.equal(next.challenged, false);
  assert.equal(s.seen.length, before + 1);
  assert.equal(visits, 1);
  // the token is per host: another site of the group is walled again and gets its own visit
  await wafFetch('https://www.ragoarts.com/artists/george-nakashima/items', ['wright']);
  assert.equal(visits, 2);
});

test('a token that stops working is replaced by a second visit', async () => {
  reset();
  let current = 'tok-1';
  const s = site(() => current);
  const handed: string[] = [];
  __setWafForTest({ fetcher: s.fetcher, solver: async () => { handed.push(current); return current; } });
  assert.equal((await wafFetch('https://www.wright20.com/a', ['wright'])).challenged, false);
  current = 'tok-2';
  const p = await wafFetch('https://www.wright20.com/b', ['wright']);
  assert.equal(p.challenged, false);
  assert.equal(p.html, page);
  assert.deepEqual(handed, ['tok-1', 'tok-2']);
});

test('the wall holds (Nov 30): nothing is counted as a fetched page, the pages are counted as challenged, the visits are capped', async () => {
  reset();
  const s = site(() => null);
  let visits = 0;
  __setWafForTest({ fetcher: s.fetcher, solver: async () => { visits++; throw new Error('browserType.launch: Chromium distribution \'chrome\' is not found'); } });
  // the Wright crawler: the items page AND the old artist page it used to fall back to (which is what counted 50
  // "lot-bearing pages" that night) — neither is a fetched page now
  for (let i = 0; i < 10; i++) assert.deepEqual(await crawlWright(ARTIST), []);
  assert.equal(HEALTH.fetched.wright || 0, 0);
  assert.equal(HEALTH.challenged.wright, 10);
  assert.equal(visits, MAX_SOLVES);
  // LAMA rides the wright leg: its pages count for its own health line and for the leg's
  assert.deepEqual(await crawlLama({ ...ARTIST, lama: 'george-nakashima' } as ArtistConfig), []);
  assert.equal(HEALTH.fetched.lama || 0, 0);
  assert.ok(HEALTH.challenged.lama >= 1);
  assert.ok(HEALTH.challenged.wright > 10);
  // the reason the leg reports
  assert.match(String(wallReason('wright', 0)), /^challenged by the site's bot wall: \d+ page\(s\) answered a bot challenge \(HTTP 202\)/);
  assert.match(String(wallReason('lama', 0)), /^challenged by the site's bot wall/);
  assert.doesNotMatch(String(wallReason('wright', 0)), /parsed/);
  // lots were read elsewhere in the leg: the kept pages are a note, not a failure reason
  assert.match(String(wallReason('wright', 40)), /page\(s\) answered the site's bot wall and were not read/);
  assert.equal(wallReason('sothebys', 0), null);
  __setWafForTest();
});
