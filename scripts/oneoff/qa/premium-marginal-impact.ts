/**
 * premium-marginal-impact.ts — what EngineFlags.premiumMarginal moves (Nov 30 2026): every corpus row read under the
 * served premium rule and under the marginal one — a sold row's inferred hammer, a live lot's estimate and bid all-in.
 * Reads NDJSON rows on stdin; writes nothing.
 * Run: gzcat data/corpus/lots.json.gz data/corpus/sold-archive.json.gz | npx tsx scripts/oneoff/qa/premium-marginal-impact.ts
 */
import * as readline from 'readline';
import { setPremiumRules, inferHammerUsd, lotAllInFactor } from '../../../app/lib/premiums';
const both = <T>(f: () => T): [T, T] => { setPremiumRules(null); const a = f(); setPremiumRules({ marginal: true }); const b = f(); setPremiumRules(null); return [a, b]; };
type Row = { id: string; status?: string; auctionHouse?: string; realizedUsd?: number; priceUsd?: number; estLowUsd?: number; estHighUsd?: number; currentBidUsd?: number; saleDate?: string; buyerPremiumPct?: number; hammerUsd?: number };
const stat: Record<string, { n: number; touched: number; d: number[]; ex: string[] }> = {};
const add = (k: string, a: number, b: number, id: string) => {
  const s = stat[k] ||= { n: 0, touched: 0, d: [], ex: [] }; s.n++;
  if (Math.abs(a - b) > 0.005) { s.touched++; s.d.push(b / a - 1); if (s.ex.length < 3) s.ex.push(`${id} ${Math.round(a)}→${Math.round(b)}`); }
};
let rows = 0;
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', line => {
  if (!line || line[0] !== '{') return;
  let l: Row; try { l = JSON.parse(line.replace(/,$/, '')) as Row; } catch { return; }
  rows++;
  const r = (l.realizedUsd > 0 ? l.realizedUsd : l.priceUsd) || 0;
  if (l.status === 'sold' && r > 0) { const [a, b] = both(() => inferHammerUsd(l)); add(`sold hammer · ${l.auctionHouse}`, a, b, l.id); add('sold hammer · ALL', a, b, l.id); }
  else if (l.status === 'upcoming' || l.status === 'live') {
    const lo = l.estLowUsd || 0, hi = l.estHighUsd || lo; const mid = lo && hi ? (lo + hi) / 2 : lo || hi;
    if (mid > 0) { const [a, b] = both(() => mid * lotAllInFactor(l, mid)); add(`live est all-in · ${l.auctionHouse}`, a, b, l.id); add('live est all-in · ALL', a, b, l.id); }
    else add('live no-est · ALL', 1, 1, l.id);
    const bid = l.currentBidUsd || 0; if (bid > 0) { const [a, b] = both(() => bid * lotAllInFactor(l, bid)); add('live bid all-in · ALL', a, b, l.id); }
  }
});
rl.on('close', () => {
  console.log('rows', rows);
  for (const [k, s] of Object.entries(stat)) {
    if (!s.touched && !/ALL/.test(k)) continue;
    s.d.sort((x, y) => x - y);
    const q = (p: number) => s.d.length ? (100 * s.d[Math.floor(p * (s.d.length - 1))]).toFixed(2) + '%' : '-';
    console.log(`${k.padEnd(40)} n ${String(s.n).padStart(8)} touched ${String(s.touched).padStart(5)}  change min ${q(0)} med ${q(0.5)} max ${q(1)}  ${s.ex.join(' | ')}`);
  }
});
